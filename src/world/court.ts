import { CONFIG } from '../config';

const C = CONFIG.court;

/** z < 0 が手前（near）、z > 0 が奥（far） */
export type CourtSide = 'near' | 'far';
export type ServiceBox = 'deuce' | 'ad';
export type Zone =
  { kind: 'out' } | { kind: 'court'; side: CourtSide; serviceBox: ServiceBox | null };

/** ネットからベースラインまで（11.885m） */
export const halfLength = C.length / 2;
/** 中央からシングルスのサイドラインまで（4.115m） */
export const halfSinglesWidth = C.singlesWidth / 2;
/** 中央からダブルスのサイドラインまで（5.485m） */
export const halfDoublesWidth = C.doublesWidth / 2;
/** 中央からネットポストまで（6.399m） */
export const postX = halfDoublesWidth + C.postOutsideDoubles;

export function sideOf(z: number): CourtSide {
  return z < 0 ? 'near' : 'far';
}

/** エンドの向き：手前は +1（+z を向く）、奥は -1 */
export function sideSign(side: CourtSide): 1 | -1 {
  return side === 'near' ? 1 : -1;
}

export function oppositeSide(side: CourtSide): CourtSide {
  return side === 'near' ? 'far' : 'near';
}

/**
 * 地面の点がシングルスコートのどの区画にあるかを判定する。
 * ラインはコートに含む（ラインの外側の端までがイン）。
 * デュース / アドは、そのエンドで構えた人から見て右がデュース（中央線上はデュース側）。
 * margin を指定すると境界をその分だけ外へ広げる（ボールの半径を渡すと「ラインに触れたらイン」になる）。
 */
export function classifyPoint(x: number, z: number, margin = 0): Zone {
  if (Math.abs(x) > halfSinglesWidth + margin || Math.abs(z) > halfLength + margin || z === 0) {
    return { kind: 'out' };
  }
  const side = sideOf(z);
  if (Math.abs(z) > C.serviceLineFromNet + margin) {
    return { kind: 'court', side, serviceBox: null };
  }
  // 手前側（+z を向く）は x > 0 が右、奥側（-z を向く）は x < 0 が右
  const rightward = x * sideSign(side);
  return { kind: 'court', side, serviceBox: rightward >= 0 ? 'deuce' : 'ad' };
}

/** ネット上端の高さ。中央からポストまで直線で上がる。ポストより外はネットがないので 0 */
export function netHeightAt(x: number): number {
  const ax = Math.abs(x);
  if (ax > postX) return 0;
  return C.netHeightCenter + ((C.netHeightPost - C.netHeightCenter) * ax) / postX;
}

export interface GroundRect {
  kind: 'runoff' | 'surface' | 'line';
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/**
 * 地面に描く長方形の一覧（描く順）。
 * ラインは寸法の内側に引く（ラインの外側の端がコートの境界）。
 */
export function courtRects(): GroundRect[] {
  const lw = C.lineWidth;
  const bw = C.baselineWidth;
  const hl = halfLength;
  const hs = halfSinglesWidth;
  const hd = halfDoublesWidth;
  const sl = C.serviceLineFromNet;
  const rects: GroundRect[] = [];
  const line = (x0: number, z0: number, x1: number, z1: number): void => {
    rects.push({ kind: 'line', x0, z0, x1, z1 });
  };

  rects.push({
    kind: 'runoff',
    x0: -hd - C.runoffSide,
    z0: -hl - C.runoffBack,
    x1: hd + C.runoffSide,
    z1: hl + C.runoffBack,
  });
  rects.push({ kind: 'surface', x0: -hd, z0: -hl, x1: hd, z1: hl });

  for (const s of [-1, 1]) {
    // ベースライン
    line(-hd, s * (hl - bw), hd, s * hl);
    // ダブルス / シングルスのサイドライン
    line(s * (hd - lw), -hl, s * hd, hl);
    line(s * (hs - lw), -hl, s * hs, hl);
    // サービスライン（シングルスの幅）
    line(-hs, s * (sl - lw), hs, s * sl);
    // センターマーク（ベースラインの内側に接して 10cm）
    line(-lw / 2, s * (hl - bw - C.centerMarkLength), lw / 2, s * (hl - bw));
  }
  // センターサービスライン
  line(-lw / 2, -sl, lw / 2, sl);
  return rects;
}
