import type { Camera } from '../camera';
import { playerDrawables, type PlayerView } from '../player-renderer';
import type { Drawable } from '../render-queue';
import { skeleton } from '../rig';
import { HumanRenderer, type Figure, type Sprite } from './human-renderer';

const SHADOW_ALPHA = 0.36;

/** 選手の見え方から、3D で描くための情報を作る */
export function figureOf(view: PlayerView): Figure {
  const { pose, look, body, at } = view;
  const size = look.height / 1.8;
  const t = pose.time % 3.6;
  return {
    skeleton: skeleton(pose, body, size, at),
    look,
    size,
    holdsBall: view.holdsBall,
    armed: true,
    tail: {
      back: 0.12 + pose.run * (0.45 + 0.22 * Math.sin(pose.phase * 2)),
      side: pose.run * 0.3 * Math.sin(pose.phase),
    },
    blink: t < 0.16 ? Math.sin((t / 0.16) * Math.PI) : 0,
  };
}

/** 選手と地面の影。WebGL2 が使えないときは簡単な 2D の絵にする */
export function figureDrawables(camera: Camera, views: readonly PlayerView[]): Drawable[] {
  const renderer = HumanRenderer.get();
  if (!renderer) return views.flatMap((v) => playerDrawables(camera, v));
  let sprites: { body: Sprite | null; shadow: Sprite | null }[] | null = null;
  // 描く順番が回ってきたときに、全員をまとめて 1 度だけ描く
  const paint = (ctx: CanvasRenderingContext2D, i: number, part: 'body' | 'shadow'): void => {
    sprites ??= renderer.render(camera, views.map(figureOf), ctx.getTransform().a);
    const s = sprites[i]![part];
    if (!s) return;
    ctx.globalAlpha = part === 'shadow' ? SHADOW_ALPHA : 1;
    ctx.drawImage(renderer.canvas, s.sx, s.sy, s.sw, s.sh, s.x, s.y, s.w, s.h);
    ctx.globalAlpha = 1;
  };
  return views.flatMap((v, i): Drawable[] => {
    const depth = camera.depthOf(v.at);
    return [
      { depth: depth + 0.4, draw: (ctx) => paint(ctx, i, 'shadow') },
      { depth, draw: (ctx) => paint(ctx, i, 'body') },
    ];
  });
}
