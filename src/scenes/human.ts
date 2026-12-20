import type { InputState } from '../core/input';
import { idealStand } from '../game/ai';
import { clamp } from '../game/math';
import type { PlayerId } from '../game/score';
import { serveKindFrom, shotKindFrom } from '../game/shots';
import {
  NO_CONTROLS,
  SERVE_IDEAL_TIME,
  SERVE_SWING_TIME,
  type Controls,
  type World,
} from '../game/world';
import { intentFromKeys } from '../player/intent';
import type { Camera } from '../render/camera';
import { fillGroundCircle, fillPolygon, strokeGroundCircle } from '../render/court-renderer';
import { halfLength, sideSign } from '../world/court';
import { vec3, type Vec3 } from '../world/vec3';

/** マウスが指しているコート上の地点。地平線より上でも、コートの奥の端として扱う */
export function aimFromMouse(camera: Camera, x: number, y: number): Vec3 {
  const sign = sideSign(camera.end);
  const limit = halfLength + 2.5;
  const p = camera.groundAt(x, y);
  if (p && p.z * sign < limit) return vec3(clamp(p.x, -9, 9), 0, p.z);
  const edge = camera.project(vec3(0, 0, limit * sign));
  const q = camera.groundAt(x, edge ? edge.y : 0);
  return vec3(clamp(q?.x ?? 0, -9, 9), 0, limit * sign);
}

/** キーボードとマウスを、1 人の選手の操作に変える */
export class HumanControl {
  aim: Vec3 = vec3(0, 0, 8);
  private readonly world: World;
  private readonly id: PlayerId;
  private readonly camera: Camera;
  private stand: Vec3 | null = null;
  private standAge = 0;

  constructor(world: World, id: PlayerId, camera: Camera) {
    this.world = world;
    this.id = id;
    this.camera = camera;
  }

  read(input: InputState): Controls {
    this.aim = aimFromMouse(this.camera, input.mouse.x, input.mouse.y);
    const actor = this.world.actors[this.id];
    const serving = actor.swing.phase === 'hold' || actor.swing.phase === 'toss';
    const click = input.clicks[input.clicks.length - 1];
    const controls: Controls = { ...NO_CONTROLS, ...intentFromKeys(input), aim: this.aim };
    if (serving) {
      controls.toss = input.wasPressed('Space');
      if (click) controls.serve = serveKindFrom(click);
    } else if (click) {
      controls.swing = shotKindFrom(click);
    }
    return controls;
  }

  private incoming(): boolean {
    const { world, id } = this;
    return world.live && world.lastHitter !== id && world.bounces < 2;
  }

  /** 打ちやすい立ち位置（打つ番でなければ null）。計算を抑えるため 0.1 秒ごとに求め直す */
  standSpot(dt: number): Vec3 | null {
    if (!this.incoming()) {
      this.stand = null;
      this.standAge = 0;
      return null;
    }
    this.standAge -= dt;
    if (this.standAge <= 0) {
      this.standAge = 0.1;
      this.stand = idealStand(this.world, this.id);
    }
    return this.stand;
  }

  /** 狙いの輪・落ちる地点・立ち位置・サーブの区画を地面に描く */
  drawDecals(ctx: CanvasRenderingContext2D, assist: boolean, time: number, dt: number): void {
    const { world, camera, id } = this;
    const actor = world.actors[id];
    const phase = actor.swing.phase;
    const serving = phase === 'hold' || phase === 'toss' || phase === 'serveSwing';

    if (serving) {
      const box = world.serveTarget();
      if (box) {
        const a = 0.13 + 0.05 * Math.sin(time * 4);
        fillPolygon(
          ctx,
          camera,
          [
            vec3(box.x0, 0, box.z0),
            vec3(box.x1, 0, box.z0),
            vec3(box.x1, 0, box.z1),
            vec3(box.x0, 0, box.z1),
          ],
          `rgba(250, 235, 110, ${a})`,
        );
      }
    }

    if (assist && this.incoming()) {
      const landing = world.nextLanding();
      if (landing) {
        const t = landing.steps * world.dt;
        strokeGroundCircle(
          ctx,
          camera,
          landing.pos,
          0.22 + t * 0.75,
          'rgba(255, 255, 255, 0.75)',
          2,
        );
        fillGroundCircle(ctx, camera, landing.pos, 0.12, 'rgba(255, 255, 255, 0.8)');
      }
      const spot = this.standSpot(dt);
      if (spot) {
        const near = Math.hypot(spot.x - actor.body.pos.x, spot.z - actor.body.pos.z) < 0.6;
        const color = near ? 'rgba(134, 239, 172, 0.95)' : 'rgba(56, 189, 248, 0.9)';
        fillGroundCircle(
          ctx,
          camera,
          spot,
          0.42,
          near ? 'rgba(134,239,172,0.25)' : 'rgba(56,189,248,0.2)',
        );
        strokeGroundCircle(ctx, camera, spot, 0.42, color, 2.5);
      }
    }

    // 狙い：内側の点がカーソル、外側の輪が今の精度での散らばり
    const ready = phase === 'prep' || phase === 'toss' || phase === 'serveSwing';
    const color = ready ? '250, 224, 70' : '255, 255, 255';
    if (assist && (serving || this.incoming())) {
      const r = world.expectedScatter(id) * 1.4;
      strokeGroundCircle(ctx, camera, this.aim, r, `rgba(${color}, ${ready ? 0.9 : 0.4})`, 2);
      if (ready) fillGroundCircle(ctx, camera, this.aim, r, `rgba(${color}, 0.12)`);
    }
    fillGroundCircle(ctx, camera, this.aim, 0.13, `rgba(${color}, 0.95)`);
    strokeGroundCircle(ctx, camera, this.aim, 0.26, `rgba(${color}, 0.85)`, 1.5);
  }

  /** トス中、ボールのまわりに打つタイミングの輪を描く */
  drawTossTiming(ctx: CanvasRenderingContext2D): void {
    const { world, camera, id } = this;
    const { phase, t } = world.actors[id].swing;
    if (phase !== 'toss') return;
    const p = camera.project(world.ball.pos);
    if (!p) return;
    const q = world.serveQuality(t + SERVE_SWING_TIME);
    const off = t + SERVE_SWING_TIME - SERVE_IDEAL_TIME;
    const r = 13 + Math.abs(off) * 80;
    ctx.save();
    ctx.lineWidth = q > 0.95 ? 4 : 2.5;
    ctx.strokeStyle = q > 0.95 ? '#86efac' : q > 0.6 ? '#fde047' : 'rgba(255, 255, 255, 0.75)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
