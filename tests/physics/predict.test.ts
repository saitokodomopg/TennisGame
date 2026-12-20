import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { Ball, type BallState } from '../../src/physics/ball';
import { crossingHeight, firstBounce, predict } from '../../src/physics/predict';
import { topspinVector } from '../../src/physics/spin';
import { vec3 } from '../../src/world/vec3';

const DT = CONFIG.loop.stepSeconds;

function launchState(): BallState {
  const vel = vec3(1.5, 4, 26);
  return {
    pos: vec3(-1, 1, -11.5),
    vel,
    spin: topspinVector(vel, 1800),
    mode: 'flying',
    touchingNet: false,
  };
}

describe('predict', () => {
  it('予測したバウンド地点が、実際の Ball の更新と一致する', () => {
    const start = launchState();
    const predicted = firstBounce(predict(start, 3))!;
    expect(predicted).not.toBeNull();

    const ball = new Ball();
    ball.launch(start.pos, start.vel, start.spin);
    let actual = null;
    for (let i = 0; i < 360 && !actual; i++) {
      ball.update(DT);
      const e = ball.events.find((ev) => ev.type === 'bounce');
      if (e && e.type === 'bounce') actual = e;
    }
    expect(actual).not.toBeNull();
    expect(actual!.pos).toEqual(predicted.pos);
  });

  it('予測しても元の状態は変わらない', () => {
    const start = launchState();
    const copy = structuredClone(start);
    predict(start, 3);
    expect(start).toEqual(copy);
  });

  it('ボールが止まるか場外に出たら打ち切る', () => {
    const traj = predict(launchState(), 30);
    expect(traj.points.at(-1)!.t).toBeLessThan(30);
  });
});

describe('crossingHeight', () => {
  it('上りと下りで、指定した高さを通過する点を求める', () => {
    const start: BallState = {
      pos: vec3(0, 0.5, -10),
      vel: vec3(0, 6, 10),
      spin: vec3(0, 0, 0),
      mode: 'flying',
      touchingNet: false,
    };
    const traj = predict(start, 3);
    const up = crossingHeight(traj, 1.5, false)!;
    const down = crossingHeight(traj, 1.5, true)!;
    expect(up.pos.y).toBe(1.5);
    expect(down.pos.y).toBe(1.5);
    expect(up.t).toBeLessThan(down.t);
    expect(down.pos.z).toBeGreaterThan(up.pos.z);
  });

  it('届かない高さなら null', () => {
    const start: BallState = {
      pos: vec3(0, 0.5, -10),
      vel: vec3(0, 2, 10),
      spin: vec3(0, 0, 0),
      mode: 'flying',
      touchingNet: false,
    };
    expect(crossingHeight(predict(start, 3), 5, true)).toBeNull();
  });
});
