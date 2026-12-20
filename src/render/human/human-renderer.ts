import type { Look } from '../../game/characters';
import { add, cross, dot, normalize, scale, sub, vec3, type Vec3 } from '../../world/vec3';
import type { Camera } from '../camera';
import type { Skeleton } from '../rig';
import {
  bodySteps,
  buildBody,
  RACKET,
  type BodyMesh,
  type BodyShape,
  type PartName,
} from './anatomy';
import { poseBones, type BodyPose } from './bones';
import { BODY_FRAGMENT, BODY_VERTEX, DEPTH_FRAGMENT, DEPTH_VERTEX, SUN } from './shaders';

/** 描く選手 1 人分 */
export interface Figure {
  skeleton: Skeleton;
  look: Look;
  /** 身長の倍率（1.8m が 1） */
  size: number;
  holdsBall: boolean;
  /** ラケットを持っているか */
  armed: boolean;
  tail: { back: number; side: number };
  /** まぶたの閉じ具合（0〜1） */
  blink: number;
}

/** 作業用キャンバスの中の場所と、画面（論理 px）に貼る場所 */
export interface Sprite {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

const ATLAS = 1024;
const SHADOW_MAP = 1024;
/** 1 度に描ける人数（影の地図を 4 つに分けて使う） */
export const MAX_FIGURES = 4;

const shapeOf = (look: Look): BodyShape => ({
  female: look.skirt,
  hair: look.hairStyle,
  headwear: look.headwear,
});
const keyOf = (s: BodyShape): string => `${s.female}|${s.hair}|${s.headwear}`;

interface Model {
  vao: WebGLVertexArrayObject;
  parts: BodyMesh['parts'];
}

interface Program {
  program: WebGLProgram;
  at: (name: string) => WebGLUniformLocation | null;
}

/** 選手を 3D で描く。画面に直接ではなく作業用キャンバスに描き、2D の画面へ貼って使う */
export class HumanRenderer {
  private static shared: HumanRenderer | null | undefined;
  private static readonly meshes = new Map<string, BodyMesh>();

  /** WebGL2 が使えないときは null */
  static get(): HumanRenderer | null {
    if (HumanRenderer.shared === undefined) {
      try {
        HumanRenderer.shared = new HumanRenderer();
      } catch (e) {
        console.info('選手の 3D 表示を使えないため、簡易表示にします', e);
        HumanRenderer.shared = null;
      }
    }
    return HumanRenderer.shared?.ready ? HumanRenderer.shared : null;
  }

  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private body!: Program;
  private depth!: Program;
  private shadowTexture!: WebGLTexture;
  private shadowBuffer!: WebGLFramebuffer;
  private models = new Map<string, Model>();
  private ready = false;

  private constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = ATLAS;
    this.canvas.height = ATLAS;
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 が使えません');
    this.gl = gl;
    this.setup();
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.ready = false;
    });
    this.canvas.addEventListener('webglcontextrestored', () => this.setup());
  }

  private setup(): void {
    const { gl } = this;
    this.models = new Map();
    this.body = createProgram(gl, BODY_VERTEX, BODY_FRAGMENT);
    this.depth = createProgram(gl, DEPTH_VERTEX, DEPTH_FRAGMENT);
    this.shadowTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTexture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_MAP, SHADOW_MAP);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowBuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowBuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_2D,
      this.shadowTexture,
      0,
    );
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.ready = true;
  }

  /**
   * これから使う体を、画面を止めないように少しずつ作っておく。
   * slice は 1 フレームで使う時間（ms）。全員分ができると完了する
   */
  static async warmUp(looks: readonly Look[], slice: number): Promise<void> {
    if (!HumanRenderer.get()) return;
    const waiting = looks.map(shapeOf);
    let current: { key: string; steps: ReturnType<typeof bodySteps> } | null = null;
    const work = (): boolean => {
      const until = performance.now() + slice;
      while (performance.now() < until) {
        if (!current) {
          const shape = waiting.shift();
          if (!shape) return true;
          const key = keyOf(shape);
          if (HumanRenderer.meshes.has(key)) continue;
          current = { key, steps: bodySteps(shape) };
        }
        const r = current.steps.next();
        if (!r.done) continue;
        HumanRenderer.meshes.set(current.key, r.value);
        current = null;
      }
      return false;
    };
    while (!work()) await new Promise(requestAnimationFrame);
  }

  private model(look: Look): Model {
    const shape = shapeOf(look);
    const key = keyOf(shape);
    const known = this.models.get(key);
    if (known) return known;
    let mesh = HumanRenderer.meshes.get(key);
    if (!mesh) {
      mesh = buildBody(shape);
      HumanRenderer.meshes.set(key, mesh);
    }
    const model = { vao: upload(this.gl, mesh), parts: mesh.parts };
    this.models.set(key, model);
    return model;
  }

  /**
   * 選手をまとめて描き、それぞれの体と地面の影の場所を返す。
   * 次に呼ぶと前の絵は消えるので、すぐに使うこと。density は論理 px あたりの実ピクセル数。
   * clip を false にすると、画面の外にはみ出す部分も描く
   */
  render(
    camera: Camera,
    figures: readonly Figure[],
    density: number,
    clip = true,
  ): { body: Sprite | null; shadow: Sprite | null }[] {
    const { gl } = this;
    const list = figures.slice(0, MAX_FIGURES).map((f) => ({
      figure: f,
      pose: poseBones(f.skeleton, f.size, f.tail),
      model: this.model(f.look),
      girth: (f.look.build - 1) * 0.075,
      sun: sunMatrix(f),
    }));
    const boxes = list.flatMap(({ figure }) => {
      const points = outline(figure);
      return [bounds(camera, points, 0.17, clip), bounds(camera, points.map(onGround), 0.12, clip)];
    });
    const sprites = pack(boxes, density);

    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);

    // 1. 太陽から見た奥行き（体に落ちる影に使う）
    gl.useProgram(this.depth.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowBuffer);
    gl.viewport(0, 0, SHADOW_MAP, SHADOW_MAP);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(this.depth.at('uFlatten'), 0);
    list.forEach(({ figure, pose, model, girth, sun }, i) => {
      const half = SHADOW_MAP / 2;
      gl.viewport((i % 2) * half, (i >> 1) * half, half, half);
      this.setShape(this.depth, pose, girth, sun);
      this.drawParts(model, figure, pose, false);
    });

    // 2. 地面の影
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, ATLAS, ATLAS);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(this.depth.at('uFlatten'), 1);
    list.forEach(({ figure, pose, model, girth }, i) => {
      const s = sprites[i * 2 + 1];
      if (!s) return;
      gl.viewport(s.sx, ATLAS - s.sy - s.sh, s.sw, s.sh);
      this.setShape(this.depth, pose, girth, viewMatrix(camera, s, figure));
      this.drawParts(model, figure, pose, false);
    });

    // 3. 体
    const { body } = this;
    gl.useProgram(body.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTexture);
    gl.uniform1i(body.at('uShadow'), 0);
    gl.uniform3f(body.at('uEye'), camera.eye.x, camera.eye.y, camera.eye.z);
    list.forEach(({ figure, pose, model, girth, sun }, i) => {
      const s = sprites[i * 2];
      if (!s) return;
      gl.viewport(s.sx, ATLAS - s.sy - s.sh, s.sw, s.sh);
      this.setShape(body, pose, girth, viewMatrix(camera, s, figure));
      gl.uniformMatrix4fv(body.at('uSun'), false, sun);
      gl.uniform2f(body.at('uShadowAt'), (i % 2) * 0.5, (i >> 1) * 0.5);
      this.setLook(figure);
      this.drawParts(model, figure, pose, true);
    });
    gl.bindVertexArray(null);

    return list.map((_, i) => ({
      body: sprites[i * 2] ?? null,
      shadow: sprites[i * 2 + 1] ?? null,
    }));
  }

  private setShape(p: Program, pose: BodyPose, girth: number, view: Float32Array): void {
    const { gl } = this;
    gl.uniform4fv(p.at('uBones[0]'), pose.matrices);
    gl.uniform1f(p.at('uGirth'), girth);
    gl.uniformMatrix4fv(p.at('uView'), false, view);
  }

  private setLook(f: Figure): void {
    const { gl, body } = this;
    const { look } = f;
    const color = (name: string, hex: string): void => {
      const c = linear(hex);
      gl.uniform3f(body.at(name), c[0], c[1], c[2]);
    };
    color('uSkin', look.skin);
    color('uHair', look.hair);
    color('uShirt', look.shirt);
    color('uTrim', look.trim);
    color('uBottoms', look.bottoms);
    color('uShoes', look.shoes);
    color('uRacket', look.racket);
    color('uHeadwear', look.headColor);
    color('uIris', look.iris ?? '#4a2f1c');
    gl.uniform1f(body.at('uFemale'), look.skirt ? 1 : 0);
    gl.uniform1f(body.at('uBeard'), look.beard ?? 0);
    gl.uniform1f(body.at('uTrousers'), look.trousers ? 1 : 0);
    gl.uniform1f(body.at('uBlink'), f.blink);
  }

  private drawParts(model: Model, f: Figure, pose: BodyPose, color: boolean): void {
    const { gl } = this;
    gl.bindVertexArray(model.vao);
    const draw = (name: PartName): void => {
      const { start, count } = model.parts[name];
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, start * 4);
    };
    draw('body');
    if (f.armed) draw('racket');
    draw(f.armed ? 'rightGrip' : 'rightOpen');
    draw(f.armed && pose.gripping ? 'leftGrip' : 'leftOpen');
    if (f.holdsBall) draw('ball');
    if (!color || !f.armed) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    draw('strings');
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}

// ---- WebGL の部品 ----

function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'シェーダーのエラー');
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'シェーダーのエラー');
  }
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    at: (name) => {
      let l = cache.get(name);
      if (l === undefined) {
        l = gl.getUniformLocation(program, name);
        cache.set(name, l);
      }
      return l;
    },
  };
}

function upload(gl: WebGL2RenderingContext, mesh: BodyMesh): WebGLVertexArrayObject {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const attribute = (index: number, size: number, data: number[]): void => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, gl.FLOAT, false, 0, 0);
  };
  attribute(0, 3, mesh.positions);
  attribute(1, 3, mesh.normals);
  attribute(2, 3, mesh.traits);
  attribute(3, 4, mesh.bones);
  attribute(4, 4, mesh.weights);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(mesh.indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return vao;
}

const colors = new Map<string, readonly [number, number, number]>();

/** #rrggbb を、光の計算に使う明るさに直す */
function linear(hex: string): readonly [number, number, number] {
  let c = colors.get(hex);
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    const f = (shift: number): number => Math.pow(((n >> shift) & 255) / 255, 2.2);
    c = [f(16), f(8), f(0)];
    colors.set(hex, c);
  }
  return c;
}

// ---- 位置の計算 ----

const onGround = (p: Vec3): Vec3 => vec3(p.x + p.y * SUN.x, 0, p.z + p.y * SUN.z);

const centerOf = (k: Skeleton): Vec3 => scale(add(k.leftHip, k.rightHip), 0.5);

/** 体の外側を囲む点 */
function outline({ skeleton: k, size, armed }: Figure): Vec3[] {
  const limbs = [k.leftArm, k.rightArm, k.leftLeg, k.rightLeg];
  const points = [k.head, ...limbs.flatMap((l) => [l.root, l.joint, l.tip])];
  for (const leg of [k.leftLeg, k.rightLeg]) {
    points.push(add(leg.tip, scale(k.footForward, 0.14 * size)));
  }
  if (armed) {
    const side = normalize(cross(k.racketDir, k.racketFace));
    for (const [u, w] of [
      [RACKET.center + RACKET.halfLength, 0],
      [RACKET.center, RACKET.halfWidth],
      [RACKET.center, -RACKET.halfWidth],
    ] as const) {
      points.push(add(k.hand, add(scale(k.racketDir, u * size), scale(side, w * size))));
    }
  }
  return points;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function bounds(
  camera: Camera,
  points: readonly Vec3[],
  margin: number,
  clip: boolean,
): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const q of points) {
    const p = camera.project(q);
    if (!p) return null;
    const m = margin * p.scale;
    x0 = Math.min(x0, p.x - m);
    x1 = Math.max(x1, p.x + m);
    y0 = Math.min(y0, p.y - m);
    y1 = Math.max(y1, p.y + m);
  }
  if (!clip) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  // 画面の外は描かない
  const { width, height } = camera.lens;
  x0 = Math.max(x0, 0);
  y0 = Math.max(y0, 0);
  x1 = Math.min(x1, width);
  y1 = Math.min(y1, height);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** 小さく写る選手は、細かく描いてから縮める */
const FINE_BELOW = 300;

/**
 * 作業用キャンバスに場所を割り当てる。
 * 貼るときにぼけないよう、画面の実ピクセルの境目に合わせる。写らないものは null
 */
function pack(boxes: readonly (Box | null)[], density: number): (Sprite | null)[] {
  for (let shrink = 1; ; shrink *= 0.75) {
    let x = 0;
    let y = 0;
    let row = 0;
    let full = false;
    const out = boxes.map((b): Sprite | null => {
      if (!b) return null;
      const x0 = Math.floor(b.x * density);
      const y0 = Math.floor(b.y * density);
      const w = Math.ceil((b.x + b.w) * density) - x0;
      const h = Math.ceil((b.y + b.h) * density) - y0;
      const k = (h < FINE_BELOW ? 2 : 1) * shrink;
      const sw = Math.max(1, Math.round(w * k));
      const sh = Math.max(1, Math.round(h * k));
      if (x + sw > ATLAS) {
        x = 0;
        y += row + 1;
        row = 0;
      }
      if (sw > ATLAS || y + sh > ATLAS) full = true;
      const sprite = {
        sx: x,
        sy: y,
        sw,
        sh,
        x: x0 / density,
        y: y0 / density,
        w: w / density,
        h: h / density,
      };
      x += sw + 1;
      row = Math.max(row, sh);
      return sprite;
    });
    if (!full) return out;
  }
}

/** カメラと同じ写り方で、sprite の範囲だけを描く行列 */
function viewMatrix(camera: Camera, s: Sprite, f: Figure): Float32Array {
  const { eye, right, up, forward, focal, centerX, centerY } = camera.lens;
  const kx = (2 * focal) / s.w;
  const ky = (2 * focal) / s.h;
  const ox = (2 * (centerX - s.x)) / s.w - 1;
  const oy = 1 - (2 * (centerY - s.y)) / s.h;
  const middle = dot(sub(centerOf(f.skeleton), eye), forward);
  const near = Math.max(0.05, middle - 4);
  const far = middle + 4;
  const kz = (far + near) / (far - near);
  const oz = (-2 * far * near) / (far - near);
  const rows = [
    add(scale(right, kx), scale(forward, ox)),
    add(scale(up, ky), scale(forward, oy)),
    scale(forward, kz),
    forward,
  ];
  return columns(rows, [
    -dot(rows[0]!, eye),
    -dot(rows[1]!, eye),
    -dot(rows[2]!, eye) + oz,
    -dot(rows[3]!, eye),
  ]);
}

const SUN_RANGE = 1.75;

function sunMatrix(f: Figure): Float32Array {
  const forward = normalize(vec3(SUN.x, -1, SUN.z));
  const right = normalize(cross(vec3(0, 0, 1), forward));
  const up = cross(forward, right);
  const c = add(centerOf(f.skeleton), vec3(0, 0.25 * f.size, 0));
  const k = 1 / (SUN_RANGE * f.size);
  const rows = [scale(right, k), scale(up, k), scale(forward, k), vec3(0, 0, 0)];
  return columns(rows, [-dot(rows[0]!, c), -dot(rows[1]!, c), -dot(rows[2]!, c), 1]);
}

/** 行ごとのベクトルを、WebGL の並び（列ごと）の 4x4 行列にする */
function columns(rows: readonly Vec3[], last: readonly number[]): Float32Array {
  const m = new Float32Array(16);
  rows.forEach((r, i) => {
    m[i] = r.x;
    m[4 + i] = r.y;
    m[8 + i] = r.z;
    m[12 + i] = last[i]!;
  });
  return m;
}
