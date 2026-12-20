import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { createPlayer, type BodySide, type PlayerState } from '../../src/player/player';
import { canReach, reachContact } from '../../src/player/reach';
import { sideSign, type CourtSide } from '../../src/world/court';
import { add, vec3, type Vec3 } from '../../src/world/vec3';

const R = CONFIG.reach;
const E = 0.01;

const playerAt = (end: CourtSide, side: BodySide): PlayerState => ({ ...createPlayer(end), side });

/** 自分から見た位置（右, 高さ, 前）をワールド座標にする */
function local(p: PlayerState, right: number, y: number, forward: number): Vec3 {
  const s = sideSign(p.end);
  return add(p.pos, vec3(right * s, y, forward * s));
}

describe.each(['near', 'far'] as const)('canReach（%s）', (end) => {
  const fore = playerAt(end, 'right');
  const back = playerAt(end, 'left');

  it('構えの側は広く、逆側は体の近くだけ', () => {
    const at = (p: PlayerState, right: number): boolean => canReach(p, local(p, right, 1, 0));
    expect(at(fore, R.forehand - E)).toBe(true);
    expect(at(fore, R.forehand + E)).toBe(false);
    expect(at(fore, -R.offSide + E)).toBe(true);
    expect(at(fore, -R.offSide - E)).toBe(false);
    expect(at(back, -R.backhand + E)).toBe(true);
    expect(at(back, -R.backhand - E)).toBe(false);
    expect(at(back, R.offSide - E)).toBe(true);
    expect(at(back, R.offSide + E)).toBe(false);
  });

  it('前後と高さの上限', () => {
    for (const s of [1, -1]) {
      expect(canReach(fore, local(fore, 0, 1, s * (R.depth - E)))).toBe(true);
      expect(canReach(fore, local(fore, 0, 1, s * (R.depth + E)))).toBe(false);
    }
    expect(canReach(fore, local(fore, 0, R.height - E, 0))).toBe(true);
    expect(canReach(fore, local(fore, 0, R.height + E, 0))).toBe(false);
  });

  it('ネットの向こうのボールには届かない', () => {
    const atNet: PlayerState = { ...fore, pos: vec3(0, 0, -0.3 * sideSign(end)) };
    expect(canReach(atNet, local(atNet, 0, 1.2, 0.3 - E))).toBe(true);
    expect(canReach(atNet, local(atNet, 0, 1.2, 0.3 + E))).toBe(false);
  });
});

describe('reachContact', () => {
  const p = playerAt('near', 'right');

  it('1 回の更新で範囲を飛び越える球も見つけ、入った点を返す', () => {
    const from = local(p, 1, 1, 3);
    const to = local(p, 1, 1, -3);
    expect(canReach(p, from) || canReach(p, to)).toBe(false);
    const hit = reachContact(p, from, to)!;
    expect(hit.t).toBeCloseTo((3 - R.depth) / 6);
    expect(hit.pos.z).toBeCloseTo(p.pos.z + R.depth);
  });

  it('横や上を通り過ぎる球、手前で終わる球は null', () => {
    expect(reachContact(p, local(p, 2, 1, 3), local(p, 2, 1, -3))).toBeNull();
    expect(reachContact(p, local(p, 0, 3, 3), local(p, 0, 3, -3))).toBeNull();
    expect(reachContact(p, local(p, 0, 1, 3), local(p, 0, 1, 1))).toBeNull();
    // 各軸では範囲を通るが、同時には入らない
    expect(reachContact(p, local(p, 3, 1, 0), local(p, 0, 1, 3))).toBeNull();
  });

  it('範囲の中から始まれば t = 0。引数は変えない', () => {
    const from = local(p, 0, 1, 0);
    const to = local(p, 0, 1, 3);
    const copy = structuredClone({ p, from, to });
    expect(reachContact(p, from, to)).toEqual({ t: 0, pos: from });
    expect({ p, from, to }).toEqual(copy);
  });
});
