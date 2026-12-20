import { CONFIG } from '../config';
import type { BallState } from '../physics/ball';
import { vec3, type Vec3 } from '../world/vec3';
import type { Camera } from './camera';
import { fillGroundCircle } from './court-renderer';
import type { Drawable } from './render-queue';

const R = CONFIG.ballRender;
const BALL_RADIUS = CONFIG.ball.radius;

/** ボールと影。影を先に入れるので、同じ depth ならボールが上に描かれる */
export function ballDrawables(camera: Camera, state: BallState): Drawable[] {
  if (state.mode === 'dead') return [];
  const pos = state.pos;
  const height = Math.max(pos.y - BALL_RADIUS, 0);
  const ground = vec3(pos.x, 0, pos.z);

  const shadowRadius = BALL_RADIUS * R.visualScale * (1 + 0.15 * height);
  const shadowAlpha = 0.45 / (1 + 0.4 * height);
  const shadow: Drawable = {
    depth: camera.depthOf(ground),
    draw: (ctx) =>
      fillGroundCircle(ctx, camera, ground, shadowRadius, `rgba(${R.shadowRgb}, ${shadowAlpha})`),
  };

  const ball: Drawable = {
    depth: camera.depthOf(pos),
    draw: (ctx) => {
      const p = camera.project(pos);
      if (!p) return;
      const radius = Math.max(BALL_RADIUS * p.scale * R.visualScale, R.minRadiusPx);
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = R.color;
      ctx.fill();
    },
  };
  return [shadow, ball];
}

/** ボールが画面の上端より上にあるとき、上端にボールの横位置と高さを示す */
export function drawOffscreenIndicator(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  state: BallState,
  screenWidth: number,
): void {
  if (state.mode === 'dead') return;
  const p = camera.project(state.pos);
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
  ctx.font = '14px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(`${state.pos.y.toFixed(1)}m`, x, 22);
  ctx.restore();
}

/** バウンドした地点の跡。一定時間で薄くなって消える */
export class BounceMarks {
  private marks: { pos: Vec3; age: number }[] = [];

  add(pos: Vec3): void {
    this.marks.push({ pos: vec3(pos.x, 0, pos.z), age: 0 });
  }

  update(dt: number): void {
    for (const m of this.marks) m.age += dt;
    this.marks = this.marks.filter((m) => m.age < R.bounceMarkSeconds);
  }

  drawables(camera: Camera): Drawable[] {
    return this.marks.map((m) => {
      const alpha = 0.7 * (1 - m.age / R.bounceMarkSeconds);
      return {
        depth: camera.depthOf(m.pos),
        draw: (ctx) =>
          fillGroundCircle(
            ctx,
            camera,
            m.pos,
            BALL_RADIUS * R.visualScale * 1.3,
            `rgba(245, 245, 245, ${alpha})`,
          ),
      };
    });
  }

  get count(): number {
    return this.marks.length;
  }
}
