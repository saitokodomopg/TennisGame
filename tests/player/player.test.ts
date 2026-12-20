import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import type { MoveIntent } from '../../src/player/intent';
import {
  changeEnd,
  createPlayer,
  stepPlayer,
  strokeOf,
  type PlayerState,
} from '../../src/player/player';
import { halfDoublesWidth, halfLength } from '../../src/world/court';
import { length, vec3 } from '../../src/world/vec3';

const DT = CONFIG.loop.stepSeconds;
const MAX = CONFIG.player.maxSpeed;
const STOP: MoveIntent = { right: 0, forward: 0 };
const RIGHT: MoveIntent = { right: 1, forward: 0 };
const LEFT: MoveIntent = { right: -1, forward: 0 };
const FORWARD: MoveIntent = { right: 0, forward: 1 };
const BACK: MoveIntent = { right: 0, forward: -1 };

function run(start: PlayerState, intent: MoveIntent, seconds: number): PlayerState {
  let s = start;
  for (let i = 0; i < Math.round(seconds / DT); i++) s = stepPlayer(s, intent, DT);
  return s;
}

describe('移動', () => {
  it('約 0.2 秒で最高速度になり、超えない', () => {
    const start = createPlayer('near');
    expect(length(run(start, RIGHT, 0.1).vel)).toBeCloseTo(MAX / 2, 1);
    expect(length(run(start, RIGHT, 0.21).vel)).toBeCloseTo(MAX);
    expect(length(run(start, RIGHT, 0.6).vel)).toBeCloseTo(MAX);
  });

  it('斜めでも最高速度は同じ', () => {
    const s = run(createPlayer('near'), { right: 1, forward: 1 }, 0.5);
    expect(length(s.vel)).toBeCloseTo(MAX);
    expect(s.vel.x).toBeCloseTo(s.vel.z);
  });

  it('1 未満の指示ではゆっくり動く', () => {
    const s = run(createPlayer('near'), { right: 0.5, forward: 0 }, 0.5);
    expect(length(s.vel)).toBeCloseTo(MAX / 2);
  });

  it('指示がなくなると約 0.15 秒で止まる', () => {
    const s = run(createPlayer('near'), RIGHT, 0.5);
    expect(length(run(s, STOP, 0.1).vel)).toBeGreaterThan(0);
    expect(length(run(s, STOP, 0.16).vel)).toBe(0);
  });

  it('切り返しでは減速してから逆へ加速する', () => {
    const s = run(createPlayer('near'), RIGHT, 0.5);
    expect(run(s, LEFT, 0.1).vel.x).toBeGreaterThan(0);
    expect(run(s, LEFT, 0.2).vel.x).toBeLessThan(0);
    expect(run(s, LEFT, 0.3).vel.x).toBeGreaterThan(-MAX);
    expect(run(s, LEFT, 0.38).vel.x).toBeCloseTo(-MAX);
  });

  it('奥のエンドでは、同じ指示で手前と点対称に動く', () => {
    let near = createPlayer('near');
    let far = createPlayer('far');
    const script: [MoveIntent, number][] = [
      [{ right: 1, forward: 1 }, 0.5],
      [LEFT, 0.3],
      [BACK, 2],
    ];
    for (const [intent, seconds] of script) {
      near = run(near, intent, seconds);
      far = run(far, intent, seconds);
      expect(far.pos.x).toBeCloseTo(-near.pos.x, 10);
      expect(far.pos.z).toBeCloseTo(-near.pos.z, 10);
      expect(far.side).toBe(near.side);
    }
  });

  it('元の状態を変えず、同じ入力から同じ結果になる', () => {
    const s = run(createPlayer('near'), RIGHT, 0.1);
    const copy = structuredClone(s);
    const a = run(s, { right: -1, forward: 1 }, 0.7);
    expect(s).toEqual(copy);
    expect(run(s, { right: -1, forward: 1 }, 0.7)).toEqual(a);
  });
});

describe('動ける範囲', () => {
  const m = CONFIG.player.boundaryMargin;
  const maxX = halfDoublesWidth + CONFIG.court.runoffSide - m;
  const back = halfLength + CONFIG.court.runoffBack - m;

  it('四方の端で止まり、その軸の速度が 0 になる', () => {
    const s = createPlayer('near');
    for (const [intent, axis, value] of [
      [RIGHT, 'x', maxX],
      [LEFT, 'x', -maxX],
      [FORWARD, 'z', -m],
      [BACK, 'z', -back],
    ] as const) {
      const end = run(s, intent, 5);
      expect(end.pos[axis]).toBeCloseTo(value);
      expect(end.vel[axis]).toBe(0);
    }
  });

  it('斜めに当たると端に沿って滑る', () => {
    const atNet = run(createPlayer('near'), FORWARD, 5);
    const s = run(atNet, { right: 1, forward: 1 }, 0.5);
    expect(s.pos.z).toBeCloseTo(-m);
    expect(s.pos.x).toBeGreaterThan(1);
    expect(s.vel.x).toBeGreaterThan(3);
  });
});

describe('構え', () => {
  const start = createPlayer('near');

  it('最初はフォアハンド。左右の入力で切り替わる', () => {
    expect(strokeOf(start)).toBe('forehand');
    const left = stepPlayer(start, LEFT, DT);
    expect(left.side).toBe('left');
    expect(strokeOf(left)).toBe('backhand');
    expect(stepPlayer(left, RIGHT, DT).side).toBe('right');
  });

  it('前後だけ・入力なしでは直前の構えを保つ', () => {
    const left = stepPlayer(start, LEFT, DT);
    for (const intent of [STOP, FORWARD, BACK]) expect(run(left, intent, 0.3).side).toBe('left');
  });

  it('右へ滑っている間も、入力が左ならすぐ左に構える', () => {
    const s = stepPlayer(run(start, RIGHT, 0.5), LEFT, DT);
    expect(s.vel.x).toBeGreaterThan(0);
    expect(s.side).toBe('left');
  });

  it('左利きでは左側がフォアハンド', () => {
    const lefty: PlayerState = { ...start, handedness: 'left' };
    expect(strokeOf({ ...lefty, side: 'left' })).toBe('forehand');
    expect(strokeOf({ ...lefty, side: 'right' })).toBe('backhand');
  });
});

describe('changeEnd', () => {
  it('反対のエンドの対応する位置へ移り、止まる。構えは保つ', () => {
    const s = run(createPlayer('near'), { right: -1, forward: 1 }, 0.5);
    const moved = changeEnd(s, 'far');
    expect(moved.end).toBe('far');
    expect(moved.pos).toEqual(vec3(-s.pos.x, 0, -s.pos.z));
    expect(length(moved.vel)).toBe(0);
    expect(moved.side).toBe('left');
  });

  it('同じエンドなら何も変わらない', () => {
    const s = run(createPlayer('near'), RIGHT, 0.5);
    expect(changeEnd(s, 'near')).toEqual(s);
  });
});
