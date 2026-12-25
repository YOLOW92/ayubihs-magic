// 小东西：碎屑、碎玻璃、纸片、铁皮（实体，画进主场景）和火花、余烬、水滴、玻璃碎闪（光条，画进特效层）。
// 出生时写一次参数，之后全靠顶点着色器按年龄算位置：带阻力的抛物线 + 落地 + 一次反弹。没有逐帧积分，倒流天然成立。
// 绕着龙卷转的那些另有一套固定不变的实例（SLOTS 个槽，每槽一份），只由槽里的 uniform 决定有没有、在哪，不占爆炸碎屑的池子。
import * as THREE from 'three';
import { patchStandard } from '../render';
import { AXIS } from './sprites';

export const enum Bit { Chunk = 0, Glass = 1, Paper = 2, Scrap = 3, Spark = 0, Ember = 1, Drop = 2, Glint = 3 }
const S = 20; export const SLOTS = 8; const OS = 180, OK = 260; // 每个龙卷槽：实体小物、光条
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
uniform vec4 uTor[${SLOTS}]; uniform vec4 uTorP[${SLOTS}]; uniform vec4 uTorQ[${SLOTS}]; // 龙卷中心,强度 | 高,底半径,顶半径,转速 | 出生,热,弯曲幅度,-
${AXIS}
vec3 swirl(float t, vec4 b1, vec4 b2, vec4 b4, out float vis) { int i = int(b4.z) - 1; vec4 c = uTor[i], q = uTorP[i], e = uTorQ[i]; float sd = b2.z, T = b1.w, p = t / T + h1(sd * 3.1), u = fract(p), y = pow(u, .8);
  float r = mix(q.y, q.z, y * y) * (.75 + .9 * h1(sd * 7.7) + .15 * sin(t * 3. + sd)), a = sd * 6.283 + floor(p) * 2.4 + q.w * T * (.8 + .5 * h1(sd * 5.3)) * (1. - exp(-1.5 * u)) * .9; // 转角只跟本趟爬了多高有关：底下快、上面慢，转多久都不会越转越快
  vis = c.w * smoothstep(0., .06, u) * smoothstep(1., .85, u);
  return c.xyz + vec3(cos(a) * r, y * q.x + .3 * sin(t * 5. + sd * 9.), sin(a) * r) + axisAt(y, t + e.x) * e.z * y; }
bool orbitOff(vec4 b4) { int i = int(b4.z) - 1; return uTor[i].w <= .001 || (b4.w < 1.5 && abs(b4.w - uTorQ[i].y) > .5); }`; // b4.w：0 只给风龙卷，1 只给火龙卷，2 都有

function ring(n: number) {
  const arr = new Float32Array(n * S), buf = new THREE.InstancedInterleavedBuffer(arr, S, 1); buf.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < n; i++) arr[i * S + 3] = 1e9;
  return { n, arr, buf, made: new Float64Array(n).fill(-1e9), head: 0, last: -1e9, first: 1e9 };
}
type Ring = ReturnType<typeof ring>;
export interface BitSpec { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; type: number; size: number; drag: number; grav: number; bounce: number; tint: number; ground: number; birth: number; wx?: number; wz?: number }

export class Bits {
  readonly solid: THREE.Mesh; readonly glass: THREE.Mesh; readonly streak: THREE.Mesh; readonly oSolid: THREE.Mesh; readonly oGlass: THREE.Mesh; readonly oStreak: THREE.Mesh;
  private rs: Ring; private rk: Ring; seed = 1;
  readonly u = { uNow: { value: 0 }, uTor: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4()) }, uTorP: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4(10, 1, 3, 4)) }, uTorQ: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4()) }, uAmb: { value: new THREE.Vector3(.75, .85, 1.0) }, uDt: { value: 1 / 60 }, uPx: { value: .001 } };
  constructor(nSolid: number, nStreak: number) {
    this.rs = ring(nSolid); this.rk = ring(nStreak);
    // 三种外形塞进同一个几何：碎块、玻璃片、纸。每种 8 个三角形，顶点数相同，按类型选
    const chunk: number[] = [], glass: number[] = [], paper: number[] = []; let sd = 11; const R = () => (sd = sd * 16807 % 2147483647) / 2147483647;
    { const g = new THREE.IcosahedronGeometry(1, 0).attributes.position, cut = Array.from({ length: 7 }, () => { const v = new THREE.Vector3(R() - .5, R() - .5, R() - .5).normalize(); return { v, d: .5 + .28 * R() }; }), v = new THREE.Vector3();
      for (let i = 0; i < g.count; i++) { v.fromBufferAttribute(g, i); let r = 1; for (const c of cut) { const q = v.dot(c.v); if (q > .1) r = Math.min(r, c.d / q); } chunk.push(v.x * r, v.y * r, v.z * r); } }
    // 玻璃片：五边形薄板，每个角的半径和方位在顶点着色器里按种子定（见 shard），一部分收成三角、一部分拉成长条
    { const top = (y: number, f: boolean) => { for (let i = 0; i < 5; i++) { const j = (i + 1) % 5; glass.push(-1, y, 0, ...(f ? [j, y, 1, i, y, 1] : [i, y, 1, j, y, 1])); } }; top(1, true); top(-1, false); for (let i = 0; i < 5; i++) { const j = (i + 1) % 5; glass.push(i, 1, 1, j, 1, 1, i, -1, 1, j, 1, 1, j, -1, 1, i, -1, 1); } }
    for (let i = 0; i < 4; i++) { const x0 = i / 2 - 1, x1 = x0 + .5; paper.push(x0, 0, -.7, x0, 0, .7, x1, 0, .7, x0, 0, -.7, x1, 0, .7, x1, 0, -.7); }
    while (paper.length < chunk.length) paper.push(0, 0, 0);
    const shape = new THREE.Float32BufferAttribute(chunk, 3), pB = new THREE.Float32BufferAttribute(glass, 3), pC = new THREE.Float32BufferAttribute(paper, 3), nm = new THREE.Float32BufferAttribute(new Float32Array(chunk.length).map((_, i) => +(i % 3 === 1)), 3), quad = new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3);
    const geo = (buf: THREE.InstancedInterleavedBuffer, n: number, st: boolean) => { const g = new THREE.InstancedBufferGeometry(); if (st) { g.setAttribute('position', quad); g.setIndex([0, 1, 2, 0, 2, 3]); } else { g.setAttribute('position', shape); g.setAttribute('pB', pB); g.setAttribute('pC', pC); g.setAttribute('normal', nm); } for (let i = 0; i < 5; i++) g.setAttribute('b' + i, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)); g.instanceCount = n; return g; };
    // 龙卷的附庸：一次生成，永不改写
    const orb = (n: number, st: boolean) => { const a = new Float32Array(SLOTS * n * S); for (let s = 0; s < SLOTS; s++) for (let k = 0; k < n; k++) { const o = (s * n + k) * S, hot = st ? (k < 130 ? 0 : 1) : k < 40 ? 2 : 0, q = R(); a[o + 7] = 1.7 + 2.6 * R(); a[o + 10] = R(); a[o + 11] = 1e6; a[o + 12] = .1; a[o + 18] = s + 1; a[o + 19] = hot;
      if (st) { a[o + 8] = hot ? Bit.Ember : Bit.Drop; a[o + 9] = hot ? .014 + .02 * R() : .012 + .012 * R(); a[o + 15] = 1500 + 600 * R(); } else { a[o + 8] = hot === 2 ? Bit.Chunk : q < .36 ? Bit.Paper : q < .60 ? Bit.Glass : Bit.Chunk; a[o + 9] = (a[o + 8] === Bit.Paper ? .13 : .05) + .1 * R() ** 3; } } return geo(new THREE.InstancedInterleavedBuffer(a, S, 1), 0, st); };
    const g = geo(this.rs.buf, nSolid, false), og = orb(OS, false), oq = orb(OK, true);
    // 同一批实例画两遍：不透明的碎块和纸；半透明的玻璃片
    const make = (gl: boolean) => { const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8, metalness: 0, flatShading: true, side: THREE.DoubleSide, transparent: gl, depthWrite: !gl, premultipliedAlpha: true }); m.name = gl ? 'fx-glass' : 'fx-bits'; m.forceSinglePass = true; /* 不然 three 把双面透明的画两遍，还每次重算一遍程序参数 */ m.customProgramCacheKey = () => m.name; m.onBeforeCompile = s => {
      patchStandard(s as never);
      Object.assign(s.uniforms, { uNow: this.u.uNow, uTor: this.u.uTor, uTorP: this.u.uTorP, uTorQ: this.u.uTorQ });
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec3 pB, pC; attribute vec4 b0, b1, b2, b3, b4; uniform float uNow; flat varying vec4 vBit; varying float vEdge; varying vec3 vO; ${common} ${orbit}
vec2 corner(float c, float sd) { float a = (c + (h1(sd * 3.1 + c * 1.3) - .5) * .8) * 1.2566; return vec2(cos(a), sin(a)) * mix(.42, 1., h1(sd * 5.3 + c * 1.7)); }
vec3 shard(vec3 q, float sd) { if (q.x < -.5) return vec3(0., q.y * .035, 0.); vec2 p = corner(q.x, sd); if (q.x > 2.5 && h1(sd * 1.9) < .5) p = mix(corner(2., sd), corner(0., sd), (q.x - 2.) / 3.); return vec3(p.x, q.y * .035, p.y); }
mat3 spin(vec3 a, float t) { float c = cos(t), s = sin(t), i = 1. - c; return mat3(c + a.x*a.x*i, a.x*a.y*i + a.z*s, a.x*a.z*i - a.y*s, a.x*a.y*i - a.z*s, c + a.y*a.y*i, a.y*a.z*i + a.x*s, a.x*a.z*i + a.y*s, a.y*a.z*i - a.x*s, c + a.z*a.z*i); }`)
        .replace('#include <begin_vertex>', `float t = b4.z > .5 ? uNow - uTorQ[int(b4.z) - 1].x : uNow - b0.w, sd = b2.z, vis = 1.; vec3 transformed = vec3(0.); vBit = vec4(b2.x, sd, b3.w, b4.z > .5 ? 0. : t < b2.w ? 1. + .9 * exp(-t * 4.) : 0.); vEdge = b2.x > .5 && b2.x < 1.5 ? (gl_VertexID >= 30 ? 2. : pB.z) : 0.; vO = position;
if (t < 0. || (b4.z > .5 ? orbitOff(b4) : t > b1.w) || ${gl ? '' : '!'}(abs(b2.x - 1.) > .5)) { transformed = vec3(0., -9999., 0.); } else {
  vec3 q = b2.x < .5 ? position * vec3(.7 + .6 * h1(sd * 9.1), .5 + .5 * h1(sd * 4.7), .7 + .6 * h1(sd * 2.3)) : b2.x < 1.5 ? shard(pB, sd) * vec3(.75 + .5 * h1(sd * 8.7), 1., h1(sd * 6.1) < .3 ? .32 : .7 + .5 * h1(sd * 2.7)) : b2.x < 2.5 ? pC + vec3(0., .22 * sin(pC.x * 2.2 + t * 7. + sd * 20.), 0.) : (pC + vec3(0., .45 * sin(pC.x * (1.2 + 2. * h1(sd * 3.7)) + sd * 20.) + .35 * pC.z * sin(pC.x * 3. + sd * 11.), .25 * sin(pC.x * 4. + sd * 7.))) * vec3(.35 + .75 * h1(sd * 9.9), .55, .25 + .6 * h1(sd * 4.4)); // 金属片：揉弯的薄板，不飘
  vec3 ax = normalize(vec3(h1(sd * 1.7) - .5, h1(sd * 2.9) - .5, h1(sd * 3.3) - .5) + 1e-3); float w = (4. + 14. * h1(sd * 8.3)) * (b2.x > 1.5 && b2.x < 2.5 ? .45 : 1.), rest = b2.w + hop(b1, b2, b3, b4), T = min(t, rest); vec3 p;
  if (b4.z > .5) { p = swirl(t, b1, b2, b4, vis); T = t; rest = 1e9; } else p = place(t, b0, b1, b2, b3, b4);
  if (b2.x > 1.5 && b2.x < 2.5 && t < b2.w) p += vec3(sin(t * 3.1 + sd * 40.), 0., cos(t * 2.7 + sd * 31.)) * .35 * min(t, 1.);
  mat3 m = spin(ax, sd * 40. + T * w); vec3 f = m * q; if (b2.x > .5) f = mix(f, spin(vec3(0., 1., 0.), sd * 60.) * q, smoothstep(rest - .12, rest, t)); // 片状的最后躺平
  float sc = b2.y * vis * (b4.z > .5 ? 1. : smoothstep(b1.w, b1.w * .85, t)); transformed = p + f * sc; if (t >= b2.w && b4.z < .5) transformed.y += b2.y * (b2.x < .5 ? .3 : b2.x > 2.5 ? .16 : .04); }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nflat varying vec4 vBit; varying float vEdge; varying vec3 vO; precision highp sampler2DArray; uniform sampler2DArray tAlb;\nvec3 chunkTex(vec3 p) { vec3 n = abs(normalize(cross(dFdx(vO), dFdy(vO)))); vec2 q = n.y > .6 ? p.xz : n.x > .6 ? p.zy : p.xy; return texture(tAlb, vec3(q, 2.)).rgb; }')
        .replace('#include <color_fragment>', `#include <color_fragment>
{ float r = fract(vBit.y * 17.31), g = fract(vBit.y * 91.7); vec3 k = vBit.x < .5 ? mix(vec3(.9, .88, .85), vec3(1.15, 1.08, .98), r) * (.55 + .6 * g) * chunkTex(vO * .16 + vBit.y * 3.) : vBit.x < 1.5 ? mix(vec3(.30, .37, .36), vec3(.36, .60, .53), smoothstep(.80, 1., vEdge)) : vBit.x < 2.5 ? mix(vec3(.68, .66, .6), r < .3 ? vec3(.45, .2, .16) : vec3(.5, .56, .6), g * .6) : (gl_FrontFacing && vBit.z > 1.5 ? (r < .35 ? vec3(.60, .61, .62) : r < .6 ? vec3(.03, .04, .07) : r < .8 ? vec3(.02) : vec3(.35, .36, .37)) : vec3(.20, .20, .205) * (.6 + .7 * g)); // 车身碎片一面有漆
  if ((vBit.x < .5 || vBit.x > 2.5) && fract(vBit.z) > .01) k = mix(k, vec3(.045, .04, .037), fract(vBit.z)); diffuseColor.rgb = k; }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vBit.x > .5 && vBit.x < 1.5 ? .06 : vBit.x > 2.5 ? .34 : .85;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vBit.x > 2.5 && !(gl_FrontFacing && vBit.z > 1.5) ? .85 : 0.;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vBit.x > .5 && vBit.x < 1.5) { vec3 V = normalize(vViewPosition), wn = inverseTransformDirection(normal, viewMatrix), R = reflect(-inverseTransformDirection(V, viewMatrix), wn); float air = vBit.w, f = .16 + .84 * pow(1. - abs(dot(normal, V)), 3.), rim = smoothstep(.86, 1., vEdge); // vBit.w：空中 1 到 1.9（刚碎时最亮），落地 0
  diffuseColor.a = mix(clamp(mix(.10, .20, min(air, 1.)) + f * .7, 0., 1.), .85, max(rim * .55, step(1.5, vEdge))); // 薄片几乎透明，只有断口的绿边和反光看得清
  vec3 g1 = normalize(vec3(sin(vBit.y * 90.), .35, cos(vBit.y * 90.))), g2 = normalize(vec3(cos(vBit.y * 57.), .15, sin(vBit.y * 57.))); float sh = mix(60., 16., max(air - 1., 0.)); // 翻滚时一闪一闪：反射天光，偶尔扫过招牌和路灯；刚碎的一瞬间成片地亮
  totalEmissiveRadiance += vec3(.8, .95, 1.15) * f * smoothstep(-.15, .4, R.y) * 1.8 + vec3(.25, .5, .42) * rim * .35 + mix(vec3(1.6, 1., .5), vec3(.7, 1.1, 1.6), fract(vBit.y * 7.7)) * 7. * (pow(max(dot(R, g1), 0.), sh) + pow(max(dot(R, g2), 0.), sh) * .7); }`);
    }; return m; };
    const ms = make(false), mg = make(true), mesh = (g: THREE.BufferGeometry, m: THREE.Material, name: string, order: number) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.name = name; o.renderOrder = order; return o; };
    this.solid = mesh(g, ms, 'fx.bits', 0); this.glass = mesh(g, mg, 'fx.glass', 5); this.oSolid = mesh(og, ms, 'fx.bits.orbit', 0); this.oGlass = mesh(og, mg, 'fx.glass.orbit', 5);
    const mk = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`precision highp float; precision highp int; in vec3 position; in vec4 b0, b1, b2, b3, b4; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uNow, uPx; uniform vec3 uAmb; out vec3 vQ; flat out vec4 vC; ${common} ${orbit}
void main() { float t = b4.z > .5 ? uNow - uTorQ[int(b4.z) - 1].x : uNow - b0.w; gl_Position = vec4(2., 2., 2., 1.); if (t < 0. || (b4.z > .5 ? orbitOff(b4) : t > b1.w)) return;
  float sd = b2.z, u = t / b1.w, vis = 1., len = b2.x < .5 ? .026 : b2.x < 1.5 ? .010 : b2.x < 2.5 ? .014 : .003; vec3 p, o;
  if (b4.z > .5) { p = swirl(t, b1, b2, b4, vis); o = swirl(t - len, b1, b2, b4, vis); u = .3; } else { p = place(t, b0, b1, b2, b3, b4); o = place(max(t - len, 0.), b0, b1, b2, b3, b4); }
  if (b2.x > .5 && b2.x < 1.5) { vec3 w = vec3(sin(t * 2.3 + sd * 50.) + .5 * sin(t * 5.1 + sd * 20.), .6 * sin(t * 1.7 + sd * 70.), cos(t * 2.6 + sd * 35.) + .5 * cos(t * 4.3 + sd * 90.)) * .22 * min(t, 2.); p += w; o += w; }
  vec3 d = p - o; float L = length(d), z = max(-(viewMatrix * vec4(p, 1.)).z, .05), px = uPx * z, w = b2.y; vec3 v = normalize(cameraPosition - p); d = L > 1e-4 ? d / L : vec3(0., 1., 0.);
  float ww = max(w, px * .7), ll = max(L + w * 2., ww * 2.), thin = min(1., w / ww) * min(1., (L + w * 2.) / ll); // 细到不足一个像素就按面积减亮度，不闪
  vec3 r = cross(d, v); float rl = length(r); r = rl > .05 ? r / rl : normalize(cross(v, vec3(.3, 1., .2)));
  vec3 P = p + r * position.x * ww + d * ((position.y - .5) * ll); vec4 q = viewMatrix * vec4(P, 1.); gl_Position = projectionMatrix * q; vQ = vec3(position.x, position.y * 2. - 1., -q.z);
  if (b2.x < 1.5) { float K = b3.w * (b2.x < .5 ? mix(1., .42, u) : mix(1., .55, u) * (.85 + .15 * sin(t * 9. + sd * 60.))), e = pow(K / 1800., 5.) * (b2.x < .5 ? 26. : 15.) * smoothstep(1., .75, u) * thin * vis; vC = vec4(vec3(1., clamp(.033 + (K - 1000.) * .000215, .02, .8), pow(clamp((K - 1900.) / 1900., 0., 1.), 1.5) * .5) * e, 0.); }
  else if (b2.x > 2.5) { float a = t * (9. + 17. * h1(sd * 5.7)) + sd * 80., g = max(pow(abs(sin(a)), 9.), .7 * exp(-t * 8.)); vC = vec4(mix(vec3(.75, .95, 1.2), mix(vec3(1.5, 1., .55), vec3(.6, 1., 1.5), h1(sd * 3.3)), h1(sd * 8.1)) * (g * 18. + .2) * thin * smoothstep(1., .8, u) * (t > b2.w ? .35 : 1.), 0.); } // 碎玻璃翻滚时的一闪
  else { float a = .42 * thin * vis * smoothstep(1., .8, u) * (t > b2.w ? 0. : 1.); vC = vec4(uAmb * 1.5 * a, a * .55); } }`,
      fragmentShader: /* glsl */`precision highp float; precision highp int; in vec3 vQ; flat in vec4 vC; out vec4 o;
void main() { vec2 q = vQ.xy; float g = max(0., 1. - q.x * q.x); g *= g * max(0., 1. - q.y * q.y); o = vC * g; }` }); this.streak = mesh(geo(this.rk.buf, nStreak, true), mk, 'fx.streaks', 20); this.oStreak = mesh(oq, mk, 'fx.streaks.orbit', 20);
  }
  add(streak: boolean, b: BitSpec, created: number) {
    const r = streak ? this.rk : this.rs, i = r.head; r.head = (i + 1) % r.n; const a = r.arr, o = i * S, k = Math.max(b.drag, .01);
    // 落地时刻：带阻力的下落没有解析解，从不计阻力的解出发，牛顿法几步就够
    let hit = 1e6; if (b.grav > .01) { const vt = b.grav / k, h = Math.max(b.y - b.ground, 0); let t = (b.vy + Math.sqrt(Math.max(b.vy * b.vy + 2 * b.grav * h, 0))) / b.grav + 1e-3; for (let n = 0; n < 6; n++) { const e = Math.exp(-k * t), f = h + (b.vy + vt) * (1 - e) / k - vt * t, d = (b.vy + vt) * e - vt; if (d > -1e-3) { t += .5; continue; } const s = f / d; t -= s; if (Math.abs(s) < 1e-4) break; } if (t > 0 && t < b.life) hit = t; }
    this.seed = (this.seed * 16807) % 2147483647;
    a[o] = b.x; a[o + 1] = b.y; a[o + 2] = b.z; a[o + 3] = b.birth; a[o + 4] = b.vx; a[o + 5] = b.vy; a[o + 6] = b.vz; a[o + 7] = b.life; a[o + 8] = b.type; a[o + 9] = b.size; a[o + 10] = this.seed / 2147483647; a[o + 11] = hit; a[o + 12] = k; a[o + 13] = b.grav; a[o + 14] = b.bounce; a[o + 15] = b.tint; a[o + 16] = b.wx ?? 0; a[o + 17] = b.wz ?? 0;
    r.made[i] = created; r.last = Math.max(r.last, b.birth + b.life); r.first = Math.min(r.first, b.birth); this.mark(r, i);
  }
  private mark(r: Ring, i: number) { const u = r.buf.updateRanges, q = u[u.length - 1]; if (q && q.start + q.count === i * S) q.count += S; else r.buf.addUpdateRange(i * S, S); r.buf.needsUpdate = true; }
  /** 倒流松手：now 之后造出来的作废 */
  purge(now: number) { for (const r of [this.rs, this.rk]) { r.last = -1e9; for (let i = 0; i < r.n; i++) if (r.made[i] > now) { r.arr[i * S + 3] = 1e9; r.made[i] = -1e9; this.mark(r, i); } else if (r.made[i] > -1e8) r.last = Math.max(r.last, r.arr[i * S + 3] + r.arr[i * S + 7]); } }
  /** slots：用到第几个龙卷槽 */
  update(now: number, slots: number) { this.u.uNow.value = now; this.solid.visible = this.glass.visible = now <= this.rs.last && now >= this.rs.first; this.streak.visible = now <= this.rk.last && now >= this.rk.first; this.oSolid.visible = this.oGlass.visible = this.oStreak.visible = slots > 0; (this.oSolid.geometry as THREE.InstancedBufferGeometry).instanceCount = slots * OS; (this.oStreak.geometry as THREE.InstancedBufferGeometry).instanceCount = slots * OK; }
  get meshes() { return [this.solid, this.glass, this.streak, this.oSolid, this.oGlass, this.oStreak]; }
}
