import { describe, expect, it } from 'vitest';
import { createActor } from '../../src/game/actor';
import { Bone, BONE_COUNT, buildBody } from '../../src/render/human/anatomy';
import { poseBones } from '../../src/render/human/bones';
import { surfaceOf } from '../../src/render/human/surface';
import { createPose, skeleton, stepPose } from '../../src/render/rig';
import { length, sub, vec3, type Vec3 } from '../../src/world/vec3';

describe('surfaceOf', () => {
  it('球の表面に頂点が乗り、法線が外を向く', () => {
    const r = 0.1;
    const s = surfaceOf(
      (x, y, z) => Math.hypot(x, y, z) - r,
      [-0.13, -0.13, -0.13],
      [0.13, 0.13, 0.13],
      0.02,
    );
    expect(s.open.length).toBeGreaterThan(50);
    for (let i = 0; i < s.positions.length; i += 3) {
      const [x, y, z] = [s.positions[i]!, s.positions[i + 1]!, s.positions[i + 2]!];
      expect(Math.abs(Math.hypot(x, y, z) - r)).toBeLessThan(0.002);
      const out = x * s.normals[i]! + y * s.normals[i + 1]! + z * s.normals[i + 2]!;
      expect(out / r).toBeGreaterThan(0.98);
    }
  });

  it('穴のない閉じた網になる', () => {
    const s = surfaceOf(
      (x, y, z) => Math.hypot(x, y, z) - 0.1,
      [-0.13, -0.13, -0.13],
      [0.13, 0.13, 0.13],
      0.02,
    );
    const edges = new Map<string, number>();
    for (let i = 0; i < s.indices.length; i += 3) {
      for (const [a, b] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ] as const) {
        const key = [s.indices[i + a]!, s.indices[i + b]!].sort((p, q) => p - q).join('-');
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    expect([...edges.values()].every((n) => n === 2)).toBe(true);
  });
});

describe('buildBody', () => {
  it.each([false, true])(
    '壊れた頂点がなく、骨の重みの合計が 1 になる（female=%s）',
    (female) => {
      const m = buildBody({ female, hair: 'ponytail', headwear: 'visor' });
      const count = m.positions.length / 3;
      expect(m.positions.every(Number.isFinite) && m.normals.every(Number.isFinite)).toBe(true);
      expect(m.indices.every((i) => i >= 0 && i < count)).toBe(true);
      expect(m.bones.every((b) => b >= 0 && b < BONE_COUNT)).toBe(true);
      let worst = 0;
      for (let i = 0; i < count; i++) {
        const sum = [0, 1, 2, 3].reduce((n, k) => n + m.weights[i * 4 + k]!, 0);
        worst = Math.max(worst, Math.abs(sum - 1));
      }
      expect(worst).toBeLessThan(1e-6);
    },
    20000,
  );
});

describe('poseBones', () => {
  const apply = (m: Float32Array, bone: number, p: Vec3): Vec3 => {
    const row = (r: number): number => {
      const o = bone * 12 + r * 4;
      return m[o]! * p.x + m[o + 1]! * p.y + m[o + 2]! * p.z + m[o + 3]!;
    };
    return vec3(row(0), row(1), row(2));
  };

  it.each([
    ['near', 'right'],
    ['far', 'right'],
    ['near', 'left'],
    ['far', 'left'],
  ] as const)('%s 側・%s 利きで、骨が関節の位置につながる', (end, handedness) => {
    const actor = createActor(end);
    actor.body = { ...actor.body, pos: vec3(1, 0, 2), handedness, side: handedness };
    let pose = createPose();
    for (let i = 0; i < 60; i++) pose = stepPose(pose, actor, null, 'play', 1.1, 1 / 60);
    const k = skeleton(pose, actor.body, 1.1, actor.body.pos);
    const { matrices, gripping } = poseBones(k, 1.1);
    expect(matrices.every(Number.isFinite)).toBe(true);
    expect(length(sub(apply(matrices, Bone.racket, vec3(0, 0, 0)), k.hand))).toBeLessThan(1e-4);
    const knee = apply(matrices, Bone.thighR, vec3(0.095, 0.48, 0));
    expect(length(sub(knee, k.rightLeg.joint))).toBeLessThan(1e-3);
    const elbow = apply(matrices, Bone.upperR, vec3(0.185 + 0.82 * 0.3, 1.41 - 0.5724 * 0.3, 0));
    expect(length(sub(elbow, k.rightArm.joint))).toBeLessThan(2e-3);
    // 構えているときは、反対の手をラケットに添える
    expect(gripping).toBe(true);
  });
});
