import type { Sound } from '../audio/sound';
import { CONFIG } from '../config';
import type { InputState } from '../core/input';
import type { Attributes } from '../game/actor';
import { setSwing } from '../game/actor';
import { CpuController, walkIntent } from '../game/ai';
import { CHARACTERS, scaleCharacter, type Look } from '../game/characters';
import { solveLaunch } from '../game/flight';
import { Rng } from '../game/rng';
import { SERVES, SHOTS } from '../game/shots';
import { surfacePhysics, type SurfaceId } from '../game/surfaces';
import { NO_CONTROLS, World, type HitInfo, type Verdict, type WorldEvent } from '../game/world';
import type { BodySide } from '../player/player';
import { fillGroundCircle, strokeGroundCircle } from '../render/court-renderer';
import { h, setText } from '../ui/dom';
import { Hud } from '../ui/hud';
import { halfLength } from '../world/court';
import { length, sub, vec3, type Vec3 } from '../world/vec3';
import { CourtView } from './court-view';
import { HumanControl } from './human';
import type { Scene } from './scene';

export type PracticeMode = 'tutorial' | 'rally' | 'target' | 'serve';

export interface PracticeResult {
  mode: PracticeMode;
  score: number;
}

export interface PracticeOptions {
  mode: PracticeMode;
  surface: SurfaceId;
  attrs: Attributes;
  look: Look;
  handedness: BodySide;
  speed: number;
  assist: boolean;
  autoSide: boolean;
  best: number;
  onOver: (result: PracticeResult) => void;
  /** 記録が伸びたとき（ラリー練習は終わりがないので、その場で保存する） */
  onBest: (mode: PracticeMode, score: number) => void;
}

/** 1 球の練習が終わったときの結果 */
interface Outcome {
  /** 自分の球が相手コート（サーブなら区画）に入った */
  ok: boolean;
  landing: Vec3 | null;
  hit: HitInfo | null;
}

interface Step {
  title: string;
  text: string;
  goal: number;
  /** 球出しの種類。none は動くだけ */
  feed: 'none' | 'easy' | 'wide' | 'serve';
  /** 成功なら true */
  check: (o: Outcome) => boolean;
  /** 失敗したときの助言 */
  hint: string;
}

const TUTORIAL: readonly Step[] = [
  {
    title: '1. 動く',
    text: '[W][A][S][D] で、青い輪まで走ろう',
    goal: 3,
    feed: 'none',
    check: () => false,
    hint: '',
  },
  {
    title: '2. 打ち返す',
    text: '青い輪に入って、ボールが来る前に [左クリック]。あとは自動で振る',
    goal: 3,
    feed: 'easy',
    check: (o) => o.ok,
    hint: '早めにクリックして構えておくほど正確になる',
  },
  {
    title: '3. 狙う',
    text: 'マウスカーソルの位置へ飛ぶ。サイドライン寄り（中央から 2m より外）に落とそう',
    goal: 3,
    feed: 'easy',
    check: (o) => o.ok && Math.abs(o.landing?.x ?? 0) > 2,
    hint: 'カーソルをコートの端に置いたまま打つ。ラインぎりぎりは外れやすい',
  },
  {
    title: '4. 早く構える',
    text: '相手が打ったらすぐクリック。黄色い輪が縮むまで待って「PERFECT」を出そう',
    goal: 2,
    feed: 'easy',
    check: (o) => (o.hit?.quality ?? 0) > 0.84,
    hint: '輪が小さいほど散らばらない。走りながら打つと精度が落ちる',
  },
  {
    title: '5. ロブ',
    text: '[Shift]+[左クリック] で高いロブ。ネットに出た相手の頭上を抜く球',
    goal: 2,
    feed: 'easy',
    check: (o) => o.ok && (o.hit?.kind === 'lob' || o.hit?.kind === 'bigLob'),
    hint: '[Shift] を押しながらクリックする',
  },
  {
    title: '6. パワーショット',
    text: '[Space]+[左クリック] で強打。速いが散らばりやすく、スタミナも使う',
    goal: 2,
    feed: 'easy',
    check: (o) => o.ok && o.hit?.kind === 'power',
    hint: '[Space] を押しながらクリック。ラインより 1m 内側を狙うと安全',
  },
  {
    title: '7. サーブ',
    text: '[Space] でトス、白い輪と重なる瞬間に [左クリック]。黄色い区画に入れよう',
    goal: 2,
    feed: 'serve',
    check: (o) => o.ok,
    hint: 'カーソルを黄色い区画の中に置いておく',
  },
];

const TARGET_BALLS = 15;
const SERVE_BALLS = 10;
const TARGET_RADIUS = 1.15;
const BULL_RADIUS = 0.5;

/** 練習の画面：チュートリアル・ラリー・ターゲット・サーブ */
export class PracticeScene implements Scene {
  readonly view: CourtView;
  readonly hud: Hud;
  private readonly world: World;
  private readonly human: HumanControl;
  private readonly partner: CpuController | null;
  private readonly options: PracticeOptions;
  private readonly sound: Sound | null;
  private readonly rng = new Rng();

  private readonly panel: HTMLElement;
  private readonly title = h('div', { class: 'obj-title' });
  private readonly body = h('div', { class: 'obj-body' });
  private readonly count = h('div', { class: 'obj-count' });

  private time = 0;
  private wait = 1.2;
  private inPlay = false;
  private myHit: HitInfo | null = null;
  private landing: Vec3 | null = null;

  private stepIndex = 0;
  private done = 0;
  private runTo: Vec3 | null = null;
  private used = 0;
  private score = 0;
  private best: number;
  private target: Vec3 | null = null;
  private finished = false;
  private celebrate = 0;

  constructor(options: PracticeOptions, width: number, height: number, sound: Sound | null) {
    this.options = options;
    this.sound = sound;
    this.best = options.best;
    const coach = CHARACTERS[0]!;
    const cpu = scaleCharacter(coach, 'hard');
    this.world = new World(
      surfacePhysics(options.surface),
      this.rng,
      [options.attrs, { ...cpu.attrs, control: 1.5, speed: 1.15, power: 0.82 }],
      CONFIG.loop.stepSeconds * options.speed,
    );
    const me = this.world.actors[0];
    me.body = { ...me.body, handedness: options.handedness, side: options.handedness };
    me.autoSide = options.autoSide;
    this.view = new CourtView(options.surface, [options.look, coach.look], width, height);
    this.human = new HumanControl(this.world, 0, this.view.camera);
    const rally = options.mode === 'rally';
    // ラリーの相手は、つながることを優先して真ん中寄りに返す
    this.partner = rally
      ? new CpuController(
          this.world,
          1,
          { ...cpu.brain, aggression: 0, tactics: 0.1, reaction: 0.05, netRush: 0, lapse: 0 },
          this.rng,
        )
      : null;
    this.view.hidden[1] = !rally;
    this.world.active[1] = rally;
    this.hud = new Hud(['', ''], ['', '']);
    this.hud.hideBoard();
    this.panel = h('div', { class: 'objective' }, this.title, this.body, this.count);
    this.hud.root.append(this.panel);
    sound?.setAmbience(0.25);
    this.refreshPanel();
  }

  dispose(): void {
    this.hud.dispose();
  }

  private get step(): Step | null {
    return this.options.mode === 'tutorial' ? (TUTORIAL[this.stepIndex] ?? null) : null;
  }

  private get serving(): boolean {
    return this.options.mode === 'serve' || this.step?.feed === 'serve';
  }

  update(realDt: number, input: InputState): void {
    this.time += realDt;
    this.celebrate = Math.max(0, this.celebrate - realDt);
    const controls = this.human.read(input);
    const other = this.partner?.update() ?? NO_CONTROLS;
    if (this.partner && !this.world.live) {
      Object.assign(other, walkIntent(this.world.actors[1], vec3(0, 0, halfLength + 1), 2));
    }
    const events = this.world.step([controls, other]);
    this.view.onEvents(this.world, events);
    for (const e of events) this.onEvent(e);
    this.view.update(this.world, 0, this.world.dt);
    this.advance(realDt);
    this.updateHud();
  }

  private advance(dt: number): void {
    if (this.finished) return;
    const step = this.step;
    if (step?.feed === 'none') {
      this.runStep();
      return;
    }
    if (this.inPlay) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    if (this.serving) this.startServe();
    else this.feed();
  }

  /** 移動の練習：輪まで走る */
  private runStep(): void {
    const spots = [
      vec3(-3.2, 0, -halfLength - 0.5),
      vec3(3.2, 0, -halfLength - 0.5),
      vec3(0, 0, -6),
    ];
    this.runTo = spots[this.done % spots.length]!;
    if (length(sub(this.runTo, this.world.actors[0].body.pos)) < 0.6) this.succeed();
  }

  private feed(): void {
    const { mode } = this.options;
    const from = vec3(0, 1.1, halfLength - 0.5);
    const me = this.world.actors[0].body.pos;
    let x = this.rng.range(-2.6, 2.6);
    if (mode === 'tutorial') x = me.x * 0.3 + (this.done % 2 === 0 ? 1.4 : -1.2);
    if (mode === 'target') x = this.rng.range(-3, 3);
    const target = vec3(Math.max(-3.3, Math.min(3.3, x)), 0, -this.rng.range(7.4, 8.6));
    const launch = solveLaunch(
      from,
      target,
      { ...SHOTS.normal, speed: mode === 'tutorial' ? 18.5 : 22, clearance: 0.7 },
      this.world.params,
    );
    this.world.launch(from, launch.vel, launch.spin, 1);
    this.sound?.hit(20, 0.6, true, false);
    this.begin();
    if (mode === 'target') this.placeTarget();
  }

  private begin(): void {
    this.inPlay = true;
    this.myHit = null;
    this.landing = null;
  }

  private placeTarget(): void {
    const spots = [
      vec3(-2.7, 0, 9.6),
      vec3(2.7, 0, 9.6),
      vec3(-2.7, 0, 6.2),
      vec3(2.7, 0, 6.2),
      vec3(0, 0, 10),
    ];
    this.target = this.rng.pick(
      spots.filter((s) => s.x !== this.target?.x || s.z !== this.target?.z),
    );
  }

  private startServe(): void {
    const box = this.used % 2 === 0 ? 'deuce' : 'ad';
    const a = this.world.actors[0];
    a.body = { ...a.body, pos: this.world.servePosition(0, box), vel: vec3(0, 0, 0) };
    this.world.prepareServe(0, box);
    this.begin();
    if (this.options.mode === 'serve') {
      const t = this.world.serveTarget()!;
      const outer = Math.abs(t.x0) > Math.abs(t.x1) ? t.x0 : t.x1;
      const wide = this.rng.chance(0.5);
      this.target = vec3(outer * (wide ? 0.78 : 0.22), 0, 5.3);
    }
  }

  private onEvent(e: WorldEvent): void {
    const { sound } = this;
    if (e.type === 'hit') {
      const { hit } = e;
      sound?.hit(hit.speed, hit.quality, hit.by === 1, hit.kind === 'slice' || hit.kind === 'drop');
      if (hit.by === 0) {
        this.myHit = hit;
        if (hit.serve) this.hud.showSpeed(hit.speed, hit.shotName);
        this.feedback(hit);
      }
    } else if (e.type === 'bounce') {
      if (e.speed > 1.5) sound?.bounce(e.speed, e.pos.z > 0);
      if (e.count === 1 && this.world.lastHitter === 0) this.landing = e.pos;
    } else if (e.type === 'net') sound?.net();
    else if (e.type === 'whiff') sound?.whiff();
    else if (e.type === 'verdict') this.onVerdict(e.verdict);
    // 練習では、相手がいなければ自分の球が落ちた時点で 1 球を終える
    if (e.type === 'bounce' && this.inPlay && !this.partner && this.myHit && this.world.live) {
      this.world.live = false;
      this.conclude({ ok: true, landing: e.pos, hit: this.myHit });
    }
    if (e.type === 'hit' && this.partner && hitByMe(e.hit)) {
      const n = Math.ceil(this.world.shots / 2);
      if (n > this.best) {
        this.best = n;
        this.options.onBest('rally', n);
      }
      this.score = n;
      this.refreshPanel();
    }
  }

  private feedback(hit: HitInfo): void {
    const { body } = this.world.actors[0];
    const p = this.view.camera.project({ ...body.pos, y: 2.25 });
    if (!p) return;
    const perfect = hit.quality > (hit.serve ? 0.95 : 0.84);
    if (perfect) this.hud.showFeedback('PERFECT', 'perfect', p.x, p.y);
    else if (hit.quality > 0.64) this.hud.showFeedback('GOOD', 'good', p.x, p.y);
    else {
      const why = hit.serve
        ? 'タイミングが合っていない'
        : hit.prep < 0.3
          ? '準備が遅い'
          : '体勢が苦しい';
      this.hud.showFeedback(why, 'warn', p.x, p.y);
    }
  }

  private onVerdict(v: Verdict): void {
    if (!this.inPlay) return;
    if (v.type === 'let') {
      this.hud.call('LET', 'やり直し', 'info', 1);
      this.inPlay = false;
      this.wait = 1;
      return;
    }
    const pos = v.type === 'fault' || v.reason === 'out' || v.reason === 'net' ? v.pos : null;
    const mine = this.world.lastHitter === 0;
    const ok = mine && v.type === 'point' && (v.reason === 'winner' || v.reason === 'ace');
    if (mine && !ok) {
      const text =
        v.type === 'fault' ? 'FAULT' : v.type === 'point' && v.reason === 'net' ? 'NET' : 'OUT';
      this.hud.call(text, '', 'bad', 1);
    }
    this.conclude({ ok, landing: ok ? this.landing : pos, hit: this.myHit });
  }

  private conclude(o: Outcome): void {
    this.inPlay = false;
    this.wait = this.partner ? 1.6 : 1.1;
    if (this.options.mode === 'rally') return;
    if (this.step) {
      if (this.step.check(o)) this.succeed();
      else if (this.step.hint)
        this.hud.call('もう一度', this.step.hint.replace(/[[\]]/g, ''), 'info', 2);
      return;
    }
    this.used++;
    let gain = 0;
    if (o.ok && this.target && o.landing) {
      const d = length(sub(this.target, o.landing));
      gain = d < BULL_RADIUS ? 100 : d < TARGET_RADIUS ? 60 : 10;
    }
    this.score += gain;
    if (gain >= 60) {
      this.hud.call(
        gain === 100 ? '100点' : '60点',
        gain === 100 ? 'ど真ん中' : 'ナイスショット',
        'good',
        1.1,
      );
      this.sound?.applause(gain === 100 ? 0.5 : 0.25);
      this.view.particles.spark(vec3(this.target!.x, 0.3, this.target!.z), 1);
    }
    const total = this.options.mode === 'target' ? TARGET_BALLS : SERVE_BALLS;
    if (this.used >= total) {
      this.finished = true;
      if (this.score > this.best) this.options.onBest(this.options.mode, this.score);
      this.options.onOver({ mode: this.options.mode, score: this.score });
    }
    this.refreshPanel();
  }

  private succeed(): void {
    const step = this.step;
    if (!step) return;
    this.done++;
    this.sound?.ui('select');
    if (this.done >= step.goal) {
      this.stepIndex++;
      this.done = 0;
      this.runTo = null;
      this.wait = 1.6;
      this.inPlay = false;
      this.world.clearBall();
      setSwing(this.world.actors[0], 'idle');
      this.hud.call('クリア', this.step?.title ?? '', 'good', 1.5);
      this.sound?.applause(0.3);
      this.view.stadium.cheer(0.6);
      if (!this.step) {
        this.finished = true;
        this.options.onOver({ mode: 'tutorial', score: 0 });
      }
    }
    this.refreshPanel();
  }

  private refreshPanel(): void {
    const { mode } = this.options;
    const step = this.step;
    if (mode === 'tutorial') {
      if (!step) {
        setText(this.title, '全項目クリア');
        setText(this.body, '');
        setText(this.count, `${TUTORIAL.length} / ${TUTORIAL.length}`);
        return;
      }
      setText(this.title, step.title);
      setText(this.count, `${this.done} / ${step.goal}`);
      setText(this.body, 'できるまで何度でも試せます');
      return;
    }
    if (mode === 'rally') {
      setText(this.title, 'ラリー練習');
      setText(this.body, '相手は打ちやすい球を返してくる');
      setText(this.count, `${this.score} 回・最高 ${this.best}`);
      return;
    }
    const total = mode === 'target' ? TARGET_BALLS : SERVE_BALLS;
    setText(this.title, mode === 'target' ? 'ターゲット' : 'サーブ練習');
    setText(this.body, `残り ${total - this.used} 球・最高 ${this.best}`);
    setText(this.count, `${this.score} 点`);
  }

  private updateHud(): void {
    const { world, hud } = this;
    const me = world.actors[0];
    // 練習ではスタミナを気にせず打てる
    me.stamina = 100;
    hud.setStamina(100, false);
    if (this.options.mode === 'rally') hud.setRally(world.live ? world.shots : 0);
    let prompt = this.step?.text ?? '';
    if (this.options.mode === 'serve' && me.swing.phase === 'hold') prompt = '[Space] トスを上げる';
    if (this.options.mode === 'serve' && me.swing.phase === 'toss')
      prompt = '輪が重なる瞬間に [左クリック]';
    hud.setPrompt(this.finished ? '' : prompt);
    const { swing } = me;
    if (swing.phase === 'serveSwing') hud.setShotName(SERVES[swing.serveKind].name);
  }

  render(ctx: CanvasRenderingContext2D, alpha: number): void {
    const { view, human } = this;
    view.render(ctx, this.world, alpha, (c) => {
      if (this.target && !this.finished) this.drawTarget(c, this.target);
      if (this.runTo) {
        strokeGroundCircle(c, view.camera, this.runTo, 0.6, 'rgba(56, 189, 248, 0.95)', 3);
        fillGroundCircle(c, view.camera, this.runTo, 0.6, 'rgba(56, 189, 248, 0.25)');
      }
      if (!this.finished) {
        human.drawDecals(
          c,
          this.options.assist || this.options.mode === 'tutorial',
          this.time,
          1 / 60,
        );
      }
    });
    human.drawTossTiming(ctx);
    view.drawVignette(ctx, 0.3);
  }

  private drawTarget(ctx: CanvasRenderingContext2D, at: Vec3): void {
    const { camera } = this.view;
    const pulse = 0.5 + 0.12 * Math.sin(this.time * 5);
    fillGroundCircle(ctx, camera, at, TARGET_RADIUS, `rgba(239, 68, 68, ${pulse})`);
    fillGroundCircle(
      ctx,
      camera,
      at,
      (TARGET_RADIUS + BULL_RADIUS) / 2,
      'rgba(255, 255, 255, 0.8)',
    );
    fillGroundCircle(ctx, camera, at, BULL_RADIUS, 'rgba(239, 68, 68, 0.95)');
  }
}

const hitByMe = (hit: HitInfo): boolean => hit.by === 0;
