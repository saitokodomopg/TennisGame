import type { PlayerState } from '../player/player';
import type { Look } from '../game/characters';
import { mix } from '../game/math';
import { reachBox } from '../player/reach';
import { sideSign } from '../world/court';
import { add, cross, dot, normalize, scale, sub, vec3, type Vec3 } from '../world/vec3';
import type { Camera } from './camera';
import { shade } from './color';
import { fillPolygon } from './court-renderer';
import type { Drawable } from './render-queue';
import { skeleton, type Limb, type PoseState, type Skeleton } from './rig';

const RACKET_HALF_WIDTH = 0.13;
const RACKET_HALF_LENGTH = 0.17;
const RACKET_HEAD_AT = 0.52;
const RACKET_SEGMENTS = 18;

/** 1 人分を描く道具。太さや大きさは身長と体格に合わせる */
class Painter {
  private readonly ctx: CanvasRenderingContext2D;
  readonly camera: Camera;
  private readonly size: number;

  constructor(ctx: CanvasRenderingContext2D, camera: Camera, size: number) {
    this.ctx = ctx;
    this.camera = camera;
    this.size = size;
  }

  /** 太さ（m）のある折れ線を、影の側と光の当たる側の 2 色で描いて丸みを出す */
  limb(points: readonly Vec3[], thickness: number, color: string): void {
    const ps = points.map((p) => this.camera.project(p));
    if (ps.some((p) => !p)) return;
    const { ctx } = this;
    const width = Math.max(thickness * this.size * ps[0]!.scale, 1);
    const path = (dx: number, dy: number): void => {
      ctx.beginPath();
      ps.forEach((p, i) =>
        i === 0 ? ctx.moveTo(p!.x + dx, p!.y + dy) : ctx.lineTo(p!.x + dx, p!.y + dy),
      );
      ctx.stroke();
    };
    ctx.lineWidth = width;
    ctx.strokeStyle = shade(color, -0.26);
    path(0, 0);
    ctx.lineWidth = width * 0.66;
    ctx.strokeStyle = color;
    path(-width * 0.11, -width * 0.06);
  }

  line(points: readonly Vec3[], thickness: number, color: string): void {
    const { ctx } = this;
    ctx.beginPath();
    let width = 1;
    for (let i = 0; i < points.length; i++) {
      const p = this.camera.project(points[i]!);
      if (!p) return;
      if (i === 0) {
        ctx.moveTo(p.x, p.y);
        width = thickness * this.size * p.scale;
      } else ctx.lineTo(p.x, p.y);
    }
    ctx.lineWidth = Math.max(width, 0.8);
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  /** 角の丸い多角形 */
  blob(points: readonly Vec3[], round: number, color: string): void {
    const ps = points.map((p) => this.camera.project(p));
    if (ps.some((p) => !p)) return;
    const { ctx } = this;
    const width = round * this.size * ps[0]!.scale;
    const draw = (dx: number, w: number, c: string): void => {
      ctx.beginPath();
      ps.forEach((p, i) => (i === 0 ? ctx.moveTo(p!.x + dx, p!.y) : ctx.lineTo(p!.x + dx, p!.y)));
      ctx.closePath();
      ctx.fillStyle = c;
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.fill();
      ctx.stroke();
    };
    draw(0, width, shade(color, -0.22));
    draw(-width * 0.12, width * 0.72, color);
  }

  circle(at: Vec3, radius: number, color: string, dx = 0, dy = 0, squash = 1): void {
    const p = this.camera.project(at);
    if (!p) return;
    const r = radius * this.size * p.scale;
    this.ctx.beginPath();
    this.ctx.ellipse(p.x + dx * r, p.y + dy * r, r * squash, r, 0, 0, Math.PI * 2);
    this.ctx.fillStyle = color;
    this.ctx.fill();
  }
}

function drawLeg(g: Painter, leg: Limb, look: Look, forward: Vec3): void {
  const w = look.build;
  g.limb([leg.root, leg.joint], 0.14 * w, look.skin);
  g.limb([leg.joint, leg.tip], 0.1 * w, look.skin);
  // ソックスと靴
  g.limb([add(leg.tip, scale(sub(leg.joint, leg.tip), 0.28)), leg.tip], 0.085 * w, '#f1f5f9');
  const toe = add(leg.tip, add(scale(forward, 0.13), vec3(0, -0.025, 0)));
  g.limb([add(leg.tip, vec3(0, -0.02, 0)), toe], 0.085, look.shoes);
  if (look.skirt) return;
  const hem = add(leg.root, scale(sub(leg.joint, leg.root), 0.72));
  g.limb([leg.root, hem], 0.2 * w, look.bottoms);
}

function drawArm(g: Painter, arm: Limb, look: Look): void {
  const w = look.build;
  g.limb([arm.root, arm.joint], 0.085 * w, look.skin);
  g.limb([arm.joint, arm.tip], 0.07 * w, look.skin);
  g.circle(arm.tip, 0.042, look.skin);
  const sleeve = add(arm.root, scale(sub(arm.joint, arm.root), look.skirt ? 0.25 : 0.62));
  g.limb([arm.root, sleeve], 0.125 * w, look.shirt);
  if (!look.skirt) {
    const edge = add(arm.root, scale(sub(arm.joint, arm.root), 0.6));
    g.line([edge, sleeve], 0.125 * w, look.trim);
  }
}

function drawTorso(g: Painter, k: Skeleton, look: Look): void {
  const w = look.build;
  const waist = (hip: Vec3, shoulder: Vec3, t: number): Vec3 =>
    add(hip, scale(sub(shoulder, hip), t));
  if (look.skirt) {
    // スカート：腰から裾へ広がる
    const mid = scale(add(k.leftHip, k.rightHip), 0.5);
    const knee = scale(add(k.leftLeg.joint, k.rightLeg.joint), 0.5);
    const hem = (hip: Vec3, joint: Vec3): Vec3 => {
      const out = scale(sub(hip, mid), 1.3);
      return add(add(hip, scale(sub(joint, hip), 0.5)), add(out, scale(sub(hip, knee), 0)));
    };
    g.blob(
      [k.leftHip, k.rightHip, hem(k.rightHip, k.rightLeg.joint), hem(k.leftHip, k.leftLeg.joint)],
      0.15 * w,
      look.bottoms,
    );
  } else {
    g.blob(
      [
        k.leftHip,
        k.rightHip,
        waist(k.rightHip, k.rightShoulder, 0.12),
        waist(k.leftHip, k.leftShoulder, 0.12),
      ],
      0.2 * w,
      look.bottoms,
    );
  }
  g.blob(
    [
      k.leftShoulder,
      k.rightShoulder,
      waist(k.rightHip, k.rightShoulder, 0.2),
      waist(k.leftHip, k.leftShoulder, 0.2),
    ],
    (look.skirt ? 0.15 : 0.18) * w,
    look.shirt,
  );
  // 背中の差し色
  const a = waist(k.leftHip, k.leftShoulder, 0.86);
  const b = waist(k.rightHip, k.rightShoulder, 0.86);
  g.line([a, b], 0.035, look.trim);
}

function drawHead(g: Painter, k: Skeleton, look: Look): void {
  const R = 0.122;
  const { camera } = g;
  g.limb([k.neck, k.head], 0.095, look.skin);

  // 顔の向きを、画面の横方向・カメラに向く度合いに分ける
  const toCamera = normalize(sub(vec3(camera.eye.x, k.head.y, camera.eye.z), k.head));
  const side = dot(k.face, camera.screenRight);
  const facing = dot(k.face, toCamera);

  const hairBack = (): void => {
    switch (look.hairStyle) {
      case 'ponytail':
        g.limb(
          [
            add(k.head, add(scale(k.face, -0.11), vec3(0, 0.05, 0))),
            add(k.head, add(scale(k.face, -0.2), vec3(0, -0.1, 0))),
            add(k.head, add(scale(k.face, -0.17), vec3(0, -0.24, 0))),
          ],
          0.07,
          look.hair,
        );
        break;
      case 'bun':
        g.circle(add(k.head, add(scale(k.face, -0.09), vec3(0, 0.13, 0))), 0.062, look.hair);
        break;
      case 'long':
        g.limb(
          [
            add(k.head, scale(k.face, -0.05)),
            add(k.head, add(scale(k.face, -0.08), vec3(0, -0.17, 0))),
          ],
          0.19,
          look.hair,
        );
        break;
      case 'short':
      case 'curly':
      case 'buzz':
        break;
    }
  };

  if (facing > 0) hairBack();
  g.circle(k.head, R * 1.06, shade(look.hair, -0.2));
  g.circle(k.head, R, look.hair, -0.06, -0.05);
  if (look.hairStyle === 'curly') {
    for (const [dx, dy] of [
      [-0.7, -0.5],
      [0.7, -0.5],
      [0, -0.85],
    ] as const) {
      g.circle(k.head, R * 0.5, look.hair, dx * 2, dy * 2);
    }
  }
  if (facing > -0.35) {
    // 顔：向いている側へ寄せた楕円。横顔では細くなる
    const visible = mix(0.5, 0.86, Math.max(facing, 0));
    const shift = side * 0.42;
    g.circle(k.head, R * 0.88, look.skin, shift, 0.2, visible);
    if (facing > 0.1) {
      for (const e of [-1, 1]) {
        g.circle(k.head, R * 0.11, '#1f1511', shift * 8.5 + e * 3.1 * facing, 0.9);
      }
      g.circle(k.head, R * 0.1, shade(look.skin, -0.3), shift * 9, 5, 2.2 * facing);
    }
  } else {
    // 後ろ姿：うなじと耳
    g.circle(k.head, R * 0.5, look.skin, side * 0.4, 1.35, 1.1);
    for (const e of [-1, 1]) g.circle(k.head, R * 0.2, look.skin, e * 4.9, 0.6);
    g.circle(k.head, R * 0.92, look.hair, 0, -0.1);
  }

  if (look.headwear === 'band') {
    g.line(ring(k.head, k.face, R * 1.04, 0.035), 0.04, look.headColor);
  } else if (look.headwear === 'cap' || look.headwear === 'visor') {
    const brim = add(k.head, add(scale(k.face, 0.2), vec3(0, 0.035, 0)));
    if (look.headwear === 'cap') g.circle(k.head, R * 1.04, look.headColor, 0, -0.32, 1);
    if (look.headwear === 'cap' && facing > 0)
      g.circle(k.head, R * 0.8, look.skin, side * 0.42, 0.42, 0.95);
    g.line(ring(k.head, k.face, R * 1.04, 0.04), 0.045, look.headColor);
    g.limb([add(k.head, add(scale(k.face, 0.1), vec3(0, 0.045, 0))), brim], 0.1, look.headColor);
  }
  // 後ろ姿では左上を少し明るくして、丸みを出す
  if (facing <= 0 && look.headwear !== 'cap') {
    g.circle(k.head, R * 0.8, shade(look.hair, 0.05), -0.14, -0.16);
  }
  if (facing <= 0) hairBack();
}

/** 頭に巻いた帯のうち、カメラから見える前半分 */
function ring(center: Vec3, face: Vec3, radius: number, y: number): Vec3[] {
  const pts: Vec3[] = [];
  const base = Math.atan2(face.x, face.z);
  // カメラ側（z の手前か奥か）は呼び出し側で決められないので、顔の左右 90 度ずつを描く
  for (let i = -4; i <= 4; i++) {
    const a = base + (i / 4) * (Math.PI / 2);
    pts.push(add(center, vec3(Math.sin(a) * radius, y, Math.cos(a) * radius)));
  }
  return pts;
}

function drawRacket(
  ctx: CanvasRenderingContext2D,
  g: Painter,
  k: Skeleton,
  look: Look,
  size: number,
): void {
  const along = k.racketDir;
  const across = normalize(cross(along, k.racketFace));
  const head = add(k.hand, scale(along, RACKET_HEAD_AT * size));
  const butt = add(k.hand, scale(along, -0.08 * size));
  const throat = add(head, scale(along, -RACKET_HALF_LENGTH * size));
  const at = (u: number, w: number): Vec3 =>
    add(
      head,
      add(scale(along, u * RACKET_HALF_LENGTH * size), scale(across, w * RACKET_HALF_WIDTH * size)),
    );
  const rim: Vec3[] = [];
  for (let i = 0; i <= RACKET_SEGMENTS; i++) {
    const a = (i / RACKET_SEGMENTS) * Math.PI * 2;
    rim.push(at(Math.cos(a), Math.sin(a)));
  }
  fillPolygon(ctx, g.camera, rim, 'rgba(255, 255, 255, 0.28)');
  const p = g.camera.project(head);
  if (p && p.scale > 45) {
    for (const t of [-0.6, -0.2, 0.2, 0.6]) {
      const r = Math.sqrt(1 - t * t);
      g.line([at(t, -r), at(t, r)], 0.004, 'rgba(255, 255, 255, 0.55)');
      g.line([at(-r, t), at(r, t)], 0.004, 'rgba(255, 255, 255, 0.55)');
    }
  }
  const grip = add(k.hand, scale(along, 0.12 * size));
  g.line([grip, throat], 0.026, look.racket);
  g.line([throat, at(-0.75, 0.6)], 0.02, look.racket);
  g.line([throat, at(-0.75, -0.6)], 0.02, look.racket);
  g.line([butt, grip], 0.038, '#1f2937');
  g.line(rim, 0.026, look.racket);
}

/** 太陽の光で地面に落ちる影。体の線をそのまま地面に写す */
function drawShadow(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  k: Skeleton,
  size: number,
): void {
  const SUN = { x: 0.42, z: 0.22 };
  const ground = (p: Vec3): Vec3 => vec3(p.x + p.y * SUN.x, 0, p.z + p.y * SUN.z);
  const foot = camera.project(ground(k.leftLeg.tip));
  if (!foot) return;
  const lines: Vec3[][] = [
    [k.leftLeg.root, k.leftLeg.joint, k.leftLeg.tip],
    [k.rightLeg.root, k.rightLeg.joint, k.rightLeg.tip],
    [k.leftArm.root, k.leftArm.joint, k.leftArm.tip],
    [k.rightArm.root, k.rightArm.joint, k.rightArm.tip],
    [k.rightArm.tip, add(k.hand, scale(k.racketDir, 0.6 * size))],
  ];
  const trace = (points: readonly Vec3[]): void => {
    points.forEach((q, i) => {
      const p = camera.project(ground(q));
      if (!p) return;
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
  };
  ctx.save();
  ctx.strokeStyle = 'rgba(8, 15, 30, 0.34)';
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = 0.1 * size * foot.scale;
  ctx.beginPath();
  for (const l of lines) trace(l);
  // 胴と頭も同じ 1 本の線にまとめ、重なりが濃くならないようにする
  const hips = scale(add(k.leftHip, k.rightHip), 0.5);
  for (const o of [-0.1, 0, 0.1]) {
    const d = scale(sub(k.rightShoulder, k.leftShoulder), o * 3);
    trace([add(hips, scale(d, 0.6)), add(k.neck, d)]);
  }
  trace([k.neck, add(k.head, vec3(0, 0.04, 0))]);
  ctx.stroke();
  ctx.restore();
}

export interface PlayerView {
  body: PlayerState;
  pose: PoseState;
  look: Look;
  /** 補間した足元の位置 */
  at: Vec3;
  /** 手に持っているボールを描くか */
  holdsBall: boolean;
}

export function playerDrawables(camera: Camera, view: PlayerView): Drawable[] {
  const { body: state, pose, look, at } = view;
  const size = look.height / 1.8;
  const k = skeleton(pose, state, size, at);
  const depth = camera.depthOf(at);
  const forward = k.face.y === 0 ? k.face : normalize(vec3(k.face.x, 0, k.face.z));
  const bodyForward = normalize(add(scale(forward, 0.3), vec3(0, 0, sideSign(state.end))));

  const shadow: Drawable = {
    depth: depth + 0.4,
    draw: (ctx) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      drawShadow(ctx, camera, k, size);
      ctx.restore();
    },
  };
  const body: Drawable = {
    depth,
    draw: (ctx) => {
      const g = new Painter(ctx, camera, size);
      const mid = (l: Limb): Vec3 => l.joint;
      const torsoAt = scale(add(k.leftShoulder, k.rightShoulder), 0.5);
      // 部位もカメラから遠い順に描き、腕やラケットと体の重なりを正しくする
      const parts: { depth: number; draw: () => void }[] = [
        {
          depth: camera.depthOf(mid(k.leftLeg)) + 0.2,
          draw: () => drawLeg(g, k.leftLeg, look, bodyForward),
        },
        {
          depth: camera.depthOf(mid(k.rightLeg)) + 0.2,
          draw: () => drawLeg(g, k.rightLeg, look, bodyForward),
        },
        {
          depth: camera.depthOf(torsoAt),
          draw: () => {
            drawTorso(g, k, look);
            drawHead(g, k, look);
          },
        },
        { depth: camera.depthOf(mid(k.leftArm)), draw: () => drawArm(g, k.leftArm, look) },
        { depth: camera.depthOf(mid(k.rightArm)), draw: () => drawArm(g, k.rightArm, look) },
        {
          depth: camera.depthOf(add(k.hand, scale(k.racketDir, 0.4))),
          draw: () => drawRacket(ctx, g, k, look, size),
        },
      ];
      if (view.holdsBall) {
        parts.push({
          depth: camera.depthOf(k.freeHand) - 0.05,
          draw: () => g.circle(add(k.freeHand, vec3(0, 0.05, 0)), 0.05, '#e4f542'),
        });
      }
      parts.sort((a, b) => b.depth - a.depth);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const part of parts) part.draw();
      ctx.restore();
    },
  };
  return [shadow, body];
}

/** 届く範囲の表示（開発用） */
export function reachDrawable(camera: Camera, state: PlayerState): Drawable {
  return {
    depth: camera.depthOf(state.pos) + 0.3,
    draw: (ctx) => {
      const box = reachBox(state);
      const sign = sideSign(state.end);
      const corner = (right: number, forward: number): Vec3 =>
        add(state.pos, vec3(right * sign, 0, forward * sign));
      fillPolygon(
        ctx,
        camera,
        [
          corner(box.minRight, box.minForward),
          corner(box.maxRight, box.minForward),
          corner(box.maxRight, box.maxForward),
          corner(box.minRight, box.maxForward),
        ],
        'rgba(250, 204, 21, 0.3)',
      );
    },
  };
}
