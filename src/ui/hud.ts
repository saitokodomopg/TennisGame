import { pointLabel, pointStake, type PlayerId, type Score } from '../game/score';
import { h, replay, setText } from './dom';

export type CallTone = 'good' | 'bad' | 'info' | 'big';

interface Row {
  root: HTMLElement;
  serve: HTMLElement;
  sets: HTMLElement;
  games: HTMLElement;
  points: HTMLElement;
}

/** 試合中の表示：スコア・コール・球速・スタミナ・操作の案内 */
export class Hud {
  readonly root: HTMLElement;
  private readonly board: HTMLElement;
  private readonly rows: [Row, Row];
  private readonly stake: HTMLElement;
  private readonly callout: HTMLElement;
  private readonly calloutSub: HTMLElement;
  private readonly speed: HTMLElement;
  private readonly speedValue: HTMLElement;
  private readonly speedName: HTMLElement;
  private readonly feedback: HTMLElement;
  private readonly staminaBar: HTMLElement;
  private readonly stamina: HTMLElement;
  private readonly shotName: HTMLElement;
  private readonly prompt: HTMLElement;
  private readonly rally: HTMLElement;
  private readonly replayTag: HTMLElement;
  private promptText = '';
  private timers = new Map<HTMLElement, number>();

  constructor(names: readonly [string, string], colors: readonly [string, string]) {
    const row = (id: PlayerId): Row => {
      const serve = h('span', { class: 'sb-serve' });
      const sets = h('span', { class: 'sb-sets' });
      const games = h('span', { class: 'sb-games', text: '0' });
      const points = h('span', { class: 'sb-points', text: '0' });
      const root = h(
        'div',
        { class: 'sb-row' },
        h('span', { class: 'sb-color', style: { background: colors[id] } }),
        h('span', { class: 'sb-name', text: names[id] }),
        serve,
        sets,
        games,
        points,
      );
      return { root, serve, sets, games, points };
    };
    this.rows = [row(0), row(1)];
    this.stake = h('div', { class: 'sb-stake' });
    this.board = h(
      'div',
      { class: 'scoreboard' },
      this.rows[0].root,
      this.rows[1].root,
      this.stake,
    );
    this.calloutSub = h('div', { class: 'call-sub' });
    this.callout = h(
      'div',
      { class: 'callout' },
      h('div', { class: 'call-main' }),
      this.calloutSub,
    );
    this.speedValue = h('span', { class: 'speed-value' });
    this.speedName = h('div', { class: 'speed-name' });
    this.speed = h(
      'div',
      { class: 'speed' },
      h('div', {}, this.speedValue, h('span', { class: 'speed-unit', text: 'km/h' })),
      this.speedName,
    );
    this.feedback = h('div', { class: 'feedback' });
    this.staminaBar = h('div', { class: 'stamina-bar' });
    this.shotName = h('div', { class: 'shot-name' });
    this.stamina = h(
      'div',
      { class: 'stamina' },
      this.shotName,
      h('div', { class: 'stamina-label', text: 'スタミナ' }),
      h('div', { class: 'stamina-track' }, this.staminaBar),
    );
    this.prompt = h('div', { class: 'prompt' });
    this.rally = h('div', { class: 'rally' });
    this.replayTag = h('div', { class: 'replay-tag', text: 'REPLAY' });
    this.root = h(
      'div',
      { class: 'hud' },
      this.board,
      this.callout,
      this.speed,
      this.feedback,
      this.stamina,
      this.prompt,
      this.rally,
      this.replayTag,
    );
  }

  hideBoard(): void {
    this.board.style.display = 'none';
  }

  setScore(score: Score, secondServe: boolean): void {
    for (const id of [0, 1] as const) {
      const r = this.rows[id];
      r.root.classList.toggle('is-serving', score.server === id && score.winner === null);
      const sets = score.sets.map((s) => String(s[id])).join(' ');
      setText(r.sets, sets);
      setText(
        r.games,
        score.winner !== null || score.format.tiebreakOnly ? '' : String(score.games[id]),
      );
      r.points.hidden = score.winner !== null;
      setText(r.points, pointLabel(score, id));
    }
    const stake = pointStake(score);
    let text = '';
    if (stake) {
      const names = {
        match: 'マッチポイント',
        set: 'セットポイント',
        break: 'ブレークポイント',
        game: '',
      };
      text = names[stake.kind];
    }
    if (secondServe) text = text ? `${text}・セカンドサーブ` : 'セカンドサーブ';
    if (!text && score.tiebreak && !score.format.tiebreakOnly) text = 'タイブレーク';
    setText(this.stake, text);
    this.stake.classList.toggle('is-on', text !== '');
    this.stake.classList.toggle('is-hot', stake?.kind === 'match' || stake?.kind === 'set');
  }

  private showFor(el: HTMLElement, seconds: number): void {
    replay(el, 'is-on');
    clearTimeout(this.timers.get(el));
    this.timers.set(
      el,
      window.setTimeout(() => el.classList.remove('is-on'), seconds * 1000),
    );
  }

  call(main: string, sub = '', tone: CallTone = 'info', seconds = 1.7): void {
    setText(this.callout.firstElementChild as HTMLElement, main);
    setText(this.calloutSub, sub);
    this.callout.dataset['tone'] = tone;
    this.showFor(this.callout, seconds);
  }

  clearCall(): void {
    this.callout.classList.remove('is-on');
  }

  showSpeed(metersPerSecond: number, name: string): void {
    setText(this.speedValue, String(Math.round(metersPerSecond * 3.6)));
    setText(this.speedName, name);
    this.showFor(this.speed, 2.2);
  }

  /** 打った直後の評価を、選手の頭の上に出す */
  showFeedback(text: string, tone: 'perfect' | 'good' | 'warn', x: number, y: number): void {
    setText(this.feedback, text);
    this.feedback.dataset['tone'] = tone;
    this.feedback.style.left = `${x}px`;
    this.feedback.style.top = `${y}px`;
    this.showFor(this.feedback, 0.9);
  }

  setStamina(value: number, visible = true): void {
    this.stamina.style.display = visible ? '' : 'none';
    this.staminaBar.style.transform = `scaleX(${Math.max(value, 0) / 100})`;
    this.staminaBar.classList.toggle('is-low', value < 30);
  }

  setShotName(text: string): void {
    setText(this.shotName, text);
    this.shotName.classList.toggle('is-on', text !== '');
  }

  setPrompt(text: string): void {
    if (text === this.promptText) return;
    this.promptText = text;
    this.prompt.replaceChildren(
      // [キー] と書いた部分をキーの形で見せる
      ...text
        .split(/(\[[^\]]+\])/)
        .filter(Boolean)
        .map((part) =>
          part.startsWith('[') ? h('kbd', { text: part.slice(1, -1) }) : h('span', { text: part }),
        ),
    );
    this.prompt.classList.toggle('is-on', text !== '');
  }

  setRally(count: number, always = false): void {
    const on = always || count >= 5;
    this.rally.classList.toggle('is-on', on);
    if (on) setText(this.rally, `ラリー ${count}`);
  }

  setReplay(on: boolean): void {
    this.replayTag.classList.toggle('is-on', on);
    this.root.classList.toggle('in-replay', on);
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.root.remove();
  }
}
