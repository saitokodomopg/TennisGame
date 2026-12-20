import { CONFIG } from '../config';
import type { PlayerState } from '../player/player';
import { sideSign } from '../world/court';
import { add, length, scale, sub, vec3, type Vec3 } from '../world/vec3';

const R = CONFIG.playerRender;
/** 以下の寸法は身長 1.8m のときの値。身長に比例させる */
const SIZE = R.height / 1.8;
const TAU = Math.PI * 2;

/** 見た目だけの状態。移動や判定には影響しない */
export interface PoseState {
  /** 脚の動きの位相（ラジアン） */
  phase: number;
  /** 構え。-1（左）〜 +1（右） */
  stance: number;
}

export interface Limb {
  /** 付け根・関節・先 */
  root: Vec3;
  joint: Vec3;
  tip: Vec3;
}

/** 関節の位置（ワールド座標、m） */
export interface Joints {
  head: Vec3;
  chest: Vec3;
  hips: Vec3;
  leftLeg: Limb;
  rightLeg: Limb;
  leftArm: Limb;
  rightArm: Limb;
  grip: Vec3;
  racketHead: Vec3;
}

const bodySign = (side: PlayerState['side']): 1 | -1 => (side === 'right' ? 1 : -1);
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t));

export function createPose(player: PlayerState): PoseState {
  return { phase: 0, stance: bodySign(player.side) };
}

export function stepPose(pose: PoseState, player: PlayerState, dt: number): PoseState {
  // 位相は進んだ距離に応じて進めるので、速いほど脚が速く動く
  const phase = (pose.phase + (length(player.vel) * dt * TAU) / R.strideLength) % TAU;
  const target = bodySign(player.side);
  const maxChange = (2 * dt) / R.stanceBlendSeconds;
  const diff = target - pose.stance;
  const stance = Math.abs(diff) <= maxChange ? target : pose.stance + Math.sign(diff) * maxChange;
  return { phase, stance };
}

export function joints(player: PlayerState, pose: PoseState): Joints {
  const sign = sideSign(player.end);
  // ここからは自分から見た座標（x: 右、y: 高さ、z: 前）で考え、最後にワールド座標へ変換する
  const world = (p: Vec3): Vec3 =>
    add(player.pos, vec3(p.x * SIZE * sign, p.y * SIZE, p.z * SIZE * sign));

  const run = Math.min(length(player.vel) / CONFIG.player.maxSpeed, 1);
  const moveRight = (player.vel.x * sign) / CONFIG.player.maxSpeed;
  const moveForward = (player.vel.z * sign) / CONFIG.player.maxSpeed;
  // 止まっているときは腰を少し落とす
  const hipY = 0.86 + 0.05 * run;

  const leg = (s: 1 | -1): Limb => {
    const phase = pose.phase + (s > 0 ? 0 : Math.PI);
    const swing = 0.42 * Math.sin(phase);
    // 足が前へ出る間だけ持ち上げる
    const lift = 0.22 * run * Math.max(0, Math.cos(phase));
    const root = vec3(0.1 * s, hipY, 0);
    const tip = vec3((0.24 - 0.13 * run) * s + swing * moveRight, 0.05 + lift, swing * moveForward);
    const joint = add(lerp(root, tip, 0.5), vec3(0.03 * s, lift * 0.6, 0.1));
    return { root: world(root), joint: world(joint), tip: world(tip) };
  };

  const s = pose.stance;
  const dominant = bodySign(player.handedness);
  /** 1 = フォア、0 = バック */
  const fore = (s * dominant + 1) / 2;
  const grip = vec3(s * (0.4 + 0.15 * fore), 1.02, 0.2);
  // 切り替えの途中は、ラケットを立てて体の前を通す
  const racketHead = add(grip, vec3(0.42 * s, 0.26 + 0.2 * (1 - Math.abs(s)), 0));
  // 反対の手：フォアでは前に出し、バックではグリップに添える
  const freeHand = lerp(lerp(grip, racketHead, 0.2), vec3(-0.38 * dominant, 1.15, 0.26), fore);

  const arm = (side: 1 | -1): Limb => {
    const root = vec3(0.2 * side, 1.4, 0);
    const tip = side === dominant ? grip : freeHand;
    const joint = add(lerp(root, tip, 0.5), vec3(0.06 * side, -0.1, 0));
    return { root: world(root), joint: world(joint), tip: world(tip) };
  };

  return {
    head: world(vec3(0, 1.67, 0.02)),
    chest: world(vec3(0, 1.3, 0)),
    hips: world(vec3(0, hipY + 0.06, 0)),
    leftLeg: leg(-1),
    rightLeg: leg(1),
    leftArm: arm(-1),
    rightArm: arm(1),
    grip: world(grip),
    racketHead: world(racketHead),
  };
}
