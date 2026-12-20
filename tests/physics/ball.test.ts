import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  Ball,
  DEFAULT_PHYSICS,
  stepBall,
  type BallEvent,
  type BallPhysicsParams,
  type BallState,
} from '../../src/physics/ball';
import { topspinVector } from '../../src/physics/spin';
import { halfSinglesWidth } from '../../src/world/court';
import { vec3, type Vec3 } from '../../src/world/vec3';

const R = CONFIG.ball.radius;
const DT = CONFIG.loop.stepSeconds;
const VACUUM: BallPhysicsParams = { ...DEFAULT_PHYSICS, dragCoefficient: 0 };

function flying(pos: Vec3, vel: Vec3, spin: Vec3 = vec3(0, 0, 0)): BallState {
  return { pos, vel, spin, mode: 'flying', touchingNet: false };
}

/** seconds 秒ぶん進め、途中のイベントと状態の履歴を返す */
function run(
  state: BallState,
  seconds: number,
  params: BallPhysicsParams = DEFAULT_PHYSICS,
): { state: BallState; events: BallEvent[]; history: BallState[] } {
  let s = state;
  const events: BallEvent[] = [];
  const history: BallState[] = [];
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const r = stepBall(s, DT, params);
    s = r.state;
    events.push(...r.events);
    history.push(s);
  }
  return { state: s, events, history };
}

/** 最初のバウンドの直後まで進める */
function untilFirstBounce(state: BallState, params: BallPhysicsParams = DEFAULT_PHYSICS) {
  let s = state;
  for (let i = 0; i < 2000; i++) {
    const r = stepBall(s, DT, params);
    s = r.state;
    const bounce = r.events.find((e) => e.type === 'bounce');
    if (bounce && bounce.type === 'bounce') return { bounce, state: s };
  }
  throw new Error('バウンドしなかった');
}

/** 最初のバウンドの後の最高点（ボールの下端の高さ） */
function apexAfterFirstBounce(state: BallState): number {
  const after = untilFirstBounce(state).state;
  let max = 0;
  for (const s of run(after, 3).history) {
    if (s.mode !== 'flying') break;
    max = Math.max(max, s.pos.y - R);
    if (s.vel.y < 0 && s.pos.y - R < max - 0.01) break;
  }
  return max;
}

describe('飛行', () => {
  it('真空では自由落下が理論値と一致する', () => {
    const { state } = run(flying(vec3(0, 10, -5), vec3(0, 0, 0)), 1, VACUUM);
    expect(state.pos.y).toBeCloseTo(10 - 0.5 * 9.81, 1);
  });

  it('空気抵抗があると、同じ初速で飛距離が短くなる', () => {
    const start = flying(vec3(0, 1, -11), vec3(0, 5, 18));
    const withDrag = untilFirstBounce(start).bounce.pos.z;
    const vacuum = untilFirstBounce(start, VACUUM).bounce.pos.z;
    expect(withDrag).toBeLessThan(vacuum - 1);
  });

  it('同じ初速で、トップスピンは手前に、バックスピンは奥に落ちる', () => {
    const vel = vec3(0, 4, 25);
    const pos = vec3(0, 1, -11.5);
    const top = untilFirstBounce(flying(pos, vel, topspinVector(vel, 2000))).bounce.pos.z;
    const flat = untilFirstBounce(flying(pos, vel)).bounce.pos.z;
    const back = untilFirstBounce(flying(pos, vel, topspinVector(vel, -2000))).bounce.pos.z;
    expect(top).toBeLessThan(flat - 0.5);
    expect(back).toBeGreaterThan(flat + 0.5);
  });

  it('同じ初期状態から 2 回計算すると完全に一致する', () => {
    const vel = vec3(1, 5, 28);
    const start = flying(vec3(0, 1, -11), vel, topspinVector(vel, 1500));
    expect(run(start, 3).history).toEqual(run(start, 3).history);
  });

  it('元の状態は変えない', () => {
    const start = flying(vec3(0, 1, -11), vec3(0, 5, 25));
    const copy = structuredClone(start);
    stepBall(start, DT);
    expect(start).toEqual(copy);
  });
});

describe('バウンド', () => {
  it('ITF のバウンド試験: 2.54m から落とすと 1.30〜1.50m 跳ねる', () => {
    const apex = apexAfterFirstBounce(flying(vec3(0, 2.54 + R, -5), vec3(0, 0, 0)));
    expect(apex).toBeGreaterThan(1.3);
    expect(apex).toBeLessThan(1.5);
  });

  it('バウンド後の前向き速度: トップスピン ＞ 無回転 ＞ バックスピン', () => {
    const vel = vec3(0, -8, 20);
    const pos = vec3(0, 0.5, -5);
    const after = (rpm: number) =>
      untilFirstBounce(flying(pos, vel, topspinVector(vel, rpm))).state.vel.z;
    expect(after(2500)).toBeGreaterThan(after(0));
    expect(after(0)).toBeGreaterThan(after(-2500));
  });

  it('同じ初速で打つと、トップスピンはバックスピンより高く跳ねる（急な角度で落ちてくるため）', () => {
    const vel = vec3(0, 4, 25);
    const pos = vec3(0, 1, -11.5);
    const top = apexAfterFirstBounce(flying(pos, vel, topspinVector(vel, 2500)));
    const back = apexAfterFirstBounce(flying(pos, vel, topspinVector(vel, -2500)));
    expect(top).toBeGreaterThan(back);
  });

  it('バウンドの地点と区画をイベントで知らせる', () => {
    const { bounce } = untilFirstBounce(flying(vec3(1, 1, -5), vec3(0, 0, 0)));
    expect(bounce.pos.x).toBeCloseTo(1);
    expect(bounce.pos.y).toBeCloseTo(R);
    expect(bounce.pos.z).toBeCloseTo(-5);
    expect(bounce.zone).toEqual({ kind: 'court', side: 'near', serviceBox: 'deuce' });
    expect(bounce.inCourt).toBe(true);
  });

  it('ライン判定: 中心がラインの外側の端から 3cm 外ならイン、4cm 外ならアウト', () => {
    const at = (x: number) => untilFirstBounce(flying(vec3(x, 1, -8), vec3(0, 0, 0))).bounce;
    expect(at(halfSinglesWidth + 0.03).inCourt).toBe(true);
    expect(at(halfSinglesWidth + 0.04).inCourt).toBe(false);
  });

  it('跳ねなくなったら転がり、やがて止まる', () => {
    const { state } = run(flying(vec3(0, 0.5, -5), vec3(0, 0, 3)), 15);
    expect(state.mode).toBe('stopped');
    expect(state.pos.y).toBeCloseTo(R);
  });

  it('アウトエリアの外に出たら dead になり、イベントを出す', () => {
    const { state, events } = run(flying(vec3(0, 1, 5), vec3(0, 3, 30)), 3);
    expect(state.mode).toBe('dead');
    expect(events.filter((e) => e.type === 'dead')).toHaveLength(1);
  });
});

describe('ネット', () => {
  const netEvents = (events: BallEvent[]) => events.filter((e) => e.type === 'net');

  it('ネットの低い位置に当たると、打った側に落ちてイベントを出す', () => {
    const { state, events } = run(flying(vec3(0, 0.5, -3), vec3(0, 0, 20)), 3);
    expect(netEvents(events)).toHaveLength(1);
    expect(state.pos.z).toBeLessThan(0);
  });

  it('ネットの十分上を通ると、イベントは出ない', () => {
    const { events, history } = run(flying(vec3(0, 1.5, -3), vec3(0, 0, 20)), 0.4);
    expect(netEvents(events)).toHaveLength(0);
    expect(history.at(-1)!.pos.z).toBeGreaterThan(0);
  });

  it('ポストの外を通ると、ネットに当たらない', () => {
    const { events, history } = run(flying(vec3(6.6, 0.5, -3), vec3(0, 0, 20)), 0.3);
    expect(netEvents(events)).toHaveLength(0);
    expect(history.at(-1)!.pos.z).toBeGreaterThan(0);
  });

  it('70 m/s でもネットをすり抜けない', () => {
    const { state, events } = run(flying(vec3(0, 0.5, -5), vec3(0, 0, 70)), 2);
    expect(netEvents(events)).toHaveLength(1);
    expect(state.pos.z).toBeLessThan(0);
  });

  it('白帯をかすめると勢いが落ち、イベントは 1 回だけ', () => {
    // 白帯（0.914m）の少し上をボールの下側がかすめる高さで打つ
    const start = flying(vec3(0, 0.914 + R * 0.5 + 0.049, -1), vec3(0, 0, 10));
    const { events, history } = run(start, 1.5);
    expect(netEvents(events)).toHaveLength(1);
    const afterNet = history.find((s) => s.touchingNet)!;
    expect(Math.hypot(afterNet.vel.x, afterNet.vel.y, afterNet.vel.z)).toBeLessThan(9);
  });
});

describe('Ball', () => {
  it('launch で飛び始め、update ごとにその間のイベントを持つ', () => {
    const ball = new Ball();
    expect(ball.state.mode).toBe('dead');
    ball.launch(vec3(0, 1, -5), vec3(0, 0, 0), vec3(0, 0, 0));
    expect(ball.state.mode).toBe('flying');
    let bounced = false;
    for (let i = 0; i < 120 && !bounced; i++) {
      ball.update(DT);
      bounced = ball.events.some((e) => e.type === 'bounce');
    }
    expect(bounced).toBe(true);
    ball.update(DT);
    expect(ball.events.some((e) => e.type === 'bounce')).toBe(false);
  });
});
