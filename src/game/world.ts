import { CONFIG } from '../config';
import { idleBallState, type BallPhysicsParams, type BallState } from '../physics/ball';
import type { MoveIntent } from '../player/intent';
import { stepPlayer, type BodySide } from '../player/player';
import {
  halfLength,
  halfSinglesWidth,
  oppositeSide,
  sideSign,
  type ServiceBox,
  type Zone,
} from '../world/court';
import { length, vec3, type Vec3 } from '../world/vec3';
import {
  contactCost,
  createActor,
  fromLocal,
  IDEAL_FORWARD,
  IDEAL_SIDE,
  setSwing,
  STANDARD_ATTRIBUTES,
  toLocal,
  type Actor,
  type Attributes,
} from './actor';
import { BallPath } from './ball-path';
import { launchVelocity, solveLaunch, spinVector } from './flight';
import { clamp, clamp01, mix, smoothstep } from './math';
import type { Rng } from './rng';
import { other, type PlayerId } from './score';
import {
  SERVES,
  SHOTS,
  SMASH,
  VOLLEYS,
  type ServeKind,
  type ShotKind,
  type ShotSpec,
  type Stroke,
} from './shots';

/** 1 回の更新での操作。人も CPU も同じ形で渡す */
export interface Controls extends MoveIntent {
  /** 狙う地点（地面） */
  aim: Vec3;
  /** この更新で構え始める打ち方（構えている間に送ると打ち方だけ変わる） */
  swing: ShotKind | null;
  toss: boolean;
  serve: ServeKind | null;
  /** 打つ側を明示する（CPU 用） */
  side?: BodySide;
}

export const NO_CONTROLS: Controls = {
  right: 0,
  forward: 0,
  aim: vec3(0, 0, 0),
  swing: null,
  toss: false,
  serve: null,
};

export type PointReason = 'ace' | 'winner' | 'out' | 'net' | 'doubleFault';

export type Verdict =
  | { type: 'point'; winner: PlayerId; reason: PointReason; pos: Vec3 | null }
  | { type: 'fault'; reason: 'out' | 'net'; pos: Vec3 | null }
  | { type: 'let' };

export interface HitInfo {
  by: PlayerId;
  serve: boolean;
  shotName: string;
  kind: ShotKind | ServeKind;
  stroke: Stroke | 'serve';
  /** 0〜1 */
  quality: number;
  /** 理想の打点からのずれ（0 が最良） */
  cost: number;
  /** 集中切れを除いた、体勢と準備だけで決まる精度（0〜1） */
  footing: number;
  /** 構えてから打つまでの時間（秒） */
  prep: number;
  /** m/s */
  speed: number;
  pos: Vec3;
  target: Vec3;
}

export type WorldEvent =
  | { type: 'hit'; hit: HitInfo }
  | { type: 'toss'; by: PlayerId }
  | { type: 'whiff'; by: PlayerId }
  | { type: 'bounce'; pos: Vec3; zone: Zone; count: number; speed: number }
  | { type: 'net'; pos: Vec3; speed: number }
  | { type: 'wall'; pos: Vec3 }
  | { type: 'verdict'; verdict: Verdict };

interface ServeState {
  by: PlayerId;
  box: ServiceBox;
}

/** トスの頂点の高さ・手を離す高さ（m） */
const TOSS_FROM = 1.65;
const TOSS_TOP = 3.05;
const TOSS_SPEED = Math.sqrt(2 * 9.81 * (TOSS_TOP - TOSS_FROM));
/** トスから理想の打点までの時間（秒）。頂点を少し過ぎたところ */
export const SERVE_IDEAL_TIME = TOSS_SPEED / 9.81 + 0.1;
/** クリックしてからラケットが当たるまで */
export const SERVE_SWING_TIME = 0.1;
const SERVE_MIN_HEIGHT = 1.7;

/** 構えてからこの時間で、準備の評価が最大になる（秒） */
export const FULL_PREP = 0.55;
/** 構えてから振れるようになるまでの最短時間（秒） */
const MIN_PREP = 0.07;
export const FOLLOW_TIME = 0.34;
export const WHIFF_TIME = 0.55;
const PREP_SPEED = 0.78;
const FOLLOW_SPEED = 0.6;
/** ベースライン付近で、これより大きく外れる球は構えていても見送る（m） */
const LEAVE_MARGIN = 0.45;

/**
 * コート上のできごと（移動・打球・バウンド・1 ポイントの判定）を進める。
 * 得点や画面のことは知らない。試合・練習・デモのどれもこれを使う。
 */
export class World {
  readonly actors: [Actor, Actor];
  readonly params: BallPhysicsParams;
  readonly dt: number;
  private readonly rng: Rng;

  private path: BallPath | null = null;
  private index = 0;

  /** ポイントが続いているか */
  live = false;
  lastHitter: PlayerId | null = null;
  /** 最後に打たれてからのバウンド回数 */
  bounces = 0;
  /** このポイントで打たれた回数（サーブを含む） */
  shots = 0;
  serve: ServeState | null = null;
  private netTouched = false;
  /** 最後に打たれた球が最初に落ちた地点 */
  firstBounce: Vec3 | null = null;
  /** 最後に打たれてからの時間（秒） */
  sinceHit = 0;
  lastHit: HitInfo | null = null;
  /** 打てる人（練習では相手を外す） */
  readonly active: [boolean, boolean] = [true, true];

  private events: WorldEvent[] = [];

  constructor(
    params: BallPhysicsParams,
    rng: Rng,
    attrs: readonly [Attributes, Attributes] = [STANDARD_ATTRIBUTES, STANDARD_ATTRIBUTES],
    dt: number = CONFIG.loop.stepSeconds,
  ) {
    this.params = params;
    this.rng = rng;
    this.dt = dt;
    this.actors = [createActor('near', attrs[0]), createActor('far', attrs[1])];
  }

  get ball(): BallState {
    return this.ballAhead(0);
  }

  /** 今から n 更新後のボール（誰も打たなければ） */
  ballAhead(n: number): BallState {
    return this.path ? this.path.stateAt(this.index + n) : idleBallState();
  }

  /** 今から n 更新後までのバウンド回数（最後に打たれてから） */
  bouncesAhead(n: number): number {
    return this.path ? this.path.bouncesAt(this.index + n) : 0;
  }

  /** 打たれてから最初に地面へ落ちる地点。もう落ちた後なら null */
  nextLanding(): { pos: Vec3; steps: number; inCourt: boolean } | null {
    if (!this.path || !this.live || this.bounces > 0) return null;
    const n = this.path.bounceIndex(1);
    if (n === null) return null;
    const e = this.path.eventsAt(n).find((ev) => ev.type === 'bounce');
    if (e?.type !== 'bounce') return null;
    return { pos: e.pos, steps: n - this.index, inCourt: this.landingIsIn(e.pos, e.zone) };
  }

  // ---- サーブの準備 ----

  /** サーブの構えに入る。ボールはサーバーが持つ */
  prepareServe(by: PlayerId, box: ServiceBox): void {
    this.clearBall();
    this.serve = { by, box };
    this.shots = 0;
    this.lastHitter = null;
    this.lastHit = null;
    const server = this.actors[by];
    setSwing(server, 'hold', { stroke: 'serve', contact: null });
    setSwing(this.actors[other(by)], 'idle', { contact: null });
    server.body = { ...server.body, side: server.body.handedness };
  }

  /** サーブの立ち位置（エンドから見て右がデュース側） */
  servePosition(by: PlayerId, box: ServiceBox): Vec3 {
    const sign = sideSign(this.actors[by].body.end);
    return vec3((box === 'deuce' ? 0.75 : -0.75) * sign, 0, -sign * (halfLength + 0.45));
  }

  receivePosition(by: PlayerId, box: ServiceBox, depth = 1): Vec3 {
    const sign = sideSign(this.actors[by].body.end);
    return vec3((box === 'deuce' ? 3.1 : -3.1) * sign, 0, -sign * (halfLength + depth));
  }

  /** サーブを入れる区画 */
  serveTarget(): { x0: number; x1: number; z0: number; z1: number } | null {
    if (!this.serve) return null;
    const sign = sideSign(this.actors[this.serve.by].body.end);
    const x = (this.serve.box === 'deuce' ? -1 : 1) * sign * halfSinglesWidth;
    const z = sign * CONFIG.court.serviceLineFromNet;
    return { x0: Math.min(0, x), x1: Math.max(0, x), z0: Math.min(0, z), z1: Math.max(0, z) };
  }

  /** 練習用：by が打ったことにして球を打ち出す */
  launch(from: Vec3, vel: Vec3, spin: Vec3, by: PlayerId): void {
    this.startPath({ pos: from, vel, spin, mode: 'flying', touchingNet: false });
    this.live = true;
    this.serve = null;
    this.lastHitter = by;
    this.shots = 1;
    this.lastHit = null;
  }

  clearBall(): void {
    this.path = null;
    this.live = false;
    this.bounces = 0;
    this.netTouched = false;
  }

  private startPath(initial: BallState): void {
    this.path = new BallPath(initial, this.dt, this.params);
    this.index = 0;
    this.bounces = 0;
    this.sinceHit = 0;
    this.netTouched = false;
    this.firstBounce = null;
  }

  // ---- 更新 ----

  step(controls: readonly [Controls, Controls]): readonly WorldEvent[] {
    this.events = [];
    for (const id of [0, 1] as const) this.stepActor(id, controls[id]);
    for (const id of [0, 1] as const) {
      if (this.trySwing(id, controls[id])) break; // 打った直後の球を同じ更新で打ち返さない
    }
    this.stepBall();
    return this.events;
  }

  private stepActor(id: PlayerId, c: Controls): void {
    const a = this.actors[id];
    a.swing.t += this.dt;
    switch (a.swing.phase) {
      case 'hold':
        if (c.toss) this.toss(id);
        break;
      case 'toss':
        if (c.serve) {
          setSwing(a, 'serveSwing', { serveKind: c.serve, ttc: SERVE_SWING_TIME, aim: c.aim });
        } else if (this.ball.pos.y < 1.1) {
          // 打たずに落としたらやり直し
          this.path = null;
          setSwing(a, 'hold');
        }
        break;
      case 'follow':
        if (a.swing.t > (a.swing.whiff ? WHIFF_TIME : FOLLOW_TIME)) setSwing(a, 'idle');
        else if (c.swing && !a.swing.whiff && a.swing.t > 0.15) {
          setSwing(a, 'prep', { kind: c.swing });
        }
        break;
      case 'idle':
        if (c.swing) setSwing(a, 'prep', { kind: c.swing });
        break;
      case 'prep':
        if (c.swing) a.swing.kind = c.swing;
        break;
    }
    this.moveActor(id, c);
  }

  private toss(id: PlayerId): void {
    const a = this.actors[id];
    setSwing(a, 'toss', { stroke: 'serve' });
    this.startPath({
      pos: fromLocal(a.body, 0.22 * this.handSign(a), TOSS_FROM, 0.4),
      vel: vec3(0, TOSS_SPEED, 0),
      spin: vec3(0, 0, 0),
      mode: 'flying',
      touchingNet: false,
    });
    this.events.push({ type: 'toss', by: id });
  }

  private moveActor(id: PlayerId, c: Controls): void {
    const a = this.actors[id];
    const phase = a.swing.phase;
    const tired = mix(0.82, 1, smoothstep(0, 35, a.stamina));
    let speed = CONFIG.player.maxSpeed * a.attrs.speed * tired;
    let intent: MoveIntent = { right: c.right, forward: c.forward };
    let keepSide = phase !== 'idle' && phase !== 'prep';

    if (phase === 'toss' || phase === 'serveSwing') {
      intent = { right: 0, forward: 0 };
    } else if (phase === 'hold') {
      // サーブの前は、ベースラインの後ろを横にだけ動ける
      speed *= 0.4;
      intent = { right: c.right, forward: 0 };
    } else if (phase === 'prep') {
      speed *= PREP_SPEED;
      const still = Math.abs(c.right) < 0.05 && Math.abs(c.forward) < 0.05;
      const adjust = still && a.footwork > 0 ? this.footworkIntent(id) : null;
      if (adjust) {
        intent = adjust;
        speed = Math.min(speed, a.footwork);
        keepSide = true; // 足を合わせる小さな動きでは構えを変えない
      }
    } else if (phase === 'follow') {
      speed *= FOLLOW_SPEED;
    }

    const side = a.body.side;
    const next = stepPlayer(a.body, intent, this.dt, speed);
    if (keepSide) next.side = side;
    if (c.side) next.side = c.side;
    if (phase === 'hold' && this.serve?.by === id) {
      const sign = sideSign(next.end);
      const r = next.pos.x * sign;
      const limited = this.serve.box === 'deuce' ? clamp(r, 0.2, 3.9) : clamp(r, -3.9, -0.2);
      next.pos = vec3(limited * sign, 0, next.pos.z);
    }
    a.body = next;

    const effort = length(next.vel) / CONFIG.player.maxSpeed;
    if (this.live && effort > 0.6) {
      a.stamina = Math.max(0, a.stamina - (2.6 * effort * this.dt) / a.attrs.stamina);
    } else {
      a.stamina = Math.min(100, a.stamina + 3 * this.dt);
    }

    if (a.autoSide && !c.side && Math.abs(c.right) < 0.05) this.chooseSide(id);
  }

  private handSign(a: Actor): 1 | -1 {
    return a.body.handedness === 'right' ? 1 : -1;
  }

  /** 自分が打つ番か */
  canPlay(id: PlayerId): boolean {
    if (!this.live || !this.active[id] || this.lastHitter === id) return false;
    if (this.bounces >= 2) return false;
    // サーブはバウンドしてから返す
    return !(this.serve !== null && this.shots === 1 && this.bounces === 0);
  }

  /** 構えの側を、これから来る球に合わせる */
  private chooseSide(id: PlayerId): void {
    const a = this.actors[id];
    if (a.swing.phase !== 'idle' && a.swing.phase !== 'prep') return;
    if (!this.live || this.lastHitter === id) return;
    const pass = this.passingPoint(id);
    if (!pass) return;
    const hand = a.body.handedness;
    // 体の正面ではフォアを優先し、小さなずれでは切り替えない
    const r = toLocal(a.body, pass.pos).right * this.handSign(a);
    const fore = a.body.side === hand ? r > -0.25 : r > 0.05;
    a.body.side = fore ? hand : hand === 'right' ? 'left' : 'right';
  }

  /** ボールが自分の打点の面（少し前）を通る位置 */
  passingPoint(id: PlayerId): { pos: Vec3; steps: number } | null {
    if (!this.path) return null;
    const body = this.actors[id].body;
    for (let n = 0; n < 300; n++) {
      if (this.bouncesAhead(n) >= 2) return null;
      const pos = this.ballAhead(n).pos;
      if (toLocal(body, pos).forward <= IDEAL_FORWARD) return { pos, steps: n };
    }
    return null;
  }

  private footworkIntent(id: PlayerId): MoveIntent | null {
    const a = this.actors[id];
    if (!this.live || this.lastHitter === id) return null;
    const pass = this.passingPoint(id);
    if (!pass || pass.steps * this.dt > 1.2) return null;
    const dir = a.body.side === 'right' ? 1 : -1;
    const fore = a.body.side === a.body.handedness;
    const ideal = fore ? IDEAL_SIDE.forehand : IDEAL_SIDE.backhand;
    const { right } = toLocal(a.body, pass.pos);
    const diff = right - (this.isSmash(a, pass.steps) ? 0.2 : ideal) * dir;
    if (Math.abs(diff) < 0.06 || Math.abs(diff) > 2.2) return null;
    return { right: clamp((diff * 8) / a.footwork, -1, 1), forward: 0 };
  }

  /** 頭の上へ落ちてくる球か（スマッシュで打つ） */
  private isSmash(a: Actor, n: number): boolean {
    if (a.swing.kind !== 'normal' && a.swing.kind !== 'power') return false;
    const ball = this.ballAhead(n);
    return ball.vel.y < -4.5 && ball.pos.y > 1.6 && Math.abs(a.body.pos.z) < halfLength + 3;
  }

  /** 見送るべき球か（ベースラインの後ろで待っていて、明らかにアウトになる） */
  private shouldLeave(id: PlayerId): boolean {
    if (this.bounces > 0) return false;
    if (Math.abs(this.actors[id].body.pos.z) < halfLength - 1.5) return false;
    const landing = this.nextLanding();
    if (!landing || landing.inCourt) return false;
    const outX = Math.abs(landing.pos.x) - halfSinglesWidth;
    const outZ = Math.abs(landing.pos.z) - halfLength;
    return Math.max(outX, outZ) > LEAVE_MARGIN;
  }

  /** n 更新後の打点の良さ。体は今の速度で動き続けるとみなす */
  private costAhead(id: PlayerId, n: number): number | null {
    const a = this.actors[id];
    const { pos, vel, side } = a.body;
    const lead = n * this.dt;
    const at = vec3(pos.x + vel.x * lead, 0, pos.z + vel.z * lead);
    return contactCost(a, at, this.ballAhead(n).pos, side, this.isSmash(a, n));
  }

  /** 打てる瞬間なら打つ。打ったら true */
  private trySwing(id: PlayerId, c: Controls): boolean {
    const a = this.actors[id];
    const sw = a.swing;
    if (sw.phase === 'serveSwing') {
      sw.ttc = Math.max(0, SERVE_SWING_TIME - sw.t);
      if (sw.t < SERVE_SWING_TIME) return false;
      return this.hitServe(id, sw.aim ?? c.aim);
    }
    if (sw.phase !== 'prep') return false;
    sw.ttc = null;
    if (!this.canPlay(id) || this.shouldLeave(id)) return false;

    // 少し先まで見て、いちばん良い打点を待つ
    let best = Infinity;
    let bestAt = -1;
    for (let n = 0; n <= 48; n += n < 6 ? 1 : 3) {
      if (this.bouncesAhead(n) >= 2) break;
      const cost = this.costAhead(id, n);
      if (cost !== null && cost < best - 1e-4) {
        best = cost;
        bestAt = n;
      }
    }
    if (bestAt < 0) {
      this.checkWhiff(id);
      return false;
    }
    sw.ttc = bestAt * this.dt;
    if (bestAt > 0 || sw.t < MIN_PREP) return false;
    this.hitBall(id, c.aim, best);
    return true;
  }

  /** ボールが後ろへ抜けたら空振り */
  private checkWhiff(id: PlayerId): void {
    const a = this.actors[id];
    const { right, forward } = toLocal(a.body, this.ball.pos);
    if (forward > -0.3 || forward < -3 || Math.abs(right) > 3.2) return;
    if (Math.sign(this.ball.vel.z) === sideSign(a.body.end)) return;
    setSwing(a, 'follow', { whiff: true, contact: null, stroke: this.strokeName(a, false, false) });
    this.events.push({ type: 'whiff', by: id });
  }

  private strokeName(a: Actor, volley: boolean, smash: boolean): Stroke {
    if (smash) return 'smash';
    const fore = a.body.side === a.body.handedness;
    if (volley) return fore ? 'forehandVolley' : 'backhandVolley';
    return fore ? 'forehand' : 'backhand';
  }

  private readiness(prep: number): number {
    return mix(0.15, 1, smoothstep(MIN_PREP * 0.5, FULL_PREP, prep));
  }

  /** 今打ったときの精度（0〜1） */
  private shotQuality(a: Actor, prep: number, cost: number, ballSpeed: number): number {
    const position = 1 - 0.55 * smoothstep(0.25, 1.15, cost);
    const balance = 1 - 0.34 * smoothstep(0.35, 0.95, length(a.body.vel) / CONFIG.player.maxSpeed);
    const pressure = 1 - 0.42 * smoothstep(11.5, 23, ballSpeed);
    const fresh = mix(0.85, 1, smoothstep(0, 30, a.stamina));
    return clamp01(this.readiness(prep) * position * balance * pressure * fresh);
  }

  /** 画面に出す「今打ったらどれだけ散らばるか」（m） */
  expectedScatter(id: PlayerId): number {
    const a = this.actors[id];
    const { phase, t, kind } = a.swing;
    if (phase === 'hold') return this.scatterOf(SERVES.flat, 1, a.attrs.control);
    if (phase === 'toss') {
      return this.scatterOf(SERVES.flat, this.serveQuality(t + SERVE_SWING_TIME), a.attrs.control);
    }
    const prep = phase === 'prep' ? Math.min(t, this.sinceHit) : 0;
    const spec = SHOTS[phase === 'prep' ? kind : 'normal'];
    return this.scatterOf(spec, this.readiness(prep), a.attrs.control);
  }

  private scatterOf(spec: ShotSpec, quality: number, control: number): number {
    const miss = 1 - quality;
    return (spec.scatter * (0.55 + 2.1 * miss + 2.6 * miss * miss)) / control;
  }

  private hitBall(id: PlayerId, aim: Vec3, cost: number): void {
    const a = this.actors[id];
    const kind = a.swing.kind;
    const ball = this.ball;
    const volley = this.bounces === 0;
    const smash = this.isSmash(a, 0) && ball.pos.y > 1.7;
    const spec = { ...(smash ? SMASH : volley ? VOLLEYS[kind] : SHOTS[kind]) };
    const prep = Math.min(a.swing.t, this.sinceHit);
    const lapse = this.rng.chance(a.lapse > 0 ? a.lapse + Math.max(0, this.shots - 6) * 0.022 : 0)
      ? 0.5
      : 1;
    const footing = this.shotQuality(a, prep, cost, length(ball.vel));
    const quality = footing * lapse;
    const control = a.attrs.control * (volley || smash ? a.attrs.net : 1);
    if (spec.mode === 'speed') spec.speed *= a.attrs.power * mix(0.72, 1, quality);

    const shot = this.launchShot(id, spec, this.legalAim(a, aim, kind), quality, control);
    this.registerHit(id, spec, {
      by: id,
      serve: false,
      shotName: spec.name,
      kind,
      stroke: this.strokeName(a, volley, smash),
      quality,
      footing,
      cost,
      prep,
      ...shot,
    });
  }

  /** 狙いを打てる範囲に収める。手前側を指していたら、相手コートの浅いところにする */
  private legalAim(a: Actor, aim: Vec3, kind: ShotKind): Vec3 {
    const sign = sideSign(a.body.end);
    let depth = clamp(aim.z * sign, 1.5, halfLength + 2);
    if (kind === 'drop') depth = clamp(depth * 0.36, 1.6, 4.2);
    else if (kind === 'lob' || kind === 'bigLob') depth = Math.max(depth, 5);
    const maxX = halfSinglesWidth + 2;
    return vec3(clamp(aim.x, -maxX, maxX), 0, depth * sign);
  }

  private launchShot(
    id: PlayerId,
    spec: ShotSpec,
    aim: Vec3,
    quality: number,
    control: number,
  ): { speed: number; pos: Vec3; target: Vec3 } {
    const pos = { ...this.ball.pos };
    const sign = sideSign(this.actors[id].body.end);
    const sigma = this.scatterOf(spec, quality, control);
    const depth = aim.z * sign + this.rng.gauss() * sigma * 1.1;
    const target = vec3(aim.x + this.rng.gauss() * sigma, 0, Math.max(depth, 1) * sign);
    const launch = solveLaunch(pos, target, spec, this.params);
    // 体勢が悪いほど上下にもぶれて、ネットや浮いた球になる
    const shake = (0.4 + 3.6 * (1 - quality) ** 2) / control;
    // 大きく崩れたときは、振り遅れて球が落ち、ネットにかけることが多い
    const slump = this.rng.chance(0.5 * smoothstep(0.5, 0.2, quality)) ? this.rng.range(2, 6) : 0;
    const pitch = launch.pitch + ((this.rng.gauss() * shake - slump) * Math.PI) / 180;
    this.startPath({
      pos,
      vel: launchVelocity(launch.speed, pitch, launch.yaw),
      spin: spinVector(launch.yaw, spec.spin),
      mode: 'flying',
      touchingNet: false,
    });
    return { speed: launch.speed, pos, target };
  }

  private registerHit(id: PlayerId, spec: ShotSpec, hit: HitInfo): void {
    const a = this.actors[id];
    a.stamina = Math.max(0, a.stamina - spec.stamina / a.attrs.stamina);
    this.lastHitter = id;
    this.shots++;
    this.lastHit = hit;
    setSwing(a, 'follow', { stroke: hit.stroke, contact: hit.pos });
    this.events.push({ type: 'hit', hit });
  }

  /** トスからの時間で決まるサーブの精度 */
  serveQuality(sinceToss: number): number {
    const off = Math.abs(sinceToss - SERVE_IDEAL_TIME);
    return clamp01(1 - 0.85 * smoothstep(0.035, 0.42, off));
  }

  private hitServe(id: PlayerId, aim: Vec3): boolean {
    const a = this.actors[id];
    if (!this.serve || this.ball.pos.y < SERVE_MIN_HEIGHT) {
      this.path = null;
      setSwing(a, 'hold');
      return false;
    }
    const kind = a.swing.serveKind;
    const sinceToss = this.index * this.dt;
    const fresh = mix(0.88, 1, smoothstep(0, 30, a.stamina));
    const quality = this.serveQuality(sinceToss) * fresh;
    const spec = { ...SERVES[kind] };
    spec.speed *= a.attrs.serve * mix(0.7, 1, quality);
    if (a.body.handedness === 'left') spec.spin = { ...spec.spin, side: -spec.spin.side };
    const sign = sideSign(a.body.end);
    const maxX = halfSinglesWidth + 1;
    const legal = vec3(
      clamp(aim.x, -maxX, maxX),
      0,
      clamp(aim.z * sign, 1.5, CONFIG.court.serviceLineFromNet + 1.5) * sign,
    );
    const shot = this.launchShot(id, spec, legal, quality, a.attrs.control);
    this.live = true;
    this.registerHit(id, spec, {
      by: id,
      serve: true,
      shotName: spec.name,
      kind,
      stroke: 'serve',
      quality,
      footing: quality,
      cost: 0,
      prep: sinceToss,
      ...shot,
    });
    return true;
  }

  // ---- ボールと判定 ----

  private stepBall(): void {
    if (!this.path) return;
    const speed = length(this.ball.vel);
    this.index++;
    this.sinceHit += this.dt;
    for (const e of this.path.eventsAt(this.index)) {
      if (e.type === 'bounce') {
        this.bounces++;
        if (this.bounces === 1) this.firstBounce = e.pos;
        this.events.push({ type: 'bounce', pos: e.pos, zone: e.zone, count: this.bounces, speed });
        if (this.live) this.judgeBounce(e.pos, e.zone);
      } else if (e.type === 'net') {
        this.netTouched = true;
        this.events.push({ type: 'net', pos: e.pos, speed });
      } else if (e.type === 'wall') {
        this.events.push({ type: 'wall', pos: e.pos });
        if (this.live && this.bounces > 0) this.finishWinner();
        else if (this.live) this.finishMiss(e.pos);
      }
    }
  }

  private landingIsIn(pos: Vec3, zone: Zone): boolean {
    if (zone.kind !== 'court' || this.lastHitter === null) return false;
    if (zone.side !== oppositeSide(this.actors[this.lastHitter].body.end)) return false;
    if (!this.serve || this.shots !== 1) return true;
    if (zone.serviceBox === null) return false;
    // ラインに触れたらインなので、センターライン上はどちらの区画でも入り
    const onCenter = Math.abs(pos.x) <= this.params.radius + CONFIG.court.lineWidth / 2;
    return onCenter || zone.serviceBox === this.serve.box;
  }

  private judgeBounce(pos: Vec3, zone: Zone): void {
    if (this.bounces >= 2) this.finishWinner();
    else if (!this.landingIsIn(pos, zone)) this.finishMiss(pos);
    else if (this.serve && this.shots === 1 && this.netTouched) this.finish({ type: 'let' });
  }

  private finishWinner(): void {
    if (this.lastHitter === null) return;
    const ace = this.serve !== null && this.shots === 1;
    this.finish({
      type: 'point',
      winner: this.lastHitter,
      reason: ace ? 'ace' : 'winner',
      pos: null,
    });
  }

  private finishMiss(pos: Vec3): void {
    if (this.lastHitter === null) return;
    const ownSide = pos.z * sideSign(this.actors[this.lastHitter].body.end) < 0;
    const reason = this.netTouched || ownSide ? 'net' : 'out';
    if (this.serve && this.shots === 1) this.finish({ type: 'fault', reason, pos });
    else this.finish({ type: 'point', winner: other(this.lastHitter), reason, pos });
  }

  private finish(verdict: Verdict): void {
    this.live = false;
    for (const a of this.actors) if (a.swing.phase === 'prep') setSwing(a, 'idle');
    this.events.push({ type: 'verdict', verdict });
  }
}
