// 光条池子：火花、余烬、水珠、玻璃碎闪、冰晶闪。一次写入，全在顶点着色器里按年龄求值，倒流天然成立。
// 火花按温度算颜色和亮度（辐射冷却 dT/dt ∝ -T⁴），弹三次再滚两下；水珠落地变成一个小涟漪。
import * as THREE from 'three';
import { SKY, SKYVIS, LIGHTS_PARS } from '../../render/shared';
import type { Shared } from './types';
import { STORM } from './storm';
import { JET } from './jet';

export const enum Sp { Spark = 0, Ember = 1, Drop = 2, Glint = 3, Ice = 4, Glow = 5, /** 掺了气的水雾团 */ Spray = 6 }
const S = 20;
/** 带阻力的抛物线，和 b 系列属性配套。玻璃片、纸片也用 */
export const FLIGHT = /* glsl */`
float h1(float n) { return fract(sin(n) * 43758.5453); }
/** 压住太亮的光但不变色（逐通道截断会把橙光截成黄绿） */ vec3 lim(vec3 c, float m) { return c * min(1., m / max(max(c.r, max(c.g, c.b)), 1e-4)); }
// b0 起点,出生 | b1 初速,寿命 | b2 种类,尺寸,种子,落地时刻 | b3 阻力,重力,弹性,热或色 | b4 风x,风z,-,-
vec3 flight(float t, vec4 b0, vec4 b1, vec4 b3, vec4 b4) { float k = b3.x, e = 1. - exp(-k * t); vec3 g = vec3(b4.x * k, -b3.y, b4.y * k); return b0.xyz + (b1.xyz - g / k) * (e / k) + g * (t / k); }
vec3 flightV(float t, vec4 b1, vec4 b3, vec4 b4) { float k = b3.x; vec3 g = vec3(b4.x * k, -b3.y, b4.y * k); return (b1.xyz - g / k) * exp(-k * t) + g / k; }
/** 飞、弹三次、滚停。keep：每次碰地横向还剩几成 */
vec3 bounce(float t, vec4 b0, vec4 b1, vec4 b2, vec4 b3, vec4 b4, float keep) {
  if (t < b2.w) return flight(t, b0, b1, b3, b4);
  vec3 p = flight(b2.w, b0, b1, b3, b4), v = flightV(b2.w, b1, b3, b4); if (b3.z <= 0.) return p; float s = t - b2.w, up = max(0., -v.y) * b3.z; vec2 h = v.xz * keep;
  for (int i = 0; i < 3; i++) { float T = up * .20387; if (s < T) return p + vec3(h.x * s, up * s - 4.905 * s * s, h.y * s); p.xz += h * T; s -= T; up *= b3.z; h *= keep; }
  p.xz += h * (1. - exp(-7. * s)) * .143; return p; }`;
/** 黑体颜色和亮度，1800 开 = 1。亮度差按 0.55 次方压过（真的从 1200 到 2600 开差几万倍，屏幕装不下） */
export const BLACKBODY = /* glsl */`
vec3 bb(float T) { float d = 1. / max(T, 500.) - 5.5556e-4; return vec3(1., .355 * exp(-2573. * d), .052 * exp(-7355. * d)) * exp(-12970. * d); }`;

const HIT = { t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
/** 落地时刻：带阻力的下落没有解析解，从不计阻力的解出发牛顿几步 */
export function land(x: number, y: number, z: number, vx: number, vy: number, vz: number, k: number, g: number, wx: number, wz: number, life: number, ground: (x: number, z: number) => number, gy: number) {
  let hit = 1e6, floor = gy;
  for (let pass = 0; pass < 2; pass++) {
    if (g < .01) break; const vt = g / k, h = Math.max(y - floor, 0); let t = (vy + Math.sqrt(Math.max(vy * vy + 2 * g * h, 0))) / g + 1e-3;
    for (let n = 0; n < 6; n++) { const e = Math.exp(-k * t), f = h + (vy + vt) * (1 - e) / k - vt * t, d = (vy + vt) * e - vt; if (d > -1e-3) { t += .5; continue; } const s = f / d; t -= s; if (Math.abs(s) < 1e-4) break; }
    hit = t > 0 && t < life ? t : 1e6; if (hit > 1e5) break; const e = (1 - Math.exp(-k * t)) / k; HIT.x = x + (vx - wx) * e + wx * t; HIT.z = z + (vz - wz) * e + wz * t; HIT.y = floor; const q = Math.exp(-k * t); HIT.vx = (vx - wx) * q + wx; HIT.vz = (vz - wz) * q + wz; HIT.vy = (vy + vt) * q - vt;
    if (pass) break; const g2 = ground(HIT.x, HIT.z); if (Math.abs(g2 - floor) < .02 || Math.abs(g2 - floor) > 1.2 || g2 > y) break; floor = g2; // 落点在路缘另一边：按那边的高度再解一次
  }
  HIT.t = hit; return HIT;
}

/** 实例环：带出生、造出时刻，倒流松手作废。四个文件共用 */
export class Pool {
  readonly arr: Float32Array; readonly buf: THREE.InstancedInterleavedBuffer; private made: Float64Array; private end: Float64Array; private head = 0; first = 1e9; last = -1e9;
  constructor(readonly n: number, readonly s = S, readonly at = 3) { this.arr = new Float32Array(n * s); for (let i = 0; i < n; i++) this.arr[i * s + at] = 1e9; this.buf = new THREE.InstancedInterleavedBuffer(this.arr, s, 1); this.buf.setUsage(THREE.DynamicDrawUsage); this.made = new Float64Array(n).fill(-1e9); this.end = new Float64Array(n).fill(-1e9); }
  attrs(g: THREE.BufferGeometry, p = 'b') { for (let i = 0; i * 4 < this.s; i++) g.setAttribute(p + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); }
  /** 占一格，返回写入的起点 */
  /** 一共占过几格，也是下一格的流水号（格子 = 流水号除以总数的余数） */ taken = 0;
  /** 改第 k 列；流水号对应的格子已经让给别人了就不动。返回原来的值 */
  tweak(serial: number, k: number, v: number) { if (this.taken - serial > this.n) return 0; const i = serial % this.n, o = i * this.s + k, was = this.arr[o]; this.arr[o] = v; this.mark(i); return was; }
  take(birth: number, end: number, created: number) { const i = this.head; this.taken++; this.head = (i + 1) % this.n; this.made[i] = created; this.end[i] = end; this.first = Math.min(this.first, birth); this.last = Math.max(this.last, end); this.mark(i); const o = i * this.s; this.arr[o + this.at] = birth; return o; }
  private mark(i: number) { const u = this.buf.updateRanges, q = u[u.length - 1]; if (q && q.start + q.count === i * this.s) q.count += this.s; else this.buf.addUpdateRange(i * this.s, this.s); this.buf.needsUpdate = true; }
  purge(now: number) { this.last = -1e9; for (let i = 0; i < this.n; i++) { if (this.made[i] > now) { this.arr[i * this.s + this.at] = 1e9; this.made[i] = this.end[i] = -1e9; this.mark(i); } else this.last = Math.max(this.last, this.end[i]); } }
  live(now: number) { return now >= this.first && now <= this.last; }
}

export interface Streak { x: number; y: number; z: number; vx: number; vy: number; vz: number; /** 火花：冷到 1200 开要几秒 */ life: number; type: Sp; size: number; drag: number; grav: number; bounce: number; heat: number; birth: number; gy: number; wx: number; wz: number }
export const ST: Streak = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, type: 0, size: .003, drag: .5, grav: 9.8, bounce: .4, heat: 2600, birth: 0, gy: 0, wx: 0, wz: 0 };

export class Sparks {
  readonly pool: Pool; readonly mesh: THREE.Mesh; readonly u: Record<string, THREE.IUniform>; private seed = 7;
  readonly orbit: THREE.Mesh;
  constructor(S0: Shared, n: number, orbit: THREE.InstancedInterleavedBuffer, orbits: number, extra: Record<string, THREE.IUniform>, private ground: (x: number, z: number) => number) {
    this.pool = new Pool(n); const geo = (at: (g: THREE.BufferGeometry) => void, c: number) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); at(g); g.instanceCount = c; return g; };
    this.u = { uNow: S0.u.uNow, tSky: S0.u.tSky, uSkyR: S0.u.uSkyR, uFlash: S0.u.uFlash, tSkyVis: S0.u.tSkyVis, uSkyVisOn: S0.u.uSkyVisOn, tLights: S0.u.tLights, tGrid: S0.u.tGrid, tNoise: S0.u.tNoise, uPx: { value: .001 }, ...extra };
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`precision highp float; precision highp int; precision highp sampler2D; in vec3 position; in vec4 b0, b1, b2, b3, b4; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uNow, uPx; uniform vec4 uDrip[4]; out vec3 vQ; flat out vec4 vC, vD; ${SKY}${SKYVIS}${LIGHTS_PARS}${FLIGHT}${BLACKBODY}${STORM}${JET}
void main() { float ty = b2.x, sd = b2.z, vis = 1., slot = b4.w; bool orb = slot > .5, jet = slot > 8.5 && slot < 12.5; gl_Position = vec4(2., 2., 2., 1.); vC = vD = vec4(0.); vQ = vec3(0.); if (slot > 12.5) { if (uDrip[int(slot) - 13].w <= 0.) return; } else if (orb && (jet ? !jetOn(slot) : !stormOn(slot, b4.z))) return; float t = slot > 12.5 ? 1. : jet ? jetAge(slot) : orb ? stormAge(slot) : uNow - b0.w, end = orb ? 1e9 : ty < .5 ? b1.w * 1.5 : b1.w; if (t < 0. || t > end) return;
  if (ty > 4.5 && ty < 5.5) { // 雷的落点：一小团过曝的光，和雷柱同一套三下（kinds.ts 的 boltCurve）
    float k = 0.; for (int i = 0; i < 3; i++) { float s = float(i) * .102, a = i == 0 ? 1. : (i == 1 ? .5 : .28) * (.7 + .6 * fract(b3.y * float(i + 1) * 3.7)); if (t >= s) k += a * exp(-(t - s) / (.016 + .012 * float(i))); } vec4 q = viewMatrix * vec4(b0.xyz, 1.); q.xy += vec2(position.x, position.y * 2. - 1.) * b2.y; q.z += b3.z > .5 ? b2.y : .4; gl_Position = projectionMatrix * q; vQ = vec3(position.x, position.y * 2. - 1., 0.); vC = vec4(vec3(.80, .89, 1.) * b3.w * min(k, 1.4), 0.); vD = vec4(2., b3.z, 0., 0.); return; }
  bool drip = slot > 12.5, rip = !orb && ty > 1.5 && ty < 2.5 && t >= b2.w; vec3 rc = vec3(0.); float ra = 0.; vec3 dp = vec3(0.); float ds = 0.;
  if (drip) { vec4 c = uDrip[int(slot) - 13]; if (c.w <= 0.) return; float P = 1.1 + 2.6 * h1(sd * 17.), ph = uNow / P + sd * 9., n = floor(ph), s = fract(ph) * P, r = h1(n * 1.7 + sd * 77.), r2 = h1(n * 2.3 + sd * 41.), h = 2.5 + 2.2 * h1(n * 3.1 + sd * 13.), T = sqrt(h * .20387); dp = c.xyz + vec3(cos(r * 6.283), 0., sin(r * 6.283)) * c.w * sqrt(r2); if (s < T) { ds = 9.81 * s; dp.y += h - 4.905 * s * s; } else { rip = true; rc = dp; ra = (s - T) / .32; } } // 树上滴水：每滴按自己的周期从叶底落下
  else if (rip) { rc = flight(b2.w, b0, b1, b3, b4); ra = (t - b2.w) / .32; }
  if (rip) { // 水珠落地：一个贴地的小涟漪
    float a = ra, R = b2.y * 9. * (.25 + sqrt(max(a, 0.))); if (a > 1.) return; vec3 P = rc + vec3(position.x * R, .012, (position.y * 2. - 1.) * R); vec4 q = viewMatrix * vec4(P, 1.); if (-q.z > 12.) return; gl_Position = projectionMatrix * q;
    vQ = vec3(position.x, position.y * 2. - 1., a); vec3 V = normalize(cameraPosition - P); float k = (1. - a) * (1. - a) * smoothstep(12., 6., -q.z); vC = vec4(skyCol(normalize(vec3(-V.x, .35, -V.z)), 3.) * skyVis(P, vec3(0., 1., 0.)) * .55 * k, 0.); vD = vec4(1., 0., 0., 0.); return; }
  float len = orb && slot < 8.5 && ty > 1.5 && ty < 2.5 ? .024 : ty < .5 ? .0167 : ty < 1.5 ? .010 : ty < 2.5 ? .0125 : .003, keep = ty < .5 ? .62 : .5; vec3 p, o; if (drip) { p = dp; o = dp + vec3(0., ds * .0125, 0.); } else if (jet) { o = jetDrop(t - len, slot, sd, vis); p = jetDrop(t, slot, sd, vis); if (vis <= 0. || distance(p, o) > 1.) return; } else if (orb) { o = stormAt(len, b1, b2, b4, vis); p = stormAt(0., b1, b2, b4, vis); if (distance(p, o) > 1.2) return; } else { p = bounce(t, b0, b1, b2, b3, b4, keep); o = bounce(max(t - len, 0.), b0, b1, b2, b3, b4, keep); }
  if (ty > 5.5) { // 顺着速度拉长的软团，越往上越大越淡
    vec3 d = p - o; float L = length(d); d = L > 1e-4 ? d / L : vec3(0., 1., 0.); float hu = jet ? max(p.y - uJet[int(slot) - 9].y, 0.) : t * 5., R = b2.y * (jet ? (.75 + .42 * sqrt(hu)) * uJetP[int(slot) - 9].z : .5 + 1.9 * sqrt(t / b1.w)); vec3 v = normalize(cameraPosition - p), r = cross(d, v); float rl = length(r); r = rl > .1 ? r / rl : normalize(cross(v, vec3(.3, 1., .2))); vec3 P = p + r * position.x * R + d * (position.y * 2. - 1.) * (R * 1.5 + L * 2.4);
    vec4 q = viewMatrix * vec4(P, 1.); gl_Position = projectionMatrix * q; vQ = vec3(position.x, position.y * 2. - 1., sd * 91.); vec3 c = skyCol(vec3(0., 1., 0.), 6.) * skyVis(p, vec3(0., 1., 0.)) * (jet ? .92 : .66) + lim(lightFlux(p), jet ? 9. : 14.) * (jet ? .16 : .10); float a = vis * (jet ? smoothstep(-.06, .015, p.y - o.y) : smoothstep(1., .35, t / b1.w) * smoothstep(0., .04, t)) * smoothstep(.02, .3, -q.z - .4) * mix(.60, .26, smoothstep(.3, 5., hu)); vC = vec4(c, a); vD = vec4(3., h1(sd * 7.) * 6.283, 0., 0.); return; }
  if (ty > .5 && ty < 1.5 || ty > 3.5) { float s = ty < 1.5 ? .22 : .10; vec3 w = vec3(sin(t * 2.3 + sd * 50.) + .5 * sin(t * 5.1 + sd * 20.), .6 * sin(t * 1.7 + sd * 70.), cos(t * 2.6 + sd * 35.) + .5 * cos(t * 4.3 + sd * 90.)) * s * min(t, 2.); p += w; o += w; } // 余烬、冰晶随乱流飘
  vec3 d = p - o; float L = length(d), z = max(-(viewMatrix * vec4(p, 1.)).z, .05), px = uPx * z, w = b2.y * (orb && slot < 8.5 ? clamp(z / 16., 1., 1.8) : 1.); vec3 v = normalize(cameraPosition - p); d = L > 1e-4 ? d / L : vec3(0., 1., 0.);
  float ww = max(w, px * .8), ll = max(L + w * 2., ww * 2.), thin = w / ww * min(1., (L + w * 2.) / ll); // 不足一个像素按面积减亮度，不闪
  vec3 r = cross(d, v); float rl = length(r); r = rl > .05 ? r / rl : normalize(cross(v, vec3(.3, 1., .2)));
  vec3 P = p + r * position.x * ww + d * ((position.y - 1.) * ll + ww); vec4 q = viewMatrix * vec4(P, 1.); gl_Position = projectionMatrix * q; vQ = vec3(position.x, position.y * 2. - 1., 0.);
  if (ty < 1.5) { float T; if (ty < .5) { float a = 1. / (b3.w * b3.w * b3.w); T = pow(a + (5.787e-10 - a) * max(0., t / b1.w - .3) / .7, -.33333); /* 铁屑自己在烧，头三成时间温度不降，之后才按辐射冷却 */ if (t > b2.w) T -= 90.; } else T = mix(b3.w, 1050., orb ? fract(sd * 7. + t * .3) : t / b1.w) * (.94 + .06 * sin(t * (7. + 6. * sd) + sd * 60.)); // 1200^-3 = 5.787e-10
    float e = (ty < .5 ? 95. : 26.) * smoothstep(end, end * .7, t) * max(thin, ty < .5 ? .16 : .08); vC = vec4(bb(T) * e * vis, 0.); vD = vec4(0., bb(T - 260.).r / bb(T).r, 0., 0.); }
  else if (ty < 2.5) { float a = max(clamp(thin * 2.2, 0., 1.), orb && slot < 8.5 ? .5 : 0.) * .72 * vis; vec3 R = reflect(-v, normalize(vec3(sd - .5, .7, h1(sd * 9.) - .5))); vec3 c = skyCol(normalize(vec3(R.x, abs(R.y) + .15, R.z)), 3.) * skyVis(p, vec3(0., 1., 0.)) * .9 + lim(lightFlux(p), 60.) * .085; vC = vec4(c * a, a * .45); vD = vec4(0., 1., 0., 0.); }
  else { float a = t * (ty > 3.5 ? 3. + 5. * h1(sd * 5.7) : 9. + 17. * h1(sd * 5.7)) + sd * 80., g = max(pow(abs(sin(a)), ty > 3.5 ? 40. : 14.), ty > 3.5 ? 0. : .7 * exp(-t * 8.)); vec3 c = skyCol(vec3(0., 1., 0.), 5.) * 2.4 + lim(lightFlux(p), 60.) * .5; float n = smoothstep(ty > 3.5 ? 9. : 60., ty > 3.5 ? 5. : 30., z);
    vC = vec4(c * (g * (ty > 3.5 ? 26. : 20.) + .2) * thin * n * smoothstep(end, end * .75, t) * smoothstep(0., .1, t) * (t > b2.w ? .35 : 1.), 0.); vD = vec4(0., 1., 0., 0.); } }`,
      fragmentShader: /* glsl */`precision highp float; in vec3 vQ; flat in vec4 vC, vD; out vec4 o; uniform sampler2D tNoise;
void main() { if (vD.x > 2.5) { vec2 q = vQ.xy * vec2(.24, .13) + vec2(vQ.z, vD.y); float n = texture(tNoise, q).b * .55 + texture(tNoise, q * 2.7).r * .45, r = length(vQ.xy), a = smoothstep(.36, .72, n + .40 * (1. - r) - .14) * smoothstep(1., .55, r) * vC.a; o = vec4(vC.rgb * (.7 + .6 * n) * a, a); return; } if (vD.x > 1.5) { float r = length(vQ.xy); o = vec4(vC.rgb * (vD.y > .5 ? exp(-r * r * 5.) * max(0., 1. - r) : exp(-r * r * 60.) + .05 * pow(max(0., 1. - r), 3.)), 0.); return; } if (vD.x > .5) { float r = length(vQ.xy), w = .12 + .1 * vQ.z, g = exp(-pow((r - .82) / w, 2.)) - .35 * exp(-pow((r - .55) / w, 2.)); o = vec4(vC.rgb * max(g, 0.), 0.); return; }
  float g = max(0., 1. - vQ.x * vQ.x); g *= g * max(0., 1. - vQ.y * vQ.y * vQ.y * vQ.y); o = vC * g * mix(vD.y, 1., smoothstep(-1., .8, vQ.y)); }` }); // 头亮尾暗：尾巴是上一刻、更凉的位置
    const mesh = (g: THREE.BufferGeometry, name: string) => { const o = new THREE.Mesh(g, m); o.name = name; o.frustumCulled = false; o.renderOrder = 20; o.visible = false; return o; }; this.mesh = mesh(geo(g => this.pool.attrs(g), n), 'fx2.streaks'); this.orbit = mesh(geo(g => { for (let i = 0; i < 5; i++) g.setAttribute('b' + i, new THREE.InterleavedBufferAttribute(orbit, 4, i * 4)); }, orbits), 'fx2.streaks.orbit');
  }
  add(q: Streak, created: number) {
    const h = land(q.x, Math.max(q.y, q.gy + .012), q.z, q.vx, q.vy, q.vz, Math.max(q.drag, .01), q.grav, q.wx, q.wz, q.type === Sp.Spark ? q.life * 1.5 : q.life, this.ground, q.gy), end = q.birth + (q.type === Sp.Spark ? q.life * 1.5 : q.type === Sp.Drop && h.t < 1e5 ? h.t + .32 : q.life); this.seed = this.seed * 16807 % 2147483647;
    const a = this.pool.arr, o = this.pool.take(q.birth, end, created); a[o] = q.x; a[o + 1] = Math.max(q.y, q.gy + .012); a[o + 2] = q.z; a[o + 4] = q.vx; a[o + 5] = q.vy; a[o + 6] = q.vz; a[o + 7] = q.type === Sp.Drop ? end - q.birth : q.life; a[o + 8] = q.type; a[o + 9] = q.size; a[o + 10] = this.seed / 2147483647; a[o + 11] = h.t; a[o + 12] = Math.max(q.drag, .01); a[o + 13] = q.grav; a[o + 14] = q.bounce; a[o + 15] = q.heat; a[o + 16] = q.wx; a[o + 17] = q.wz; a[o + 18] = a[o + 19] = 0; return h;
  }
  /** 雷的落点光。seed 必须和雷柱的一样，三下才对得上 */
  glow(x: number, y: number, z: number, size: number, e: number, seed: number, birth: number, created: number, /** 1 = 尘里透出来的一团，没有亮芯 */ soft = 0) { const a = this.pool.arr, o = this.pool.take(birth, birth + .6, created); a.fill(0, o, o + 3); a.fill(0, o + 4, o + S); a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 7] = .6; a[o + 8] = Sp.Glow; a[o + 9] = size; a[o + 11] = 1e6; a[o + 12] = 1; a[o + 13] = seed; a[o + 14] = soft; a[o + 15] = e; }
}
