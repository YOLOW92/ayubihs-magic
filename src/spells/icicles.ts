// 冰柱：寒潮扫过后，从招牌、空调、雨棚、楼梯平台的下沿往下长。位置由楼的构件表算出来（不打射线），一次写入，按 now 长；
// 挂着它的构件没了、或者旁边炸了，就掉下来。掉落时刻记在数据里，倒回那之前又挂着。
import * as THREE from 'three';
import type { BuildingAsset, Ctx, V3 } from '../core/contracts';
import { placedList } from '../city';
import { patchStandard } from '../render';

const N = 1400, S = 8, FULL = 2.6;
interface Edge { id: number; local: V3; /** 世界坐标：一条下沿的两头 */ a: V3; b: V3 }
interface Bunch { id: number; local: V3; from: number; n: number; p: V3; birth: number; dead: number }
const HANG = /^(ac|awning|fascia|sode|sign|duct|land|flight|led|lantern|canopy|eave|balcony|visor|hood)/;
export class Icicles {
  readonly mesh: THREE.Mesh; private a = new Float32Array(N * S); private buf: THREE.InstancedInterleavedBuffer; private head = 0; private bunches: Bunch[] = []; private edges: Edge[] | null = null; /** 外墙上的玻璃，世界坐标 */ private glass: { id: number; local: V3; p: V3 }[] = []; private look = 0; private u = { uNow: { value: 0 } }; private last = -1e9; private d: THREE.InstancedBufferAttribute; private dead = new Float32Array(N).fill(1e9);
  constructor(private ctx: Ctx) {
    const P: number[] = [], K = 6, ys = [0, .22, .5, .78, 1], rs = [1, .80, .55, .27, .03]; for (let j = 0; j < 4; j++) for (let i = 0; i < K; i++) { const q = (k: number, l: number) => { const an = k / K * 6.2832 + l * .25; P.push(Math.cos(an) * rs[l], -ys[l], Math.sin(an) * rs[l]); }; q(i, j); q(i + 1, j); q(i + 1, j + 1); q(i, j); q(i + 1, j + 1); q(i, j + 1); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); for (let i = 0; i < N; i++) this.a[i * S + 3] = 1e9;
    this.buf = new THREE.InstancedInterleavedBuffer(this.a, S, 1); this.buf.setUsage(THREE.DynamicDrawUsage); g.setAttribute('e0', new THREE.InterleavedBufferAttribute(this.buf, 4, 0)); g.setAttribute('e1', new THREE.InterleavedBufferAttribute(this.buf, 4, 4)); this.d = new THREE.InstancedBufferAttribute(this.dead, 1); this.d.setUsage(THREE.DynamicDrawUsage); g.setAttribute('e2', this.d); g.instanceCount = N;
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .13, metalness: 0, emissive: 0x9fb8d0, emissiveIntensity: .30 }); m.name = 'spell.icicle'; m.onBeforeCompile = s => { patchStandard(s as never); s.uniforms.uNow = this.u.uNow; // e0 根部,出生 | e1 长,粗,种子,歪 | e2 掉落时刻
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 e0, e1; attribute float e2; uniform float uNow; varying vec2 vG;').replace('#include <begin_vertex>', `float t = uNow - e0.w, k = t < 0. ? 0. : clamp(t / ${FULL.toFixed(1)}, 0., 1.), dd = max(uNow - e2 - e1.z * .18, 0.); k = k * (2. - k); if (dd > .95) k = 0.;
vec3 transformed = e0.xyz + vec3(position.x * e1.y * sqrt(k) + position.y * position.y * e1.w * k, position.y * e1.x * k, position.z * e1.y * sqrt(k)) + vec3(0., -4.9 * dd * dd, 0.); transformed.x += sin(position.y * 21. + e1.z * 40.) * e1.y * .16; if (k <= 0.) transformed = vec3(0., -999., 0.); vG = vec2(-position.y, e1.z);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(vec3(.80, .86, .91), vec3(.42, .56, .66), smoothstep(.0, .7, vG.x)) * (.85 + .3 * vG.y);'); };
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'spell.icicles'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.layers.set(2); this.mesh.userData.reflect = false; ctx.render.scene.add(this.mesh);
    ctx.bus.on('reset', () => { this.bunches.length = 0; for (let i = 0; i < N; i++) { this.a[i * S + 3] = 1e9; this.dead[i] = 1e9; } this.buf.clearUpdateRanges(); this.buf.needsUpdate = this.d.needsUpdate = true; this.last = -1e9; });
    ctx.bus.on('rewind', e => { if (e.active) return; const n = ctx.time.now; for (let i = this.bunches.length - 1; i >= 0; i--) { const b = this.bunches[i]; if (b.birth > n) { this.bunches.splice(i, 1); for (let k = 0; k < b.n; k++) this.a[((b.from + k) % N) * S + 3] = 1e9; this.buf.clearUpdateRanges(); this.buf.needsUpdate = true; } else if (b.dead > n && b.dead < 1e8) this.kill(b, 1e9); } });
    ctx.bus.on('explosion', e => { if (!ctx.time.rewinding) for (const b of this.bunches) if (b.dead > 1e8 && Math.hypot(b.p[0] - e.pos[0], b.p[1] - e.pos[1], b.p[2] - e.pos[2]) < e.radius * 2.6) this.kill(b, ctx.time.now + .02); });
  }
  private kill(b: Bunch, t: number) { b.dead = t; for (let k = 0; k < b.n; k++) this.dead[(b.from + k) % N] = t; this.d.needsUpdate = true; }
  /** 全城能挂冰的下沿，第一次用时（加载画面后面）算一遍 */
  private scan() {
    const out: Edge[] = [], m = new THREE.Matrix4(), pm = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), w = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (const p of placedList()) { const A = p.asset as BuildingAsset; if (!A?.pieces || !A.pieces.some(x => x.anchored) || !this.ctx.destruction.bodyPose?.(p.id, v, q)) continue; m.compose(v, q, one);
      for (const x of A.pieces) { if (x.floor >= 100) continue; if (A.protos[x.p]?.kind === 'glass' && x.t[1] < 30) { w.set(...x.t).applyMatrix4(m); this.glass.push({ id: p.id, local: x.t, p: [w.x, w.y, w.z] }); continue; } if (!HANG.test(x.p)) continue; const h = A.protos[x.p]?.half; if (!h || h[1] < .05 || Math.max(h[0], h[2]) < .15 || Math.min(h[0], h[2]) < .05 || x.t[1] - h[1] < 1.7) continue;
        pm.compose(v.set(...x.t), q.set(...(x.q ?? [0, 0, 0, 1])), one).premultiply(m); const c = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([i, k]) => { w.set(i * h[0] * .96, -h[1] + .01, k * h[2] * .9).applyMatrix4(pm); return [w.x, w.y, w.z] as V3; }); if (Math.abs(c[0][1] - c[2][1]) > .4) continue; for (let e = 0; e < 4; e++) { const a = c[e], b = c[(e + 1) % 4]; if (Math.hypot(a[0] - b[0], a[2] - b[2]) > .2) out.push({ id: p.id, local: x.t, a, b }); } } }
    return out;
  }
  /** p 周围 r 米里还在原位的玻璃，挑 n 块（按种子） */
  panes(p: V3, r: number, n: number, seed: number) { this.edges ??= this.scan(); const c = this.glass.filter(g => Math.hypot(g.p[0] - p[0], g.p[1] - p[1], g.p[2] - p[2]) < r && this.ctx.destruction.standing?.(g.id, g.local) !== false), o: V3[] = []; for (let i = 0; i < n && c.length; i++) o.push(c.splice(Math.floor(((i * .618 + seed) % 1) * c.length), 1)[0].p); return o; }
  warm() { this.edges ??= this.scan(); return this.edges.length; }
  /** p 为中心 r 米内的下沿长冰。at(离中心多远) 给出霜前沿到那儿的时刻 */
  grow(p: V3, r: number, at: (d: number) => number, most: number) {
    this.edges ??= this.scan(); const R = this.ctx.rand; let left = most; const near = this.edges.map(e => ({ e, d: Math.hypot((e.a[0] + e.b[0]) / 2 - p[0], ((e.a[1] + e.b[1]) / 2 - p[1]) * .8, (e.a[2] + e.b[2]) / 2 - p[2]) })).filter(x => x.d < r).sort((a, b) => a.d - b.d);
    for (const { e, d } of near) { if (left < 4) break; if (this.bunches.some(b => b.dead > 1e8 && b.p[0] === e.a[0] && b.p[1] === e.a[1] && b.p[2] === e.a[2])) continue;
      const L = Math.hypot(e.a[0] - e.b[0], e.a[2] - e.b[2]), n = Math.min(left, Math.max(2, Math.round(L * (6 + 4 * R())))), t0 = at(d), from = this.head, k0 = (1 - .55 * d / r); left -= n;
      for (let k = 0; k < n; k++) { const i = this.head, o = i * S, u = (k + R() * .9) / n, big = R() ** 2.2 * k0; this.head = (this.head + 1) % N; this.a[o] = e.a[0] + (e.b[0] - e.a[0]) * u; this.a[o + 1] = e.a[1] + (e.b[1] - e.a[1]) * u; this.a[o + 2] = e.a[2] + (e.b[2] - e.a[2]) * u; this.a[o + 3] = t0 + R() * .5; this.a[o + 4] = .07 + .55 * big; this.a[o + 5] = .013 + .030 * big + .007 * R(); this.a[o + 6] = R(); this.a[o + 7] = (R() - .5) * .05; this.dead[i] = 1e9; }
      const c = this.head; this.bunches = this.bunches.filter(b => { const q = (from - b.from + N) % N, w = (c - from + N) % N; return !(q < b.n || (b.from - from + N) % N < w); }); this.bunches.push({ id: e.id, local: e.local, from, n, p: e.a, birth: t0, dead: 1e9 }); }
    this.buf.clearUpdateRanges(); this.buf.needsUpdate = this.d.needsUpdate = true; this.last = Math.max(this.last, this.ctx.time.now + 1e6);
  }
  update() {
    const n = this.ctx.time.now, B = this.bunches; this.u.uNow.value = n; this.mesh.visible = B.length > 0 && n > B[0].birth - 1; if (this.ctx.time.rewinding || !B.length) return;
    // 每帧看几组：挂着它的构件还在不在
    for (let k = 0; k < 6; k++) { const b = B[this.look = (this.look + 1) % B.length]; if (b.dead > 1e8 && n > b.birth && this.ctx.destruction.standing?.(b.id, b.local) === false) { this.kill(b, n); if (k < 2) this.ctx.fx.spawn('glassBurst', { pos: [...b.p], radius: .4, intensity: .3, vel: [0, -1, 0] }); } }
  }
}
