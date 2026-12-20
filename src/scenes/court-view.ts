import { CONFIG } from '../config';
import type { Look } from '../game/characters';
import { clamp01, mix, smoothstep } from '../game/math';
import { Rng } from '../game/rng';
import type { PlayerId } from '../game/score';
import type { SurfaceId } from '../game/surfaces';
import type { World, WorldEvent } from '../game/world';
import type { PlayerState } from '../player/player';
import {
  BallTrail,
  ballDrawables,
  BounceMarks,
  drawOffscreenIndicator,
} from '../render/ball-renderer';
import { Camera, type CameraView } from '../render/camera';
import { CourtRenderer, netDrawable } from '../render/court-renderer';
import { Particles } from '../render/particles';
import { figureDrawables } from '../render/human/figures';
import type { PlayerView } from '../render/player-renderer';
import { RenderQueue, type Drawable } from '../render/render-queue';
import { createPose, stepPose, type Mood, type PoseState } from '../render/rig';
import { Stadium } from '../render/stadium';
import { sideSign, type CourtSide } from '../world/court';
import { add, scale, vec3, type Vec3 } from '../world/vec3';

/** リプレイ用の 1 コマ */
interface Frame {
  ball: Vec3 | null;
  bodies: [PlayerState, PlayerState];
  poses: [PoseState, PoseState];
  holds: [boolean, boolean];
  marks: number;
}

const FRAME_EVERY = 2;
const MAX_FRAMES = 60 * 9;

/** World をスタジアムの中に描く。試合・練習・タイトルのデモで共通 */
export class CourtView {
  readonly camera: Camera;
  readonly stadium: Stadium;
  readonly particles: Particles;
  moods: [Mood, Mood] = ['play', 'play'];
  /** 片方の選手を描かない（練習） */
  readonly hidden: [boolean, boolean] = [false, false];

  private readonly width: number;
  private readonly height: number;
  private readonly court: CourtRenderer;
  private readonly queue = new RenderQueue();
  private readonly looks: readonly [Look, Look];
  private poses: [PoseState, PoseState] = [createPose(), createPose()];
  private readonly trail = new BallTrail();
  private readonly marks: BounceMarks;
  private readonly rng = new Rng(3);
  private netSway = 0;
  private netSwayX = 0;
  private netTime = 0;
  private shake = 0;
  private time = 0;
  private followX = 0;

  private frames: Frame[] = [];
  private stepCount = 0;
  /** 画面全体を横へずらす量（px）。結果の表示で選手が隠れないようにする */
  private shiftX = 0;
  private shiftTarget = 0;
  private replayAt: number | null = null;
  private replayEnd = 0;
  private replayCamera: CameraView | null = null;

  constructor(surface: SurfaceId, looks: readonly [Look, Look], width: number, height: number) {
    this.width = width;
    this.height = height;
    this.looks = looks;
    this.camera = new Camera(width, height);
    this.court = new CourtRenderer(surface);
    this.stadium = new Stadium(surface);
    this.particles = new Particles(this.court.theme.dust);
    this.marks = surface === 'clay' ? new BounceMarks(45, '120, 48, 22', 0.55) : new BounceMarks();
  }

  setEnd(end: CourtSide): void {
    this.camera.setEnd(end);
    this.followX = 0;
    this.trail.clear();
    this.frames = [];
  }

  shiftTo(px: number): void {
    this.shiftTarget = px;
  }

  addShake(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  onEvents(world: World, events: readonly WorldEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'hit': {
          const { hit } = e;
          const great = hit.quality > 0.86;
          this.trail.start(great ? '255, 226, 92' : '236, 250, 150', mix(0.2, 0.6, hit.quality));
          this.particles.spark(hit.pos, hit.quality);
          if (hit.speed > 38 && hit.stroke !== 'serve') this.addShake(3);
          break;
        }
        case 'toss':
          this.trail.start('255, 255, 255', 0.12);
          break;
        case 'bounce':
          if (e.speed > 3) {
            this.marks.add(e.pos);
            this.particles.dust(e.pos, Math.min(e.speed / 25, 1.2));
          }
          break;
        case 'net':
          this.netSway = Math.min(e.speed / 22, 1) * Math.sign(world.ball.vel.z || 1);
          this.netSwayX = e.pos.x;
          this.netTime = 0;
          break;
        case 'whiff':
        case 'wall':
        case 'verdict':
          break;
      }
    }
  }

  /** 見た目を進める。followId の選手をカメラが追う */
  update(world: World, followId: PlayerId | null, dt: number): void {
    this.time += dt;
    this.shiftX = mix(this.shiftX, this.shiftTarget, 1 - Math.exp(-3 * dt));
    this.stadium.update(dt);
    this.particles.update(dt);
    this.marks.update(dt);
    this.trail.update(dt);
    this.netTime += dt;
    this.shake = Math.max(0, this.shake - dt * 14);

    const ball = world.ball;
    const visible = ball.mode !== 'dead';
    const pos = visible ? ball.pos : null;
    if (pos && world.sinceHit < 3) this.trail.add(pos);
    for (const id of [0, 1] as const) {
      this.poses[id] = stepPose(
        this.poses[id],
        world.actors[id],
        pos,
        this.moods[id],
        this.looks[id].height / 1.8,
        dt,
      );
      const a = world.actors[id];
      const speed = Math.hypot(a.body.vel.x, a.body.vel.z);
      if (speed > 4.5 && this.rng.chance(dt * 9)) this.particles.dust(a.body.pos, 0.35);
    }

    const targetX = followId === null ? 0 : world.actors[followId].body.pos.x;
    this.followX = mix(this.followX, targetX, 1 - Math.exp(-7 * dt));

    if (++this.stepCount % FRAME_EVERY === 0) {
      this.frames.push({
        ball: pos,
        bodies: [world.actors[0].body, world.actors[1].body],
        poses: [this.poses[0], this.poses[1]],
        holds: [world.actors[0].swing.phase === 'hold', world.actors[1].swing.phase === 'hold'],
        marks: 0,
      });
      if (this.frames.length > MAX_FRAMES) this.frames.shift();
    }
  }

  // ---- リプレイ ----

  /** 直前の seconds 秒を、別の角度からゆっくり見せる */
  startReplay(seconds: number, side: 1 | -1, end: CourtSide): boolean {
    const count = Math.round((seconds * 120) / FRAME_EVERY);
    if (this.frames.length < 60) return false;
    this.replayAt = Math.max(0, this.frames.length - count);
    this.replayEnd = this.frames.length - 1;
    const s = sideSign(end);
    this.replayCamera = {
      eye: vec3(7.6 * side, 2.7, -s * 17.2),
      target: vec3(0, 0.8, 0),
      fovYDeg: 36,
    };
    return true;
  }

  get replaying(): boolean {
    return this.replayAt !== null;
  }

  stopReplay(): void {
    this.replayAt = null;
  }

  updateReplay(dt: number, rate = 0.5): void {
    if (this.replayAt === null) return;
    this.stadium.update(dt);
    this.time += dt;
    this.replayAt += (dt * 120 * rate) / FRAME_EVERY;
    if (this.replayAt >= this.replayEnd) this.replayAt = null;
  }

  private renderReplay(ctx: CanvasRenderingContext2D): void {
    const at = this.replayAt!;
    const i = Math.floor(at);
    const f = this.frames[i]!;
    const g = this.frames[Math.min(i + 1, this.frames.length - 1)]!;
    const t = at - i;
    const lerp = (a: Vec3, b: Vec3): Vec3 =>
      vec3(mix(a.x, b.x, t), mix(a.y, b.y, t), mix(a.z, b.z, t));
    const ball = f.ball && g.ball ? lerp(f.ball, g.ball) : f.ball;
    const view = this.replayCamera!;
    if (ball) {
      // ボールをゆるやかに追う
      const k = 0.06;
      const wanted = vec3(ball.x * 0.55, 0.7 + ball.y * 0.25, ball.z * 0.45);
      view.target = add(scale(view.target, 1 - k), scale(wanted, k));
    }
    this.camera.setView(view);
    this.drawStage(ctx);
    this.pushPlayers((id) => ({
      body: f.bodies[id],
      pose: f.poses[id],
      at: lerp(f.bodies[id].pos, g.bodies[id].pos),
      holdsBall: f.holds[id],
    }));
    if (ball) for (const d of ballDrawables(this.camera, ball)) this.queue.push(d);
    this.queue.flush(ctx);
    this.camera.follow(this.followX);
  }

  // ---- 描画 ----

  /** 隠していない選手をまとめて描く */
  private pushPlayers(viewOf: (id: PlayerId) => Omit<PlayerView, 'look'>): void {
    const views = ([0, 1] as const)
      .filter((id) => !this.hidden[id])
      .map((id) => ({ ...viewOf(id), look: this.looks[id] }));
    for (const d of figureDrawables(this.camera, views)) this.queue.push(d);
  }

  private drawStage(ctx: CanvasRenderingContext2D): void {
    const { camera } = this;
    this.stadium.drawBackground(ctx, camera, this.width, this.height);
    this.court.draw(ctx, camera);
    this.stadium.drawWalls(ctx, camera);
    this.marks.draw(ctx, camera);
    const decay = Math.exp(-this.netTime * 4) * Math.cos(this.netTime * 22);
    this.queue.push(netDrawable(camera, this.netSway * decay, this.netSwayX));
    for (const d of this.stadium.props(camera, ctx.getTransform().a)) this.queue.push(d);
  }

  /** alpha は更新と更新の間の割合。速い球がなめらかに見えるよう、速度で少し先へ進めて描く */
  render(
    ctx: CanvasRenderingContext2D,
    world: World,
    alpha: number,
    decals: (ctx: CanvasRenderingContext2D) => void = () => {},
    extras: readonly Drawable[] = [],
  ): void {
    if (this.replaying) {
      this.renderReplay(ctx);
      return;
    }
    const { camera } = this;
    const lead = alpha * world.dt;
    const s = this.shake;
    camera.follow(this.followX);
    camera.setShake(this.shiftX + Math.sin(this.time * 71) * s, Math.cos(this.time * 83) * s);
    this.drawStage(ctx);
    decals(ctx);

    this.pushPlayers((id) => {
      const { body, swing } = world.actors[id];
      return {
        body,
        pose: this.poses[id],
        at: add(body.pos, scale(body.vel, lead)),
        holdsBall: swing.phase === 'hold',
      };
    });
    const ball = world.ball;
    if (ball.mode !== 'dead') {
      const pos = add(ball.pos, scale(ball.vel, lead));
      pos.y = Math.max(pos.y, CONFIG.ball.radius);
      const trail = this.trail.drawable(camera);
      if (trail) this.queue.push(trail);
      for (const d of ballDrawables(camera, pos)) this.queue.push(d);
    }
    for (const d of this.particles.drawables(camera)) this.queue.push(d);
    for (const d of extras) this.queue.push(d);
    this.queue.flush(ctx);
    if (ball.mode !== 'dead') drawOffscreenIndicator(ctx, camera, ball.pos, this.width);
    camera.setShake(0, 0);
  }

  /** 中継らしい仕上げ：四隅を少し暗くする */
  drawVignette(ctx: CanvasRenderingContext2D, strength = 0.34): void {
    const { width: w, height: h } = this;
    const g = ctx.createRadialGradient(w / 2, h * 0.55, h * 0.45, w / 2, h * 0.55, w * 0.68);
    g.addColorStop(0, 'rgba(4, 8, 18, 0)');
    g.addColorStop(1, `rgba(4, 8, 18, ${clamp01(strength)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  /** 画面を左右から閉じるように隠す（0 = 開いている、1 = 全部隠れている） */
  drawWipe(ctx: CanvasRenderingContext2D, amount: number): void {
    if (amount <= 0) return;
    const a = smoothstep(0, 1, amount);
    ctx.fillStyle = `rgba(6, 12, 24, ${a})`;
    ctx.fillRect(0, 0, this.width, this.height);
  }
}
