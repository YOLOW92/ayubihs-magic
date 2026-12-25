// 架空线：平时是悬链线，在着色器里轻摆，不花主线程。电杆或墙上的挂点一动、旁边一炸、龙卷经过，这根线就醒过来当绳子算：
// 十二段定长，端头钉在挂点上跟着走；拉长过头就从那一头崩断，带着火花甩下去，搭在路面、碎石堆上停住。
// 醒着的线每二十分之一秒把整根的形状记一帧。倒流就是照着读回去，读到头接回原样；松手从读到的那一刻接着算。
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { mulberry } from '../core/bus';
import { sharedUniforms } from './power';
import { patchStandard } from '../render/material';
const SEG = 12, ND = SEG + 1, SUB = 3, RP = SEG * (SUB + 1), CAP = 24000, H = 1 / 90, REC = 1 / 20, G = 9.81;
/** 挂点：spawn 编号的第 k 件上的一点。id < 0 是钉在不会动的墙上 */
export interface Hook { id: number; k: number; /** 摆好时的世界坐标 */ home: V3; /** 挂点在那一件自己坐标系里的位置 */ l: THREE.Vector3; p: THREE.Vector3; moved: boolean; gone: boolean }
export interface Span { a: Hook; b: Hook; /** 弧垂，米 */ sag: number; r: number; /** 带高压，断了打弧 */ hot: boolean }
interface Wire extends Span { i: number; L: number; x: Float64Array; q: Float64Array; live: boolean; awake: boolean; /** 第 n 位 = 第 n 段断开 */ cut: number; pinA: boolean; pinB: boolean; still: number; rec: number; /** 历史里最近一帧、它后面那帧（倒流插值用） */ last: number; next: number; cutAt: number; cutNode: number; seed: number }
const out = new Float64Array(8), P = new THREE.Vector3(), Q = new THREE.Quaternion();
/** 建一个挂点：找离这一点最近的构件 */
export function hook(id: number, asset: { pieces: { p: string; t: V3; q?: number[] }[]; protos: Record<string, { half: V3; mat: string }> } | null, local: V3, world: V3): Hook {
  const h: Hook = { id: -1, k: 0, home: [...world], l: new THREE.Vector3(...world), p: new THREE.Vector3(...world), moved: false, gone: false }; if (!asset) return h; let bd = 1e9;
  asset.pieces.forEach((q, k) => { const s = asset.protos[q.p]; if (s.mat === 'glass') return; if (q.q) Q.set(q.q[0], q.q[1], q.q[2], q.q[3]); else Q.identity(); P.set(local[0] - q.t[0], local[1] - q.t[1], local[2] - q.t[2]).applyQuaternion(Q.invert()); const d = Math.max(0, Math.abs(P.x) - s.half[0]) + Math.max(0, Math.abs(P.y) - s.half[1]) + Math.max(0, Math.abs(P.z) - s.half[2]); if (d < bd) { bd = d; h.k = k; h.l.copy(P); } }); h.id = id; return h;
}
export function buildWires(ctx: Ctx, spans: Span[], /** 杆上的变压器：掉下来或被打烂时先爆一团蓝白的弧光，再着一小团油火 */ cans: Hook[] = []) {
  if (!spans.length) return null;
  const n = spans.length, pos = new Float32Array(n * RP * 6), tan = new Float32Array(n * RP * 6), wa = new Float32Array(n * RP * 8), ix: number[] = [], rnd = mulberry(77), D = ctx.destruction;
  const wires: Wire[] = spans.map((s, i) => ({ ...s, i, L: 0, x: new Float64Array(ND * 3), q: new Float64Array(ND * 3), live: false, awake: false, cut: 0, pinA: true, pinB: true, still: 0, rec: 0, last: -1, next: -1, cutAt: -1, cutNode: 0, seed: i * 1.7 }));
  // 历史：全部的线共用一个环，每帧一条，prev 串起同一根线的
  const F = new Float32Array(CAP * ND * 3), Ft = new Float64Array(CAP).fill(-1), Fw = new Int16Array(CAP).fill(-1), Fp = new Int32Array(CAP).fill(-1), Fc = new Int32Array(CAP); let head = 0;
  const push = (w: Wire, t: number) => { const f = head; head = (head + 1) % CAP; F.set(w.x, f * ND * 3); Ft[f] = t; Fw[f] = w.i; Fp[f] = w.last; Fc[f] = w.cut | (w.pinA ? 1 << 20 : 0) | (w.pinB ? 1 << 21 : 0) | (w.awake ? 1 << 22 : 0); w.last = f; w.rec = 0; };
  /** 前一帧。被环形缓冲盖掉的当作没有 */
  const prev = (w: Wire, f: number) => { const p = Fp[f]; return p >= 0 && Fw[p] === w.i && Ft[p] <= Ft[f] ? p : -1; };
  const calm = (w: Wire, t: number, o: THREE.Vector3) => { const a = w.a.home, b = w.b.home, h = 4 * t * (1 - t); return o.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - w.sag * h, a[2] + (b[2] - a[2]) * t); };
  const mark = (w: Wire, v: number, c: number, k: number) => { pa.addUpdateRange(w.i * RP * 6, RP * 6); na.addUpdateRange(w.i * RP * 6, RP * 6); pa.needsUpdate = na.needsUpdate = true; if (v !== k) { for (let j = 0; j < RP * 2; j++) wa[(w.i * RP * 2 + j) * 4 + 1] = c; aa.addUpdateRange(w.i * RP * 8, RP * 8); aa.needsUpdate = true; } };
  const put = (j: number, x: number, y: number, z: number, tx: number, ty: number, tz: number) => { const l = 1 / (Math.sqrt(tx * tx + ty * ty + tz * tz) || 1); for (let e = 0; e < 2; e++) { const o = (j * 2 + e) * 3; pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; tan[o] = tx * l; tan[o + 1] = ty * l; tan[o + 2] = tz * l; } };
  function drawCalm(w: Wire) { const a = w.a.home, b = w.b.home; for (let s = 0; s < SEG; s++) for (let u = 0; u <= SUB; u++) { const t = (s + u / SUB) / SEG, j = w.i * RP + s * (SUB + 1) + u; calm(w, t, P); put(j, P.x, P.y, P.z, b[0] - a[0], b[1] - a[1] + w.sag * 4 * (2 * t - 1), b[2] - a[2]); for (let e = 0; e < 2; e++) wa[(j * 2 + e) * 4 + 1] = 4 * t * (1 - t) * w.sag; } }
  /** 醒着的：节点之间过点的光滑曲线，断开的那段收成一点 */
  function drawLive(w: Wire) {
    const x = w.x; for (let s = 0; s < SEG; s++) {
      const off = w.cut >> s & 1, i1 = s * 3, i2 = i1 + 3, h0 = s > 0 && !(w.cut >> (s - 1) & 1), h3 = s < SEG - 1 && !(w.cut >> (s + 1) & 1), j0 = w.i * RP + s * (SUB + 1);
      for (let u = 0; u <= SUB; u++) { const t = off ? 0 : u / SUB; let X = 0, Y = 0, Z = 0, A = 0, B = 0, C = 0; for (let c = 0; c < 3; c++) { const p1 = x[i1 + c], p2 = x[i2 + c], m1 = h0 ? (p2 - x[i1 - 3 + c]) * 0.5 : p2 - p1, m2 = h3 ? (x[i2 + 3 + c] - p1) * 0.5 : p2 - p1, a = 2 * p1 - 2 * p2 + m1 + m2, b = -3 * p1 + 3 * p2 - 2 * m1 - m2, v = ((a * t + b) * t + m1) * t + p1, d = (3 * a * t + 2 * b) * t + m1; if (c === 0) { X = v; A = d; } else if (c === 1) { Y = v; B = d; } else { Z = v; C = d; } } put(j0 + u, X, Y, Z, A, B, C); }
    } mark(w, 0, 0, w.live ? 0 : 1);
  }
  for (const w of wires) { for (let j = 0; j < RP; j++) { const o = (w.i * RP + j) * 2; for (let e = 0; e < 2; e++) { wa[(o + e) * 4] = e * 2 - 1; wa[(o + e) * 4 + 2] = w.seed; wa[(o + e) * 4 + 3] = w.r; } if (j % (SUB + 1) < SUB) ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } drawCalm(w); let l = 0; const q = new THREE.Vector3(); calm(w, 0, q); for (let k = 1; k <= SEG; k++) { calm(w, k / SEG, P); l += P.distanceTo(q); q.copy(P); } w.L = l / SEG; }
  const g = new THREE.BufferGeometry(), pa = new THREE.BufferAttribute(pos, 3), na = new THREE.BufferAttribute(tan, 3), aa = new THREE.BufferAttribute(wa, 4); for (const a of [pa, na, aa]) a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', pa); g.setAttribute('normal', na); g.setAttribute('wa', aa); g.setIndex(ix); g.computeBoundingSphere(); g.boundingSphere!.radius += 15;
  const m = new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.6, side: THREE.DoubleSide }); m.name = 'wires';
  m.onBeforeCompile = s => { patchStandard(s as never); s.uniforms.uNow = sharedUniforms.uNow; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uNow; attribute vec4 wa;').replace('#include <begin_vertex>', `vec3 transformed=position; { float sw=sin(uNow*1.35+wa.z)*.6+sin(uNow*2.17+wa.z*2.1)*.25; vec3 side=normalize(cross(normal,vec3(0.,1.,0.))+vec3(1e-5,0.,0.)); transformed+=side*sw*wa.y*.16; transformed.y+=abs(sw)*wa.y*.02;
 vec3 vd=normalize(cameraPosition-transformed); vec3 w=cross(normal,vd); w/=max(length(w),1e-4); float dist=distance(cameraPosition,transformed); transformed+=w*wa.x*max(wa.w,dist*.00042); }`); };
  const mesh = new THREE.Mesh(g, m); mesh.name = 'wires'; mesh.userData.reflect = false; mesh.matrixAutoUpdate = false; ctx.render.scene.add(mesh);

  const side = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  /** 从静止的悬链线接手：形状照着着色器里这一刻的摆动算，换过来看不出 */
  function wake(w: Wire, now: number) {
    if (w.awake) { w.still = 0; return; }
    if (!w.live) { const a = w.a.home, b = w.b.home, sw = Math.sin(now * 1.35 + w.seed) * 0.6 + Math.sin(now * 2.17 + w.seed * 2.1) * 0.25; for (let k = 0; k < ND; k++) { const t = k / SEG, y = 4 * t * (1 - t) * w.sag; calm(w, t, P); side.set(b[0] - a[0], b[1] - a[1] + w.sag * 4 * (2 * t - 1), b[2] - a[2]).cross(up).normalize(); w.x[k * 3] = P.x + side.x * sw * y * 0.16; w.x[k * 3 + 1] = P.y + side.y * sw * y * 0.16 + Math.abs(sw) * y * 0.02; w.x[k * 3 + 2] = P.z + side.z * sw * y * 0.16; } mark(w, 0, 0, 1); w.live = true; }
    w.q.set(w.x); w.awake = true; w.still = 0; push(w, now);
  }
  let arc = -9, dark = -99;
  /** 第 s 段断开。两头往回弹，高压线打一下弧 */
  function snap(w: Wire, s: number, now: number, kick: number) {
    if (w.cut >> s & 1) return; push(w, now); w.cut |= 1 << s; w.cutAt = now; w.cutNode = s + (s < SEG / 2 ? 1 : 0); const x = w.x, q = w.q, i = s * 3, dx = x[i + 3] - x[i], dy = x[i + 4] - x[i + 1], dz = x[i + 5] - x[i + 2], l = Math.hypot(dx, dy, dz) || 1, v = kick * H;
    for (let k = 0; k < 4; k++) { const f = v * (1 - k / 4), a = (s - k) * 3, b = (s + 1 + k) * 3, r = () => (rnd() - 0.5) * f * 0.7; if (a >= 0) { q[a] += dx / l * f + r(); q[a + 1] += dy / l * f + r(); q[a + 2] += dz / l * f + r(); } if (b < ND * 3) { q[b] -= dx / l * f + r(); q[b + 1] -= dy / l * f + r(); q[b + 2] -= dz / l * f + r(); } }
    push(w, now); spit(w, now, 1); if (w.hot && now - dark > 6) { dark = now; ctx.bus.emit('blackout', { pos: [x[i], 0, x[i + 2]], radius: 11, duration: 26 }); }
  }
  function spit(w: Wire, now: number, k: number) { if (!w.hot || now - arc < 0.07 && now >= arc) return; arc = now; const i = w.cutNode * 3, p: V3 = [w.x[i], w.x[i + 1], w.x[i + 2]]; ctx.bus.emit('spark', { pos: p, dir: [0, p[1] < 0.6 ? 1 : -1, 0], count: Math.round(38 * k) }); ctx.lights.flash({ pos: [p[0], p[1] + 0.1, p[2]], color: [0.62, 0.78, 1], intensity: 900 * k, range: 15, duration: 0.16 + 0.1 * k, curve: a => (a < 0.05 ? 1 : a < 0.08 ? 0.25 : a < 0.12 ? 0.8 : 0.3) }); }
  const SPIT = [0.28, 0.61, 0.74, 1.3, 1.36, 2.2, 3.5];
  /** 风眼位置：法术一直改同一个数组 */
  const winds = new Map<string, V3>(), hooks = [...new Set(wires.flatMap(w => [w.a, w.b]))].filter(h => h.id >= 0); let tick = 0, was = 0;
  function look(h: Hook) { if (!D.partPose || !D.partPose(h.id, h.k, out)) { h.gone = true; return; } h.gone = false; Q.set(out[3], out[4], out[5], out[6]); h.p.copy(h.l).applyQuaternion(Q); h.p.x += out[0]; h.p.y += out[1]; h.p.z += out[2]; h.moved = (h.p.x - h.home[0]) ** 2 + (h.p.y - h.home[1]) ** 2 + (h.p.z - h.home[2]) ** 2 > 4e-4; }
  const boom = cans.map(() => -1), fire = cans.map(() => -1);
  function burst(now: number) {
    for (let i = 0; i < cans.length; i++) {
      const h = cans[i]; if (boom[i] < 0) { if ((tick + i) % 3) continue; look(h); if (!h.gone && !(h.moved && Math.hypot(h.p.x - h.home[0], h.p.y - h.home[1], h.p.z - h.home[2]) > 0.35)) continue; boom[i] = now; const p: V3 = [h.p.x, h.p.y, h.p.z];
        ctx.bus.emit('spark', { pos: p, dir: [0, 1, 0], count: 70 }); ctx.bus.emit('spark', { pos: [p[0], p[1] - 0.3, p[2]], dir: [0, -1, 0], count: 45 }); ctx.lights.flash({ pos: p, color: [0.55, 0.85, 1], intensity: 4200, range: 26, duration: 0.5, curve: a => (a < 0.07 ? 1 : a < 0.12 ? 0.2 : a < 0.24 ? 0.9 : Math.max(0, 1 - a * 2)) }); if (now - dark > 6) { dark = now; ctx.bus.emit('blackout', { pos: [p[0], 0, p[2]], radius: 14, duration: 34 }); } }
      else if (fire[i] < 0 && now > boom[i] + 0.6 && now < boom[i] + 14) { if ((tick + i) % 4) continue; const y0 = h.p.y; look(h); const g = D.groundHeight(h.p.x, h.p.z); if (!h.gone && (h.p.y > g + 1.6 || Math.abs(h.p.y - y0) > 0.05)) continue; /* 落了地、不动了才起火，还在天上转的不烧 */ fire[i] = now; ctx.bus.emit('ignite', { pos: [h.p.x, h.gone ? g : h.p.y, h.p.z], radius: 0.8, duration: 9 }); }
    }
  }
  function step(w: Wire, now: number) {
    const x = w.x, q = w.q, air = 0.9965; let fast = 0; const wx: V3 | undefined = winds.size ? winds.values().next().value : undefined;
    for (let k = 0; k < ND; k++) {
      const i = k * 3; let vx = (x[i] - q[i]) * air, vy = (x[i + 1] - q[i + 1]) * air, vz = (x[i + 2] - q[i + 2]) * air; const v = Math.hypot(vx, vy, vz); if (v > fast) fast = v; if (v > 0.5) { const s = 0.5 / v; vx *= s; vy *= s; vz *= s; }
      if (wx) { const dx = x[i] - wx[0], dz = x[i + 2] - wx[2], d = Math.hypot(dx, dz) || 1, f = Math.max(0, 1 - d / 22) ** 2 * 60 * (0.8 + 0.4 * Math.sin(now * 9 + k + w.i)) * H * H; vx += (dz / d - 0.6 * dx / d) * f; vz += (-dx / d - 0.6 * dz / d) * f; vy += f * 0.35; }
      q[i] = x[i]; q[i + 1] = x[i + 1]; q[i + 2] = x[i + 2]; x[i] += vx; x[i + 1] += vy - G * H * H; x[i + 2] += vz;
    }
    const e = (ND - 1) * 3, A = w.a.p, B = w.b.p, L = w.L; for (let it = 0; it < 14; it++) {
      if (w.pinA) { x[0] = A.x; x[1] = A.y; x[2] = A.z; } if (w.pinB) { x[e] = B.x; x[e + 1] = B.y; x[e + 2] = B.z; }
      const rev = it & 1; for (let s0 = 0; s0 < SEG; s0++) { const s = rev ? SEG - 1 - s0 : s0; if (w.cut >> s & 1) continue; const a = s * 3, b = a + 3, dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d <= L) continue; const fa = s === 0 && w.pinA ? 0 : 1, fb = s === SEG - 1 && w.pinB ? 0 : 1, c = (d - L) / d / (fa + fb || 1); x[a] += dx * c * fa; x[a + 1] += dy * c * fa; x[a + 2] += dz * c * fa; x[b] -= dx * c * fb; x[b + 1] -= dy * c * fb; x[b + 2] -= dz * c * fb; }
      // 线有点硬：隔一个的两点不许折得太近，搭在地上是大弯，不是一堆乱麻
      if (it % 3 === 0) for (let s = 0; s < SEG - 1; s++) { if (w.cut >> s & 3) continue; const a = s * 3, b = a + 6, dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6; if (d > L * 1.72) continue; const c = (L * 1.72 - d) / d * 0.06; if (!(s === 0 && w.pinA)) { x[a] -= dx * c; x[a + 1] -= dy * c; x[a + 2] -= dz * c; } if (!(s === SEG - 2 && w.pinB)) { x[b] += dx * c; x[b + 1] += dy * c; x[b + 2] += dz * c; } }
    }
    for (let k = 0; k < ND; k++) { const i = k * 3; if (x[i + 1] > 5) continue; const y = D.groundHeight(x[i], x[i + 2]) + w.r + 0.004; if (x[i + 1] < y) { x[i + 1] = y; q[i + 1] = y; q[i] += (x[i] - q[i]) * 0.55; q[i + 2] += (x[i + 2] - q[i + 2]) * 0.55; } }
    return fast / H;
  }
  function gust(p: V3, reach: number, k: number, now: number, tear: number) {
    for (const w of wires) { let near = 1e9, at = 0; for (let j = 0; j < ND; j++) { if (w.live) P.set(w.x[j * 3], w.x[j * 3 + 1], w.x[j * 3 + 2]); else calm(w, j / SEG, P); const d = Math.hypot(P.x - p[0], P.y - p[1], P.z - p[2]); if (d < near) { near = d; at = j; } } if (near > reach) continue; wake(w, now);
      for (let j = 0; j < ND; j++) { const i = j * 3, dx = w.x[i] - p[0], dy = w.x[i + 1] - p[1], dz = w.x[i + 2] - p[2], d = Math.hypot(dx, dy, dz) || 1, v = k * Math.max(0, 1 - d / reach) ** 2 * H; w.q[i] -= dx / d * v; w.q[i + 1] -= dy / d * v; w.q[i + 2] -= dz / d * v; }
      if (near < tear * (w.r > 0.015 ? 0.6 : 1) && !w.cut) snap(w, Math.min(SEG - 1, Math.max(0, at - (rnd() < 0.5 ? 1 : 0))), now, 5); }
  }
  const B = ctx.bus, live = () => !ctx.time.rewinding;
  B.on('explosion', e => { if (live()) gust(e.pos, e.radius * 2.6 + 3, 17 * Math.cbrt(e.strength), ctx.time.now, e.radius * 0.62); });
  B.on('collapse', e => { if (live() && e.mass > 40) gust(e.pos, Math.max(e.size[0], e.size[2]) * 0.5 + 9, 3.5, ctx.time.now, 0); });
  B.on('spell', e => { if (e.id !== 'wind' && e.id !== 'firestorm') return; if (e.phase === 'end') winds.delete(e.id); else winds.set(e.id, e.pos); });
  B.on('reset', () => { winds.clear(); head = 0; Fw.fill(-1); arc = -9; dark = -99; boom.fill(-1); fire.fill(-1); for (const w of wires) rest(w); });
  function rest(w: Wire) { if (w.live) { drawCalm(w); mark(w, 0, 0, 0); aa.addUpdateRange(w.i * RP * 8, RP * 8); aa.needsUpdate = true; } w.live = w.awake = false; w.cut = 0; w.pinA = w.pinB = true; w.last = w.next = -1; w.cutAt = -1; w.still = 0; }
  /** 倒流：读历史。读到第一帧之前就接回原样 */
  function back(w: Wire, now: number) {
    if (w.last < 0) return; while (w.last >= 0 && Ft[w.last] > now) { w.next = w.last; w.last = prev(w, w.last); } if (w.last < 0) { rest(w); return; }
    const a = w.last * ND * 3, c = Fc[w.last]; w.cut = c & 0xfffff; w.pinA = (c >> 20 & 1) > 0; w.pinB = (c >> 21 & 1) > 0; if (!w.cut) w.cutAt = -1; if (w.next < 0) return; const b = w.next * ND * 3, f = Math.min(1, (now - Ft[w.last]) / Math.max(1e-4, Ft[w.next] - Ft[w.last])); for (let k = 0; k < ND * 3; k++) w.x[k] = F[a + k] + (F[b + k] - F[a + k]) * f; drawLive(w);
  }
  /** 松手：带着那一刻的速度接着算 */
  function resume(w: Wire, now: number) { if (w.last < 0) return; const a = w.last * ND * 3, on = (Fc[w.last] >> 22 & 1) > 0; w.q.set(w.x); if (w.next >= 0) { const b = w.next * ND * 3, k = H / Math.max(1e-3, Ft[w.next] - Ft[w.last]); for (let i = 0; i < ND * 3; i++) w.q[i] = w.x[i] - (F[b + i] - F[a + i]) * k; } w.next = -1; w.awake = on; w.still = 0; if (on) push(w, now); }
  let acc = 0, wasRew = false, count = 0;
  return {
    tris: ix.length / 3,
    update(/** 物理还有东西在动 */ stir = true) {
      const now = ctx.time.now, rew = ctx.time.rewinding; tick++; count = 0; if (rew) { for (const w of wires) back(w, now); wasRew = true; was = now; return; } if (wasRew) { wasRew = false; winds.clear(); for (const h of hooks) look(h); for (let i = 0; i < boom.length; i++) { if (boom[i] > now) boom[i] = -1; if (fire[i] > now) fire[i] = -1; } for (const w of wires) resume(w, now); acc = 0; }
      if (stir) for (let i = 0; i < hooks.length; i++) { const h = hooks[i]; if (h.moved || h.gone || (tick + i) % 3 === 0) look(h); }
      if (winds.size && tick % 6 === 0) for (const p of winds.values()) for (const w of wires) if (!w.awake) { calm(w, 0.5, P); if (Math.hypot(P.x - p[0], P.z - p[2]) < 24) wake(w, now); }
      for (const w of wires) {
        for (const e of [0, 1] as const) { const h = e ? w.b : w.a, pin = e ? w.pinB : w.pinA; if (!pin || h.id < 0) continue; if (h.gone) { wake(w, now); if (e) w.pinB = false; else w.pinA = false; push(w, now); if (w.hot) { w.cutAt = now; w.cutNode = e ? SEG : 0; spit(w, now, 0.8); } continue; } const i = e ? SEG * 3 : 0; if (h.moved && (!w.live || (w.x[i] - h.p.x) ** 2 + (w.x[i + 1] - h.p.y) ** 2 + (w.x[i + 2] - h.p.z) ** 2 > 4e-4)) wake(w, now); }
        // 两头都还挂着、当中没断，挂点离得比线长多出百分之五：崩
        if (w.awake && w.pinA && w.pinB && !w.cut) { const d = w.a.p.distanceTo(w.b.p), max = w.L * SEG; if (d > max * (w.r > 0.015 ? 1.07 : 1.05)) { const ma = Math.hypot(w.a.p.x - w.a.home[0], w.a.p.y - w.a.home[1], w.a.p.z - w.a.home[2]), mb = Math.hypot(w.b.p.x - w.b.home[0], w.b.p.y - w.b.home[1], w.b.p.z - w.b.home[2]), s = Math.floor(rnd() * 2.6); snap(w, ma > mb ? s : SEG - 1 - s, now, 7); } }
        if (w.hot && w.cutAt >= 0) for (const t of SPIT) { const T = w.cutAt + t + (w.i % 5) * 0.09; if (T > was && T <= now && (w.i * 7 + Math.floor(t * 50)) % 3) spit(w, now, 0.55 * Math.exp(-t * 0.5) + 0.12); }
      }
      if (stir) burst(now); acc = Math.min(acc + ctx.time.dt, H * 8); let k = 0; while (acc >= H) { acc -= H; k++; }
      for (const w of wires) if (w.awake) { count++; let v = 0; for (let j = 0; j < k; j++) v = step(w, now); if (k) { drawLive(w); w.rec += ctx.time.dt; if (v < 0.06) w.still += k * H; else w.still = 0; if (w.rec >= REC) push(w, now); if (w.still > 1.2 && !winds.size) { w.awake = false; push(w, now); } } }
      was = now;
    },
    stats: () => ({ 线醒: count, 线断: wires.filter(w => w.cut || !w.pinA || !w.pinB).length }), wires,
  };
}
