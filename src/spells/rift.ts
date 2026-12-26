// 地裂掀起来的路面：三四十厘米厚的大块，断面看得见沥青、碎石垫层和土；沿裂口两侧一块接一块顶起来、过一下头再砸住，前沿看着是一道往前跑的浪。
// 一次写入、按 uNow 求值，倒流自动倒放；松手后晚于现在的写入作废。加载时就建好，运行中不建材质。路径和特效模块的裂缝是同一条。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { mulberry } from '../core/bus';
import { Ring } from '../fx/ribbon';
import { patchStandard } from '../render';
import { U } from '../render/shared';
import { Slabs } from './slabs';
import { addRise } from './pit';

/** 照抄 src/fx/ribbon.ts 里 Cracks.open 主缝取随机数的次序，裂口走到哪、伤害和石块就在哪。那边改次序或步长时这里要跟着改，对不上只是石块和缝错开 */
export function route(a: V3, b: V3, seed: number): [number, number][] {
  const R = mulberry(seed * 1e6 | 0), L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, ax = (b[0] - a[0]) / L, az = (b[2] - a[2]) / L, n = Math.max(3, Math.min(60, Math.ceil(L / 1.05))), st = L / n, pt: [number, number][] = [[a[0], a[2]]]; let an = 0, x = a[0], z = a[2];
  for (let i = 1; i <= n; i++) { an = an * .55 + (R() - .5) * 1.25; x += (ax * Math.cos(an) - az * Math.sin(an)) * st; z += (ax * Math.sin(an) + az * Math.cos(an)) * st; pt.push([x, z]); } return pt;
}
const SIDES = 7, LEV = [1, .8, .42, 0];
function blockGeo() {
  const P: number[] = [], N: number[] = [], v = (i: number, l: number) => { const a = (i % SIDES) / SIDES * Math.PI * 2; P.push(Math.cos(a), LEV[l], Math.sin(a)); N.push(i % SIDES, l, 0); }, c = (l: number) => { P.push(0, LEV[l], 0); N.push(99, l, 0); };
  for (let i = 0; i < SIDES; i++) { c(0); v(i + 1, 0); v(i, 0); for (let l = 0; l < 3; l++) { v(i, l); v(i + 1, l); v(i + 1, l + 1); v(i, l); v(i + 1, l + 1); v(i, l + 1); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('c', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => +(i % 3 === 1)), 3)); return g;
}
// d0 位置,出生 | d1 朝向,倒的方向,倒多少,抬多高 | d2 半长,半宽,厚,种子 | d3 冲过头多少,-,-,-
const PARS = /* glsl */`\nattribute vec4 d0, d1, d2, d3; attribute vec3 c; uniform float uNow; float rh(float n) { return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }`;
const BODY = /* glsl */`float t = uNow - d0.w, sd = d2.w * 91.7, k = t < 0. ? 0. : 1. - exp(-t * 7.) * cos(t * 12.), hump = t < 0. ? 0. : d3.x * sin(min(t * 7.5, 3.1416)) * exp(-t * 1.2);
vec3 q = position; float edge = c.x < 50. ? 1. : 0., jr = .86 + .22 * rh(sd + c.x * 3.7), jl = c.y > .5 ? (rh(sd + c.x * 5.3 + c.y * 11.) - .5) * .13 - .035 * c.y : 0.; q.xz += vec2(-q.z, q.x) * (rh(sd + c.x * 1.9) - .5) * .62 * edge; q.xz *= mix(1., jr + jl, edge) * d2.xy; q.y = (q.y - 1.) * d2.z * (c.y > 2.5 ? .75 + .5 * rh(sd + c.x * 7.9) : 1.) + (c.y < .5 ? (rh(sd + c.x * 2.9) - .5) * .03 : 0.);
float cy = cos(d1.x), sy = sin(d1.x); q.xz = vec2(q.x * cy - q.z * sy, q.x * sy + q.z * cy); vec3 qr = q; vec2 e = vec2(cos(d1.y), sin(d1.y)); float th = d1.z * (k + hump * .35), ct = cos(th), st = sin(th), u = dot(q.xz, e); q.xz += e * (u * ct - q.y * st - u); q.y = u * st + q.y * ct;
vec3 transformed = d0.xyz + q + vec3(0., d1.w * k + hump * .55, 0.); if (t < 0.) transformed = vec3(0., -999., 0.);`;
export class Rift {
  private ring = new Ring(760, 16, 3); private mesh: THREE.Mesh; private u = { uNow: { value: 0 }, uMark: { value: null as THREE.Texture | null }, uMarkOn: { value: 0 } }; private used = 0; private v = new Float32Array(16); private looked = 0;
  constructor(private ctx: Ctx) {
    const g0 = blockGeo(), g = new THREE.InstancedBufferGeometry(); for (const [n, a] of Object.entries(g0.attributes)) g.setAttribute(n, a); this.ring.attrs(g, 'd'); g.instanceCount = 1;
    const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true; this.u.uMark.value = blank;
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8, flatShading: true }); m.name = 'spell-rift'; m.customProgramCacheKey = () => 'spell-rift';
    m.onBeforeCompile = s => { patchStandard(s as never); Object.assign(s.uniforms, this.u); s.uniforms.tAlb = U.tAlb;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vRs, vLs; varying float vSd; ${PARS}`).replace('#include <begin_vertex>', `${BODY} vRs = d0.xyz + qr; vLs = vec3(atan(position.z, position.x) * (d2.x + d2.y) * .5, (1. - position.y) * d2.z, c.y); vSd = d2.w;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRs, vLs; varying float vSd; precision highp sampler2DArray; uniform sampler2DArray tAlb; uniform sampler2D uMark; uniform float uMarkOn; float rRo; float rn(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)), dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + 1., vec2(127.1, 311.7)))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 as = texture(tAlb, vec3(vRs.xz / 2.5, 13.)).rgb; float f = rn(vRs.xz * 2.3) * .6 + rn(vRs.xz * 6.1) * .4, top = step(vLs.z, .0001), d = vLs.y;
  vec3 br = texture(tAlb, vec3(vec2(vLs.x, d) * .7 + vSd * 7., 2.)).rgb, so = texture(tAlb, vec3(vec2(vLs.x, d) * .55 + vSd * 3., 30.)).rgb; float w = (rn(vec2(vLs.x * 5., vSd * 40.)) - .5) * .06;
  vec3 side = mix(as * .42, br * vec3(.50, .46, .41), smoothstep(.09, .115, d + w)); side = mix(side, so * vec3(.62, .52, .42), smoothstep(.27, .33, d + w * 1.6)); side *= .55 + .75 * rn(vec2(vLs.x * 14., d * 17.) + vSd * 9.);
  vec3 face = as * .5 * (.75 + .5 * f); rRo = .17 + .24 * rn(vRs.xz * 1.7);
  if (uMarkOn > .5 && top > .5) { vec3 mk = (texture2D(uMark, vRs.xz / 240. + .5).rgb - .5) * .8; float wear = smoothstep(.62, .40, rn(vRs.xz * 7.) * .5 + f * .5), ye = smoothstep(-.012, .012, mk.g), pt = max(smoothstep(-.012, .012, mk.r), ye) * mix(.35, 1., wear); face = mix(face, mix(vec3(.52, .52, .50), vec3(.48, .27, .05), ye), pt); rRo = mix(rRo, .34, pt); }
  float dirt = smoothstep(.58, .80, rn(vRs.xz * 1.1 + vSd * 5.) * .6 + f * .4); face = mix(face, so * .5, dirt * .8); rRo = mix(rRo, .9, dirt); // 翻起来时泼上去的土
  diffuseColor.rgb = mix(side, face, top); rRo = mix(.93, rRo, top); }`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rRo;'); };
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'spell.rift'; this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.visible = false; this.mesh.layers.set(2); this.mesh.userData.reflect = false;
    for (const [k, M] of [['customDepthMaterial', THREE.MeshDepthMaterial], ['customDistanceMaterial', THREE.MeshDistanceMaterial]] as const) { const q = new M(); q.onBeforeCompile = s => { s.uniforms.uNow = this.u.uNow; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${PARS}`).replace('#include <begin_vertex>', BODY + ' vec3 qr0 = qr;'); }; q.customProgramCacheKey = () => 'spell-rift-' + k; this.mesh[k] = q; }
    ctx.render.scene.add(this.mesh); addRise(ctx, this.slabs); ctx.bus.on('rewind', e => { if (!e.active) this.ring.purge(ctx.time.now); }); ctx.bus.on('reset', () => this.ring.purge(-1e8));
  }
  readonly slabs: Slabs = new Slabs(this.ring.arr, 760, () => this.ctx.time.now);
  private put(x: number, y: number, z: number, birth: number, yaw: number, lean: number, tilt: number, lift: number, a: number, b: number, h: number, seed: number, over: number) { this.v.set([x, y, z, 0, yaw, lean, tilt, lift, a, b, h, seed, over, 0, 0, 0]); this.slabs.set(this.ring.push(this.v, birth, birth + 1e6, this.ctx.time.now), this.v); if (this.used < this.ring.n) { this.used++; (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.used; } }
  /** 第 i 段路两侧的石块。w 裂口半宽，k 力度 */
  heave(pt: [number, number][], i: number, birth: number, w: number, k: number, ground: (x: number, z: number) => number) {
    this.slabs.off = true; try { this.lift(pt, i, birth, w, k, ground); } finally { this.slabs.off = false; } // 摆新的时候不算旧的，不然连着裂几次会越摞越高
  }
  private lift(pt: [number, number][], i: number, birth: number, w: number, k: number, ground: (x: number, z: number) => number) {
    const R = this.ctx.rand, p = pt[i], n = pt[Math.min(pt.length - 1, i + 1)], o = pt[Math.max(0, i - 1)], al = Math.atan2(n[1] - o[1], n[0] - o[0]), end = Math.min(1, (pt.length - 1 - i) / 6, (i + 1.5) / 3), hi = Math.sin(i * .37 + pt[0][0]) > 0 ? 1 : -1;
    for (const s of [-1, 1]) {
      const nx = -Math.sin(al) * s, nz = Math.cos(al) * s, G = (d: number, sh: number): V3 => { const x = p[0] + nx * d + Math.cos(al) * sh, z = p[1] + nz * d + Math.sin(al) * sh; return [x, ground(x, z), z]; };
      if (R() < .86 * end + .05) { const a = .55 + .45 * R(), b = .42 + .42 * R(), stand = R() < .13, h = .32 + .24 * R(), tilt = (stand ? .95 + .4 * R() : (s === hi ? .30 : .12) + .34 * R()) * (.6 + .4 * end) * k, lift = (stand ? .10 : (s === hi ? .30 : .06) + .30 * R()) * end * k, c = G(w + b * (stand ? .5 : .92), (R() - .5) * .5);
        this.put(c[0], c[1], c[2], birth + R() * .05, al + (R() - .5) * .5, Math.atan2(-nz, -nx), tilt, lift + Math.sin(tilt) * b * .35, a, b, h, R(), (.5 + .7 * R()) * k); }
      for (let j = 0; j < 2; j++) if (R() < .6 * end) { const r = .10 + .22 * R() ** 2, c = G(w * .7 + .5 + 2.2 * R() ** 1.5, (R() - .5) * 1.2); this.put(c[0], c[1], c[2], birth + .04 + R() * .12, R() * 6.28, R() * 6.28, (R() - .5) * 1.4, r * (.5 + .7 * R()), r * (.8 + .6 * R()), r, r * (.8 + .7 * R()), R(), 1.2 + 1.6 * R()); }
    }
  }
  update() {
    const now = this.ctx.time.now; this.u.uNow.value = now; this.mesh.visible = this.ring.live(now) || this.ctx.time.frame < 5; if (this.u.uMarkOn.value || this.looked > 300) return; this.looked++;
    // 斑马线要接着翻起来的面：从路面材质编译好的那份里拿标线贴图，只读
    const P = this.ctx.render.renderer.properties as unknown as { get(m: unknown): { uniforms?: Record<string, { value: THREE.Texture }> } }; this.ctx.render.scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m?.name === 'ground' && !this.u.uMarkOn.value) { const t = P.get(m).uniforms?.uMark?.value; if (t) { this.u.uMark.value = t; this.u.uMarkOn.value = 1; } } });
  }
}
