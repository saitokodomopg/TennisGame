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

/** カメラの置き方 */
export interface CameraView {
  eye: Vec3;
  target: Vec3;
  fovYDeg: number;
}

const UP = vec3(0, 1, 0);

/**
 * ワールド座標（m）と画面座標（論理 px）を相互に変換するカメラ。
 * ふだんはどちらかのエンドの斜め後ろに置く。setView で自由な位置にも置ける（リプレイなど）。
 */
export class Camera {
  private readonly width: number;
  private readonly height: number;
  private focal: number;
  private currentEnd: CourtSide = 'near';
  private x = 0;

  private position = vec3(0, 0, 0);
  private forward = vec3(0, 0, 1);
  private right = vec3(1, 0, 0);
  private up = vec3(0, 1, 0);
  /** 地面に沿った前方向（奥行きの比較用） */
  private ground = vec3(0, 0, 1);
  /** 画面の揺れ（px） */
  private shakeX = 0;
  private shakeY = 0;

  constructor(screenW: number, screenH: number) {
    this.width = screenW;
    this.height = screenH;
    this.focal = this.focalOf(CONFIG.camera.fovYDeg);
    this.updateBasis();
  }

  private focalOf(fovYDeg: number): number {
    return this.height / 2 / Math.tan((fovYDeg * Math.PI) / 360);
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

  /** 自由な位置に置く。元に戻すには follow か setEnd を呼ぶ */
  setView(view: CameraView): void {
    this.applyView(view);
  }

  /** ふだんの視点 */
  standardView(): CameraView {
    const { height, behindBaseline, targetZ, fovYDeg } = CONFIG.camera;
    const s = sideSign(this.currentEnd);
    return {
      eye: vec3(this.x, height, -s * (halfLength + behindBaseline)),
      target: vec3(this.x, 0, s * targetZ),
      fovYDeg,
    };
  }

  setShake(x: number, y: number): void {
    this.shakeX = x;
    this.shakeY = y;
  }

  get eye(): Readonly<Vec3> {
    return this.position;
  }

  /** 写り方のすべて（3D の描画で同じ見え方にするため） */
  get lens(): Readonly<{
    eye: Vec3;
    right: Vec3;
    up: Vec3;
    forward: Vec3;
    focal: number;
    width: number;
    height: number;
    centerX: number;
    centerY: number;
  }> {
    return {
      eye: this.position,
      right: this.right,
      up: this.up,
      forward: this.forward,
      focal: this.focal,
      width: this.width,
      height: this.height,
      centerX: this.width / 2 + this.shakeX,
      centerY: this.height / 2 + this.shakeY,
    };
  }

  /** 画面の右方向（ワールド座標の単位ベクトル） */
  get screenRight(): Readonly<Vec3> {
    return this.right;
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
    const dx = p.x - this.position.x;
    const dy = p.y - this.position.y;
    const dz = p.z - this.position.z;
    const f = this.forward;
    const cz = dx * f.x + dy * f.y + dz * f.z;
    if (cz < CONFIG.camera.near) return null;
    return this.toScreen(dx, dy, dz, cz);
  }

  private toScreen(dx: number, dy: number, dz: number, cz: number): Projected {
    const r = this.right;
    const u = this.up;
    const s = this.focal / cz;
    return {
      x: this.width / 2 + this.shakeX + (dx * r.x + dy * r.y + dz * r.z) * s,
      y: this.height / 2 + this.shakeY - (dx * u.x + dy * u.y + dz * u.z) * s,
      scale: s,
      depth: cz,
    };
  }

  /** 多角形を投影する。カメラの後ろにはみ出した部分は切り取る */
  projectPolygon(points: readonly Vec3[]): { x: number; y: number }[] {
    const near = Math.max(CONFIG.camera.near, 0.5);
    const local = points.map((p) => {
      const d = sub(p, this.position);
      return { d, z: dot(d, this.forward) };
    });
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < local.length; i++) {
      const a = local[i]!;
      const b = local[(i + 1) % local.length]!;
      if (a.z >= near) out.push(this.toScreen(a.d.x, a.d.y, a.d.z, a.z));
      if (a.z >= near !== b.z >= near) {
        const t = (near - a.z) / (b.z - a.z);
        const d = add(a.d, scale(sub(b.d, a.d), t));
        out.push(this.toScreen(d.x, d.y, d.z, near));
      }
    }
    return out;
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
   * 高さに左右されないよう、地面に沿った前方向の距離で測る。
   */
  depthOf(p: Vec3): number {
    return (p.x - this.position.x) * this.ground.x + (p.z - this.position.z) * this.ground.z;
  }

  private updateBasis(): void {
    this.applyView(this.standardView());
  }

  private applyView(view: CameraView): void {
    this.position = view.eye;
    this.focal = this.focalOf(view.fovYDeg);
    this.forward = normalize(sub(view.target, view.eye));
    this.right = normalize(cross(UP, this.forward));
    this.up = cross(this.forward, this.right);
    this.ground = normalize(vec3(this.forward.x, 0, this.forward.z));
  }
}
