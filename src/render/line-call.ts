import { CONFIG } from '../config';
import { clamp01 } from '../game/math';
import { halfLength, halfSinglesWidth } from '../world/court';
import type { Vec3 } from '../world/vec3';

type Box = { x0: number; x1: number; z0: number; z1: number } | null;

const BALL = CONFIG.ball.radius;

/** 各境界からボールの縁までの距離。正なら外 */
function edges(pos: Vec3, box: Box): { side: number; end: number } {
  if (box) {
    // サーブ：外側のサイドラインとサービスラインまで
    const maxX = Math.max(Math.abs(box.x0), Math.abs(box.x1));
    const maxZ = Math.max(Math.abs(box.z0), Math.abs(box.z1));
    return { side: Math.abs(pos.x) - BALL - maxX, end: Math.abs(pos.z) - BALL - maxZ };
  }
  return {
    side: Math.abs(pos.x) - BALL - halfSinglesWidth,
    end: Math.abs(pos.z) - BALL - halfLength,
  };
}

/** いちばん近い境界線からの距離（m）。正ならアウト、負ならイン */
export function lineDistance(pos: Vec3, box: Box): number {
  const e = edges(pos, box);
  return Math.max(e.side, e.end);
}

/** きわどい判定の拡大図。ボールの跡とラインの位置関係を見せる */
export function drawLineCall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pos: Vec3,
  box: Box,
  out: boolean,
  t: number,
): void {
  const W = 262;
  const H = 196;
  const e = edges(pos, box);
  const vertical = e.side > e.end;
  const gap = Math.max(e.side, e.end);
  const ease = 1 - (1 - clamp01(t / 0.35)) ** 3;
  ctx.save();
  ctx.globalAlpha = ease * clamp01((3.4 - t) / 0.3);
  ctx.translate(x + (1 - ease) * 40, y);
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 8);
  ctx.fillStyle = '#0b1830';
  ctx.fill();
  ctx.clip();

  // 1cm = 7px の拡大図。ラインの外側の端を中央に置く
  const S = 700;
  const cx = W / 2;
  const cy = 34 + (H - 34) / 2;
  ctx.fillStyle = '#2566a8';
  ctx.fillRect(0, 34, W, H - 34);
  ctx.fillStyle = '#3d7a5a';
  if (vertical) ctx.fillRect(cx, 34, W - cx, H - 34);
  else ctx.fillRect(0, 34, W, cy - 34);
  ctx.fillStyle = '#f8fafc';
  const line = (vertical || box ? CONFIG.court.lineWidth : CONFIG.court.baselineWidth) * S;
  if (vertical) ctx.fillRect(cx - line, 34, line, H - 34);
  else ctx.fillRect(0, cy, W, line);

  const r = BALL * S;
  const drop = 1 - clamp01((t - 0.25) / 0.3);
  const bx = vertical ? cx + (gap + BALL) * S : cx;
  const by = vertical ? cy : cy - (gap + BALL) * S;
  ctx.fillStyle = 'rgba(8, 15, 30, 0.45)';
  ctx.beginPath();
  ctx.arc(bx, by, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(228, 245, 66, ${0.35 + drop * 0.65})`;
  ctx.beginPath();
  ctx.arc(bx, by - drop * 60, r * (0.96 + drop * 0.3), 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0b1830';
  ctx.fillRect(0, 0, W, 34);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = '700 14px "Segoe UI", "Yu Gothic UI", sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('ライン判定', 14, 18);
  if (t > 0.6) {
    ctx.textAlign = 'right';
    ctx.font = '800 17px "Segoe UI", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = out ? '#fca5a5' : '#86efac';
    ctx.fillText(
      `${out ? 'OUT' : 'IN'} ${Math.max(1, Math.round(Math.abs(gap) * 1000))} mm`,
      W - 14,
      18,
    );
  }
  ctx.restore();
}
