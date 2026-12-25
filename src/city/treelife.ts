// 树的反应：被冲击波推得摇、掉叶子、着火烧成光杆、结霜；断和倒由物理件算，这里跟着位姿画。
// 每棵树记一串事件，画面按 now 求值：倒流时照着往回放，松手后把晚于现在的事件删掉。
import * as THREE from 'three';
import type { Ctx, FxHandle, SpellId, V3 } from '../core/contracts';
import { mulberry } from '../core/bus';
import { groundY } from './ground';
import { sharedUniforms } from './power';
import { LEAF } from './glsl';
import { patchStandard } from '../render/material';
export interface Tree { id: number; proto: number; s: number; home: THREE.Vector3; hq: THREE.Quaternion; cards: THREE.Vector3[]; centre: THREE.Vector3 }
interface Half { im: THREE.InstancedMesh[]; attr: THREE.InstancedBufferAttribute[]; n: number }
export interface TreeSet { mine: Tree[]; near: Half; far: Half }
/** 都带 c = 记下的时刻。shock：推一下，之后来回晃；loss：k 成叶子在 d 秒里掉光；frost：从 t 起结霜；burn：从 o 烧起 */
interface Shock { c: number; t: number; x: number; z: number }
interface Loss { c: number; t: number; k: number; d: number }
interface Burn { c: number; t: number; o: THREE.Vector3; fx: FxHandle | null }
interface Life { shock: Shock[]; loss: Loss[]; frost: Loss[]; burn: Burn | null; /** 风里每十二分之一秒记一次：时刻、x、z、累计掉叶 */ gust: number[]; pos: THREE.Vector3; quat: THREE.Quaternion; deadAt: number; vy: number; cy: number; near: boolean; /** 入冬已经掉了多少 */ bare: number; busy: boolean; A: Float32Array; B: Float32Array; C: Float32Array; mat: THREE.Matrix4 }
const NEAR = 24, FLY = 1400, P = new THREE.Vector3(), Q = new THREE.Quaternion(), D = new THREE.Vector3(), S = new THREE.Vector3(), W = new THREE.Vector3(), clamp = (v: number) => Math.max(0, Math.min(1, v));
export function createLife(ctx: Ctx, trees: Tree[], sets: TreeSet[], stump: THREE.InstancedMesh, scene: THREE.Scene) {
  const rnd = mulberry(91), fly = flyingLeaves(scene), live: Life[] = trees.map(t => ({ shock: [], loss: [], frost: [], burn: null, gust: [], pos: t.home.clone(), quat: t.hq.clone(), deadAt: Infinity, vy: 0, cy: 0, near: false, bare: 0.22 + rnd() * 0.3, busy: true, A: new Float32Array([0, 0, 1, 0]), B: new Float32Array([0, 0, 0, 1e9]), C: new Float32Array([0, rnd(), 0, -1e3]), mat: new THREE.Matrix4() }));
  const at = new Map(trees.map((t, i) => [t, i])), winds = new Map<SpellId, V3>(); let hedge: { im: THREE.InstancedMesh; list: { pos: V3; s: number }[]; c: Float32Array } | null = null, tick = 0, dirtyOrder = true;
  const sB = stump.geometry.getAttribute('iB') as THREE.InstancedBufferAttribute, sC = stump.geometry.getAttribute('iC') as THREE.InstancedBufferAttribute; const now = () => ctx.time.now, drop = <T extends { c: number }>(a: T[], n: number) => { for (let i = a.length - 1; i >= 0; i--) if (a[i].c > n) a.splice(i, 1); };
  /** 离树干最近有多远（干是一根 7 米高的竖线） */
  const dist = (t: Tree, p: V3) => Math.hypot(p[0] - t.home.x, Math.max(0, p[1] - t.home.y - 6.5 * t.s, t.home.y - p[1]), p[2] - t.home.z);
  function shake(i: number, x: number, z: number, a: number, delay = 0) { const L = live[i], n = now(), l = Math.hypot(x, z) || 1; if (a < 0.02) return; const e = L.shock.find(q => Math.abs(q.t - n - delay) < 0.25); if (e) { if (Math.hypot(e.x, e.z) < a) { e.x = x / l * a; e.z = z / l * a; } } else L.shock.push({ c: n, t: n + delay, x: x / l * a, z: z / l * a }); }
  function shed(i: number, k: number, d: number, vx = 0, vy = 0, vz = 0, delay = 0) {
    if (k < 0.01) return; const L = live[i], t = trees[i], n = now(), left = 1 - lossAt(L, n); L.loss.push({ c: n, t: n + delay, k, d }); const N = Math.min(170, Math.round(k * left * 210)); L.mat.compose(L.pos, L.quat, S.setScalar(t.s));
    for (let j = 0; j < N; j++) { W.copy(t.cards[Math.floor(rnd() * t.cards.length)]).applyMatrix4(L.mat); W.x += (rnd() - 0.5) * 0.7; W.y += (rnd() - 0.5) * 0.5; W.z += (rnd() - 0.5) * 0.7; const q = 0.35 + rnd() * 0.9; fly.add(n + delay + rnd() * d, W, vx * q + (rnd() - 0.5) * 1.6, vy * q + rnd() * 0.8, vz * q + (rnd() - 0.5) * 1.6, rnd()); }
  }
  const lossAt = (L: Life, n: number) => { let k = 1; for (const e of L.loss) k *= 1 - e.k * clamp((n - e.t) / e.d); const g = L.gust; if (g.length) k *= 1 - gustAt(g, n)[2]; return 1 - k; };
  const G3: V3 = [0, 0, 0];
  function gustAt(g: number[], n: number): V3 { let a = 0, b = g.length / 4 - 1; if (n <= g[0]) { G3[0] = G3[1] = G3[2] = 0; return G3; } while (a < b) { const m = (a + b + 1) >> 1; if (g[m * 4] <= n) a = m; else b = m - 1; } const i = a * 4, last = i + 4 >= g.length, f = last ? Math.min(1, (n - g[i]) / 1.6) : Math.min(1, (n - g[i]) / Math.max(1e-3, g[i + 4] - g[i])); if (last) { const k = 1 - f; G3[0] = g[i + 1] * k; G3[1] = g[i + 2] * k; G3[2] = g[i + 3]; } else { G3[0] = g[i + 1] + (g[i + 5] - g[i + 1]) * f; G3[1] = g[i + 2] + (g[i + 6] - g[i + 2]) * f; G3[2] = g[i + 3] + (g[i + 7] - g[i + 3]) * f; } return G3; }
  function ignite(i: number, p: V3, delay: number) { const L = live[i], t = trees[i], n = now(); if (L.burn) return; L.mat.compose(L.pos, L.quat, S.setScalar(t.s)); const o = new THREE.Vector3(...p).applyMatrix4(L.mat.invert()); o.y = Math.max(0.6, Math.min(6.4, o.y)); const r = Math.hypot(o.x, o.z), m = o.y < 2.6 ? 0.2 : 2; if (r > m) { o.x *= m / r; o.z *= m / r; } L.burn = { c: n, t: n + delay, o, fx: null }; }
  const each = (f: (t: Tree, i: number, L: Life) => void) => { if (!ctx.time.rewinding) for (let i = 0; i < trees.length; i++) { f(trees[i], i, live[i]); live[i].busy = true; } };
  const B = ctx.bus;
  B.on('explosion', e => { const k = Math.cbrt(e.strength); each((t, i, L) => { const d = dist(t, e.pos); if (d > 30 * k) return; const x = t.home.x - e.pos[0], z = t.home.z - e.pos[2], l = Math.hypot(x, z) || 1, f = clamp(1 - d / (28 * k)), g = clamp(1 - d / (9 * k)), wait = Math.max(0, d - e.radius) / 90; shake(i, x, z, 1.9 * f * f * Math.min(1.5, k), wait); shed(i, 0.72 * g + 0.1 * f * f, 0.25 + 0.5 * (1 - g), x / l * 11 * g, 3.5 * g, z / l * 11 * g, wait); if (d < e.radius * 1.15) ignite(i, e.pos, 0.12 + d * 0.05); });
    if (hedge && !ctx.time.rewinding) { const b = hedge.im.geometry.getAttribute('iB') as THREE.InstancedBufferAttribute; let hit = false; hedge.list.forEach((s, j) => { const d = Math.hypot(s.pos[0] - e.pos[0], s.pos[1] - e.pos[1], s.pos[2] - e.pos[2]); if (d < e.radius * 1.05 && b.getW(j) > 1e8) { b.setXYZW(j, 0, 0.2, 0, now() + d * 0.08); hedge!.c[j] = now(); hit = true; } }); if (hit) b.needsUpdate = true; } });
  B.on('ignite', e => each((t, i) => { if (dist(t, e.pos) < e.radius + 0.7) ignite(i, e.pos, 0.9); }));
  B.on('lightning', e => each((t, i) => { const d = dist(t, e.to), x = t.home.x - e.to[0], z = t.home.z - e.to[2]; if (d < 2.6) { ignite(i, e.to, 0.05); shed(i, 0.45, 0.3, 0, 2, 0); } shake(i, x, z, 0.7 * clamp(1 - d / 14)); }));
  B.on('quake', e => each((t, i) => { const l = Math.hypot(e.dir[0], e.dir[2]) || 1, ux = e.dir[0] / l, uz = e.dir[2] / l, x = t.home.x - e.pos[0], z = t.home.z - e.pos[2], s = Math.max(0, Math.min(e.length, x * ux + z * uz)), d = Math.hypot(x - ux * s, z - uz * s), f = clamp(1 - d / 15); shake(i, uz, -ux, 0.75 * f * Math.min(1.6, e.strength), s / 28); shed(i, 0.16 * f, 1.4, 0, 0, 0, s / 28); }));
  B.on('collapse', e => { if (e.mass > 40) each((t, i) => { const x = t.home.x - e.pos[0], z = t.home.z - e.pos[2], l = Math.hypot(x, z) || 1, r = Math.max(e.size[0], e.size[2]) * 0.5, f = clamp(1 - (l - r) / 20); shake(i, x, z, 0.8 * f, Math.max(0, l - r) / 14); if (live[i].loss.length < 12) shed(i, 0.12 * f, 1, x / l * 4 * f, 0.6, z / l * 4 * f, Math.max(0, l - r) / 14); }); });
  B.on('freeze', e => each((t, i, L) => { const d = dist(t, e.pos); if (d < e.radius + 1 && L.frost.length < 4) L.frost.push({ c: now(), t: now() + d * 0.16, k: clamp(1.15 - 0.4 * d / e.radius), d: 1.8 }); }));
  B.on('spell', e => { if (e.id !== 'wind' && e.id !== 'firestorm') return; if (e.phase === 'end') winds.delete(e.id); else winds.set(e.id, e.pos); });
  B.on('rewind', e => { if (e.active) { winds.clear(); return; } const n = now(); for (const L of live) { drop(L.shock, n); drop(L.loss, n); drop(L.frost, n); if (L.burn) { if (L.burn.c > n) L.burn = null; else if (L.burn.t > n) L.burn.fx = null; } while (L.gust.length && L.gust[L.gust.length - 4] > n) L.gust.length -= 4; L.busy = true; }
    if (hedge) { const b = hedge.im.geometry.getAttribute('iB') as THREE.InstancedBufferAttribute; hedge.c.forEach((c, j) => { if (c > n) { b.setW(j, 1e9); hedge!.c[j] = -1; } }); b.needsUpdate = true; } });
  // 绿篱：推一下来回晃、结霜。事件不多，全体按 now 求值，没动静时不算
  const hs: { c: number; x: number; y: number; z: number; r: number; k: number }[] = [], hf: { c: number; x: number; y: number; z: number; r: number }[] = []; let hold = false;
  B.on('explosion', e => { if (!ctx.time.rewinding) { hs.push({ c: now(), x: e.pos[0], y: e.pos[1], z: e.pos[2], r: e.radius * 3 + 4, k: 0.55 * Math.min(1.5, Math.cbrt(e.strength)) }); if (hs.length > 12) hs.shift(); } });
  B.on('freeze', e => { if (!ctx.time.rewinding) { hf.push({ c: now(), x: e.pos[0], y: e.pos[1], z: e.pos[2], r: e.radius }); if (hf.length > 24) hf.shift(); } });
  B.on('rewind', e => { if (!e.active) { drop(hs, now()); drop(hf, now()); hold = true; } }); B.on('reset', () => { hs.length = hf.length = 0; hold = true; });
  function hedges(n: number) {
    if (!hedge) return; const run = ctx.time.rewinding && hs.length + hf.length > 0 || hs.some(e => n - e.c < 6) || hf.some(e => n - e.c < 6) || winds.size > 0; if (!run && !hold) return; hold = run;
    const a = hedge.im.geometry.getAttribute('iA') as THREE.InstancedBufferAttribute, c = hedge.im.geometry.getAttribute('iC') as THREE.InstancedBufferAttribute, W0 = winds.values().next().value as V3 | undefined;
    for (let j = 0; j < hedge.list.length; j++) {
      const p = hedge.list[j].pos; let bx = 0, bz = 0, sh = 0, fz = 0; for (const e of hs) { const x = p[0] - e.x, y = p[1] - e.y, z = p[2] - e.z, d = Math.sqrt(x * x + y * y + z * z) || 1, t = n - e.c - d / 110; if (d > e.r || t < 0 || t > 6) continue; const f = (1 - d / e.r) ** 2 * e.k, w = f * (Math.sin(t * 7.5 + j) * Math.exp(-t * 1.3) + 0.8 * Math.exp(-t * 7)); bx += x / d * w; bz += z / d * w; sh += f * Math.exp(-t * 1.1); }
      if (W0) { const x = p[0] - W0[0], z = p[2] - W0[2], d = Math.hypot(x, z) || 1, f = Math.max(0, 1 - d / 20) ** 1.5 * (0.8 + 0.4 * Math.sin(n * 8 + j)); bx += z / d * f * 0.5; bz -= x / d * f * 0.5; sh += f; }
      for (const e of hf) { const d = Math.sqrt((p[0] - e.x) ** 2 + (p[1] - e.y) ** 2 + (p[2] - e.z) ** 2); if (d < e.r + 0.6) fz = Math.max(fz, clamp((n - e.c - d * 0.16) / 1.8) * clamp(1.15 - 0.4 * d / e.r)); }
      a.setXYZW(j, bx, bz, 0.35 * (1 - 0.92 * fz), Math.min(1.6, sh)); c.setZ(j, fz);
    } a.needsUpdate = c.needsUpdate = true;
  }
  B.on('reset', () => { winds.clear(); fly.clear(); for (const L of live) { L.shock.length = L.loss.length = L.frost.length = L.gust.length = 0; L.burn = null; L.deadAt = Infinity; L.busy = true; } if (hedge) { const b = hedge.im.geometry.getAttribute('iB') as THREE.InstancedBufferAttribute; for (let j = 0; j < b.count; j++) b.setW(j, 1e9); hedge.c.fill(-1); b.needsUpdate = true; } });
  // 主相机按远近各画各的；倒影、阴影、俯视图一律用简模
  const main = () => ctx.render.camera; for (const s of sets) { for (const [j, m] of s.far.im.entries()) { const all = s.mine.length, full = m.geometry.index!.count, thin = j ? Math.floor(full * 0.22 / 6) * 6 : full; /* 俯视高度图里叶片是实心的方块，只画两成，树下才是斑驳的暗而不是一团死黑 */ m.onBeforeRender = (_r, _s, c) => { m.count = c === main() ? s.far.n : all; m.geometry.setDrawRange(0, (c as THREE.OrthographicCamera).isOrthographicCamera ? thin : full); }; m.onBeforeShadow = () => { m.count = all; m.geometry.setDrawRange(0, full); }; } for (const m of s.near.im) m.onBeforeRender = (_r, _s, c) => { m.count = c === main() ? s.near.n : 0; }; }
  const write = (h: Half, k: number, L: Life) => { L.mat.toArray(h.im[0].instanceMatrix.array, k * 16); h.attr[0].array.set(L.A, k * 4); h.attr[1].array.set(L.B, k * 4); h.attr[2].array.set(L.C, k * 4); }, flush = (h: Half) => { h.im[0].instanceMatrix.needsUpdate = true; for (const a of h.attr) a.needsUpdate = true; };
  function solve(t: Tree, i: number, L: Life, n: number) {
    const rew = ctx.time.rewinding, A = L.A; let bx = 0, bz = 0, sh = 0; for (let k = L.shock.length - 1; k >= 0; k--) { const e = L.shock[k], a = n - e.t; if (a < 0 || a > 9) { if (a > 70) L.shock.splice(k, 1); continue; } const w = Math.sin(a * 4.6) * Math.exp(-a * 0.62) + 0.35 * Math.sin(a * 11.3) * Math.exp(-a * 1.5), q = Math.hypot(e.x, e.z); bx += e.x * w; bz += e.z * w; sh += q * Math.exp(-a * 0.75) * Math.min(1, a * 9); }
    if (L.gust.length) { const g = gustAt(L.gust, n); bx += g[0]; bz += g[1]; sh += Math.hypot(g[0], g[1]) * 0.9; }
    // 位姿
    const ok = ctx.destruction.bodyPose ? ctx.destruction.bodyPose(t.id, P, Q) : false; if (ok) { L.pos.copy(P); L.quat.copy(Q); } const moved = L.pos.distanceToSquared(t.home) > 1e-3 || Math.abs(L.quat.dot(t.hq)) < 0.9998;
    if (!moved) { L.pos.copy(t.home); L.quat.copy(t.hq); L.deadAt = Infinity; } L.mat.compose(L.pos, L.quat, S.setScalar(t.s)); W.copy(t.centre).applyMatrix4(L.mat);
    if (moved && !rew) { const dt = Math.max(ctx.time.dt, 1e-3), vy = (W.y - L.cy) / dt; if (L.deadAt === Infinity) { L.deadAt = n; shed(i, 0.28, 0.9, 0, 0.5, 0); } else if (L.vy < -2.5 && vy > L.vy * 0.35) shed(i, 0.4, 0.35, 0, 2.2, 0); L.vy = vy; } else L.vy = 0; L.cy = W.y;
    D.set(bx, 0, bz).applyQuaternion(Q.copy(L.quat).invert()); const fz = L.frost.reduce((m, e) => Math.max(m, e.k * clamp((n - e.t) / e.d)), 0), soft = moved ? 0.25 : 1; A[0] = D.x / t.s * soft; A[1] = D.z / t.s * soft; A[2] = (moved ? 0.35 : 1) * (1 - 0.92 * fz); A[3] = Math.min(1.6, sh); L.C[0] = 1 - (1 - L.bare) * (1 - Math.min(0.97, lossAt(L, n))); L.C[2] = fz; L.C[3] = moved ? ctx.destruction.groundHeight(W.x, W.z) : -1e3;
    const b = L.burn; if (b) { L.B[0] = b.o.x; L.B[1] = b.o.y; L.B[2] = b.o.z; L.B[3] = b.t; if (!rew && n >= b.t) { const a = n - b.t; if (!b.fx) { let on = 0; for (const q of live) if (q.burn?.fx?.alive) on++; b.fx = on < 5 ? ctx.fx.spawn('fire', { pos: [W.x, W.y - 1.5 * t.s, W.z], radius: 1.15 * t.s, intensity: 0.85, duration: 7.5, seed: L.C[1] }) : { set() { }, stop() { }, alive: false }; } else if (a < 8) b.fx.set({ pos: [W.x, W.y - 1.5 * t.s, W.z] }); } } else L.B[3] = 1e9;
    L.busy = moved || rew || sh > 0.004 || !!b && n - b.t < 10 || L.frost.some(e => n < e.t + e.d) || L.loss.some(e => n < e.t + e.d) || L.shock.some(e => e.t > n) || L.gust.length > 0 && n - L.gust[L.gust.length - 4] < 2;
  }
  return {
    shrubs(im: THREE.InstancedMesh, list: { pos: V3; s: number }[]) { hedge = { im, list, c: new Float32Array(list.length).fill(-1) }; },
    update() {
      const n = now(), cam = ctx.render.camera.getWorldPosition(D.set(0, 0, 0)), cx = cam.x, cy = cam.y, cz = cam.z; tick++; hedges(n);
      if (!ctx.time.rewinding) for (const [id, p] of winds) for (let i = 0; i < trees.length; i++) { const t = trees[i], L = live[i], x = t.home.x - p[0], z = t.home.z - p[2], d = Math.hypot(x, z) || 1, f = clamp(1 - d / 30); if (f <= 0) continue; const g = L.gust, m = g.length; if (m && n - g[m - 4] < 1 / 12) continue; const w = 1.5 * f ** 1.3, u = 0.75 + 0.35 * Math.sin(n * 2.7 + i) + 0.2 * Math.sin(n * 7.1 + i * 2), dt = m ? Math.min(0.2, n - g[m - 4]) : 0.08, was = m ? g[m - 1] : 0; g.push(n, (z / d - 0.45 * x / d) * w * u, (-x / d - 0.45 * z / d) * w * u, was + (0.93 - was) * Math.min(1, f * f * dt * 0.9)); if (g.length > 4 * 900) g.splice(0, 400); L.busy = true; if (rnd() < f * f * 0.8) { L.mat.compose(L.pos, L.quat, S.setScalar(t.s)); const v = 14 * f; for (let j = 0; j < 4; j++) { W.copy(t.cards[Math.floor(rnd() * t.cards.length)]).applyMatrix4(L.mat); fly.add(n + rnd() * 0.08, W, (z / d - 0.3 * x / d) * v, 2 + rnd() * 5 * f, (-x / d - 0.3 * z / d) * v, rnd()); } } if (id === 'firestorm' && d < 6.5) ignite(i, [p[0], 2.5, p[2]], 0.2); }
      let any = false; const touched = [false, false, false];
      for (let i = 0; i < trees.length; i++) { const t = trees[i], L = live[i]; if (L.busy || (tick + i) % 6 === 0) { const was = L.busy; solve(t, i, L, n); if (was || L.busy) { touched[t.proto] = true; if (sB.getW(i) !== L.B[3] || sC.getZ(i) !== L.C[2]) { sB.setXYZW(i, L.B[0], L.B[1], L.B[2], L.B[3]); sC.setZ(i, L.C[2]); sB.needsUpdate = sC.needsUpdate = true; } } } /* 树墩跟着一起结霜、烧焦 */ const d = Math.hypot(t.home.x - cx, t.home.y + 3 - cy, t.home.z - cz), near = d < (L.near ? NEAR + 2 : NEAR); if (near !== L.near) { L.near = near; dirtyOrder = true; } }
      if (dirtyOrder) { touched.fill(true); dirtyOrder = false; }
      sets.forEach((s, k) => { if (!touched[k]) return; any = true; let a = 0, b = 0; for (const t of s.mine) { const L = live[at.get(t)!]; if (L.near) write(s.near, a++, L); else write(s.far, b++, L); } s.near.n = a; s.far.n = b; for (const t of s.mine) { const L = live[at.get(t)!]; if (L.near) write(s.far, b++, L); } s.near.im[0].visible = s.near.im[1].visible = a > 0; if (a) flush(s.near); flush(s.far); }); void any;
    },
    stats: () => ({ 倒: live.filter(L => L.deadAt !== Infinity).length, 烧: live.filter(L => L.burn).length }), live, fly,
  };
}
/** 空中的落叶：出生时刻加初速决定一生，空气阻力和飘落都有闭式解，落地就贴着地不动。环形缓冲，倒流自动倒放 */
function flyingLeaves(scene: THREE.Scene) {
  const a = new Float32Array(FLY * 4), b = new Float32Array(FLY * 4), c = new Float32Array(FLY); for (let i = 0; i < FLY; i++) a[i * 4 + 3] = 1e9; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = FLY;
  const A = new THREE.InstancedBufferAttribute(a, 4), B = new THREE.InstancedBufferAttribute(b, 4), C = new THREE.InstancedBufferAttribute(c, 1); for (const q of [A, B, C]) q.setUsage(THREE.DynamicDrawUsage); g.setAttribute('fA', A); g.setAttribute('fB', B); g.setAttribute('fG', C);
  const m = new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide, alphaTest: 0.5 }); m.name = 'leaves-fly'; m.customProgramCacheKey = () => 'tree-fly';
  m.onBeforeCompile = s => {
    patchStandard(s as never); s.uniforms.uNow = sharedUniforms.uNow; const V = `{ float e=fB.w, age=uNow-fA.w, k=1.7, vt=.85+.7*fract(e*7.3); vec3 v0=fB.xyz; float land=max(.05,(fA.y-fG+(v0.y+vt)/k)/vt); float a=clamp(age,0.,land), q=(1.-exp(-k*a))/k; vec3 c=fA.xyz+vec3(v0.x*q,(v0.y+vt)*q-vt*a,v0.z*q); float still=step(land,age), fl=smoothstep(0.,.5,a)*(1.-still*0.); c.xz+=vec2(sin(a*3.1+e*40.)-sin(e*40.),cos(a*2.7+e*70.)-cos(e*70.))*.22*fl; c.y=max(c.y,fG+.006+.004*fract(e*31.));
 float s1=.018+.014*fract(e*13.1), th=a*(5.+5.*fract(e*3.7))*(1.-still)+e*9., ph=e*40.+a*2.; vec3 ax=vec3(cos(ph),0.,sin(ph)), up=normalize(mix(vec3(sin(th)*ax.z,cos(th),-sin(th)*ax.x),vec3(.12*sin(e*50.),1.,.12*cos(e*90.)),still)), tx=normalize(ax-up*dot(ax,up)), tz=cross(tx,up); transformed=age<0.?vec3(0.,-50.,0.):c+tx*position.x*s1+tz*position.z*s1*1.9; fN=up; vF=vec3(position.xz,e); }`;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uNow; attribute vec4 fA,fB; attribute float fG; varying vec3 vF; vec3 fN=vec3(0.,1.,0.);').replace('#include <begin_vertex>', `vec3 transformed=position; ${V}\n vNormal=normalize((viewMatrix*vec4(fN,0.)).xyz);`);
    s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec3 vF; ${LEAF}\nvoid main() {`).replace('#include <color_fragment>', 'diffuseColor=leafLook(vF.xy,vF.z);')
      .replace('#include <opaque_fragment>', 'outgoingLight+=diffuseColor.rgb*vec3(.10,.12,.16);\n#include <opaque_fragment>');
  };
  const me = new THREE.Mesh(g, m); me.name = 'leaves-fly'; me.frustumCulled = false; me.userData.reflect = false; me.matrixAutoUpdate = false; scene.add(me); let k = 0;
  return { add(t: number, p: THREE.Vector3, vx: number, vy: number, vz: number, seed: number) { a[k * 4] = p.x; a[k * 4 + 1] = p.y; a[k * 4 + 2] = p.z; a[k * 4 + 3] = t; b[k * 4] = vx; b[k * 4 + 1] = vy; b[k * 4 + 2] = vz; b[k * 4 + 3] = seed; c[k] = groundY(p.x + vx * 0.55, p.z + vz * 0.55); k = (k + 1) % FLY; A.needsUpdate = B.needsUpdate = C.needsUpdate = true; }, clear() { for (let i = 0; i < FLY; i++) a[i * 4 + 3] = 1e9; A.needsUpdate = true; } };
}
