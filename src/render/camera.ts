import { CONFIG } from '../config';
import { halfLength, sideSign, type CourtSide } from '../world/court';
import { add, cross, dot, normalize, scale, sub, vec3, type Vec3 } from '../world/vec3';

export interface Projected {
  /** 画面座標（論理 px） */
  x: number;
  y: number;
  /** その位置で 1m が何 px か */
  scale: number;
  /** カメラの前方向への距離（m） */
  depth: number;
}

const UP = vec3(0, 1, 0);

/**
 * 斜め後ろ視点のカメラ。ワールド座標（m）と画面座標（論理 px）を相互に変換する。
 * カメラは常にどちらかのエンドの後ろに置き、まっすぐ相手側を向く。
 */
export class Camera {
  private readonly width: number;
  private readonly height: number;
  private readonly focal: number;
  private currentEnd: CourtSide = 'near';
  private x = 0;

  private position = vec3(0, 0, 0);
  private forward = vec3(0, 0, 1);
  private right = vec3(1, 0, 0);
  private up = vec3(0, 1, 0);

  constructor(screenW: number, screenH: number) {
    this.width = screenW;
    this.height = screenH;
    this.focal = screenH / 2 / Math.tan((CONFIG.camera.fovYDeg * Math.PI) / 360);
    this.updateBasis();
  }

  get end(): CourtSide {
    return this.currentEnd;
  }

  /** カメラをどちらのエンドの後ろに置くか */
  setEnd(end: CourtSide): void {
    this.currentEnd = end;
    this.updateBasis();
  }

  /** 対象の x に少しだけついていく */
  follow(targetX: number): void {
    this.x = targetX * CONFIG.camera.followX;
    this.updateBasis();
  }

  get eye(): Readonly<Vec3> {
    return this.position;
  }

  /** カメラから見た地面上の「前」方向 */
  get groundForward(): Vec3 {
    return vec3(0, 0, sideSign(this.currentEnd));
  }

  /** カメラから見た地面上の「右」方向 */
  get groundRight(): Vec3 {
    return vec3(sideSign(this.currentEnd), 0, 0);
  }

  /** ワールド座標を画面に投影する。カメラより後ろ（near より手前）なら null */
  project(p: Vec3): Projected | null {
    const d = sub(p, this.position);
    const cz = dot(d, this.forward);
    if (cz < CONFIG.camera.near) return null;
    const cx = dot(d, this.right);
    const cy = dot(d, this.up);
    const s = this.focal / cz;
    return { x: this.width / 2 + cx * s, y: this.height / 2 - cy * s, scale: s, depth: cz };
  }

  /** 画面上の点に写っている地面（高さ 0）の位置。地平線より上なら null */
  groundAt(screenX: number, screenY: number): Vec3 | null {
    const dir = add(
      this.forward,
      add(
        scale(this.right, (screenX - this.width / 2) / this.focal),
        scale(this.up, -(screenY - this.height / 2) / this.focal),
      ),
    );
    if (dir.y >= 0) return null;
    const t = -this.position.y / dir.y;
    const hit = add(this.position, scale(dir, t));
    return vec3(hit.x, 0, hit.z);
  }

  /**
   * 前後関係の比較用の値（大きいほど遠い）。
   * 高さに左右されないよう、カメラのエンドから見た z 方向の距離で測る。
   */
  depthOf(p: Vec3): number {
    return (p.z - this.position.z) * sideSign(this.currentEnd);
  }

  private updateBasis(): void {
    const { height, behindBaseline, targetZ } = CONFIG.camera;
    const s = sideSign(this.currentEnd);
    this.position = vec3(this.x, height, -s * (halfLength + behindBaseline));
    const target = vec3(this.x, 0, s * targetZ);
    this.forward = normalize(sub(target, this.position));
    this.right = normalize(cross(UP, this.forward));
    this.up = cross(this.forward, this.right);
  }
}
