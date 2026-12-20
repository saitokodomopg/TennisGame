import { CONFIG } from '../config';
import type { BodySide } from '../player/player';
import { halfLength, halfSinglesWidth, sideSign } from '../world/court';
import { length, sub, vec3, type Vec3 } from '../world/vec3';
import { IDEAL_FORWARD, IDEAL_HEIGHT, IDEAL_SIDE, type Actor } from './actor';
import { clamp, smoothstep } from './math';
import type { Rng } from './rng';
import { other, type PlayerId } from './score';
import type { ServeKind, ShotKind } from './shots';
import {
  FULL_PREP,
  NO_CONTROLS,
  SERVE_IDEAL_TIME,
  SERVE_SWING_TIME,
  type Controls,
  type World,
} from './world';

/** CPU の考え方のくせ。0〜1 の値は大きいほどその傾向が強い */
export interface Brain {
  /** 相手が打ってから動き出すまで（秒） */
  reaction: number;
  /** 立ち位置の読み違い（m、標準偏差） */
  positionNoise: number;
  /** 打点のどれだけ前に構えるか（秒） */
  prepTime: number;
  /** コースの読みの良さ。低いと気まぐれに打つ */
  tactics: number;
  /** ライン際や強打を選ぶ度合い */
  aggression: number;
  /** ネットに出る度合い */
  netRush: number;
  lobLove: number;
  sliceLove: number;
  dropLove: number;
  /** サーブの打つタイミングのずれ（秒、標準偏差） */
  serveNoise: number;
  /** ベースラインから後ろに構える距離（m） */
  depth: number;
  /** 1 球ごとに集中が切れる確率 */
  lapse: number;
}

interface Plan {
  /** 打つときに立つ位置 */
  at: Vec3;
  ball: Vec3;
  /** 打点までの更新回数（計画した時点から） */
  steps: number;
  side: BodySide;
  volley: boolean;
  /** 間に合うまでの余裕（秒、負なら間に合わない） */
  slack: number;
}

interface Choice {
  kind: ShotKind;
  aim: Vec3;
}

const NET_POSITION = 3.2;

/** サーブのコースを見きわめるまでの、ラリーより余分にかかる時間（秒） */
const SERVE_READ_TIME = 0.17;

/** 目標の位置へ向かう移動の指示 */
export function walkIntent(a: Actor, target: Vec3, gain = 3): { right: number; forward: number } {
  const s = sideSign(a.body.end);
  const d = sub(target, a.body.pos);
  const dist = length(d);
  if (dist < 0.05) return { right: 0, forward: 0 };
  const k = Math.min(1, dist * gain) / dist;
  return { right: d.x * s * k, forward: d.z * s * k };
}

/** 軌道を先読みし、いちばん打ちやすい打点と立ち位置を選ぶ */
function makePlan(world: World, id: PlayerId, netRush: number, noise: Vec3): Plan | null {
  const me = world.actors[id];
  const s = sideSign(me.body.end);
  const speed = CONFIG.player.maxSpeed * me.attrs.speed * 0.88;
  const hand = me.body.handedness;
  const back: BodySide = hand === 'right' ? 'left' : 'right';
  const serve = world.serve !== null && world.shots === 1;
  const nearNet = Math.abs(me.body.pos.z) < 6.5;
  let best: Plan | null = null;
  let bestCost = Infinity;

  for (let n = 1; n < 420; n += 3) {
    const bounces = world.bouncesAhead(n);
    if (bounces >= 2) break;
    if (serve && bounces === 0) continue;
    const ball = world.ballAhead(n);
    const { pos } = ball;
    if (pos.z * s > -0.4 || pos.y > 2.5) continue;
    const overhead = bounces === 0 && ball.vel.y < -4.5 && pos.y > 2.1;
    const time = n * world.dt;
    for (const side of [hand, back] as const) {
      const fore = side === hand;
      const lateral = overhead ? 0.2 : fore ? IDEAL_SIDE.forehand : IDEAL_SIDE.backhand;
      const dir = side === 'right' ? 1 : -1;
      const at = vec3(
        pos.x - lateral * dir * s + noise.x,
        0,
        pos.z - IDEAL_FORWARD * s + noise.z * 0.5,
      );
      // コートの外まで下がる打点は選ばない
      if (Math.abs(at.z) > halfLength + CONFIG.court.runoffBack - 0.4) continue;
      const slack = time - length(sub(at, me.body.pos)) / speed - 0.1;
      let cost = overhead ? 0.1 : Math.abs(pos.y - IDEAL_HEIGHT) * 0.9;
      if (slack < 0) cost += -slack * 9;
      if (!fore && !overhead) cost += 0.18;
      if (bounces === 0 && !overhead) cost += nearNet ? -0.3 - netRush * 0.4 : 2;
      cost += time * 0.22;
      if (cost < bestCost) {
        bestCost = cost;
        best = { at, ball: pos, steps: n, side, volley: bounces === 0, slack };
      }
    }
  }
  return best;
}

/** 人のための案内：今の球を打ちやすい立ち位置 */
export function idealStand(world: World, id: PlayerId): Vec3 | null {
  return makePlan(world, id, 0, vec3(0, 0, 0))?.at ?? null;
}

/** 1 人の CPU 選手。World の状態を見て、人と同じ形の操作を返す */
export class CpuController {
  private readonly world: World;
  private readonly id: PlayerId;
  private readonly brain: Brain;
  private readonly rng: Rng;

  private planShots = -1;
  private plan: Plan | null = null;
  private noise = vec3(0, 0, 0);
  private choice: Choice | null = null;
  private leave = false;
  private atNet = false;
  private replanIn = 0;

  private serveWait = 0;
  private serveKind: ServeKind = 'flat';
  private serveAim = vec3(0, 0, 0);
  private serveAt = 0;

  /** セカンドサーブか（試合側から設定する） */
  secondServe = false;

  constructor(world: World, id: PlayerId, brain: Brain, rng: Rng) {
    this.world = world;
    this.id = id;
    this.brain = brain;
    this.rng = rng;
  }

  private get me(): Actor {
    return this.world.actors[this.id];
  }

  private get opponent(): Actor {
    return this.world.actors[other(this.id)];
  }

  /** ポイントの始まりに呼ぶ */
  reset(): void {
    this.planShots = -1;
    this.plan = null;
    this.choice = null;
    this.atNet = false;
    this.leave = false;
    this.serveWait = this.rng.range(1.1, 1.7);
  }

  update(): Controls {
    const phase = this.me.swing.phase;
    if (phase === 'hold') return this.beforeServe();
    if (phase === 'toss') return this.duringToss();
    if (phase === 'serveSwing') return { ...NO_CONTROLS, aim: this.serveAim };
    if (!this.world.live) return NO_CONTROLS;
    if (this.world.lastHitter === this.id) return this.recover();
    return this.receive();
  }

  // ---- サーブ ----

  private beforeServe(): Controls {
    this.serveWait -= this.world.dt;
    if (this.serveWait > 0) return NO_CONTROLS;
    this.chooseServe();
    return { ...NO_CONTROLS, toss: true, aim: this.serveAim };
  }

  private chooseServe(): void {
    const box = this.world.serveTarget();
    if (!box) return;
    const { aggression, tactics, serveNoise } = this.brain;
    const sign = sideSign(this.me.body.end);
    const outside = Math.abs(box.x0) > Math.abs(box.x1) ? box.x0 : box.x1;
    // ワイド・ボディ・センターを打ち分ける
    const course = this.rng.next();
    const tight = this.secondServe ? 0.62 : 0.72 + 0.14 * tactics;
    const x = outside * (course < 0.4 ? tight : course < 0.6 ? 0.5 : 1 - tight);
    const depth = CONFIG.court.serviceLineFromNet - (this.secondServe ? 1.5 : 0.9);
    this.serveAim = vec3(x, 0, depth * sign);
    if (this.secondServe) this.serveKind = this.rng.chance(0.7) ? 'spin' : 'slice';
    else if (this.rng.chance(aggression * 0.55)) this.serveKind = 'power';
    else this.serveKind = this.rng.chance(0.25) ? 'slice' : 'flat';
    this.serveAt = SERVE_IDEAL_TIME - SERVE_SWING_TIME + this.rng.gauss() * serveNoise;
  }

  private duringToss(): Controls {
    const fire = this.me.swing.t >= this.serveAt;
    return { ...NO_CONTROLS, aim: this.serveAim, serve: fire ? this.serveKind : null };
  }

  // ---- 打った後 ----

  private recover(): Controls {
    const { world, brain } = this;
    if (this.planShots !== world.shots) {
      this.planShots = world.shots;
      this.plan = null;
      this.choice = null;
      const hit = world.lastHit;
      const short = Math.abs(this.me.body.pos.z) < 8.8;
      const good = (hit?.quality ?? 0) > 0.55;
      const serveVolley = hit?.serve === true && this.rng.chance(brain.netRush * 0.75 - 0.2);
      if (short && good && this.rng.chance(0.3 + brain.netRush)) this.atNet = true;
      else if (serveVolley) this.atNet = true;
      else if (Math.abs(this.me.body.pos.z) < 5) this.atNet = true;
      else this.atNet = false;
    }
    const target = world.lastHit?.target ?? vec3(0, 0, 0);
    const sign = sideSign(this.me.body.end);
    const home = this.atNet
      ? vec3(target.x * 0.3, 0, -sign * NET_POSITION)
      : vec3(-target.x * 0.14, 0, -sign * (halfLength + brain.depth));
    return { ...NO_CONTROLS, ...walkIntent(this.me, home, 1.6) };
  }

  // ---- 受ける側 ----

  private receive(): Controls {
    const { world, brain, me } = this;
    if (this.planShots !== world.shots) {
      this.planShots = world.shots;
      this.plan = null;
      this.choice = null;
      this.leave = false;
      this.replanIn = 0;
      const n = brain.positionNoise;
      this.noise = vec3(this.rng.gauss() * n, 0, this.rng.gauss() * n);
      this.judgeOut();
    }
    const isServe = world.lastHit?.serve === true;
    if (world.sinceHit < brain.reaction + (isServe ? SERVE_READ_TIME : 0)) return NO_CONTROLS;
    if (this.leave) return NO_CONTROLS;

    this.replanIn -= world.dt;
    if (this.replanIn <= 0) {
      this.replanIn = 0.1;
      this.plan = makePlan(world, this.id, brain.netRush, this.noise);
    }
    const plan = this.plan;
    if (!plan) return NO_CONTROLS;
    plan.steps--;
    const ttc = plan.steps * world.dt;
    const away = length(sub(plan.at, me.body.pos));
    const close = away < 0.35 || ttc < 0.3;
    const prepping = me.swing.phase === 'prep';
    let swing: ShotKind | null = null;
    if (!prepping && ttc < brain.prepTime && close) {
      this.choice = this.chooseShot(plan);
      swing = this.choice.kind;
    } else if (prepping && this.choice && ttc < 0.12 && this.rng.chance(brain.tactics * 0.1)) {
      // 打つ直前に、相手の動きを見てコースを決め直す
      this.choice = this.chooseShot(plan);
      swing = this.choice.kind;
    }
    const walk = walkIntent(me, plan.at, 5);
    return {
      ...NO_CONTROLS,
      ...walk,
      swing,
      side: plan.side,
      aim: this.choice?.aim ?? vec3(0, 0, sideSign(me.body.end) * 8),
    };
  }

  /** アウトになる球を見送るか。上手いほど正確に見きわめる */
  private judgeOut(): void {
    const landing = this.world.nextLanding();
    if (!landing || landing.inCourt) return;
    const out = Math.max(
      Math.abs(landing.pos.x) - halfSinglesWidth,
      Math.abs(landing.pos.z) - halfLength,
    );
    const error = this.rng.gauss() * 0.5 * (1.1 - this.brain.tactics);
    this.leave = out + error > 0.2;
  }

  /** 狙いの候補を点数で比べ、いちばん良いものを選ぶ */
  private chooseShot(plan: Plan): Choice {
    const { brain, me, opponent } = this;
    const s = sideSign(me.body.end);
    const oppDepth = Math.abs(opponent.body.pos.z);
    const oppAtNet = oppDepth < 6.5;
    const stretched = plan.slack < 0.02;
    const low = plan.ball.y < 0.5;
    const inside = Math.abs(plan.ball.z) < 9;
    const oppSpeed = CONFIG.player.maxSpeed * opponent.attrs.speed;
    const oppX = opponent.body.pos.x + opponent.body.vel.x * 0.25;
    const control = me.attrs.control;

    const kinds: { kind: ShotKind; bias: number; speed: number; sigma: number }[] = [
      { kind: 'normal', bias: 0.25, speed: 21, sigma: 0.45 },
      {
        kind: 'power',
        bias: (low || stretched ? -0.6 : 0.1) + brain.aggression * 0.35 - (me.stamina < 25 ? 1 : 0),
        speed: 27,
        sigma: 0.75,
      },
      {
        kind: 'slice',
        bias: brain.sliceLove * 0.6 - 0.25 + (low ? 0.2 : 0),
        speed: 16,
        sigma: 0.4,
      },
      {
        kind: 'lob',
        bias: -0.75 + brain.lobLove * 0.4 + (oppAtNet ? 0.8 : 0) + (stretched ? 0.35 : 0),
        speed: 11,
        sigma: 0.6,
      },
      { kind: 'bigLob', bias: -0.95 + (stretched ? 0.7 : 0), speed: 8, sigma: 0.7 },
      {
        kind: 'drop',
        bias: -0.9 + brain.dropLove * 0.7 + (oppDepth > halfLength + 1.8 && inside ? 0.6 : 0),
        speed: 10,
        sigma: 0.4,
      },
    ];

    let best: Choice = { kind: 'normal', aim: vec3(0, 0, s * 8) };
    let bestScore = -Infinity;
    for (const k of kinds) {
      if (k.kind === 'drop' && !inside) continue;
      for (const x of [-3.5, -2.4, 0, 2.4, 3.5]) {
        for (const depth of [10.6, 9, 6]) {
          if (depth === 6 && (k.kind !== 'normal' || Math.abs(x) < 3 || !inside)) continue;
          if (depth !== 10.6 && (k.kind === 'lob' || k.kind === 'bigLob' || k.kind === 'drop')) {
            continue;
          }
          const aim = vec3(x, 0, depth * s);
          const distance = length(sub(aim, plan.ball));
          const time = distance / k.speed + 0.4;
          const drop = k.kind === 'drop';
          const run = drop
            ? Math.hypot(x - oppX, oppDepth - 3.5)
            : Math.max(0, Math.abs(x + (x - plan.ball.x) * 0.25 - oppX) - 1);
          const open = clamp(run / (oppSpeed * time), 0, 1.4);
          const sigma = (k.sigma * (stretched ? 2 : 1)) / control;
          const riskX = smoothstep(2.4, 0.3, (halfSinglesWidth - Math.abs(x)) / sigma);
          const riskZ = smoothstep(2.4, 0.3, (halfLength - depth) / (sigma * 1.25));
          const risk = drop ? 0.25 : Math.max(riskX, riskZ);
          const caution = 1.5 - brain.aggression;
          const score =
            k.bias +
            open * (0.5 + brain.tactics * 0.9) -
            risk * caution * (stretched ? 1.6 : 0.9) -
            (stretched ? Math.abs(x) * 0.12 : 0) +
            this.rng.gauss() * (0.12 + 0.55 * (1 - brain.tactics));
          if (score > bestScore) {
            bestScore = score;
            best = { kind: k.kind, aim };
          }
        }
      }
    }
    return best;
  }
}

/** 標準的な頭の中身。選手と難易度ごとの違いは characters.ts で上書きする */
export const BASE_BRAIN: Brain = {
  reaction: 0.2,
  positionNoise: 0.12,
  prepTime: FULL_PREP,
  tactics: 0.6,
  aggression: 0.5,
  netRush: 0.15,
  lobLove: 0.2,
  sliceLove: 0.2,
  dropLove: 0.1,
  serveNoise: 0.05,
  depth: 1.1,
  lapse: 0.05,
};
