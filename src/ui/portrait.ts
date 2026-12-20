import type { Look } from '../game/characters';
import { createActor } from '../game/actor';
import { Camera } from '../render/camera';
import { playerDrawables } from '../render/player-renderer';
import { createPose, stepPose } from '../render/rig';
import { vec3 } from '../world/vec3';

/** 選手の立ち姿を小さなキャンバスに描く（選手選択と試合前の紹介用） */
export function portrait(look: Look, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const ratio = 2;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.className = 'portrait';
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.scale(ratio, ratio);
  const actor = createActor('far');
  actor.body = { ...actor.body, pos: vec3(0, 0, 0) };
  let pose = createPose();
  const size = look.height / 1.8;
  for (let i = 0; i < 60; i++) pose = stepPose(pose, actor, null, 'rest', size, 1 / 60);
  const camera = new Camera(width, height);
  camera.setView({ eye: vec3(0.9, 1.5, -5), target: vec3(0.02, 1.12, 0), fovYDeg: 22 });
  const items = playerDrawables(camera, {
    body: actor.body,
    pose,
    look,
    at: actor.body.pos,
    holdsBall: false,
  });
  for (const d of items) d.draw(ctx);
  return canvas;
}
