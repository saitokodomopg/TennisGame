const cache = new Map<string, string>();

function parse(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 色（#rrggbb）を明るく（amount > 0）または暗く（amount < 0）する。結果は覚えておく */
export function shade(hex: string, amount: number): string {
  const key = `${hex}|${amount}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const target = amount > 0 ? 255 : 0;
  const k = Math.abs(amount);
  const out = `rgb(${parse(hex)
    .map((c) => Math.round(c + (target - c) * k))
    .join(', ')})`;
  cache.set(key, out);
  return out;
}
