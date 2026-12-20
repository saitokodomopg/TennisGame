import { App } from './app';
import { CONFIG } from './config';
import { bindDomInput } from './core/dom-input';
import { InputState } from './core/input';
import { GameLoop } from './core/loop';
import { Screen } from './core/screen';
import './style.css';

interface DebugHooks {
  onUpdate(): void;
  render(ctx: CanvasRenderingContext2D): void;
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const ui = document.querySelector<HTMLElement>('#ui');
  if (!canvas || !ui) throw new Error('#game または #ui が見つかりません');

  const screen = Screen.create(canvas, CONFIG.screen.width, CONFIG.screen.height);
  if (!screen) return;
  screen.onResize((vp) => {
    ui.style.transform = `translate(${vp.offsetX}px, ${vp.offsetY}px) scale(${vp.scale})`;
  });

  const input = new InputState();
  bindDomInput(screen, input);
  const app = new App(ui, input, screen.width, screen.height);
  app.start();

  // デバッグ表示は開発サーバーでのみ読み込む（公開ビルドからは取り除かれる）
  let debug: DebugHooks | null = null;
  if (import.meta.env.DEV) {
    const { DebugOverlay } = await import('./core/debug');
    const overlay = new DebugOverlay(input, CONFIG.debug.toggleKey);
    debug = overlay;
    // 自動の動作確認から中身を見られるようにする
    Object.assign(window, { __app: app });
  }

  new GameLoop({
    ...CONFIG.loop,
    update: (dt) => {
      input.beginStep();
      app.update(dt);
      debug?.onUpdate();
    },
    render: (alpha) => {
      screen.beginFrame();
      app.render(screen.ctx, alpha);
      debug?.render(screen.ctx);
    },
  }).start();
}

void main();
