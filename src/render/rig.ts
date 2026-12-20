import { CONFIG } from '../config';
import type { Actor } from '../game/actor';
import { clamp, clamp01, mix, smoothstep } from '../game/math';
import type { PlayerState } from '../player/player';
import { sideSign } from '../world/court';
import { add, cross, dot, length, normalize, scale, sub, vec3, type Vec3 } from '../world/vec3';

/**
 * 選手の姿勢。自分から見た座標（x: 右、y: 高さ、z: 前、身長 1.8m のとき）で、右利きとして作る。
 * 左利きは最後に左右を反転する。見た目だけのもので、判定には影響しない。
 */
export interface Rig {
  /** ラケットを持つ手と、ラケットの向き */
  hand: Vec3;
  racket: Vec3;
  /** 反対の手 */
  free: Vec3;
  /** 上半身のひねり（ラジアン、正が右） */
  yaw: number;
  /** 上半身の傾き */
  leanX: number;
  leanZ: number;
  /** 腰を落とす量（m） */
  crouch: number;
  /** 立っているときの足の位置 */
  leftFoot: Vec3;
  rightFoot: Vec3;
  /** うつむき */
  headDown: number;
}

export type Mood = 'play' | 'rest' | 'happy' | 'sad' | 'champion';

const v = vec3;
const STANCE_L = v(-0.24, 0, 0.02);
const STANCE_R = v(0.24, 0, 0.02);

const rig = (p: Partial<Rig> & Pick<Rig, 'hand' | 'racket' | 'free'>): Rig => ({
  yaw: 0,
  leanX: 0,
  leanZ: 0.08,
  crouch: 0.06,
  leftFoot: STANCE_L,
  rightFoot: STANCE_R,
  headDown: 0,
  ...p,
});

const READY = rig({
  hand: v(0.14, 1.0, 0.36),
  racket: v(-0.35, 0.65, 0.55),
  free: v(0.038, 1.19, 0.52),
  crouch: 0.11,
  leanZ: 0.14,
});
const SPRINT = rig({
  hand: v(0.34, 1.02, 0.16),
  racket: v(0.05, 0.72, 0.68),
  free: v(-0.3, 1.06, 0.16),
  crouch: 0.07,
  leanZ: 0.16,
});
const REST = rig({
  hand: v(0.32, 0.84, 0.08),
  racket: v(0.1, -0.35, 0.95),
  free: v(-0.3, 0.84, 0.06),
  crouch: 0.01,
  leanZ: 0.02,
  leftFoot: v(-0.14, 0, 0),
  rightFoot: v(0.14, 0, 0),
});
const FH_PREP = rig({
  hand: v(0.52, 1.28, -0.34),
  racket: v(0.25, 0.8, -0.5),
  free: v(0.34, 1.24, 0.36),
  yaw: 1.05,
  crouch: 0.12,
  leftFoot: v(-0.16, 0, 0.26),
  rightFoot: v(0.28, 0, -0.2),
});
const FH_FOLLOW = rig({
  hand: v(-0.3, 1.5, 0.26),
  racket: v(-0.55, 0.35, -0.75),
  free: v(-0.38, 1.2, -0.02),
  yaw: -0.85,
  crouch: 0.05,
  leanZ: 0.12,
  leftFoot: v(-0.2, 0, 0.2),
  rightFoot: v(0.22, 0.04, -0.18),
});
const BH_PREP = rig({
  hand: v(-0.46, 1.12, -0.22),
  racket: v(-0.4, 0.62, -0.65),
  free: v(-0.5, 1.2, -0.3),
  yaw: -1.1,
  crouch: 0.12,
  leftFoot: v(-0.28, 0, -0.2),
  rightFoot: v(0.14, 0, 0.26),
});
const BH_FOLLOW = rig({
  hand: v(0.3, 1.5, 0.28),
  racket: v(0.55, 0.4, -0.72),
  free: v(0.24, 1.46, 0.34),
  yaw: 0.8,
  crouch: 0.05,
  leanZ: 0.12,
  leftFoot: v(-0.22, 0.04, -0.16),
  rightFoot: v(0.2, 0, 0.2),
});
const FH_SLICE_FOLLOW = rig({
  hand: v(0.02, 0.98, 0.55),
  racket: v(-0.25, 0.25, 0.95),
  free: v(-0.45, 1.1, -0.15),
  yaw: -0.2,
  crouch: 0.14,
  leftFoot: v(-0.18, 0, 0.28),
  rightFoot: v(0.26, 0, -0.2),
});
const BH_SLICE_FOLLOW = rig({
  hand: v(0.1, 1.02, 0.55),
  racket: v(0.35, 0.3, 0.9),
  free: v(-0.5, 1.15, -0.35),
  yaw: -0.15,
  crouch: 0.14,
  leftFoot: v(-0.26, 0, -0.2),
  rightFoot: v(0.16, 0, 0.3),
});
const FH_VOLLEY = rig({
  hand: v(0.44, 1.2, 0.26),
  racket: v(0.3, 0.92, 0.1),
  free: v(-0.22, 1.2, 0.36),
  yaw: 0.45,
  crouch: 0.15,
  leftFoot: v(-0.22, 0, 0.26),
  rightFoot: v(0.26, 0, -0.06),
});
const BH_VOLLEY = rig({
  hand: v(-0.28, 1.2, 0.3),
  racket: v(-0.4, 0.9, 0.05),
  free: v(-0.36, 1.28, 0.12),
  yaw: -0.6,
  crouch: 0.15,
  leftFoot: v(-0.26, 0, -0.06),
  rightFoot: v(0.2, 0, 0.26),
});
const SERVE_HOLD = rig({
  hand: v(0.24, 0.98, 0.42),
  racket: v(-0.1, 0.35, 0.9),
  free: v(0.1, 0.98, 0.46),
  yaw: 0.6,
  crouch: 0.03,
  leftFoot: v(-0.1, 0, 0.26),
  rightFoot: v(0.16, 0, -0.18),
});
const TROPHY = rig({
  hand: v(0.4, 1.5, -0.26),
  racket: v(-0.2, 0.95, -0.15),
  free: v(0.14, 2.02, 0.36),
  yaw: 0.95,
  leanZ: -0.1,
  crouch: 0.17,
  leftFoot: v(-0.08, 0, 0.24),
  rightFoot: v(0.1, 0, -0.06),
});
const SERVE_FOLLOW = rig({
  hand: v(-0.34, 0.82, 0.42),
  racket: v(-0.6, -0.6, 0.25),
  free: v(-0.16, 1.05, 0.1),
  yaw: -0.75,
  leanZ: 0.42,
  crouch: 0.1,
  leftFoot: v(-0.08, 0, 0.42),
  rightFoot: v(0.16, 0.22, -0.4),
});
const HAPPY = rig({
  hand: v(0.4, 0.92, 0.14),
  racket: v(0.2, -0.1, 0.95),
  free: v(-0.34, 1.56, 0.34),
  crouch: 0.09,
  leanZ: 0.12,
});
const SAD = rig({
  hand: v(0.3, 0.82, 0.14),
  racket: v(0.05, -0.8, 0.6),
  free: v(-0.26, 0.82, 0.1),
  crouch: 0.03,
  leanZ: 0.2,
  headDown: 1,
  leftFoot: v(-0.13, 0, 0),
  rightFoot: v(0.13, 0, 0),
});
const CHAMPION = rig({
  hand: v(0.42, 2.05, 0.06),
  racket: v(0.12, 0.98, 0),
  free: v(-0.42, 2.0, 0.06),
  crouch: 0,
  leanZ: -0.06,
});

const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 =>
  vec3(mix(a.x, b.x, t), mix(a.y, b.y, t), mix(a.z, b.z, t));

function lerpRig(a: Rig, b: Rig, t: number): Rig {
  return {
    hand: lerpV(a.hand, b.hand, t),
    racket: normalize(lerpV(a.racket, b.racket, t)),
    free: lerpV(a.free, b.free, t),
    yaw: mix(a.yaw, b.yaw, t),
    leanX: mix(a.leanX, b.leanX, t),
    leanZ: mix(a.leanZ, b.leanZ, t),
    crouch: mix(a.crouch, b.crouch, t),
    leftFoot: lerpV(a.leftFoot, b.leftFoot, t),
    rightFoot: lerpV(a.rightFoot, b.rightFoot, t),
    headDown: mix(a.headDown, b.headDown, t),
  };
}

const RACKET_REACH = 0.52;
const FORWARD_SWING = 0.12;
const FOLLOW_SWING = 0.2;

/** 打点にラケットの面が来る姿勢 */
function contactRig(stroke: Actor['swing']['stroke'], at: Vec3): Rig {
  const place = (dir: Vec3): { hand: Vec3; racket: Vec3 } => {
    const racket = normalize(dir);
    return { racket, hand: sub(at, scale(racket, RACKET_REACH)) };
  };
  switch (stroke) {
    case 'forehand':
      return rig({
        ...place(v(0.85, clamp((at.y - 1.1) * 0.6, -0.5, 0.6), 0.2)),
        free: v(-0.36, 1.2, 0.3),
        yaw: 0.1,
        crouch: at.y < 0.7 ? 0.22 : 0.08,
        leftFoot: FH_PREP.leftFoot,
        rightFoot: v(0.26, 0, -0.16),
      });
    case 'backhand': {
      const p = place(v(-0.85, clamp((at.y - 1.1) * 0.6, -0.5, 0.6), 0.22));
      return rig({
        ...p,
        free: add(p.hand, scale(p.racket, 0.1)),
        yaw: -0.3,
        crouch: at.y < 0.7 ? 0.22 : 0.08,
        leftFoot: v(-0.26, 0, -0.16),
        rightFoot: BH_PREP.rightFoot,
      });
    }
    case 'forehandVolley':
      return { ...FH_VOLLEY, ...place(v(0.55, 0.65, 0.2)), yaw: 0.2 };
    case 'backhandVolley':
      return { ...BH_VOLLEY, ...place(v(-0.6, 0.65, 0.2)), yaw: -0.35 };
    case 'smash':
    case 'serve':
      return rig({
        ...place(v(0.12, 0.95, 0.2)),
        free: v(-0.1, 1.3, 0.22),
        yaw: 0,
        leanX: -0.1,
        leanZ: 0.12,
        crouch: -0.06,
        leftFoot: v(-0.08, 0.07, 0.28),
        rightFoot: v(0.14, 0.1, -0.1),
      });
  }
}

export interface PoseState {
  rig: Rig;
  /** 走りの位相（ラジアン） */
  phase: number;
  /** なめらかにした速さの割合（0〜1） */
  run: number;
  /** 今の段階が始まったときの姿勢 */
  from: Rig;
  lastPhase: string;
  /** 経過時間（喜びなどの動き用） */
  time: number;
  headYaw: number;
  /** 走る向きに合わせた、下半身の向き（ラジアン、正が右） */
  heading: number;
}

export function createPose(): PoseState {
  return {
    rig: READY,
    phase: 0,
    run: 0,
    from: READY,
    lastPhase: '',
    time: 0,
    headYaw: 0,
    heading: 0,
  };
}

/** 動かない人の姿勢。stand: 手を後ろに組んで立つ / kneel: ネット際で低く構える / sit: 椅子に座る */
export type Still = 'stand' | 'kneel' | 'sit';

const STILLS: Record<Still, Rig> = {
  stand: rig({
    hand: v(0.1, 0.92, -0.2),
    racket: v(0, 0, 1),
    free: v(-0.1, 0.92, -0.2),
    crouch: 0.01,
    leanZ: 0,
    leftFoot: v(-0.13, 0, 0),
    rightFoot: v(0.13, 0, 0),
  }),
  kneel: rig({
    hand: v(0.16, 0.56, 0.3),
    racket: v(0, 0, 1),
    free: v(-0.14, 0.56, 0.3),
    crouch: 0.34,
    leanZ: 0.42,
    leftFoot: v(-0.16, 0, 0.2),
    rightFoot: v(0.16, 0, -0.16),
  }),
  sit: rig({
    hand: v(0.14, 0.62, 0.34),
    racket: v(0, 0, 1),
    free: v(-0.14, 0.62, 0.34),
    crouch: 0.46,
    leanZ: 0.03,
    leftFoot: v(-0.12, 0, 0.42),
    rightFoot: v(0.12, 0, 0.42),
  }),
};

export const stillPose = (still: Still): PoseState => ({ ...createPose(), rig: STILLS[still] });

/** 打点を、姿勢の座標（右利き・身長 1.8m）に直す */
function contactLocal(actor: Actor, at: Vec3, size: number): Vec3 {
  const s = sideSign(actor.body.end);
  const mirror = actor.body.handedness === 'right' ? 1 : -1;
  const d = sub(at, actor.body.pos);
  return vec3((d.x * s * mirror) / size, at.y / size, (d.z * s) / size);
}

/** 腕が届く範囲に打点を収める */
function reachable(p: Vec3): Vec3 {
  const shoulder = v(0, 1.35, 0.05);
  const d = sub(p, shoulder);
  const max = 1.12;
  const len = length(d);
  return len > max ? add(shoulder, scale(d, max / len)) : p;
}

/** 姿勢を dt 秒進める。ball は顔の向きに使う */
export function stepPose(
  pose: PoseState,
  actor: Actor,
  ball: Vec3 | null,
  mood: Mood,
  size: number,
  dt: number,
): PoseState {
  const sw = actor.swing;
  const fore = actor.body.side === actor.body.handedness;
  const speed = length(actor.body.vel);
  const phaseName = `${sw.phase}:${mood}`;
  const from = phaseName === pose.lastPhase ? pose.from : pose.rig;
  const time = pose.time + dt;

  /** 一定の速さで目標の姿勢へ近づける */
  const ease = (target: Rig, rate: number): Rig =>
    lerpRig(pose.rig, target, 1 - Math.exp(-rate * dt));

  let next: Rig;
  if (sw.phase === 'prep') {
    const ball3 = ball ? contactLocal(actor, ball, size) : null;
    const nearNet = Math.abs(actor.body.pos.z) < 6;
    const high = ball !== null && ball.y > 2.6 && Math.abs(actor.body.pos.z) < 13;
    const overhead = high && (sw.kind === 'normal' || sw.kind === 'power');
    const base = overhead
      ? TROPHY
      : nearNet
        ? fore
          ? FH_VOLLEY
          : BH_VOLLEY
        : fore
          ? FH_PREP
          : BH_PREP;
    next = ease(base, 13);
    if (sw.ttc !== null && sw.ttc < FORWARD_SWING && ball3 && ball3.z < 2.5) {
      const stroke = ball3.y > 1.9 ? 'smash' : fore ? 'forehand' : 'backhand';
      const target = contactRig(
        nearNet && stroke !== 'smash' ? `${stroke}Volley` : stroke,
        reachable(ball3),
      );
      next = lerpRig(pose.rig, target, clamp01(dt / Math.max(sw.ttc, dt)));
    }
  } else if (sw.phase === 'follow') {
    const slice = sw.kind === 'slice' || sw.kind === 'drop';
    const overhead = sw.stroke === 'serve' || sw.stroke === 'smash';
    const volley = sw.stroke === 'forehandVolley' || sw.stroke === 'backhandVolley';
    const end = overhead
      ? SERVE_FOLLOW
      : volley
        ? fore
          ? FH_SLICE_FOLLOW
          : BH_SLICE_FOLLOW
        : fore
          ? slice
            ? FH_SLICE_FOLLOW
            : FH_FOLLOW
          : slice
            ? BH_SLICE_FOLLOW
            : BH_FOLLOW;
    if (sw.contact && sw.t < FOLLOW_SWING) {
      const start = contactRig(sw.stroke, reachable(contactLocal(actor, sw.contact, size)));
      const u = sw.t / FOLLOW_SWING;
      next = lerpRig(start, end, 1 - (1 - u) ** 2.2);
    } else if (sw.whiff && sw.t < 0.16) {
      next = lerpRig(from, end, smoothstep(0, 0.16, sw.t));
    } else {
      next = ease(sw.t < 0.26 ? end : READY, 10);
    }
  } else if (sw.phase === 'hold') {
    next = ease(SERVE_HOLD, 9);
  } else if (sw.phase === 'toss') {
    const u = sw.t / 0.45;
    next = lerpRig(from, TROPHY, smoothstep(0, 1, u));
  } else if (sw.phase === 'serveSwing') {
    const at = ball ? reachable(contactLocal(actor, ball, size)) : v(0.2, 2.5, 0.35);
    next = lerpRig(from, contactRig('serve', at), smoothstep(0, 0.1, sw.t));
  } else if (mood === 'happy') {
    const pump = Math.max(0, Math.sin(time * 9)) * 0.14;
    next = ease({ ...HAPPY, free: add(HAPPY.free, v(0, -pump, 0)), crouch: 0.06 + pump * 0.4 }, 9);
  } else if (mood === 'champion') {
    const sway = Math.sin(time * 5) * 0.07;
    next = ease(
      {
        ...CHAMPION,
        hand: add(CHAMPION.hand, v(sway, 0, 0)),
        free: add(CHAMPION.free, v(sway, 0, 0)),
      },
      8,
    );
  } else if (mood === 'sad') {
    next = ease(SAD, 5);
  } else if (mood === 'rest') {
    next = ease(REST, 6);
  } else {
    // 相手の打球を待つ間は、軽く体を上下させる
    const bob = Math.sin(time * 8.5) * 0.012;
    const wait = { ...READY, crouch: READY.crouch + bob };
    // 走るときは、足と反対の腕を振る
    const pump = 0.2 * Math.sin(pose.phase);
    const sprint = {
      ...SPRINT,
      hand: add(SPRINT.hand, v(-0.05 * Math.abs(pump), 0.25 * Math.abs(pump), -pump)),
      free: add(SPRINT.free, v(0.05 * Math.abs(pump), 0.25 * Math.abs(pump), pump)),
    };
    next = ease(lerpRig(wait, sprint, smoothstep(0.35, 0.75, pose.run)), 14);
  }

  // 顔はボールを追う
  let headYaw = 0;
  if (ball && mood === 'play') {
    const l = contactLocal(actor, ball, size);
    headYaw = clamp(Math.atan2(l.x, Math.max(l.z, 0.3)), -1.1, 1.1);
  }

  const runTarget = clamp01(speed / CONFIG.player.maxSpeed);
  // 横や前へ走るときは、下半身をその向きへ回す。後ろへは前を向いたまま下がる
  const local = sideSign(actor.body.end);
  const mirror = actor.body.handedness === 'right' ? 1 : -1;
  const goX = actor.body.vel.x * local * mirror;
  const goZ = actor.body.vel.z * local;
  const turned = goZ < -0.3 * Math.abs(goX) ? Math.atan2(-goX, -goZ) * 0.4 : Math.atan2(goX, goZ);
  const heading = clamp(turned, -1.25, 1.25) * smoothstep(0.3, 0.7, runTarget);
  return {
    rig: next,
    from,
    lastPhase: phaseName,
    time,
    run: mix(pose.run, runTarget, 1 - Math.exp(-14 * dt)),
    phase: (pose.phase + (speed * dt * Math.PI * 2) / mix(1.5, 2.5, runTarget)) % (Math.PI * 2),
    headYaw: mix(pose.headYaw, headYaw, 1 - Math.exp(-12 * dt)),
    heading: mix(pose.heading, heading, 1 - Math.exp(-9 * dt)),
  };
}

export interface Limb {
  root: Vec3;
  joint: Vec3;
  tip: Vec3;
}

/** 描画用の関節の位置（ワールド座標、m） */
export interface Skeleton {
  head: Vec3;
  /** 顔の向き */
  face: Vec3;
  neck: Vec3;
  leftShoulder: Vec3;
  rightShoulder: Vec3;
  leftHip: Vec3;
  rightHip: Vec3;
  leftArm: Limb;
  rightArm: Limb;
  leftLeg: Limb;
  rightLeg: Limb;
  hand: Vec3;
  racketDir: Vec3;
  /** ラケット面の法線 */
  racketFace: Vec3;
  freeHand: Vec3;
  /** つま先の向き（水平） */
  footForward: Vec3;
  /** 左利きで左右を反転しているなら -1 */
  mirror: 1 | -1;
}

/** 付け根と先の位置から、関節（ひじ・ひざ）の位置を求める */
function solveJoint(root: Vec3, tip: Vec3, upper: number, lower: number, pole: Vec3): Limb {
  let d = sub(tip, root);
  let dist = length(d);
  const max = (upper + lower) * 0.998;
  if (dist > max) {
    d = scale(d, max / dist);
    dist = max;
  }
  const end = add(root, d);
  const dir = normalize(d);
  const along = (upper * upper - lower * lower + dist * dist) / (2 * Math.max(dist, 1e-4));
  const bend = Math.sqrt(Math.max(upper * upper - along * along, 0));
  const side = normalize(sub(pole, scale(dir, dot(pole, dir))));
  return { root, joint: add(add(root, scale(dir, along)), scale(side, bend)), tip: end };
}

export function skeleton(pose: PoseState, body: PlayerState, size: number, at: Vec3): Skeleton {
  const { rig: r, run, phase } = pose;
  const sign = sideSign(body.end);
  const mirror = body.handedness === 'right' ? 1 : -1;
  const toWorld = (p: Vec3): Vec3 =>
    add(at, vec3(p.x * size * sign * mirror, p.y * size, p.z * size * sign));
  const dirToWorld = (p: Vec3): Vec3 => normalize(vec3(p.x * sign * mirror, p.y, p.z * sign));

  const vel = body.vel;
  const top = CONFIG.player.maxSpeed;
  const moveX = (vel.x * sign * mirror) / top;
  const moveZ = (vel.z * sign) / top;

  const hipY = 0.93 - r.crouch - 0.03 * run + 0.025 * run * Math.abs(Math.sin(phase));
  const hips = v(0, hipY, 0);
  const leanX = r.leanX + moveX * 0.14;
  const leanZ = r.leanZ + moveZ * 0.16;
  const chest = add(hips, v(leanX * 0.5, 0.48, leanZ * 0.5));
  const c = Math.cos(r.yaw);
  const s = Math.sin(r.yaw);
  // 右へひねると、右肩が後ろ・左肩が前へ出る
  const shoulder = (k: 1 | -1): Vec3 => add(chest, v(0.185 * k * c, 0, -0.185 * k * s));
  const turn = pose.heading;
  const hc = Math.cos(r.yaw * 0.45 + turn * 0.7);
  const hs = Math.sin(r.yaw * 0.45 + turn * 0.7);
  const tc = Math.cos(turn);
  const ts = Math.sin(turn);
  const hip = (k: 1 | -1): Vec3 => add(hips, v(0.095 * k * hc, 0, -0.095 * k * hs));

  const foot = (k: 1 | -1): Vec3 => {
    const stand = k > 0 ? r.rightFoot : r.leftFoot;
    const ph = phase + (k > 0 ? 0 : Math.PI);
    const swing = 0.4 * Math.sin(ph);
    const lift = 0.2 * Math.max(0, Math.cos(ph));
    const moving = v(
      0.085 * k * tc + swing * moveX * 1.1,
      0.03 + lift,
      -0.085 * k * ts + swing * moveZ * 1.1,
    );
    return add(lerpV(stand, moving, smoothstep(0.06, 0.4, run)), v(0, 0.05, 0));
  };
  const leg = (k: 1 | -1): Limb =>
    solveJoint(hip(k), foot(k), 0.45, 0.45, v(ts + 0.15 * k * tc, 0.1, tc - 0.15 * k * ts));

  const rightShoulder = shoulder(1);
  const leftShoulder = shoulder(-1);
  const rightArm = solveJoint(rightShoulder, r.hand, 0.3, 0.29, v(0.6, -0.8, -0.4));
  const leftArm = solveJoint(leftShoulder, r.free, 0.3, 0.29, v(-0.6, -0.8, -0.3));
  const hand = rightArm.tip;
  const neck = add(chest, v(leanX * 0.08, 0.08, leanZ * 0.08));
  const head = add(
    chest,
    v(leanX * 0.22, 0.262 - 0.03 * r.headDown, leanZ * 0.22 + 0.07 * r.headDown),
  );
  const faceYaw = r.yaw * 0.25 + pose.headYaw * 0.8;
  const face = v(Math.sin(faceYaw), -0.6 * r.headDown, Math.cos(faceYaw));

  // ラケットの面は、振る向き（おおむね前）を向く。柄の向きと直交させる
  const along = normalize(r.racket);
  let normal = sub(v(0.15, 0, 1), scale(along, along.z + 0.15 * along.x));
  if (length(normal) < 0.2) normal = cross(along, v(1, 0, 0));

  const limb = (l: Limb): Limb => ({
    root: toWorld(l.root),
    joint: toWorld(l.joint),
    tip: toWorld(l.tip),
  });
  return {
    head: toWorld(head),
    face: dirToWorld(face),
    neck: toWorld(neck),
    leftShoulder: toWorld(leftShoulder),
    rightShoulder: toWorld(rightShoulder),
    leftHip: toWorld(hip(-1)),
    rightHip: toWorld(hip(1)),
    leftArm: limb(leftArm),
    rightArm: limb(rightArm),
    leftLeg: limb(leg(-1)),
    rightLeg: limb(leg(1)),
    hand: toWorld(hand),
    racketDir: dirToWorld(along),
    racketFace: dirToWorld(normalize(normal)),
    freeHand: toWorld(leftArm.tip),
    footForward: dirToWorld(v(Math.sin(turn + r.yaw * 0.25), 0, Math.cos(turn + r.yaw * 0.25))),
    mirror,
  };
}
