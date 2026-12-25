// 细长件的画面：吊着断板的钢筋、断口垂下来的电线和软管。一笔画完，位置只由刚体现在的位姿和时刻决定，倒流自动成立。
import * as THREE from 'three';
import type { Ctx, V3 } from '../../core/contracts';
import { HIDDEN } from '../defs';
import { qrot } from '../sim/math';
import type { View } from '../view';

const TUBES = 128, SEG = 7, SIDE = 4, RING = SEG + 1, NV = RING * SIDE;
/** 层号：钢筋 12、橡胶 20 */ const REBAR = 12, RUBBER = 20;
const P = new Float64Array(7), Q = new Float64Array(3), A = new Float64Array(3), B = new Float64Array(3), C = new Float64Array((RING) * 3);
export interface Wire { /** 挂在哪一块上、块坐标里的位置 */ p: number; at: V3; len: number; amp: number; /** 摆动平面的方向 */ yaw: number; born: number; seed: number; /** 带电的隔一会儿打火 */ live: boolean; next: number; /** 线头上吊着一根日光灯架，一头还连着，一头耷拉着晃 */ lamp?: boolean }

export class Rods {
  private pos = new Float32Array(TUBES * NV * 3); private nor = new Int8Array(TUBES * NV * 4); private uv1 = new Float32Array(TUBES * NV * 2); private g = new THREE.BufferGeometry(); private mesh: THREE.Mesh; private n = 0; private sum = 0; private was = 0;
  /** 物理线程发来的钢筋，每根 12 个数（ruin/sim.ts 的 out） */ ropes: number[] = []; wires: Wire[] = [];
  constructor(private ctx: Ctx, private view: View) {
    const g = this.g, ix = new Uint16Array(TUBES * SEG * SIDE * 6), uv = new Float32Array(TUBES * NV * 2), col = new Uint8Array(TUBES * NV * 4); let k = 0; for (let t = 0; t < TUBES; t++) for (let s = 0; s < SEG; s++) for (let q = 0; q < SIDE; q++) { const a = t * NV + s * SIDE + q, b = t * NV + s * SIDE + (q + 1) % SIDE, c = a + SIDE, d = b + SIDE; ix.set([a, c, b, b, c, d], k); k += 6; }
    for (let v = 0; v < TUBES * NV; v++) { uv[v * 2] = (v % SIDE) * 0.01; uv[v * 2 + 1] = Math.floor((v % NV) / SIDE) * 0.06; col[v * 4] = 200; col[v * 4 + 1] = 120; col[v * 4 + 3] = 40; this.uv1[v * 2] = REBAR; this.uv1[v * 2 + 1] = 0.3; }
    const at = (name: string, a: THREE.BufferAttribute, dyn = true) => { if (dyn) a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); }; at('position', new THREE.BufferAttribute(this.pos, 3)); at('normal', new THREE.BufferAttribute(this.nor, 4, true)); at('uv', new THREE.BufferAttribute(uv, 2), false); at('uv1', new THREE.BufferAttribute(this.uv1, 2)); at('color', new THREE.BufferAttribute(col, 4, true), false); g.setIndex(new THREE.BufferAttribute(ix, 1)); g.setDrawRange(0, 6); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 400);
    const m = this.mesh = new THREE.Mesh(g, ctx.render.cityMaterial('opaque')); m.name = 'ruin-rods'; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; ctx.render.scene.add(m);
  }
  /** 一根弯管：中心线在 C 里。返回是否放得下 */
  private tube(r: number, layer: number, seed: number) {
    if (this.n >= TUBES) return; const o = this.n++ * NV; let ux = 0.3, uy = 0.1, uz = 0.9; for (let s = 0; s < RING; s++) {
      const a = Math.max(0, s - 1) * 3, b = Math.min(SEG, s + 1) * 3; let tx = C[b] - C[a], ty = C[b + 1] - C[a + 1], tz = C[b + 2] - C[a + 2]; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l; const d = ux * tx + uy * ty + uz * tz; ux -= d * tx; uy -= d * ty; uz -= d * tz; let m = Math.hypot(ux, uy, uz); if (m < 0.05) { ux = ty; uy = -tx; uz = 0.01; m = Math.hypot(ux, uy, uz) || 1; } ux /= m; uy /= m; uz /= m; const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
      for (let q = 0; q < SIDE; q++) { const c = q === 0 ? 1 : q === 2 ? -1 : 0, e = q === 1 ? 1 : q === 3 ? -1 : 0, nx = ux * c + vx * e, ny = uy * c + vy * e, nz = uz * c + vz * e, i = o + s * SIDE + q; this.pos[i * 3] = C[s * 3] + nx * r; this.pos[i * 3 + 1] = C[s * 3 + 1] + ny * r; this.pos[i * 3 + 2] = C[s * 3 + 2] + nz * r; this.nor[i * 4] = nx * 127; this.nor[i * 4 + 1] = ny * 127; this.nor[i * 4 + 2] = nz * 127; this.uv1[i * 2] = layer; this.uv1[i * 2 + 1] = seed; }
    }
  }
  private world(p: number, x: number, y: number, z: number, o: Float64Array) { this.view.partPose(p, P); qrot(Q, 0, P, 3, x, y, z); o[0] = P[0] + Q[0]; o[1] = P[1] + Q[1]; o[2] = P[2] + Q[2]; }
  /** 断口垂下来的线：单摆的闭式解，born 那一刻从一边荡开，越摆越小 */
  hang(w: Wire) { if (this.wires.length > 23) this.wires.shift(); this.wires.push(w); }
  at(now: number) {
    const W = this.wires, V = this.view; for (let i = W.length - 1; i >= 0; i--) if (W[i].born > now || V.owner[W[i].p] === HIDDEN) W.splice(i, 1);
    this.n = 0; for (let i = 0; i < this.ropes.length; i += 12) {
      const R = this.ropes, c = R[i + 1], h = R[i + 2]; if (V.owner[c] === HIDDEN) continue; this.world(c, R[i + 3], R[i + 4], R[i + 5], A); if (h < 0) { B[0] = R[i + 6]; B[1] = R[i + 7]; B[2] = R[i + 8]; } else { if (V.owner[h] === HIDDEN) continue; this.world(h, R[i + 6], R[i + 7], R[i + 8], B); }
      const L = R[i + 9], d = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]), slack = Math.sqrt(Math.max(0, L * L - d * d)) * 0.5, n = R[i + 10], id = R[i]; if (d > L + 0.8) continue;
      for (let q = 0; q < n; q++) { const a = id * 2.4 + q * 2.1, ox = Math.cos(a) * 0.05 * q, oz = Math.sin(a) * 0.05 * q, bx = Math.cos(a + 1) * (0.25 + 0.75 * slack / (L || 1)), bz = Math.sin(a + 1) * (0.25 + 0.75 * slack / (L || 1)); for (let s = 0; s < RING; s++) { const t = s / SEG, u = 4 * t * (1 - t); C[s * 3] = B[0] + (A[0] - B[0]) * t + ox + bx * slack * u * 0.7; C[s * 3 + 1] = B[1] + (A[1] - B[1]) * t - slack * u * 0.55; C[s * 3 + 2] = B[2] + (A[2] - B[2]) * t + oz + bz * slack * u * 0.7; } this.tube(0.0085, REBAR, 0.3); }
    }
    for (const w of W) {
      const age = now - w.born, om = Math.sqrt(9.81 / w.len), th = w.amp * Math.exp(-0.35 * age) * Math.cos(om * age + 0.4), th2 = 0.35 * w.amp * Math.exp(-0.5 * age) * Math.sin(om * 2.3 * age + w.seed * 6); this.world(w.p, w.at[0], w.at[1], w.at[2], B); const cx = Math.cos(w.yaw), cz = Math.sin(w.yaw); let x = B[0], y = B[1], z = B[2];
      for (let s = 0; s < RING; s++) { C[s * 3] = x; C[s * 3 + 1] = y; C[s * 3 + 2] = z; const t = s / SEG, a = th * (0.35 + 0.65 * Math.min(1, t * 2.5)) + th2 * t + 0.22 * Math.sin(t * 5 + w.seed * 20) * (1 - 0.5 * t); const l = w.len / SEG; x += Math.sin(a) * cx * l; z += Math.sin(a) * cz * l; y -= Math.cos(a) * l; } this.tube(0.007 + 0.006 * w.seed, RUBBER, 0.06);
      if (w.lamp) { const a = 0.25 + th * 1.5 + th2 * 1.6 + 0.5 * w.seed, l = 1.18 / SEG; const x0 = x, y0 = y, z0 = z; for (let s = 0; s < RING; s++) { C[s * 3] = x; C[s * 3 + 1] = y; C[s * 3 + 2] = z; x += Math.sin(a) * cx * l; z += Math.sin(a) * cz * l; y -= Math.cos(a) * l; } this.tube(0.034, 10, 0.05); for (let s = 0; s < RING; s++) { C[s * 3] += cz * 0.045; C[s * 3 + 2] -= cx * 0.045; } this.tube(0.015, 19, 0.05); x = x0; y = y0; z = z0; }
      if (w.live && !this.ctx.time.rewinding && now >= w.next) { if (now - w.next < 0.2) this.ctx.bus.emit('spark', { pos: [x, y, z], dir: [Math.sin(th) * cx, -0.6, Math.sin(th) * cz], count: 4 + Math.floor(8 * w.seed) }); const f = Math.abs(Math.sin(w.next * 91.7 + w.seed * 313)) ; w.next = Math.max(now, w.next) + 0.4 + 2.6 * f; if (age > 26) w.live = false; }
      if (this.ctx.time.rewinding && w.next > now + 3) w.next = now;
    }
    // 没动过就不重传
    let k = this.n; for (let i = 0; i < this.n; i++) { const j = i * NV * 3, e = j + (NV - 1) * 3; k += this.pos[j] * 1.7 + this.pos[j + 1] * 3.1 + this.pos[j + 2] * 5.3 + this.pos[e] * 7.9 + this.pos[e + 1] * 11.3 + this.pos[e + 2] * 13.7; } if (Math.abs(k - this.sum) < 1e-4 && this.was === this.n) return; this.sum = k; this.was = this.n;
    const a = this.g.attributes, m = this.n * NV; for (const [name, w] of [['position', 3], ['normal', 4], ['uv1', 2]] as const) { const t = a[name] as THREE.BufferAttribute; t.clearUpdateRanges(); t.addUpdateRange(0, m * w); t.needsUpdate = true; } this.g.setDrawRange(0, this.n * SEG * SIDE * 6); this.mesh.visible = this.n > 0;
  }
  clear() { this.ropes.length = 0; this.wires.length = 0; }
  count() { return this.n; }
}
