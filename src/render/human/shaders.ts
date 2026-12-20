import { BONE_COUNT, HEAD_Y } from './anatomy';

/** 太陽の向き。地面の影が高さ 1m につき x へ 0.42m、z へ 0.22m 伸びる */
export const SUN = { x: 0.42, z: 0.22 } as const;

const SKIN_VERTEX = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aTraits;
layout(location = 3) in vec4 aBones;
layout(location = 4) in vec4 aWeights;
uniform vec4 uBones[${BONE_COUNT * 3}];
uniform float uGirth;

mat3x4 skinMatrix() {
  mat3x4 m = mat3x4(0.0);
  for (int i = 0; i < 4; i++) {
    int b = int(aBones[i]) * 3;
    m += aWeights[i] * mat3x4(uBones[b], uBones[b + 1], uBones[b + 2]);
  }
  return m;
}
vec3 restPosition() { return aPos + aNormal * uGirth * aTraits.z; }
`;

/** 影の地図と、地面の影に使う。形だけを描く */
export const DEPTH_VERTEX = `#version 300 es
precision highp float;
${SKIN_VERTEX}
uniform mat4 uView;
uniform float uFlatten;
void main() {
  vec3 p = vec4(restPosition(), 1.0) * skinMatrix();
  // 地面の影：太陽と反対の方向へ、高さに応じてずらして地面に倒す
  vec3 q = vec3(p.x + p.y * ${SUN.x}, 0.0, p.z + p.y * ${SUN.z});
  gl_Position = uView * vec4(mix(p, q, uFlatten), 1.0);
}`;

export const DEPTH_FRAGMENT = `#version 300 es
precision mediump float;
out vec4 color;
void main() { color = vec4(0.02, 0.04, 0.09, 1.0); }`;

export const BODY_VERTEX = `#version 300 es
precision highp float;
${SKIN_VERTEX}
uniform mat4 uView;
uniform mat4 uSun;
out vec3 vRest;
out vec3 vRestNormal;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vSun;
out float vOpen;
flat out int vMaterial;
flat out vec3 vAxisX;
flat out vec3 vAxisY;
flat out vec3 vAxisZ;
void main() {
  mat3x4 m = skinMatrix();
  vec3 p = vec4(restPosition(), 1.0) * m;
  vRest = aPos;
  vRestNormal = aNormal;
  vWorld = p;
  vNormal = vec4(aNormal, 0.0) * m;
  vec4 s = uSun * vec4(p + normalize(vNormal) * 0.006, 1.0);
  vSun = s.xyz * 0.5 + 0.5;
  vOpen = aTraits.y;
  vMaterial = int(aTraits.x + 0.5);
  vAxisX = normalize(vec4(1.0, 0.0, 0.0, 0.0) * m);
  vAxisY = normalize(vec4(0.0, 1.0, 0.0, 0.0) * m);
  vAxisZ = normalize(vec4(0.0, 0.0, 1.0, 0.0) * m);
  gl_Position = uView * vec4(p, 1.0);
}`;

export const BODY_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vRest;
in vec3 vRestNormal;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vSun;
in float vOpen;
flat in int vMaterial;
flat in vec3 vAxisX;
flat in vec3 vAxisY;
flat in vec3 vAxisZ;
out vec4 color;

uniform vec3 uEye;
uniform vec3 uSkin;
uniform vec3 uHair;
uniform vec3 uShirt;
uniform vec3 uTrim;
uniform vec3 uBottoms;
uniform vec3 uShoes;
uniform vec3 uRacket;
uniform vec3 uHeadwear;
uniform vec3 uIris;
uniform float uFemale;
uniform float uBeard;
uniform float uTrousers;
uniform float uBlink;
uniform sampler2DShadow uShadow;
uniform vec2 uShadowAt;

const vec3 SUN_DIR = normalize(vec3(-${SUN.x}, 1.0, -${SUN.z}));

float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
        mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
        mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

// 画素より細かい模様がちらつかないよう、境目を画素の幅でぼかす
float edge(float d) { float w = max(fwidth(d), 1e-5); return smoothstep(-w, w, d); }
float inside(float d) { return 1.0 - edge(d); }
// 太さ 2t の細い模様。画素より細いときは、その分だけ薄くする
float thin(float d, float t) { return inside(abs(d) - t) * min(1.0, 2.0 * t / max(fwidth(d), 1e-5)); }

float folds(vec3 p) {
  float drape = noise(vec3(p.x * 16.0, p.y * 5.0 + p.x * 4.0, p.z * 16.0));
  float crease = noise(vec3(p.x * 9.0 + p.y * 14.0, p.y * 24.0, p.z * 9.0));
  return drape * 0.65 + crease * 0.35;
}

struct Paint {
  vec3 albedo;
  float gloss;
  float shine;
  float skin;
  float cloth;
};

Paint paintSkin(vec3 p) {
  vec3 c = uSkin;
  c *= 0.95 + 0.1 * noise(p * 55.0);
  return Paint(c, 26.0, 0.16, 1.0, 0.0);
}

/** 顔：頭の中心を原点にした座標で、目・眉・唇・ひげを描く */
Paint paintFace(vec3 rest) {
  Paint s = paintSkin(rest);
  vec3 q = rest - vec3(0.0, ${HEAD_Y.toFixed(3)}, 0.0);
  float ax = abs(q.x);
  vec3 c = s.albedo;
  float front = smoothstep(0.02, 0.05, q.z);
  vec3 blood = c * vec3(1.06, 0.78, 0.72);
  // ほお・鼻・耳は血色がよい
  float flush = exp(-dot(vec2(ax - 0.045, q.y + 0.028), vec2(ax - 0.045, q.y + 0.028)) * 2600.0);
  flush += 0.7 * exp(-dot(vec2(ax, q.y + 0.03), vec2(ax, q.y + 0.03)) * 5200.0);
  flush += 0.8 * smoothstep(0.072, 0.082, ax);
  c = mix(c, blood, clamp(flush, 0.0, 1.0) * 0.55);

  // ひげ
  float jawline = smoothstep(-0.024, -0.05, q.y - 0.35 * max(0.0, ax - 0.03));
  float lipArea = inside(length(vec2(ax / 0.027, (q.y + 0.0585) / 0.0135)) - 1.0);
  float beard = jawline * smoothstep(-0.025, 0.01, q.z) * smoothstep(-0.145, -0.115, q.y);
  beard *= 1.0 - lipArea * 0.95;
  c = mix(c, uHair * (0.8 + 0.5 * noise(q * vec3(700.0, 260.0, 700.0))), beard * uBeard);

  // 唇
  float upper = (q.y + 0.0585) - (0.0078 - 0.0035 * smoothstep(0.004, 0.0, ax)) * sqrt(max(0.0, 1.0 - pow(ax / 0.0245, 2.0)));
  float lower = -(q.y + 0.0585) - 0.0095 * sqrt(max(0.0, 1.0 - pow(ax / 0.0215, 2.0)));
  float lips = inside(max(max(upper, lower), ax - 0.0245)) * front;
  vec3 lipColor = mix(uSkin * vec3(0.86, 0.56, 0.53), vec3(0.52, 0.13, 0.13), uFemale * 0.3);
  c = mix(c, lipColor, lips * 0.85);
  float mouth = thin(q.y + 0.0585 - 0.0012 * cos(ax * 260.0), 0.0008) * inside(ax - 0.0225) * front;
  c = mix(c, lipColor * 0.25, mouth);
  s.shine = mix(s.shine, 0.3, lips);

  // 鼻の穴
  float nostril = inside(length(vec2((ax - 0.0075) / 0.0034, (q.y + 0.0385) / 0.0022)) - 1.0) * smoothstep(0.08, 0.09, q.z);
  c = mix(c, uSkin * 0.18, nostril * 0.8);

  // 眉
  float arch = 0.0265 + 0.0045 * sin(clamp((ax - 0.012) / 0.036, 0.0, 1.0) * 2.4);
  float thick = mix(0.0036, 0.0024, uFemale) * smoothstep(0.052, 0.034, ax) + 0.0007;
  float brow = thin(q.y - arch, thick) * inside(0.0125 - ax) * inside(ax - 0.05) * front;
  c = mix(c, uHair * 0.75, brow * 0.88);

  // 目
  vec2 e = vec2(ax - 0.031, q.y - 0.0045);
  float u = e.x / 0.0148;
  float lidTop = 0.0066 * (1.0 - u * u) * (1.0 - uBlink * 0.95) + 0.0012 * u;
  float lidLow = -0.0046 * (1.0 - u * u) + 0.0012 * u;
  float slit = max(e.y - lidTop, lidLow - e.y);
  float eye = inside(max(slit, abs(u) * 0.0148 - 0.0148)) * front * min(1.0, 0.009 / max(fwidth(q.y), 1e-5));
  float iris = length(e - vec2(0.0, 0.0012));
  vec3 ball = vec3(0.78, 0.75, 0.72) * (0.72 + 0.28 * smoothstep(0.0066, -0.002, e.y));
  ball = mix(ball, uIris * (0.65 + 0.7 * smoothstep(0.0, 0.006, iris)), inside(iris - 0.0064));
  ball = mix(ball, vec3(0.012), inside(iris - 0.0029));
  ball = mix(ball, vec3(1.0), inside(length(e - vec2(-0.0018, 0.0036)) - 0.0012));
  // 小さく映るときは、まつ毛と瞳が混ざって暗く見える（白目が残ると眼鏡に見える）
  float far = smoothstep(0.0018, 0.005, fwidth(q.y));
  ball = mix(ball, uSkin * 0.22, far * 0.75);
  c = mix(c, ball, eye);
  // まつ毛と二重
  float lash = thin(e.y - lidTop - 0.0006, mix(0.0009, 0.0015, uFemale)) * inside(abs(u) - 1.06) * front;
  c = mix(c, vec3(0.02, 0.015, 0.012), lash * 0.85);
  float crease = thin(e.y - lidTop - 0.0042, 0.0007) * inside(abs(u) - 0.95) * front;
  c = mix(c, c * 0.62, crease * 0.7);
  s.skin *= 1.0 - eye;
  s.shine = mix(s.shine, 0.5 * (1.0 - far), eye);
  s.albedo = c;
  return s;
}

Paint paintHair(vec3 p) {
  vec3 q = p - vec3(0.0, ${HEAD_Y.toFixed(3)}, 0.0);
  float around = atan(q.x, q.z + 0.04);
  float strand = noise(vec3(around * 42.0, q.y * 22.0, 1.0)) * 0.6 + noise(vec3(around * 110.0, q.y * 30.0, 5.0)) * 0.4;
  strand = mix(0.5, strand, smoothstep(0.02, 0.055, length(q.xz + vec2(0.0, 0.04))));
  return Paint(uHair * (0.62 + 0.76 * strand), 34.0, 0.22, 0.0, 0.0);
}

Paint paintShirt(vec3 p, inout vec3 n) {
  vec3 c = uShirt;
  float ax = abs(p.x);
  float arm = (ax - 0.185) * 0.82 - (p.y - 1.41) * 0.5724;
  bool onArm = ax > 0.19;
  if (uFemale > 0.5) {
    // 脇の切り替え
    float side = 0.108 + 0.1 * pow(abs(p.y - 1.1), 1.4) * 2.0;
    c = mix(c, uTrim, edge(ax - side) * inside(p.y - 1.33));
  } else {
    if (onArm) c = mix(c, uTrim, edge(arm - 0.162));
    else {
      // 胸から背中へ回る帯
      c = mix(c, uTrim, inside(abs(p.y - 1.322) - 0.0115));
      c = mix(c, uTrim, inside(abs(p.y - 1.296) - 0.003));
    }
    // 前立てとボタン
    if (p.z > 0.0 && !onArm) {
      float placket = inside(max(ax - 0.0135, 1.375 - p.y));
      c = mix(c, c * 0.86, placket * (0.35 + 0.65 * edge(ax - 0.0115)));
      for (int i = 0; i < 3; i++) {
        float b = length(vec2(p.x, p.y - 1.392 - float(i) * 0.034)) - 0.0042;
        c = mix(c, vec3(0.85), inside(b));
      }
    }
    // 左胸のしるし
    if (p.z > 0.0) c = mix(c, uTrim, inside(length(vec2(p.x + 0.075, p.y - 1.362)) - 0.0115));
  }
  // 縫い目
  float seam = inside(abs(p.y - 0.905) - 0.0011);
  c *= 1.0 - 0.25 * seam;
  c *= 0.97 + 0.06 * noise(p * 380.0);
  return Paint(c, 12.0, 0.04, 0.0, 1.0);
}

Paint paintBottoms(vec3 p) {
  vec3 c = uBottoms;
  if (uFemale > 0.5) {
    c = mix(c, uTrim, inside(abs(p.y - 0.677) - 0.0035) * edge(length(p.xz) - 0.15));
  } else {
    float side = inside(abs(p.z) - 0.013) * edge(abs(p.x) - 0.13);
    c = mix(c, uTrim, side);
  }
  c *= 0.97 + 0.06 * noise(p * 380.0);
  return Paint(c, 12.0, 0.05, 0.0, 1.0);
}

Paint paintShoe(vec3 rest) {
  vec3 p = vec3(abs(rest.x) - 0.095, rest.y - 0.03, rest.z);
  vec3 c = uShoes;
  float sole = inside(p.y + 0.0245);
  // 横の流線と、つま先の補強
  float swoosh = inside(abs(p.y + 0.004 - (p.z - 0.03) * 0.22) - 0.0075 * smoothstep(0.13, 0.0, abs(p.z - 0.03)));
  c = mix(c, uTrim, swoosh * smoothstep(0.018, 0.03, abs(p.x)));
  c = mix(c, c * 0.72, inside(abs(length(vec2(p.x, p.z - 0.115)) - 0.052) - 0.0015));
  // 靴ひも
  float laces = inside(abs(fract(p.z * 62.0) - 0.5) - 0.24) * inside(abs(p.x) - 0.017) * smoothstep(0.0, 0.012, p.y) * smoothstep(0.02, 0.03, p.z);
  c = mix(c, vec3(0.9), laces);
  c = mix(c, vec3(0.86), sole);
  c = mix(c, uTrim * 0.8, inside(abs(p.y + 0.034) - 0.002));
  return Paint(c, 30.0, 0.14, 0.0, 0.0);
}

Paint paintStrings(vec3 p, out float alpha) {
  // 縦 16 本・横 19 本。画素より細いときは、平均の濃さになる
  vec2 g = vec2(p.x / 0.0155, (p.y - 0.52) / 0.0172);
  vec2 w = fwidth(g) + 1e-4;
  vec2 d = abs(fract(g) - 0.5);
  vec2 half_ = vec2(0.055);
  vec2 line = clamp((half_ + w * 0.5 - (0.5 - d)) / w, 0.0, 1.0) * min(vec2(1.0), (half_ * 2.0) / w + 0.25);
  alpha = clamp(max(line.x, line.y), 0.0, 1.0) * 0.85;
  return Paint(vec3(0.92, 0.93, 0.86), 30.0, 0.2, 0.0, 0.0);
}

float sunlight(vec3 at) {
  if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) return 1.0;
  float sum = 0.0;
  for (int i = -1; i <= 1; i++) {
    for (int j = -1; j <= 1; j++) {
      vec2 o = vec2(float(i), float(j)) * 1.3 / 512.0;
      vec2 uv = clamp(at.xy + o, 0.002, 0.998) * 0.5 + uShadowAt;
      sum += texture(uShadow, vec3(uv, at.z - 0.0035));
    }
  }
  return sum / 9.0;
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(uEye - vWorld);
  if (dot(n, v) < 0.0 && vMaterial != 1) n = normalize(n - v * dot(n, v) * 1.02);
  float alpha = 1.0;
  Paint s;
  if (uTrousers > 0.5 && (vMaterial == 6 || (vMaterial == 0 && vRest.y < 0.8 && vRest.y > 0.1 && abs(vRest.x) < 0.25)))
    s = Paint(uBottoms, 12.0, 0.04, 0.0, 1.0);
  else if (vMaterial == 0) s = paintSkin(vRest);
  else if (vMaterial == 1) s = paintFace(vRest);
  else if (vMaterial == 2) s = paintHair(vRest);
  else if (vMaterial == 3) s = paintShirt(vRest, n);
  else if (vMaterial == 4) s = paintBottoms(vRest);
  else if (vMaterial == 5) s = paintShoe(vRest);
  else if (vMaterial == 6) s = Paint(vec3(0.86) * (0.9 + 0.1 * sin(vRest.y * 900.0)), 8.0, 0.02, 0.0, 1.0);
  else if (vMaterial == 7) s = Paint(uHeadwear * (0.95 + 0.1 * noise(vRest * 400.0)), 12.0, 0.04, 0.0, 1.0);
  else if (vMaterial == 8) s = Paint(uRacket, 70.0, 0.6, 0.0, 0.0);
  else if (vMaterial == 9) s = Paint(vec3(0.035) * (0.7 + 0.6 * step(0.5, fract(vRest.y * 42.0 + vRest.x * 12.0))), 14.0, 0.08, 0.0, 0.0);
  else if (vMaterial == 10) s = Paint(vec3(0.62, 0.8, 0.06), 8.0, 0.02, 0.0, 1.0);
  else if (vMaterial == 11) s = paintStrings(vRest, alpha);
  else s = Paint(uTrim, 10.0, 0.03, 0.0, 1.0);

  // 布のしわ：休んだ姿勢の座標で凹凸を作り、骨の向きに合わせて法線を傾ける
  if (vMaterial == 3 || vMaterial == 4) {
    float d = 0.004;
    float h0 = folds(vRest);
    vec3 g = vec3(folds(vRest + vec3(d, 0, 0)), folds(vRest + vec3(0, d, 0)), folds(vRest + vec3(0, 0, d))) - h0;
    g -= vRestNormal * dot(g, vRestNormal);
    float amount = vMaterial == 3 ? 3.4 : 2.6;
    amount *= mix(1.0, 0.55, uFemale);
    n = normalize(n - (vAxisX * g.x + vAxisY * g.y + vAxisZ * g.z) * amount);
    s.albedo *= 0.9 + 0.2 * h0;
  }

  float sun = sunlight(vSun);
  float ndl = dot(n, SUN_DIR);
  float lit = max(ndl, 0.0) * sun;
  float open = mix(0.42, 1.0, vOpen);
  // 袖や裾の内側は暗い
  if (s.cloth > 0.5 && vMaterial != 10) open *= mix(1.0, 0.45, smoothstep(0.75, 0.95, -vRestNormal.y) * step(vRest.y, 1.42));

  vec3 sky = mix(vec3(0.34, 0.33, 0.31), vec3(0.52, 0.58, 0.68), n.y * 0.5 + 0.5);
  vec3 sunColor = vec3(1.16, 1.08, 0.96);
  vec3 light = sky * open + sunColor * lit;
  // 肌：明暗の境目に赤みがにじむ
  float wrap = max((ndl + 0.35) / 1.35, 0.0) * mix(0.35, 1.0, sun);
  light += s.skin * vec3(0.2, 0.055, 0.03) * wrap * (1.0 - max(ndl, 0.0)) * 1.1;
  vec3 c = s.albedo * light;

  vec3 h = normalize(SUN_DIR + v);
  float spec = pow(max(dot(n, h), 0.0), s.gloss) * s.shine * sun;
  if (vMaterial == 2) {
    // 髪のつや：毛の流れに沿った帯になる
    float th = dot(normalize(vAxisY - n * dot(vAxisY, n)), h);
    spec = pow(sqrt(max(0.0, 1.0 - th * th)), 60.0) * 0.2 * (0.35 + 0.65 * sun) * max(0.0, ndl + 0.3);
    c += spec * mix(vec3(1.0), uHair * 3.0, 0.5);
  } else c += spec * sunColor;
  float rim = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  c += rim * sky * open * (s.skin * 0.16 + s.cloth * 0.1 + 0.05);

  // 明るいところをなだらかに抑え、画面の色へ直す
  c = c * (1.0 + c * 0.06) / (1.0 + c * 0.22);
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  color = vec4(c * alpha, alpha);
}`;
