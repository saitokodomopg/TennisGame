import { describe, expect, it } from 'vitest';
import { rpmOf, topspinVector } from '../../src/physics/spin';
import { vec3 } from '../../src/world/vec3';

describe('topspinVector', () => {
  it('+z に飛ぶボールのトップスピンは +x 軸まわり', () => {
    const s = topspinVector(vec3(0, 3, 20), 1000);
    expect(s.x).toBeGreaterThan(0);
    expect(s.y).toBeCloseTo(0);
    expect(s.z).toBeCloseTo(0);
  });

  it('-z に飛ぶボールのトップスピンは -x 軸まわり', () => {
    expect(topspinVector(vec3(0, 3, -20), 1000).x).toBeLessThan(0);
  });

  it('バックスピンは逆向き', () => {
    expect(topspinVector(vec3(0, 3, 20), -1000).x).toBeLessThan(0);
  });

  it('真上に飛ぶ場合は回転なし', () => {
    expect(topspinVector(vec3(0, 10, 0), 1000)).toEqual(vec3(0, 0, 0));
  });
});

describe('rpmOf', () => {
  it('rpm に換算する', () => {
    expect(rpmOf(topspinVector(vec3(1, 0, 1), 2400))).toBeCloseTo(2400);
    expect(rpmOf(topspinVector(vec3(1, 0, 1), -600))).toBeCloseTo(600);
  });
});
