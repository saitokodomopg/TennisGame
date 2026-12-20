import { describe, expect, it } from 'vitest';
import { BallPath } from '../../src/game/ball-path';
import { solveLaunch } from '../../src/game/flight';
import { SERVES, SHOTS } from '../../src/game/shots';
import { SURFACE_IDS, surfacePhysics } from '../../src/game/surfaces';
import { vec3, type Vec3 } from '../../src/world/vec3';

/** 実際の物理で飛ばしたときの、最初のバウンド地点 */
function land(
  from: Vec3,
  target: Vec3,
  spec: (typeof SHOTS)['normal'],
): { pos: Vec3; net: boolean } {
  const params = surfacePhysics('hard');
  const l = solveLaunch(from, target, spec, params);
  const path = new BallPath(
    { pos: from, vel: l.vel, spin: l.spin, mode: 'flying', touchingNet: false },
    1 / 120,
    params,
  );
  const n = path.bounceIndex(1)!;
  let net = false;
  for (let i = 0; i <= n; i++) net ||= path.eventsAt(i).some((e) => e.type === 'net');
  const e = path.eventsAt(n).find((ev) => ev.type === 'bounce')!;
  return { pos: e.type === 'bounce' ? e.pos : from, net };
}

describe('solveLaunch', () => {
  const targets = [vec3(0, 0, 10), vec3(3.5, 0, 9), vec3(-3.5, 0, 10.5)];
  const contacts = [vec3(0, 1, -12), vec3(3, 0.5, -12.5), vec3(-3, 1.6, -11)];

  it.each(Object.entries(SHOTS))(
    '%s は、どの打点からもネットを越えて狙いの近くに落ちる',
    (_, spec) => {
      for (const from of contacts) {
        for (const target of targets) {
          const { pos, net } = land(from, target, spec);
          expect(net).toBe(false);
          expect(Math.hypot(pos.x - target.x, pos.z - target.z)).toBeLessThan(0.35);
        }
      }
    },
  );

  it.each(Object.entries(SERVES))('サーブ %s が区画に入る', (_, spec) => {
    const { pos, net } = land(vec3(0.9, 2.9, -12), vec3(-2, 0, 5.4), spec);
    expect(net).toBe(false);
    expect(pos.x).toBeCloseTo(-2, 0);
    expect(pos.z).toBeLessThan(6.4);
  });
});

describe('コートの種類', () => {
  it('クレーは高く弾み、芝は低く速く滑る', () => {
    const after = SURFACE_IDS.map((id) => {
      const params = surfacePhysics(id);
      const from = vec3(0, 1, -12);
      const l = solveLaunch(from, vec3(0, 0, 8), SHOTS.normal, params);
      const path = new BallPath(
        { pos: from, vel: l.vel, spin: l.spin, mode: 'flying', touchingNet: false },
        1 / 120,
        params,
      );
      const s = path.stateAt(path.bounceIndex(1)!);
      return { id, up: s.vel.y, fast: s.vel.z };
    });
    const by = Object.fromEntries(after.map((a) => [a.id, a]));
    expect(by['clay']!.up).toBeGreaterThan(by['hard']!.up);
    expect(by['grass']!.up).toBeLessThan(by['hard']!.up);
    expect(by['grass']!.fast).toBeGreaterThan(by['clay']!.fast * 1.15);
  });
});
