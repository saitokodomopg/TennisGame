import type { LaunchSpec } from './flight';

/** プレイヤーが選ぶ打ち方 */
export type ShotKind = 'normal' | 'power' | 'lob' | 'bigLob' | 'slice' | 'drop';
export type ServeKind = 'flat' | 'power' | 'spin' | 'slice';
/** 打点での打ち方。画面表示と動きに使う */
export type Stroke = 'forehand' | 'backhand' | 'forehandVolley' | 'backhandVolley' | 'smash';

const DEG = Math.PI / 180;

export interface ShotSpec extends LaunchSpec {
  name: string;
  /** 散らばりの基準（m、標準偏差） */
  scatter: number;
  stamina: number;
}

const shot = (
  name: string,
  mode: LaunchSpec['mode'],
  speed: number,
  pitchDeg: number,
  top: number,
  clearance: number,
  scatter: number,
  stamina: number,
): ShotSpec => ({
  name,
  mode,
  speed,
  pitch: pitchDeg * DEG,
  spin: { top, side: 0 },
  clearance,
  scatter,
  stamina,
});

export const SHOTS: Record<ShotKind, ShotSpec> = {
  normal: shot('ストローク', 'speed', 27, 0, 2000, 0.3, 0.52, 1.5),
  power: shot('パワーショット', 'speed', 35, 0, 2300, 0.14, 0.9, 5),
  lob: shot('ロブ', 'angle', 0, 34, 1200, 1.2, 0.65, 1.5),
  bigLob: shot('大ロブ', 'angle', 0, 54, 400, 2, 0.8, 2),
  slice: shot('スライス', 'speed', 20.5, 0, -1500, 0.22, 0.44, 1),
  drop: shot('ドロップ', 'angle', 0, 17, -2000, 0.22, 0.34, 1.5),
};

export const VOLLEYS: Record<ShotKind, ShotSpec> = {
  normal: shot('ボレー', 'speed', 22, 0, -600, 0.14, 0.5, 1),
  power: shot('パンチボレー', 'speed', 28, 0, -300, 0.1, 0.75, 3),
  lob: SHOTS.lob,
  bigLob: SHOTS.bigLob,
  slice: shot('スライスボレー', 'speed', 18, 0, -1800, 0.16, 0.3, 1),
  drop: shot('ドロップボレー', 'angle', 0, 16, -1500, 0.16, 0.3, 1),
};

export const SMASH: ShotSpec = shot('スマッシュ', 'speed', 42, 0, 600, 0.1, 0.7, 4);

export const SERVES: Record<ServeKind, ShotSpec> = {
  flat: shot('フラットサーブ', 'speed', 47, 0, 900, 0.1, 0.85, 2),
  power: shot('パワーサーブ', 'speed', 56, 0, 500, 0.06, 1.2, 5),
  spin: shot('スピンサーブ', 'speed', 36, 0, 3300, 0.28, 0.42, 2),
  slice: {
    ...shot('スライスサーブ', 'speed', 41, 0, 900, 0.14, 0.72, 2),
    spin: { top: 900, side: -2600 },
  },
};

export interface ShotModifiers {
  shift: boolean;
  space: boolean;
  right: boolean;
}

export function shotKindFrom(mods: ShotModifiers): ShotKind {
  if (mods.right) return mods.shift ? 'drop' : 'slice';
  if (mods.shift) return mods.space ? 'bigLob' : 'lob';
  return mods.space ? 'power' : 'normal';
}

export function serveKindFrom(mods: ShotModifiers): ServeKind {
  if (mods.right) return 'slice';
  if (mods.shift) return 'spin';
  return mods.space ? 'power' : 'flat';
}
