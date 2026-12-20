import { cross, length, normalize, scale, vec3, type Vec3 } from '../world/vec3';

const UP = vec3(0, 1, 0);
const RPM_TO_RAD = (2 * Math.PI) / 60;

/**
 * 進行方向に対するトップスピン（rpm）を角速度ベクトル（rad/s）にする。負の値はバックスピン。
 * 回転軸は「上 × 横方向の速度」。+z に飛ぶボールなら +x 軸まわり（ボールの上側が前へ回る）。
 */
export function topspinVector(vel: Vec3, rpm: number): Vec3 {
  const horizontal = vec3(vel.x, 0, vel.z);
  if (length(horizontal) === 0) return vec3(0, 0, 0);
  const axis = normalize(cross(UP, horizontal));
  return scale(axis, rpm * RPM_TO_RAD);
}

/** 回転の大きさ（rpm） */
export function rpmOf(spin: Vec3): number {
  return length(spin) / RPM_TO_RAD;
}
