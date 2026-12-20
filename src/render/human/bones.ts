import { clamp01, smoothstep } from '../../game/math';
import { add, cross, dot, length, normalize, scale, sub, vec3, type Vec3 } from '../../world/vec3';
import type { Limb, Skeleton } from '../rig';
import {
  ANKLE_Y,
  ARM_DIR,
  Bone,
  BONE_COUNT,
  CHEST_Y,
  ELBOW,
  HEAD_Y,
  HIP_X,
  HIP_Y,
  KNEE_Y,
  SHOULDER_X,
  TAIL_AT,
} from './anatomy';

/** 骨の向きと位置。x: 右、y: 上、z: 前 */
interface Frame {
  x: Vec3;
  y: Vec3;
  z: Vec3;
  at: Vec3;
}

const UP = vec3(0, 1, 0);
const IDENTITY: Frame = { x: vec3(1, 0, 0), y: UP, z: vec3(0, 0, 1), at: vec3(0, 0, 0) };
const at = (x: number, y: number, z = 0): Frame => ({ ...IDENTITY, at: vec3(x, y, z) });

/** d から axis の成分を除き、直交する向きにする */
function across(d: Vec3, axis: Vec3, fallback: Vec3): Vec3 {
  const p = sub(d, scale(axis, dot(d, axis)));
  if (length(p) > 1e-3) return normalize(p);
  return normalize(sub(fallback, scale(axis, dot(fallback, axis))));
}

/** 向き a を向き b に重ねる最小の回転を、v にかける。ねじれが生じない */
function swing(a: Vec3, b: Vec3, v: Vec3): Vec3 {
  const axis = cross(a, b);
  const c = dot(a, b);
  if (c < -0.9999) return scale(v, -1);
  return add(add(scale(v, c), cross(axis, v)), scale(axis, dot(axis, v) / (1 + c)));
}

const swingFrame = (f: Frame, a: Vec3, b: Vec3, origin: Vec3): Frame => ({
  x: swing(a, b, f.x),
  y: swing(a, b, f.y),
  z: swing(a, b, f.z),
  at: origin,
});

const mirrorX = (f: Frame): Frame => ({ ...f, at: vec3(-f.at.x, f.at.y, f.at.z) });

/** 基本姿勢での骨の位置。向きは、どれも体の向きのまま */
const REST: Frame[] = [];
REST[Bone.pelvis] = at(0, HIP_Y);
REST[Bone.chest] = at(0, CHEST_Y);
REST[Bone.head] = at(0, HEAD_Y);
REST[Bone.upperR] = at(SHOULDER_X, CHEST_Y);
REST[Bone.foreR] = at(SHOULDER_X + ARM_DIR[0] * ELBOW, CHEST_Y + ARM_DIR[1] * ELBOW);
REST[Bone.handR] = IDENTITY;
REST[Bone.thighR] = at(HIP_X, HIP_Y);
REST[Bone.shinR] = at(HIP_X, KNEE_Y);
REST[Bone.footR] = at(HIP_X, ANKLE_Y);
REST[Bone.racket] = IDENTITY;
REST[Bone.tail] = at(TAIL_AT[0], HEAD_Y + TAIL_AT[1], TAIL_AT[2]);
for (const [l, r] of [
  [Bone.upperL, Bone.upperR],
  [Bone.foreL, Bone.foreR],
  [Bone.handL, Bone.handR],
  [Bone.thighL, Bone.thighR],
  [Bone.shinL, Bone.shinR],
  [Bone.footL, Bone.footR],
] as const) {
  REST[l] = mirrorX(REST[r]!);
}

export interface BodyPose {
  /** 骨ごとに vec4 3 本（3 行 4 列の行列を行ごとに並べたもの） */
  matrices: Float32Array;
  /** 反対の手がラケットを握っているか */
  gripping: boolean;
}

const middle = (a: Vec3, b: Vec3): Vec3 => scale(add(a, b), 0.5);

/**
 * 関節の位置から、骨ごとの行列を求める。
 * size は身長の倍率。tail は結んだ髪の揺れ（後ろ向き・横向き、ラジアン）
 */
export function poseBones(
  k: Skeleton,
  size: number,
  tail: { back: number; side: number } = { back: 0, side: 0 },
): BodyPose {
  const h = k.mirror;
  const frames: Frame[] = [];
  const crossH = (a: Vec3, b: Vec3): Vec3 => scale(cross(a, b), h);
  const upright = (right: Vec3, up: Vec3, origin: Vec3): Frame => {
    const x = across(right, up, k.face);
    return { x, y: up, z: crossH(x, up), at: origin };
  };

  const hips = middle(k.leftHip, k.rightHip);
  const chest = middle(k.leftShoulder, k.rightShoulder);
  const spine = normalize(sub(chest, hips));
  frames[Bone.pelvis] = upright(
    sub(k.rightHip, k.leftHip),
    normalize(add(scale(UP, 0.6), scale(spine, 0.4))),
    hips,
  );
  const chestFrame = upright(sub(k.rightShoulder, k.leftShoulder), spine, chest);
  frames[Bone.chest] = chestFrame;

  const faceZ = normalize(k.face);
  const faceY = across(normalize(add(UP, scale(spine, 0.35))), faceZ, spine);
  const head: Frame = { x: crossH(faceY, faceZ), y: faceY, z: faceZ, at: k.head };
  frames[Bone.head] = head;

  // 腕：胸に対する向きの変化だけを回転にし、ねじれて細くなるのを防ぐ
  const arm = (l: Limb, side: 1 | -1, upper: number, fore: number): Frame => {
    const rest = normalize(
      add(scale(chestFrame.x, ARM_DIR[0] * side), scale(chestFrame.y, ARM_DIR[1])),
    );
    const d1 = normalize(sub(l.joint, l.root));
    const d2 = normalize(sub(l.tip, l.joint));
    const u = swingFrame(chestFrame, rest, d1, l.root);
    const f = swingFrame(u, d1, d2, l.joint);
    frames[upper] = u;
    frames[fore] = f;
    return f;
  };
  arm(k.rightArm, 1, Bone.upperR, Bone.foreR);
  arm(k.leftArm, -1, Bone.upperL, Bone.foreL);

  const gripFrame = (l: Limb, origin: Vec3): Frame => {
    const y = k.racketDir;
    const z = across(normalize(sub(l.tip, l.joint)), y, k.racketFace);
    return { x: crossH(y, z), y, z, at: origin };
  };
  frames[Bone.handR] = gripFrame(k.rightArm, k.hand);

  // 反対の手：ラケットの近くにあれば柄に沿わせ、離れていれば力を抜いた形にする
  const toFree = sub(k.freeHand, k.hand);
  const onShaft = dot(toFree, k.racketDir);
  const gap = length(sub(toFree, scale(k.racketDir, onShaft)));
  const gripping = gap < 0.05 * size && onShaft > 0.03 * size && onShaft < 0.34 * size;
  if (gripping) {
    frames[Bone.handL] = gripFrame(k.leftArm, add(k.hand, scale(k.racketDir, onShaft)));
  } else {
    const y = normalize(sub(k.leftArm.joint, k.leftArm.tip));
    // 手のひらは体の内側か下へ向ける。上げた手は前へ開く
    const raised = smoothstep(0.2, 0.8, -y.y);
    const palm = add(
      add(scale(chestFrame.x, 0.8 * (1 - raised)), scale(UP, -0.45 * (1 - raised))),
      scale(chestFrame.z, raised),
    );
    const z = across(palm, y, chestFrame.z);
    frames[Bone.handL] = { x: crossH(y, z), y, z, at: k.freeHand };
  }

  const leg = (l: Limb, thigh: number, shin: number, foot: number): void => {
    const bend = sub(l.joint, middle(l.root, l.tip));
    const along = (from: Vec3, to: Vec3): Frame => {
      const y = normalize(sub(from, to));
      const z = across(bend, y, k.footForward);
      return { x: crossH(y, z), y, z, at: from };
    };
    frames[thigh] = along(l.root, l.joint);
    const s = along(l.joint, l.tip);
    frames[shin] = s;
    // 地面を離れた足は、すねの傾きに合わせてつま先が下がる
    const lift = clamp01((l.tip.y / size - 0.06) / 0.14);
    const y = normalize(add(scale(UP, 1 - lift * 0.75), scale(s.y, lift * 0.75)));
    const z = across(k.footForward, y, s.z);
    frames[foot] = { x: crossH(y, z), y, z, at: l.tip };
  };
  leg(k.rightLeg, Bone.thighR, Bone.shinR, Bone.footR);
  leg(k.leftLeg, Bone.thighL, Bone.shinL, Bone.footL);

  const racketZ = across(k.racketFace, k.racketDir, UP);
  frames[Bone.racket] = {
    x: crossH(k.racketDir, racketZ),
    y: k.racketDir,
    z: racketZ,
    at: k.hand,
  };

  const down = normalize(
    add(add(head.y, scale(head.z, Math.tan(tail.back))), scale(head.x, Math.tan(tail.side))),
  );
  const tailZ = across(head.z, down, head.y);
  frames[Bone.tail] = {
    x: crossH(down, tailZ),
    y: down,
    z: tailZ,
    at: add(k.head, add(scale(head.y, TAIL_AT[1] * size), scale(head.z, TAIL_AT[2] * size))),
  };

  const matrices = new Float32Array(BONE_COUNT * 12);
  for (let i = 0; i < BONE_COUNT; i++) {
    const f = frames[i]!;
    const o = REST[i]!.at;
    const row = (axis: 'x' | 'y' | 'z', start: number): void => {
      const a = f.x[axis] * size;
      const b = f.y[axis] * size;
      const c = f.z[axis] * size;
      matrices[start] = a;
      matrices[start + 1] = b;
      matrices[start + 2] = c;
      matrices[start + 3] = f.at[axis] - (a * o.x + b * o.y + c * o.z);
    };
    row('x', i * 12);
    row('y', i * 12 + 4);
    row('z', i * 12 + 8);
  }
  return { matrices, gripping };
}
