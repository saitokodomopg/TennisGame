import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { createPlayer, type PlayerState } from '../../src/player/player';
import { createPose, joints, stepPose } from '../../src/render/player-pose';
import { sideSign } from '../../src/world/court';
import { vec3 } from '../../src/world/vec3';

const DT = CONFIG.loop.stepSeconds;

describe('stepPose', () => {
  it('止まっていれば位相は進まず、速いほど速く進む', () => {
    const p = createPlayer('near');
    const pose = createPose(p);
    const phaseAt = (speed: number): number =>
      stepPose(pose, { ...p, vel: vec3(speed, 0, 0) }, DT).phase;
    expect(phaseAt(0)).toBe(0);
    expect(phaseAt(3)).toBeGreaterThan(0);
    expect(phaseAt(6)).toBeCloseTo(phaseAt(3) * 2);
  });

  it('構えの見た目は設定した時間で切り替わる', () => {
    const p = createPlayer('near');
    const left: PlayerState = { ...p, side: 'left' };
    const seconds = CONFIG.playerRender.stanceBlendSeconds;
    const half = stepPose(createPose(p), left, seconds / 2);
    expect(half.stance).toBeCloseTo(0);
    expect(stepPose(half, left, seconds).stance).toBe(-1);
  });
});

describe.each(['near', 'far'] as const)('joints（%s）', (end) => {
  const sign = sideSign(end);

  it('構えと同じ側にラケットがある', () => {
    const racketRight = (side: PlayerState['side']): number => {
      const p: PlayerState = { ...createPlayer(end), side };
      return (joints(p, createPose(p)).racketHead.x - p.pos.x) * sign;
    };
    expect(racketRight('right')).toBeGreaterThan(0.5);
    expect(racketRight('left')).toBeLessThan(-0.5);
  });

  it('ネット際でも、切り替えの途中を含めて手とラケットがネットを越えない', () => {
    const pos = vec3(0, 0, -CONFIG.player.boundaryMargin * sign);
    const p: PlayerState = { ...createPlayer(end), pos };
    for (let stance = -1; stance <= 1; stance += 0.25) {
      const j = joints(p, { phase: 0, stance });
      for (const v of [j.grip, j.racketHead, j.leftArm.tip, j.rightArm.tip]) {
        expect(v.z * sign).toBeLessThan(0);
      }
    }
  });
});
