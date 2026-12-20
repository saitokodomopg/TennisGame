import { DEFAULT_PHYSICS, type BallPhysicsParams } from '../physics/ball';

export type SurfaceId = 'hard' | 'clay' | 'grass';

export interface Surface {
  id: SurfaceId;
  name: string;
  venue: string;
  note: string;
  restitution: number;
  friction: number;
  /** 球足の速さ（バウンドで残る速さの割合） */
  pace: number;
}

export const SURFACES: Record<SurfaceId, Surface> = {
  hard: {
    id: 'hard',
    name: 'ハード',
    venue: 'セントラル・アリーナ',
    note: '球足も弾みも標準的。どんな戦い方にも向く',
    restitution: 0.75,
    friction: 0.6,
    pace: 0.93,
  },
  clay: {
    id: 'clay',
    name: 'クレー',
    venue: 'テラ・ロッサ・コート',
    note: '球足が遅く高く弾む。長いラリーになりやすい',
    restitution: 0.8,
    friction: 0.85,
    pace: 0.82,
  },
  grass: {
    id: 'grass',
    name: '芝',
    venue: 'グリーンヒル・ローン',
    note: '球足が速く低く滑る。サーブとネットプレーが有利',
    restitution: 0.67,
    friction: 0.42,
    pace: 1,
  },
};

export const SURFACE_IDS: readonly SurfaceId[] = ['hard', 'clay', 'grass'];

export function surfacePhysics(id: SurfaceId): BallPhysicsParams {
  const { restitution, friction, pace } = SURFACES[id];
  return { ...DEFAULT_PHYSICS, restitution, friction, pace, walls: true };
}
