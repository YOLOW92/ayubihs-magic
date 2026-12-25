// 路口的一群鸽子：停着点头，响动按声音到的时刻惊飞，绕一圈飞远，一分钟后回来。一笔画，位置全按“惊飞了多久”算，倒流时自己落回去。
import * as THREE from 'three';
import { patchStandard } from '../../render';
import type { Ctx, V3 } from '../../core/contracts';
import type { Shared } from './types';

const N = 16, BACK = 62;
export class Flock {
  readonly mesh: THREE.Mesh; private home: V3 | null = null; private starts: { t: number; made: number }[] = []; private tries = 0; readonly u = { uGo: { value: -1e4 }, uDir: { value: new THREE.Vector4() } };
  constructor(S: Shared, private ctx: Ctx) {
    // 身体朝 +z。w：0 身体，±1 翅膀（x 是离身子多远 0..1），2 尾巴
    const P: number[] = [], W: number[] = [], t = (w: number, ...v: number[]) => { P.push(...v); W.push(w, w, w); }, ring = [[0, .052], [.75, .03], [1, -.03], [0, -.058], [-1, -.03], [-.75, .03]], nose = [0, .045, .165], butt = [0, .015, -.12];
    for (let i = 0; i < 6; i++) { const a = ring[i], b = ring[(i + 1) % 6], ax = a[0] * .05, bx = b[0] * .05; t(0, ax, a[1], .03, bx, b[1], .03, nose[0], nose[1], nose[2] - .06); t(0, bx, b[1], .03, ax, a[1], .03, butt[0], butt[1], butt[2]); }
    for (const [cx, cy, cz, r] of [[0, .062, .125, .026]]) for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, b = a + Math.PI / 2; t(0, cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz, cx + Math.cos(b) * r, cy + Math.sin(b) * r, cz, 0, cy - .006, cz + .055); t(0, cx + Math.cos(b) * r, cy + Math.sin(b) * r, cz, cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz, 0, .02, cz - .07); }
    t(2, -.02, .012, -.10, .02, .012, -.10, .045, .0, -.20); t(2, -.02, .012, -.10, .045, 0, -.20, -.045, 0, -.20);
    for (const s of [1, -1]) { t(s, 0, .035, .06, .5, .035, .075, 0, .035, -.05); t(s, .5, .035, .075, .5, .035, -.06, 0, .035, -.05); t(s, .5, .035, .075, 1, .035, -.04, .5, .035, -.06); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('w', new THREE.Float32BufferAttribute(W, 1)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => +(i % 3 === 1)), 3)); const p = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); g.setAttribute('p0', p); g.instanceCount = N;
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .7, metalness: 0, flatShading: true, side: THREE.DoubleSide }); m.name = 'fx2-flock'; m.customProgramCacheKey = () => m.name;
    m.onBeforeCompile = s => { patchStandard(s as never); Object.assign(s.uniforms, { uNow: S.u.uNow }, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 p0; attribute float w; uniform float uNow, uGo; uniform vec4 uDir; varying vec4 vF; float hf(float n) { return fract(sin(n) * 43758.5453); }
/** 惊飞 a 秒时在哪儿。先各自蹿起来，再并进一群绕路口半圈，往楼后面飞远；${BACK - 16} 秒起往回飞 */
vec3 fly(float a, float sd, vec3 h) { a -= .55 * hf(sd * 3.1); if (a <= 0.) return h; float w = 11.5 / 15., b = a - .5 * hf(sd * 7.7), q = uDir.w + w * b, far = 125. * smoothstep(7., 19., b) * (1. - smoothstep(${BACK - 18}., ${BACK - 5}., b)); vec3 o = (vec3(hf(sd * 5.3), hf(sd * 9.1), hf(sd * 11.9)) - .5) * vec3(5.5, 3.2, 5.5);
  vec3 f = uDir.xyz + vec3(cos(q) * 15., 13. + 7. * smoothstep(1., 9., b) + 9. * smoothstep(6., 14., b) * (1. - smoothstep(${BACK - 20}., ${BACK - 6}., b)), sin(q) * 15.) + o + vec3(sin(b * 1.9 + sd * 30.), .6 * sin(b * 2.7 + sd * 50.), cos(b * 1.7 + sd * 70.)) * .5; f.xz += vec2(cos(uDir.w + 2.2), sin(uDir.w + 2.2)) * far;
  float up = smoothstep(0., 2.8, a), dn = smoothstep(${BACK - 5}., ${BACK}. - 1.5 * hf(sd * 4.7), a); vec3 s = h + (f - h) * vec3(up, 1. - pow(1. - up, 1.8), up); return mix(s, h, dn); }`)
        .replace('#include <begin_vertex>', `float a = uNow - uGo, sd = p0.w, lift = .55 * hf(sd * 3.1); vec3 q = position, pos = fly(a, sd, p0.xyz), prv = fly(a - .05, sd, p0.xyz), v = (pos - prv) / .05; float sp = length(v); bool air = a > lift && a < ${BACK}. && sp > .15; float yaw = sd * 6.283 + (air ? 0. : .5 * floor(uNow * .23 + sd * 9.)), pk = air ? 0. : smoothstep(.75, .8, fract(uNow * .31 + sd * 7.)) * (.5 + .5 * sin(uNow * 14. + sd * 40.));
if (w == 1. || w == -1.) { if (air) { float hz = mix(7.5, 5.2, smoothstep(1., 4., a)), ph = a * hz * 6.283 + sd * 40., gl = smoothstep(.2, .7, sin(a * .9 + sd * 20.)) * smoothstep(4., 7., a), f = mix(sin(ph) * mix(1.15, .7, smoothstep(1., 4., a)), .18, gl), f2 = f + (1. - gl) * .5 * cos(ph) * step(.6, position.x); q = vec3(w * (.03 + .33 * position.x * cos(f)), .035 + .33 * position.x * sin(mix(f, f2, position.x)), position.z); } else q = vec3(w * (.048 + .012 * position.x), .042 - .03 * position.x, position.z * .4 - .13 * position.x); }
else if (!air && position.z > .09) { q.yz += vec2(-.10, .035) * pk + vec2(.03, -.02); }
mat3 R; if (air) { vec3 z = normalize(v + vec3(0., 1e-3, 0.)), x = normalize(cross(vec3(0., 1., 0.), z)), y = cross(z, x); vec3 ac = (pos - 2. * prv + fly(a - .1, sd, p0.xyz)) / .0025; float bk = clamp(dot(ac, x) / 14., -.9, .9); y = normalize(y + x * bk); x = cross(y, z); R = mat3(x, y, z); } else { float c = cos(yaw), s = sin(yaw); R = mat3(c, 0., -s, 0., 1., 0., s, 0., c); q.y += .10; }
vec3 transformed = pos + R * q; vF = vec4(position, w); if (distance(pos, cameraPosition) > 190.) transformed = vec3(0., -999., 0.);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vF;').replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 k = vec3(.17, .185, .215); if (abs(vF.w) == 1.) k = mix(vec3(.24, .255, .285), vec3(.05, .05, .06), max(smoothstep(.72, .8, vF.x), step(vF.z, -.02) * step(-.04, vF.z))); else if (vF.w > 1.5) k = mix(vec3(.2, .21, .24), vec3(.04), smoothstep(-.17, -.18, vF.z)); else if (vF.z > .05) k = mix(vec3(.05, .11, .09), vec3(.10, .05, .12), smoothstep(.05, .1, vF.y)); diffuseColor.rgb = k; }`); };
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'fx2.flock'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.layers.set(2); this.mesh.userData.reflect = false; this.mesh.receiveShadow = true;
  }
  /** 找一块人行道让它们停：十六只脚下都是平的、头上没东西。物理载好以后才问得到，一次试一处 */
  private settle() {
    if (this.tries > 90) return; const k = this.tries++, D = this.ctx.destruction, a = k * 2.4, d = 13 + (k % 9) * 2.2, cx = Math.cos(a) * d, cz = Math.sin(a) * d, at = (this.mesh.geometry as THREE.InstancedBufferGeometry).getAttribute('p0') as THREE.InstancedBufferAttribute, O = new THREE.Vector3(), V = new THREE.Vector3(0, -1, 0), y0 = D.groundHeight(cx, cz); if (!(y0 > .1 && y0 < .3)) return;
    for (let i = 0; i < N; i++) { const b = i * 2.39996, r = .35 + 2.1 * Math.sqrt(i / N), x = cx + Math.cos(b) * r * 1.3, z = cz + Math.sin(b) * r; const h = D.raycast(O.set(x, 5, z), V, 6); if (!h || h.kind !== 'ground' || Math.abs(h.point.y - y0) > .05) return; at.setXYZW(i, x, h.point.y, z, (i * .618 + .13) % 1); }
    at.needsUpdate = true; this.home = [cx, y0, cz]; this.u.uDir.value.set(0, 0, 0, Math.atan2(cz, cx) + .5);
  }
  /** 响动。声音按每秒 340 米走到 */
  scare(p: V3, reach: number) { const h = this.home, now = this.ctx.time.now; if (!h) return; const d = Math.hypot(p[0] - h[0], p[1] - h[1], p[2] - h[2]); if (d > reach) return; const t = now + d / 340 + .12, l = this.starts[this.starts.length - 1]; if (l && t < l.t + BACK) return; this.starts.push({ t, made: now }); if (this.starts.length > 40) this.starts.shift(); }
  cut(now: number) { while (this.starts.length && this.starts[this.starts.length - 1].made > now) this.starts.pop(); }
  late(now: number, rewinding: boolean) {
    if (!this.home) { if (this.ctx.time.frame % 5 === 0 && !rewinding) this.settle(); this.mesh.visible = false; return; }
    let g = -1e4; for (let i = this.starts.length - 1; i >= 0; i--) if (this.starts[i].t <= now) { g = this.starts[i].t; break; } this.u.uGo.value = g; const c = this.ctx.render.camera.position, h = this.home; this.mesh.visible = now - g < BACK || (c.x - h[0]) ** 2 + (c.z - h[2]) ** 2 < 4900;
    const P = this.ctx.player?.pos; if (P && !rewinding && (P.x - h[0]) ** 2 + (P.z - h[2]) ** 2 < 14) this.scare([P.x, P.y, P.z], 9);
  }
  get at() { return this.home; }
}
