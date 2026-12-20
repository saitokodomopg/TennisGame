import { CONFIG } from '../config';
import {
  classifyPoint,
  halfDoublesWidth,
  halfLength,
  netHeightAt,
  postX,
  type Zone,
} from '../world/court';
import { add, cross, dot, length, normalize, scale, sub, vec3, type Vec3 } from '../world/vec3';

export type BallMode = 'flying' | 'rolling' | 'stopped' | 'dead';

export interface BallState {
  /** 中心の位置（m）。地面に接しているとき y = 半径 */
  pos: Vec3;
  /** 速度（m/s） */
  vel: Vec3;
  /** 角速度ベクトル（rad/s） */
  spin: Vec3;
  mode: BallMode;
  /** ネットに触れている最中か（1 回の通過でイベントを 1 回にするため） */
  touchingNet: boolean;
}

export type BallEvent =
  | { type: 'bounce'; pos: Vec3; zone: Zone; inCourt: boolean }
  | { type: 'net'; pos: Vec3 }
  | { type: 'wall'; pos: Vec3 }
  | { type: 'dead' };

/** 物理計算に使う値。テストで差し替えられるようにまとめる */
export interface BallPhysicsParams {
  radius: number;
  mass: number;
  dragCoefficient: number;
  airDensity: number;
  gravity: number;
  spinDecayPerSecond: number;
  maxSubstepDistance: number;
  rollingBounceSpeed: number;
  rollingDeceleration: number;
  stopSpeed: number;
  restitution: number;
  friction: number;
  netRestitution: number;
  netTangentialDamping: number;
  /** true なら、アウトエリアの端を壁として跳ね返す（false / 省略時はそこで計算を止める） */
  walls?: boolean;
  /** バウンドで前へ進む速さが残る割合（球足。省略時は 1） */
  pace?: number;
}

export const DEFAULT_PHYSICS: BallPhysicsParams = {
  ...CONFIG.ball,
  restitution: CONFIG.surface.restitution,
  friction: CONFIG.surface.friction,
  netRestitution: CONFIG.net.restitution,
  netTangentialDamping: CONFIG.net.tangentialDamping,
};

/** 小ステップの分割数の上限（70 m/s でも足りる数） */
const MAX_SUBSTEPS = 64;
/** 薄い球殻の慣性モーメント係数（I = ⅔ m r²） */
const INERTIA_FACTOR = 2 / 3;

/** アウトエリアの外か（ここを出たら計算を止める） */
function isOutsideArea(p: Vec3): boolean {
  return (
    Math.abs(p.x) > halfDoublesWidth + CONFIG.court.runoffSide ||
    Math.abs(p.z) > halfLength + CONFIG.court.runoffBack
  );
}

export function cloneState(s: BallState): BallState {
  return { ...s, pos: { ...s.pos }, vel: { ...s.vel }, spin: { ...s.spin } };
}

/** 重力・空気抵抗・マグヌス効果による加速度 */
function acceleration(vel: Vec3, spin: Vec3, p: BallPhysicsParams): Vec3 {
  let a = vec3(0, -p.gravity, 0);
  const v = length(vel);
  if (v === 0) return a;
  const area = Math.PI * p.radius * p.radius;
  const kd = (0.5 * p.airDensity * area * p.dragCoefficient) / p.mass;
  a = add(a, scale(vel, -kd * v));

  const w = length(spin);
  const dir = cross(spin, vel);
  if (w > 0 && length(dir) > 0) {
    // テニスボールの揚力係数の実験式。回転が速いほど大きい
    const cl = 1 / (2 + v / (p.radius * w));
    const kl = (0.5 * p.airDensity * area * cl) / p.mass;
    a = add(a, scale(normalize(dir), kl * v * v));
  }
  return a;
}

/**
 * ネットとの衝突。ネットを「z = 0 の面で、高さ 0〜上端の板」として扱い、
 * 板の部分は z 方向に、上端（白帯）付近は上端からの向きに押し返す。
 */
function collideNet(s: BallState, p: BallPhysicsParams, events: BallEvent[]): void {
  const r = p.radius;
  if (Math.abs(s.pos.x) > postX) {
    s.touchingNet = false;
    return;
  }
  const top = netHeightAt(s.pos.x);
  let dist: number;
  let n: Vec3;
  if (s.pos.y <= top) {
    dist = Math.abs(s.pos.z);
    const side = s.pos.z !== 0 ? Math.sign(s.pos.z) : -Math.sign(s.vel.z) || 1;
    n = vec3(0, 0, side);
  } else {
    const dy = s.pos.y - top;
    dist = Math.hypot(dy, s.pos.z);
    n = normalize(vec3(0, dy, s.pos.z));
  }

  if (dist >= r) {
    if (dist > r * 1.5) s.touchingNet = false;
    return;
  }

  const vn = dot(s.vel, n);
  if (vn < 0) {
    const tangential = sub(s.vel, scale(n, vn));
    s.vel = add(scale(tangential, p.netTangentialDamping), scale(n, -p.netRestitution * vn));
    if (!s.touchingNet) events.push({ type: 'net', pos: { ...s.pos } });
  }
  s.touchingNet = true;
  // ネットから半径の距離まで押し戻す
  s.pos = add(s.pos, scale(n, r - dist));
}

const WALL_RESTITUTION = 0.35;

/** アウトエリアの端の壁で跳ね返す */
function collideWalls(s: BallState, p: BallPhysicsParams, events: BallEvent[]): void {
  const maxX = halfDoublesWidth + CONFIG.court.runoffSide - p.radius;
  const maxZ = halfLength + CONFIG.court.runoffBack - p.radius;
  const { pos, vel } = s;
  const hitX = Math.abs(pos.x) > maxX;
  const hitZ = Math.abs(pos.z) > maxZ;
  if (!hitX && !hitZ) return;
  s.pos = vec3(
    hitX ? Math.sign(pos.x) * maxX : pos.x,
    pos.y,
    hitZ ? Math.sign(pos.z) * maxZ : pos.z,
  );
  s.vel = vec3(
    hitX ? -vel.x * WALL_RESTITUTION : vel.x * 0.8,
    vel.y * 0.8,
    hitZ ? -vel.z * WALL_RESTITUTION : vel.z * 0.8,
  );
  s.spin = scale(s.spin, 0.3);
  events.push({ type: 'wall', pos: { ...s.pos } });
}

/** 地面でのバウンド。prev は接地前の位置 */
function bounce(s: BallState, prev: Vec3, p: BallPhysicsParams, events: BallEvent[]): void {
  const r = p.radius;
  // 前の位置と今の位置を直線で結び、y = r になる点を接地点にする
  const denom = prev.y - s.pos.y;
  const t = denom > 0 ? Math.min(Math.max((prev.y - r) / denom, 0), 1) : 1;
  const contact = vec3(prev.x + (s.pos.x - prev.x) * t, r, prev.z + (s.pos.z - prev.z) * t);

  const vyBefore = s.vel.y;
  const e = p.restitution;
  const vy = -e * vyBefore;

  // 接地点の滑り速度と摩擦
  let vt = vec3(s.vel.x, 0, s.vel.z);
  let spin = s.spin;
  const rn = vec3(0, -r, 0);
  const u = add(vt, cross(spin, rn));
  const ul = length(u);
  if (ul > 0) {
    // 左: 接地中ずっと滑る場合 / 右: 途中で滑りが止まって転がる場合
    const j = Math.min(p.friction * (1 + e) * Math.abs(vyBefore), ul / (1 + 1 / INERTIA_FACTOR));
    const dv = scale(normalize(u), -j);
    vt = add(vt, dv);
    spin = add(spin, scale(cross(rn, dv), 1 / (INERTIA_FACTOR * r * r)));
  }

  if (p.pace !== undefined) vt = scale(vt, p.pace);

  s.pos = contact;
  s.spin = spin;
  const zone = classifyPoint(contact.x, contact.z, r);
  events.push({ type: 'bounce', pos: { ...contact }, zone, inCourt: zone.kind === 'court' });

  if (vy < p.rollingBounceSpeed) {
    s.mode = 'rolling';
    s.vel = vt;
  } else {
    s.vel = vec3(vt.x, vy, vt.z);
  }
}

function flySubstep(s: BallState, h: number, p: BallPhysicsParams, events: BallEvent[]): void {
  const prev = s.pos;
  // 半陰的オイラー法：速度を先に更新し、その速度で位置を進める
  s.vel = add(s.vel, scale(acceleration(s.vel, s.spin, p), h));
  s.pos = add(s.pos, scale(s.vel, h));
  s.spin = scale(s.spin, Math.exp(-p.spinDecayPerSecond * h));
  collideNet(s, p, events);
  if (s.pos.y < p.radius) bounce(s, prev, p, events);
}

function rollSubstep(s: BallState, h: number, p: BallPhysicsParams, events: BallEvent[]): void {
  const v = length(s.vel);
  const next = v - p.rollingDeceleration * h;
  if (next < p.stopSpeed) {
    s.vel = vec3(0, 0, 0);
    s.mode = 'stopped';
    return;
  }
  s.vel = scale(s.vel, next / v);
  s.pos = add(s.pos, scale(s.vel, h));
  s.pos.y = p.radius;
  collideNet(s, p, events);
}

/**
 * ボールを dt 秒進める（純粋な関数。元の状態は変えない）。
 * 1 回の移動が maxSubstepDistance 以下になるよう小ステップに分けて計算する。
 */
export function stepBall(
  state: BallState,
  dt: number,
  p: BallPhysicsParams = DEFAULT_PHYSICS,
): { state: BallState; events: BallEvent[] } {
  const s = cloneState(state);
  const events: BallEvent[] = [];
  if (s.mode === 'stopped' || s.mode === 'dead' || dt <= 0) return { state: s, events };

  const n = Math.min(
    MAX_SUBSTEPS,
    Math.max(1, Math.ceil((length(s.vel) * dt) / p.maxSubstepDistance)),
  );
  const h = dt / n;
  // 小ステップの関数が s.mode を書き換えるので、毎回読み直す（型の絞り込みを効かせない）
  const modeOf = (): BallMode => s.mode;
  for (let i = 0; i < n; i++) {
    if (modeOf() === 'flying') flySubstep(s, h, p, events);
    else if (modeOf() === 'rolling') rollSubstep(s, h, p, events);
    if (p.walls) {
      collideWalls(s, p, events);
    } else if (modeOf() !== 'stopped' && isOutsideArea(s.pos)) {
      s.mode = 'dead';
      events.push({ type: 'dead' });
    }
    if (modeOf() === 'stopped' || modeOf() === 'dead') break;
  }
  return { state: s, events };
}

/** 画面に出ていない（打つ前の）ボール */
export function idleBallState(): BallState {
  return {
    pos: vec3(0, CONFIG.ball.radius, 0),
    vel: vec3(0, 0, 0),
    spin: vec3(0, 0, 0),
    mode: 'dead',
    touchingNet: false,
  };
}

/** ゲーム内のボール。update のたびに、その間に発生したイベントを持つ */
export class Ball {
  state: BallState = idleBallState();
  private currentEvents: BallEvent[] = [];

  get events(): readonly BallEvent[] {
    return this.currentEvents;
  }

  launch(pos: Vec3, vel: Vec3, spin: Vec3): void {
    this.state = {
      pos: { ...pos },
      vel: { ...vel },
      spin: { ...spin },
      mode: 'flying',
      touchingNet: false,
    };
    this.currentEvents = [];
  }

  /** dt は実時間（秒）。CONFIG.ball.timeScale をかけて進める */
  update(dt: number): void {
    const result = stepBall(this.state, dt * CONFIG.ball.timeScale);
    this.state = result.state;
    this.currentEvents = result.events;
  }
}
