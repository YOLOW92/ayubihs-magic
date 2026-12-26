// 小体积火球：沿视线步进一段真模拟出来的烟火。有前后、挡得住人和车、绕着看不穿帮，贴地贴墙没有切边（步进到场景深度为止）。
// 颜色只由图里的温度定：亮度按普朗克走，2200 开比 1500 开亮上百倍，所以芯子过曝、外缘暗红、冷了就是黑烟。
import * as THREE from 'three';
import type { Shared, Volumes } from './types';
import { SKY, SKYVIS, LIGHTS_PARS, U } from '../../render/shared';
import { Clips, seek, type VolMeta } from './clip';

const VERT = /* glsl */`precision highp float; precision highp int; precision highp sampler2D;
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition, uL0, uL1, uSun, uSunDir, uFogP; uniform vec4 uC, uR; ${SKY}${SKYVIS}${LIGHTS_PARS}
out vec3 vD; flat out vec3 vTop, vSide, vS, vG0, vG1, vG2, vSl; flat out vec4 vFog;
vec3 wp(vec3 q) { q *= uC.w; q.x *= uR.z; return uC.xyz + vec3(q.x * uR.x + q.z * uR.y, q.y, q.z * uR.x - q.x * uR.y); }
vec3 cap(vec3 c, float m) { return c / (1. + max(c.r, max(c.g, c.b)) / m); }
void main() { vec2 lo = vec2(1.), hi = vec2(-1.); bool full = false;
  for (int i = 0; i < 8; i++) { vec4 q = projectionMatrix * viewMatrix * vec4(wp(mix(uL0, uL1, vec3(i & 1, (i >> 1) & 1, i >> 2))), 1.); if (q.w < .2) full = true; else { lo = min(lo, q.xy / q.w); hi = max(hi, q.xy / q.w); } }
  if (full) { lo = vec2(-1.); hi = vec2(1.); } vec2 p = mix(clamp(lo, -1., 1.), clamp(hi, -1., 1.), position.xy); gl_Position = vec4(p, 0., 1.);
  vD = (vec4((p + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1., 0.) * viewMatrix).xyz;
  vec3 m = (uL0 + uL1) * .5, c = wp(m), t = wp(vec3(m.x, uL1.y, m.z)); c.y = max(c.y, .5); vec3 e = skyCol(normalize(vec3(1., .3, 0.)), 7.) + skyCol(normalize(vec3(-1., .3, 0.)), 7.) + skyCol(normalize(vec3(0., .3, 1.)), 7.) + skyCol(normalize(vec3(0., .3, -1.)), 7.);
  vTop = skyCol(vec3(0., 1., 0.), 7.) * skyVis(t, vec3(0., 1., 0.)); vSide = e * .25 * skyVis(c, vec3(0., 1., 0.)); vS = uSun * skyVis(t, uSunDir); vSl = vec3(uSunDir.x * uR.x - uSunDir.z * uR.y, uSunDir.y, uSunDir.z * uR.x + uSunDir.x * uR.y);
  vec3 lf = vec3(0.); vG0 = cap(lightFlux(wp(vec3(m.x, mix(uL0.y, uL1.y, .12), m.z))) * .05, .8); vG1 = cap(lightFlux(c) * .05, .8); vG2 = cap(lightFlux(t) * .05, .8);
  if (uFlash.w > .01) { vec3 f = vec3(.72, .82, 1.) * uFlash.w * 4.; vTop += f; vSide += f * .5; }
  vec3 rd = c - cameraPosition; float d = length(rd); rd /= max(d, 1e-3); vFog.a = exp(-uFogP.x * max(0., d - 35.) * smoothstep(17., 87., d) * exp(-max((c.y + cameraPosition.y) * .5, 0.) * uFogP.y)); vFog.rgb = skyCol(normalize(vec3(rd.x, max(rd.y, 0.) * .6 + .05, rd.z)), 6.5) * uFogP.z; }`;
// uE：自发光倍数，消光（每域宽），不透明度，曝光头几帧 | uN：细节噪声的格子数，强弱，种子，烟面皱多深  | uM：两帧之间几成，帧距（模拟秒），步数，第几帧
export const BB = /* glsl */`vec3 chroma(float K) { return vec3(1., clamp(.033 + (K - 1000.) * .000215, .02, .85), pow(clamp((K - 1900.) / 1900., 0., 1.), 1.5) * .5); }
float planck(float K) { return exp(-23206. * (1. / max(K, 500.) - 1. / 2200.)); }`;
const FRAG = /* glsl */`precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
uniform sampler3D t0, t1, tV, tNoise3; uniform sampler2D tDepth; uniform vec2 uRes; uniform float uHasDepth, uFrame; uniform vec3 cameraPosition, uL0, uL1, uA0, uA1, uB0, uB1; uniform vec4 uC, uR, uE, uN, uM, uK; ${BB}
in vec3 vD; flat in vec3 vTop, vSide, vS, vG0, vG1, vG2, vSl; flat in vec4 vFog; out vec4 o;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p + mod(uFrame, 64.) * 5.588, vec2(.06711056, .00583715)))); }
vec4 bx(sampler3D T, vec3 p, vec3 a, vec3 b) { vec3 q = (p - a) / (b - a); return any(lessThan(q, vec3(0.))) || any(greaterThan(q, vec3(1.))) ? vec4(0.) : textureLod(T, q, 0.); }
void main() {
  vec3 O = (cameraPosition - uC.xyz) / uC.w, D = vD / uC.w; O = vec3(O.x * uR.x - O.z * uR.y, O.y, O.z * uR.x + O.x * uR.y); D = vec3(D.x * uR.x - D.z * uR.y, D.y, D.z * uR.x + D.x * uR.y); O.x /= uR.z; D.x /= uR.z;
  vec3 iv = 1. / D, k0 = (uL0 - O) * iv, k1 = (uL1 - O) * iv, a = min(k0, k1), b = max(k0, k1); float ta = max(max(max(a.x, a.y), a.z), .05), tb = min(min(b.x, b.y), b.z); if (uHasDepth > .5) tb = min(tb, texelFetch(tDepth, ivec2(gl_FragCoord.xy / uRes * vec2(textureSize(tDepth, 0))), 0).r); if (ta >= tb) discard;
  // 步长按整个盒子的对角线定，不按这条视线穿过多少定：薄的地方少走几步就完
  float len = length(D), dt = length(uL1 - uL0) / uM.z / len, t = ta + dt * ign(gl_FragCoord.xy), T = 1., back = dt * .5; vec3 L = vec3(0.); int N = int(uM.z * 1.35) + 2;
  for (int i = 0; i < N && t < tb; i++) {
    // 先拿一档噪声把取样点沿半径推进推出，烟面就皱成一包一包的；越大的火球皱得越细越深，大小才看得出来
    vec3 q0 = O + D * t, w = (q0 - uK.xyz) / uK.w * uN.x + uN.z; float n1 = textureLod(tNoise3, w, 0.).r - .46; vec3 q = q0 + (q0 - uK.xyz) * (n1 * uN.w), v = textureLod(tV, clamp((q - uA0) / (uA1 - uA0), 0., 1.), 0.).rgb * 2. - 1.; v = sign(v) * v * v * 8.;
    vec4 x = mix(bx(t0, q - v * uM.x * uM.y, uA0, uA1), bx(t1, q + v * (1. - uM.x) * uM.y, uB0, uB1), uM.x); if (x.r < .035) { back = dt * .5; t += dt * 1.25; continue; }
    if (back > dt * .2) { t -= back; back *= .5; continue; } // 刚碰到烟：退半步、再退四分之一步，把表面找准，不然每个像素停在不同深浅，满脸点子
    // 细节噪声铺在烟团自己的坐标上（重心和散开的大小），烟胀它也胀，不会像隔着纱窗
    float n = n1 * .62 + (textureLod(tNoise3, w * 2.7 + .31, 0.).r - .46) * .38, S = x.r * x.r * 1.4;
    S = max(0., S * (1. + n * 2.4 * uN.y) - max(0., -n) * .10 * uN.y - (1. - uE.z) * (.055 - n * .17)); if (S < .0015) { t += dt; continue; } // 变淡先从薄处烂
    float od = S * uE.y * uE.w * (.25 + .75 * uE.z) * dt * len, al = 1. - exp(-od), K = 600. + 2295. * x.g * (1. + n * .30 * uN.y), E = planck(K);
    float ss = bx(t0, q + vSl * .045, uA0, uA1).r, sh = exp(-ss * ss * uE.y * .045), g = q.y / max(uL1.y, .01); vec3 G = g < .5 ? mix(vG0, vG1, g * 2.) : mix(vG1, vG2, g * 2. - 1.);
    float sv = x.b * (1. + n * .8 * uN.y); vec3 c = vTop * (sv * sv * .9) + vSide * (sv * .55) + vS * (sh * .8) + G * (.25 + .75 * sv);
    L += T * al * (chroma(K) * (E * uE.x) + c * vec3(.098, .092, .087) + vec3(.050, .015, .0035) * (x.a * x.a * uE.x * .5)); T *= 1. - al; if (T < .012) { T = 0.; break; } t += dt * .85; }
  float A = 1. - T; if (A < .004) discard; o = vec4(L * vFog.a + vFog.rgb * (A * (1. - vFog.a)), A); }`;

const MAX = 6, KEYS = 24;
interface Slot { mesh: THREE.Mesh; u: Record<string, THREE.IUniform> }
/** 一帧里要画的一团，先登记，到画之前按远近排、按占屏大小分步数 */
interface Ask { m: VolMeta; k: number; x: number; y: number; z: number; size: number; t: number; yaw: number; wide: number; glow: number; opacity: number; seed: number; hot: number; d: number; px: number }
const Q = new Float64Array(4), clamp01 = (x: number) => x < 0 ? 0 : x > 1 ? 1 : x;

export class FireVolumes implements Volumes {
  private slots: Slot[] = []; private tex: { d: THREE.Texture[]; v: THREE.Texture[] }[] = []; private meta: VolMeta[] = []; private id = new Map<string, number>(); private asks: Ask[] = []; private n = 0; private order: Ask[] = []; private s; drawn = 0; steps = 0;
  /** 离镜头多远的火柱：在它后面的画在它前面 */ constructor(private S: Shared, private clips: Clips) {
    this.s = { uRes: { value: new THREE.Vector2(1, 1) }, uFrame: U.uFrame, uSun: { value: new THREE.Vector3(.35, .24, .16) }, uSunDir: { value: new THREE.Vector3(-.8, .52, .3).normalize() }, uFogP: { value: new THREE.Vector3(.0032, .035, .62) } };
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (let i = 0; i < KEYS; i++) this.asks.push({ m: null as never, k: 0, x: 0, y: 0, z: 0, size: 1, t: 0, yaw: 0, wide: 1, glow: 0, opacity: 0, seed: 0, hot: 0, d: 0, px: 0 });
    for (let i = 0; i < MAX; i++) {
      const u: Record<string, THREE.IUniform> = { ...S.u, ...this.s, t0: { value: null }, t1: { value: null }, tV: { value: null } }; for (const k of ['uL0', 'uL1', 'uA0', 'uA1', 'uB0', 'uB1']) u[k] = { value: new THREE.Vector3() }; for (const k of ['uC', 'uR', 'uE', 'uN', 'uM', 'uK']) u[k] = { value: new THREE.Vector4() };
      const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, uniforms: u, vertexShader: VERT, fragmentShader: FRAG, name: 'fx2.volume' });
      const o = new THREE.Mesh(g, mat); o.name = 'fx2.volume'; o.frustumCulled = false; o.visible = false; o.onBeforeRender = (r, _s, c) => { const t = r.getRenderTarget(); this.s.uRes.value.set(t ? t.width : r.domElement.width, t ? t.height : r.domElement.height); const m = u.uM.value as THREE.Vector4; m.z = c === S.ctx.render.camera ? m.w : 12; mat.uniformsNeedUpdate = true; }; // 倒影里只走 12 步
      this.slots.push({ mesh: o, u }); S.layer.add(o);
    }
  }
  async load(base: string) { for (const m of this.clips.pack.vol) { this.tex.push(await this.clips.volume(base, m)); this.id.set(m.name, this.meta.push(m) - 1); } }
  has(n: string) { return this.id.has(n); }
  /** 某一套的登记表 */ meta_(n: string): VolMeta | undefined { return this.meta[this.id.get(n) ?? -1]; }
  begin() { this.n = 0; }
  /** seed 换细节噪声的位置；hot 是头几帧的额外过曝 */
  put(o: { clip: string; x: number; y: number; z: number; size: number; t: number; yaw: number; /** 沿自己的 x 拉宽几倍（街道按真实街宽） */ wide?: number; glow: number; opacity: number; spin?: number; seed?: number; hot?: number }): boolean {
    const k = this.id.get(o.clip); if (k === undefined || this.n >= KEYS || o.opacity <= .01) return false; const a = this.asks[this.n++], m = this.meta[k];
    a.m = m; a.k = k; a.x = o.x; a.y = o.y; a.z = o.z; a.size = o.size; a.t = o.t; a.yaw = o.yaw + (o.spin ?? 0); a.glow = o.glow; a.opacity = o.opacity; a.seed = o.seed ?? 0; a.hot = o.hot ?? 0; a.wide = o.wide ?? 1; return true;
  }
  /** 全登记完了：挑最占画面的几团，按远近排次序，按占屏大小给步数。column 是火柱离镜头多远（没有就给 1e9） */
  end(column: number) {
    const cam = this.S.ctx.render.camera, L = this.order, f = cam.projectionMatrix.elements[5], as = cam.aspect; L.length = 0;
    for (const s of this.slots) s.mesh.visible = false;
    for (let i = 0; i < this.n; i++) { const a = this.asks[i], b = a.m.box[seek(a.m.times, a.t, false, Q)[1]], h = (b[4] - b[1]) * a.size, w = Math.max(b[3] - b[0], b[5] - b[2]) * a.size, dx = a.x - cam.position.x, dy = a.y + (b[1] + b[4]) * .5 * a.size - cam.position.y, dz = a.z - cam.position.z; a.d = Math.sqrt(dx * dx + dy * dy + dz * dz); const e = cam.matrixWorldInverse.elements, vz = -(e[2] * a.x + e[6] * (a.y + h * .5) + e[10] * a.z + e[14]), r = Math.max(w, h) * .75; if (vz < -r) continue; const near = Math.max(a.d - r * .6, .6); a.px = Math.min(1, h * f / near * .5) * Math.min(1, w * f / as / near * .5); L.push(a); }
    L.sort((p, q) => q.px * q.opacity - p.px * p.opacity); if (L.length > MAX) L.length = MAX; let want = 0, sum = 0; const lv = this.S.ctx.quality.level, fine = this.S.ctx.quality.ultra, room = fine ? 2.4 : lv === 'high' ? 1.5 : lv === 'medium' ? 1.1 : .8; // 连着放好几发时旧烟叠满屏：总面积有数，排在后面的先变淡再不画
    for (let i = 0; i < L.length; i++) { const a = L[i], k = clamp01((room - sum) / Math.max(a.px, 1e-3)); sum += a.px; a.opacity *= Math.min(1, k * 1.5); if (a.opacity <= .02) { L.length = i; break; } } for (const a of L) want += a.px * this.stepsFor(a) * .7; const q = this.S.fill('火球体积', want); L.sort((p, r) => r.d - p.d); this.drawn = L.length; this.steps = 0;
    for (let i = 0; i < L.length; i++) this.show(this.slots[i], L[i], i, q, L[i].d > column);
  }
  private stepsFor(a: Ask) { const n = a.px > .12 ? 40 : a.px > .03 ? 32 : 24; return this.S.ctx.quality.ultra ? n * 1.5 : n; }
  private show(s: Slot, a: Ask, i: number, quota: number, back: boolean) {
    const m = a.m, u = s.u, T = this.tex[a.k]; seek(m.times, a.t, false, Q); const f = Q[0], g = Q[1], w = Q[2], A = m.box[f], B = m.box[g], ca = m.com[f], cb = m.com[g], n = Math.max(16, Math.round(this.stepsFor(a) * quota)); this.steps += n * a.px;
    s.mesh.visible = true; s.mesh.renderOrder = (back ? 10.5 : 11.5) + i * .01; u.t0.value = T.d[f]; u.t1.value = T.d[g]; u.tV.value = T.v[f];
    (u.uA0.value as THREE.Vector3).set(A[0], A[1], A[2]); (u.uA1.value as THREE.Vector3).set(A[3], A[4], A[5]); (u.uB0.value as THREE.Vector3).set(B[0], B[1], B[2]); (u.uB1.value as THREE.Vector3).set(B[3], B[4], B[5]);
    (u.uL0.value as THREE.Vector3).set(Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.min(A[2], B[2])); (u.uL1.value as THREE.Vector3).set(Math.max(A[3], B[3]), Math.max(A[4], B[4]), Math.max(A[5], B[5]));
    const c = Math.cos(a.yaw), z = Math.sin(a.yaw), O = m.org; (u.uR.value as THREE.Vector4).set(c, z, a.wide, 0); (u.uC.value as THREE.Vector4).set(a.x - (O[0] * c + O[2] * z) * a.size, a.y - O[1] * a.size, a.z - (O[2] * c - O[0] * z) * a.size, a.size);
    (u.uE.value as THREE.Vector4).set(a.glow * (1 + a.hot), 420, a.opacity, 1 + 2.2 * clamp01((a.t - 1.4) / 1.5)) /* 模拟里越散越淡得比真的快，补回来 */; (u.uN.value as THREE.Vector4).set(.66 * Math.sqrt(a.size / 15), Math.min(1.15, .8 + .1 * Math.sqrt(a.size / 15)), a.seed * 7.3, Math.min(.42, .16 + .10 * Math.sqrt(a.size / 15))); (u.uM.value as THREE.Vector4).set(w, Q[3], n, n); (u.uK.value as THREE.Vector4).set(ca[0] + (cb[0] - ca[0]) * w, ca[1] + (cb[1] - ca[1]) * w, ca[2] + (cb[2] - ca[2]) * w, ca[3] + (cb[3] - ca[3]) * w);
  }
  /** 太阳和雾跟着渲染模块走 */
  sky(sun: THREE.Vector3, dir: THREE.Vector3, fog: THREE.Vector3) { this.s.uSun.value.copy(sun); this.s.uSunDir.value.copy(dir); this.s.uFogP.value.copy(fog); }
  /** 预热：每个槽在镜头前画一小块几乎看不见的，着色器和全部贴图都让驱动碰一遍 */
  warm(n: number, p: THREE.Vector3) { const m = this.meta[n % this.meta.length]; if (!m) return; for (let k = 0; k < MAX; k++) this.put({ clip: m.name, x: p.x, y: p.y, z: p.z, size: .02, t: m.times[Math.min(m.times.length - 1, (n * 5 + k) % m.times.length)], yaw: 0, glow: .001, opacity: .3 }); }
  /** 自查：这一刻登记的全部数 */
  probe(out: number[]) { for (let i = 0; i < this.n; i++) { const a = this.asks[i]; out.push(a.k, a.x, a.y, a.z, a.size, a.t, a.yaw, a.glow, a.opacity, a.hot); } }
}
