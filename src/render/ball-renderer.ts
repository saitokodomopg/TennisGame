import { CONFIG } from '../config';
import { vec3, type Vec3 } from '../world/vec3';
import type { Camera } from './camera';
import { fillGroundCircle } from './court-renderer';
import type { Drawable } from './render-queue';

const R = CONFIG.ballRender;
const BALL_RADIUS = CONFIG.ball.radius;

/** ボールと影。影は真下に描き、高さの手がかりにする */
export function ballDrawables(camera: Camera, pos: Vec3): Drawable[] {
  const height = Math.max(pos.y - BALL_RADIUS, 0);
  const ground = vec3(pos.x, 0, pos.z);
  const shadowRadius = BALL_RADIUS * R.visualScale * (1.1 + 0.16 * height);
  const shadowAlpha = 0.55 / (1 + 0.28 * height);
  return [
    {
      depth: camera.depthOf(ground) + 0.01,
      draw: (ctx) =>
        fillGroundCircle(ctx, camera, ground, shadowRadius, `rgba(${R.shadowRgb}, ${shadowAlpha})`),
    },
    {
      depth: camera.depthOf(pos),
      draw: (ctx) => {
        const p = camera.project(pos);
        if (!p) return;
        const radius = Math.max(BALL_RADIUS * p.scale * R.visualScale, R.minRadiusPx);
        const g = ctx.createRadialGradient(
          p.x - radius * 0.35,
          p.y - radius * 0.4,
          radius * 0.1,
          p.x,
          p.y,
          radius,
        );
        g.addColorStop(0, '#fbffb0');
        g.addColorStop(0.55, R.color);
        g.addColorStop(1, '#a9b81f');
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = 'rgba(40, 50, 10, 0.5)';
        ctx.lineWidth = 0.7;
        ctx.stroke();
      },
    },
  ];
}

/** ボールの通った跡。速いほど長く見える */
export class BallTrail {
  private points: { pos: Vec3; age: number }[] = [];
  /** 跡の色（rgb）と濃さ。打った球の質で変える */
  private rgb = '236, 250, 120';
  private strength = 0.35;

  start(rgb: string, strength: number): void {
    this.points = [];
    this.rgb = rgb;
    this.strength = strength;
  }

  clear(): void {
    this.points = [];
  }

  add(pos: Vec3): void {
    this.points.push({ pos: { ...pos }, age: 0 });
  }

  update(dt: number): void {
    for (const p of this.points) p.age += dt;
    while (this.points[0] && this.points[0].age > R.trailSeconds) this.points.shift();
  }

  drawable(camera: Camera): Drawable | null {
    const last = this.points[this.points.length - 1];
    if (!last || this.points.length < 2) return null;
    return {
      depth: camera.depthOf(last.pos) + 0.02,
      draw: (ctx) => {
        ctx.save();
        ctx.lineCap = 'butt';
        for (let i = 1; i < this.points.length; i++) {
          const a = camera.project(this.points[i - 1]!.pos);
          const b = camera.project(this.points[i]!.pos);
          if (!a || !b) continue;
          const life = 1 - this.points[i]!.age / R.trailSeconds;
          ctx.strokeStyle = `rgba(${this.rgb}, ${this.strength * life})`;
          ctx.lineWidth = Math.max(BALL_RADIUS * 2 * R.visualScale * b.scale * life, 0.6);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
        ctx.restore();
      },
    };
  }
}

/** ボールが画面の上端より上にあるとき、上端にボールの横位置と高さを示す */
export function drawOffscreenIndicator(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  pos: Vec3,
  screenWidth: number,
): void {
  const p = camera.project(pos);
  if (!p || p.y >= 0) return;
  const x = Math.min(Math.max(p.x, 16), screenWidth - 16);
  ctx.save();
  ctx.fillStyle = R.color;
  ctx.beginPath();
  ctx.moveTo(x, 4);
  ctx.lineTo(x - 9, 18);
  ctx.lineTo(x + 9, 18);
  ctx.closePath();
  ctx.fill();
  ctx.font = '600 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.lineWidth = 3;
  ctx.strokeText(`${pos.y.toFixed(1)}m`, x, 22);
  ctx.fillText(`${pos.y.toFixed(1)}m`, x, 22);
  ctx.restore();
}

/** バウンドした地点の跡。クレーでは長く残る */
export class BounceMarks {
  private marks: { pos: Vec3; age: number }[] = [];
  private readonly seconds: number;
  private readonly rgb: string;
  private readonly alpha: number;

  constructor(seconds: number = R.bounceMarkSeconds, rgb = '245, 245, 245', alpha = 0.7) {
    this.seconds = seconds;
    this.rgb = rgb;
    this.alpha = alpha;
  }

  add(pos: Vec3): void {
    this.marks.push({ pos: vec3(pos.x, 0, pos.z), age: 0 });
    if (this.marks.length > 40) this.marks.shift();
  }

  update(dt: number): void {
    for (const m of this.marks) m.age += dt;
    this.marks = this.marks.filter((m) => m.age < this.seconds);
  }

  draw(ctx: CanvasRenderingContext2D, camera: Camera): void {
    for (const m of this.marks) {
      const alpha = this.alpha * (1 - m.age / this.seconds);
      fillGroundCircle(
        ctx,
        camera,
        m.pos,
        BALL_RADIUS * R.visualScale * 1.4,
        `rgba(${this.rgb}, ${alpha})`,
      );
    }
  }

  get count(): number {
    return this.marks.length;
  }
}
