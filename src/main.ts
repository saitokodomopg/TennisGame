import { CONFIG } from './config';
import { bindDomInput } from './core/dom-input';
import { InputState } from './core/input';
import { GameLoop } from './core/loop';
import { Screen } from './core/screen';
import type { Scene } from './scenes/scene';
import { SandboxScene } from './scenes/sandbox';
import './style.css';

interface DebugHooks {
  onUpdate(): void;
  render(ctx: CanvasRenderingContext2D): void;
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (!canvas) throw new Error('#game が見つかりません');

  const screen = Screen.create(canvas, CONFIG.screen.width, CONFIG.screen.height);
  if (!screen) return;

  const input = new InputState();
  bindDomInput(screen, input);

  const scene: Scene = new SandboxScene(screen.width, screen.height);

  // デバッグ表示は開発サーバーでのみ読み込む（公開ビルドからは取り除かれる）
  let debug: DebugHooks | null = null;
  if (import.meta.env.DEV) {
    const { DebugOverlay } = await import('./core/debug');
    debug = new DebugOverlay(input, CONFIG.debug.toggleKey);
  }

  new GameLoop({
    ...CONFIG.loop,
    update: (dt) => {
      input.beginStep();
      scene.update(dt, input);
      debug?.onUpdate();
    },
    render: (alpha) => {
      screen.beginFrame();
      scene.render(screen.ctx, alpha);
      debug?.render(screen.ctx);
    },
  }).start();
}

void main();
