import { Sound } from './audio/sound';
import type { InputState } from './core/input';
import {
  CHARACTERS,
  characterById,
  DIFFICULTIES,
  playerLook,
  playStyleById,
  scaleCharacter,
  type Character,
  type DifficultyId,
  type Look,
} from './game/characters';
import type { Match } from './game/match';
import { Rng } from './game/rng';
import { FORMATS, type FormatId } from './game/score';
import { SURFACE_IDS, SURFACES, type SurfaceId } from './game/surfaces';
import { SaveStore, SPEED_SCALE, type MatchChoice, type Settings } from './save';
import { HumanRenderer } from './render/human/human-renderer';
import { MatchScene, type Contestant } from './scenes/match-scene';
import { PracticeScene, type PracticeMode, type PracticeResult } from './scenes/practice-scene';
import type { Scene } from './scenes/scene';
import { h } from './ui/dom';
import {
  helpScreen,
  introCard,
  matchScreen,
  pauseScreen,
  practiceResult,
  practiceScreen,
  recordsScreen,
  resultScreen,
  ROUND_NAMES,
  settingsScreen,
  titleScreen,
  tournamentScreen,
  type ResultAction,
} from './ui/screens';

/** 画面の切り替えと、試合・練習・トーナメントの流れ */
export class App {
  readonly save = new SaveStore();
  readonly sound: Sound;
  private readonly ui: HTMLElement;
  private readonly hudLayer = h('div', { class: 'layer hud-layer' });
  private readonly menuLayer = h('div', { class: 'layer menu-layer' });
  private readonly width: number;
  private readonly height: number;
  private readonly input: InputState;
  private readonly rng = new Rng();

  private scene: (Scene & { dispose?: () => void }) | null = null;
  private demo = false;
  private demoLooks: readonly Look[] = [];
  /** 選手の体を準備している間 */
  private loading = false;
  private paused = false;
  /** Esc で戻る先。null なら何もしない */
  private back: (() => void) | null = null;
  private intro: HTMLElement | null = null;

  constructor(ui: HTMLElement, input: InputState, width: number, height: number) {
    this.ui = ui;
    this.input = input;
    this.width = width;
    this.height = height;
    this.sound = new Sound(this.save.data.settings);
    this.ui.append(this.hudLayer, this.menuLayer);

    const unlock = (): void => this.sound.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('blur', () => this.autoPause());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.autoPause();
    });
    this.ui.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) this.sound.ui('select');
    });
    this.ui.addEventListener('pointerover', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b && !b.contains(e.relatedTarget as Node | null)) this.sound.ui('move');
    });
  }

  get current(): Scene | null {
    return this.scene;
  }

  start(): void {
    this.showTitle();
    void this.prepareFigures();
  }

  /** 選手の体を作る。メニューは先に出し、後ろの試合は準備ができてから見せる */
  private async prepareFigures(): Promise<void> {
    this.setLoading(true);
    // 背景に何も動いていないうちは、長めに時間を使ってよい
    await HumanRenderer.warmUp([...this.demoLooks, characterById('berg').look], 28);
    this.setLoading(false);
    const mine = playerLook(this.save.data.settings.color);
    await HumanRenderer.warmUp([mine, ...CHARACTERS.map((c) => c.look)], 6);
  }

  private setLoading(on: boolean): void {
    this.loading = on;
    document.body.classList.toggle('is-loading', on);
  }

  // ---- ループ ----

  update(dt: number): void {
    if (this.paused || this.loading || !this.scene) return;
    this.scene.update(dt, this.input);
    if (this.intro && this.scene instanceof MatchScene && !this.scene.introducing) {
      const el = this.intro;
      this.intro = null;
      el.classList.add('is-leaving');
      window.setTimeout(() => el.remove(), 400);
    }
  }

  render(ctx: CanvasRenderingContext2D, alpha: number): void {
    if (!this.loading) this.scene?.render(ctx, this.paused ? 0 : alpha);
  }

  // ---- 画面の部品 ----

  private setMenu(el: HTMLElement | null, back: (() => void) | null = null): void {
    this.menuLayer.replaceChildren(...(el ? [el] : []));
    this.menuLayer.classList.toggle('is-open', el !== null);
    this.back = back;
    document.body.classList.toggle('in-play', el === null);
    if (el) el.querySelector<HTMLElement>('.btn-primary')?.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur();
  }

  private setScene(scene: Scene & { dispose?: () => void; hud?: { root: HTMLElement } }): void {
    this.scene?.dispose?.();
    this.hudLayer.replaceChildren();
    this.intro = null;
    this.scene = scene;
    this.paused = false;
    this.setLoading(false);
    if (scene.hud) this.hudLayer.append(scene.hud.root);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' && !e.repeat) {
      e.preventDefault();
      if (this.back) {
        this.sound.ui('back');
        this.back();
      } else if (!this.demo && this.scene) this.pause();
      return;
    }
    // メニューの中は矢印キーでも選べるようにする
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.code];
    if (!step || !this.menuLayer.classList.contains('is-open')) return;
    if (e.target instanceof HTMLInputElement) return;
    const items = [...this.menuLayer.querySelectorAll<HTMLElement>('button, input')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + step + items.length) % items.length]?.focus();
    this.sound.ui('move');
  };

  private autoPause(): void {
    if (!this.demo && this.scene && !this.paused && !this.menuLayer.classList.contains('is-open')) {
      this.pause();
    }
  }

  private pause(): void {
    // 決着してから結果が出るまでの間に抜けると、勝ち上がりが保存されない
    if (this.scene instanceof MatchScene && this.scene.match.phase === 'over') return;
    this.paused = true;
    this.sound.setAmbience(0.2);
    const show = (): void => {
      const resume = (): void => {
        this.paused = false;
        this.sound.setAmbience(0.6);
        this.setMenu(null);
      };
      const tournament = this.inTournament;
      this.setMenu(
        pauseScreen({
          resume,
          settings: () =>
            this.setMenu(
              settingsScreen(this.save.data.settings, (s) => this.applySettings(s), show, null),
              show,
            ),
          help: () => this.setMenu(helpScreen(show), show),
          quit: () => this.showTitle(),
          quitNote: tournament
            ? 'この試合は最初からになる'
            : this.scene instanceof MatchScene
              ? '途中の試合は記録されない'
              : '',
        }),
        resume,
      );
    };
    show();
  }

  private applySettings(s: Settings): void {
    this.save.data.settings = s;
    this.save.save();
    this.sound.setVolumes(s);
  }

  // ---- メニュー ----

  private inTournament = false;

  private showTitle(): void {
    this.inTournament = false;
    if (!this.demo) this.startDemo();
    this.sound.setAmbience(0.5);
    const { data } = this.save;
    const home = (): void => this.showTitle();
    this.setMenu(
      titleScreen(data, {
        match: () =>
          this.setMenu(
            matchScreen(data, (c) => this.startFriendly(c), home),
            home,
          ),
        tournament: () => this.showTournament(),
        practice: () =>
          this.setMenu(
            practiceScreen(data, (mode, surface) => this.startPractice(mode, surface), home),
            home,
          ),
        records: () => this.setMenu(recordsScreen(data, home), home),
        settings: () =>
          this.setMenu(
            settingsScreen(
              data.settings,
              (s) => this.applySettings(s),
              home,
              () => this.save.resetRecords(),
            ),
            home,
          ),
        help: () => this.setMenu(helpScreen(home), home),
      }),
    );
  }

  /** タイトルの後ろで流す CPU 同士の試合 */
  private startDemo(): void {
    const a = this.rng.pick(CHARACTERS);
    const b = this.rng.pick(CHARACTERS.filter((c) => c !== a));
    const scene = new MatchScene(
      {
        contestants: [cpuContestant(a, 'pro'), cpuContestant(b, 'pro')],
        format: FORMATS.short,
        surface: this.rng.pick(SURFACE_IDS),
        speed: SPEED_SCALE.standard,
        assist: false,
        autoSide: true,
        replay: false,
        guide: false,
        onOver: () => {
          if (this.demo) window.setTimeout(() => this.demo && this.startDemo(), 3000);
        },
      },
      this.width,
      this.height,
      null,
    );
    this.demoLooks = [a.look, b.look];
    this.setScene(scene);
    scene.hud.root.remove();
    this.demo = true;
  }

  // ---- 試合 ----

  private me(): Contestant {
    const s = this.save.data.settings;
    return {
      name: s.name,
      shortName: 'PLAYER',
      look: playerLook(s.color),
      attrs: playStyleById(s.style).attrs,
      handedness: s.handedness,
      brain: null,
    };
  }

  private startMatch(
    choice: MatchChoice,
    heading: string,
    onOver: (match: Match, scene: MatchScene) => void,
  ): void {
    const { settings, records } = this.save.data;
    const c = characterById(choice.opponent);
    const me = this.me();
    const scene: MatchScene = new MatchScene(
      {
        contestants: [me, cpuContestant(c, choice.difficulty)],
        format: FORMATS[choice.format],
        surface: choice.surface,
        speed: SPEED_SCALE[settings.speed],
        assist: settings.assist,
        autoSide: settings.autoSide,
        replay: settings.replay,
        guide: records.played < 3,
        onOver: (match) => {
          const won = match.score.winner === 0;
          this.record(match, c.id);
          this.sound.jingle(won);
          if (won) scene.view.particles.confetti(260);
          scene.view.shiftTo(-290);
          this.sound.applause(1);
          window.setTimeout(() => {
            if (this.scene === scene) onOver(match, scene);
          }, 1800);
        },
      },
      this.width,
      this.height,
      this.sound,
    );
    this.demo = false;
    this.setScene(scene);
    this.setMenu(null);
    const surface = SURFACES[choice.surface];
    this.intro = introCard(
      { name: me.name, note: playStyleById(settings.style).name, look: me.look },
      { name: c.name, note: c.style, look: c.look },
      heading,
      `${surface.venue}・${surface.name}・${FORMATS[choice.format].name}`,
    );
    this.hudLayer.append(this.intro);
  }

  private startFriendly(choice: MatchChoice): void {
    this.save.data.lastMatch = { ...choice };
    this.save.save();
    const difficulty = DIFFICULTIES.find((d) => d.id === choice.difficulty)!.name;
    this.startMatch(choice, `エキシビション（${difficulty}）`, (match) => {
      this.showResult(match, choice.opponent, '', [
        { label: 'もう一度対戦', run: () => this.startFriendly(choice) },
        { label: 'メニューへ', run: () => this.showTitle() },
      ]);
    });
  }

  private showResult(match: Match, opponent: string, note: string, actions: ResultAction[]): void {
    const won = match.score.winner === 0;
    const names = [this.save.data.settings.name, characterById(opponent).name] as const;
    const last = actions[actions.length - 1]!;
    this.setMenu(resultScreen(match, names, won ? 'YOU WIN' : 'YOU LOSE', note, actions), last.run);
  }

  private record(match: Match, opponent: string): void {
    const r = this.save.data.records;
    const [me] = match.stats;
    const won = match.score.winner === 0;
    r.played++;
    if (won) r.won++;
    r.streak = won ? r.streak + 1 : 0;
    r.bestStreak = Math.max(r.bestStreak, r.streak);
    r.aces += me.aces;
    r.winners += me.winners;
    r.topServe = Math.max(r.topServe, me.topServe);
    r.longestRally = Math.max(r.longestRally, match.longestRally);
    const v = r.versus[opponent] ?? [0, 0];
    r.versus[opponent] = won ? [v[0] + 1, v[1]] : [v[0], v[1] + 1];
    this.save.save();
  }

  // ---- トーナメント ----

  private showTournament(): void {
    const { data } = this.save;
    const home = (): void => this.showTitle();
    this.setMenu(
      tournamentScreen(
        data,
        (surface, difficulty, format) => {
          this.newTournament(surface, difficulty, format);
          this.showTournament();
        },
        () => this.playRound(),
        () => {
          data.tournament = null;
          this.save.save();
          this.showTournament();
        },
        home,
      ),
      home,
    );
  }

  private newTournament(surface: SurfaceId, difficulty: DifficultyId, format: FormatId): void {
    const first = this.rng.pick(['aoi', 'rios']);
    const second = this.rng.pick(['berg', 'okafor']);
    const opponents = [first, second, 'volkova', 'grant'];
    this.save.data.tournament = {
      difficulty,
      format,
      round: 0,
      opponents,
      surfaces: opponents.map(() => surface),
    };
    this.save.save();
  }

  private playRound(): void {
    const t = this.save.data.tournament;
    if (!t) return;
    this.inTournament = true;
    const choice: MatchChoice = {
      opponent: t.opponents[t.round]!,
      difficulty: t.difficulty,
      format: t.format,
      surface: t.surfaces[t.round]!,
    };
    this.startMatch(choice, `トーナメント ${ROUND_NAMES[t.round]}`, (match) => {
      const { data } = this.save;
      const won = match.score.winner === 0;
      const menu: ResultAction = { label: 'メニューへ', run: () => this.showTitle() };
      if (!won) {
        data.tournament = null;
        this.save.save();
        this.showResult(match, choice.opponent, `${ROUND_NAMES[t.round]}で敗退`, [
          { label: 'もう一度エントリー', run: () => this.backToTournament() },
          menu,
        ]);
        return;
      }
      if (t.round + 1 >= t.opponents.length) {
        data.tournament = null;
        data.records.titles[t.difficulty] = (data.records.titles[t.difficulty] ?? 0) + 1;
        this.save.save();
        this.showResult(match, choice.opponent, '優勝おめでとう！', [menu]);
        return;
      }
      t.round++;
      this.save.save();
      this.showResult(match, choice.opponent, `${ROUND_NAMES[t.round]}に進出`, [
        { label: '次の試合へ', run: () => this.backToTournament() },
        menu,
      ]);
    });
  }

  private backToTournament(): void {
    this.showTitle();
    this.showTournament();
  }

  // ---- 練習 ----

  private startPractice(mode: PracticeMode, surface: SurfaceId): void {
    const { data } = this.save;
    const s = data.settings;
    const me = this.me();
    const r = data.records;
    const best = { tutorial: 0, rally: r.rallyBest, target: r.targetBest, serve: r.serveBest }[
      mode
    ];
    const scene = new PracticeScene(
      {
        mode,
        surface,
        attrs: me.attrs,
        look: me.look,
        handedness: me.handedness,
        speed: SPEED_SCALE[s.speed] * (mode === 'tutorial' ? 0.9 : 1),
        assist: s.assist,
        autoSide: s.autoSide,
        best,
        onBest: (m, score) => {
          if (m === 'rally') r.rallyBest = score;
          if (m === 'target') r.targetBest = score;
          if (m === 'serve') r.serveBest = score;
          this.save.save();
        },
        onOver: (result) =>
          window.setTimeout(() => {
            if (this.scene === scene) this.showPracticeResult(result, surface, best);
          }, 1200),
      },
      this.width,
      this.height,
      this.sound,
    );
    this.demo = false;
    this.setScene(scene);
    this.setMenu(null);
  }

  private showPracticeResult(result: PracticeResult, surface: SurfaceId, best: number): void {
    const home = (): void => this.showTitle();
    const menu: ResultAction = { label: 'メニューへ', run: home };
    if (result.mode === 'tutorial') {
      this.save.data.tutorialDone = true;
      this.save.save();
      this.setMenu(
        practiceResult(
          'チュートリアル完了',
          '基本はこれで全部。まずは「やさしい」の葵と試合をしてみよう。',
          [
            {
              label: '葵と試合をする',
              run: () =>
                this.startFriendly({
                  opponent: 'aoi',
                  difficulty: 'easy',
                  format: 'short',
                  surface: 'hard',
                }),
            },
            menu,
          ],
        ),
        home,
      );
      return;
    }
    const isBest = result.score > best;
    this.setMenu(
      practiceResult(
        `${result.score} 点`,
        isBest ? '自己ベスト更新！' : `自己ベストは ${best} 点`,
        [{ label: 'もう一度', run: () => this.startPractice(result.mode, surface) }, menu],
      ),
      home,
    );
  }
}

function cpuContestant(c: Character, difficulty: DifficultyId): Contestant {
  const { attrs, brain } = scaleCharacter(c, difficulty);
  return {
    name: c.name,
    shortName: c.shortName,
    look: c.look,
    attrs,
    handedness: c.handedness,
    brain,
  };
}
