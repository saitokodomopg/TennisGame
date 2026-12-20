import type { BodySide } from '../player/player';
import { STANDARD_ATTRIBUTES, type Attributes } from './actor';
import { BASE_BRAIN, type Brain } from './ai';
import { clamp } from './math';

export type HairStyle = 'short' | 'ponytail' | 'bun' | 'curly' | 'long' | 'buzz';
export type Headwear = 'none' | 'cap' | 'visor' | 'band';

/** 見た目 */
export interface Look {
  shirt: string;
  /** 袖や襟の差し色 */
  trim: string;
  bottoms: string;
  skirt: boolean;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  headwear: Headwear;
  headColor: string;
  racket: string;
  shoes: string;
  /** 長ズボンをはく（審判など） */
  trousers?: boolean;
  /** 瞳の色。省くと茶色 */
  iris?: string;
  /** ひげの濃さ（0〜1）。省くとひげなし */
  beard?: number;
  /** 身長（m） */
  height: number;
  /** 体格（1 が標準） */
  build: number;
}

export interface Character {
  id: string;
  name: string;
  /** スコア表示用の短い名前（英字） */
  shortName: string;
  country: string;
  style: string;
  note: string;
  /** 選手選択の画面で見せる強さの目安（1〜5） */
  stars: number;
  handedness: BodySide;
  attrs: Attributes;
  brain: Brain;
  look: Look;
}

const brain = (patch: Partial<Brain>): Brain => ({ ...BASE_BRAIN, ...patch });
const attrs = (patch: Partial<Attributes>): Attributes => ({ ...STANDARD_ATTRIBUTES, ...patch });

export const CHARACTERS: readonly Character[] = [
  {
    id: 'aoi',
    name: '葵 ミナト',
    shortName: 'AOI',
    country: 'JPN',
    style: 'オールラウンダー',
    note: '苦手のない素直なテニス。腕試しの最初の相手に',
    stars: 1,
    handedness: 'right',
    attrs: attrs({ speed: 0.95, power: 0.93, serve: 0.9 }),
    brain: brain({ tactics: 0.45, aggression: 0.35, lapse: 0.07 }),
    look: {
      shirt: '#f472b6',
      trim: '#ffffff',
      bottoms: '#ffffff',
      skirt: true,
      skin: '#f0c2a0',
      hair: '#4a2c1d',
      hairStyle: 'ponytail',
      headwear: 'visor',
      headColor: '#ffffff',
      racket: '#ec4899',
      shoes: '#ffffff',
      height: 1.68,
      build: 0.92,
    },
  },
  {
    id: 'rios',
    name: 'マテオ・リオス',
    shortName: 'RIOS',
    country: 'ESP',
    style: '粘りの守備職人',
    note: '走り回って何でも返す。崩すにはコースと緩急が必要',
    stars: 2,
    handedness: 'left',
    attrs: attrs({ speed: 1.08, power: 0.92, control: 1.12, serve: 0.88, stamina: 1.5 }),
    brain: brain({
      tactics: 0.55,
      aggression: 0.18,
      lobLove: 0.6,
      sliceLove: 0.35,
      depth: 2,
      lapse: 0.035,
    }),
    look: {
      shirt: '#f59e0b',
      trim: '#7c2d12',
      bottoms: '#1f2937',
      skirt: false,
      skin: '#c98d63',
      hair: '#1c1310',
      hairStyle: 'long',
      headwear: 'band',
      headColor: '#ffffff',
      racket: '#fbbf24',
      shoes: '#f8fafc',
      beard: 0.85,
      height: 1.82,
      build: 1.04,
    },
  },
  {
    id: 'berg',
    name: 'ルーカス・ベルク',
    shortName: 'BERG',
    country: 'GER',
    style: 'ビッグサーバー',
    note: '高速サーブが武器。足は速くないので左右に振りたい',
    stars: 3,
    handedness: 'right',
    attrs: attrs({ speed: 0.9, power: 1.06, serve: 1.1, control: 0.95 }),
    brain: brain({ tactics: 0.5, aggression: 0.7, netRush: 0.3 }),
    look: {
      shirt: '#e2e8f0',
      trim: '#dc2626',
      bottoms: '#334155',
      skirt: false,
      skin: '#f1c7aa',
      hair: '#d9b36c',
      hairStyle: 'short',
      headwear: 'cap',
      headColor: '#dc2626',
      racket: '#111827',
      shoes: '#dc2626',
      iris: '#4f7ea8',
      beard: 0.3,
      height: 1.96,
      build: 1.1,
    },
  },
  {
    id: 'okafor',
    name: 'アマラ・オカフォー',
    shortName: 'OKAFOR',
    country: 'NGR',
    style: 'ネットラッシャー',
    note: 'すきあらば前に出てボレーで決める。ロブと足元が弱点',
    stars: 3,
    handedness: 'right',
    attrs: attrs({ speed: 1.04, power: 0.97, net: 1.25, serve: 1 }),
    brain: brain({ tactics: 0.65, aggression: 0.55, netRush: 0.85, sliceLove: 0.4, depth: 0.7 }),
    look: {
      shirt: '#10b981',
      trim: '#fde047',
      bottoms: '#064e3b',
      skirt: true,
      skin: '#7a4a2e',
      hair: '#17100c',
      hairStyle: 'bun',
      headwear: 'band',
      headColor: '#fde047',
      racket: '#fde047',
      shoes: '#ffffff',
      height: 1.76,
      build: 0.98,
    },
  },
  {
    id: 'volkova',
    name: 'イリーナ・ヴォルコワ',
    shortName: 'VOLKOVA',
    country: 'BUL',
    style: '攻撃的ベースライナー',
    note: '早いタイミングの強打で押してくる。深い球で下げたい',
    stars: 4,
    handedness: 'right',
    attrs: attrs({ speed: 1.02, power: 1.1, control: 1.04, serve: 1.02 }),
    brain: brain({ tactics: 0.72, aggression: 0.85, depth: 0.6, reaction: 0.18 }),
    look: {
      shirt: '#7c3aed',
      trim: '#f5d0fe',
      bottoms: '#4c1d95',
      skirt: true,
      skin: '#f4d3bd',
      hair: '#e8d29a',
      hairStyle: 'ponytail',
      headwear: 'none',
      headColor: '#ffffff',
      racket: '#a78bfa',
      shoes: '#f5d0fe',
      iris: '#5f8f7a',
      height: 1.83,
      build: 0.95,
    },
  },
  {
    id: 'grant',
    name: 'ヴィクター・グラント',
    shortName: 'GRANT',
    country: 'AUS',
    style: '王者',
    note: 'すべてが高水準の現チャンピオン。安易な球は見逃さない',
    stars: 5,
    handedness: 'right',
    attrs: attrs({
      speed: 1.07,
      power: 1.08,
      control: 1.16,
      serve: 1.06,
      net: 1.1,
      stamina: 1.3,
    }),
    brain: brain({
      tactics: 0.95,
      aggression: 0.6,
      netRush: 0.3,
      dropLove: 0.4,
      sliceLove: 0.35,
      reaction: 0.16,
      positionNoise: 0.08,
      lapse: 0.03,
    }),
    look: {
      shirt: '#111827',
      trim: '#d4af37',
      bottoms: '#111827',
      skirt: false,
      skin: '#e3b08c',
      hair: '#2b1d14',
      hairStyle: 'short',
      headwear: 'band',
      headColor: '#d4af37',
      racket: '#d4af37',
      shoes: '#d4af37',
      beard: 0.22,
      height: 1.88,
      build: 1.03,
    },
  },
];

export function characterById(id: string): Character {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]!;
}

// ---- 自分の選手 ----

export type PlayStyleId = 'allround' | 'power' | 'speed' | 'technique';

export interface PlayStyle {
  id: PlayStyleId;
  name: string;
  note: string;
  attrs: Attributes;
}

export const PLAY_STYLES: readonly PlayStyle[] = [
  { id: 'allround', name: 'オールラウンド', note: '偏りのない標準型', attrs: attrs({}) },
  {
    id: 'power',
    name: 'パワー',
    note: '球速とサーブが武器。足と正確さは控えめ',
    attrs: attrs({ power: 1.1, serve: 1.08, speed: 0.95, control: 0.92 }),
  },
  {
    id: 'speed',
    name: 'スピード',
    note: '足が速く疲れにくい。球は軽め',
    attrs: attrs({ speed: 1.1, stamina: 1.35, power: 0.94, serve: 0.95 }),
  },
  {
    id: 'technique',
    name: 'テクニック',
    note: '狙いどおりに打てる。ネットプレーも得意',
    attrs: attrs({ control: 1.2, net: 1.2, power: 0.95, stamina: 0.9 }),
  },
];

export const playStyleById = (id: string): PlayStyle =>
  PLAY_STYLES.find((s) => s.id === id) ?? PLAY_STYLES[0]!;

export const PLAYER_COLORS: readonly { id: string; name: string; shirt: string; trim: string }[] = [
  { id: 'white', name: 'ホワイト', shirt: '#f8fafc', trim: '#2563eb' },
  { id: 'blue', name: 'ブルー', shirt: '#2563eb', trim: '#ffffff' },
  { id: 'red', name: 'レッド', shirt: '#dc2626', trim: '#ffffff' },
  { id: 'green', name: 'グリーン', shirt: '#16a34a', trim: '#fef08a' },
  { id: 'black', name: 'ブラック', shirt: '#1f2937', trim: '#38bdf8' },
];

export function playerLook(colorId: string): Look {
  const color = PLAYER_COLORS.find((c) => c.id === colorId) ?? PLAYER_COLORS[0]!;
  return {
    shirt: color.shirt,
    trim: color.trim,
    bottoms: '#1e293b',
    skirt: false,
    skin: '#e0ac86',
    hair: '#3b2a20',
    hairStyle: 'short',
    headwear: 'none',
    headColor: color.trim,
    racket: '#dc2626',
    shoes: '#f8fafc',
    height: 1.8,
    build: 1,
  };
}

// ---- 難易度 ----

export type DifficultyId = 'easy' | 'normal' | 'hard' | 'pro';

export interface Difficulty {
  id: DifficultyId;
  name: string;
  note: string;
}

export const DIFFICULTIES: readonly Difficulty[] = [
  { id: 'easy', name: 'やさしい', note: '球が遅く、相手のミスも多い' },
  { id: 'normal', name: 'ふつう', note: '操作に慣れてきた人向け' },
  { id: 'hard', name: 'むずかしい', note: '早い準備と配球が必要' },
  { id: 'pro', name: 'プロ', note: '相手が持てる力を出し切る' },
];

interface Scaling {
  speed: number;
  power: number;
  serve: number;
  control: number;
  reaction: number;
  noise: number;
  prep: number;
  tactics: number;
  aggression: number;
  lapse: number;
}

const SCALING: Record<DifficultyId, Scaling> = {
  easy: {
    speed: 0.7,
    power: 0.78,
    serve: 0.7,
    control: 0.8,
    reaction: 0.26,
    noise: 2.6,
    prep: 0.6,
    tactics: 0.4,
    aggression: 0.5,
    lapse: 3.2,
  },
  normal: {
    speed: 0.79,
    power: 0.88,
    serve: 0.82,
    control: 0.9,
    reaction: 0.12,
    noise: 1.7,
    prep: 0.78,
    tactics: 0.7,
    aggression: 0.8,
    lapse: 2.2,
  },
  hard: {
    speed: 0.86,
    power: 0.95,
    serve: 0.92,
    control: 1,
    reaction: 0.04,
    noise: 1.2,
    prep: 0.92,
    tactics: 0.9,
    aggression: 1,
    lapse: 1.4,
  },
  pro: {
    speed: 0.9,
    power: 1.06,
    serve: 1,
    control: 1.1,
    reaction: 0,
    noise: 1,
    prep: 1.05,
    tactics: 1.05,
    aggression: 1.05,
    lapse: 1,
  },
};

/** 選手の個性に難易度をかけ合わせる */
export function scaleCharacter(
  c: Character,
  difficulty: DifficultyId,
): { attrs: Attributes; brain: Brain } {
  const k = SCALING[difficulty];
  return {
    attrs: {
      ...c.attrs,
      speed: c.attrs.speed * k.speed,
      power: c.attrs.power * k.power,
      serve: c.attrs.serve * k.serve,
      control: c.attrs.control * k.control,
    },
    brain: {
      ...c.brain,
      reaction: c.brain.reaction + k.reaction,
      positionNoise: c.brain.positionNoise * k.noise,
      prepTime: c.brain.prepTime * k.prep,
      serveNoise: c.brain.serveNoise * k.noise,
      lapse: c.brain.lapse * k.lapse,
      tactics: clamp(c.brain.tactics * k.tactics, 0, 1),
      aggression: clamp(c.brain.aggression * k.aggression, 0, 1),
    },
  };
}
