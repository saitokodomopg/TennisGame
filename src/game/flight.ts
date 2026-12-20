import type { BallPhysicsParams } from '../physics/ball';
import { netHeightAt } from '../world/court';
import { vec3, type Vec3 } from '../world/vec3';

/** 打ち出しの計算に使う回転。top: 順回転（負なら逆回転）、side: 横回転（正なら右へ曲がる）。rpm */
export interface SpinSpec {
  top: number;
  side: number;
}

export interface Flight {
  x: number;
  z: number;
  time: number;
  /** ネット上端とボールの下端の差（m）。ネットを越えない弾道では null */
  clearance: number | null;
}

const STEP = 1 / 120;
const MAX_TIME = 7;
const RPM = (2 * Math.PI) / 60;

export function launchVelocity(speed: number, pitch: number, yaw: number): Vec3 {
  const h = speed * Math.cos(pitch);
  return vec3(h * Math.sin(yaw), speed * Math.sin(pitch), h * Math.cos(yaw));
}

/** 進行方向（yaw）に合わせて回転を角速度ベクトルにする */
export function spinVector(yaw: number, spin: SpinSpec): Vec3 {
  return vec3(Math.cos(yaw) * spin.top * RPM, spin.side * RPM, -Math.sin(yaw) * spin.top * RPM);
}

/**
 * 最初に地面へ落ちるまでの飛行だけを手早く計算する（ネットとの衝突は考えない）。
 * 打ち出しを探すときに何十回も呼ぶため、ベクトルを作らず数値だけで計算する。
 */
export function fly(
  from: Vec3,
  speed: number,
  pitch: number,
  yaw: number,
  spin: SpinSpec,
  p: BallPhysicsParams,
): Flight {
  const v0 = launchVelocity(speed, pitch, yaw);
  const w0 = spinVector(yaw, spin);
  let { x, y, z } = from;
  let vx = v0.x;
  let vy = v0.y;
  let vz = v0.z;
  const wLen0 = Math.hypot(w0.x, w0.y, w0.z);
  const area = Math.PI * p.radius * p.radius;
  const k = (0.5 * p.airDensity * area) / p.mass;
  const kd = k * p.dragCoefficient;
  let clearance: number | null = null;
  let t = 0;
  while (t < MAX_TIME) {
    const v = Math.hypot(vx, vy, vz);
    let ax = -kd * v * vx;
    let ay = -kd * v * vy - p.gravity;
    let az = -kd * v * vz;
    if (wLen0 > 0 && v > 0) {
      const w = wLen0 * Math.exp(-p.spinDecayPerSecond * t);
      const cx = w0.y * vz - w0.z * vy;
      const cy = w0.z * vx - w0.x * vz;
      const cz = w0.x * vy - w0.y * vx;
      const cl = Math.hypot(cx, cy, cz);
      if (cl > 0) {
        const lift = (k * v * v) / (2 + v / (p.radius * w)) / cl;
        ax += cx * lift;
        ay += cy * lift;
        az += cz * lift;
      }
    }
    const px = x;
    const py = y;
    const pz = z;
    x += vx * STEP + 0.5 * ax * STEP * STEP;
    y += vy * STEP + 0.5 * ay * STEP * STEP;
    z += vz * STEP + 0.5 * az * STEP * STEP;
    vx += ax * STEP;
    vy += ay * STEP;
    vz += az * STEP;
    t += STEP;
    if (clearance === null && pz !== 0 && pz * z <= 0) {
      const f = pz / (pz - z);
      const nx = px + (x - px) * f;
      clearance = py + (y - py) * f - p.radius - netHeightAt(nx);
    }
    if (y <= p.radius) {
      const f = py > y ? (py - p.radius) / (py - y) : 1;
      return { x: px + (x - px) * f, z: pz + (z - pz) * f, time: t - STEP * (1 - f), clearance };
    }
  }
  return { x, z, time: t, clearance };
}

export interface LaunchSpec {
  /** 'speed'：速さを決めて角度を探す / 'angle'：角度を決めて速さを探す */
  mode: 'speed' | 'angle';
  /** m/s（angle モードでは使わない） */
  speed: number;
  /** ラジアン（speed モードでは使わない） */
  pitch: number;
  spin: SpinSpec;
  /** ネットを越えるときに空けたい高さ（m） */
  clearance: number;
}

export interface Launch {
  speed: number;
  pitch: number;
  yaw: number;
  vel: Vec3;
  spin: Vec3;
  landing: Vec3;
  time: number;
}

const DEG = Math.PI / 180;

/** target に落ちる打ち出しを探す。ネットを越えられないときは、越えられるまで緩い球にする */
export function solveLaunch(
  from: Vec3,
  target: Vec3,
  spec: LaunchSpec,
  params: BallPhysicsParams,
): Launch {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const distance = Math.hypot(dx, dz);
  const baseYaw = Math.atan2(dx, dz);
  let yaw = baseYaw;
  let speed = spec.speed;
  let pitch = spec.pitch;
  let result: Flight = { x: target.x, z: target.z, time: 0, clearance: null };
  const spin = spec.spin;

  const shoot = (): Flight => fly(from, speed, pitch, yaw, spin, params);
  /** 打ち出し方向に沿った飛距離 */
  const carry = (f: Flight): number =>
    ((f.x - from.x) * dx + (f.z - from.z) * dz) / Math.max(distance, 1e-6);

  const solveDistance = (): void => {
    if (spec.mode === 'speed') {
      let lo = -35 * DEG;
      let hi = 38 * DEG;
      for (let i = 0; i < 16; i++) {
        pitch = (lo + hi) / 2;
        if (carry(shoot()) < distance) lo = pitch;
        else hi = pitch;
      }
    } else {
      let lo = 2;
      let hi = 60;
      for (let i = 0; i < 16; i++) {
        speed = (lo + hi) / 2;
        if (carry(shoot()) < distance) lo = speed;
        else hi = speed;
      }
    }
    result = shoot();
  };

  for (let attempt = 0; attempt < 24; attempt++) {
    solveDistance();
    // 横回転で曲がる分だけ、狙う向きをずらす
    const miss = Math.atan2(result.x - from.x, result.z - from.z) - baseYaw;
    if (Math.abs(miss) > 0.002) {
      yaw -= Math.atan2(Math.sin(miss), Math.cos(miss));
      solveDistance();
    }
    if (result.clearance === null || result.clearance >= spec.clearance) break;
    if (spec.mode === 'speed') speed *= 0.95;
    else pitch = Math.min(pitch + 3 * DEG, 75 * DEG);
  }

  return {
    speed,
    pitch,
    yaw,
    vel: launchVelocity(speed, pitch, yaw),
    spin: spinVector(yaw, spin),
    landing: vec3(result.x, 0, result.z),
    time: result.time,
  };
}
