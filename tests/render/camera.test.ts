import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { Camera } from '../../src/render/camera';
import { halfLength, type CourtSide } from '../../src/world/court';
import { vec3 } from '../../src/world/vec3';

const W = CONFIG.screen.width;
const H = CONFIG.screen.height;
const ENDS: CourtSide[] = ['near', 'far'];

function cameraAt(end: CourtSide, followTarget = 0): Camera {
  const camera = new Camera(W, H);
  camera.setEnd(end);
  camera.follow(followTarget);
  return camera;
}

/** エンドの向き（手前 +1、奥 -1） */
const sign = (end: CourtSide): number => (end === 'near' ? 1 : -1);

describe('Camera.project', () => {
  it.each(ENDS)('注視点が画面中央に写る（%s）', (end) => {
    const p = cameraAt(end).project(vec3(0, 0, sign(end) * CONFIG.camera.targetZ))!;
    expect(p.x).toBeCloseTo(W / 2);
    expect(p.y).toBeCloseTo(H / 2);
  });

  it.each(ENDS)('奥の余白の端と、手前ベースラインの 3m 後ろが画面内に入る（%s）', (end) => {
    const camera = cameraAt(end);
    const s = sign(end);
    const farEdge = camera.project(vec3(0, 0, s * (halfLength + CONFIG.court.runoffBack)))!;
    const nearBack = camera.project(vec3(0, 0, -s * (halfLength + 3)))!;
    expect(farEdge.y).toBeGreaterThan(0);
    expect(nearBack.y).toBeLessThan(H);
  });

  it('遠い点ほど scale が小さく、画面の上に写る', () => {
    const camera = cameraAt('near');
    const near = camera.project(vec3(0, 0, -10))!;
    const far = camera.project(vec3(0, 0, 10))!;
    expect(far.scale).toBeLessThan(near.scale);
    expect(far.y).toBeLessThan(near.y);
  });

  it('高さのある点は、同じ地点の地面より上に写る', () => {
    const camera = cameraAt('near');
    const ground = camera.project(vec3(0, 0, 5))!;
    const air = camera.project(vec3(0, 3, 5))!;
    expect(air.y).toBeLessThan(ground.y);
  });

  it('手前エンドでは x > 0 が右、奥エンドでは左に写る（左右反転）', () => {
    expect(cameraAt('near').project(vec3(3, 0, 0))!.x).toBeGreaterThan(W / 2);
    expect(cameraAt('far').project(vec3(3, 0, 0))!.x).toBeLessThan(W / 2);
  });

  it('カメラより後ろの点は null', () => {
    const camera = cameraAt('near');
    expect(camera.project(vec3(0, camera.eye.y, camera.eye.z - 1))).toBeNull();
  });

  it('follow で対象の x の 30% だけ横に動く', () => {
    expect(cameraAt('near', 4).eye.x).toBeCloseTo(4 * CONFIG.camera.followX);
  });
});

describe('Camera.groundAt', () => {
  it.each(ENDS)('地面 → 画面 → 地面 の往復で 1cm 以内に戻る（%s）', (end) => {
    const camera = cameraAt(end, 2);
    for (let x = -8; x <= 8; x += 2) {
      for (let z = -18; z <= 18; z += 3) {
        const p = camera.project(vec3(x, 0, z));
        if (!p) continue;
        const g = camera.groundAt(p.x, p.y)!;
        expect(Math.hypot(g.x - x, g.z - z)).toBeLessThan(0.01);
        expect(g.y).toBe(0);
      }
    }
  });

  it('地平線より上は null', () => {
    expect(cameraAt('near').groundAt(W / 2, -2000)).toBeNull();
  });
});

describe('Camera.depthOf', () => {
  it.each(ENDS)('ネットより相手側の点はネットより遠い（%s）', (end) => {
    const camera = cameraAt(end);
    const s = sign(end);
    const net = camera.depthOf(vec3(0, 0, 0));
    expect(camera.depthOf(vec3(0, 2, s * 5))).toBeGreaterThan(net);
    expect(camera.depthOf(vec3(0, 2, -s * 5))).toBeLessThan(net);
  });

  it('高さによって変わらない', () => {
    const camera = cameraAt('near');
    expect(camera.depthOf(vec3(0, 5, 3))).toBe(camera.depthOf(vec3(0, 0, 3)));
  });
});

describe('地面上の方向', () => {
  it('手前エンドは +z が前・+x が右、奥エンドは逆', () => {
    expect(cameraAt('near').groundForward).toEqual(vec3(0, 0, 1));
    expect(cameraAt('near').groundRight).toEqual(vec3(1, 0, 0));
    expect(cameraAt('far').groundForward).toEqual(vec3(0, 0, -1));
    expect(cameraAt('far').groundRight).toEqual(vec3(-1, 0, 0));
  });
});
