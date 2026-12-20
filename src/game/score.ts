export type PlayerId = 0 | 1;
export const other = (id: PlayerId): PlayerId => (id === 0 ? 1 : 0);

export type FormatId = 'tiebreak' | 'short' | 'oneSet' | 'threeSets';

export interface MatchFormat {
  id: FormatId;
  name: string;
  note: string;
  gamesPerSet: number;
  setsToWin: number;
  /** 試合全体が 1 回のタイブレークだけ */
  tiebreakOnly: boolean;
}

export const FORMATS: Record<FormatId, MatchFormat> = {
  tiebreak: {
    id: 'tiebreak',
    name: 'タイブレーク',
    note: '7ポイント先取・約5分',
    gamesPerSet: 1,
    setsToWin: 1,
    tiebreakOnly: true,
  },
  short: {
    id: 'short',
    name: 'ショート',
    note: '3ゲーム先取・約10分',
    gamesPerSet: 3,
    setsToWin: 1,
    tiebreakOnly: false,
  },
  oneSet: {
    id: 'oneSet',
    name: '1セット',
    note: '6ゲーム先取・約20分',
    gamesPerSet: 6,
    setsToWin: 1,
    tiebreakOnly: false,
  },
  threeSets: {
    id: 'threeSets',
    name: '3セット',
    note: '2セット先取・約50分',
    gamesPerSet: 6,
    setsToWin: 2,
    tiebreakOnly: false,
  },
};

export const FORMAT_IDS: readonly FormatId[] = ['tiebreak', 'short', 'oneSet', 'threeSets'];

type Pair = readonly [number, number];

export interface Score {
  format: MatchFormat;
  points: Pair;
  games: Pair;
  /** 終わったセットのゲーム数 */
  sets: readonly Pair[];
  /** 今のゲーム（タイブレークなら今のポイント）のサーバー */
  server: PlayerId;
  tiebreak: boolean;
  /** タイブレークの最初のサーバー */
  tiebreakFirst: PlayerId;
  winner: PlayerId | null;
}

export interface ScoreChange {
  score: Score;
  game: boolean;
  set: boolean;
  match: boolean;
  /** このポイントでブレークした */
  broke: boolean;
  tiebreakStarts: boolean;
  changeEnds: boolean;
}

export function newScore(format: MatchFormat, server: PlayerId): Score {
  return {
    format,
    points: [0, 0],
    games: [0, 0],
    sets: [],
    server,
    tiebreak: format.tiebreakOnly,
    tiebreakFirst: server,
    winner: null,
  };
}

const bump = (p: Pair, id: PlayerId): Pair => (id === 0 ? [p[0] + 1, p[1]] : [p[0], p[1] + 1]);

export function setsWon(s: Score, id: PlayerId): number {
  return s.sets.filter((set) => set[id] > set[other(id)]).length;
}

/** タイブレークの n ポイント目（0 始まり）のサーバー：最初だけ 1 本、以降 2 本ずつ */
function tiebreakServer(first: PlayerId, n: number): PlayerId {
  return Math.floor((n + 1) / 2) % 2 === 0 ? first : other(first);
}

export function awardPoint(s: Score, id: PlayerId): ScoreChange {
  const opp = other(id);
  const points = bump(s.points, id);
  const target = s.tiebreak ? 7 : 4;
  const total = points[0] + points[1];
  const gameWon = points[id] >= target && points[id] - points[opp] >= 2;

  if (!gameWon) {
    return {
      score: {
        ...s,
        points,
        server: s.tiebreak ? tiebreakServer(s.tiebreakFirst, total) : s.server,
      },
      game: false,
      set: false,
      match: false,
      broke: false,
      tiebreakStarts: false,
      changeEnds: s.tiebreak && total % 6 === 0,
    };
  }

  const games = bump(s.games, id);
  const n = s.format.gamesPerSet;
  const setWon = s.tiebreak || (games[id] >= n && games[id] - games[opp] >= 2);
  const nextServer = s.tiebreak ? other(s.tiebreakFirst) : other(s.server);
  const broke = !s.tiebreak && s.server !== id;
  const changeEnds = (games[0] + games[1]) % 2 === 1;

  if (!setWon) {
    const tiebreakStarts = games[0] === n && games[1] === n;
    return {
      score: {
        ...s,
        points: [0, 0],
        games,
        server: nextServer,
        tiebreak: tiebreakStarts,
        tiebreakFirst: nextServer,
      },
      game: true,
      set: false,
      match: false,
      broke,
      tiebreakStarts,
      changeEnds,
    };
  }

  // タイブレークだけの試合では、ゲーム数の代わりにポイントを記録する
  const sets = [...s.sets, s.format.tiebreakOnly ? points : games];
  const next: Score = {
    ...s,
    points: [0, 0],
    games: [0, 0],
    sets,
    server: nextServer,
    tiebreak: false,
    tiebreakFirst: nextServer,
  };
  const match = setsWon(next, id) >= s.format.setsToWin;
  if (match) next.winner = id;
  return {
    score: next,
    game: true,
    set: true,
    match,
    broke,
    tiebreakStarts: false,
    changeEnds: changeEnds && !match,
  };
}

/** 次のポイントをどちら側から打つか（合計が偶数ならデュースサイド） */
export function serveCourt(s: Score): 'deuce' | 'ad' {
  return (s.points[0] + s.points[1]) % 2 === 0 ? 'deuce' : 'ad';
}

const LABELS = ['0', '15', '30', '40'] as const;

export function pointLabel(s: Score, id: PlayerId): string {
  const me = s.points[id];
  const opp = s.points[other(id)];
  if (s.tiebreak) return String(me);
  if (me >= 3 && opp >= 3) return me > opp ? 'Ad' : '40';
  return LABELS[Math.min(me, 3)]!;
}

/** 次の 1 ポイントの重み。どちらかが取れば決まるものを、大きい順に 1 つ返す */
export function pointStake(
  s: Score,
): { kind: 'match' | 'set' | 'break' | 'game'; for: PlayerId } | null {
  if (s.winner !== null) return null;
  const a = awardPoint(s, 0);
  const b = awardPoint(s, 1);
  if (a.match) return { kind: 'match', for: 0 };
  if (b.match) return { kind: 'match', for: 1 };
  if (a.set) return { kind: 'set', for: 0 };
  if (b.set) return { kind: 'set', for: 1 };
  if (a.broke) return { kind: 'break', for: 0 };
  if (b.broke) return { kind: 'break', for: 1 };
  if (a.game) return { kind: 'game', for: 0 };
  if (b.game) return { kind: 'game', for: 1 };
  return null;
}

/** 審判のコール（英語）。サーバーの得点を先に言う */
export function umpireCall(s: Score, names: readonly [string, string]): string {
  const sv = s.server;
  const a = s.points[sv];
  const b = s.points[other(sv)];
  if (s.tiebreak) {
    if (a === b) return `${a} all`;
    const lead: PlayerId = s.points[0] > s.points[1] ? 0 : 1;
    return `${s.points[lead]} ${s.points[other(lead)]}, ${names[lead]}`;
  }
  const words = ['love', 'fifteen', 'thirty', 'forty'];
  if (a >= 3 && b >= 3) {
    if (a === b) return 'Deuce';
    return `Advantage ${names[a > b ? sv : other(sv)]}`;
  }
  if (a === b) return `${words[a]} all`;
  return `${words[a]}, ${words[b]}`;
}
