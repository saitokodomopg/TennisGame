import { CONFIG } from '../config';
import type { DebugApi } from '../core/debug';
import type { Click, InputState } from '../core/input';
import { Ball } from '../physics/ball';
import { predict } from '../physics/predict';
import { rpmOf } from '../physics/spin';
import { ballDrawables, BounceMarks, drawOffscreenIndicator } from '../render/ball-renderer';
import { Camera } from '../render/camera';
import { drawGround, fillGroundCircle, fillPolygon, netDrawable } from '../render/court-renderer';
import { RenderQueue } from '../render/render-queue';
import {
  classifyPoint,
  halfDoublesWidth,
  halfLength,
  oppositeSide,
  sideSign,
  type Zone,
} from '../world/court';
import { add, length, scale, sub, vec3, type Vec3 } from '../world/vec3';
import { shotKindOf, solveSandboxLaunch } from './sandbox-shots';
import type { Scene } from './scene';

const MARKER_RADIUS = 0.3;
const MARKER_HEIGHT = 1.8;
const POLE_WIDTH = 0.1;
const AIM_RADIUS = 0.15;
/** ネットとアウトエリアの端から離す距離 */
const MARGIN = 0.3;
/** ボールを打ち出す高さ（m） */
const LAUNCH_HEIGHT = 1;
/** 目印と狙いがこれより近いと、打つ方向が決まらないので打たない（m） */
const MIN_AIM_DISTANCE = 0.01;
const SLOW_MOTION_SCALE = 0.25;
/** 予測線の長さ（秒） */
const PREDICT_SECONDS = 3;

/** 区画を表示用の名前にする */
export function zoneLabel(zone: Zone): string {
  if (zone.kind === 'out') return 'アウト';
  const side = zone.side === 'near' ? '手前' : '奥';
  if (zone.serviceBox === null) return `${side}・コート内`;
  const box = zone.serviceBox === 'deuce' ? 'デュース' : 'アド';
  return `${side}・${box}サービスボックス`;
}

/**
 * 動作確認用のコート画面（court-and-camera 要件 8、ball-physics 要件 9）。
 * WASD で動く目印と、マウスで指したコート上の地点を表示し、クリックでボールを打ち出す。後続 spec で試合画面に置き換える。
 */
export class CourtScene implements Scene {
  private readonly width: number;
  private readonly height: number;
  private readonly camera: Camera;
  private readonly queue = new RenderQueue();
  private marker = vec3(0, 0, -halfLength - 1);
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

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.camera = new Camera(width, height);
    this.camera.follow(this.marker.x);
  }

  update(dt: number, input: InputState): void {
    // カメラ基準で動かす（W = カメラから見て奥）
    let forward = 0;
    let right = 0;
    if (input.isDown('W')) forward += 1;
    if (input.isDown('S')) forward -= 1;
    if (input.isDown('D')) right += 1;
    if (input.isDown('A')) right -= 1;
    const len = Math.hypot(forward, right);
    if (len > 0) {
      const step = (CONFIG.courtSandbox.markerSpeed * dt) / len;
      const move = add(
        scale(this.camera.groundForward, forward * step),
        scale(this.camera.groundRight, right * step),
      );
      this.marker = this.clampToOwnEnd(add(this.marker, move));
    }
    this.camera.follow(this.marker.x);
    this.aim = this.camera.groundAt(input.mouse.x, input.mouse.y);

    for (const click of input.clicks) this.launchBall(click);
    this.updateBall(dt);
  }

  private launchBall(click: Click): void {
    const target = this.camera.groundAt(click.x, click.y);
    if (!target || length(sub(target, this.marker)) < MIN_AIM_DISTANCE) return;
    const from = vec3(this.marker.x, LAUNCH_HEIGHT, this.marker.z);
    const { vel, spin } = solveSandboxLaunch(from, target, shotKindOf(click));
    this.ball.launch(from, vel, spin);
    this.predictedPath = predict(this.ball.state, PREDICT_SECONDS).points.map((p) => p.pos);
    this.lastBounce = '-';
    this.hitNet = false;
  }

  private updateBall(dt: number): void {
    this.bounceMarks.update(dt);
    this.ball.update(this.slowMotion ? dt * SLOW_MOTION_SCALE : dt);
    for (const e of this.ball.events) {
      if (e.type === 'bounce') {
        this.bounceMarks.add(e.pos);
        this.lastBounce = `${zoneLabel(e.zone)} ${e.inCourt ? 'IN' : 'OUT'}`;
      } else if (e.type === 'net') {
        this.hitNet = true;
      }
    }
  }

  /** 自分側のエンド（アウトエリアの中、ネットの手前）に収める */
  private clampToOwnEnd(p: Vec3): Vec3 {
    const s = sideSign(this.camera.end);
    const maxX = halfDoublesWidth + CONFIG.court.runoffSide - MARGIN;
    const x = Math.min(Math.max(p.x, -maxX), maxX);
    // カメラのエンドから見た z（自分側が負）
    const local = p.z * s;
    const minLocal = -(halfLength + CONFIG.court.runoffBack - MARGIN);
    const z = Math.min(Math.max(local, minLocal), -MARGIN) * s;
    return vec3(x, 0, z);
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

    const m = this.marker;
    this.queue.push({
      depth: camera.depthOf(m),
      draw: (c) => {
        fillGroundCircle(c, camera, m, MARKER_RADIUS, 'rgba(74, 222, 128, 0.6)');
        const w = POLE_WIDTH / 2;
        const r = camera.groundRight;
        fillPolygon(
          c,
          camera,
          [
            add(m, scale(r, -w)),
            add(m, scale(r, w)),
            add(add(m, scale(r, w)), vec3(0, MARKER_HEIGHT, 0)),
            add(add(m, scale(r, -w)), vec3(0, MARKER_HEIGHT, 0)),
          ],
          '#4ade80',
        );
      },
    });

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
    debug.addInfo(() => `Marker ${f(this.marker.x)}, ${f(this.marker.z)} m`);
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
      // 目印も反対側のエンドの同じ位置へ
      this.marker = vec3(-this.marker.x, 0, -this.marker.z);
      this.camera.follow(this.marker.x);
    });
    debug.addHotkey('F6', 'スローモーション', () => {
      this.slowMotion = !this.slowMotion;
    });
    debug.addHotkey('F7', '予測した弾道の表示', () => {
      this.showPrediction = !this.showPrediction;
    });
  }
}
