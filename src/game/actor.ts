import { CONFIG } from '../config';
import { createPlayer, type BodySide, type PlayerState } from '../player/player';
import { sideSign, type CourtSide } from '../world/court';
import { sub, vec3, type Vec3 } from '../world/vec3';
import type { ServeKind, ShotKind, Stroke } from './shots';

/** 選手の能力。1 が標準 */
export interface Attributes {
  /** 走る速さ */
  speed: number;
  /** ストロークの球速 */
  power: number;
  /** 正確さ（大きいほど散らばらない） */
  control: number;
  serve: number;
  /** ボレーとスマッシュの正確さ */
  net: number;
  /** スタミナの減りにくさ */
  stamina: number;
}

export const STANDARD_ATTRIBUTES: Attributes = {
  speed: 1,
  power: 1,
  control: 1,
  serve: 1,
  net: 1,
  stamina: 1,
};

/**
 * idle: 何もしていない / prep: 構えてボールを待つ / follow: 打った後の振り抜き /
 * hold: サーブ前にボールを持つ / toss: トス中 / serveSwing: サーブを振り始めて当たるまで
 */
export type SwingPhase = 'idle' | 'prep' | 'follow' | 'hold' | 'toss' | 'serveSwing';

export interface Swing {
  phase: SwingPhase;
  /** その状態になってからの時間（秒） */
  t: number;
  kind: ShotKind;
  serveKind: ServeKind;
  stroke: Stroke | 'serve';
  /** 打点までの残り時間の見込み（秒）。わからなければ null */
  ttc: number | null;
  /** 打点（振り抜きの間も残す） */
  contact: Vec3 | null;
  /** サーブの狙い。クリックした瞬間に決まる */
  aim: Vec3 | null;
  /** 空振りした振り抜き */
  whiff: boolean;
}

export interface Actor {
  body: PlayerState;
  attrs: Attributes;
  swing: Swing;
  /** 0〜100 */
  stamina: number;
  /** 打つ側を自動で選ぶ（false なら最後に動いた向きで決まる） */
  autoSide: boolean;
  /** 構えている間、打ちやすい位置へ小さく足を合わせる強さ（m/s） */
  footwork: number;
  /** 1 球ごとに集中が切れて精度が落ちる確率（CPU 用） */
  lapse: number;
}

const idleSwing = (): Swing => ({
  phase: 'idle',
  t: 0,
  kind: 'normal',
  serveKind: 'flat',
  stroke: 'forehand',
  ttc: null,
  contact: null,
  aim: null,
  whiff: false,
});

export function createActor(end: CourtSide, attrs: Attributes = STANDARD_ATTRIBUTES): Actor {
  return {
    body: createPlayer(end),
    attrs,
    swing: idleSwing(),
    stamina: 100,
    autoSide: true,
    footwork: 2.4,
    lapse: 0,
  };
}

export function setSwing(a: Actor, phase: SwingPhase, patch: Partial<Swing> = {}): void {
  a.swing = { ...a.swing, t: 0, ttc: null, whiff: false, ...patch, phase };
}

/** ワールド座標を「自分から見た右・前」に直す */
export function toLocal(
  body: Pick<PlayerState, 'pos' | 'end'>,
  p: Vec3,
): { right: number; forward: number } {
  const s = sideSign(body.end);
  const d = sub(p, body.pos);
  return { right: d.x * s, forward: d.z * s };
}

export function fromLocal(
  body: Pick<PlayerState, 'pos' | 'end'>,
  right: number,
  y: number,
  forward: number,
): Vec3 {
  const s = sideSign(body.end);
  return vec3(body.pos.x + right * s, y, body.pos.z + forward * s);
}

/** 体の中心から打点までの横の距離（理想） */
export const IDEAL_SIDE = { forehand: 0.78, backhand: 0.68 } as const;
export const IDEAL_FORWARD = 0.35;
export const IDEAL_HEIGHT = 1.05;
export const IDEAL_SMASH_HEIGHT = 2.4;

/**
 * ボールがこの位置にあるとき、その側の構えで打てるか。
 * 理想の打点からのずれ（重み付き、0 が最良）を返す。届かなければ null。
 */
export function contactCost(
  a: Actor,
  bodyPos: Vec3,
  ball: Vec3,
  side: BodySide,
  smash: boolean,
): number | null {
  const R = CONFIG.reach;
  const { right, forward } = toLocal({ end: a.body.end, pos: bodyPos }, ball);
  const lateral = side === 'right' ? right : -right;
  const fore = side === a.body.handedness;
  if (lateral > (fore ? R.forehand : R.backhand) || lateral < -R.offSide) return null;
  if (Math.abs(forward) > R.depth || ball.y > R.height) return null;
  // ネット越しには打てない
  if (ball.z * sideSign(a.body.end) > -0.05) return null;
  const ideal = smash ? 0.2 : fore ? IDEAL_SIDE.forehand : IDEAL_SIDE.backhand;
  const dh = ball.y - (smash ? IDEAL_SMASH_HEIGHT : IDEAL_HEIGHT);
  return Math.hypot(
    (lateral - ideal) * (lateral < ideal ? 1.1 : 0.9),
    (forward - IDEAL_FORWARD) * 1.1,
    dh * (dh > 0 ? 0.7 : 0.9),
  );
}
