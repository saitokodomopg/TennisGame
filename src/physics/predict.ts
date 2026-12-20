import { CONFIG } from '../config';
import type { Zone } from '../world/court';
import { vec3, type Vec3 } from '../world/vec3';
import {
  DEFAULT_PHYSICS,
  stepBall,
  type BallEvent,
  type BallPhysicsParams,
  type BallState,
} from './ball';

export interface TrajectoryPoint {
  /** 予測開始からの時間（秒、ゲーム内時間。timeScale はかからない） */
  t: number;
  pos: Vec3;
}

export interface Trajectory {
  points: TrajectoryPoint[];
  events: (BallEvent & { t: number })[];
}

/**
 * 現在の状態から先の弾道を予測する。実際の更新と同じ stepBall を同じ間隔で繰り返すので、結果は一致する。
 * 元の状態は変えない。ボールが止まるか場外に出たら打ち切る。
 */
export function predict(
  state: BallState,
  maxTime: number,
  dt: number = CONFIG.loop.stepSeconds,
  params: BallPhysicsParams = DEFAULT_PHYSICS,
): Trajectory {
  const points: TrajectoryPoint[] = [{ t: 0, pos: { ...state.pos } }];
  const events: Trajectory['events'] = [];
  let s = state;
  let t = 0;
  while (t < maxTime - 1e-9 && s.mode !== 'stopped' && s.mode !== 'dead') {
    const result = stepBall(s, dt, params);
    s = result.state;
    t += dt;
    points.push({ t, pos: { ...s.pos } });
    for (const e of result.events) events.push({ ...e, t });
  }
  return { points, events };
}

/** 最初のバウンド */
export function firstBounce(
  traj: Trajectory,
): { t: number; pos: Vec3; zone: Zone; inCourt: boolean } | null {
  for (const e of traj.events) {
    if (e.type === 'bounce') return { t: e.t, pos: e.pos, zone: e.zone, inCourt: e.inCourt };
  }
  return null;
}

/**
 * 指定した高さ（ボールの中心）を最初に通過する点。descending = true なら下りながら、false なら上りながら通過する点。
 * 隣り合う予測点の間を直線で補間する。
 */
export function crossingHeight(
  traj: Trajectory,
  height: number,
  descending = true,
): TrajectoryPoint | null {
  const pts = traj.points;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const crosses = descending
      ? a.pos.y >= height && b.pos.y < height
      : a.pos.y <= height && b.pos.y > height;
    if (!crosses) continue;
    const f = (height - a.pos.y) / (b.pos.y - a.pos.y);
    return {
      t: a.t + (b.t - a.t) * f,
      pos: vec3(a.pos.x + (b.pos.x - a.pos.x) * f, height, a.pos.z + (b.pos.z - a.pos.z) * f),
    };
  }
  return null;
}
