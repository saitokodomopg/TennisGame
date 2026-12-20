import { CONFIG } from '../config';
import { Rng } from '../game/rng';
import type { SurfaceId } from '../game/surfaces';
import {
  courtRects,
  halfDoublesWidth,
  halfLength,
  halfSinglesWidth,
  netHeightAt,
  postX,
} from '../world/court';
import { vec3, type Vec3 } from '../world/vec3';
import type { Camera } from './camera';
import type { Drawable } from './render-queue';

const TAPE_HEIGHT = 0.06;
const POST_WIDTH = 0.08;

export interface CourtTheme {
  court: string;
  courtShade: string;
  runoff: string;
  runoffShade: string;
  wall: string;
  wallTrim: string;
  /** 土煙や削れた芝の色（rgb） */
  dust: string;
}

export const THEMES: Record<SurfaceId, CourtTheme> = {
  hard: {
    court: '#2566a8',
    courtShade: 'rgba(8, 30, 70, 0.10)',
    runoff: '#3d7a5a',
    runoffShade: 'rgba(8, 40, 30, 0.10)',
    wall: '#123a6b',
    wallTrim: '#e2e8f0',
    dust: '220, 230, 240',
  },
  clay: {
    court: '#c4633a',
    courtShade: 'rgba(90, 30, 10, 0.12)',
    runoff: '#b4552f',
    runoffShade: 'rgba(90, 30, 10, 0.12)',
    wall: '#1d4a3a',
    wallTrim: '#f2e8d5',
    dust: '214, 138, 96',
  },
  grass: {
    court: '#4f8f3a',
    courtShade: 'rgba(225, 255, 170, 0.10)',
    runoff: '#437f33',
    runoffShade: 'rgba(225, 255, 170, 0.08)',
    wall: '#14402c',
    wallTrim: '#ece9f5',
    dust: '190, 200, 130',
  },
};

/** ワールド座標の多角形を投影して塗る */
export function fillPolygon(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  points: readonly Vec3[],
  color: string | CanvasGradient,
): void {
  const ps = camera.projectPolygon(points);
  if (ps.length < 3) return;
  ctx.beginPath();
  ps.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

export function fillGroundRect(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  color: string,
): void {
  fillPolygon(
    ctx,
    camera,
    [vec3(x0, 0, z0), vec3(x1, 0, z0), vec3(x1, 0, z1), vec3(x0, 0, z1)],
    color,
  );
}

/** 地面に円を描く（遠近法で楕円になる） */
export function fillGroundCircle(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  center: Vec3,
  radius: number,
  color: string,
): void {
  const points: Vec3[] = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    points.push(vec3(center.x + Math.cos(a) * radius, 0, center.z + Math.sin(a) * radius));
  }
  fillPolygon(ctx, camera, points, color);
}

/** 地面に輪を描く。width は線の太さ（px） */
export function strokeGroundCircle(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  center: Vec3,
  radius: number,
  color: string,
  width: number,
): void {
  ctx.beginPath();
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const p = camera.project(
      vec3(center.x + Math.cos(a) * radius, 0, center.z + Math.sin(a) * radius),
    );
    if (!p) return;
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

interface Patch {
  x: number;
  z: number;
  r: number;
  color: string;
}

/** 使い込まれた跡（ベースライン付近ほど多い）。試合ごとに変わらないよう、種を固定する */
function wornPatches(surface: SurfaceId): Patch[] {
  const rng = new Rng(7);
  const patches: Patch[] = [];
  const colors: Record<SurfaceId, string> = {
    hard: 'rgba(230, 240, 255, 0.012)',
    clay: 'rgba(255, 205, 165, 0.04)',
    grass: 'rgba(190, 168, 96, 0.085)',
  };
  const count = surface === 'grass' ? 260 : 110;
  for (let i = 0; i < count; i++) {
    const s = rng.chance(0.5) ? 1 : -1;
    patches.push({
      x: rng.gauss() * 1.9,
      z: s * (halfLength + 0.35 + rng.gauss() * 0.55),
      r: rng.range(0.15, surface === 'grass' ? 0.36 : 0.6),
      color: colors[surface],
    });
  }
  return patches;
}

/** コート面・アウトエリア・ラインを描く */
export class CourtRenderer {
  readonly theme: CourtTheme;
  private readonly surface: SurfaceId;
  private readonly patches: Patch[];

  constructor(surface: SurfaceId) {
    this.surface = surface;
    this.theme = THEMES[surface];
    this.patches = wornPatches(surface);
  }

  draw(ctx: CanvasRenderingContext2D, camera: Camera): void {
    const { theme } = this;
    for (const r of courtRects()) {
      if (r.kind === 'line') continue;
      const color = r.kind === 'runoff' ? theme.runoff : theme.court;
      fillGroundRect(ctx, camera, r.x0, r.z0, r.x1, r.z1, color);
      if (r.kind === 'runoff') this.drawBands(ctx, camera, r.x1, r.z1, theme.runoffShade);
      else this.drawBands(ctx, camera, r.x1, r.z1, theme.courtShade);
    }
    for (const p of this.patches) {
      fillGroundCircle(ctx, camera, vec3(p.x, 0, p.z), p.r, p.color);
    }
    const line = this.surface === 'clay' ? '#f3e9de' : '#f8fafc';
    for (const r of courtRects()) {
      if (r.kind === 'line') fillGroundRect(ctx, camera, r.x0, r.z0, r.x1, r.z1, line);
    }
    // ネットの影
    fillGroundRect(ctx, camera, -postX, 0, postX, 0.24, 'rgba(8, 15, 30, 0.2)');
  }

  /** 芝目や、ほうきで掃いた跡の帯 */
  private drawBands(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    x: number,
    z: number,
    color: string,
  ): void {
    if (this.surface === 'grass') {
      const w = 1.37;
      for (let i = -Math.ceil(x / w); i * w < x; i += 2) {
        const x0 = Math.max(i * w, -x);
        const x1 = Math.min((i + 1) * w, x);
        if (x1 > x0) fillGroundRect(ctx, camera, x0, -z, x1, z, color);
      }
      return;
    }
    if (this.surface === 'clay') {
      for (let k = -z; k < z; k += 1.2) {
        fillGroundRect(ctx, camera, -x, k, x, Math.min(k + 0.5, z), color);
      }
    }
  }
}

/** ネットとポスト。sway はボールが当たったときの揺れ（-1〜1）と、その x 座標 */
export function netDrawable(camera: Camera, sway = 0, swayX = 0): Drawable {
  return {
    depth: camera.depthOf(vec3(0, 0, 0)),
    draw(ctx) {
      const bulge = (x: number, y: number): number =>
        sway * 0.3 * Math.exp(-((x - swayX) ** 2) / 1.2) * Math.sin(Math.PI * Math.min(y, 1) * 0.9);
      const columns: number[] = [];
      for (let i = 0; i <= 20; i++) columns.push(-postX + (i / 20) * postX * 2);
      const at = (x: number, f: number): Vec3 => {
        const y = (netHeightAt(x) - TAPE_HEIGHT) * f;
        return vec3(x, y, bulge(x, y));
      };
      const bottom = columns.map((x) => at(x, 0));
      const top = columns.map((x) => at(x, 1));
      const tape = columns.map((x) => {
        const p = at(x, 1);
        return vec3(x, p.y + TAPE_HEIGHT, p.z);
      });

      fillPolygon(ctx, camera, [...bottom, ...[...top].reverse()], 'rgba(10, 14, 20, 0.42)');

      // 網目
      ctx.beginPath();
      const trace = (points: readonly Vec3[]): void => {
        let drawing = false;
        for (const q of points) {
          const p = camera.project(q);
          if (p && drawing) ctx.lineTo(p.x, p.y);
          else if (p) ctx.moveTo(p.x, p.y);
          drawing = p !== null;
        }
      };
      for (let f = 0.12; f < 1; f += 0.125) trace(columns.map((x) => at(x, f)));
      for (let x = -postX + 0.12; x < postX; x += 0.16) trace([at(x, 0), at(x, 0.5), at(x, 1)]);
      ctx.strokeStyle = 'rgba(12, 16, 22, 0.5)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      fillPolygon(ctx, camera, [...top, ...[...tape].reverse()], '#f8fafc');
      // センターストラップ
      const h = CONFIG.court.netHeightCenter;
      const z = bulge(0, h);
      fillPolygon(
        ctx,
        camera,
        [vec3(-0.03, 0, 0), vec3(0.03, 0, 0), vec3(0.03, h, z), vec3(-0.03, h, z)],
        '#f1f5f9',
      );
      const singles = halfSinglesWidth + 0.914;
      for (const px of [-postX, postX, -singles, singles]) {
        const post = Math.abs(px) === postX;
        const ph = CONFIG.court.netHeightPost;
        const w = (post ? POST_WIDTH : 0.04) / 2;
        fillPolygon(
          ctx,
          camera,
          [vec3(px - w, 0, 0), vec3(px + w, 0, 0), vec3(px + w, ph, 0), vec3(px - w, ph, 0)],
          post ? '#1f2937' : '#e2e8f0',
        );
      }
    },
  };
}

export const COURT_EDGE = {
  x: halfDoublesWidth + CONFIG.court.runoffSide,
  z: halfLength + CONFIG.court.runoffBack,
};
