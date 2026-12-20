import { clamp01, mix } from '../../game/math';

/** 点から表面までの、おおよその符号つき距離（内側が負）。単位は m */
export type Sdf = (x: number, y: number, z: number) => number;

export type Point = readonly [number, number, number];

/** 2 つの形を、境目をなめらかにしてつなぐ。k はなめらかにする幅（m） */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** a のうち b の内側だけを残す。切り口の角を丸めて、ぎざぎざを防ぐ */
export const clip = (a: number, b: number, k: number): number => -smin(-a, -b, k);

/** a から b の形を、なめらかにくり抜く */
export const carve = (a: number, b: number, k: number): number => -smin(-a, b, k);

export function ellipsoid(
  x: number,
  y: number,
  z: number,
  c: Point,
  rx: number,
  ry: number,
  rz: number,
): number {
  const px = (x - c[0]) / rx;
  const py = (y - c[1]) / ry;
  const pz = (z - c[2]) / rz;
  const k0 = Math.sqrt(px * px + py * py + pz * pz);
  const gx = px / rx;
  const gy = py / ry;
  const gz = pz / rz;
  const k1 = Math.sqrt(gx * gx + gy * gy + gz * gz);
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

/** 両端の太さが違う、丸い棒 */
export function cone(
  x: number,
  y: number,
  z: number,
  a: Point,
  b: Point,
  ra: number,
  rb: number,
): number {
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const bz = b[2] - a[2];
  const px = x - a[0];
  const py = y - a[1];
  const pz = z - a[2];
  const t = clamp01((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - mix(ra, rb, t);
}

/** 角の丸い箱 */
export function box(
  x: number,
  y: number,
  z: number,
  c: Point,
  hx: number,
  hy: number,
  hz: number,
  r: number,
): number {
  const qx = Math.abs(x - c[0]) - hx + r;
  const qy = Math.abs(y - c[1]) - hy + r;
  const qz = Math.abs(z - c[2]) - hz + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
    Math.min(Math.max(qx, qy, qz), 0) -
    r
  );
}

/** 点列を通るなめらかな曲線。[位置, 値] を位置の小さい順に並べる */
export function curve(points: readonly (readonly [number, number])[]): (at: number) => number {
  return (at) => {
    const first = points[0]!;
    if (at <= first[0]) return first[1];
    for (let i = 1; i < points.length; i++) {
      const b = points[i]!;
      if (at > b[0]) continue;
      const a = points[i - 1]!;
      const t = (at - a[0]) / (b[0] - a[0]);
      return mix(a[1], b[1], t * t * (3 - 2 * t));
    }
    return points[points.length - 1]![1];
  };
}
