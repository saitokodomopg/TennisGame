import { describe, expect, it } from 'vitest';
import { idleBallState } from '../../src/physics/ball';
import { firstBounce, predict } from '../../src/physics/predict';
import { createPlayer, type PlayerState } from '../../src/player/player';
import { FEED_OFFSETS, solveFeed } from '../../src/scenes/sandbox-feed';
import { sideSign } from '../../src/world/court';
import { vec3 } from '../../src/world/vec3';

describe.each(['near', 'far'] as const)('solveFeed（%s）', (end) => {
  const sign = sideSign(end);

  it.each([
    [0, 0.3],
    [-4, 8],
    [0, 12.9],
    [8.8, 17.9],
  ])('右 %d m・ネットから %d m に立っても、ネットに触れず自分側に入る', (right, toNet) => {
    const p: PlayerState = { ...createPlayer(end), pos: vec3(right * sign, 0, -toNet * sign) };
    FEED_OFFSETS.forEach((_, n) => {
      const { from, vel, spin } = solveFeed(p, n);
      const path = predict({ ...idleBallState(), pos: from, vel, spin, mode: 'flying' }, 2);
      const bounce = firstBounce(path)!;
      const before = path.events.filter((e) => e.t <= bounce.t);
      expect(before.some((e) => e.type === 'net')).toBe(false);
      expect(bounce.zone).toMatchObject({ kind: 'court', side: end });
    });
  });

  it('同じ引数からは同じ球になる', () => {
    const p = createPlayer(end);
    expect(solveFeed(p, 2)).toEqual(solveFeed(p, 2));
  });
});
