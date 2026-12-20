import type { DebugApi } from '../core/debug';
import type { Click, InputState } from '../core/input';
import { Ball } from '../physics/ball';
import { predict } from '../physics/predict';
import { rpmOf } from '../physics/spin';
import { intentFromKeys } from '../player/intent';
import { changeEnd, createPlayer, stepPlayer, strokeOf } from '../player/player';
import { reachContact } from '../player/reach';
import { ballDrawables, BounceMarks, drawOffscreenIndicator } from '../render/ball-renderer';
import { Camera } from '../render/camera';
import { drawGround, fillGroundCircle, netDrawable } from '../render/court-renderer';
import { createPose, stepPose } from '../render/player-pose';
import { playerDrawables, reachDrawable } from '../render/player-renderer';
import { RenderQueue } from '../render/render-queue';
import { classifyPoint, oppositeSide, type Zone } from '../world/court';
import { length, sub, vec3, type Vec3 } from '../world/vec3';
import { solveFeed } from './sandbox-feed';
import { shotKindOf, solveSandboxLaunch } from './sandbox-shots';
import type { Scene } from './scene';

const AIM_RADIUS = 0.15;
/** ボールを打ち出す高さ（m） */
const LAUNCH_HEIGHT = 1;
/** プレイヤーと狙いがこれより近いと、打つ方向が決まらないので打たない（m） */
const MIN_AIM_DISTANCE = 0.01;
const SLOW_MOTION_SCALE = 0.25;
/** 予測線の長さ（秒） */
const PREDICT_SECONDS = 3;
/** 一瞬の通過も見えるように、届いた表示を残す時間（秒） */
const REACH_HOLD_SECONDS = 0.15;

/** 区画を表示用の名前にする */
export function zoneLabel(zone: Zone): string {
  if (zone.kind === 'out') return 'アウト';
  const side = zone.side === 'near' ? '手前' : '奥';
  if (zone.serviceBox === null) return `${side}・コート内`;
  const box = zone.serviceBox === 'deuce' ? 'デュース' : 'アド';
  return `${side}・${box}サービスボックス`;
}

/**
 * 動作確認用のコート画面（court-and-camera 要件 8、ball-physics 要件 9、player-movement 要件 7）。
 * WASD で動くプレイヤーと、マウスで指したコート上の地点を表示し、クリックでボールを打ち出す。後続 spec で試合画面に置き換える。
 */
export class CourtScene implements Scene {
  private readonly width: number;
  private readonly height: number;
  private readonly camera: Camera;
  private readonly queue = new RenderQueue();
  private player = createPlayer('near');
  private pose = createPose(this.player);
  private aim: Vec3 | null = null;
  private readonly ball = new Ball();
  private readonly bounceMarks = new BounceMarks();
  /** 打ち出し時に予測した弾道 */
  private predictedPath: Vec3[] = [];
  /** 最後のバウンドの区画と IN / OUT（打ち出すたびに消す） */
  private lastBounce = '-';
  private hitNet = false;
  private slowMotion = false;
  private showPrediction = false;
  private showReach = false;
  /** 届いた表示を消すまでの残り時間（秒） */
  private reachHold = 0;
  private feedCount = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.camera = new Camera(width, height);
    this.camera.follow(this.player.pos.x);
  }

  update(realDt: number, input: InputState): void {
    const dt = this.slowMotion ? realDt * SLOW_MOTION_SCALE : realDt;
    this.player = stepPlayer(this.player, intentFromKeys(input), dt);
    this.pose = stepPose(this.pose, this.player, dt);
    this.camera.follow(this.player.pos.x);
    this.aim = this.camera.groundAt(input.mouse.x, input.mouse.y);

    for (const click of input.clicks) this.shootAtClick(click);
    this.reachHold = Math.max(0, this.reachHold - realDt);
    this.updateBall(dt);
  }

  private shootAtClick(click: Click): void {
    const { pos } = this.player;
    const target = this.camera.groundAt(click.x, click.y);
    if (!target || length(sub(target, pos)) < MIN_AIM_DISTANCE) return;
    const from = vec3(pos.x, LAUNCH_HEIGHT, pos.z);
    const { vel, spin } = solveSandboxLaunch(from, target, shotKindOf(click));
    this.launchBall(from, vel, spin);
  }

  private launchBall(from: Vec3, vel: Vec3, spin: Vec3): void {
    this.ball.launch(from, vel, spin);
    this.predictedPath = predict(this.ball.state, PREDICT_SECONDS).points.map((p) => p.pos);
    this.lastBounce = '-';
    this.hitNet = false;
    this.reachHold = 0;
  }

  private updateBall(dt: number): void {
    this.bounceMarks.update(dt);
    const before = this.ball.state;
    this.ball.update(dt);
    const after = this.ball.state;
    if (after.mode !== 'dead' && reachContact(this.player, before.pos, after.pos)) {
      this.reachHold = REACH_HOLD_SECONDS;
    }
    for (const e of this.ball.events) {
      if (e.type === 'bounce') {
        this.bounceMarks.add(e.pos);
        this.lastBounce = `${zoneLabel(e.zone)} ${e.inCourt ? 'IN' : 'OUT'}`;
      } else if (e.type === 'net') {
        this.hitNet = true;
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const camera = this.camera;
    drawGround(ctx, camera, this.width, this.height);

    this.queue.push(netDrawable(camera));

    const aim = this.aim;
    if (aim) {
      this.queue.push({
        depth: camera.depthOf(aim),
        draw: (c) => fillGroundCircle(c, camera, aim, AIM_RADIUS, '#facc15'),
      });
    }

    if (this.showReach) this.queue.push(reachDrawable(camera, this.player, this.reachHold > 0));
    for (const item of playerDrawables(camera, this.player, this.pose)) this.queue.push(item);

    for (const mark of this.bounceMarks.drawables(camera)) this.queue.push(mark);
    for (const item of ballDrawables(camera, this.ball.state)) this.queue.push(item);

    this.queue.flush(ctx);

    if (this.showPrediction) this.drawPrediction(ctx);
    drawOffscreenIndicator(ctx, camera, this.ball.state, this.width);
  }

  /** 予測した弾道を点線で描く。確認用なので、前後関係に関わらず一番上に描く */
  private drawPrediction(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.beginPath();
    let drawing = false;
    for (const pos of this.predictedPath) {
      const p = this.camera.project(pos);
      if (p && drawing) ctx.lineTo(p.x, p.y);
      else if (p) ctx.moveTo(p.x, p.y);
      drawing = p !== null;
    }
    ctx.stroke();
    ctx.restore();
  }

  attachDebug(debug: DebugApi): void {
    const f = (v: number): string => v.toFixed(2);
    debug.addInfo(() => {
      const { pos, vel } = this.player;
      const stroke = strokeOf(this.player) === 'forehand' ? 'フォア' : 'バック';
      return `Player ${f(pos.x)}, ${f(pos.z)} m ${f(length(vel))} m/s ${stroke}`;
    });
    debug.addInfo(() => `Reach ${this.reachHold > 0 ? '届く' : '届かない'}`);
    debug.addInfo(() =>
      this.aim
        ? `Aim ${f(this.aim.x)}, ${f(this.aim.z)} m ${zoneLabel(classifyPoint(this.aim.x, this.aim.z))}`
        : 'Aim -',
    );
    debug.addInfo(() => `Camera ${this.camera.end}`);
    debug.addInfo(() => {
      const { pos, vel, spin, mode } = this.ball.state;
      if (mode === 'dead') return 'Ball dead';
      const kmh = (length(vel) * 3.6).toFixed(0);
      return `Ball ${mode} ${kmh} km/h ${rpmOf(spin).toFixed(0)} rpm 高さ ${f(pos.y)} m`;
    });
    debug.addInfo(() => `Bounce ${this.lastBounce}${this.hitNet ? ' NET' : ''}`);
    debug.addHotkey('F4', 'カメラのエンドを切り替え', () => {
      this.camera.setEnd(oppositeSide(this.camera.end));
      this.player = changeEnd(this.player, this.camera.end);
      this.camera.follow(this.player.pos.x);
    });
    debug.addHotkey('F6', 'スローモーション', () => {
      this.slowMotion = !this.slowMotion;
    });
    debug.addHotkey('F7', '予測した弾道の表示', () => {
      this.showPrediction = !this.showPrediction;
    });
    debug.addHotkey('F8', '球出し', () => {
      const { from, vel, spin } = solveFeed(this.player, this.feedCount++);
      this.launchBall(from, vel, spin);
    });
    debug.addHotkey('F9', '届く範囲の表示', () => {
      this.showReach = !this.showReach;
    });
  }
}
