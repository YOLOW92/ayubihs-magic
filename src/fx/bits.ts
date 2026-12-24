// 小东西：碎屑、碎玻璃、纸片（实体，画进主场景）和火花、余烬、水滴（光条，画进特效场景）。
// 出生时写一次参数，之后全靠顶点着色器按年龄算位置：带阻力的抛物线 + 落地 + 一次反弹。没有逐帧积分，倒流天然成立。
import * as THREE from 'three';
import { patchStandard } from '../render';

export const enum Bit { Chunk = 0, Glass = 1, Paper = 2, Spark = 0, Ember = 1, Drop = 2 }
const S = 20;
const common = /* glsl */`
float h1(float n) { return fract(sin(n) * 43758.5453); }
// b0 起点,出生 | b1 初速,寿命 | b2 类型,尺寸,种子,落地时刻 | b3 阻力,重力,弹性,热/色 | b4 风x,风z,绕行号,-
vec3 flight(float t, vec4 b0, vec4 b1, vec4 b3, vec4 b4) { float k = b3.x, e = 1. - exp(-k * t); vec3 g = vec3(b4.x * k, -b3.y, b4.y * k); return b0.xyz + (b1.xyz - g / k) * (e / k) + g * (t / k); }
vec3 flightV(float t, vec4 b1, vec4 b3, vec4 b4) { float k = b3.x; vec3 g = vec3(b4.x * k, -b3.y, b4.y * k); return (b1.xyz - g / k) * exp(-k * t) + g / k; }
float hop(vec4 b1, vec4 b2, vec4 b3, vec4 b4) { return max(0., -flightV(b2.w, b1, b3, b4).y * b3.z) * 2. / 9.81; }
vec3 place(float t, vec4 b0, vec4 b1, vec4 b2, vec4 b3, vec4 b4) {
  if (t < b2.w) return flight(t, b0, b1, b3, b4);
  vec3 p = flight(b2.w, b0, b1, b3, b4), v = flightV(b2.w, b1, b3, b4); float h = -v.y * b3.z, T = max(h, 0.) * 2. / 9.81, a = min(t - b2.w, T), s = min(t - b2.w, T * 1.6); // 弹一下，再滑一小段
  return p + vec3(v.x * .42 * s * (1. - .25 * s / max(T * 1.6, 1e-3)), h * a - .5 * 9.81 * a * a, v.z * .42 * s * (1. - .25 * s / max(T * 1.6, 1e-3)));
}`;
const orbit = /* glsl */`
uniform vec4 uTor[4]; uniform vec4 uTorP[4]; // 龙卷中心,强度 | 高,底半径,顶半径,转速
vec3 swirl(float t, vec4 b1, vec4 b2, vec4 b4, out float vis) { int i = int(b4.z) - 1; vec4 c = uTor[i], q = uTorP[i]; float sd = b2.z, T = b1.w, u = fract(t / T + h1(sd * 3.1)), y = pow(u, .8);
  float r = mix(q.y, q.z, y * y) * (.75 + .9 * h1(sd * 7.7) + .15 * sin(t * 3. + sd)), a = sd * 6.283 + t * q.w * (.8 + .5 * h1(sd * 5.3)) * q.y / max(r, q.y) ; vis = c.w * smoothstep(0., .06, u) * smoothstep(1., .85, u);
  return c.xyz + vec3(cos(a) * r, y * q.x + .3 * sin(t * 5. + sd * 9.), sin(a) * r) + vec3(sin(y * 5. + t * 1.9), 0., cos(y * 4.1 + t * 2.3)) * y * q.y * .8; }`;

function ring(n: number) {
  const arr = new Float32Array(n * S), buf = new THREE.InstancedInterleavedBuffer(arr, S, 1); buf.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < n; i++) arr[i * S + 3] = 1e9;
  return { n, arr, buf, made: new Float64Array(n).fill(-1e9), head: 0, last: -1e9, first: 1e9 };
}
type Ring = ReturnType<typeof ring>;
export interface BitSpec { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; type: number; size: number; drag: number; grav: number; bounce: number; tint: number; ground: number; birth: number; wx?: number; wz?: number; orbit?: number }

export class Bits {
  readonly solid: THREE.Mesh; readonly glass: THREE.Mesh; readonly streak: THREE.Mesh;
  private rs: Ring; private rk: Ring; seed = 1;
  readonly u = { uNow: { value: 0 }, uTor: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uTorP: { value: Array.from({ length: 4 }, () => new THREE.Vector4(10, 1, 3, 4)) }, uAmb: { value: new THREE.Vector3(.75, .85, 1.0) }, uDt: { value: 1 / 60 }, uPx: { value: .001 } };
  constructor(nSolid: number, nStreak: number) {
    this.rs = ring(nSolid); this.rk = ring(nStreak);
    // 三种外形塞进同一个几何：碎块、玻璃片、纸。每种 8 个三角形，顶点数相同，按类型选
    const chunk: number[] = [], glass: number[] = [], paper: number[] = []; let sd = 11; const R = () => (sd = sd * 16807 % 2147483647) / 2147483647;
    { const g = new THREE.IcosahedronGeometry(1, 0).attributes.position, cut = Array.from({ length: 7 }, () => { const v = new THREE.Vector3(R() - .5, R() - .5, R() - .5).normalize(); return { v, d: .5 + .28 * R() }; }), v = new THREE.Vector3();
      for (let i = 0; i < g.count; i++) { v.fromBufferAttribute(g, i); let r = 1; for (const c of cut) { const q = v.dot(c.v); if (q > .1) r = Math.min(r, c.d / q); } chunk.push(v.x * r, v.y * r, v.z * r); } }
    const t = [[-.8, -.5], [1, -.35], [.05, .8]], h = .035, T = t.map(p => [p[0], h, p[1]]), B = t.map(p => [p[0], -h, p[1]]); glass.push(...T[0], ...T[2], ...T[1], ...B[0], ...B[1], ...B[2]);
    for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; glass.push(...T[i], ...T[j], ...B[i], ...T[j], ...B[j], ...B[i]); }
    for (let i = 0; i < 4; i++) { const x0 = i / 2 - 1, x1 = x0 + .5; paper.push(x0, 0, -.7, x0, 0, .7, x1, 0, .7, x0, 0, -.7, x1, 0, .7, x1, 0, -.7); }
    while (glass.length < chunk.length) glass.push(0, 0, 0); while (paper.length < chunk.length) paper.push(0, 0, 0);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(chunk, 3)); g.setAttribute('pB', new THREE.Float32BufferAttribute(glass, 3)); g.setAttribute('pC', new THREE.Float32BufferAttribute(paper, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(chunk.length).map((_, i) => +(i % 3 === 1)), 3));
    for (let i = 0; i < 5; i++) g.setAttribute('b' + i, new THREE.InterleavedBufferAttribute(this.rs.buf, 4, i * 4)); g.instanceCount = nSolid;
    // 同一批实例画两遍：不透明的碎块和纸；半透明的玻璃片
    const make = (gl: boolean) => { const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8, metalness: 0, flatShading: true, side: THREE.DoubleSide, transparent: gl, depthWrite: !gl, premultipliedAlpha: true }); m.name = gl ? 'fx-glass' : 'fx-bits'; m.customProgramCacheKey = () => m.name; m.onBeforeCompile = s => {
      patchStandard(s as never);
      Object.assign(s.uniforms, { uNow: this.u.uNow, uTor: this.u.uTor, uTorP: this.u.uTorP });
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec3 pB, pC; attribute vec4 b0, b1, b2, b3, b4; uniform float uNow; flat varying vec4 vBit; varying float vEdge; varying vec3 vO; ${common} ${orbit}
mat3 spin(vec3 a, float t) { float c = cos(t), s = sin(t), i = 1. - c; return mat3(c + a.x*a.x*i, a.x*a.y*i + a.z*s, a.x*a.z*i - a.y*s, a.x*a.y*i - a.z*s, c + a.y*a.y*i, a.y*a.z*i + a.x*s, a.x*a.z*i + a.y*s, a.y*a.z*i - a.x*s, c + a.z*a.z*i); }`)
        .replace('#include <begin_vertex>', `float t = uNow - b0.w, sd = b2.z, vis = 1.; vec3 transformed = vec3(0.); vBit = vec4(b2.x, sd, b3.w, 0.); vEdge = b2.x > .5 && b2.x < 1.5 && gl_VertexID >= 6 ? 1. : 0.; vO = position;
if (t < 0. || t > b1.w && b4.z < .5 || ${gl ? '' : '!'}(abs(b2.x - 1.) > .5)) { transformed = vec3(0., -9999., 0.); } else {
  vec3 q = b2.x < .5 ? position * vec3(.7 + .6 * h1(sd * 9.1), .5 + .5 * h1(sd * 4.7), .7 + .6 * h1(sd * 2.3)) : b2.x < 1.5 ? (pB + vec3(pB.z * (h1(sd * 3.9) - .5) * 1.1, 0., 0.)) * vec3(.6 + .7 * h1(sd * 8.7), 1., .5 + h1(sd * 6.1)) : pC + vec3(0., .22 * sin(pC.x * 2.2 + t * 7. + sd * 20.), 0.);
  vec3 ax = normalize(vec3(h1(sd * 1.7) - .5, h1(sd * 2.9) - .5, h1(sd * 3.3) - .5) + 1e-3); float w = (4. + 14. * h1(sd * 8.3)) * (b2.x > 1.5 ? .45 : 1.), rest = b2.w + hop(b1, b2, b3, b4), T = min(t, rest); vec3 p;
  if (b4.z > .5) { p = swirl(t, b1, b2, b4, vis); T = t; rest = 1e9; } else p = place(t, b0, b1, b2, b3, b4);
  if (b2.x > 1.5 && t < b2.w) p += vec3(sin(t * 3.1 + sd * 40.), 0., cos(t * 2.7 + sd * 31.)) * .35 * min(t, 1.);
  mat3 m = spin(ax, sd * 40. + T * w); vec3 f = m * q; if (b2.x > .5) f = mix(f, spin(vec3(0., 1., 0.), sd * 60.) * q, smoothstep(rest - .12, rest, t)); // 片状的最后躺平
  float sc = b2.y * vis * (b4.z > .5 ? 1. : smoothstep(b1.w, b1.w * .85, t)); transformed = p + f * sc; if (t >= b2.w && b4.z < .5) transformed.y += b2.y * (b2.x < .5 ? .3 : .04); }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nflat varying vec4 vBit; varying float vEdge; varying vec3 vO; precision highp sampler2DArray; uniform sampler2DArray tAlb;\nvec3 chunkTex(vec3 p) { vec3 n = abs(normalize(cross(dFdx(vO), dFdy(vO)))); vec2 q = n.y > .6 ? p.xz : n.x > .6 ? p.zy : p.xy; return texture(tAlb, vec3(q, 2.)).rgb; }')
        .replace('#include <color_fragment>', `#include <color_fragment>
{ float r = fract(vBit.y * 17.31), g = fract(vBit.y * 91.7); vec3 k = vBit.x < .5 ? mix(vec3(.9, .88, .85), vec3(1.15, 1.08, .98), r) * (.55 + .6 * g) * chunkTex(vO * .16 + vBit.y * 3.) : vBit.x < 1.5 ? mix(vec3(.36, .44, .43), vec3(.38, .62, .55), vEdge) : mix(vec3(.68, .66, .6), r < .3 ? vec3(.45, .2, .16) : vec3(.5, .56, .6), g * .6);
  if (vBit.x < .5 && vBit.z > 0.) k = mix(k, vec3(.045, .04, .037), min(vBit.z, 1.)); diffuseColor.rgb = k; }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vBit.x > .5 && vBit.x < 1.5 ? .06 : .85;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vBit.x > .5 && vBit.x < 1.5) { vec3 V = normalize(vViewPosition), wn = inverseTransformDirection(normal, viewMatrix), R = reflect(-inverseTransformDirection(V, viewMatrix), wn); float f = .22 + .78 * pow(1. - abs(dot(normal, V)), 3.); // 薄片大半透明；翻滚时一闪一闪：反射天光，偶尔扫过招牌和路灯
  diffuseColor.a = mix(clamp(.24 + f * .8, 0., 1.), .9, vEdge);
  totalEmissiveRadiance += vec3(.8, .95, 1.15) * f * smoothstep(-.15, .4, R.y) * 1.7 + mix(vec3(1.6, 1., .5), vec3(.7, 1.1, 1.6), fract(vBit.y * 7.7)) * 7. * pow(max(dot(R, normalize(vec3(sin(vBit.y * 90.), .35, cos(vBit.y * 90.)))), 0.), 90.); }`);
    }; return m; };
    this.solid = new THREE.Mesh(g, make(false)); this.glass = new THREE.Mesh(g, make(true)); this.glass.frustumCulled = false; this.glass.name = 'fx.glass'; this.glass.renderOrder = 5; this.solid.frustumCulled = false; this.solid.name = 'fx.bits';
    const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]);
    for (let i = 0; i < 5; i++) q.setAttribute('b' + i, new THREE.InterleavedBufferAttribute(this.rk.buf, 4, i * 4)); q.instanceCount = nStreak;
    this.streak = new THREE.Mesh(q, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */`precision highp float; precision highp int; in vec3 position; in vec4 b0, b1, b2, b3, b4; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uNow, uPx; uniform vec3 uAmb; out vec3 vQ; flat out vec4 vC; ${common} ${orbit}
void main() { float t = uNow - b0.w; gl_Position = vec4(2., 2., 2., 1.); if (t < 0. || t > b1.w && b4.z < .5) return;
  float sd = b2.z, u = t / b1.w, vis = 1., len = b2.x < .5 ? .017 : b2.x < 1.5 ? .010 : .014; vec3 p, o;
  if (b4.z > .5) { p = swirl(t, b1, b2, b4, vis); o = swirl(t - len, b1, b2, b4, vis); u = .3; } else { p = place(t, b0, b1, b2, b3, b4); o = place(max(t - len, 0.), b0, b1, b2, b3, b4); }
  if (b2.x > .5 && b2.x < 1.5) { vec3 w = vec3(sin(t * 2.3 + sd * 50.) + .5 * sin(t * 5.1 + sd * 20.), .6 * sin(t * 1.7 + sd * 70.), cos(t * 2.6 + sd * 35.) + .5 * cos(t * 4.3 + sd * 90.)) * .22 * min(t, 2.); p += w; o += w; }
  vec3 d = p - o; float L = length(d), z = max(-(viewMatrix * vec4(p, 1.)).z, .05), px = uPx * z, w = b2.y; vec3 v = normalize(cameraPosition - p); d = L > 1e-4 ? d / L : vec3(0., 1., 0.);
  float ww = max(w, px * .7), ll = max(L + w * 2., ww * 2.), thin = min(1., w / ww) * min(1., (L + w * 2.) / ll); // 细到不足一个像素就按面积减亮度，不闪
  vec3 r = cross(d, v); float rl = length(r); r = rl > .05 ? r / rl : normalize(cross(v, vec3(.3, 1., .2)));
  vec3 P = p + r * position.x * ww + d * ((position.y - .5) * ll); vec4 q = viewMatrix * vec4(P, 1.); gl_Position = projectionMatrix * q; vQ = vec3(position.x, position.y * 2. - 1., -q.z);
  if (b2.x < 1.5) { float K = b3.w * (b2.x < .5 ? mix(1., .42, u) : mix(1., .55, u) * (.85 + .15 * sin(t * 9. + sd * 60.))), e = pow(K / 1800., 5.) * (b2.x < .5 ? 38. : 34.) * smoothstep(1., .75, u) * thin * vis; vC = vec4(vec3(1., clamp(.033 + (K - 1000.) * .000215, .02, .8), pow(clamp((K - 1900.) / 1900., 0., 1.), 1.5) * .5) * e, 0.); }
  else { float a = .42 * thin * vis * smoothstep(1., .8, u) * (t > b2.w ? 0. : 1.); vC = vec4(uAmb * 1.5 * a, a * .55); } }`,
      fragmentShader: /* glsl */`precision highp float; precision highp int; in vec3 vQ; flat in vec4 vC; out vec4 o;
void main() { vec2 q = vQ.xy; float g = max(0., 1. - q.x * q.x) * max(0., 1. - q.y * q.y); o = vC * g; }` }));
    this.streak.frustumCulled = false; this.streak.renderOrder = 20; this.streak.name = 'fx.streaks';
  }
  add(streak: boolean, b: BitSpec, created: number) {
    const r = streak ? this.rk : this.rs, i = r.head; r.head = (i + 1) % r.n; const a = r.arr, o = i * S, k = Math.max(b.drag, .01);
    // 落地时刻：带阻力的下落没有解析解，牛顿法几步就够
    let hit = 1e6; if (!b.orbit) { const vt = b.grav / k, f = (t: number) => b.y + (b.vy + vt) * (1 - Math.exp(-k * t)) / k - vt * t - b.ground; if (b.grav > .01 && f(b.life) < 0) { let lo = 0, hi = b.life; for (let n = 0; n < 18; n++) { const m = (lo + hi) / 2; if (f(m) > 0) lo = m; else hi = m; } hit = hi; } }
    this.seed = (this.seed * 16807) % 2147483647;
    a[o] = b.x; a[o + 1] = b.y; a[o + 2] = b.z; a[o + 3] = b.birth; a[o + 4] = b.vx; a[o + 5] = b.vy; a[o + 6] = b.vz; a[o + 7] = b.life; a[o + 8] = b.type; a[o + 9] = b.size; a[o + 10] = this.seed / 2147483647; a[o + 11] = hit; a[o + 12] = k; a[o + 13] = b.grav; a[o + 14] = b.bounce; a[o + 15] = b.tint; a[o + 16] = b.wx ?? 0; a[o + 17] = b.wz ?? 0; a[o + 18] = b.orbit ?? 0;
    r.made[i] = created; if (!b.orbit) { r.last = Math.max(r.last, b.birth + b.life); r.first = Math.min(r.first, b.birth); } this.mark(r, i);
  }
  private mark(r: Ring, i: number) { const u = r.buf.updateRanges, q = u[u.length - 1]; if (q && q.start + q.count === i * S) q.count += S; else r.buf.addUpdateRange(i * S, S); r.buf.needsUpdate = true; }
  /** 倒流松手：now 之后造出来的作废。orbit>0 时改为只清某个龙卷的附庸 */
  purge(now: number, orbit = 0) { for (const r of [this.rs, this.rk]) for (let i = 0; i < r.n; i++) if (orbit ? r.arr[i * S + 18] === orbit : r.made[i] > now) { r.arr[i * S + 3] = 1e9; r.arr[i * S + 18] = 0; r.made[i] = -1e9; this.mark(r, i); } }
  update(now: number, orbiting: boolean) { this.u.uNow.value = now; this.solid.visible = this.glass.visible = orbiting || now <= this.rs.last && now >= this.rs.first; this.streak.visible = orbiting || now <= this.rk.last && now >= this.rk.first; }
}
