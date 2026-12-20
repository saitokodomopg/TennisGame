import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/game/rng';
import { surfacePhysics } from '../../src/game/surfaces';
import { solveLaunch } from '../../src/game/flight';
import { SHOTS, shotKindFrom, type ServeKind, type ShotKind } from '../../src/game/shots';
import {
  NO_CONTROLS,
  SERVE_IDEAL_TIME,
  SERVE_SWING_TIME,
  World,
  type Controls,
  type Verdict,
  type WorldEvent,
} from '../../src/game/world';
import { vec3, type Vec3 } from '../../src/world/vec3';

const newWorld = (seed = 1): World => new World(surfacePhysics('hard'), new Rng(seed));

/** 相手から target へ球を出す。自分は at に立つ */
function feed(w: World, at: Vec3, target: Vec3): void {
  w.actors[0].body = { ...w.actors[0].body, pos: at };
  w.active[1] = false;
  const from = vec3(0, 1, 11);
  const l = solveLaunch(from, target, { ...SHOTS.normal, speed: 22 }, w.params);
  w.launch(from, l.vel, l.spin, 1);
}

/** 条件を満たすまで進めて、起きたことを返す */
function run(
  w: World,
  control: (n: number) => Controls,
  until: (e: WorldEvent) => boolean,
): WorldEvent[] {
  const log: WorldEvent[] = [];
  for (let n = 0; n < 1200; n++) {
    for (const e of w.step([control(n), NO_CONTROLS])) {
      log.push(e);
      if (until(e)) return log;
    }
  }
  return log;
}

const aim = vec3(0, 0, 9);
const swingAt =
  (at: number, kind: ShotKind = 'normal') =>
  (n: number): Controls => ({ ...NO_CONTROLS, aim, swing: n === at ? kind : null });

describe('打球', () => {
  const at = vec3(-0.8, 0, -12.6);

  it('構えておけば、届く範囲に来た球を自動で打つ', () => {
    const w = newWorld();
    feed(w, at, vec3(0, 0, -8));
    const log = run(w, swingAt(5), (e) => e.type === 'hit');
    expect(log.at(-1)).toMatchObject({ type: 'hit', hit: { by: 0, stroke: 'forehand' } });
  });

  it('早く構えるほど精度が上がる', () => {
    /** 打った瞬間の精度と、それが何更新目だったか */
    const play = (start: number): { quality: number; step: number } => {
      const w = newWorld();
      feed(w, at, vec3(0, 0, -8));
      let step = 0;
      const control = swingAt(start);
      const last = run(
        w,
        (n) => {
          step = n;
          return control(n);
        },
        (e) => e.type === 'hit',
      ).at(-1);
      return { quality: last?.type === 'hit' ? last.hit.quality : 0, step };
    };
    const early = play(5);
    const late = play(early.step - 14);
    expect(early.quality).toBeGreaterThan(0.8);
    expect(late.quality).toBeGreaterThan(0);
    expect(late.quality).toBeLessThan(early.quality - 0.3);
  });

  it('構えなければ打たず、2 バウンドで相手のポイントになる', () => {
    const w = newWorld();
    feed(w, at, vec3(0, 0, -8));
    const last = run(
      w,
      () => NO_CONTROLS,
      (e) => e.type === 'verdict',
    ).at(-1);
    expect(last).toMatchObject({ verdict: { type: 'point', winner: 1, reason: 'winner' } });
  });

  it('届かない球は空振りになる', () => {
    const w = newWorld();
    w.actors[0].footwork = 0;
    feed(w, vec3(-2.4, 0, -12.6), vec3(0, 0, -8));
    const log = run(w, swingAt(5), (e) => e.type === 'verdict');
    expect(log.some((e) => e.type === 'whiff')).toBe(true);
    expect(log.some((e) => e.type === 'hit')).toBe(false);
  });

  it('明らかなアウトは、構えていても見送る', () => {
    const w = newWorld();
    feed(w, vec3(-0.8, 0, -13.4), vec3(0, 0, -13.2));
    const log = run(w, swingAt(5), (e) => e.type === 'verdict');
    expect(log.some((e) => e.type === 'hit')).toBe(false);
    expect(log.at(-1)).toMatchObject({ verdict: { winner: 0, reason: 'out' } });
  });

  it('高く上がった短い球はスマッシュになる', () => {
    const w = newWorld();
    w.active[1] = false;
    w.actors[0].body = { ...w.actors[0].body, pos: vec3(0, 0, -4) };
    w.launch(vec3(0.2, 7, -3.4), vec3(0, 0, -0.4), vec3(0, 0, 0), 1);
    const last = run(w, swingAt(5), (e) => e.type === 'hit' || e.type === 'verdict').at(-1);
    expect(last).toMatchObject({ type: 'hit', hit: { stroke: 'smash' } });
  });
});

describe('サーブ', () => {
  function serve(
    box: 'deuce' | 'ad',
    target: Vec3,
    kind: ServeKind = 'spin',
    off = 0,
  ): { verdict: Verdict | null; bounce: Vec3 | null; quality: number } {
    const w = newWorld(3);
    w.active[1] = false;
    w.actors[0].body = { ...w.actors[0].body, pos: w.servePosition(0, box) };
    w.prepareServe(0, box);
    let quality = 0;
    let verdict: Verdict | null = null;
    const swingTime = SERVE_IDEAL_TIME - SERVE_SWING_TIME + off;
    run(
      w,
      (n) => ({
        ...NO_CONTROLS,
        aim: target,
        toss: n === 0,
        serve: w.actors[0].swing.phase === 'toss' && w.actors[0].swing.t >= swingTime ? kind : null,
      }),
      (e) => {
        if (e.type === 'hit') quality = e.hit.quality;
        if (e.type === 'verdict') verdict = e.verdict;
        return e.type === 'verdict';
      },
    );
    return { verdict, bounce: w.firstBounce, quality };
  }

  it('対角の区画に入ればエース、反対の区画ならフォルト', () => {
    expect(serve('deuce', vec3(-2, 0, 4.8)).verdict).toMatchObject({ reason: 'ace', winner: 0 });
    expect(serve('deuce', vec3(2, 0, 4.8)).verdict).toMatchObject({ type: 'fault' });
    expect(serve('ad', vec3(2, 0, 4.8)).verdict).toMatchObject({ reason: 'ace' });
  });

  it('打つタイミングがずれると精度が落ちる', () => {
    expect(serve('deuce', vec3(-2, 0, 4.8)).quality).toBeGreaterThan(0.95);
    expect(serve('deuce', vec3(-2, 0, 4.8), 'spin', -0.3).quality).toBeLessThan(0.6);
  });

  it('打たずに落とすと、トスをやり直せる', () => {
    const w = newWorld();
    w.prepareServe(0, 'deuce');
    const log = run(
      w,
      (n) => ({ ...NO_CONTROLS, toss: n === 0 }),
      () => false,
    );
    expect(log.map((e) => e.type)).toEqual(['toss']);
    expect(w.actors[0].swing.phase).toBe('hold');
  });
});

describe('操作と打ち方の対応', () => {
  it('Shift / Space / 右クリックの組み合わせで決まる', () => {
    const k = (shift: boolean, space: boolean, right: boolean): ShotKind =>
      shotKindFrom({ shift, space, right });
    expect(k(false, false, false)).toBe('normal');
    expect(k(false, true, false)).toBe('power');
    expect(k(true, false, false)).toBe('lob');
    expect(k(true, true, false)).toBe('bigLob');
    expect(k(false, false, true)).toBe('slice');
    expect(k(true, false, true)).toBe('drop');
  });
});
