import type { HairStyle, Headwear } from '../../game/characters';
import { mix, smoothstep } from '../../game/math';
import { box, carve, clip, cone, curve, ellipsoid, smin, type Point, type Sdf } from './sdf';
import { finish, surfaceSteps, type Steps, type Surface } from './surface';

/**
 * 選手の体の形。身長 1.8m、腕を斜め下へ開いた基本姿勢で作る（x: 右、y: 高さ、z: 前）。
 * 手・足・ラケットは、それぞれの骨の位置を原点にする。
 */

export const Bone = {
  pelvis: 0,
  chest: 1,
  head: 2,
  upperR: 3,
  foreR: 4,
  handR: 5,
  upperL: 6,
  foreL: 7,
  handL: 8,
  thighR: 9,
  shinR: 10,
  footR: 11,
  thighL: 12,
  shinL: 13,
  footL: 14,
  racket: 15,
  tail: 16,
} as const;
export const BONE_COUNT = 17;

export const Material = {
  skin: 0,
  face: 1,
  hair: 2,
  shirt: 3,
  bottoms: 4,
  shoe: 5,
  sock: 6,
  headwear: 7,
  frame: 8,
  grip: 9,
  ball: 10,
  strings: 11,
  band: 12,
} as const;

/** 基本姿勢での関節の位置 */
export const HIP_Y = 0.93;
export const CHEST_Y = 1.41;
export const HEAD_Y = 1.672;
export const SHOULDER_X = 0.185;
export const HIP_X = 0.095;
export const KNEE_Y = 0.48;
export const ANKLE_Y = 0.03;
export const ELBOW = 0.3;
/** 腕の向き（右腕。左腕は x を反転する） */
export const ARM_DIR: Point = [0.82, -0.5724, 0];
/** 結んだ髪の付け根（頭の中心から） */
export const TAIL_AT: Point = [0, 0.045, -0.1];

export interface BodyShape {
  female: boolean;
  hair: HairStyle;
  headwear: Headwear;
}

type Weights = readonly (readonly [bone: number, weight: number])[];
type Binder = (x: number, y: number, z: number) => Weights;

export interface Mesh {
  positions: number[];
  normals: number[];
  /** 頂点ごとの [材質, くぼみの明るさ, 体格で太る割合] */
  traits: number[];
  /** 頂点ごとに 4 本の骨 */
  bones: number[];
  weights: number[];
  indices: number[];
}

/** 持ち方によって出し分ける部品の、索引の範囲 */
export type PartName =
  'body' | 'racket' | 'rightGrip' | 'rightOpen' | 'leftGrip' | 'leftOpen' | 'ball' | 'strings';
export interface BodyMesh extends Mesh {
  parts: Record<PartName, { start: number; count: number }>;
}

class MeshBuilder {
  readonly mesh: Mesh = {
    positions: [],
    normals: [],
    traits: [],
    bones: [],
    weights: [],
    indices: [],
  };

  add(
    s: Surface,
    material: number,
    bind: Binder,
    options: { girth?: number; mirror?: boolean; place?: (p: Point) => Point } = {},
  ): void {
    const { girth = 1, mirror = false, place } = options;
    const m = this.mesh;
    const base = m.positions.length / 3;
    const flip = mirror ? -1 : 1;
    for (let i = 0; i < s.open.length; i++) {
      let p: Point = [s.positions[i * 3]!, s.positions[i * 3 + 1]!, s.positions[i * 3 + 2]!];
      let n: Point = [s.normals[i * 3]!, s.normals[i * 3 + 1]!, s.normals[i * 3 + 2]!];
      if (place) {
        const o = place([0, 0, 0]);
        const q = place(n);
        n = [q[0] - o[0], q[1] - o[1], q[2] - o[2]];
        p = place(p);
      }
      const bound = bind(p[0], p[1], p[2]);
      m.positions.push(p[0] * flip, p[1], p[2]);
      m.normals.push(n[0] * flip, n[1], n[2]);
      m.traits.push(material, s.open[i]!, girth);
      for (let k = 0; k < 4; k++) {
        const w = bound[k];
        const bone = w ? w[0] : 0;
        m.bones.push(mirror ? mirrorBone(bone) : bone);
        m.weights.push(w ? w[1] : 0);
      }
    }
    for (const i of s.indices) m.indices.push(base + i);
  }
}

const MIRROR: Record<number, number> = {
  [Bone.upperR]: Bone.upperL,
  [Bone.foreR]: Bone.foreL,
  [Bone.handR]: Bone.handL,
  [Bone.handL]: Bone.handR,
  [Bone.thighR]: Bone.thighL,
  [Bone.shinR]: Bone.shinL,
  [Bone.footR]: Bone.footL,
};
const mirrorBone = (b: number): number => MIRROR[b] ?? b;

const rigid =
  (bone: number): Binder =>
  () => [[bone, 1]];

const blend = (a: number, b: number, t: number): Weights => [
  [a, 1 - t],
  [b, t],
];

// ---- 頭 ----

const skull = (x: number, y: number, z: number): number =>
  ellipsoid(x, y, z, [0, 0.026, -0.014], 0.076, 0.088, 0.097);

function headSdf(female: boolean): Sdf {
  const jaw = female ? 0.9 : 1;
  const noseOut = female ? 0.1 : 0.105;
  const brow = female ? 0.008 : 0.0115;
  return (px, y, z) => {
    const x = Math.abs(px);
    let d = skull(x, y, z);
    // あご・ほお・ひたいの骨格
    d = smin(d, ellipsoid(x, y, z, [0, -0.03, 0.026], 0.06 * jaw, 0.073, 0.062), 0.03);
    d = smin(d, cone(x, y, z, [0.05 * jaw, -0.05, 0], [0.012, -0.097, 0.058], 0.018, 0.016), 0.03);
    d = smin(d, ellipsoid(x, y, z, [0, -0.096, 0.062], 0.02 * jaw, 0.015, 0.017), 0.02);
    d = smin(d, ellipsoid(x, y, z, [0.044, -0.014, 0.052], 0.021, 0.017, 0.021), 0.025);
    d = smin(d, cone(x, y, z, [0.012, 0.026, 0.083], [0.046, 0.026, 0.06], brow, brow), 0.016);
    // 目のくぼみと眼球
    d = carve(d, ellipsoid(x, y, z, [0.031, 0.006, 0.097], 0.019, 0.013, 0.018), 0.016);
    d = smin(d, ellipsoid(x, y, z, [0.031, 0.005, 0.07], 0.0145, 0.0135, 0.0145), 0.003);
    // 鼻
    d = smin(d, cone(x, y, z, [0, 0.016, 0.084], [0, -0.028, noseOut], 0.0065, 0.0095), 0.014);
    d = smin(d, ellipsoid(x, y, z, [0.0105, -0.031, 0.091], 0.0075, 0.007, 0.009), 0.007);
    // 唇
    d = smin(d, ellipsoid(x, y, z, [0, -0.0535, 0.083], 0.023, 0.0055, 0.0085), 0.007);
    d = smin(d, ellipsoid(x, y, z, [0, -0.064, 0.081], 0.019, 0.0065, 0.0085), 0.006);
    // 耳
    const ear = carve(
      ellipsoid(x, y, z, [0.079, -0.004, -0.008], 0.0095, 0.031, 0.019),
      ellipsoid(x, y, z, [0.09, 0, -0.005], 0.009, 0.019, 0.011),
      0.006,
    );
    d = smin(d, ear, 0.008);
    // 首と、肩へつながる筋
    const neck = female ? 0.045 : 0.054;
    d = smin(d, cone(x, y, z, [0, -0.06, -0.018], [0, -0.22, -0.022], neck, neck + 0.004), 0.03);
    d = smin(d, cone(x, y, z, [0.02, -0.15, -0.034], [0.07, -0.26, -0.03], 0.03, 0.02), 0.04);
    d = smin(d, cone(x, y, z, [0.048, -0.055, -0.02], [0.012, -0.215, 0.026], 0.011, 0.01), 0.018);
    return d;
  };
}

/** 生えぎわ：この高さより上が髪になる */
const hairline = curve([
  [-0.1, -0.075],
  [-0.055, -0.066],
  [-0.026, -0.03],
  [-0.013, 0.02],
  [0.0, -0.006],
  [0.012, 0.008],
  [0.03, 0.046],
  [0.05, 0.064],
  [0.075, 0.07],
  [0.1, 0.072],
]);

/** ヘッドバンドやサンバイザーが頭から浮く厚み */
const wearThickness = (female: boolean): number => (female ? 0.015 : 0.018);

/** ヘッドバンドの中心線からの高さ */
const bandLevel = (y: number, z: number): number => Math.abs(y - 0.052 + z * 0.12);

function hairSdf(shape: BodyShape): Sdf {
  const { hair, headwear } = shape;
  const thick = {
    short: 0.014,
    ponytail: 0.011,
    bun: 0.01,
    curly: 0.034,
    long: 0.018,
    buzz: 0.006,
  }[hair];
  const squeezed = headwear === 'cap' ? Math.min(thick, 0.009) : thick;
  /** 前髪を立たせた短髪。帽子の下ではつぶれる */
  const tousled = hair === 'short' && headwear !== 'cap';
  /** 髪はバンドの下で押さえられる */
  const pressed = headwear === 'band' || headwear === 'visor';
  const pressedTo = wearThickness(shape.female) - 0.006;
  return (x, y, z) => {
    const ax = Math.abs(x);
    // 毛束の凹凸。つむじから放射状に流す
    const around = Math.atan2(x, z + 0.04);
    // 毛が集まるつむじでは凹凸を消す
    const crown = smoothstep(0.02, 0.06, Math.hypot(x, z + 0.04));
    const lock =
      hair === 'curly'
        ? 0.006 * Math.sin(x * 190 + y * 60) * Math.sin(y * 170 + 1) * Math.sin(z * 180 + y * 40)
        : hair === 'buzz'
          ? 0
          : crown *
            (0.0018 * Math.sin(around * 17 + y * 46) +
              0.0012 * Math.sin(around * 31 - y * 70) +
              (tousled ? 0.0035 * Math.sin(around * 7 + y * 30) * smoothstep(0, 0.08, y) : 0));
    const front = tousled ? 0.011 * smoothstep(0.01, 0.085, z) * smoothstep(0.05, 0.1, y) : 0;
    let d = skull(x, y - 0.002, z) - squeezed - front - lock;
    d = smin(d, ellipsoid(x, y, z, [0, -0.03, -0.045], 0.064, 0.055, 0.055) - squeezed * 0.5, 0.03);
    const cut = hairline(z) - y + 0.0022 * Math.sin(around * 23) + 0.0016 * Math.sin(around * 41);
    d = -smin(-d, -cut * 0.75, 0.008);
    if (hair === 'long') {
      const fall = ellipsoid(x, y, z, [0, -0.07, -0.062], 0.078, 0.12, 0.042) - lock * 2;
      d = smin(d, Math.max(fall, z - 0.004 - 0.1 * Math.max(0, 0.07 - ax)), 0.025);
    }
    if (hair === 'bun') {
      d = smin(d, ellipsoid(x, y, z, [0, 0.088, -0.098], 0.038, 0.036, 0.036) - lock, 0.012);
    }
    if (pressed) {
      const loose = 1.3 * Math.max(0, bandLevel(y, z) - 0.018);
      d = Math.max(d, skull(x, y, z) - pressedTo - loose);
    }
    return d;
  };
}

/** 結んだ髪（TAIL_AT を原点にする） */
const tailSdf: Sdf = (x, y, z) => {
  const strand = 0.002 * Math.sin(Math.atan2(x, z + 0.04) * 7 + y * 50);
  let d = cone(x, y, z, [0, 0, 0], [0, 0.004, -0.045], 0.017, 0.022);
  d = smin(d, cone(x, y, z, [0, 0.004, -0.045], [0, -0.1, -0.075], 0.024, 0.029), 0.02);
  d = smin(d, cone(x, y, z, [0, -0.1, -0.075], [0, -0.24, -0.052], 0.028, 0.006), 0.02);
  return d - strand;
};

function headwearSdf(kind: Headwear, female: boolean): Sdf | null {
  if (kind === 'none') return null;
  const out = wearThickness(female);
  const band = (x: number, y: number, z: number): number => {
    return clip(skull(x, y, z) - out, bandLevel(y, z) - 0.018, 0.006);
  };
  if (kind === 'band') return band;
  // つば：前へ張り出し、左右が少し下がる
  const brim = (x: number, y: number, z: number): number => {
    const sheet = Math.abs(y - 0.05 + x * x * 3.2 + (z - 0.08) * 0.2) - 0.006;
    const outline = Math.hypot(x / 0.082, (z - 0.075) / 0.102) - 1;
    return Math.max(clip(sheet, outline * 0.08, 0.006), 0.06 - z);
  };
  if (kind === 'visor') return (x, y, z) => smin(band(x, y, z), brim(x, y, z), 0.006);
  return (x, y, z) => {
    const dome = Math.max(skull(x, y - 0.004, z) - out - 0.004, 0.036 - y - z * 0.05);
    return smin(dome, brim(x, y, z), 0.008);
  };
}

// ---- 胴と服 ----

/** 高さごとの半幅・半奥行き・前後の中心を決めた、だ円の筒 */
function tube(
  width: (y: number) => number,
  depth: (y: number) => number,
  center: (y: number) => number,
): Sdf {
  return (x, y, z) => {
    const w = width(y);
    const d = depth(y);
    const u = Math.abs(x) / w;
    const v = Math.abs(z - center(y)) / d;
    // だ円より少し角ばった断面
    return (Math.pow(Math.pow(u, 2.3) + Math.pow(v, 2.3), 1 / 2.3) - 1) * Math.min(w, d);
  };
}

const shoulder: Point = [SHOULDER_X, CHEST_Y, 0];
const alongArm = (x: number, y: number): number =>
  (Math.abs(x) - SHOULDER_X) * ARM_DIR[0] + (y - CHEST_Y) * ARM_DIR[1];
const armPoint = (t: number): Point => [SHOULDER_X + ARM_DIR[0] * t, CHEST_Y + ARM_DIR[1] * t, 0];

function shirtSdf(female: boolean): Sdf {
  const width = female
    ? curve([
        [0.9, 0.126],
        [1.0, 0.126],
        [1.1, 0.12],
        [1.22, 0.137],
        [1.33, 0.15],
        [1.42, 0.128],
        [1.5, 0.062],
      ])
    : curve([
        [0.88, 0.186],
        [1.0, 0.172],
        [1.1, 0.16],
        [1.24, 0.178],
        [1.34, 0.186],
        [1.43, 0.148],
        [1.5, 0.07],
      ]);
  const depth = female
    ? curve([
        [0.9, 0.09],
        [1.08, 0.09],
        [1.25, 0.112],
        [1.36, 0.102],
        [1.5, 0.062],
      ])
    : curve([
        [0.88, 0.142],
        [1.02, 0.12],
        [1.28, 0.127],
        [1.4, 0.104],
        [1.51, 0.066],
      ]);
  const center = curve([
    [0.9, -0.006],
    [1.08, 0.006],
    [1.28, 0.008],
    [1.45, -0.014],
  ]);
  const trunk = tube(width, depth, center);
  const hem = female ? 0.96 : 0.895;
  const sleeve = female ? 0.075 : 0.185;
  const tip = armPoint(sleeve);
  const r0 = female ? 0.047 : 0.056;
  const r1 = female ? 0.052 : 0.07;
  return (x, y, z) => {
    const ax = Math.abs(x);
    let d = trunk(ax, y, z);
    if (!female) {
      // 胸板と肩甲骨
      d = smin(d, ellipsoid(ax, y, z, [0.075, 1.31, 0.092], 0.082, 0.062, 0.042), 0.05);
      d = smin(d, ellipsoid(ax, y, z, [0.09, 1.33, -0.088], 0.075, 0.085, 0.034), 0.05);
    } else {
      d = smin(d, ellipsoid(ax, y, z, [0.05, 1.285, 0.082], 0.07, 0.056, 0.046), 0.06);
    }
    // 肩から首へのなだらかな線
    d = smin(d, cone(ax, y, z, [0.03, 1.48, -0.028], [0.14, 1.415, -0.012], 0.04, 0.043), 0.06);
    let arm = cone(ax, y, z, shoulder, tip, r0, r1);
    arm = clip(arm, alongArm(ax, y) - sleeve, 0.012);
    d = smin(d, arm, 0.055);
    // 動きでできる大きなしわ
    const loose = female ? 0.35 : 1;
    const waist = smoothstep(1.28, 0.98, y) * loose;
    d +=
      0.0016 * waist * Math.sin(y * 75 + x * 34 + z * 12) +
      0.0012 * loose * Math.sin((y + x * 0.8) * 62 + z * 46);
    // 裾と襟ぐり
    d = clip(d, hem - y, 0.012);
    return clip(d, y - 1.487 + 0.24 * z, 0.008);
  };
}

function collarSdf(female: boolean): Sdf {
  const r = female ? 0.062 : 0.066;
  const h = female ? 0.004 : 0.013;
  return (x, y, z) => {
    const level = 1.49 - 0.24 * z + (female ? 0 : 0.008);
    // 首の後ろは筋肉で太いので、そのぶん外を回す
    const nape = 0.013 * smoothstep(0, -0.06, z + 0.016);
    const radial = Math.hypot(x, z + 0.016) - r - nape - (1.49 - y) * 0.35;
    return (
      Math.hypot(Math.max(Math.abs(radial) - 0.003, 0), Math.max(Math.abs(y - level) - h, 0)) -
      0.004
    );
  };
}

const bindShirt: Binder = (x, y) => {
  // 腕の中心線から離れた、わき腹の布は腕についていかない
  const off = Math.abs((Math.abs(x) - SHOULDER_X) * ARM_DIR[1] - (y - CHEST_Y) * ARM_DIR[0]);
  const arm =
    smoothstep(0.08, 0.17, Math.abs(x)) *
    smoothstep(-0.05, 0.1, alongArm(x, y)) *
    smoothstep(0.15, 0.075, off);
  const chest = smoothstep(0.98, 1.3, y);
  const side = x > 0 ? Bone.upperR : Bone.upperL;
  return [
    [side, arm],
    [Bone.chest, chest * (1 - arm)],
    [Bone.pelvis, (1 - chest) * (1 - arm)],
  ];
};

function shortsSdf(hem: number, loose: number): Sdf {
  const hips = tube(
    curve([
      [0.78, 0.168],
      [0.9, 0.163],
      [1.0, 0.142],
    ]),
    curve([
      [0.78, 0.112],
      [0.9, 0.114],
      [1.0, 0.098],
    ]),
    () => -0.008,
  );
  return (x, y, z) => {
    const ax = Math.abs(x);
    const trunk = Math.max(hips(ax, y, z), y - 0.985, 0.8 - y);
    const leg = clip(
      cone(ax, y, z, [0.088, 0.87, 0], [0.104, hem, 0.004], 0.086 + loose * 0.4, 0.074 + loose),
      hem - y,
      0.012,
    );
    let d = smin(trunk, leg, 0.045);
    d = smin(d, ellipsoid(ax, y, z, [0.07, 0.85, -0.07], 0.08, 0.075, 0.056), 0.04);
    return d + loose * 0.1 * Math.sin(y * 64 + ax * 52 + z * 22) * smoothstep(0.95, 0.7, y);
  };
}

const bindShorts: Binder = (x, y) => {
  const thigh = smoothstep(0.91, 0.74, y);
  const right = smoothstep(-0.03, 0.03, x);
  return [
    [Bone.pelvis, 1 - thigh],
    [Bone.thighR, thigh * right],
    [Bone.thighL, thigh * (1 - right)],
  ];
};

const SKIRT_HEM = 0.665;
const skirtSdf: Sdf = (x, y, z) => {
  const t = smoothstep(1.0, SKIRT_HEM, y);
  const pleat = 1 + 0.035 * t * Math.sin(Math.atan2(x, z) * 15);
  const w = mix(0.142, 0.222, t) * pleat;
  const d = mix(0.106, 0.19, t) * pleat;
  const shell = (Math.hypot(x / w, (z + 0.004) / d) - 1) * Math.min(w, d);
  return clip(Math.max(shell, y - 1.0), SKIRT_HEM - y, 0.008);
};

const bindSkirt: Binder = (x, y) => {
  const thigh = 0.9 * smoothstep(0.95, 0.74, y);
  const right = smoothstep(-0.13, 0.13, x);
  return [
    [Bone.pelvis, 1 - thigh],
    [Bone.thighR, thigh * right],
    [Bone.thighL, thigh * (1 - right)],
  ];
};

// ---- 手足 ----

/** 腕（肩を原点、ひじが y = -0.3、手首が y = -0.55 の向き） */
function armSdf(female: boolean): Sdf {
  const k = female ? 0.84 : 1;
  return (x, y, z) => {
    let d = cone(x, y, z, [0, 0.01, 0], [0, -0.29, 0], 0.046 * k, 0.034 * k);
    d = smin(d, ellipsoid(x, y, z, [0, -0.04, 0], 0.052 * k, 0.085, 0.055 * k), 0.04);
    d = smin(d, ellipsoid(x, y, z, [0, -0.17, 0.016], 0.034 * k, 0.085, 0.032 * k), 0.03);
    d = smin(d, ellipsoid(x, y, z, [0, -0.15, -0.02], 0.032 * k, 0.09, 0.028 * k), 0.03);
    d = smin(d, cone(x, y, z, [0, -0.29, 0], [0, -0.555, 0], 0.033 * k, 0.0235 * k), 0.02);
    d = smin(d, ellipsoid(x, y, z, [0.008, -0.365, 0.006], 0.038 * k, 0.085, 0.034 * k), 0.03);
    // 袖に隠れる部分は作らない（動いたときに服を突き抜けるため）
    return Math.max(d, y + (female ? 0.035 : 0.12));
  };
}

/** 脚（腰の関節から足首まで。右脚、体の座標） */
function legSdf(female: boolean): Sdf {
  const k = female ? 0.9 : 1;
  return (x, y, z) => {
    const u = x - HIP_X;
    let d = cone(u, y, z, [0, 0.9, 0], [0, 0.5, 0.004], 0.076 * k, 0.048 * k);
    d = smin(d, ellipsoid(u, y, z, [0.012, 0.69, 0.026], 0.052 * k, 0.16, 0.048 * k), 0.04);
    d = smin(d, ellipsoid(u, y, z, [0, 0.68, -0.028], 0.05 * k, 0.15, 0.044 * k), 0.04);
    d = smin(d, ellipsoid(u, y, z, [-0.016, 0.545, 0.03], 0.026 * k, 0.04, 0.024 * k), 0.025);
    // ひざの皿
    d = smin(d, ellipsoid(u, y, z, [0, 0.478, 0.03], 0.031 * k, 0.036, 0.022), 0.018);
    d = smin(d, cone(u, y, z, [0, 0.46, 0], [0, 0.04, -0.008], 0.044 * k, 0.03 * k), 0.03);
    // ふくらはぎ
    d = smin(d, ellipsoid(u, y, z, [-0.014, 0.345, -0.026], 0.036 * k, 0.095, 0.037 * k), 0.028);
    d = smin(d, ellipsoid(u, y, z, [0.017, 0.355, -0.022], 0.032 * k, 0.085, 0.033 * k), 0.028);
    d = smin(d, cone(u, y, z, [0, 0.43, 0.026], [0, 0.12, 0.012], 0.012, 0.012), 0.025);
    return Math.max(d, y - (female ? 0.757 : 0.68), (female ? 0.1 : 0.165) - y);
  };
}

const bindLeg: Binder = (_x, y) => {
  if (y < 0.2) return blend(Bone.shinR, Bone.footR, smoothstep(0.1, 0.02, y));
  return blend(Bone.thighR, Bone.shinR, smoothstep(KNEE_Y + 0.055, KNEE_Y - 0.055, y));
};

const sockSdf =
  (female: boolean): Sdf =>
  (x, y, z) => {
    const u = x - HIP_X;
    const top = female ? 0.13 : 0.2;
    const rib = 0.0012 * Math.sin(y * 420);
    const leg = cone(u, y, z, [0, 0.24, -0.014], [0, 0.04, -0.008], female ? 0.046 : 0.051, 0.037);
    return Math.max(clip(leg - rib, y - top, 0.012), 0.02 - y);
  };

/** くつ（足首の関節を原点、底が y = -0.05） */
const shoeSdf: Sdf = (x, y, z) => {
  const inner = x + 0.006 * smoothstep(0, 0.15, z);
  let d = ellipsoid(inner, y, z, [0, -0.018, 0.128], 0.046, 0.032, 0.07);
  d = smin(d, ellipsoid(inner, y, z, [0, -0.004, 0.055], 0.042, 0.047, 0.085), 0.03);
  d = smin(d, ellipsoid(inner, y, z, [0, 0.0, -0.028], 0.039, 0.058, 0.05), 0.03);
  d = smin(d, cone(inner, y, z, [0, 0.02, -0.01], [0, 0.056, -0.012], 0.042, 0.041), 0.02);
  d = Math.max(d, y - 0.052 - 0.25 * Math.max(0, -z - 0.02));
  // 靴底：土踏まずが細く、つま先とかかとが広い
  const t = smoothstep(-0.07, 0.19, z);
  const half = 0.037 + 0.012 * Math.sin(t * Math.PI * 0.85 + 0.35);
  const sole = Math.max(
    Math.hypot(Math.max(Math.abs(inner) - half + 0.02, 0), Math.max(Math.abs(z - 0.06) - 0.12, 0)) -
      0.02,
    Math.abs(y + 0.036) - 0.0135,
  );
  return smin(d, sole, 0.004);
};

/** ラケットを握る手。y が柄の向き、z が手首と反対の向き */
const gripSdf: Sdf = (x, y, z) => {
  let d = box(x, y, z, [0, -0.004, -0.024], 0.028, 0.042, 0.018, 0.014);
  d = smin(d, cone(x, y, z, [0, -0.012, -0.03], [0, -0.016, -0.075], 0.026, 0.024), 0.02);
  for (let i = 0; i < 4; i++) {
    const at = 0.03 - i * 0.0205;
    const r = i === 3 ? 0.0082 : 0.0096;
    // 柄に巻きついた指
    const ring = Math.hypot(Math.hypot(x / 1.08, z) - 0.026, y - at - z * 0.12) - r;
    const finger = Math.max(ring, -z - 0.022 + (x < 0 ? 0.03 : 0));
    d = smin(d, finger, 0.005);
  }
  d = smin(d, cone(x, y, z, [-0.026, 0.012, -0.018], [-0.014, 0.046, 0.022], 0.012, 0.0095), 0.008);
  return d;
};

/** 力を抜いた手。指先が -y、手のひらが +z */
const openHandSdf: Sdf = (x, y, z) => {
  let d = box(x, y, z, [0, -0.002, 0], 0.037, 0.043, 0.0135, 0.013);
  d = smin(d, cone(x, y, z, [0, 0.03, 0], [0, 0.065, 0], 0.024, 0.023), 0.02);
  const lengths = [0.06, 0.072, 0.068, 0.05];
  for (let i = 0; i < 4; i++) {
    const fx = 0.0275 - i * 0.0182;
    const len = lengths[i]!;
    const mid: Point = [fx * 1.06, -0.04 - len * 0.52, 0.007];
    d = smin(d, cone(x, y, z, [fx, -0.038, 0], mid, 0.0095, 0.0085), 0.006);
    const end: Point = [fx * 1.04, -0.04 - len * 0.92, 0.026];
    d = smin(d, cone(x, y, z, mid, end, 0.0085, 0.007), 0.004);
  }
  d = smin(d, cone(x, y, z, [0.026, 0.016, 0.005], [0.052, -0.02, 0.018], 0.0125, 0.0105), 0.012);
  d = smin(d, cone(x, y, z, [0.052, -0.02, 0.018], [0.053, -0.046, 0.026], 0.01, 0.008), 0.005);
  return d;
};

/** 腕の座標（肩が原点、下向き）を、基本姿勢の位置へ置く */
const placeArm = ([x, y, z]: Point): Point => {
  const [dx, dy] = ARM_DIR;
  return [SHOULDER_X - dy * x - dx * y, CHEST_Y + dx * x - dy * y, z];
};

// ---- ラケット（握りの中心が原点、y が先端の向き、z が面の向き） ----

export const RACKET = { center: 0.52, halfLength: 0.17, halfWidth: 0.13 } as const;

/** 太さのある線 */
function pipe(points: readonly Point[], rx: number, rz: number, closed: boolean): Surface {
  const out: Surface = { positions: [], normals: [], open: [], indices: [] };
  const sides = 8;
  const n = points.length;
  points.forEach((p, i) => {
    const a = points[closed ? (i - 1 + n) % n : Math.max(i - 1, 0)]!;
    const b = points[closed ? (i + 1) % n : Math.min(i + 1, n - 1)]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const sx = (b[1] - a[1]) / len;
    const sy = -(b[0] - a[0]) / len;
    for (let k = 0; k < sides; k++) {
      const t = (k / sides) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      out.positions.push(p[0] + sx * c * rx, p[1] + sy * c * rx, p[2] + s * rz);
      out.normals.push(sx * c, sy * c, s);
      out.open.push(1);
    }
  });
  const rings = closed ? n : n - 1;
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < sides; k++) {
      const a = i * sides + k;
      const b = i * sides + ((k + 1) % sides);
      const c = ((i + 1) % n) * sides + k;
      const d = ((i + 1) % n) * sides + ((k + 1) % sides);
      out.indices.push(a, b, d, a, d, c);
    }
  }
  return out;
}

const hoop = (count: number, grow = 0): Point[] =>
  Array.from({ length: count }, (_, i): Point => {
    const a = (i / count) * Math.PI * 2;
    return [
      Math.sin(a) * (RACKET.halfWidth + grow),
      RACKET.center + Math.cos(a) * (RACKET.halfLength + grow),
      0,
    ];
  });

function stringBed(): Surface {
  const rim = hoop(28, -0.004);
  return {
    positions: [0, RACKET.center, 0, ...rim.flat()],
    normals: Array.from({ length: rim.length + 1 }, () => [0, 0, 1]).flat(),
    open: new Array<number>(rim.length + 1).fill(1),
    indices: rim.flatMap((_, i) => [0, i + 1, ((i + 1) % rim.length) + 1]),
  };
}

// ---- 組み立て ----

const made = new Map<string, Surface>();

/** 同じ部品は 1 度だけ作り、選手の間で使い回す */
function* part(name: string, f: Sdf, min: Point, max: Point, step: number): Steps<Surface> {
  let s = made.get(name);
  if (!s) {
    s = yield* surfaceSteps(f, min, max, step);
    made.set(name, s);
  }
  return s;
}

/** 体の形を 1 つの網にまとめる。作るのに時間がかかるので、呼ぶ側で使い回す */
export const buildBody = (shape: BodyShape): BodyMesh => finish(bodySteps(shape));

export function* bodySteps(shape: BodyShape): Steps<BodyMesh> {
  const { female } = shape;
  const sex = female ? 'f' : 'm';
  const b = new MeshBuilder();

  const head = yield* part(
    `head-${sex}`,
    headSdf(female),
    [-0.18, -0.31, -0.13],
    [0.18, 0.13, 0.13],
    0.0068,
  );
  const toHead = (p: Point): Point => [p[0], p[1] + HEAD_Y, p[2]];
  const bindHead: Binder = (_x, y) => blend(Bone.chest, Bone.head, smoothstep(1.5, 1.62, y));
  b.add(head, Material.face, bindHead, { girth: 0.15, place: toHead });
  const hair = yield* part(
    `hair-${shape.hair}-${shape.headwear}-${sex}`,
    hairSdf(shape),
    [-0.13, -0.21, -0.15],
    [0.13, 0.17, 0.12],
    0.008,
  );
  b.add(hair, Material.hair, rigid(Bone.head), { girth: 0.15, place: toHead });
  const wear = headwearSdf(shape.headwear, female);
  if (wear) {
    const s = yield* part(
      `${shape.headwear}-${sex}`,
      wear,
      [-0.12, -0.01, -0.14],
      [0.12, 0.15, 0.19],
      0.0055,
    );
    b.add(s, Material.headwear, rigid(Bone.head), { girth: 0.15, place: toHead });
  }
  if (shape.hair === 'ponytail') {
    const s = yield* part('tail', tailSdf, [-0.05, -0.26, -0.12], [0.05, 0.04, 0.03], 0.0095);
    b.add(s, Material.hair, rigid(Bone.tail), {
      girth: 0,
      place: (p) => [p[0] + TAIL_AT[0], p[1] + TAIL_AT[1] + HEAD_Y, p[2] + TAIL_AT[2]],
    });
  }

  const shirt = yield* part(
    `shirt-${sex}`,
    shirtSdf(female),
    [-0.41, 0.86, -0.17],
    [0.41, 1.54, 0.18],
    0.015,
  );
  b.add(shirt, Material.shirt, bindShirt);
  const collar = yield* part(
    `collar-${sex}`,
    collarSdf(female),
    [-0.1, 1.43, -0.125],
    [0.1, 1.55, 0.08],
    0.007,
  );
  b.add(collar, Material.band, rigid(Bone.chest), { girth: 0.3 });
  const shorts = yield* part(
    `shorts-${sex}`,
    female ? shortsSdf(0.735, -0.004) : shortsSdf(0.56, 0.027),
    [-0.24, 0.53, -0.17],
    [0.24, 1.02, 0.15],
    0.0145,
  );
  b.add(shorts, Material.bottoms, bindShorts);
  if (female) {
    const skirt = yield* part('skirt', skirtSdf, [-0.25, 0.65, -0.22], [0.25, 1.02, 0.21], 0.0115);
    b.add(skirt, Material.bottoms, bindSkirt);
  }

  const arm = yield* part(
    `arm-${sex}`,
    armSdf(female),
    [-0.08, -0.6, -0.08],
    [0.08, 0.08, 0.08],
    0.0115,
  );
  const bindArm: Binder = (x, y) =>
    blend(Bone.upperR, Bone.foreR, smoothstep(ELBOW - 0.05, ELBOW + 0.05, alongArm(x, y)));
  const wristband = yield* part(
    'wristband',
    (x, y, z) => Math.max(Math.hypot(x, z) - 0.034, Math.abs(y + 0.505) - 0.031),
    [-0.05, -0.55, -0.05],
    [0.05, -0.46, 0.05],
    0.009,
  );
  const leg = yield* part(
    `leg-${sex}`,
    legSdf(female),
    [-0.01, 0.0, -0.11],
    [0.21, 0.95, 0.11],
    0.0135,
  );
  const sock = yield* part(
    `sock-${sex}`,
    sockSdf(female),
    [0.03, 0.0, -0.09],
    [0.16, 0.22, 0.07],
    0.0105,
  );
  const shoe = yield* part('shoe', shoeSdf, [-0.07, -0.06, -0.1], [0.07, 0.07, 0.22], 0.009);
  for (const mirror of [false, true]) {
    b.add(arm, Material.skin, bindArm, { mirror, place: placeArm });
    b.add(leg, Material.skin, bindLeg, { mirror });
    b.add(sock, Material.sock, bindLeg, { mirror, girth: 0.8 });
    b.add(shoe, Material.shoe, rigid(Bone.footR), {
      mirror,
      girth: 0.2,
      place: (p) => [p[0] + HIP_X, p[1] + ANKLE_Y, p[2]],
    });
  }
  b.add(wristband, Material.band, rigid(Bone.foreR), { girth: 0.5, place: placeArm });

  const parts = {} as BodyMesh['parts'];
  let start = 0;
  const close = (name: PartName): void => {
    const end = b.mesh.indices.length;
    parts[name] = { start, count: end - start };
    start = end;
  };
  close('body');

  const onRacket = rigid(Bone.racket);
  b.add(pipe(hoop(40), 0.0062, 0.0115, true), Material.frame, onRacket, { girth: 0 });
  for (const s of [-1, 1]) {
    const throat: Point[] = [
      [0.006 * s, 0.2, 0],
      [0.012 * s, 0.255, 0],
      [0.034 * s, 0.315, 0],
      [0.066 * s, 0.375, 0],
    ];
    b.add(pipe(throat, 0.0075, 0.0105, false), Material.frame, onRacket, { girth: 0 });
  }
  const shaft: Point[] = [
    [0, 0.1, 0],
    [0, 0.21, 0],
  ];
  b.add(pipe(shaft, 0.0135, 0.0125, false), Material.frame, onRacket, { girth: 0 });
  const handle = yield* part(
    'handle',
    (x, y, z) => box(x, y, z, [0, 0.015, 0], 0.0155, 0.1, 0.0165, 0.006),
    [-0.03, -0.1, -0.03],
    [0.03, 0.13, 0.03],
    0.0065,
  );
  b.add(handle, Material.grip, onRacket, { girth: 0 });

  close('racket');

  const grip = yield* part('grip', gripSdf, [-0.05, -0.06, -0.11], [0.05, 0.07, 0.05], 0.0072);
  b.add(grip, Material.skin, rigid(Bone.handR), { girth: 0.2 });
  close('rightGrip');
  b.add(grip, Material.skin, rigid(Bone.handR), { girth: 0.2, mirror: true });
  close('leftGrip');
  const open = yield* part('open', openHandSdf, [-0.06, -0.13, -0.03], [0.08, 0.08, 0.05], 0.0068);
  b.add(open, Material.skin, rigid(Bone.handL), { girth: 0.2 });
  close('leftOpen');
  b.add(open, Material.skin, rigid(Bone.handL), { girth: 0.2, mirror: true });
  close('rightOpen');
  const ball = yield* part(
    'ball',
    (x, y, z) => Math.hypot(x, y + 0.04, z - 0.042) - 0.034,
    [-0.04, -0.08, 0],
    [0.04, 0, 0.08],
    0.009,
  );
  b.add(ball, Material.ball, rigid(Bone.handL), { girth: 0 });
  close('ball');
  b.add(stringBed(), Material.strings, onRacket, { girth: 0 });
  close('strings');
  return { ...b.mesh, parts };
}
