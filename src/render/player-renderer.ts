import { CONFIG } from '../config';
import type { PlayerState } from '../player/player';
import { reachBox } from '../player/reach';
import { sideSign } from '../world/court';
import { add, normalize, scale, sub, vec3, type Vec3 } from '../world/vec3';
import type { Camera } from './camera';
import { fillGroundCircle, fillPolygon } from './court-renderer';
import { joints, type Limb, type PoseState } from './player-pose';
import type { Drawable } from './render-queue';

const R = CONFIG.playerRender;
const SIZE = R.height / 1.8;
const HEAD_RADIUS = 0.13 * SIZE;
const RACKET_HALF_WIDTH = 0.12 * SIZE;
const RACKET_HALF_LENGTH = 0.17 * SIZE;
const RACKET_SEGMENTS = 20;

/** 太さ（m）のある折れ線。太さは遠近法に合わせる */
function strokeLimb(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  points: Vec3[],
  thickness: number,
  color: string,
): void {
  ctx.beginPath();
  let width = 0;
  for (let i = 0; i < points.length; i++) {
    const p = camera.project(points[i]!);
    if (!p) return;
    if (i === 0) {
      ctx.moveTo(p.x, p.y);
      width = thickness * SIZE * p.scale;
    } else {
      ctx.lineTo(p.x, p.y);
    }
  }
  ctx.lineWidth = Math.max(width, 1);
  ctx.strokeStyle = color;
  ctx.stroke();
}

/** 直径（m）のある丸。長さ 0 の線は Canvas が描かないので、靴や腰はこちらで描く */
function fillDot(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  at: Vec3,
  diameter: number,
  color: string,
): void {
  const p = camera.project(at);
  if (!p) return;
  ctx.beginPath();
  ctx.arc(p.x, p.y, (diameter / 2) * SIZE * p.scale, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawLeg(ctx: CanvasRenderingContext2D, camera: Camera, leg: Limb): void {
  strokeLimb(ctx, camera, [leg.root, leg.joint, leg.tip], 0.11, R.skinColor);
  // ショートパンツは膝の少し上まで
  const hem = add(leg.root, scale(sub(leg.joint, leg.root), 0.7));
  strokeLimb(ctx, camera, [leg.root, hem], 0.19, R.shortsColor);
  fillDot(ctx, camera, leg.tip, 0.15, R.shoeColor);
}

function drawArm(ctx: CanvasRenderingContext2D, camera: Camera, arm: Limb): void {
  strokeLimb(ctx, camera, [arm.root, arm.joint, arm.tip], 0.08, R.skinColor);
  const sleeve = add(arm.root, scale(sub(arm.joint, arm.root), 0.6));
  strokeLimb(ctx, camera, [arm.root, sleeve], 0.13, R.shirtColor);
}

function drawHead(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  head: Vec3,
  facingCamera: boolean,
): void {
  const p = camera.project(head);
  if (!p) return;
  const r = HEAD_RADIUS * p.scale;
  const circle = (x: number, y: number, radius: number, color: string): void => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  if (!facingCamera) {
    circle(p.x, p.y, r, R.hairColor);
    return;
  }
  circle(p.x, p.y, r, R.skinColor);
  // 前髪
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, Math.PI * 1.08, Math.PI * 1.92);
  ctx.closePath();
  ctx.fillStyle = R.hairColor;
  ctx.fill();
  for (const s of [-1, 1]) circle(p.x + s * r * 0.38, p.y + r * 0.1, r * 0.13, R.hairColor);
}

/** ラケット：柄と、柄の向きに長い楕円の面 */
function drawRacket(ctx: CanvasRenderingContext2D, camera: Camera, grip: Vec3, head: Vec3): void {
  const along = normalize(sub(head, grip));
  const across = vec3(-along.y, along.x, 0);
  const throat = sub(head, scale(along, RACKET_HALF_LENGTH));
  strokeLimb(ctx, camera, [grip, throat], 0.035, R.racketColor);
  const rim: Vec3[] = [];
  for (let i = 0; i <= RACKET_SEGMENTS; i++) {
    const a = (i / RACKET_SEGMENTS) * Math.PI * 2;
    const offset = add(
      scale(along, Math.cos(a) * RACKET_HALF_LENGTH),
      scale(across, Math.sin(a) * RACKET_HALF_WIDTH),
    );
    rim.push(add(head, offset));
  }
  fillPolygon(ctx, camera, rim, R.stringColor);
  strokeLimb(ctx, camera, rim, 0.03, R.racketColor);
}

/** プレイヤーの影と体。影を先に入れるので、体が影の上に描かれる */
export function playerDrawables(camera: Camera, player: PlayerState, pose: PoseState): Drawable[] {
  const depth = camera.depthOf(player.pos);
  const shadow: Drawable = {
    depth,
    draw: (ctx) =>
      fillGroundCircle(ctx, camera, player.pos, R.shadowRadius * SIZE, 'rgba(0, 0, 0, 0.35)'),
  };
  const body: Drawable = {
    depth,
    draw: (ctx) => {
      const j = joints(player, pose);
      const facingCamera = player.end !== camera.end;
      // 部位もカメラから遠い順に描き、腕やラケットと体の重なりを正しくする
      const parts: { at: Vec3; draw: () => void }[] = [
        { at: j.leftLeg.joint, draw: () => drawLeg(ctx, camera, j.leftLeg) },
        { at: j.rightLeg.joint, draw: () => drawLeg(ctx, camera, j.rightLeg) },
        {
          at: j.chest,
          draw: () => {
            fillDot(ctx, camera, j.hips, 0.36, R.shortsColor);
            const waist = add(j.hips, scale(sub(j.chest, j.hips), 0.3));
            strokeLimb(ctx, camera, [j.chest, waist], 0.34, R.shirtColor);
            const neck = add(j.chest, scale(sub(j.head, j.chest), 0.4));
            strokeLimb(ctx, camera, [neck, j.head], 0.1, R.skinColor);
            drawHead(ctx, camera, j.head, facingCamera);
          },
        },
        { at: j.leftArm.joint, draw: () => drawArm(ctx, camera, j.leftArm) },
        { at: j.rightArm.joint, draw: () => drawArm(ctx, camera, j.rightArm) },
        { at: j.grip, draw: () => drawRacket(ctx, camera, j.grip, j.racketHead) },
      ];
      parts.sort((a, b) => camera.depthOf(b.at) - camera.depthOf(a.at));
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const part of parts) part.draw();
      ctx.restore();
    },
  };
  return [shadow, body];
}

/** 届く範囲の表示（開発用）。active はボールが届いているか */
export function reachDrawable(camera: Camera, player: PlayerState, active: boolean): Drawable {
  return {
    depth: camera.depthOf(player.pos),
    draw: (ctx) => {
      const box = reachBox(player);
      const sign = sideSign(player.end);
      const corner = (right: number, y: number, forward: number): Vec3 =>
        add(player.pos, vec3(right * sign, y, forward * sign));
      const corners = (y: number): Vec3[] => [
        corner(box.minRight, y, box.minForward),
        corner(box.maxRight, y, box.minForward),
        corner(box.maxRight, y, box.maxForward),
        corner(box.minRight, y, box.maxForward),
      ];
      const rgb = active ? '250, 204, 21' : '255, 255, 255';
      const bottom = corners(0);
      const top = corners(box.maxHeight);
      fillPolygon(ctx, camera, bottom, `rgba(${rgb}, ${active ? 0.45 : 0.2})`);

      const line = (a: Vec3, b: Vec3): void => {
        const p = camera.project(a);
        const q = camera.project(b);
        if (!p || !q) return;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      };
      ctx.save();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = `rgba(${rgb}, 0.8)`;
      for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4;
        line(bottom[i]!, bottom[next]!);
        line(top[i]!, top[next]!);
        line(bottom[i]!, top[i]!);
      }
      ctx.restore();
    },
  };
}
