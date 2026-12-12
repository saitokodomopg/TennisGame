export interface AdvanceResult {
  /** 今回のフレームで行う更新の回数 */
  steps: number;
  /** 次のフレームへ持ち越す時間（秒） */
  accumulator: number;
  /** 描画の補間係数（0 以上 1 未満） */
  alpha: number;
}

/**
 * 経過時間から、今回のフレームで何回更新するかを決める（固定タイムステップ）。
 * 時間はすべて秒。
 */
export function advance(
  accumulator: number,
  frameDelta: number,
  step: number,
  maxSteps: number,
  maxFrameDelta: number,
): AdvanceResult {
  // 浮動小数点の誤差で「ちょうど 2 回分」が 1 回になるのを防ぐ
  const epsilon = step * 1e-6;
  let acc = accumulator + Math.min(Math.max(frameDelta, 0), maxFrameDelta);
  let steps = 0;
  while (acc >= step - epsilon && steps < maxSteps) {
    acc -= step;
    steps++;
  }
  // 上限に達したら残りは捨てる。処理が追いつかないときに早送りにならないようにする
  if (acc >= step - epsilon) acc = 0;
  acc = Math.max(acc, 0);
  return { steps, accumulator: acc, alpha: acc / step };
}

export interface LoopOptions {
  stepSeconds: number;
  maxStepsPerFrame: number;
  maxFrameDeltaSeconds: number;
  update: (dt: number) => void;
  render: (alpha: number) => void;
}

/**
 * requestAnimationFrame で動くゲームループ。
 * 更新は固定間隔、描画はブラウザの画面更新に合わせる。タブが非表示の間は止まる。
 */
export class GameLoop {
  private readonly options: LoopOptions;
  private accumulator = 0;
  private lastTime: number | null = null;
  private frameId: number | null = null;
  private running = false;

  constructor(options: LoopOptions) {
    this.options = options;
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.resume();
  }

  stop(): void {
    this.running = false;
    this.pause();
  }

  private resume(): void {
    if (!this.running || this.frameId !== null || document.hidden) return;
    // 前回時刻をリセットし、止まっていた時間を一気に進めない
    this.lastTime = null;
    this.accumulator = 0;
    this.frameId = requestAnimationFrame(this.frame);
  }

  private pause(): void {
    if (this.frameId !== null) cancelAnimationFrame(this.frameId);
    this.frameId = null;
  }

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) this.pause();
    else this.resume();
  };

  private readonly frame = (now: number): void => {
    const { stepSeconds, maxStepsPerFrame, maxFrameDeltaSeconds, update, render } = this.options;
    const delta = this.lastTime === null ? 0 : (now - this.lastTime) / 1000;
    this.lastTime = now;

    const result = advance(
      this.accumulator,
      delta,
      stepSeconds,
      maxStepsPerFrame,
      maxFrameDeltaSeconds,
    );
    this.accumulator = result.accumulator;
    for (let i = 0; i < result.steps; i++) update(stepSeconds);
    render(result.alpha);

    this.frameId = requestAnimationFrame(this.frame);
  };
}
