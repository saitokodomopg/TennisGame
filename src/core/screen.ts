import { QualityGovernor } from './quality';
import { clientToLogical, computeViewport, type Viewport } from './viewport';

/**
 * Canvas を管理する。ウィンドウサイズの変化と高解像度ディスプレイに対応し、
 * 各シーンが常に論理解像度の座標で描画できるようにする。
 */
export class Screen {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;
  private viewport!: Viewport;
  private readonly quality = new QualityGovernor();
  private lastFrame: number | null = null;
  private listener: ((vp: Viewport) => void) | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.width = width;
    this.height = height;
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  /** Canvas 2D が使えない場合は null を返し、画面にメッセージを表示する */
  static create(canvas: HTMLCanvasElement, width: number, height: number): Screen | null {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      showUnsupported(canvas);
      return null;
    }
    return new Screen(canvas, ctx, width, height);
  }

  private readonly resize = (): void => {
    const vp = computeViewport(
      window.innerWidth,
      window.innerHeight,
      window.devicePixelRatio,
      this.width,
      this.height,
      this.quality.cap,
    );
    this.viewport = vp;
    this.canvas.width = vp.pixelWidth;
    this.canvas.height = vp.pixelHeight;
    const style = this.canvas.style;
    style.width = `${vp.cssWidth}px`;
    style.height = `${vp.cssHeight}px`;
    style.left = `${vp.offsetX}px`;
    style.top = `${vp.offsetY}px`;
    this.listener?.(vp);
  };

  /** 表示の大きさが変わるたびに呼ぶ関数を登録する（登録時にも 1 回呼ぶ） */
  onResize(fn: (vp: Viewport) => void): void {
    this.listener = fn;
    fn(this.viewport);
  }

  /** 描画の開始時に呼ぶ。座標系を論理解像度にし、画面を消す */
  beginFrame(now = performance.now()): void {
    if (this.lastFrame !== null && this.quality.feed((now - this.lastFrame) / 1000)) this.resize();
    this.lastFrame = now;
    const s = this.viewport.pixelScale;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.setTransform(s, 0, 0, s, 0, 0);
  }

  /** ブラウザの座標を論理座標に変換する */
  toLogical(clientX: number, clientY: number): { x: number; y: number } {
    return clientToLogical(
      clientX,
      clientY,
      this.canvas.getBoundingClientRect(),
      this.viewport.scale,
    );
  }
}

function showUnsupported(canvas: HTMLCanvasElement): void {
  const message = document.createElement('p');
  message.className = 'unsupported';
  message.textContent =
    'お使いのブラウザは対応していません。最新版の Chrome / Edge / Firefox / Safari でお試しください。';
  canvas.replaceWith(message);
}
