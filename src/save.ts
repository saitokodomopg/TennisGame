import type { DifficultyId, PlayStyleId } from './game/characters';
import type { FormatId } from './game/score';
import type { SurfaceId } from './game/surfaces';

export interface Settings {
  name: string;
  style: PlayStyleId;
  color: string;
  handedness: 'right' | 'left';
  /** 落ちる地点・立つ位置・狙いの輪の表示 */
  assist: boolean;
  /** 打つ側（フォア / バック）を自動で選ぶ */
  autoSide: boolean;
  /** ゲーム全体の速さ */
  speed: 'slow' | 'standard' | 'real';
  replay: boolean;
  effects: number;
  crowd: number;
  umpire: boolean;
}

export interface MatchChoice {
  opponent: string;
  difficulty: DifficultyId;
  format: FormatId;
  surface: SurfaceId;
}

export interface TournamentState {
  difficulty: DifficultyId;
  format: FormatId;
  /** 次に戦う回戦（0 始まり） */
  round: number;
  opponents: string[];
  surfaces: SurfaceId[];
}

export interface Records {
  played: number;
  won: number;
  streak: number;
  bestStreak: number;
  aces: number;
  winners: number;
  longestRally: number;
  /** m/s */
  topServe: number;
  titles: Partial<Record<DifficultyId, number>>;
  /** 相手ごとの [勝ち, 負け] */
  versus: Record<string, [number, number]>;
  targetBest: number;
  serveBest: number;
  rallyBest: number;
}

export interface SaveData {
  version: 1;
  settings: Settings;
  lastMatch: MatchChoice;
  tournament: TournamentState | null;
  records: Records;
  tutorialDone: boolean;
}

const KEY = 'tennis-game';

export const DEFAULT_SAVE: SaveData = {
  version: 1,
  settings: {
    name: 'あなた',
    style: 'allround',
    color: 'white',
    handedness: 'right',
    assist: true,
    autoSide: true,
    speed: 'standard',
    replay: true,
    effects: 0.8,
    crowd: 0.7,
    umpire: true,
  },
  lastMatch: { opponent: 'aoi', difficulty: 'easy', format: 'short', surface: 'hard' },
  tournament: null,
  records: {
    played: 0,
    won: 0,
    streak: 0,
    bestStreak: 0,
    aces: 0,
    winners: 0,
    longestRally: 0,
    topServe: 0,
    titles: {},
    versus: {},
    targetBest: 0,
    serveBest: 0,
    rallyBest: 0,
  },
  tutorialDone: false,
};

/** 保存された内容を読み込む。壊れていたり古かったりする項目は初期値で補う */
export function parseSave(text: string | null): SaveData {
  const base = structuredClone(DEFAULT_SAVE);
  if (!text) return base;
  try {
    const data = JSON.parse(text) as Partial<SaveData>;
    if (typeof data !== 'object' || data === null || data.version !== 1) return base;
    return {
      ...base,
      ...data,
      settings: { ...base.settings, ...data.settings },
      lastMatch: { ...base.lastMatch, ...data.lastMatch },
      records: { ...base.records, ...data.records },
    };
  } catch {
    return base;
  }
}

/** 設定と戦績をブラウザに保存する。保存できない環境でも遊べるようにする */
export class SaveStore {
  data: SaveData;

  constructor() {
    let text: string | null = null;
    try {
      text = localStorage.getItem(KEY);
    } catch {
      // プライベートモードなどで使えない場合は、その場限りの設定で遊ぶ
    }
    this.data = parseSave(text);
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // 保存できなくても続ける
    }
  }

  resetRecords(): void {
    this.data.records = structuredClone(DEFAULT_SAVE.records);
    this.data.tournament = null;
    this.save();
  }
}

export const SPEED_SCALE: Record<Settings['speed'], number> = {
  slow: 0.72,
  standard: 0.88,
  real: 1,
};
