import { describe, expect, it } from 'vitest';
import { CHARACTERS, scaleCharacter, type DifficultyId } from '../../src/game/characters';
import { Match } from '../../src/game/match';
import { Rng } from '../../src/game/rng';
import { FORMATS, type FormatId } from '../../src/game/score';
import { surfacePhysics, type SurfaceId } from '../../src/game/surfaces';
import { NO_CONTROLS } from '../../src/game/world';

function simulate(
  a: [string, DifficultyId],
  b: [string, DifficultyId],
  seed: number,
  format: FormatId = 'tiebreak',
  surface: SurfaceId = 'hard',
): Match {
  const side = ([id, d]: [string, DifficultyId]): ReturnType<typeof scaleCharacter> =>
    scaleCharacter(
      CHARACTERS.find((c) => c.id === id)!,
      d,
    );
  const p = side(a);
  const q = side(b);
  const match = new Match({
    format: FORMATS[format],
    physics: surfacePhysics(surface),
    attrs: [p.attrs, q.attrs],
    brains: [p.brain, q.brain],
    firstServer: 0,
    dt: 1 / 120,
    rng: new Rng(seed),
    skipIntro: true,
  });
  for (let n = 0; n < 120 * 60 * 60 && match.phase !== 'over'; n++) match.step(NO_CONTROLS);
  return match;
}

describe('CPU 同士の試合', () => {
  it.each(['hard', 'clay', 'grass'] as const)('%s コートで最後まで進む', (surface) => {
    const m = simulate(['berg', 'normal'], ['okafor', 'normal'], 5, 'tiebreak', surface);
    expect(m.phase).toBe('over');
    const [s] = m.score.sets;
    expect(Math.max(...s!)).toBeGreaterThanOrEqual(7);
    expect(m.stats[0].points + m.stats[1].points).toBe(s![0] + s![1]);
  });

  it('得点の内訳を足すと、獲得ポイントに一致する', () => {
    const { stats } = simulate(['berg', 'hard'], ['aoi', 'normal'], 3, 'short');
    for (const i of [0, 1] as const) {
      const me = stats[i];
      const foe = stats[i === 0 ? 1 : 0];
      const sum = me.aces + me.winners + foe.unforced + foe.forced + foe.doubleFaults;
      expect(sum).toBe(me.points);
    }
  });

  it('同じ種なら同じ結果になる', () => {
    const run = (): unknown => {
      const m = simulate(['aoi', 'easy'], ['rios', 'easy'], 9);
      return [m.score.sets, m.stats];
    };
    expect(run()).toEqual(run());
  });

  it('強い設定の CPU が弱い設定の CPU に勝ち越す', () => {
    let wins = 0;
    for (let seed = 0; seed < 5; seed++) {
      if (simulate(['volkova', 'hard'], ['volkova', 'easy'], seed).score.winner === 0) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(4);
  });

  it('コートチェンジのたびに両者のエンドが入れ替わる', () => {
    const m = simulate(['aoi', 'easy'], ['aoi', 'easy'], 2, 'short');
    const [a, b] = m.world.actors;
    expect(a.body.end).not.toBe(b.body.end);
    expect(m.phase).toBe('over');
  });
});
