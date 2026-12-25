// 纸、传单、落叶、烧着的纸：轻东西的下落是左右摆着飘或者翻着滑（按种子二选一），到地躺平。用城市的受光，不自己算灯。
// 另有一套绕着龙卷走的固定实例，见 storm.ts。
import * as THREE from 'three';
import { patchStandard } from '../../render';
import type { V3 } from '../../core/contracts';
import type { Shared } from './types';
import { BLACKBODY, FLIGHT, Pool, land } from './sparks';
import { STORM } from './storm';

export const enum Lit { Sheet = 0, Flyer = 1, Leaf = 2, Burnt = 3, Chip = 4 }
/** 半长（米）、宽比、落得多快（米每秒） */
const KIND: [number, number, number][] = [[.1485, .707, 1.25], [.105, .705, 1.45], [.045, .62, .95], [.07, .8, .75], [.05, .8, 9]];

export class Litter {
  readonly pool: Pool; readonly mesh: THREE.Mesh; readonly orbit: THREE.Mesh; private seed = 29; readonly mat: THREE.MeshStandardMaterial;
  constructor(S: Shared, n: number, orbit: THREE.InstancedInterleavedBuffer, orbits: number, storm: Record<string, THREE.IUniform>, private ground: (x: number, z: number) => number) {
    this.pool = new Pool(n); const P: number[] = [], N = 4; for (let i = 0; i < N; i++) for (let j = 0; j < 2; j++) { const x0 = i / N * 2 - 1, x1 = x0 + 2 / N, z0 = j - 1, z1 = j; P.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0); }
    const geo = (attrs: (g: THREE.BufferGeometry) => void, count: number) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => +(i % 3 === 1)), 3)); attrs(g); g.instanceCount = count; return g; };
    const m = this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8, metalness: 0, flatShading: true, side: THREE.DoubleSide }); m.name = 'fx2-litter'; m.customProgramCacheKey = () => m.name;
    m.onBeforeCompile = s => { patchStandard(s as never); Object.assign(s.uniforms, { uNow: S.u.uNow }, storm);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 b0, b1, b2, b3, b4; uniform float uNow; flat varying vec4 vB; varying vec2 vL; ${FLIGHT}${STORM}
mat3 spin(vec3 a, float t) { float c = cos(t), s = sin(t), i = 1. - c; return mat3(c + a.x*a.x*i, a.x*a.y*i + a.z*s, a.x*a.z*i - a.y*s, a.x*a.y*i - a.z*s, c + a.y*a.y*i, a.y*a.z*i + a.x*s, a.x*a.z*i + a.y*s, a.y*a.z*i - a.x*s, c + a.z*a.z*i); }`)
        .replace('#include <begin_vertex>', `float ty = b2.x, sd = b2.z, sz = b2.y, vis = 1.; bool orb = b4.w > .5; float t = orb ? stormAge(b4.w) : uNow - b0.w; vec3 transformed = vec3(0., -9999., 0.); vB = vec4(ty, sd, 0., 0.); vL = position.xz; vec3 p, w = vec3(0.); mat3 M;
bool on = orb ? stormOn(b4.w, b4.z) : t >= 0. && t <= b1.w; if (on) {
  float asp = ty < .5 ? .707 : ty < 1.5 ? .705 : ty < 2.5 ? .62 : .8, om = 5. + 4.5 * h1(sd * 4.1), ph = sd * 40., yaw = sd * 61.; vec3 f = vec3(position.x, 0., position.z * asp);
  if (ty > 1.5 && ty < 2.5) { f.z *= sqrt(max(0., 1. - pow(abs(position.x), 1.7))) + .04; f.y = -.35 * f.z * f.z + .25 * position.x * position.x * (h1(sd * 7.) - .3); } // 叶：两头尖，微卷
  else if (ty > 3.5) { f.xz *= vec2(.5 + h1(sd * 3.), .5 + h1(sd * 5.)); f.y = .16 * position.x * position.z; }
  else f.y = (.10 + .22 * h1(sd * 9.)) * sin(position.x * 2.1 + t * (orb ? 9. : 5.) + ph) + .10 * position.x * position.z * (h1(sd * 11.) - .5);
  if (orb) { p = stormAt(0., b1, b2, b4, vis); vis *= clamp(distance(p, cameraPosition) / 12., 1., 2.6); /* 远处一片顶几片，不然只剩一两个像素 */ M = spin(normalize(vec3(h1(sd * 1.7) - .5, h1(sd * 2.9) - .5, h1(sd * 3.3) - .5) + 1e-3), sd * 40. + t * (5. + 9. * h1(sd * 8.3))); }
  else { float air = min(t, b2.w); p = flight(air, b0, b1, b3, b4); bool tumble = h1(sd * 2.3) < .38 && ty < 3.5; vec2 h = vec2(cos(yaw), sin(yaw)); float g = smoothstep(0., .7, air) * smoothstep(b2.w, b2.w - .35, t), A = ty > 3.5 ? 0. : .34 * (.6 + .8 * h1(sd * 6.7)) * (sz / .15 * .6 + .4);
    // 摆着飘：横移最快时最平，两头翘起来；翻着滑：一直转，顺一个方向溜
    float a = tumble ? air * (6. + 5. * h1(sd * 8.3)) : cos(air * om * .75 + ph) * .85; p.xz += tumble ? h * air * .55 * g : h * sin(air * om * .75 + ph) * A * g; p.y += tumble ? 0. : abs(sin(air * om * .75 + ph)) * A * .22 * g;
    float lie = smoothstep(b2.w - .06, b2.w + .02, t); mat3 Y = spin(vec3(0., 1., 0.), yaw + air * (h1(sd * 5.1) - .5) * 2.), Z = spin(vec3(0., 0., 1.), ty > 3.5 ? air * (9. + 12. * h1(sd * 8.3)) : a); M = lie > .5 ? Y : Y * Z; if (t > b2.w) { f.y *= .22; p.y += .008 + sz * .03; } vis = smoothstep(b1.w, b1.w * .93, t); }
  transformed = p + M * f * sz * vis; vB.z = ty > 2.5 && ty < 3.5 ? t / b1.w * 4. : 0.; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
flat varying vec4 vB; varying vec2 vL; float hb(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float nb(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hb(i), hb(i + vec2(1., 0.)), f.x), mix(hb(i + vec2(0., 1.)), hb(i + 1.), f.x), f.y); } float char0; ${BLACKBODY}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{ float r = fract(vB.y * 17.31), g = fract(vB.y * 91.7); vec2 q = vL; vec3 k; char0 = 0.;
  if (vB.x < .5) { k = vec3(.66, .65, .61); float ln = step(.45, fract(q.x * 13.)) * step(abs(q.y), .74) * step(abs(q.x), .84) * step(.25, hb(vec2(floor(q.x * 13.), vB.y * 50.) ) + .4 - abs(q.y) * .3); k *= 1. - .42 * ln * (gl_FrontFacing ? 1. : .12); } // 一行行的字
  else if (vB.x < 1.5) { vec3 a = r < .3 ? vec3(.56, .10, .07) : r < .55 ? vec3(.08, .20, .42) : r < .8 ? vec3(.62, .46, .06) : vec3(.10, .34, .20); k = gl_FrontFacing ? mix(a, vec3(.66), step(.1, q.x) * step(abs(q.y), .8) * step(q.x, .82) * .85 + step(abs(q.x + .55), .13) * step(abs(q.y), .7) * .8) : vec3(.62, .61, .58); }
  else if (vB.x < 2.5) { k = r < .55 ? mix(vec3(.40, .27, .045), vec3(.30, .14, .035), g) : mix(vec3(.10, .15, .035), vec3(.22, .21, .05), g); k *= .75 + .5 * abs(q.x) - .35 * smoothstep(.05, .0, abs(q.y)); }
  else if (vB.x < 3.5) { float n = nb(q * 3. + vB.y * 90.) * .6 + nb(q * 8. + vB.y * 50.) * .4, e = min(1. - abs(q.x), 1. - abs(q.y)), x = e * .9 + n * .75 - vB.z * .62; if (x < .12) discard; char0 = smoothstep(.34, .13, x) * smoothstep(3.4, 2., vB.z); k = mix(vec3(.022, .02, .018), vec3(.50, .47, .40), smoothstep(.30, .62, x)); } // 从边上往里烧：红边、焦黑、还没烧到的纸
  else k = mix(vec3(.30, .28, .25), vec3(.42, .40, .37), r); diffuseColor.rgb = k; }`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (char0 > 0.) totalEmissiveRadiance += bb(1250. + 320. * char0) * char0 * (.7 + .6 * nb(vL * 9. + vB.z * 6.)) * 22.;'); };
    const mesh = (g: THREE.BufferGeometry, name: string) => { const o = new THREE.Mesh(g, m); o.name = name; o.frustumCulled = false; o.visible = false; o.receiveShadow = true; o.layers.set(2); o.userData.reflect = false; return o; };
    this.mesh = mesh(geo(g => this.pool.attrs(g), n), 'fx2.litter'); this.orbit = mesh(geo(g => { for (let i = 0; i < 5; i++) g.setAttribute('b' + i, new THREE.InterleavedBufferAttribute(orbit, 4, i * 4)); }, orbits), 'fx2.litter.orbit');
  }
  add(kind: Lit, p: V3, v: V3, life: number, wind: V3, birth: number, gy: number, created: number, scale = 1) {
    this.seed = this.seed * 16807 % 2147483647; const sd = this.seed / 2147483647, K = KIND[kind], k = kind === Lit.Chip ? .4 : 1.5, vt = K[2] * (.8 + .45 * sd), g = kind === Lit.Chip ? 9.8 : vt * k, h = land(p[0], Math.max(p[1], gy + .02), p[2], v[0], v[1], v[2], k, g, wind[0], wind[2], life, this.ground, gy);
    const a = this.pool.arr, o = this.pool.take(birth, birth + life, created); a[o] = p[0]; a[o + 1] = Math.max(p[1], gy + .02); a[o + 2] = p[2]; a[o + 4] = v[0]; a[o + 5] = v[1]; a[o + 6] = v[2]; a[o + 7] = life; a[o + 8] = kind; a[o + 9] = K[0] * scale * (.9 + .2 * sd); a[o + 10] = sd; a[o + 11] = h.t; a[o + 12] = k; a[o + 13] = g; a[o + 14] = 0; a[o + 15] = 0; a[o + 16] = wind[0]; a[o + 17] = wind[2]; a[o + 18] = a[o + 19] = 0;
  }
}
