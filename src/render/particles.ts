import { Rng } from '../game/rng';
import { vec3, type Vec3 } from '../world/vec3';
import type { Camera } from './camera';
import type { Drawable } from './render-queue';

interface Particle {
  pos: Vec3;
  vel: Vec3;
  age: number;
  life: number;
  size: number;
  rgb: string;
  alpha: number;
  gravity: number;
  kind: 'puff' | 'spark' | 'paper';
  spin: number;
}

const PAPER = ['250, 204, 21', '56, 189, 248', '244, 114, 182', '134, 239, 172', '248, 250, 252'];

/** 打球の光・土煙・紙吹雪 */
export class Particles {
  private items: Particle[] = [];
  private readonly rng = new Rng(11);
  private readonly dustRgb: string;

  constructor(dustRgb: string) {
    this.dustRgb = dustRgb;
  }

  dust(at: Vec3, power: number): void {
    const n = Math.round(4 + power * 7);
    for (let i = 0; i < n; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const v = this.rng.range(0.2, 1.1) * power;
      this.items.push({
        pos: vec3(at.x, 0.03, at.z),
        vel: vec3(Math.cos(a) * v, this.rng.range(0.3, 1.1) * power, Math.sin(a) * v),
        age: 0,
        life: this.rng.range(0.25, 0.6),
        size: this.rng.range(0.03, 0.09) * (0.6 + power),
        rgb: this.dustRgb,
        alpha: 0.4,
        gravity: 1.2,
        kind: 'puff',
        spin: 0,
      });
    }
  }

  spark(at: Vec3, quality: number): void {
    const n = quality > 0.86 ? 12 : quality > 0.6 ? 6 : 3;
    for (let i = 0; i < n; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const v = this.rng.range(1, 4.2) * (0.5 + quality);
      this.items.push({
        pos: { ...at },
        vel: vec3(Math.cos(a) * v, Math.sin(a) * v, this.rng.range(-1, 1)),
        age: 0,
        life: this.rng.range(0.1, 0.26),
        size: 0.03,
        rgb: quality > 0.86 ? '255, 224, 102' : '255, 255, 255',
        alpha: 0.9,
        gravity: 0,
        kind: 'spark',
        spin: 0,
      });
    }
  }

  confetti(count: number): void {
    for (let i = 0; i < count; i++) {
      this.items.push({
        pos: vec3(this.rng.range(-9, 9), this.rng.range(7, 13), this.rng.range(-14, 14)),
        vel: vec3(this.rng.range(-0.5, 0.5), this.rng.range(-1.6, -0.9), this.rng.range(-0.5, 0.5)),
        age: 0,
        life: this.rng.range(6, 10),
        size: this.rng.range(0.06, 0.12),
        rgb: this.rng.pick(PAPER),
        alpha: 0.95,
        gravity: 0,
        kind: 'paper',
        spin: this.rng.range(3, 9),
      });
    }
  }

  update(dt: number): void {
    for (const p of this.items) {
      p.age += dt;
      p.vel.y -= p.gravity * dt;
      p.pos = vec3(
        p.pos.x + p.vel.x * dt,
        Math.max(p.pos.y + p.vel.y * dt, 0.02),
        p.pos.z + p.vel.z * dt,
      );
    }
    this.items = this.items.filter((p) => p.age < p.life);
  }

  drawables(camera: Camera): Drawable[] {
    return this.items.map((p) => ({
      depth: camera.depthOf(p.pos) - 0.05,
      draw: (ctx) => {
        const q = camera.project(p.pos);
        if (!q) return;
        const left = 1 - p.age / p.life;
        const r = Math.max(p.size * q.scale * (p.kind === 'puff' ? 1.6 - left * 0.7 : 1), 0.8);
        if (p.kind === 'spark') {
          ctx.strokeStyle = `rgba(${p.rgb}, ${p.alpha * left})`;
          ctx.lineWidth = Math.max(r * 0.7, 1);
          ctx.beginPath();
          ctx.moveTo(q.x, q.y);
          ctx.lineTo(q.x - p.vel.x * q.scale * 0.035, q.y + p.vel.y * q.scale * 0.035);
          ctx.stroke();
          return;
        }
        if (p.kind === 'paper') {
          const flip = Math.abs(Math.cos(p.age * p.spin));
          ctx.fillStyle = `rgba(${p.rgb}, ${p.alpha * Math.min(left * 4, 1)})`;
          ctx.fillRect(q.x - r, q.y - r * flip, r * 2, r * 2 * flip);
          return;
        }
        ctx.fillStyle = `rgba(${p.rgb}, ${p.alpha * left})`;
        ctx.beginPath();
        ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
        ctx.fill();
      },
    }));
  }

  get count(): number {
    return this.items.length;
  }
}
