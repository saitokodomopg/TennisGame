export const clamp = (v: number, min: number, max: number): number =>
  Math.min(Math.max(v, min), max);

export const clamp01 = (v: number): number => clamp(v, 0, 1);

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** a で 0、b で 1 になるなめらかな補間 */
export function smoothstep(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}
