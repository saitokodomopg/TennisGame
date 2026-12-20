import type { Point, Sdf } from './sdf';

export interface Surface {
  /** x, y, z の並び */
  positions: number[];
  normals: number[];
  /** くぼみの暗さ（1 = 開けている、0 = ふさがっている） */
  open: number[];
  indices: number[];
}

const EPS = 0.0015;
/** まとめて判定する区画の一辺（ます） */
const BLOCK = 5;

/**
 * 距離関数の表面を、なめらかな三角形の網にする（Surface Nets 法）。
 * 表面が通る格子のます 1 つにつき頂点を 1 つ置き、となり同士をつなぐ。
 */
export function surfaceOf(f: Sdf, min: Point, max: Point, step: number): Surface {
  return finish(surfaceSteps(f, min, max, step));
}

/** 区切りで中断できる計算。画面を止めずに少しずつ進めるために使う */
export type Steps<T> = Generator<undefined, T, undefined>;

/** 最後まで一気に進める */
export function finish<T>(steps: Steps<T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

export function* surfaceSteps(f: Sdf, min: Point, max: Point, step: number): Steps<Surface> {
  const nx = Math.ceil((max[0] - min[0]) / step) + 1;
  const ny = Math.ceil((max[1] - min[1]) / step) + 1;
  const nz = Math.ceil((max[2] - min[2]) / step) + 1;
  const values = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number): number => i + nx * (j + ny * k);
  // 表面から遠い区画は、中心の値だけで内か外かを決めて計算を省く
  const far = BLOCK * step * 0.87 * 1.7;
  for (let k0 = 0; k0 < nz; k0 += BLOCK) {
    yield;
    for (let j0 = 0; j0 < ny; j0 += BLOCK) {
      for (let i0 = 0; i0 < nx; i0 += BLOCK) {
        const half = (BLOCK - 1) / 2;
        const middle = f(
          min[0] + (i0 + half) * step,
          min[1] + (j0 + half) * step,
          min[2] + (k0 + half) * step,
        );
        const skip = Math.abs(middle) > far;
        for (let k = k0; k < Math.min(k0 + BLOCK, nz); k++) {
          for (let j = j0; j < Math.min(j0 + BLOCK, ny); j++) {
            for (let i = i0; i < Math.min(i0 + BLOCK, nx); i++) {
              values[at(i, j, k)] = skip
                ? middle
                : f(min[0] + i * step, min[1] + j * step, min[2] + k * step);
            }
          }
        }
      }
    }
  }

  const out: Surface = { positions: [], normals: [], open: [], indices: [] };
  const cells = new Int32Array(nx * ny * nz).fill(-1);
  for (let k = 0; k < nz - 1; k++) {
    yield;
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          if (values[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]! < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        // 符号が変わる辺の交点を平均する
        let x = 0;
        let y = 0;
        let z = 0;
        let n = 0;
        for (let c = 0; c < 8; c++) {
          for (const axis of [1, 2, 4]) {
            if (c & axis) continue;
            const d = c | axis;
            const a = values[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!;
            const b = values[at(i + (d & 1), j + ((d >> 1) & 1), k + (d >> 2))]!;
            if (a < 0 === b < 0) continue;
            const t = a / (a - b);
            x += (c & 1) + (axis === 1 ? t : 0);
            y += ((c >> 1) & 1) + (axis === 2 ? t : 0);
            z += (c >> 2) + (axis === 4 ? t : 0);
            n++;
          }
        }
        cells[at(i, j, k)] = out.open.length;
        pushVertex(
          out,
          f,
          min[0] + (i + x / n) * step,
          min[1] + (j + y / n) * step,
          min[2] + (k + z / n) * step,
          step,
        );
      }
    }
  }

  const quad = (a: number, b: number, c: number, d: number): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    out.indices.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const s = values[at(i, j, k)]! < 0;
        const cell = (di: number, dj: number, dk: number): number =>
          cells[at(i - di, j - dj, k - dk)]!;
        if (s !== values[at(i + 1, j, k)]! < 0)
          quad(cell(0, 0, 0), cell(0, 1, 0), cell(0, 1, 1), cell(0, 0, 1));
        if (s !== values[at(i, j + 1, k)]! < 0)
          quad(cell(0, 0, 0), cell(1, 0, 0), cell(1, 0, 1), cell(0, 0, 1));
        if (s !== values[at(i, j, k + 1)]! < 0)
          quad(cell(0, 0, 0), cell(1, 0, 0), cell(1, 1, 0), cell(0, 1, 0));
      }
    }
  }
  return out;
}

/** 頂点を表面へ寄せ、向きとくぼみ具合を求めて加える */
function pushVertex(out: Surface, f: Sdf, x: number, y: number, z: number, step: number): void {
  let gx = 0;
  let gy = 0;
  let gz = 0;
  const gradient = (): void => {
    gx = f(x + EPS, y, z) - f(x - EPS, y, z);
    gy = f(x, y + EPS, z) - f(x, y - EPS, z);
    gz = f(x, y, z + EPS) - f(x, y, z - EPS);
    const len = Math.hypot(gx, gy, gz) || 1;
    gx /= len;
    gy /= len;
    gz /= len;
  };
  gradient();
  const d = Math.max(-step * 0.5, Math.min(step * 0.5, f(x, y, z)));
  x -= gx * d;
  y -= gy * d;
  z -= gz * d;
  gradient();
  let closed = 0;
  for (const h of [0.012, 0.03, 0.06]) {
    closed += Math.max(0, 1 - f(x + gx * h, y + gy * h, z + gz * h) / h) / 3;
  }
  out.positions.push(x, y, z);
  out.normals.push(gx, gy, gz);
  out.open.push(Math.max(0, 1 - closed));
}
