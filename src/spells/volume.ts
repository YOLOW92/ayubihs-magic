// 狂风的漏斗、寒潮的冷雾：真的沿视线积分的体积，不是贴图片。画在特效层（半分辨率），软边自己比深度图，雾里能站人。
// 每一份只由 uniform 决定，数字全由法术年龄算出，倒流照样成立。外接盒投到屏幕上取一个矩形来画，镜头钻进去就画满屏。
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { U, SKY, LIGHTS_PARS } from '../render/shared';
import { AXIS } from '../fx/sprites';

const VERT = (extra: string, body: string) => /* glsl */`precision highp float; precision highp int; precision highp sampler2D;
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition, uLo, uHi; out vec3 vD; ${extra}
void main() { vec2 lo = vec2(1.), hi = vec2(-1.); bool full = false; for (int i = 0; i < 8; i++) { vec4 q = projectionMatrix * viewMatrix * vec4(mix(uLo, uHi, vec3(i & 1, (i >> 1) & 1, i >> 2)), 1.); if (q.w < .2) full = true; else { lo = min(lo, q.xy / q.w); hi = max(hi, q.xy / q.w); } }
  if (full) { lo = vec2(-1.); hi = vec2(1.); } vec2 p = mix(clamp(lo, -1., 1.), clamp(hi, -1., 1.), position.xy); gl_Position = vec4(p, 0., 1.);
  vD = (vec4((p + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1., 0.) * viewMatrix).xyz; ${body} }`;
const PARS = /* glsl */`precision highp float; precision highp int; precision highp sampler2D; uniform sampler2D tDepth, tNoise; uniform vec2 uRes; uniform float uHasDepth, uNow, uFrame; uniform vec3 cameraPosition; in vec3 vD; out vec4 o; ${SKY}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p + mod(uFrame, 64.) * 5.588, vec2(.06711056, .00583715)))); }
float sceneZ() { return uHasDepth > .5 ? texelFetch(tDepth, ivec2(gl_FragCoord.xy / uRes * vec2(textureSize(tDepth, 0))), 0).r : 400.; }`;

// ---- 漏斗 ----
// uF 年龄, 力度, 高, 根部以上的基准粗细 | uG 柱子长到几成, 中轴弯曲(米), 湿地, 裙边
const FUNNEL = /* glsl */`${PARS}${AXIS}
uniform vec3 uBase; uniform vec4 uF, uG; flat in vec3 vL[4]; flat in vec3 vA0, vA1;
float rad(float y) { y = clamp(y, 0., 1.1); return uF.w * (.36 + .30 * y + 1.42 * y * y); }
vec2 mid(float y) { y = clamp(y, 0., 1.1); return uBase.xz + axisAt(y, uNow).xz * uG.y * y; }
void main() {
  vec3 O = cameraPosition, D = vD; float H = uF.z, a = dot(D.xz, D.xz), sc = 0., y0 = .3, b = 0.; for (int i = 0; i < 3; i++) { vec2 c = mid(y0); sc = -dot(O.xz - c, D.xz) / max(a, 1e-4); y0 = clamp((O.y + D.y * sc - uBase.y) / H, 0., 1.05); b = length(O.xz + D.xz * sc - c); }
  float sk = 1. - smoothstep(3., 5., y0 * H), R = max(rad(y0) * 1.42, uF.w * 2.5 * sk), h = sqrt(max(R * R - b * b, .01) / max(a, 1e-4)), dy = abs(D.y) * h / H; R = max(max(rad(y0 + dy), rad(y0 - dy)) * 1.42, uF.w * 2.5 * step((y0 - dy) * H, 4.)); if (b > R) discard; h = sqrt((R * R - b * b) / max(a, 1e-4));
  float s0 = max(sc - h, .4), s1 = min(sc + h, sceneZ()); if (abs(D.y) > 1e-3) { float u = (uBase.y - .1 - O.y) / D.y, v = (uBase.y + H * 1.06 - O.y) / D.y; s0 = max(s0, min(u, v)); s1 = min(s1, max(u, v)); } else if (y0 > 1.05) discard; if (s1 <= s0) discard;
  const int N = 26; float ds = (s1 - s0) / float(N), st = s0 + ds * ign(gl_FragCoord.xy), T = 1., t = uF.x, len = length(D) * ds; vec3 C = vec3(0.); vec2 V = -normalize(D.xz + 1e-5); vec3 sun = normalize(vec3(-.80, .52, .30));
  for (int i = 0; i < N; i++, st += ds) { vec3 p = O + D * st; float yy = p.y - uBase.y, y = yy / H; vec2 q = p.xz - mid(y); float l = length(q), r = rad(y), rho = l / r; if (l > uF.w * 2.6 && rho > 1.45) continue; vec2 n = q / max(l, 1e-3); float th = atan(q.y, q.x) * .15915494;
    // 两层纹路反着错开：外层细条快，里层宽带慢；都斜着往上爬
    float w = 1.15 - .45 * clamp(y, 0., 1.), k1 = th + yy * .055 - uNow * w, k2 = th * 2. + yy * .034 - uNow * w * 1.25;
    vec3 a1 = texture(tNoise, vec2(k1, yy * .021 - t * .13)).rgb, a2 = texture(tNoise, vec2(k2 * 1.5 + rho * .12, yy * .060 - t * .34 + rho * .25)).rgb; float m = a1.r * .55 + a2.g * .45, fine = a2.b, rr = rho + (m - .5) * .80 + (fine - .5) * .12;
    float shell = exp(-(rr - .82) * (rr - .82) / (rr > .82 ? .022 : .070)), core = .26 * smoothstep(1., .2, rr), band = smoothstep(.38, .60, m + (fine - .5) * .30);
    float top = smoothstep(1.02, .62, y + (m - .5) * .55), up = smoothstep(uG.x * 1.3, uG.x * 1.3 - .30, y + (m - .5) * .25), low = mix(1.9, 1.0, smoothstep(.10, .7, y));
    float d = (shell + core) * mix(.22, 1.45, band) * top * up * low * 5.2 / r * smoothstep(-.1, .1, yy);
    // 贴地外翻的尘环：里低外高，往外撕成一绺一绺
    float e = 0.; if (yy < 5. && uG.w > 0.) { float g = l / uF.w; vec3 a3 = texture(tNoise, vec2(th * 2. - uNow * .85 - log(l + .3) * .42, l * .055 - t * .30 + yy * .05)).rgb; float z = a3.r * .6 + a3.b * .4, hh = .35 + 1.05 * smoothstep(.3, 2., g) * uF.w * .33 * (.4 + z * 1.3); e = smoothstep(.18, .60, g) * smoothstep(2.45, 1.35, g + (z - .5) * 1.5) * exp(-yy * yy / (hh * hh)) * smoothstep(.30, .62, z) * 1.15 * uG.w; }
    float od = (d + e) * uF.y * len; if (od < 1e-3) continue; float al = 1. - exp(-od);
    float nv = dot(n, V), lam = .5 + .5 * dot(vec3(n.x, .15, n.y), sun); float yk = clamp(y / .3, 0., 2.99); int j = int(yk); /* 逐个挑，不写 vL[j]：D3D 不许像素着色器按变量取插值进来的数组，编不过就退到不优化的版本 */ vec3 l0 = j == 0 ? vL[0] : j == 1 ? vL[1] : vL[2], l1 = j == 0 ? vL[1] : j == 1 ? vL[2] : vL[3], lit = mix(l0, l1, fract(yk)) * (.45 + .55 * max(nv, 0.));
    vec3 L = mix(vA1, vA0, clamp(.30 + y * .9, 0., 1.)) * (.55 + .30 * lam) + vec3(.62, .40, .25) * lam * lam * (.4 + .6 * smoothstep(.0, .5, y)) + lit; if (uFlash.w > .01) L += vec3(.72, .82, 1.) * uFlash.w * 4. * (.35 + .65 * max(dot(vec3(n.x, 0., n.y), uFlash.xyz), 0.));
    vec3 c = mix(mix(vec3(.225, .188, .142), vec3(.185, .176, .166), smoothstep(.05, .5, y)), vec3(.30, .32, .33), uG.z * e / (d + e + 1e-4) * .8) * mix(.30, 1.45, clamp(band * .66 + (fine - .5) * 1.0 + .18, 0., 1.));
    C += T * al * c * L; T *= 1. - al; if (T < .02) { T = 0.; break; } }
  float A = 1. - T; if (A < .004) discard; o = vec4(C, A); }`;
const FUNNEL_V = VERT(`uniform vec3 uBase; uniform vec4 uF; flat out vec3 vL[4]; flat out vec3 vA0, vA1; ${SKY}${LIGHTS_PARS}`, `vA0 = skyCol(vec3(0., 1., 0.), 7.); vA1 = (skyCol(vec3(.95, .3, 0.), 8.) + skyCol(vec3(-.95, .3, 0.), 8.) + skyCol(vec3(0., .3, .95), 8.) + skyCol(vec3(0., .3, -.95), 8.)) * .25;
  vec2 c = cameraPosition.xz - uBase.xz; c /= max(length(c), .1); for (int i = 0; i < 4; i++) { float y = float(i) * .3; vec3 P = vec3(uBase.x, max(uBase.y + y * uF.z, .3) + .8, uBase.z) + vec3(c.x, 0., c.y) * uF.w * (.4 + 1.3 * y * y), f = lightFlux(P) * .16; vL[i] = f / (1. + max(f.r, max(f.g, f.b)) / 2.2); }`);

// ---- 冷雾 ----
// uC 中心(地面) | uF 年龄, 浓度, 前沿半径, 厚度 | uW 墙上一点(xz)和朝外法线(xz) | uK 墙雾：浓度, 横向半宽, 顶高, 流下来多远
const FOG = /* glsl */`${PARS}
uniform vec3 uC; uniform vec4 uF, uW, uK; in vec3 vL; flat in vec3 vA; 
float nz(vec2 q) { vec3 a = texture(tNoise, q).rgb; return a.r * .62 + a.b * .38; }
void main() {
  vec3 O = cameraPosition, D = vD; float top = uK.x > .01 ? uK.z : uF.w * 2.6, z = sceneZ(), s0 = .3, s1 = min(z, 90.); if (abs(D.y) > 1e-4) { float u = (uC.y - .4 - O.y) / D.y, v = (uC.y + top - O.y) / D.y; s0 = max(s0, min(u, v)); s1 = min(s1, max(u, v)); } else if (O.y > uC.y + top) discard;
  float a = dot(D.xz, D.xz), RR = max(uF.z + 2.5, uK.x > .01 ? uK.y * 1.4 : 0.), bb = dot(O.xz - uC.xz, D.xz) / max(a, 1e-5), cc = (dot(O.xz - uC.xz, O.xz - uC.xz) - RR * RR) / max(a, 1e-5), q0 = bb * bb - cc; if (q0 < 0.) discard; q0 = sqrt(q0); s0 = max(s0, -bb - q0); s1 = min(s1, -bb + q0); if (s1 <= s0) discard;
  const int N = 16; float ds = (s1 - s0) / float(N), st = s0 + ds * ign(gl_FragCoord.xy), T = 1., t = uF.x, len = length(D) * ds, ph = fract(t * .23), pg = fract(ph + .5), pw = 1. - abs(ph * 2. - 1.); vec3 C = vec3(0.); vec2 tn = vec2(-uW.w, uW.z);
  for (int i = 0; i < N; i++, st += ds) { vec3 p = O + D * st; float yy = p.y - uC.y; vec2 q = p.xz - uC.xz; float l = length(q), d = 0., sh = 1.; vec2 dir = q / max(l, .3);
    if (yy < uF.w * 2.6 && l < uF.z + 2.5) { vec2 fl = dir * .36, bs = p.xz * .085 + vec2(yy * .11, -yy * .09); float n = mix(nz(bs - fl * (pg - .5) + .37), nz(bs - fl * (ph - .5)), pw), f2 = texture(tNoise, p.xz * .29 - dir * t * .10 + yy * .33).g * .6 + texture(tNoise, p.xz * .83 - dir * t * .16 + vec2(yy, -yy) * .8).b * .4, fr = l - uF.z + (n - .5) * 5.; // 往外涌，边上卷起来，中间留洞
      float curl = exp(-(fr + 1.1) * (fr + 1.1) * .55) * exp(-t / 1.4), h = uF.w * (.40 + 1.5 * smoothstep(.35, .75, n) + .9 * curl) * (.35 + 1.25 * f2); d = smoothstep(0., -2.2, fr) * smoothstep(.38, .72, n + (f2 - .5) * .62 + curl * .16) * smoothstep(h, h * .1, yy) * (.62 + .8 * curl); sh = (.50 + .50 * clamp(yy / h + .1, 0., 1.)) * (.72 + .55 * f2); }
    if (uK.x > .01) { vec2 e = p.xz - uW.xy; float w = dot(e, uW.zw), u = dot(e, tn); if (w > -.3 && w < 2.6 && abs(u) < uK.y * 1.3) { float n = nz(vec2(u * .16 + .2, yy * .055 + t * .16)) * .6 + texture(tNoise, vec2(u * .42, yy * .12 + t * .42)).g * .4, foot = smoothstep(2.2, 0., yy), th = .30 + 1.5 * foot * foot; // 贴墙往下流，到墙根摊开
      float g = smoothstep(.44, .70, n + foot * .10) * exp(-max(w, 0.) * max(w, 0.) / (th * th)) * smoothstep(uK.y * 1.25, uK.y * .6, abs(u) + (n - .5) * 5.) * smoothstep(uK.z, uK.z * .55, yy + (n - .5) * 5.) * smoothstep(uK.w, uK.w - 3., uK.z - yy); d += g * uK.x * 2.3; } }
    float od = d * uF.y * len; if (od < 1e-3) continue; float al = 1. - exp(-od); C += T * al * sh * (vA + vL + vec3(.72, .82, 1.) * uFlash.w * 3.); T *= 1. - al; if (T < .03) { T = 0.; break; } }
  float A = 1. - T; if (A < .004) discard; A = min(A, .93); o = vec4(C * vec3(.60, .66, .73), A); }`;
const FOG_V = VERT(`uniform vec3 uC; uniform vec4 uF; out vec3 vL; flat out vec3 vA; ${SKY}${LIGHTS_PARS}`, `vA = skyCol(vec3(0., 1., 0.), 7.) * .42 + (skyCol(vec3(.95, .3, 0.), 8.) + skyCol(vec3(-.95, .3, 0.), 8.)) * .10; float g = vD.y < -1e-3 ? (uC.y + .4 - cameraPosition.y) / vD.y : 60.; g = clamp(g, 1., 60.); vec3 P = cameraPosition + vD * g; vec2 e = P.xz - uC.xz; float l = length(e), m = uF.z + 1.; if (l > m) P.xz = uC.xz + e * m / l; P.y = uC.y + .8; vec3 f = lightFlux(P) * .14; vL = f / (1. + max(f.r, max(f.g, f.b)) / 1.6);`);

const blend = { glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const;
type Uni = Record<string, { value: unknown }>;
/** 一种体积的几份：每份一个网格，共用一套着色器 */
export class Volumes {
  readonly u: Uni[] = []; readonly mesh: THREE.Mesh[] = [];
  private s = { tDepth: { value: null as THREE.Texture | null }, uRes: { value: new THREE.Vector2(1, 1) }, uHasDepth: { value: 0 } };
  constructor(ctx: Ctx, kind: 'funnel' | 'fog', n: number, order: number) {
    const g = new THREE.BufferGeometry(), nx = kind === 'fog' ? 8 : 1, ny = kind === 'fog' ? 6 : 1, P: number[] = [], I: number[] = []; for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) P.push(x / nx, y / ny, 0); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const a = y * (nx + 1) + x; I.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1); } g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
    for (let i = 0; i < n; i++) {
      const v = () => ({ value: new THREE.Vector4() }), p = () => ({ value: new THREE.Vector3() }), own: Uni = kind === 'funnel' ? { uBase: p(), uF: v(), uG: v() } : { uC: p(), uF: v(), uW: v(), uK: v() };
      const u: Uni = { ...this.s, uLo: p(), uHi: p(), uNow: U.uNow, uFrame: U.uFrame, tNoise: U.tNoise, tSky: U.tSky, uSkyR: U.uSkyR, uFlash: U.uFlash, tLights: U.tLights, tGrid: U.tGrid, ...own };
      const m = new THREE.RawShaderMaterial({ ...blend, uniforms: u, vertexShader: kind === 'funnel' ? FUNNEL_V : FOG_V, fragmentShader: kind === 'funnel' ? FUNNEL : FOG, name: 'spell.' + kind }), o = new THREE.Mesh(g, m); o.name = 'spell.' + kind; o.frustumCulled = false; o.visible = false; o.renderOrder = order;
      o.onBeforeRender = r => { const t = r.getRenderTarget(), D = ctx.render.depth.texture; this.s.uRes.value.set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); this.s.tDepth.value = D; this.s.uHasDepth.value = D ? 1 : 0; m.uniformsNeedUpdate = true; }; this.u.push(u); this.mesh.push(o); ctx.render.fxScene.add(o);
    }
  }
  v3(i: number, k: string) { return this.u[i][k].value as THREE.Vector3; }
  v4(i: number, k: string) { return this.u[i][k].value as THREE.Vector4; }
}
