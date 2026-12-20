import type { Click } from '../core/input';
import type { BallState } from '../physics/ball';
import { CONFIG } from '../config';
import { stepBall } from '../physics/ball';
import { topspinVector } from '../physics/spin';
import { add, dot, normalize, scale, sub, vec3, type Vec3 } from '../world/vec3';

/**
 * 動作確認用の仮の打ち出し（ball-physics 要件 9.1）。
 * 正式な打ち出しの計算は shot-system で設計し、このファイルは置き換える。
 */

export type SandboxShotKind = 'normal' | 'lob' | 'power' | 'bigLob';

export const SANDBOX_PRESETS: Record<SandboxShotKind, { angleDeg: number; rpm: number }> = {
  normal: { angleDeg: 8, rpm: 1800 },
  lob: { angleDeg: 28, rpm: 600 },
  power: { angleDeg: 5, rpm: 2500 },
  bigLob: { angleDeg: 45, rpm: 300 },
};

const MIN_SPEED = 5;
const MAX_SPEED = 70;
/** 70 m/s の範囲を 2^18 分割（約 0.0003 m/s 刻み）。これ以上は精度が変わらない */
const ITERATIONS = 18;
const STEP = CONFIG.loop.stepSeconds;
const PREDICT_SECONDS = 6;
const REACH_TOLERANCE = 0.3;

export function shotKindOf(click: Click): SandboxShotKind {
  if (click.shift && click.space) return 'bigLob';
  if (click.shift) return 'lob';
  if (click.space) return 'power';
  return 'normal';
}

export interface SandboxLaunch {
  vel: Vec3;
  spin: Vec3;
  /** 狙った地点の近く（30cm 以内）に落とせるか */
  reachable: boolean;
}

function launchState(from: Vec3, dir: Vec3, speed: number, kind: SandboxShotKind): BallState {
  const { angleDeg, rpm } = SANDBOX_PRESETS[kind];
  const a = (angleDeg * Math.PI) / 180;
  const vel = add(scale(dir, speed * Math.cos(a)), vec3(0, speed * Math.sin(a), 0));
  return { pos: from, vel, spin: topspinVector(vel, rpm), mode: 'flying', touchingNet: false };
}

/** 最初のバウンドまでの、打つ方向に沿った距離（バウンドせずに場外へ出たら Infinity = 遠すぎる） */
function carry(from: Vec3, dir: Vec3, speed: number, kind: SandboxShotKind): number {
  // 最初のバウンドで打ち切る（バウンド後の転がりまで計算しない）
  let s = launchState(from, dir, speed, kind);
  for (let t = 0; t < PREDICT_SECONDS && s.mode === 'flying'; t += STEP) {
    const r = stepBall(s, STEP);
    s = r.state;
    const bounce = r.events.find((e) => e.type === 'bounce');
    if (bounce) return dot(sub(bounce.pos, from), dir);
  }
  return Infinity;
}

/** 決めた角度と回転で、最初のバウンドが target に来る速さを二分探索で求める */
export function solveSandboxLaunch(from: Vec3, target: Vec3, kind: SandboxShotKind): SandboxLaunch {
  const dir = normalize(vec3(target.x - from.x, 0, target.z - from.z));
  const distance = dot(sub(target, from), dir);

  let lo = MIN_SPEED;
  let hi = MAX_SPEED;
  for (let i = 0; i < ITERATIONS; i++) {
    const mid = (lo + hi) / 2;
    if (carry(from, dir, mid, kind) < distance) lo = mid;
    else hi = mid;
  }
  // 遠すぎる狙いでは、場外に出ずに落とせる最も遠い速さに収束する
  const speed = lo;
  const reachable = Math.abs(carry(from, dir, speed, kind) - distance) < REACH_TOLERANCE;
  const state = launchState(from, dir, speed, kind);
  return { vel: state.vel, spin: state.spin, reachable };
}
