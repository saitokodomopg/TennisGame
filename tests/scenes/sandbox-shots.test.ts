import { describe, expect, it } from 'vitest';
import { firstBounce, predict } from '../../src/physics/predict';
import {
  shotKindOf,
  solveSandboxLaunch,
  type SandboxShotKind,
} from '../../src/scenes/sandbox-shots';
import { vec3 } from '../../src/world/vec3';

const FROM = vec3(0, 1, -12);
const KINDS: SandboxShotKind[] = ['normal', 'lob', 'power', 'bigLob'];

describe('solveSandboxLaunch', () => {
  it.each(KINDS)('届く狙いでは、最初のバウンドが狙いから 30cm 以内（%s）', (kind) => {
    const target = vec3(2, 0, 8);
    const launch = solveSandboxLaunch(FROM, target, kind);
    expect(launch.reachable).toBe(true);
    const bounce = firstBounce(
      predict(
        { pos: FROM, vel: launch.vel, spin: launch.spin, mode: 'flying', touchingNet: false },
        6,
      ),
    )!;
    expect(Math.hypot(bounce.pos.x - target.x, bounce.pos.z - target.z)).toBeLessThan(0.3);
  });

  it('遠すぎる狙いでは reachable が false で、場外に出ずに奥へ落ちる', () => {
    const launch = solveSandboxLaunch(FROM, vec3(0, 0, 200), 'normal');
    expect(launch.reachable).toBe(false);
    const bounce = firstBounce(
      predict(
        { pos: FROM, vel: launch.vel, spin: launch.spin, mode: 'flying', touchingNet: false },
        6,
      ),
    )!;
    expect(bounce.pos.z).toBeGreaterThan(12);
  });
});

describe('shotKindOf', () => {
  it('クリックの種類からショットを決める', () => {
    expect(shotKindOf({ x: 0, y: 0, shift: false, space: false })).toBe('normal');
    expect(shotKindOf({ x: 0, y: 0, shift: true, space: false })).toBe('lob');
    expect(shotKindOf({ x: 0, y: 0, shift: false, space: true })).toBe('power');
    expect(shotKindOf({ x: 0, y: 0, shift: true, space: true })).toBe('bigLob');
  });
});
