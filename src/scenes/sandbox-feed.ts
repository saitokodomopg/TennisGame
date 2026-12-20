import type { PlayerState } from '../player/player';
import { halfLength, halfSinglesWidth, sideSign } from '../world/court';
import { vec3, type Vec3 } from '../world/vec3';
import { solveSandboxLaunch } from './sandbox-shots';

/**
 * 動作確認用の仮の球出し（player-movement 要件 7.3）。後続 spec で削除する。
 */

/** 左右のずれ（自分から見た右が正、m）。順番に使う */
export const FEED_OFFSETS = [1, -2.5, 4, -1, 2.5, -4] as const;
const FEED_HEIGHT = 1;
const SIDE_MARGIN = 0.3;
/** バウンドさせる地点：プレイヤーの 4m 前。ただしネットから 7〜11m の間 */
const BOUNCE_AHEAD = 4;
const MIN_FROM_NET = 7;
const MAX_FROM_NET = 11;

/** n 回目の球出し。同じ n と同じプレイヤーの位置からは同じ球になる */
export function solveFeed(player: PlayerState, n: number): { from: Vec3; vel: Vec3; spin: Vec3 } {
  const sign = sideSign(player.end);
  const maxRight = halfSinglesWidth - SIDE_MARGIN;
  const offset = FEED_OFFSETS[n % FEED_OFFSETS.length]!;
  const right = Math.min(Math.max(player.pos.x * sign + offset, -maxRight), maxRight);
  const ahead = -player.pos.z * sign - BOUNCE_AHEAD;
  const fromNet = Math.min(Math.max(ahead, MIN_FROM_NET), MAX_FROM_NET);
  const from = vec3(0, FEED_HEIGHT, sign * halfLength);
  const target = vec3(right * sign, 0, -fromNet * sign);
  const { vel, spin } = solveSandboxLaunch(from, target, 'normal');
  return { from, vel, spin };
}
