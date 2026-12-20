import { CONFIG } from '../config';
import { courtRects, netHeightAt, postX, sideSign } from '../world/court';
import { vec3, type Vec3 } from '../world/vec3';
import type { Camera } from './camera';
import type { Drawable } from './render-queue';

const COLORS = CONFIG.colors;
const TAPE_HEIGHT = 0.05;
const POST_WIDTH = 0.08;

/** ワールド座標の多角形を投影して塗る。1 点でも投影できなければ描かない */
export function fillPolygon(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  points: Vec3[],
  color: string,
): void {
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const p = camera.project(points[i]!);
    if (!p) return;
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function fillGroundRect(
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

/** 背景・アウトエリア・コート面・ラインを描く（地面なので常に最初に描く） */
export function drawGround(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  width: number,
  height: number,
): void {
  ctx.fillStyle = COLORS.sky;
  ctx.fillRect(0, 0, width, height);

  // 周囲の地面：カメラのすぐ前から、遠くまで
  const s = sideSign(camera.end);
  const nearZ = camera.eye.z + s * 1;
  const farZ = s * 120;
  fillGroundRect(ctx, camera, -120, nearZ, 120, farZ, COLORS.surround);

  for (const r of courtRects()) {
    const color =
      r.kind === 'runoff' ? COLORS.runoff : r.kind === 'surface' ? COLORS.court : COLORS.line;
    fillGroundRect(ctx, camera, r.x0, r.z0, r.x1, r.z1, color);
  }
}

/** ネットとポスト。前後関係があるので RenderQueue に入れて描く */
export function netDrawable(camera: Camera): Drawable {
  return {
    depth: camera.depthOf(vec3(0, 0, 0)),
    draw(ctx) {
      // ネットの上端は「ポスト → 中央 → ポスト」の折れ線なので、全体を 1 つの多角形で描く
      // （区間ごとに分けると、半透明の継ぎ目が線になって見える）
      const top = [-postX, 0, postX].map((x) => vec3(x, netHeightAt(x), 0));
      const tapeBottom = top.map((p) => vec3(p.x, p.y - TAPE_HEIGHT, 0));
      fillPolygon(
        ctx,
        camera,
        [vec3(-postX, 0, 0), vec3(postX, 0, 0), ...[...tapeBottom].reverse()],
        COLORS.net,
      );
      fillPolygon(ctx, camera, [...top, ...[...tapeBottom].reverse()], COLORS.netTape);
      for (const px of [-postX, postX]) {
        const h = CONFIG.court.netHeightPost;
        const w = POST_WIDTH / 2;
        fillPolygon(
          ctx,
          camera,
          [vec3(px - w, 0, 0), vec3(px + w, 0, 0), vec3(px + w, h, 0), vec3(px - w, h, 0)],
          COLORS.post,
        );
      }
    },
  };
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
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    points.push(vec3(center.x + Math.cos(a) * radius, 0, center.z + Math.sin(a) * radius));
  }
  fillPolygon(ctx, camera, points, color);
}
