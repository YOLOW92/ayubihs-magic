// 需要专门几何的四样：落雷（分叉折线）、地裂（贴地裂缝 + 翘起的路面块）、冰晶、地上的碎玻璃渣。都是一次写入、按年龄生长。
import * as THREE from 'three';
import { patchStandard } from '../render';
import { U, SKY, SKYVIS, LIGHTS_PARS } from '../render/shared';
import { mulberry } from '../core/bus';
import type { V3 } from '../core/contracts';

export class Ring {
  readonly arr: Float32Array; readonly buf: THREE.InstancedInterleavedBuffer; private head = 0; private made: Float64Array; private end: Float64Array; first = 1e9; last = -1e9;
  constructor(readonly n: number, readonly s: number, readonly birthAt: number) { this.arr = new Float32Array(n * s); for (let i = 0; i < n; i++) this.arr[i * s + birthAt] = 1e9; this.buf = new THREE.InstancedInterleavedBuffer(this.arr, s, 1); this.buf.setUsage(THREE.DynamicDrawUsage); this.made = new Float64Array(n).fill(-1e9); this.end = new Float64Array(n); }
  attrs(g: THREE.BufferGeometry, p: string) { for (let i = 0; i * 4 < this.s; i++) g.setAttribute(p + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); }
  push(v: ArrayLike<number>, birth: number, end: number, created: number) { const i = this.head; this.head = (i + 1) % this.n; this.arr.set(v, i * this.s); this.arr[i * this.s + this.birthAt] = birth; this.made[i] = created; this.end[i] = end; this.first = Math.min(this.first, birth); this.last = Math.max(this.last, end); this.mark(i); return i; }
  /** 中途改一个数（墙没了，贴在上面的冰跟着没）。created 对不上说明位子已经让给别人 */ patch(i: number, k: number, v: number, created: number) { if (this.made[i] !== created) return; this.arr[i * this.s + k] = v; this.mark(i); }
  private mark(i: number) { this.buf.addUpdateRange(i * this.s, this.s); this.buf.needsUpdate = true; }
  purge(now: number) { this.last = -1e9; for (let i = 0; i < this.n; i++) { if (this.made[i] > now) { this.arr[i * this.s + this.birthAt] = 1e9; this.made[i] = -1e9; this.end[i] = -1e9; this.mark(i); } else if (this.made[i] > -1e8) this.last = Math.max(this.last, this.end[i]); } }
  live(now: number) { return now >= this.first && now <= this.last; }
}
const noise = /* glsl */`
float n1(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)), dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + 1., vec2(127.1, 311.7)))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
float fb(vec2 p) { return n1(p) * .55 + n1(p * 2.7 + 9.) * .3 + n1(p * 7.1 + 4.) * .15; }`;

/** 落雷 */
export class Bolts {
  readonly ring = new Ring(1000, 20, 3); readonly mesh: THREE.Mesh; readonly u = { uNow: { value: 0 }, uPx: { value: .001 } };
  constructor() {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.ring.attrs(g, 'c'); g.instanceCount = this.ring.n;
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */`precision highp float; in vec3 position; in vec4 c0, c1, c2, c3, c4; // 前一点,出生 | 起点,宽 | 终点,亮 | 后一点,层级 | 沿程0,沿程1,种子,强度
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uNow, uPx; out vec3 vQ; flat out vec2 vI; out float vW;
void main() { float t = uNow - c0.w; gl_Position = vec4(2., 2., 2., 1.); if (t < 0. || t > .9) return;
  float lead = clamp(t / .022, 0., 1.), sd = c4.z, k = 0.; if (c4.x > lead) return;
  for (int i = 0; i < 3; i++) { float s = float(i) * .102, a = i == 0 ? 1. : (i == 1 ? .5 : .28) * (.7 + .6 * fract(sd * float(i + 1) * 3.7)); if (c3.w > .5 && i > 0) a *= .12; if (t >= s) k += a * exp(-(t - s) / (.016 + .012 * float(i))); }
  k += .03 * exp(-t * 14.) * (c3.w > .5 ? .2 : 1.);
  bool e = position.y > .5; vec3 p = e ? c2.xyz : c1.xyz, d = normalize(e ? c3.xyz - c1.xyz : c2.xyz - c0.xyz); vec4 q = viewMatrix * vec4(p, 1.); float z = max(-q.z, .1), w = max(c1.w * 14., uPx * z * 9.);
  vec3 r = normalize(cross(d, normalize(cameraPosition - p))); gl_Position = projectionMatrix * viewMatrix * vec4(p + r * position.x * w, 1.); vQ = vec3(position.xy, z); vI = vec2(k * c2.w * c4.w, max(c1.w, uPx * z * .7) / w); vW = min(1., c1.w / (uPx * z * .7)); }`,
      fragmentShader: /* glsl */`precision highp float; in vec3 vQ; flat in vec2 vI; in float vW; out vec4 o;
void main() { float r = abs(vQ.x), c = exp(-r * r / (vI.y * vI.y) * 1.2), g = pow(max(0., 1. - r), 3.) * .022 + exp(-r * 9.) * .07; o = vec4((vec3(1., .97, 1.) * c * 90. * vW + vec3(.42, .55, 1.) * g * 26.) * vI.x, 0.); }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 30; this.mesh.name = 'fx.bolt'; this.mesh.visible = false;
  }
  strike(a: V3, b: V3, seed: number, power: number, birth: number, created: number) {
    const R = mulberry(seed * 1e6 | 0), v = new Float32Array(20);
    // 中点位移：每层偏移按段长的固定比例缩小，得到真实闪电那种大弯套小弯
    const path = (p: V3, q: V3, n: number, amp: number) => { let l: V3[] = [p, q]; for (let k = 0; k < n; k++) { const o: V3[] = [l[0]]; for (let i = 1; i < l.length; i++) { const s = l[i - 1], e = l[i], d = Math.hypot(e[0] - s[0], e[1] - s[1], e[2] - s[2]) * amp; o.push([(s[0] + e[0]) / 2 + (R() - .5) * d, (s[1] + e[1]) / 2 + (R() - .5) * d * .5, (s[2] + e[2]) / 2 + (R() - .5) * d], e); } l = o; } return l; };
    const lay = (l: V3[], w0: number, w1: number, br: number, lev: number, s0: number, s1: number) => { const n = l.length - 1; for (let i = 0; i < n; i++) { const u = i / n, p = l[Math.max(0, i - 1)], q = l[i], r = l[i + 1], s = l[Math.min(n, i + 2)], jitter = .75 + .5 * R(); v.set([...p, 0, ...q, w0 + (w1 - w0) * u, ...r, br * jitter * (1 - (lev ? u * .85 : 0)), ...s, lev, s0 + (s1 - s0) * u, s0 + (s1 - s0) * (u + 1 / n), seed, power]); this.ring.push(v, birth, birth + .9, created); } };
    const main = path(a, b, 6, .34); lay(main, .055, .07, 1, 0, 0, 1); const H = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    for (let i = 0; i < 9; i++) { const k = 4 + Math.floor(R() * (main.length - 14)), p = main[k], L = H * (.10 + .24 * R()) * (1 - k / main.length * .5), an = R() * 6.283, q: V3 = [p[0] + Math.cos(an) * L * .75, p[1] + (b[1] - a[1]) / H * L * (.5 + .5 * R()), p[2] + Math.sin(an) * L * .75], bl = path(p, q, 4, .42), u = k / main.length;
      lay(bl, .03, .012, .5, 1, u, Math.min(1, u + .3)); if (R() < .7) { const m = bl[5 + Math.floor(R() * 6)], l = L * .4, a2 = R() * 6.283; lay(path(m, [m[0] + Math.cos(a2) * l, m[1] - l * .6, m[2] + Math.sin(a2) * l], 3, .45), .018, .008, .28, 1, u + .15, Math.min(1, u + .4)); } }
  }
}

// 路面板的顶点变形：主画面和两种阴影用同一段，影子才对得上
const SLAB_PARS = /* glsl */`\nattribute vec4 d0, d1, d2, d3; uniform float uNow; ${noise}`;
const SLAB_BODY = /* glsl */`float t = uNow - d2.w, k = t < 0. ? 0. : 1. - exp(-t * 8.) * cos(t * 13.), sd = d3.x * 97.; vec2 pi = mix(d0.xy, d0.zw, position.x), po = mix(d1.xy, d1.zw, position.x), ac = normalize(po - pi + 1e-5), al = normalize(d0.zw - d0.xy + 1e-5); float W = length(po - pi), j0 = n1(vec2(position.x * 5.3 + sd, 1.)) - .5, j1 = n1(vec2(position.x * 4.1 + sd, 7.)) - .5, j2 = n1(vec2(position.z * 3.7 + sd, step(.5, position.x) * 9.)) - .5;
vec2 xz = mix(pi + ac * j0 * W * .34, po + ac * j1 * W * .5, position.z) + al * j2 * .16, mi = (d0.xy + d0.zw) * .5, ax = (d1.xy + d1.zw) * .5 - mi; float Wm = max(length(ax), .05); ax /= Wm;
float up = mix(d2.x, d3.z, clamp(dot(xz - mi, ax) / Wm, -.4, 1.3)) * k + dot(xz - mi, vec2(-ax.y, ax.x)) * (d2.y - d2.x) * .6 * k;
vec3 transformed = vec3(xz.x, d2.z + .006 + max(up, 0.) - (1. - position.y) * d3.y, xz.y); if (position.y < .5) transformed.xz += ac * W * .10 * (.5 - position.z); if (t < 0.) transformed = vec3(0., -999., 0.);`;
// 路面上的焦痕、霜、积灰、水渍也要接到翘起的板上：按板块落平时的位置取，数据和渲染模块的贴花是同一份（地裂贴花除外）
const SLAB_DECAL = /* glsl */`
uniform sampler2D tDecals; uniform sampler2DArray tDecalA; uniform int uDecN;
void slabDecals(vec3 P, inout vec3 al, inout float ro) { ivec2 c; if (uDecN < 1 || !gridCell(P, c)) return; for (int t = 2; t < 4; t++) { uvec4 q = texelFetch(tGrid, ivec2(c.x * 4 + t, c.y), 0); for (int k = 0; k < 4; k++) { if (q[k] == 255u) return; int id = int(q[k]);
  vec4 a = texelFetch(tDecals, ivec2(id, 0), 0), b = texelFetch(tDecals, ivec2(id, 1), 0), e = texelFetch(tDecals, ivec2(id, 2), 0); vec2 d = P.xz - a.xz; float kd = floor(b.w), r = length(d) / a.w; if (r >= 1. || b.y < .5 || abs(P.y - a.y) > 1. + a.w * .3 || (kd > 1.5 && kd < 2.5)) continue;
  float age = e.y > 0. ? clamp((uNow - e.x) / e.y, 0., 1.) : 1., cs = cos(e.z * 6.2831853), sn = sin(e.z * 6.2831853); age = 1. - (1. - age) * (1. - age); vec3 m = texture(tDecalA, vec3(mat2(cs, sn, -sn, cs) * (vec2(d.x, -d.y) / a.w) * .5 + .5, kd)).rgb;
  if (kd < .5) { float s = smoothstep(1. - age, 1.12 - age, m.r); al = mix(al, vec3(.012, .011, .010) * (1. + m.g * 2.), s * .93); ro = mix(ro, .92, s * .8); }
  else if (kd < 1.5) { float s = smoothstep(1. - age, 1.22 - age, m.r), ice = smoothstep(.25, .85, m.g) * s; al = mix(al, vec3(.66, .76, .85) * (.7 + .6 * m.b), s * (.60 + .18 * ice + .15 * m.b)); ro = mix(ro, mix(.34, .62, m.b), s); }
  else if (kd < 3.5) { float s = smoothstep(1. - age, 1.5 - age, m.r); al = mix(al, vec3(.34, .32, .29) * (.85 + .3 * m.g), s * .85); ro = mix(ro, .95, s); } } } }`;
const BLANK = new THREE.DataTexture(new Uint8Array(4), 1, 1); BLANK.needsUpdate = true;
/** 地裂 */
export class Cracks {
  readonly seg = new Ring(900, 16, 11); readonly slab = new Ring(700, 16, 11); readonly mesh: THREE.Mesh; readonly blocks: THREE.Mesh; readonly mats: THREE.MeshStandardMaterial[]; readonly u = { uNow: { value: 0 }, uMark: { value: BLANK as THREE.Texture }, uMarkOn: { value: 0 } };
  constructor() {
    const g = new THREE.InstancedBufferGeometry(), pos: number[] = [], ix: number[] = []; for (let i = 0; i <= 3; i++) pos.push(-1, 0, i / 3, 1, 0, i / 3); for (let i = 0; i < 3; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => +(i % 3 === 1)), 3)); g.setIndex(ix); this.seg.attrs(g, 'd'); g.instanceCount = this.seg.n;
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    m.onBeforeCompile = s => { patchStandard(s as never); s.uniforms.uNow = this.u.uNow; // d0 起点xyz,半宽0 | d1 终点xyz,半宽1 | d2 起切角,终切角,沿程,出生 | d3 沿程1,种子,深,-
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 d0, d1, d2, d3; uniform float uNow; varying vec4 vS; varying vec3 vT; flat varying vec3 vK;')
        .replace('#include <begin_vertex>', `float u = position.z, an = mix(d2.x, d2.y, u), w = mix(d0.w, d1.w, u); vec3 nr = vec3(cos(an), 0., sin(an)), c = mix(d0.xyz, d1.xyz, u); float t = uNow - d2.w, op = t < 0. ? 0. : 1. - exp(-t * 7.) * cos(t * 9.);
vec3 transformed = c + nr * position.x * w * 1.35 + vec3(0., .014, 0.); if (t < 0.) transformed.y = -999.; vS = vec4(position.x * 1.35, mix(d2.z, d3.x, u), w, op); vec3 vd = transformed - cameraPosition; vT = vec3(dot(vd, nr), vd.y, 0.); vK = d3.yzw;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vS; varying vec3 vT; flat varying vec3 vK; ${noise}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{ float s = vS.y, w = vS.z, hw = w * vS.w * (.72 + .5 * (fb(vec2(s * 1.7, vK.x * 91. + step(0., vS.x) * 7.)) - .35)), x = vS.x * w; if (abs(x) > hw || hw < .006) discard;
  float D = vK.y * (.7 + .6 * n1(vec2(s * .8, 3.))); vec2 v = vec2(vT.x, vT.y) / max(-vT.y, 1e-3); // 往下每米横移多少
  float sg = v.x > 0. ? 1. : -1., k = D / hw, dp = (hw - sg * x) / (abs(v.x) + 1. / k); dp = min(dp, D * .96); float nx = x + v.x * dp; // 视线打到 V 形沟壁的深度
  float r = fb(vec2(s * 5., dp * 7. + sg * 3.)), r2 = n1(vec2(s * 23., dp * 31.)); vec3 c = mix(vec3(.055, .055, .058), mix(vec3(.17, .145, .115), vec3(.075, .058, .044), smoothstep(.3, .75, dp + r * .25)), smoothstep(.07, .13, dp + (r - .5) * .06));
  c *= (.55 + .8 * r) * (.75 + .5 * r2) * exp(-dp * (1.1 + .22 / max(hw, .05))); diffuseColor.rgb = c; }`); };
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.name = 'fx.crack'; this.mesh.visible = false;
    // 翘起的路面板：内沿贴着裂口抬高，外沿还连着路面。网格 6x2 段，边缘用噪声咬成断口
    const P: number[] = [], A = 6, B = 2, q = (i: number, j: number, y: number) => [i / A, y, j / B], quad = (a: number[], b: number[], c: number[], d: number[]) => P.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) quad(q(i, j, 1), q(i, j + 1, 1), q(i + 1, j + 1, 1), q(i + 1, j, 1));
    for (let i = 0; i < A; i++) { quad(q(i, 0, 0), q(i, 0, 1), q(i + 1, 0, 1), q(i + 1, 0, 0)); quad(q(i + 1, B, 0), q(i + 1, B, 1), q(i, B, 1), q(i, B, 0)); }
    for (let j = 0; j < B; j++) { quad(q(0, j + 1, 0), q(0, j + 1, 1), q(0, j, 1), q(0, j, 0)); quad(q(A, j, 0), q(A, j, 1), q(A, j + 1, 1), q(A, j + 1, 0)); }
    const b = new THREE.InstancedBufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); b.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => +(i % 3 === 1)), 3)); this.slab.attrs(b, 'd'); b.instanceCount = this.slab.n;
    const bm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .75, flatShading: true, side: THREE.DoubleSide }); bm.onBeforeCompile = s => { patchStandard(s as never); Object.assign(s.uniforms, this.u); s.uniforms.tAlb = U.tAlb; // d0 内沿两端xz | d1 外沿两端xz | d2 抬高0,抬高1,地面y,出生 | d3 种子,厚,外沿抬高,-
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec4 vL; varying vec2 vA; varying float vGy; ${SLAB_PARS}`).replace('#include <begin_vertex>', `${SLAB_BODY} vL = vec4(xz, position.y, d3.x); vGy = d2.z; vA = vec2(position.x * length(d0.zw - d0.xy) + position.z * W, (1. - position.y) * d3.y);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vL; varying vec2 vA; varying float vGy; precision highp sampler2DArray; uniform sampler2DArray tAlb; uniform sampler2D uMark; uniform float uMarkOn; float sRo; ${noise}`).replace('void main() {', `${SLAB_DECAL}\nvoid main() {`).replace('#include <color_fragment>', `#include <color_fragment>
{ float dep = 1. - vL.z, tp = smoothstep(.02, .0, dep); vec3 as = texture(tAlb, vec3(vL.xy / 2.5, 13.)).rgb, br = texture(tAlb, vec3(vA * .6 + vL.w * 7., 2.)).rgb; float f = fb(vL.xy * 2.3);
  vec3 side = mix(as * .8, br * vec3(.36, .32, .275), smoothstep(.05, .09, vA.y + (f - .5) * .03)) * (.55 + .6 * f), face = as * .50 * (.75 + .5 * f); float ro = .17 + .24 * fb(vL.xy * 1.7);
  if (uMarkOn > .5 && tp > .5) { vec3 mk = (texture2D(uMark, vL.xy / 240. + .5).rgb - .5) * .8; float wear = smoothstep(.62, .40, n1(vL.xy * 7.) * .5 + f * .5), ye = smoothstep(-.012, .012, mk.g), pt = max(smoothstep(-.012, .012, mk.r), ye) * mix(.35, 1., wear); face = mix(face, mix(vec3(.52, .52, .50), vec3(.48, .27, .05), ye), pt); ro = mix(ro, .34, pt); }
  if (tp > .5) slabDecals(vec3(vL.x, vGy, vL.y), face, ro); else { vec3 q = side; float r2 = .9; slabDecals(vec3(vL.x, vGy, vL.y), q, r2); side = mix(side, q, .35 * smoothstep(.12, .0, vA.y)); }
  diffuseColor.rgb = mix(side, face, tp); sRo = mix(.95, ro, step(.5, tp)); }`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sRo;'); };
    this.blocks = new THREE.Mesh(b, bm); this.blocks.frustumCulled = false; this.blocks.name = 'fx.slabs'; this.blocks.visible = false; this.blocks.castShadow = true; for (const [k, M] of [['customDepthMaterial', THREE.MeshDepthMaterial], ['customDistanceMaterial', THREE.MeshDistanceMaterial]] as const) { const q = new M(); q.onBeforeCompile = s => { s.uniforms.uNow = this.u.uNow; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${SLAB_PARS}`).replace('#include <begin_vertex>', SLAB_BODY); }; q.customProgramCacheKey = () => 'fx-slab-' + k; this.blocks[k] = q; } this.blocks.receiveShadow = this.mesh.receiveShadow = true; this.mats = [m, bm];
  }
  /** 从 a 裂到 b，w 最大半宽（米），speed 裂口推进速度。返回路径点供喷土用 */
  open(a: V3, b: V3, w: number, speed: number, seed: number, birth: number, created: number, ground: (x: number, z: number) => number) {
    const R = mulberry(seed * 1e6 | 0), v = new Float32Array(16), L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, dx = (b[0] - a[0]) / L, dz = (b[2] - a[2]) / L, END = birth + 1e6;
    const line = (x: number, z: number, ax: number, az: number, len: number, w0: number, s0: number, lev: number) => { const n = Math.max(3, Math.min(60, Math.ceil(len / (lev ? .7 : 1.05)))), pt: [number, number][] = [[x, z]]; let off = 0, an = 0;
      for (let i = 1; i <= n; i++) { an = an * .55 + (R() - .5) * 1.25; off = off * .86; const st = len / n; x += (ax * Math.cos(an) - az * Math.sin(an)) * st; z += (ax * Math.sin(an) + az * Math.cos(an)) * st; pt.push([x, z]); }
      const W = (i: number) => { const u = i / n; return w0 * (lev ? 1 - u : Math.min(1, u * 5 + .25) * Math.min(1, (1 - u) * 3.5 + .04)) * (.75 + .5 * n1(i * 1.7 + seed * 99)); }, T = (i: number) => { const p = pt[Math.max(0, i - 1)], q = pt[Math.min(n, i + 1)]; return Math.atan2(q[1] - p[1], q[0] - p[0]) + Math.PI / 2; };
      for (let i = 0; i < n; i++) { const p = pt[i], q = pt[i + 1], s = s0 + len * i / n, s1 = s0 + len * (i + 1) / n; v.set([p[0], ground(p[0], p[1]), p[1], W(i), q[0], ground(q[0], q[1]), q[1], W(i + 1), T(i), T(i + 1), s, 0, s1, seed, .35 + w0 * 2.2, 0]); this.seg.push(v, birth + s / speed, END, created);
        // 两侧各一块板，内沿抬起；外面再错落几块小的
        const wd = W(i), w1 = W(i + 1); if (wd > .04) for (const sd of [-1, 1]) for (let row = 0; row < 2; row++) {
          if (R() > (row ? .5 : lev ? .55 : .9)) continue; const e = (i0: number, d: number, sh: number): [number, number] => { const c = pt[i0], a = T(i0), g = pt[Math.min(n, i0 + 1)], h = pt[Math.max(0, i0 - 1)], l = Math.hypot(g[0] - h[0], g[1] - h[1]) || 1; return [c[0] + Math.cos(a) * sd * d + (g[0] - h[0]) / l * sh, c[1] + Math.sin(a) * sd * d + (g[1] - h[1]) / l * sh]; };
          const wide = (.34 + .5 * R()) * Math.min(1.5, .5 + wd * 2), a0 = row ? wd + wide * (.9 + .3 * R()) : wd * .92, a1 = row ? w1 + wide * (.9 + .3 * R()) : w1 * .92, g0 = .03 + .06 * R(), p0 = e(i, a0, g0), p1 = e(i + 1, a1, -g0), q0 = e(i, a0 + wide * (.8 + .5 * R()), g0 - .1 + .2 * R()), q1 = e(i + 1, a1 + wide * (.8 + .5 * R()), .1 - g0 - .2 * R()), lift = Math.min(.5, wd * (.3 + .75 * R())) * (row ? .25 : 1);
          v.set([...p0, ...p1, ...q0, ...q1, lift * (.75 + .5 * R()) + .02, lift * (.75 + .5 * R()) + .02, ground(p0[0], p0[1]), 0, R(), .13 + .13 * R(), row ? .01 + .05 * R() : .004 + .02 * R(), 0]); this.slab.push(v, birth + s / speed + .02 + R() * .07 + row * .05, END, created); }
        if (!lev && i > 1 && i < n - 2 && R() < .42) { const sg = R() < .5 ? -1 : 1, aa = sg * (.5 + .7 * R()), c = Math.cos(aa), si = Math.sin(aa), tx = Math.cos(T(i) - Math.PI / 2), tz = Math.sin(T(i) - Math.PI / 2); line(q[0], q[1], tx * c - tz * si, tx * si + tz * c, len * (.05 + .12 * R()) + .8, wd * .5, s1, 1); } }
      return pt; };
    return line(a[0], a[2], dx, dz, L, w, 0, 0);
  }
}
function n1(x: number) { const f = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }, i = Math.floor(x), u = x - i; return f(i) + (f(i + 1) - f(i)) * u * u * (3 - 2 * u); }

/** 冰晶：贴着面从中心往外一圈圈长出来 */
export class Crystals {
  readonly ring = new Ring(2400, 12, 3); readonly mesh: THREE.Mesh; readonly mat: THREE.MeshStandardMaterial; readonly u = { uNow: { value: 0 } };
  constructor() {
    const P: number[] = []; for (let i = 0; i < 5; i++) { const a = i * Math.PI * .4, b = a + Math.PI * .4, c = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]; P.push(c[0], 0, c[1], c[0] * .82, .5, c[1] * .82, c[2], 0, c[3], c[2], 0, c[3], c[0] * .82, .5, c[1] * .82, c[2] * .82, .5, c[3] * .82, c[0] * .82, .5, c[1] * .82, .15, 1, .1, c[2] * .82, .5, c[3] * .82); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); this.ring.attrs(g, 'd'); g.instanceCount = this.ring.n;
    const m = this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .22, metalness: 0, emissive: 0x9fb8d0, emissiveIntensity: .42 }); m.onBeforeCompile = s => { patchStandard(s as never); s.uniforms.uNow = this.u.uNow; // d0 位置,出生 | d1 朝向,粗 | d2 长,自转,种子,化掉的时刻
      const X = `float t = uNow - d0.w, k = t < 0. ? 0. : 1. - exp(-t * 3.2); k *= 1. - smoothstep(d2.w - 1.5, d2.w, t); vec3 Y = normalize(d1.xyz), Xx = normalize(abs(Y.y) < .9 ? cross(vec3(0., 1., 0.), Y) : cross(vec3(1., 0., 0.), Y)), Zz = cross(Xx, Y); float cr = cos(d2.y), sr = sin(d2.y); mat3 mR = mat3(Xx * cr + Zz * sr, Y, Zz * cr - Xx * sr);`;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 d0, d1, d2; uniform float uNow; varying vec2 vG;').replace('#include <beginnormal_vertex>', `${X} vec3 objectNormal = mR * normal;`).replace('#include <begin_vertex>', 'vec3 transformed = d0.xyz + mR * (position * vec3(d1.w, d2.x, d1.w) * vec3(sqrt(k), k, sqrt(k))); if (k <= 0.) transformed = vec3(0., -999., 0.); vG = vec2(position.y, d2.z);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(vec3(.86, .90, .93), vec3(.62, .76, .86), vG.x * .8) * (.8 + .3 * vG.y);'); };
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.name = 'fx.ice'; this.mesh.visible = false; this.mesh.receiveShadow = true;
  }
}

/** 碎玻璃渣：落点铺一片，着色器里按格子撒细粒，每粒朝向不同，走动时一粒粒闪。大片的碎玻璃在 bits.ts */
export class Shards {
  readonly ring = new Ring(72, 8, 3); readonly mesh: THREE.Mesh; readonly u;
  constructor() {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); this.ring.attrs(g, 'd'); g.instanceCount = this.ring.n;
    this.u = { uNow: { value: 0 }, tSky: U.tSky, uSkyR: U.uSkyR, uFlash: U.uFlash, tSkyVis: U.tSkyVis, uSkyVisOn: U.uSkyVisOn, tLights: U.tLights, tGrid: U.tGrid };
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */`precision highp float; in vec3 position; in vec4 d0, d1; uniform mat4 viewMatrix, projectionMatrix; uniform float uNow; out vec3 vP; out vec2 vQ; flat out vec4 vD; // d0 落点,出生 | d1 半径,多少,种子,化掉的时刻
void main() { float t = uNow - d0.w; gl_Position = vec4(2., 2., 2., 1.); if (t < 0. || t > d1.w) return; vP = d0.xyz + position * d1.x + vec3(0., .012, 0.); vQ = position.xz; vD = vec4(d1.x, d1.y * smoothstep(0., .25, t) * smoothstep(d1.w, d1.w - 6., t), d1.z, 0.); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
      fragmentShader: /* glsl */`precision highp float; precision highp int; precision highp sampler2D; in vec3 vP; in vec2 vQ; flat in vec4 vD; out vec4 o; uniform vec3 cameraPosition; ${SKY}${SKYVIS}${LIGHTS_PARS}
vec3 h3(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
void main() { float r = length(vQ); if (r > 1.) discard; vec3 V = cameraPosition - vP; float dist = length(V); V /= dist; float px = dist * .0011 / max(V.y, .15), al = 0.; vec3 c = vec3(0.), amb = skyCol(vec3(0, 1, 0), 7.) * skyVis(vP, vec3(0, 1, 0)), L = min(lightFlux(vP), vec3(40.));
  for (int k = 0; k < 2; k++) { float s = k == 0 ? .046 : .019; vec2 g = vP.xz / s + float(k) * 17.3, i = floor(g); vec3 h = h3(i + vD.z * 91.); float dens = vD.y * (1. - r * r) * (.35 + .65 * h3(floor(vP.xz * 2.2) + 7.).x), far = clamp(s / (px * 2.2), 0., 1.); if (h.x > dens * (k == 0 ? .55 : .8)) continue;
    vec2 f = fract(g) - .5 - (h.yz - .5) * .45; vec3 h2 = h3(i + 31.7); float a = h2.x * 6.283, sz = mix(.12, .34, h2.y * h2.y); f = mat2(cos(a), sin(a), -sin(a), cos(a)) * f; float m = max(abs(f.x) * 1.4 + f.y * .8, -f.y * 1.3), e = smoothstep(sz, sz - max(.06, px / s), m); if (e <= 0.) continue;
    vec3 n = normalize(vec3((h2.z - .5) * .9, 1., (h.z - .5) * .9)), R = reflect(-V, n); float fr = .05 + .95 * pow(1. - max(dot(n, V), 0.), 5.), gl = pow(max(dot(R, normalize(vec3(sin(h.y * 40.), .55, cos(h.y * 40.)))), 0.), 24.);
    vec3 q = skyCol(normalize(vec3(R.x, max(R.y, .05), R.z)), 4.) * fr * 1.3 + (amb * .5 + L * .16) * (vec3(.05, .075, .07) + gl * vec3(1.5, 1.8, 1.9)); float w = e * mix(.35, 1., far); c = mix(c, q, w * .85); al = max(al, w * .55); }
  if (al < .004) discard; o = vec4(c, al); }` })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.name = 'fx.shards'; this.mesh.visible = false;
  }
  /** 半径里高低差太大（路缘、台阶）就缩小，免得悬空 */
  lay(x: number, y: number, z: number, r: number, k: number, birth: number, seed: number, created: number, ground: (x: number, z: number) => number) { const g = ground(x, z) || 0; if (Math.abs(g - y) > 1.2) return; for (let n = 0; n < 3; n++) { let bad = false; for (let i = 0; i < 6; i++) { const a = i * 1.047; if (Math.abs((ground(x + Math.cos(a) * r, z + Math.sin(a) * r) || 0) - g) > .03) bad = true; } if (!bad) break; r *= .6; } this.ring.push([x, g, z, 0, r, k, seed, 60], birth, birth + 60, created); }
}
