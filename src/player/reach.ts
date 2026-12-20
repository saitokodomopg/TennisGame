import { CONFIG } from '../config';
import { sideSign } from '../world/court';
import { add, scale, sub, type Vec3 } from '../world/vec3';
import { strokeOf, type PlayerState } from './player';

/** 届く範囲の箱（自分から見た座標、足元が原点、m）。高さは地面から maxHeight まで */
export interface ReachBox {
  minRight: number;
  maxRight: number;
  minForward: number;
  maxForward: number;
  maxHeight: number;
}

export function reachBox(player: PlayerState): ReachBox {
  const R = CONFIG.reach;
  const main = R[strokeOf(player)];
  const onRight = player.side === 'right';
  const toNet = -player.pos.z * sideSign(player.end);
  return {
    minRight: onRight ? -R.offSide : -main,
    maxRight: onRight ? main : R.offSide,
    minForward: -R.depth,
    // ネット越しには打てない
    maxForward: Math.min(R.depth, toNet),
    maxHeight: R.height,
  };
}

/**
 * from から to へ動く間に、届く範囲へ入る最初の点（t は 0〜1）。入らなければ null。
 * 線分と箱の交差を調べるので、1 回の更新で箱を飛び越える速い球も見逃さない。
 */
export function reachContact(
  player: PlayerState,
  from: Vec3,
  to: Vec3,
): { t: number; pos: Vec3 } | null {
  const box = reachBox(player);
  const sign = sideSign(player.end);
  const start = sub(from, player.pos);
  const move = sub(to, from);
  const axes = [
    { p: start.x * sign, d: move.x * sign, min: box.minRight, max: box.maxRight },
    { p: start.z * sign, d: move.z * sign, min: box.minForward, max: box.maxForward },
    { p: start.y, d: move.y, min: 0, max: box.maxHeight },
  ];

  // 軸ごとに「範囲に入っている区間」を求め、すべてが重なる区間を残す
  let enter = 0;
  let exit = 1;
  for (const { p, d, min, max } of axes) {
    if (d === 0) {
      if (p < min || p > max) return null;
      continue;
    }
    const t0 = (min - p) / d;
    const t1 = (max - p) / d;
    enter = Math.max(enter, Math.min(t0, t1));
    exit = Math.min(exit, Math.max(t0, t1));
    if (enter > exit) return null;
  }
  return { t: enter, pos: add(from, scale(move, enter)) };
}

/** その瞬間に届くか */
export function canReach(player: PlayerState, ballPos: Vec3): boolean {
  return reachContact(player, ballPos, ballPos) !== null;
}
