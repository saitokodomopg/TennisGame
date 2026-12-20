import type { Look } from '../game/characters';
import { Rng } from '../game/rng';
import type { SurfaceId } from '../game/surfaces';
import { vec3, type Vec3 } from '../world/vec3';
import type { Camera } from './camera';
import { shade } from './color';
import { COURT_EDGE, fillPolygon, THEMES, type CourtTheme } from './court-renderer';
import { Officials, type Official } from './human/officials';
import type { Drawable } from './render-queue';

const WALL_HEIGHT = 1.15;
const ROWS = 15;
const ROW_DEPTH = 0.95;
const ROW_RISE = 0.52;
const SEAT_PITCH = 0.62;
/** 壁と最前列の間 */
const FIRST_ROW = 1.0;

const CLOTHES = [
  '#f8fafc',
  '#e2e8f0',
  '#cbd5e1',
  '#93c5fd',
  '#1e3a5f',
  '#334155',
  '#fca5a5',
  '#b91c1c',
  '#fde68a',
  '#86efac',
  '#475569',
  '#f1e4d0',
];
const SKINS = ['#f0c8a8', '#d9a27c', '#a86f4a', '#6f4630'];
const ADS = [
  'LUMINA',
  'NORTHWIND',
  'AXIA BANK',
  'KUMO AIR',
  'VERTEX',
  'SOLE&CO',
  'ORBIT TEL',
  'HIBIKI',
];

/** 観客席の 4 面。u は壁に沿った座標 */
type StandSide = 'far' | 'near' | 'left' | 'right';

interface Fan {
  u: number;
  row: number;
  shirt: number;
  skin: number;
  phase: number;
  /** 盛り上がりやすさ */
  keen: number;
}

interface Stand {
  side: StandSide;
  half: number;
  fans: Fan[];
}

/** 面の座標（壁に沿って u、壁から外へ out、高さ y）をワールド座標にする */
function place(side: StandSide, u: number, out: number, y: number): Vec3 {
  switch (side) {
    case 'far':
      return vec3(u, y, COURT_EDGE.z + out);
    case 'near':
      return vec3(u, y, -COURT_EDGE.z - out);
    case 'left':
      return vec3(-COURT_EDGE.x - out, y, u);
    case 'right':
      return vec3(COURT_EDGE.x + out, y, u);
  }
}

/** 観客席・広告の壁・審判台など、コートのまわり */
export class Stadium {
  private readonly theme: CourtTheme;
  private readonly stands: Stand[];
  private readonly people: readonly Official[];
  private readonly officials: Officials;
  private time = 0;
  /** 盛り上がり（0〜1）。拍手や歓声に合わせて上げる */
  private excitement = 0;

  constructor(surface: SurfaceId) {
    this.people = staff(surface);
    this.officials = new Officials(this.people);
    this.theme = THEMES[surface];
    const rng = new Rng(20);
    const make = (side: StandSide, half: number): Stand => {
      const fans: Fan[] = [];
      for (let row = 0; row < ROWS; row++) {
        for (let u = -half + 0.4; u < half - 0.3; u += SEAT_PITCH) {
          // 通路
          if (Math.abs(((u + half) % 9) - 4.5) < 0.45) continue;
          if (rng.chance(0.07)) continue;
          fans.push({
            u: u + rng.range(-0.08, 0.08),
            row,
            shirt: Math.floor(rng.next() * CLOTHES.length),
            skin: Math.floor(rng.next() * SKINS.length),
            phase: rng.range(0, Math.PI * 2),
            keen: rng.range(0.3, 1),
          });
        }
      }
      return { side, half, fans };
    };
    this.stands = [
      make('far', COURT_EDGE.x + 5),
      make('near', COURT_EDGE.x + 5),
      make('left', COURT_EDGE.z + 1),
      make('right', COURT_EDGE.z + 1),
    ];
  }

  cheer(amount: number): void {
    this.excitement = Math.max(this.excitement, amount);
  }

  update(dt: number): void {
    this.time += dt;
    this.excitement = Math.max(0, this.excitement - dt * 0.38);
  }

  /** 空・地面・観客席・壁（コートより先に描く） */
  drawBackground(ctx: CanvasRenderingContext2D, camera: Camera, w: number, h: number): void {
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.6);
    sky.addColorStop(0, '#101c30');
    sky.addColorStop(1, '#2b4466');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const visible = this.stands
      .filter((s) => this.facesCamera(camera, s.side))
      .sort((a, b) => this.order(camera, b.side) - this.order(camera, a.side));
    for (const s of visible) this.drawStand(ctx, camera, s);
  }

  /** 壁と広告。コート面の後に描く（地面との境目をきれいにするため） */
  drawWalls(ctx: CanvasRenderingContext2D, camera: Camera): void {
    for (const s of this.stands) {
      if (this.facesCamera(camera, s.side)) this.drawWall(ctx, camera, s.side);
    }
  }

  private facesCamera(camera: Camera, side: StandSide): boolean {
    const { eye } = camera;
    switch (side) {
      case 'far':
        return eye.z < COURT_EDGE.z;
      case 'near':
        return eye.z > -COURT_EDGE.z;
      case 'left':
        return eye.x > -COURT_EDGE.x;
      case 'right':
        return eye.x < COURT_EDGE.x;
    }
  }

  private order(camera: Camera, side: StandSide): number {
    return camera.depthOf(place(side, 0, 0, 0));
  }

  private drawStand(ctx: CanvasRenderingContext2D, camera: Camera, stand: Stand): void {
    const { side, half } = stand;
    // 通路の床と、階段状の客席
    const depth = FIRST_ROW + ROWS * ROW_DEPTH;
    const top = WALL_HEIGHT + ROWS * ROW_RISE;
    fillPolygon(
      ctx,
      camera,
      [
        place(side, -half, 0, WALL_HEIGHT),
        place(side, half, 0, WALL_HEIGHT),
        place(side, half + 2, depth, top),
        place(side, -half - 2, depth, top),
      ],
      '#27364b',
    );
    for (let row = ROWS - 1; row >= 0; row--) {
      const out = FIRST_ROW + row * ROW_DEPTH;
      const y = WALL_HEIGHT + row * ROW_RISE;
      fillPolygon(
        ctx,
        camera,
        [
          place(side, -half, out - 0.3, y),
          place(side, half, out - 0.3, y),
          place(side, half, out - 0.3, y + 0.16),
          place(side, -half, out - 0.3, y + 0.16),
        ],
        row % 2 === 0 ? '#1b2739' : '#1f2c40',
      );
    }
    this.drawFans(ctx, camera, stand);
  }

  private drawFans(ctx: CanvasRenderingContext2D, camera: Camera, stand: Stand): void {
    const { side, fans } = stand;
    const bodies: number[][] = CLOTHES.map(() => []);
    const heads: number[][] = SKINS.map(() => []);
    const clap: number[] = [];
    for (let i = fans.length - 1; i >= 0; i--) {
      const f = fans[i]!;
      const energy = this.excitement * f.keen;
      const bounce = energy > 0.3 ? Math.abs(Math.sin(this.time * 7 + f.phase)) * 0.2 * energy : 0;
      const sway = Math.sin(this.time * 0.9 + f.phase) * 0.025;
      const base = place(
        side,
        f.u + sway,
        FIRST_ROW + f.row * ROW_DEPTH,
        WALL_HEIGHT + f.row * ROW_RISE + bounce,
      );
      const p = camera.project(base);
      if (!p || p.x < -20 || p.x > 1300 || p.y < -30 || p.y > 760) continue;
      const s = p.scale;
      bodies[f.shirt]!.push(p.x - 0.22 * s, p.y - 0.72 * s, 0.44 * s, 0.6 * s);
      heads[f.skin]!.push(p.x, p.y - 0.86 * s, 0.13 * s);
      if (energy > 0.35) {
        const lift = Math.abs(Math.sin(this.time * 14 + f.phase));
        clap.push(p.x, p.y - (0.62 + 0.3 * lift * energy) * s, 0.1 * s);
      }
    }
    bodies.forEach((list, c) => {
      ctx.fillStyle = shade(CLOTHES[c]!, -0.32);
      for (let i = 0; i < list.length; i += 4) {
        ctx.fillRect(list[i]!, list[i + 1]!, list[i + 2]!, list[i + 3]!);
      }
    });
    const dots = (list: number[], color: string): void => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < list.length; i += 3) {
        const x = list[i]!;
        const r = list[i + 2]!;
        ctx.moveTo(x + r, list[i + 1]!);
        ctx.arc(x, list[i + 1]!, r, 0, Math.PI * 2);
      }
      ctx.fill();
    };
    heads.forEach((list, c) => dots(list, shade(SKINS[c]!, -0.2)));
    dots(clap, '#d8ab88');
  }

  private drawWall(ctx: CanvasRenderingContext2D, camera: Camera, side: StandSide): void {
    const half = side === 'far' || side === 'near' ? COURT_EDGE.x : COURT_EDGE.z;
    const quad = (u0: number, u1: number, y0: number, y1: number, color: string): void =>
      fillPolygon(
        ctx,
        camera,
        [
          place(side, u0, 0, y0),
          place(side, u1, 0, y0),
          place(side, u1, 0, y1),
          place(side, u0, 0, y1),
        ],
        color,
      );
    quad(-half, half, 0, WALL_HEIGHT, this.theme.wall);
    quad(-half, half, 0, 0.06, shade(this.theme.wall, -0.4));
    quad(-half, half, WALL_HEIGHT - 0.06, WALL_HEIGHT, this.theme.wallTrim);
    const count = side === 'far' || side === 'near' ? 4 : 8;
    const width = (half * 2) / count;
    for (let i = 0; i < count; i++) {
      const text = ADS[(i * 3 + (side === 'left' ? 1 : side === 'far' ? 2 : 0)) % ADS.length]!;
      this.drawWallText(ctx, camera, side, -half + width * (i + 0.5), text);
    }
  }

  /** 壁の面に沿って文字を描く（面の傾きに合わせて変形する） */
  private drawWallText(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    side: StandSide,
    u: number,
    text: string,
  ): void {
    const c = camera.project(place(side, u, -0.01, 0.56));
    // 読む向き（画面の左から右）に合わせる
    const a = camera.project(place(side, u - 0.5, -0.01, 0.56));
    const b = camera.project(place(side, u + 0.5, -0.01, 0.56));
    const t = camera.project(place(side, u, -0.01, 1.56));
    if (!a || !b || !c || !t || c.x < -200 || c.x > 1480) return;
    const dir = b.x >= a.x ? 1 : -1;
    const k = 1 / 100;
    ctx.save();
    ctx.transform(
      (b.x - a.x) * dir * k,
      (b.y - a.y) * dir * k,
      (c.x - t.x) * k,
      (c.y - t.y) * k,
      c.x,
      c.y,
    );
    ctx.font = '800 62px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = this.theme.wallTrim;
    ctx.globalAlpha = 0.82;
    ctx.fillText(text, 0, 4);
    ctx.restore();
  }

  /** 審判台・選手のベンチ・ボールパーソン・線審。density は論理 px あたりの実ピクセル数 */
  props(camera: Camera, density: number): Drawable[] {
    // カメラのすぐ前に立つ人は画面をふさぐので描かない
    const shown = (at: Vec3): boolean => camera.depthOf(at) > 10;
    const visible = this.people.flatMap((p, i) => (shown(p.at) ? [i] : []));
    this.officials.refresh(camera, visible, density);
    const person = (i: number): Drawable['draw'] => {
      const { at, look, still } = this.people[i]!;
      const height = look.height * (still === 'kneel' ? 0.8 : 1);
      return (
        this.officials.drawable(camera, i) ??
        ((ctx) => drawStandingPerson(ctx, camera, at, look.shirt, height, still === 'sit'))
      );
    };
    const items: Drawable[] = visible
      .filter((i) => i !== UMPIRE)
      .map((i) => ({ depth: camera.depthOf(this.people[i]!.at), draw: person(i) }));
    items.push(
      this.umpireChair(camera, person(UMPIRE)),
      this.bench(camera, -3.4),
      this.bench(camera, 3.4),
    );
    return items.filter((d) => d.depth > 10);
  }

  private umpireChair(camera: Camera, umpire: Drawable['draw']): Drawable {
    const x = CHAIR_X;
    return {
      depth: camera.depthOf(vec3(x, 0, 0)),
      draw: (ctx) => {
        const leg = (dx: number, dz: number): void => {
          const a = camera.project(vec3(x + dx, 0, dz));
          const b = camera.project(vec3(x + dx * 0.6, 1.75, dz * 0.6));
          if (!a || !b) return;
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = Math.max(0.06 * a.scale, 1);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        };
        for (const dx of [-0.4, 0.4]) for (const dz of [-0.45, 0.45]) leg(dx, dz);
        const box = (y0: number, y1: number, hw: number, color: string): void => {
          const p = camera.project(vec3(x, y0, 0));
          const q = camera.project(vec3(x, y1, 0));
          if (!p || !q) return;
          ctx.fillStyle = color;
          ctx.fillRect(p.x - hw * p.scale, q.y, hw * 2 * p.scale, p.y - q.y);
        };
        box(0.75, 1.15, 0.5, this.theme.wall);
        box(1.7, 1.85, 0.42, '#475569');
        umpire(ctx);
        // 日よけ
        fillPolygon(
          ctx,
          camera,
          [
            vec3(x - 0.7, 3.5, -0.8),
            vec3(x + 0.7, 3.4, -0.8),
            vec3(x + 0.7, 3.4, 0.8),
            vec3(x - 0.7, 3.5, 0.8),
          ],
          this.theme.wallTrim,
        );
      },
    };
  }

  private bench(camera: Camera, z: number): Drawable {
    const x = -COURT_EDGE.x + 0.9;
    return {
      depth: camera.depthOf(vec3(x, 0, z)),
      draw: (ctx) => {
        const l = 0.9;
        fillPolygon(
          ctx,
          camera,
          [
            vec3(x - 0.3, 0.45, z - l),
            vec3(x + 0.3, 0.45, z - l),
            vec3(x + 0.3, 0.45, z + l),
            vec3(x - 0.3, 0.45, z + l),
          ],
          '#e2e8f0',
        );
        fillPolygon(
          ctx,
          camera,
          [
            vec3(x - 0.3, 0.45, z - l),
            vec3(x - 0.3, 0.95, z - l),
            vec3(x - 0.3, 0.95, z + l),
            vec3(x - 0.3, 0.45, z + l),
          ],
          shade(this.theme.wall, 0.2),
        );
        fillPolygon(
          ctx,
          camera,
          [
            vec3(x + 0.3, 0, z - l),
            vec3(x + 0.3, 0.45, z - l),
            vec3(x + 0.3, 0.45, z + l),
            vec3(x + 0.3, 0, z + l),
          ],
          '#94a3b8',
        );
      },
    };
  }
}

const postX = (s: 1 | -1): number => s * 7.1;
const CHAIR_X = -COURT_EDGE.x + 1.6;
/** staff が返す並びの先頭が主審 */
const UMPIRE = 0;

/** 主審・線審・ボールパーソン */
function staff(surface: SurfaceId): Official[] {
  const judge = surface === 'grass' ? '#3b2a63' : '#1e3a5f';
  const kid = surface === 'clay' ? '#15803d' : '#0ea5e9';
  const skins = ['#e3b08c', '#8d5a3b', '#f1c7aa', '#c98d63'];
  const hairs = ['#2b1d14', '#17100c', '#7a5230', '#1c1310'];
  const people: Official[] = [];
  const join = (
    place: Omit<Official, 'look'>,
    shirt: string,
    height: number,
    adult: boolean,
  ): void => {
    const i = people.length;
    const look: Look = {
      shirt,
      trim: adult ? '#e2e8f0' : '#ffffff',
      bottoms: adult ? '#d6cfc0' : '#1e293b',
      skirt: false,
      trousers: adult,
      skin: skins[i % 4]!,
      hair: hairs[i % 4]!,
      hairStyle: 'short',
      headwear: 'cap',
      headColor: adult ? '#f1f5f9' : shirt,
      racket: '#111827',
      shoes: '#f8fafc',
      height,
      build: adult ? 1.03 : 0.92,
    };
    people.push({ ...place, look });
  };
  // 座面（高さ 1.85m）に腰かけ、コートの中を向く
  join({ at: vec3(CHAIR_X, 1.42, 0), facing: Math.PI / 2, still: 'sit' }, '#1e293b', 1.78, true);
  for (const s of [-1, 1] as const) {
    const facing = s > 0 ? Math.PI : 0;
    const stand = (x: number, z: number, shirt: string, height: number, adult: boolean): void =>
      join({ at: vec3(x, 0, z), facing, still: 'stand' }, shirt, height, adult);
    stand(s * 4.1, COURT_EDGE.z * s - s * 0.8, judge, 1.78, true);
    stand(-s * 4.2, COURT_EDGE.z * s - s * 0.7, judge, 1.74, true);
    stand(-COURT_EDGE.x + 0.9, s * 16.8, kid, 1.55, false);
    stand(COURT_EDGE.x - 0.9, s * 16.8, kid, 1.55, false);
    const at = vec3(postX(s), 0, s * 0.7);
    join({ at, facing: (-s * Math.PI) / 2, still: 'kneel' }, kid, 1.5, false);
  }
  return people;
}

/** 審判やボールパーソンなど、動かない人 */
function drawStandingPerson(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  at: Vec3,
  shirt: string,
  height: number,
  seated = false,
): void {
  const foot = camera.project(at);
  const head = camera.project(vec3(at.x, at.y + height, at.z));
  if (!foot || !head) return;
  const h = foot.y - head.y;
  const x = foot.x;
  if (!seated) {
    ctx.fillStyle = 'rgba(8, 15, 30, 0.28)';
    ctx.beginPath();
    ctx.ellipse(x + h * 0.06, foot.y, h * 0.16, h * 0.04, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e7e0d2';
    ctx.fillRect(x - h * 0.085, foot.y - h * 0.47, h * 0.07, h * 0.47);
    ctx.fillRect(x + h * 0.015, foot.y - h * 0.47, h * 0.07, h * 0.47);
  }
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.roundRect(x - h * 0.125, foot.y - h * 0.83, h * 0.25, h * 0.42, h * 0.05);
  ctx.fill();
  ctx.fillStyle = '#d9a983';
  ctx.beginPath();
  ctx.arc(x, foot.y - h * 0.92, h * 0.072, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shade(shirt, -0.2);
  ctx.beginPath();
  ctx.arc(x, foot.y - h * 0.935, h * 0.078, Math.PI, 0);
  ctx.fill();
}
