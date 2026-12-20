import { changeEnd } from '../player/player';
import { oppositeSide } from '../world/court';
import { length, sub, vec3, type Vec3 } from '../world/vec3';
import { setSwing, type Attributes } from './actor';
import { CpuController, walkIntent, type Brain } from './ai';
import type { Rng } from './rng';
import {
  awardPoint,
  newScore,
  other,
  pointStake,
  serveCourt,
  type MatchFormat,
  type PlayerId,
  type Score,
  type ScoreChange,
} from './score';
import type { BallPhysicsParams } from '../physics/ball';
import { NO_CONTROLS, World, type Controls, type PointReason, type WorldEvent } from './world';

/**
 * intro: 選手紹介 / ready: 位置につく / play: サーブからポイント終了まで /
 * pointOver: 余韻 / changeover: コートチェンジ / over: 試合終了
 */
export type MatchPhase = 'intro' | 'ready' | 'play' | 'pointOver' | 'changeover' | 'over';

export interface PlayerStats {
  points: number;
  aces: number;
  doubleFaults: number;
  winners: number;
  /** 良い体勢から外したミス */
  unforced: number;
  /** 体勢を崩されて外したミス */
  forced: number;
  firstServes: number;
  firstServesIn: number;
  servePoints: number;
  servePointsWon: number;
  breakChances: number;
  breaks: number;
  /** 最速サーブ（m/s） */
  topServe: number;
  /** 走った距離（m） */
  distance: number;
}

const emptyStats = (): PlayerStats => ({
  points: 0,
  aces: 0,
  doubleFaults: 0,
  winners: 0,
  unforced: 0,
  forced: 0,
  firstServes: 0,
  firstServesIn: 0,
  servePoints: 0,
  servePointsWon: 0,
  breakChances: 0,
  breaks: 0,
  topServe: 0,
  distance: 0,
});

export interface PointResult {
  winner: PlayerId;
  server: PlayerId;
  reason: PointReason;
  /** ミスで終わったときの落ちた地点 */
  pos: Vec3 | null;
  /** 打ち合った回数 */
  rally: number;
  change: ScoreChange;
}

export type MatchEvent =
  | { type: 'world'; event: WorldEvent }
  | { type: 'phase'; phase: MatchPhase }
  | { type: 'point'; result: PointResult }
  | { type: 'fault'; reason: 'out' | 'net'; pos: Vec3 | null }
  | { type: 'let' }
  | { type: 'endsChanged' };

export interface MatchSetup {
  format: MatchFormat;
  physics: BallPhysicsParams;
  attrs: readonly [Attributes, Attributes];
  /** CPU の考え方。null の側は人が操作する */
  brains: readonly [Brain | null, Brain | null];
  firstServer: PlayerId;
  dt: number;
  rng: Rng;
  /** 試合前の紹介を飛ばす */
  skipIntro?: boolean;
}

const INTRO_TIME = 4.5;
const POINT_OVER_TIME = 2.6;
const GAME_OVER_TIME = 3.4;
const FAULT_TIME = 1.3;
const CHANGEOVER_TIME = 3.4;
const READY_LIMIT = 3.5;

/** 1 試合の進行。サーブ順・得点・コートチェンジ・記録を受け持つ */
export class Match {
  readonly world: World;
  score: Score;
  phase: MatchPhase = 'intro';
  phaseTime = 0;
  secondServe = false;
  readonly stats: [PlayerStats, PlayerStats] = [emptyStats(), emptyStats()];
  longestRally = 0;
  /** 試合時間（秒） */
  elapsed = 0;
  lastPoint: PointResult | null = null;

  private readonly cpus: [CpuController | null, CpuController | null];
  private readonly dt: number;
  private pendingFault = false;
  private events: MatchEvent[] = [];

  constructor(setup: MatchSetup) {
    this.dt = setup.dt;
    this.score = newScore(setup.format, setup.firstServer);
    this.world = new World(setup.physics, setup.rng, setup.attrs, setup.dt);
    const cpu = (id: PlayerId): CpuController | null => {
      const b = setup.brains[id];
      return b ? new CpuController(this.world, id, b, setup.rng) : null;
    };
    this.cpus = [cpu(0), cpu(1)];
    for (const id of [0, 1] as const) this.world.actors[id].lapse = setup.brains[id]?.lapse ?? 0;
    if (setup.skipIntro) this.enter('ready');
  }

  get serveBox(): 'deuce' | 'ad' {
    return serveCourt(this.score);
  }

  /** フォルトかレットの後の待ち時間か */
  get faulted(): boolean {
    return this.pendingFault;
  }

  /** 待ち時間を飛ばす（クリックなど） */
  skip(): void {
    if (this.phase === 'intro' && this.phaseTime > 0.5) this.enter('ready');
    else if (this.phase === 'pointOver' && this.phaseTime > 0.7 && !this.pendingFault) {
      this.phaseTime = Math.max(this.phaseTime, GAME_OVER_TIME);
    }
  }

  step(human: Controls): readonly MatchEvent[] {
    this.events = [];
    this.phaseTime += this.dt;
    if (this.phase !== 'intro' && this.phase !== 'over') this.elapsed += this.dt;
    const controls: [Controls, Controls] = [this.controlsFor(0, human), this.controlsFor(1, human)];
    const before = [this.world.actors[0].body.pos, this.world.actors[1].body.pos] as const;
    for (const event of this.world.step(controls)) {
      this.events.push({ type: 'world', event });
      this.onWorldEvent(event);
    }
    if (this.phase === 'play') {
      for (const id of [0, 1] as const) {
        this.stats[id].distance += length(sub(this.world.actors[id].body.pos, before[id]));
      }
    }
    this.advancePhase();
    return this.events;
  }

  private controlsFor(id: PlayerId, human: Controls): Controls {
    if (this.phase === 'play') return this.cpus[id]?.update() ?? human;
    if (this.phase === 'ready' || (this.phase === 'pointOver' && this.phaseTime > 1.1)) {
      // 待ち時間には、次の位置まで自動で歩く
      return { ...NO_CONTROLS, ...walkIntent(this.world.actors[id], this.startPosition(id), 2) };
    }
    return NO_CONTROLS;
  }

  private startPosition(id: PlayerId): Vec3 {
    const { world } = this;
    const { server } = this.score;
    return id === server
      ? world.servePosition(id, this.serveBox)
      : world.receivePosition(id, this.serveBox);
  }

  private enter(phase: MatchPhase): void {
    this.phase = phase;
    this.phaseTime = 0;
    this.events.push({ type: 'phase', phase });
  }

  private advancePhase(): void {
    const t = this.phaseTime;
    switch (this.phase) {
      case 'intro':
        if (t > INTRO_TIME) this.enter('ready');
        break;
      case 'ready': {
        const arrived = ([0, 1] as const).every(
          (id) => length(sub(this.world.actors[id].body.pos, this.startPosition(id))) < 0.12,
        );
        if ((arrived && t > 0.35) || t > READY_LIMIT) this.startServe();
        break;
      }
      case 'pointOver':
        if (this.pendingFault) {
          if (t > FAULT_TIME) {
            this.pendingFault = false;
            this.enter('ready');
          }
          break;
        }
        if (t > (this.lastPoint?.change.game ? GAME_OVER_TIME : POINT_OVER_TIME)) {
          if (this.lastPoint?.change.match) this.enter('over');
          else if (this.lastPoint?.change.changeEnds) this.enter('changeover');
          else this.enter('ready');
        }
        break;
      case 'changeover':
        if (t > CHANGEOVER_TIME / 2 && t - this.dt <= CHANGEOVER_TIME / 2) this.swapEnds();
        if (t > CHANGEOVER_TIME) this.enter('ready');
        break;
      case 'play':
      case 'over':
        break;
    }
  }

  private swapEnds(): void {
    this.world.clearBall();
    for (const id of [0, 1] as const) {
      const a = this.world.actors[id];
      a.body = changeEnd(a.body, oppositeSide(a.body.end));
      a.stamina = Math.min(100, a.stamina + 40);
    }
    // 新しいエンドの開始位置から始める
    for (const id of [0, 1] as const) {
      const a = this.world.actors[id];
      a.body = { ...a.body, pos: this.startPosition(id), vel: vec3(0, 0, 0) };
    }
    this.events.push({ type: 'endsChanged' });
  }

  private startServe(): void {
    const { server } = this.score;
    const { world } = this;
    for (const id of [0, 1] as const) {
      const a = world.actors[id];
      a.body = { ...a.body, pos: this.startPosition(id), vel: vec3(0, 0, 0) };
    }
    world.prepareServe(server, this.serveBox);
    for (const cpu of this.cpus) {
      if (!cpu) continue;
      cpu.secondServe = this.secondServe;
      cpu.reset();
    }
    this.enter('play');
  }

  private onWorldEvent(e: WorldEvent): void {
    if (e.type === 'hit' && e.hit.serve) {
      const s = this.stats[e.hit.by];
      s.topServe = Math.max(s.topServe, e.hit.speed);
      if (!this.secondServe) s.firstServes++;
      return;
    }
    if (e.type !== 'verdict' || this.phase !== 'play') return;
    const v = e.verdict;
    if (v.type === 'let') {
      if (!this.secondServe) this.stats[this.score.server].firstServes--;
      this.pendingFault = true;
      this.events.push({ type: 'let' });
      this.enter('pointOver');
    } else if (v.type === 'fault') {
      if (this.secondServe) {
        this.stats[this.score.server].doubleFaults++;
        this.finishPoint(other(this.score.server), 'doubleFault', v.pos, 0);
      } else {
        this.secondServe = true;
        this.pendingFault = true;
        this.events.push({ type: 'fault', reason: v.reason, pos: v.pos });
        this.enter('pointOver');
      }
    } else {
      this.finishPoint(v.winner, v.reason, v.pos, this.world.shots);
    }
  }

  private finishPoint(
    winner: PlayerId,
    reason: PointReason,
    pos: Vec3 | null,
    rally: number,
  ): void {
    const { server } = this.score;
    const loser = other(winner);
    const stake = pointStake(this.score);
    const change = awardPoint(this.score, winner);
    const w = this.stats[winner];
    w.points++;
    if (reason === 'ace') w.aces++;
    if (reason === 'winner') w.winners++;
    if (reason === 'out' || reason === 'net') {
      if ((this.world.lastHit?.footing ?? 0) > 0.6) this.stats[loser].unforced++;
      else this.stats[loser].forced++;
    }
    this.stats[server].servePoints++;
    if (winner === server) this.stats[server].servePointsWon++;
    if (!this.secondServe) this.stats[server].firstServesIn++;
    if (!this.score.tiebreak && stake && awardPoint(this.score, other(server)).broke) {
      this.stats[other(server)].breakChances++;
      if (change.broke) this.stats[winner].breaks++;
    }
    for (const a of this.world.actors) a.stamina = Math.min(100, a.stamina + 14);
    this.longestRally = Math.max(this.longestRally, rally);
    this.score = change.score;
    this.secondServe = false;
    this.lastPoint = { winner, server, reason, pos, rally, change };
    this.events.push({ type: 'point', result: this.lastPoint });
    this.enter('pointOver');
  }

  /** 途中でやめるとき：構えを解く */
  relax(): void {
    for (const a of this.world.actors) setSwing(a, 'idle');
  }
}
