import { CONFIG } from '../config';
import type { DebugApi } from '../core/debug';
import type { InputState } from '../core/input';
import { Camera } from '../render/camera';
import { drawGround, fillPolygon, netDrawable } from '../render/court-renderer';
import { RenderQueue } from '../render/render-queue';
import {
  classifyPoint,
  halfDoublesWidth,
  halfLength,
  oppositeSide,
  sideSign,
  type Zone,
} from '../world/court';
import { add, scale, vec3, type Vec3 } from '../world/vec3';
import type { Scene } from './scene';

const MARKER_RADIUS = 0.3;
const MARKER_HEIGHT = 1.8;
const POLE_WIDTH = 0.1;
const AIM_RADIUS = 0.15;
/** ネットとアウトエリアの端から離す距離 */
const MARGIN = 0.3;

/** 区画を表示用の名前にする */
export function zoneLabel(zone: Zone): string {
  if (zone.kind === 'out') return 'アウト';
  const side = zone.side === 'near' ? '手前' : '奥';
  if (zone.serviceBox === null) return `${side}・コート内`;
  const box = zone.serviceBox === 'deuce' ? 'デュース' : 'アド';
  return `${side}・${box}サービスボックス`;
}

/** 地面に円を描く（遠近法で楕円になる） */
function fillGroundCircle(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  center: Vec3,
  radius: number,
  color: string,
): void {
  const points: Vec3[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    points.push(vec3(center.x + Math.cos(a) * radius, 0, center.z + Math.sin(a) * radius));
  }
  fillPolygon(ctx, camera, points, color);
}

/**
 * 動作確認用のコート画面（court-and-camera 要件 8）。
 * WASD で動く目印と、マウスで指したコート上の地点を表示する。後続 spec で試合画面に置き換える。
 */
export class CourtScene implements Scene {
  private readonly width: number;
  private readonly height: number;
  private readonly camera: Camera;
  private readonly queue = new RenderQueue();
  private marker = vec3(0, 0, -halfLength - 1);
  private aim: Vec3 | null = null;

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

    this.queue.flush(ctx);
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
    debug.addHotkey('F4', 'カメラのエンドを切り替え', () => {
      this.camera.setEnd(oppositeSide(this.camera.end));
      // 目印も反対側のエンドの同じ位置へ
      this.marker = vec3(-this.marker.x, 0, -this.marker.z);
      this.camera.follow(this.marker.x);
    });
  }
}
