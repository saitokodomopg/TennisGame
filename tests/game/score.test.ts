import { describe, expect, it } from 'vitest';
import {
  awardPoint,
  FORMATS,
  newScore,
  pointLabel,
  pointStake,
  serveCourt,
  umpireCall,
  type FormatId,
  type PlayerId,
  type Score,
  type ScoreChange,
} from '../../src/game/score';

/** '0' と '1' の並びの順にポイントを与える */
function play(s: Score, points: string): ScoreChange {
  let last: ScoreChange | null = null;
  for (const p of points) {
    last = awardPoint(last?.score ?? s, Number(p) as PlayerId);
  }
  return last!;
}
const start = (id: FormatId, server: PlayerId = 0): Score => newScore(FORMATS[id], server);
const game = (id: PlayerId): string => String(id).repeat(4);

describe('ゲーム', () => {
  it('0, 15, 30, 40 と進み、4 ポイント目で取れる', () => {
    const s = start('oneSet');
    expect(pointLabel(play(s, '0').score, 0)).toBe('15');
    expect(pointLabel(play(s, '00').score, 0)).toBe('30');
    expect(pointLabel(play(s, '000').score, 0)).toBe('40');
    const won = play(s, '0000');
    expect(won.game).toBe(true);
    expect(won.score.games).toEqual([1, 0]);
    expect(won.score.server).toBe(1);
  });

  it('デュースからは 2 ポイント差が必要', () => {
    const s = start('oneSet');
    const deuce = play(s, '000111').score;
    expect([pointLabel(deuce, 0), pointLabel(deuce, 1)]).toEqual(['40', '40']);
    const ad = play(deuce, '1').score;
    expect([pointLabel(ad, 0), pointLabel(ad, 1)]).toEqual(['40', 'Ad']);
    expect(play(ad, '0').game).toBe(false);
    expect(play(ad, '1').game).toBe(true);
  });

  it('相手のサービスゲームを取るとブレークになる', () => {
    expect(play(start('oneSet', 0), '1111').broke).toBe(true);
    expect(play(start('oneSet', 0), '0000').broke).toBe(false);
  });

  it('ポイントの合計が偶数ならデュースサイドから打つ', () => {
    const s = start('oneSet');
    expect(serveCourt(s)).toBe('deuce');
    expect(serveCourt(play(s, '0').score)).toBe('ad');
    expect(serveCourt(play(s, '01').score)).toBe('deuce');
  });
});

describe('セットと試合', () => {
  const games = (order: string): string =>
    [...order].map((c) => game(Number(c) as PlayerId)).join('');

  it('6-4 で取れ、6-5 では続き、7-5 で取れる', () => {
    const s = start('oneSet');
    expect(play(s, games('0101010100')).match).toBe(true);
    const sixFive = play(s, games('01010101010'));
    expect(sixFive.score.games).toEqual([6, 5]);
    expect(sixFive.set).toBe(false);
    const end = play(sixFive.score, games('0'));
    expect(end.match).toBe(true);
    expect(end.score.sets).toEqual([[7, 5]]);
  });

  it('6-6 でタイブレークに入り、2 ポイント差で 7 点取ると 7-6 で終わる', () => {
    const r = play(start('oneSet'), games('010101010101'));
    expect(r.tiebreakStarts).toBe(true);
    const s = r.score;
    expect(s.tiebreak).toBe(true);
    const close = play(s, '010101010101').score;
    expect(close.points).toEqual([6, 6]);
    expect(play(close, '0').match).toBe(false);
    const end = play(close, '00');
    expect(end.match).toBe(true);
    expect(end.score.sets).toEqual([[7, 6]]);
  });

  it('タイブレークのサーブは 1 本、以降 2 本ずつ交代する', () => {
    let s = start('tiebreak', 0);
    const servers: PlayerId[] = [];
    for (let i = 0; i < 7; i++) {
      servers.push(s.server);
      s = awardPoint(s, (i % 2) as PlayerId).score;
    }
    expect(servers).toEqual([0, 1, 1, 0, 0, 1, 1]);
  });

  it('3 セットマッチは 2 セット先取で終わる', () => {
    const first = play(start('threeSets'), games('000000'));
    expect(first.set).toBe(true);
    expect(first.match).toBe(false);
    expect(play(first.score, games('000000')).match).toBe(true);
  });

  it('ゲーム数の合計が奇数のときにコートを替える', () => {
    const one = play(start('oneSet'), games('0'));
    expect(one.changeEnds).toBe(true);
    expect(play(one.score, games('1')).changeEnds).toBe(false);
    expect(play(start('tiebreak'), '010101').changeEnds).toBe(true);
  });
});

describe('表示', () => {
  it('試合・ブレークのかかったポイントがわかる', () => {
    expect(pointStake(start('oneSet'))).toBeNull();
    expect(pointStake(play(start('oneSet'), '111').score)).toEqual({ kind: 'break', for: 1 });
    expect(pointStake(play(start('tiebreak'), '000000').score)).toEqual({ kind: 'match', for: 0 });
  });

  it('審判はサーバーの得点から先に言う', () => {
    const names = ['A', 'B'] as const;
    expect(umpireCall(play(start('oneSet', 1), '0').score, names)).toBe('love, fifteen');
    expect(umpireCall(play(start('oneSet'), '000111').score, names)).toBe('Deuce');
    expect(umpireCall(play(start('oneSet'), '0001110').score, names)).toBe('Advantage A');
  });
});
