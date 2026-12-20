import type { Sound } from '../audio/sound';
import { CONFIG } from '../config';
import type { DebugApi } from '../core/debug';
import type { InputState } from '../core/input';
import type { Attributes } from '../game/actor';
import type { Brain } from '../game/ai';
import type { Look } from '../game/characters';
import { clamp01 } from '../game/math';
import { Match, type MatchEvent, type PointResult } from '../game/match';
import { Rng } from '../game/rng';
import { other, setsWon, umpireCall, type MatchFormat, type PlayerId } from '../game/score';
import { SERVES, SHOTS } from '../game/shots';
import { surfacePhysics, type SurfaceId } from '../game/surfaces';
import { FULL_PREP, NO_CONTROLS, type HitInfo, type WorldEvent } from '../game/world';
import type { BodySide } from '../player/player';
import { drawLineCall, lineDistance } from '../render/line-call';
import { Hud } from '../ui/hud';
import type { Vec3 } from '../world/vec3';
import { CourtView } from './court-view';
import { HumanControl } from './human';
import type { Scene } from './scene';

export interface Contestant {
  name: string;
  shortName: string;
  look: Look;
  attrs: Attributes;
  handedness: BodySide;
  /** null なら人が操作する */
  brain: Brain | null;
}

export interface MatchOptions {
  contestants: readonly [Contestant, Contestant];
  format: MatchFormat;
  surface: SurfaceId;
  /** ゲーム全体の速さ（1 = 実時間） */
  speed: number;
  assist: boolean;
  autoSide: boolean;
  replay: boolean;
  /** 最初の試合では操作の案内を長めに出す */
  guide: boolean;
  firstServer?: PlayerId;
  seed?: number;
  onOver: (match: Match) => void;
}

/** この距離（m）よりラインに近い判定は、拡大図で見せる */
const CLOSE_CALL = 0.11;

/** 試合の画面。人 vs CPU のほか、CPU 同士のデモにも使う */
export class MatchScene implements Scene {
  readonly match: Match;
  readonly view: CourtView;
  readonly hud: Hud;
  private readonly options: MatchOptions;
  private readonly sound: Sound | null;
  private readonly human: HumanControl | null;
  private readonly humanId: PlayerId | null;
  private readonly width: number;
  private readonly height: number;
  private time = 0;
  private stepTravel = 0;
  private callAt = -1;
  private pendingCall = '';
  private closeCall: { pos: Vec3; serve: boolean; out: boolean; t: number } | null = null;
  private replayPlanned = false;
  private finished = false;
  private servesMade = 0;
  private ralliesHit = 0;
  slowMotion = false;

  constructor(options: MatchOptions, width: number, height: number, sound: Sound | null) {
    this.options = options;
    this.sound = sound;
    this.width = width;
    this.height = height;
    const [a, b] = options.contestants;
    const rng = new Rng(options.seed);
    this.match = new Match({
      format: options.format,
      physics: surfacePhysics(options.surface),
      attrs: [a.attrs, b.attrs],
      brains: [a.brain, b.brain],
      firstServer: options.firstServer ?? (rng.chance(0.5) ? 0 : 1),
      dt: CONFIG.loop.stepSeconds * options.speed,
      rng,
      skipIntro: a.brain !== null,
    });
    const { world } = this.match;
    options.contestants.forEach((c, i) => {
      const actor = world.actors[i as PlayerId];
      actor.body = { ...actor.body, handedness: c.handedness, side: c.handedness };
    });
    this.humanId = a.brain === null ? 0 : null;
    world.actors[0].autoSide = a.brain !== null || options.autoSide;
    this.view = new CourtView(options.surface, [a.look, b.look], width, height);
    this.human = this.humanId === null ? null : new HumanControl(world, 0, this.view.camera);
    this.hud = new Hud([a.name, b.name], [a.look.shirt, b.look.shirt]);
    this.hud.setScore(this.match.score, false);
    if (!this.human) this.hud.setStamina(0, false);
    this.view.moods = ['rest', 'rest'];
    this.sound?.setAmbience(1);
  }

  dispose(): void {
    this.hud.dispose();
  }

  get introducing(): boolean {
    return this.match.phase === 'intro';
  }

  update(realDt: number, input: InputState): void {
    this.time += realDt;
    if (this.closeCall) this.closeCall.t += realDt;
    if (this.view.replaying) {
      this.view.updateReplay(realDt * this.options.speed);
      if (input.clicks.length > 0 || input.wasPressed('Space')) this.view.stopReplay();
      if (!this.view.replaying) {
        this.hud.setReplay(false);
        this.match.skip();
      }
      return;
    }
    if (this.slowMotion && Math.floor(this.time * 120) % 4 !== 0) return;

    const { match, view } = this;
    const pressed = input.clicks.length > 0 || input.wasPressed('Space');
    if (pressed && this.human && match.phase !== 'play') match.skip();
    const controls = this.human?.read(input) ?? NO_CONTROLS;
    const events = match.step(controls);
    for (const e of events) this.onMatchEvent(e);
    view.update(match.world, this.humanId ?? 0, match.world.dt);
    this.updateCalls();
    this.updateMoods();
    this.updateHud();
    if (this.human) this.footsteps();
    if (this.replayPlanned && match.phase === 'pointOver' && match.phaseTime > 1.25) {
      this.replayPlanned = false;
      const last = match.lastPoint;
      const seconds = Math.min(2.1 + match.phaseTime, 4.2);
      if (last && view.startReplay(seconds, this.time % 2 < 1 ? 1 : -1, view.camera.end)) {
        this.hud.setReplay(true);
        this.hud.clearCall();
      }
    }
  }

  // ---- できごとへの反応 ----

  private onMatchEvent(e: MatchEvent): void {
    switch (e.type) {
      case 'world':
        this.view.onEvents(this.match.world, [e.event]);
        this.onWorldEvent(e.event);
        break;
      case 'phase':
        if (e.phase === 'play') {
          this.sound?.setAmbience(0.35);
          this.closeCall = null;
        } else if (e.phase === 'pointOver' || e.phase === 'changeover') {
          this.sound?.setAmbience(1);
        }
        if (e.phase === 'changeover') this.hud.call('CHANGE ENDS', 'コートチェンジ', 'info', 2.6);
        if (e.phase === 'over' && !this.finished) {
          this.finished = true;
          this.options.onOver(this.match);
        }
        break;
      case 'endsChanged':
        this.view.setEnd(this.match.world.actors[0].body.end);
        break;
      case 'fault':
        this.hud.call('FAULT', e.reason === 'net' ? 'ネット' : 'アウト', 'bad', 1.1);
        this.call('Fault');
        this.showCloseCall(e.pos, true);
        break;
      case 'let':
        this.hud.call('LET', 'サーブのやり直し', 'info', 1.1);
        this.call('Let');
        break;
      case 'point':
        this.onPoint(e.result);
        break;
    }
  }

  private onWorldEvent(e: WorldEvent): void {
    const { sound } = this;
    const far = (z: number): boolean => z * (this.view.camera.end === 'near' ? 1 : -1) > 0;
    switch (e.type) {
      case 'hit':
        sound?.hit(
          e.hit.speed,
          e.hit.quality,
          far(e.hit.pos.z),
          e.hit.kind === 'slice' || e.hit.kind === 'drop',
        );
        if (e.hit.serve) this.hud.showSpeed(e.hit.speed, e.hit.shotName);
        else if (e.hit.stroke === 'smash') this.hud.showSpeed(e.hit.speed, e.hit.shotName);
        if (e.hit.by === this.humanId) this.coach(e.hit);
        break;
      case 'bounce':
        if (e.speed > 1.5) sound?.bounce(e.speed, far(e.pos.z));
        break;
      case 'net':
        sound?.net();
        break;
      case 'whiff':
        sound?.whiff();
        if (e.by === this.humanId) this.feedback('空振り', 'warn');
        break;
      case 'toss':
      case 'wall':
      case 'verdict':
        break;
    }
  }

  private feedback(text: string, tone: 'perfect' | 'good' | 'warn'): void {
    const { body } = this.match.world.actors[0];
    const p = this.view.camera.project({ ...body.pos, y: 2.25 });
    if (p) this.hud.showFeedback(text, tone, p.x, p.y);
  }

  /** 打った球を評価し、良くなかったときはその理由を伝える */
  private coach(hit: HitInfo): void {
    if (hit.serve) {
      this.servesMade++;
      if (hit.quality > 0.95) this.feedback('PERFECT', 'perfect');
      else if (hit.quality > 0.72) this.feedback('GOOD', 'good');
      else this.feedback('タイミングが合っていない', 'warn');
      return;
    }
    this.ralliesHit++;
    if (hit.quality > 0.84) this.feedback('PERFECT', 'perfect');
    else if (hit.quality > 0.64) this.feedback('GOOD', 'good');
    else if (hit.prep < FULL_PREP * 0.55) this.feedback('準備が遅い', 'warn');
    else if (hit.cost > 0.7) this.feedback('打点が合っていない', 'warn');
    else if (hit.quality < 0.5) this.feedback('体勢が苦しい', 'warn');
  }

  private onPoint(r: PointResult): void {
    const { match, sound, hud } = this;
    const { contestants } = this.options;
    const me = this.humanId;
    const won = me === null || r.winner === me;
    const { change } = r;
    const main =
      r.reason === 'ace'
        ? 'ACE'
        : r.reason === 'winner'
          ? 'WINNER'
          : r.reason === 'doubleFault'
            ? 'DOUBLE FAULT'
            : r.reason === 'out'
              ? 'OUT'
              : 'NET';
    let sub = `ポイント ${contestants[r.winner].name}`;
    if (change.match) sub = `ゲームセット マッチ ${contestants[r.winner].name}`;
    else if (change.set) sub = `セット ${contestants[r.winner].name}`;
    else if (change.broke) sub = `ブレーク！ ゲーム ${contestants[r.winner].name}`;
    else if (change.game) sub = `ゲーム ${contestants[r.winner].name}`;
    if (change.tiebreakStarts) sub += '・タイブレークへ';
    hud.call(main, sub, change.game ? 'big' : won ? 'good' : 'bad', change.game ? 2.8 : 1.9);

    const big = clamp01((r.rally - 3) / 14 + (change.game ? 0.35 : 0) + (change.set ? 0.5 : 0));
    const spectacular = r.reason === 'ace' || r.reason === 'winner';
    const amount = clamp01((spectacular ? 0.4 : 0.16) + big * 0.6);
    this.view.stadium.cheer(amount + 0.2);
    sound?.applause(amount);
    if (spectacular) sound?.cheer(0.45 + amount * 0.55);
    else if (r.rally > 4) sound?.sigh();
    if (r.reason === 'out' || r.reason === 'doubleFault') {
      if (r.pos) this.call(r.reason === 'out' ? 'Out' : 'Fault');
      this.showCloseCall(r.pos, r.reason === 'doubleFault');
    } else if (spectacular && match.world.lastHit) {
      this.showCloseCall(this.lastGoodBounce, match.world.shots === 1, false);
    }
    this.scheduleUmpire(r);
    const worthy =
      r.reason === 'ace' ? big > 0.3 || change.game : spectacular && (r.rally >= 5 || change.game);
    this.replayPlanned = this.options.replay && me !== null && worthy;
  }

  private get lastGoodBounce(): Vec3 | null {
    return this.match.world.firstBounce;
  }

  private showCloseCall(pos: Vec3 | null, serve: boolean, out = true): void {
    if (!pos || this.humanId === null) return;
    const target = serve ? this.match.world.serveTarget() : null;
    if (Math.abs(lineDistance(pos, target)) > CLOSE_CALL) return;
    this.closeCall = { pos, serve, out, t: 0 };
  }

  /** 得点のコールは、判定のコールから少し間を空ける */
  private scheduleUmpire(r: PointResult): void {
    const { contestants } = this.options;
    const names = [contestants[0].shortName, contestants[1].shortName] as const;
    const { score } = r.change;
    let text = umpireCall(score, names);
    if (r.change.match) text = `Game, set and match, ${names[r.winner]}`;
    else if (r.change.set) text = `Game and set, ${names[r.winner]}`;
    else if (r.change.game) text = `Game, ${names[r.winner]}`;
    this.pendingCall = text;
    this.callAt = this.time + 1.3;
  }

  private call(text: string): void {
    if (this.humanId !== null) this.sound?.call(text);
  }

  private updateCalls(): void {
    if (this.callAt < 0 || this.time < this.callAt) return;
    this.callAt = -1;
    this.call(this.pendingCall);
  }

  private updateMoods(): void {
    const { match, view } = this;
    if (match.phase === 'play') view.moods = ['play', 'play'];
    else if (match.phase === 'pointOver' && match.lastPoint && !match.faulted) {
      const w = match.lastPoint.winner;
      const t = match.phaseTime;
      const big = match.lastPoint.change.game;
      const mood = match.lastPoint.change.match
        ? 'champion'
        : t < (big ? 2.2 : 1.1)
          ? 'happy'
          : 'rest';
      const sad = t < 2 || match.lastPoint.change.match ? 'sad' : 'rest';
      view.moods = w === 0 ? [mood, sad] : [sad, mood];
    } else if (match.phase === 'over' && match.score.winner !== null) {
      view.moods = match.score.winner === 0 ? ['champion', 'sad'] : ['sad', 'champion'];
    } else view.moods = ['rest', 'rest'];
  }

  private updateHud(): void {
    const { match, hud } = this;
    const { world } = match;
    hud.setScore(match.score, match.secondServe);
    hud.setRally(world.live || match.phase === 'pointOver' ? world.shots : 0);
    if (!this.human) return;
    const me = world.actors[0];
    hud.setStamina(me.stamina);
    const { phase } = me.swing;
    if (phase === 'prep') hud.setShotName(SHOTS[me.swing.kind].name);
    else if (phase === 'serveSwing') hud.setShotName(SERVES[me.swing.serveKind].name);
    else if (phase === 'idle') hud.setShotName('');
    hud.setPrompt(this.promptText());
  }

  private promptText(): string {
    const { match } = this;
    const { phase } = match.world.actors[0].swing;
    if (match.phase !== 'play') return '';
    const help = this.options.guide && this.servesMade < 4;
    if (phase === 'hold') return '[Space] トスを上げる　[A][D] 立ち位置';
    if (phase === 'toss') return '輪が重なる瞬間に [左クリック]';
    if (help && this.ralliesHit < 5 && match.score.server === 1 && !match.world.live) {
      return '[W][A][S][D] で動き、早めに [左クリック] で構える';
    }
    return '';
  }

  private footsteps(): void {
    const { vel } = this.match.world.actors[0].body;
    const speed = Math.hypot(vel.x, vel.z);
    this.stepTravel += speed * this.match.world.dt;
    if (speed > 2 && this.stepTravel > 1.15) {
      this.stepTravel = 0;
      this.sound?.step();
    }
  }

  // ---- 描画 ----

  render(ctx: CanvasRenderingContext2D, alpha: number): void {
    const { match, view, human } = this;
    const playing = match.phase === 'play' && human !== null;
    view.render(ctx, match.world, alpha, (c) => {
      if (playing) human.drawDecals(c, this.options.assist, this.time, 1 / 60);
    });
    if (playing && !view.replaying) human.drawTossTiming(ctx);
    view.drawVignette(ctx, human ? 0.3 : 0.42);
    if (match.phase === 'changeover') {
      const t = match.phaseTime;
      view.drawWipe(ctx, 1 - Math.abs(t - 1.7) / 0.55);
    }
    const c = this.closeCall;
    if (c && c.t < 3.4) {
      const target = c.serve ? match.world.serveTarget() : null;
      drawLineCall(ctx, this.width - 286, this.height - 250, c.pos, target, c.out, c.t);
    }
  }

  /** 結果の表示用：セットの数 */
  setsOf(id: PlayerId): readonly [number, number] {
    return [setsWon(this.match.score, id), setsWon(this.match.score, other(id))];
  }

  attachDebug(debug: DebugApi): void {
    debug.addInfo(() => {
      const { world } = this.match;
      const q = world.lastHit;
      return `Phase ${this.match.phase} 構え ${world.actors[0].swing.phase} 質 ${q?.quality.toFixed(2) ?? '-'}`;
    });
    debug.addHotkey('F6', 'スローモーション', () => {
      this.slowMotion = !this.slowMotion;
    });
  }
}
