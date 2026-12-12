export interface Drawable {
  /** 大きいほど遠い（Camera.depthOf の値） */
  depth: number;
  draw(ctx: CanvasRenderingContext2D): void;
}

/** 描画するものを奥行き順に並べて描く。遠いものから描き、近いもので上書きする */
export class RenderQueue {
  private items: Drawable[] = [];

  push(item: Drawable): void {
    this.items.push(item);
  }

  /** 遠い順に描いて空にする。同じ depth は追加順 */
  flush(ctx: CanvasRenderingContext2D): void {
    // Array.prototype.sort は安定ソートなので、同じ depth は追加順のまま
    const sorted = this.items.sort((a, b) => b.depth - a.depth);
    this.items = [];
    for (const item of sorted) item.draw(ctx);
  }

  get size(): number {
    return this.items.length;
  }
}
