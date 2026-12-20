import type { Look } from '../../game/characters';
import { add, sub, vec3, type Vec3 } from '../../world/vec3';
import type { Camera } from '../camera';
import { skeleton, stillPose, type Skeleton, type Still } from '../rig';
import { HumanRenderer, MAX_FIGURES, type Figure, type Sprite } from './human-renderer';

/** コートのまわりにいる、動かない人 */
export interface Official {
  at: Vec3;
  /** 向き（ラジアン）。0 が奥（+z）、正が右（+x） */
  facing: number;
  still: Still;
  look: Look;
}

interface Cached {
  canvas: HTMLCanvasElement;
  body: Sprite | null;
  shadow: Sprite | null;
  /** 描いたときの足元の位置と大きさ */
  x: number;
  y: number;
  scale: number;
  eye: Vec3;
  density: number;
}

/** カメラがこれ以上動いたら描き直す（m） */
const REDRAW = 0.7;
const SHADOW_ALPHA = 0.36;

/** 骨格を、足元を中心に水平に回す */
function turned(k: Skeleton, at: Vec3, angle: number): Skeleton {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dir = (p: Vec3): Vec3 => vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  const pos = (p: Vec3): Vec3 => add(at, dir(sub(p, at)));
  const limb = (l: Skeleton['leftArm']): Skeleton['leftArm'] => ({
    root: pos(l.root),
    joint: pos(l.joint),
    tip: pos(l.tip),
  });
  return {
    head: pos(k.head),
    face: dir(k.face),
    neck: pos(k.neck),
    leftShoulder: pos(k.leftShoulder),
    rightShoulder: pos(k.rightShoulder),
    leftHip: pos(k.leftHip),
    rightHip: pos(k.rightHip),
    leftArm: limb(k.leftArm),
    rightArm: limb(k.rightArm),
    leftLeg: limb(k.leftLeg),
    rightLeg: limb(k.rightLeg),
    hand: pos(k.hand),
    racketDir: dir(k.racketDir),
    racketFace: dir(k.racketFace),
    freeHand: pos(k.freeHand),
    footForward: dir(k.footForward),
    mirror: k.mirror,
  };
}

/** 審判やボールパーソンを描く。動かないので、1 度描いた絵を使い回す */
export class Officials {
  private readonly people: readonly Official[];
  private readonly figures: Figure[];
  private readonly cache: (Cached | null)[];

  constructor(people: readonly Official[]) {
    this.people = people;
    this.cache = people.map(() => null);
    this.figures = people.map((p) => {
      const size = p.look.height / 1.8;
      const body = {
        pos: p.at,
        vel: vec3(0, 0, 0),
        end: 'near' as const,
        side: 'right' as const,
        handedness: 'right' as const,
      };
      return {
        skeleton: turned(skeleton(stillPose(p.still), body, size, p.at), p.at, p.facing),
        look: p.look,
        size,
        holdsBall: false,
        armed: false,
        tail: { back: 0.1, side: 0 },
        blink: 0,
      };
    });
  }

  /** i 番目の人。3D を使えないときは null */
  drawable(camera: Camera, i: number): ((ctx: CanvasRenderingContext2D) => void) | null {
    const c = this.cache[i];
    const p = camera.project(this.people[i]!.at);
    if (!c || !p) return null;
    const k = p.scale / c.scale;
    return (ctx) => {
      for (const part of ['shadow', 'body'] as const) {
        const s = c[part];
        if (!s) continue;
        ctx.globalAlpha = part === 'shadow' ? SHADOW_ALPHA : 1;
        ctx.drawImage(
          c.canvas,
          s.sx,
          s.sy,
          s.sw,
          s.sh,
          p.x + (s.x - c.x) * k,
          p.y + (s.y - c.y) * k,
          s.w * k,
          s.h * k,
        );
      }
      ctx.globalAlpha = 1;
    };
  }

  /** 見る向きが変わった人の絵を描き直す。density は論理 px あたりの実ピクセル数 */
  refresh(camera: Camera, visible: readonly number[], density: number): void {
    const renderer = HumanRenderer.get();
    if (!renderer) {
      this.cache.fill(null);
      return;
    }
    const { eye } = camera;
    const stale = visible.filter((i) => {
      const c = this.cache[i];
      if (!c || c.density !== density) return true;
      return Math.hypot(eye.x - c.eye.x, eye.y - c.eye.y, eye.z - c.eye.z) > REDRAW;
    });
    for (let n = 0; n < stale.length; n += MAX_FIGURES) {
      const group = stale.slice(n, n + MAX_FIGURES);
      const sprites = renderer.render(
        camera,
        group.map((i) => this.figures[i]!),
        density,
        false,
      );
      group.forEach((i, j) => {
        this.cache[i] = keep(renderer.canvas, sprites[j]!, camera, this.people[i]!.at, density);
      });
    }
  }
}

/** 作業用キャンバスから、1 人分の絵を写し取る */
function keep(
  source: HTMLCanvasElement,
  { body, shadow }: { body: Sprite | null; shadow: Sprite | null },
  camera: Camera,
  at: Vec3,
  density: number,
): Cached | null {
  const p = camera.project(at);
  if (!p) return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(body?.sw ?? 1, shadow?.sw ?? 1);
  canvas.height = (body?.sh ?? 0) + (shadow?.sh ?? 0) + 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const copy = (s: Sprite | null, y: number): Sprite | null => {
    if (!s) return null;
    ctx.drawImage(source, s.sx, s.sy, s.sw, s.sh, 0, y, s.sw, s.sh);
    return { ...s, sx: 0, sy: y };
  };
  return {
    canvas,
    body: copy(body, 0),
    shadow: copy(shadow, (body?.sh ?? 0) + 1),
    x: p.x,
    y: p.y,
    scale: p.scale,
    eye: { ...camera.eye },
    density,
  };
}
