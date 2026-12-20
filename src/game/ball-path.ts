import { stepBall, type BallEvent, type BallPhysicsParams, type BallState } from '../physics/ball';

/**
 * 打った瞬間に決まるボールの軌道。必要になった分だけ先を計算して覚えておく。
 * 実際の進行も、CPU の先読みも、打点の判定も同じ軌道を読むので、予測と結果がずれない。
 */
export class BallPath {
  readonly dt: number;
  private readonly params: BallPhysicsParams;
  private readonly states: BallState[];
  private readonly events: (readonly BallEvent[])[] = [[]];
  /** その時点までのバウンド回数 */
  private readonly bounces: number[] = [0];

  constructor(initial: BallState, dt: number, params: BallPhysicsParams) {
    this.dt = dt;
    this.params = params;
    this.states = [initial];
  }

  private extend(n: number): void {
    while (this.states.length <= n) {
      const r = stepBall(this.states[this.states.length - 1]!, this.dt, this.params);
      this.states.push(r.state);
      this.events.push(r.events);
      const count = r.events.filter((e) => e.type === 'bounce').length;
      this.bounces.push(this.bounces[this.bounces.length - 1]! + count);
    }
  }

  stateAt(n: number): BallState {
    this.extend(n);
    return this.states[n]!;
  }

  eventsAt(n: number): readonly BallEvent[] {
    this.extend(n);
    return this.events[n]!;
  }

  bouncesAt(n: number): number {
    this.extend(n);
    return this.bounces[n]!;
  }

  /** count 回目のバウンドの時点（maxSteps 以内になければ null） */
  bounceIndex(count: number, maxSteps = 900): number | null {
    for (let n = 1; n <= maxSteps; n++) {
      if (this.bouncesAt(n) >= count) return n;
    }
    return null;
  }
}
