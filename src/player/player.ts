import { CONFIG } from '../config';
import { halfDoublesWidth, halfLength, sideSign, type CourtSide } from '../world/court';
import { add, dot, length, scale, sub, vec3, type Vec3 } from '../world/vec3';
import type { MoveIntent } from './intent';

const P = CONFIG.player;

/** 自分から見た側 */
export type BodySide = 'right' | 'left';
export type Stroke = 'forehand' | 'backhand';

export interface PlayerState {
  end: CourtSide;
  /** 足元の中心（m、y = 0） */
  pos: Vec3;
  /** 速度（m/s、y = 0） */
  vel: Vec3;
  /** 構えている側 */
  side: BodySide;
  handedness: BodySide;
}

/** ベースラインの後ろ中央に、フォアハンドの構えで立つ */
export function createPlayer(end: CourtSide): PlayerState {
  return {
    end,
    pos: vec3(0, 0, -sideSign(end) * (halfLength + P.startBehindBaseline)),
    vel: vec3(0, 0, 0),
    side: P.handedness,
    handedness: P.handedness,
  };
}

export function strokeOf(s: PlayerState): Stroke {
  return s.side === s.handedness ? 'forehand' : 'backhand';
}

/** 反対のエンドの対応する位置へ移す。構えは自分から見た側なので変わらない */
export function changeEnd(s: PlayerState, end: CourtSide): PlayerState {
  if (s.end === end) return s;
  return { ...s, end, pos: vec3(-s.pos.x, 0, -s.pos.z), vel: vec3(0, 0, 0) };
}

/** 今の速度を目標へ近づける。指示がないときと逆向きのときは減速の率を使う */
function approachVelocity(vel: Vec3, target: Vec3, dt: number): Vec3 {
  const braking = length(target) === 0 || dot(vel, target) < 0;
  const maxChange = (braking ? P.deceleration : P.acceleration) * dt;
  const diff = sub(target, vel);
  const distance = length(diff);
  return distance <= maxChange ? target : add(vel, scale(diff, maxChange / distance));
}

const clamp = (v: number, min: number, max: number): number => Math.min(Math.max(v, min), max);

/** プレイヤーを dt 秒進める（純粋な関数。元の状態は変えない） */
export function stepPlayer(
  s: PlayerState,
  intent: MoveIntent,
  dt: number,
  maxSpeed: number = P.maxSpeed,
): PlayerState {
  const sign = sideSign(s.end);

  // 構えは入力の向きで決める（減速中の速度の向きには左右されない）
  let side = s.side;
  if (intent.right > 0) side = 'right';
  else if (intent.right < 0) side = 'left';

  // 斜めでも最高速度を超えないよう、指示の長さを 1 までに縮める
  const speed = maxSpeed / Math.max(1, Math.hypot(intent.right, intent.forward));
  const target = vec3(intent.right * sign * speed, 0, intent.forward * sign * speed);
  const vel = approachVelocity(s.vel, target, dt);
  const moved = add(s.pos, scale(vel, dt));

  // 範囲の制限。軸ごとに収めるので、端に沿った移動は続く
  const maxX = halfDoublesWidth + CONFIG.court.runoffSide - P.boundaryMargin;
  const back = halfLength + CONFIG.court.runoffBack - P.boundaryMargin;
  const x = clamp(moved.x, -maxX, maxX);
  const z = clamp(moved.z * sign, -back, -P.boundaryMargin) * sign;
  return {
    ...s,
    side,
    pos: vec3(x, 0, z),
    vel: vec3(x === moved.x ? vel.x : 0, 0, z === moved.z ? vel.z : 0),
  };
}
