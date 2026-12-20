import {
  CHARACTERS,
  characterById,
  DIFFICULTIES,
  PLAY_STYLES,
  PLAYER_COLORS,
  playerLook,
  type Character,
  type DifficultyId,
} from '../game/characters';
import type { Match } from '../game/match';
import { FORMAT_IDS, FORMATS, type FormatId } from '../game/score';
import { SURFACE_IDS, SURFACES, type SurfaceId } from '../game/surfaces';
import type { MatchChoice, SaveData, Settings, TournamentState } from '../save';
import type { PracticeMode } from '../scenes/practice-scene';
import { h } from './dom';
import { portrait } from './portrait';

export const ROUND_NAMES = ['1回戦', '準々決勝', '準決勝', '決勝'] as const;

const kmh = (metersPerSecond: number): string => `${Math.round(metersPerSecond * 3.6)} km/h`;

type ButtonKind = 'primary' | 'plain' | 'ghost';

export function button(
  label: string,
  onClick: () => void,
  kind: ButtonKind = 'plain',
  sub?: string,
): HTMLButtonElement {
  return h(
    'button',
    { class: `btn btn-${kind}`, onclick: onClick, attrs: { type: 'button' } },
    h('span', { class: 'btn-label', text: label }),
    sub !== undefined && h('span', { class: 'btn-sub', text: sub }),
  );
}

/** どれか 1 つを選ぶ並び */
function choices<T extends string>(
  label: string,
  items: readonly { id: T; name: string; note?: string }[],
  selected: T,
  onChange: (id: T) => void,
): HTMLElement {
  const note = h('div', { class: 'choice-note' });
  const show = (id: T): void => {
    note.textContent = items.find((i) => i.id === id)?.note ?? '';
  };
  const buttons = items.map((item) =>
    h('button', {
      class: 'choice',
      text: item.name,
      attrs: { type: 'button', 'aria-pressed': String(item.id === selected) },
      onclick: () => {
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(items[i]!.id === item.id)));
        show(item.id);
        onChange(item.id);
      },
    }),
  );
  show(selected);
  return h(
    'div',
    { class: 'field' },
    h('div', { class: 'field-label', text: label }),
    h('div', { class: 'choice-row', attrs: { role: 'group', 'aria-label': label } }, ...buttons),
    items.some((i) => i.note) && note,
  );
}

function panel(
  title: string,
  onBack: (() => void) | null,
  ...children: (Node | false)[]
): HTMLElement {
  return h(
    'div',
    { class: 'screen' },
    h(
      'header',
      { class: 'screen-head' },
      h('h2', { text: title }),
      onBack && button('戻る', onBack, 'ghost'),
    ),
    h('div', { class: 'screen-body' }, ...children),
  );
}

// ---- タイトル ----

export interface TitleActions {
  match: () => void;
  tournament: () => void;
  practice: () => void;
  records: () => void;
  settings: () => void;
  help: () => void;
}

export function titleScreen(save: SaveData, actions: TitleActions): HTMLElement {
  const t = save.tournament;
  return h(
    'div',
    { class: 'title-screen' },
    h(
      'div',
      { class: 'title-logo' },
      h('div', { class: 'title-ball' }),
      h('h1', {}, h('span', { text: 'BASELINE' }), h('small', { text: '本格派テニス' })),
    ),
    h(
      'nav',
      { class: 'title-menu' },
      button('試合をする', actions.match, 'primary', '相手・コート・長さを選ぶ'),
      button(
        'トーナメント',
        actions.tournament,
        'plain',
        t ? `${ROUND_NAMES[t.round]} から続ける` : '4連勝で優勝',
      ),
      button(
        '練習',
        actions.practice,
        'plain',
        save.tutorialDone ? 'ラリー・的あて・サーブ' : 'はじめての人はここから',
      ),
      button('戦績', actions.records, 'plain'),
      button('設定', actions.settings, 'plain'),
      button('遊び方', actions.help, 'plain'),
    ),
  );
}

// ---- 試合の準備 ----

function stars(n: number): string {
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

function opponentCard(c: Character, record: [number, number] | undefined): HTMLElement {
  return h(
    'div',
    { class: 'opponent-detail' },
    portrait(c.look, 190, 250),
    h(
      'div',
      { class: 'opponent-text' },
      h('div', { class: 'opponent-name', text: c.name }),
      h('div', { class: 'opponent-style', text: `${c.country}・${c.style}` }),
      h('div', { class: 'opponent-stars', text: stars(c.stars) }),
      h('p', { text: c.note }),
      h('div', {
        class: 'opponent-record',
        text: record ? `対戦成績 ${record[0]}勝 ${record[1]}敗` : 'まだ対戦していない',
      }),
    ),
  );
}

export function matchScreen(
  save: SaveData,
  onStart: (c: MatchChoice) => void,
  onBack: () => void,
): HTMLElement {
  const choice: MatchChoice = {
    ...save.lastMatch,
    opponent: characterById(save.lastMatch.opponent).id,
  };
  const detail = h('div', { class: 'opponent-slot' });
  const show = (): void => {
    const c = characterById(choice.opponent);
    detail.replaceChildren(opponentCard(c, save.records.versus[c.id]));
  };
  const list = CHARACTERS.map((c) =>
    h(
      'button',
      {
        class: 'opponent',
        attrs: { type: 'button', 'aria-pressed': String(c.id === choice.opponent) },
        onclick: () => {
          choice.opponent = c.id;
          list.forEach((b, i) =>
            b.setAttribute('aria-pressed', String(CHARACTERS[i]!.id === choice.opponent)),
          );
          show();
        },
      },
      h('span', { class: 'opponent-chip', style: { background: c.look.shirt } }),
      h('span', { class: 'opponent-label', text: c.name }),
      h('span', { class: 'opponent-mini', text: '★'.repeat(c.stars) }),
    ),
  );
  show();
  return panel(
    '試合をする',
    onBack,
    h(
      'div',
      { class: 'match-setup' },
      h(
        'section',
        {},
        h('div', { class: 'field-label', text: '対戦相手' }),
        h('div', { class: 'opponent-list' }, ...list),
      ),
      detail,
      h(
        'section',
        { class: 'match-options' },
        choices('難易度', DIFFICULTIES, choice.difficulty, (id: DifficultyId) => {
          choice.difficulty = id;
        }),
        choices(
          'コート',
          SURFACE_IDS.map((id) => SURFACES[id]),
          choice.surface,
          (id: SurfaceId) => {
            choice.surface = id;
          },
        ),
        choices(
          '試合の長さ',
          FORMAT_IDS.map((id) => FORMATS[id]),
          choice.format,
          (id: FormatId) => {
            choice.format = id;
          },
        ),
        button('試合開始', () => onStart(choice), 'primary'),
      ),
    ),
  );
}

// ---- トーナメント ----

export function tournamentScreen(
  save: SaveData,
  onNew: (surface: SurfaceId, difficulty: DifficultyId, format: FormatId) => void,
  onPlay: () => void,
  onAbandon: () => void,
  onBack: () => void,
): HTMLElement {
  const t = save.tournament;
  if (t) return bracket(t, onPlay, onAbandon, onBack);
  let surface: SurfaceId = 'hard';
  let difficulty: DifficultyId = save.lastMatch.difficulty;
  let format: FormatId = 'short';
  const cups = [
    { id: 'hard' as const, name: 'セントラル杯（ハード）', note: SURFACES.hard.note },
    { id: 'clay' as const, name: 'テラ・ロッサ杯（クレー）', note: SURFACES.clay.note },
    { id: 'grass' as const, name: 'グリーンヒル杯（芝）', note: SURFACES.grass.note },
  ];
  const titles = DIFFICULTIES.filter((d) => save.records.titles[d.id]).map(
    (d) => `${d.name} ${save.records.titles[d.id]}回`,
  );
  return panel(
    'トーナメント',
    onBack,
    h(
      'div',
      { class: 'narrow' },
      h('p', {
        class: 'lead',
        text: '4連勝で優勝。相手は勝ち進むほど強くなり、決勝では王者グラントが待つ。途中でやめても、次の試合から続けられる。',
      }),
      choices('大会', cups, surface, (id: SurfaceId) => {
        surface = id;
      }),
      choices('難易度', DIFFICULTIES, difficulty, (id: DifficultyId) => {
        difficulty = id;
      }),
      choices(
        '試合の長さ',
        FORMAT_IDS.map((id) => FORMATS[id]),
        format,
        (id: FormatId) => {
          format = id;
        },
      ),
      h('p', {
        class: 'muted',
        text: titles.length > 0 ? `優勝：${titles.join('、')}` : '優勝はまだない',
      }),
      button('エントリーする', () => onNew(surface, difficulty, format), 'primary'),
    ),
  );
}

function bracket(
  t: TournamentState,
  onPlay: () => void,
  onAbandon: () => void,
  onBack: () => void,
): HTMLElement {
  const rows = t.opponents.map((id, i) => {
    const c = characterById(id);
    const state = i < t.round ? 'won' : i === t.round ? 'next' : 'later';
    return h(
      'li',
      { class: `round is-${state}` },
      h('span', { class: 'round-name', text: ROUND_NAMES[i] ?? '' }),
      h('span', { class: 'opponent-chip', style: { background: c.look.shirt } }),
      h('span', { class: 'round-opponent', text: c.name }),
      h('span', { class: 'round-style', text: c.style }),
      h('span', {
        class: 'round-state',
        text: state === 'won' ? '勝利' : state === 'next' ? '次の相手' : '',
      }),
    );
  });
  const difficulty = DIFFICULTIES.find((d) => d.id === t.difficulty)!.name;
  return panel(
    'トーナメント',
    onBack,
    h(
      'div',
      { class: 'narrow' },
      h('p', {
        class: 'lead',
        text: `${SURFACES[t.surfaces[t.round] ?? 'hard'].name}・${difficulty}・${FORMATS[t.format].name}`,
      }),
      h('ol', { class: 'rounds' }, ...rows),
      h(
        'div',
        { class: 'actions' },
        button(`${ROUND_NAMES[t.round]}を始める`, onPlay, 'primary'),
        button('大会を棄権する', onAbandon, 'ghost'),
      ),
    ),
  );
}

// ---- 練習 ----

export function practiceScreen(
  save: SaveData,
  onStart: (mode: PracticeMode, surface: SurfaceId) => void,
  onBack: () => void,
): HTMLElement {
  let surface: SurfaceId = 'hard';
  const r = save.records;
  const start = (mode: PracticeMode) => (): void => onStart(mode, surface);
  return panel(
    '練習',
    onBack,
    h(
      'div',
      { class: 'narrow' },
      h(
        'div',
        { class: 'card-grid' },
        button(
          'チュートリアル',
          start('tutorial'),
          save.tutorialDone ? 'plain' : 'primary',
          '動く・打つ・狙う・サーブを順番に覚える（約5分）',
        ),
        button(
          'ラリー',
          start('rally'),
          'plain',
          `打ちやすい球を返す相手と続ける。最高 ${r.rallyBest} 回`,
        ),
        button('ターゲット', start('target'), 'plain', `15球で的を狙う。最高 ${r.targetBest} 点`),
        button('サーブ', start('serve'), 'plain', `10球で的を狙う。最高 ${r.serveBest} 点`),
      ),
      choices(
        'コート',
        SURFACE_IDS.map((id) => SURFACES[id]),
        surface,
        (id: SurfaceId) => {
          surface = id;
        },
      ),
    ),
  );
}

// ---- 設定 ----

function slider(label: string, value: number, onChange: (v: number) => void): HTMLElement {
  const input = h('input', {
    attrs: {
      type: 'range',
      min: '0',
      max: '100',
      step: '5',
      value: String(Math.round(value * 100)),
    },
  });
  const out = h('output', { text: input.value });
  input.addEventListener('input', () => {
    out.textContent = input.value;
    onChange(Number(input.value) / 100);
  });
  return h(
    'label',
    { class: 'slider' },
    h('span', { class: 'field-label', text: label }),
    input,
    out,
  );
}

const ON_OFF = [
  { id: 'on' as const, name: 'オン' },
  { id: 'off' as const, name: 'オフ' },
];

export function settingsScreen(
  settings: Settings,
  onChange: (s: Settings) => void,
  onBack: () => void,
  onReset: (() => void) | null,
): HTMLElement {
  const s: Settings = { ...settings };
  const slot = h('div', { class: 'portrait-slot' });
  const apply = (patch: Partial<Settings>): void => {
    Object.assign(s, patch);
    onChange({ ...s });
    if (patch.color) slot.replaceChildren(portrait(playerLook(s.color), 170, 225));
  };
  slot.append(portrait(playerLook(s.color), 170, 225));
  const toggle = (
    label: string,
    key: 'assist' | 'autoSide' | 'replay' | 'umpire',
    on: string,
    off: string,
  ): HTMLElement =>
    choices(
      label,
      [
        { ...ON_OFF[0]!, note: on },
        { ...ON_OFF[1]!, note: off },
      ],
      s[key] ? 'on' : 'off',
      (id) => apply({ [key]: id === 'on' }),
    );
  const name = h('input', {
    class: 'text-input',
    attrs: { type: 'text', maxlength: '10', value: s.name, 'aria-label': '選手名' },
  });
  name.addEventListener('change', () => {
    const value = name.value.trim() || 'あなた';
    name.value = value;
    apply({ name: value });
  });
  return panel(
    '設定',
    onBack,
    h(
      'div',
      { class: 'settings' },
      h(
        'section',
        {},
        h('h3', { text: '自分の選手' }),
        h(
          'div',
          { class: 'me' },
          slot,
          h(
            'div',
            {},
            h('div', { class: 'field' }, h('div', { class: 'field-label', text: '選手名' }), name),
            choices('ウェア', PLAYER_COLORS, s.color, (color) => apply({ color })),
            choices(
              '利き手',
              [
                { id: 'right' as const, name: '右' },
                { id: 'left' as const, name: '左' },
              ],
              s.handedness,
              (handedness) => apply({ handedness }),
            ),
          ),
        ),
        choices('プレースタイル', PLAY_STYLES, s.style, (style) => apply({ style })),
      ),
      h(
        'section',
        {},
        h('h3', { text: 'ゲーム' }),
        choices(
          'ゲームの速さ',
          [
            { id: 'slow' as const, name: 'ゆっくり', note: '実際の約7割の速さ。操作に慣れるまで' },
            { id: 'standard' as const, name: '標準', note: '実際の約9割の速さ' },
            { id: 'real' as const, name: '実速', note: '本物と同じ時間の流れ' },
          ],
          s.speed,
          (speed) => apply({ speed }),
        ),
        toggle(
          'アシスト表示',
          'assist',
          '落ちる地点・立つ位置・散らばりの輪を出す',
          '狙いの印だけを出す',
        ),
        toggle(
          'フォア / バックの切り替え',
          'autoSide',
          '止まっているとき、来る球に合わせて自動で構える',
          '最後に A / D で動いた向きで構える',
        ),
        toggle('リプレイ', 'replay', '良いポイントの後に流れる（クリックで飛ばせる）', '流さない'),
      ),
      h(
        'section',
        {},
        h('h3', { text: '音' }),
        slider('効果音', s.effects, (effects) => apply({ effects })),
        slider('観客', s.crowd, (crowd) => apply({ crowd })),
        toggle('審判のコール', 'umpire', 'ブラウザの英語の声で得点を読み上げる', '読み上げない'),
        onReset &&
          h(
            'div',
            { class: 'danger' },
            h('h3', { text: 'データ' }),
            confirmButton('戦績を消す', '本当に消す（元に戻せない）', onReset),
          ),
      ),
    ),
  );
}

/** 2 回押して初めて実行するボタン */
function confirmButton(label: string, confirm: string, action: () => void): HTMLElement {
  let armed = false;
  const b = button(
    label,
    () => {
      const text = b.querySelector('.btn-label')!;
      if (!armed) {
        armed = true;
        text.textContent = confirm;
        return;
      }
      armed = false;
      text.textContent = '消しました';
      action();
    },
    'ghost',
  );
  return b;
}

// ---- 戦績 ----

export function recordsScreen(save: SaveData, onBack: () => void): HTMLElement {
  const r = save.records;
  const rate = r.played > 0 ? `${Math.round((r.won / r.played) * 100)}%` : '-';
  const item = (label: string, value: string): HTMLElement =>
    h('div', { class: 'stat' }, h('dt', { text: label }), h('dd', { text: value }));
  return panel(
    '戦績',
    onBack,
    h(
      'div',
      { class: 'narrow' },
      h(
        'dl',
        { class: 'stat-grid' },
        item('試合', `${r.played}`),
        item('勝ち', `${r.won}`),
        item('勝率', rate),
        item('最多連勝', `${r.bestStreak}`),
        item('サービスエース', `${r.aces}`),
        item('ウィナー', `${r.winners}`),
        item('最速サーブ', r.topServe > 0 ? kmh(r.topServe) : '-'),
        item('最長ラリー', r.longestRally > 0 ? `${r.longestRally} 本` : '-'),
      ),
      h(
        'table',
        { class: 'versus' },
        h(
          'thead',
          {},
          h(
            'tr',
            {},
            h('th', { text: '相手' }),
            h('th', { text: '勝ち' }),
            h('th', { text: '負け' }),
          ),
        ),
        h(
          'tbody',
          {},
          ...CHARACTERS.map((c) => {
            const v = r.versus[c.id] ?? [0, 0];
            return h(
              'tr',
              {},
              h('td', { text: c.name }),
              h('td', { text: String(v[0]) }),
              h('td', { text: String(v[1]) }),
            );
          }),
        ),
      ),
      h('p', {
        class: 'muted',
        text: `優勝：${
          DIFFICULTIES.filter((d) => r.titles[d.id])
            .map((d) => `${d.name} ${r.titles[d.id]}回`)
            .join('、') || 'まだない'
        }`,
      }),
    ),
  );
}

// ---- 遊び方 ----

function keyRow(keys: string[], text: string): HTMLElement {
  return h(
    'tr',
    {},
    h('td', {}, ...keys.flatMap((k, i) => [i > 0 && '+', h('kbd', { text: k })])),
    h('td', { text }),
  );
}

export function helpScreen(onBack: () => void): HTMLElement {
  const table = (title: string, ...rows: HTMLElement[]): HTMLElement =>
    h(
      'section',
      {},
      h('h3', { text: title }),
      h('table', { class: 'keys' }, h('tbody', {}, ...rows)),
    );
  const list = (title: string, items: string[]): HTMLElement =>
    h(
      'section',
      {},
      h('h3', { text: title }),
      h('ul', {}, ...items.map((text) => h('li', { text }))),
    );
  return panel(
    '遊び方',
    onBack,
    h(
      'div',
      { class: 'help' },
      table(
        'ラリー',
        keyRow(['W/A/S/D'], '移動（矢印キーでも可）'),
        keyRow(['マウス'], '狙う場所。打つ瞬間のカーソル位置へ飛ぶ'),
        keyRow(['左クリック'], 'ストローク'),
        keyRow(['Space', '左クリック'], 'パワーショット'),
        keyRow(['Shift', '左クリック'], 'ロブ'),
        keyRow(['Shift', 'Space', '左クリック'], '大ロブ'),
        keyRow(['右クリック'], 'スライス（低く滑る）'),
        keyRow(['Shift', '右クリック'], 'ドロップ（ネット際に落とす）'),
      ),
      table(
        'サーブ',
        keyRow(['Space'], 'トス。打たなければ何度でもやり直せる'),
        keyRow(['左クリック'], 'フラットサーブ'),
        keyRow(['Space を押したまま', '左クリック'], 'パワーサーブ'),
        keyRow(['Shift', '左クリック'], 'スピンサーブ（安定）'),
        keyRow(['右クリック'], 'スライスサーブ（曲がる）'),
        keyRow(['Esc'], '一時停止'),
      ),
      list('上手に打つには', [
        'クリックは「構え」。早く構えるほど正確で速い球になり、ボールが届けば自動で振る',
        '構えている間は足が遅くなる。まず走り、青い輪の近くで構える',
        '黄色い輪は散らばる範囲。輪がコートに収まるところを狙う',
        '走りながら、または速い球に押されながら打つと精度が落ちる',
        '頭上の球は、通常かパワーで打つとスマッシュになる',
      ]),
      list('試合のルール', [
        'シングルス。ラインに触れたボールはイン',
        'サーブは2本。ネットに触れて入ったらやり直し（レット）',
        '40-40 からは2ポイント差がつくまで続く',
        '同じゲーム数で並ぶと、7ポイント先取のタイブレーク',
        'スタミナが減ると足と精度が落ちる。ポイントの間に回復する',
      ]),
    ),
  );
}

// ---- 一時停止と結果 ----

export function pauseScreen(actions: {
  resume: () => void;
  settings: () => void;
  help: () => void;
  quit: () => void;
  quitNote: string;
}): HTMLElement {
  return h(
    'div',
    { class: 'dialog' },
    h('h2', { text: '一時停止' }),
    button('続ける', actions.resume, 'primary'),
    button('設定', actions.settings),
    button('遊び方', actions.help),
    button('やめてメニューへ', actions.quit, 'ghost', actions.quitNote),
  );
}

export interface ResultAction {
  label: string;
  run: () => void;
}

export function resultScreen(
  match: Match,
  names: readonly [string, string],
  title: string,
  note: string,
  actions: ResultAction[],
): HTMLElement {
  const { score, stats } = match;
  const won = score.winner === 0;
  const percent = (a: number, b: number): string => (b > 0 ? `${Math.round((a / b) * 100)}%` : '-');
  const rows: [string, string, string][] = [
    ['獲得ポイント', String(stats[0].points), String(stats[1].points)],
    ['サービスエース', String(stats[0].aces), String(stats[1].aces)],
    ['ダブルフォルト', String(stats[0].doubleFaults), String(stats[1].doubleFaults)],
    ...(['1stサーブ成功率'] as const).map((label): [string, string, string] => [
      label,
      percent(stats[0].firstServesIn, stats[0].firstServes),
      percent(stats[1].firstServesIn, stats[1].firstServes),
    ]),
    [
      'サービス時の得点率',
      percent(stats[0].servePointsWon, stats[0].servePoints),
      percent(stats[1].servePointsWon, stats[1].servePoints),
    ],
    [
      'ブレーク',
      `${stats[0].breaks} / ${stats[0].breakChances}`,
      `${stats[1].breaks} / ${stats[1].breakChances}`,
    ],
    ['ウィナー', String(stats[0].winners), String(stats[1].winners)],
    ['凡ミス', String(stats[0].unforced), String(stats[1].unforced)],
    ['崩されたミス', String(stats[0].forced), String(stats[1].forced)],
    ['最速サーブ', kmh(stats[0].topServe), kmh(stats[1].topServe)],
    ['走った距離', `${Math.round(stats[0].distance)} m`, `${Math.round(stats[1].distance)} m`],
  ];
  const minutes = Math.floor(match.elapsed / 60);
  const seconds = Math.floor(match.elapsed % 60);
  return h(
    'div',
    { class: `result ${won ? 'is-win' : 'is-loss'}` },
    h('div', { class: 'result-title', text: title }),
    h(
      'div',
      { class: 'result-score' },
      h('span', { class: 'result-name', text: names[0] }),
      h('strong', { text: score.sets.map((s) => `${s[0]}-${s[1]}`).join('  ') }),
      h('span', { class: 'result-name', text: names[1] }),
    ),
    note !== '' && h('p', { class: 'result-note', text: note }),
    h(
      'table',
      { class: 'stats' },
      h(
        'tbody',
        {},
        ...rows.map(([label, a, b]) =>
          h('tr', {}, h('td', { text: a }), h('th', { text: label }), h('td', { text: b })),
        ),
      ),
    ),
    h('p', {
      class: 'muted',
      text: `試合時間 ${minutes}分${String(seconds).padStart(2, '0')}秒・最長ラリー ${match.longestRally}本`,
    }),
    h(
      'div',
      { class: 'actions' },
      ...actions.map((a, i) => button(a.label, a.run, i === 0 ? 'primary' : 'plain')),
    ),
  );
}

export function practiceResult(title: string, text: string, actions: ResultAction[]): HTMLElement {
  return h(
    'div',
    { class: 'dialog' },
    h('h2', { text: title }),
    h('p', { class: 'lead', text }),
    ...actions.map((a, i) => button(a.label, a.run, i === 0 ? 'primary' : 'plain')),
  );
}

/** 試合前の選手紹介 */
export function introCard(
  left: { name: string; note: string; look: Character['look'] },
  right: { name: string; note: string; look: Character['look'] },
  heading: string,
  sub: string,
): HTMLElement {
  const side = (p: typeof left, cls: string): HTMLElement =>
    h(
      'div',
      { class: `intro-side ${cls}` },
      portrait(p.look, 190, 250),
      h('div', { class: 'intro-name', text: p.name }),
      h('div', { class: 'intro-note', text: p.note }),
    );
  return h(
    'div',
    { class: 'intro' },
    h('div', { class: 'intro-head' }, h('strong', { text: heading }), h('span', { text: sub })),
    h(
      'div',
      { class: 'intro-row' },
      side(left, 'is-left'),
      h('div', { class: 'intro-vs', text: 'VS' }),
      side(right, 'is-right'),
    ),
    h('div', { class: 'intro-skip', text: 'クリックで始める' }),
  );
}
