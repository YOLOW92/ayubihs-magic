// 碎渣：拳头到指甲大的混凝土渣、瓷砖片、玻璃碴。不算物理，飞一小段抛物线、弹一下、留在地上当痕迹。
// 每颗的位置只由出生时刻和 now 决定，倒流时自己飞回去。大块的碎块归物理，空中的尘和火星归特效。
import * as THREE from 'three';
import type { Ctx, GameEvents, V3 } from '../core/contracts';
import type { Query } from './query';
import { mulberry, pmul, qrotInv } from './sim/math';
import { kinds, type Kind } from './clutter';
import { boxFaces, clip } from './testAsset';
import type { View } from './view';

const FLY = 3.2;
/** 不规则的小石块、薄片：方块随机削几刀，断面平直带棱角，像真的碎混凝土。几种形状轮着用，再靠缩放和朝向拉开差别 */
function lump(seed: number, flat: number, layer: number, sharp: number, cuts = 3) {
  const r = mulberry(seed), pos: number[] = []; let F = boxFaces([0.55 + r() * 0.45, flat, 0.45 + r() * 0.4]);
  for (let k = 0; k < cuts; k++) { const a = r() * 6.283, b = sharp ? 0 : (r() - 0.5) * 2.2, n: V3 = [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)]; let far = 0; for (const f of F) for (const v of f.v) far = Math.max(far, v[0] * n[0] + v[1] * n[1] + v[2] * n[2]); F = clip(F, n, far * (sharp ? 0.45 + 0.3 * r() : 0.62 + 0.25 * r())); }
  for (const f of F) for (let i = 2; i < f.v.length; i++) pos.push(...f.v[0], ...f.v[i - 1], ...f.v[i]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); const p = g.attributes.position, n = p.count; g.computeVertexNormals(); const uv = new Float32Array(n * 2), u1 = new Float32Array(n * 2), c = new Uint8Array(n * 4), s = r(); for (let i = 0; i < n; i++) { const N = g.attributes.normal, ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i)), k = ay >= ax && ay >= az ? 1 : ax > az ? 0 : 2; uv[i * 2] = (k === 0 ? p.getZ(i) : p.getX(i)) * 0.3 + s; uv[i * 2 + 1] = (k === 1 ? p.getZ(i) : p.getY(i)) * 0.3 + s * 3; // 贴图放大一些，小块上才看得出粗糙
     u1[i * 2] = layer; u1[i * 2 + 1] = s; c[i * 4] = 225; c[i * 4 + 1] = 70; c[i * 4 + 2] = 0; c[i * 4 + 3] = 150; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(u1, 2)); g.setAttribute('color', new THREE.BufferAttribute(c, 4, true)); return g;
}
class Pile {
  mesh: THREE.InstancedMesh; private cap: number; private t: Float64Array; private p: Float32Array; private v: Float32Array; private y: Float32Array; private s: Float32Array; private q: Float32Array; private w: Float32Array;
  /** 环形：head 是下一颗的绝对序号 */ private head = 0; private tail = 0; private lo = 0; private end: Float32Array; private was = 0; private seen = 0; /** 半埋在细料里多深，按自身大小算 */ private sink: Float32Array;
  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, shadow: boolean) { this.cap = cap; this.end = new Float32Array(cap); this.sink = new Float32Array(cap); this.held = new Uint8Array(cap); this.t = new Float64Array(cap); [this.p, this.v, this.w] = [3, 3, 3].map(k => new Float32Array(cap * k)); this.y = new Float32Array(cap); this.s = new Float32Array(cap); this.q = new Float32Array(cap * 4); const m = this.mesh = new THREE.InstancedMesh(geo, mat, cap); m.frustumCulled = false; m.count = 1; m.receiveShadow = true; m.castShadow = shadow; m.userData.reflect = false; // 倒影里看不清，不进反射
    (m.instanceMatrix.array as Float32Array).fill(0); scene.add(m); }
  add(now: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, ground: number, size: number, r: () => number, q?: ArrayLike<number>, sink = 0) {
    const i = this.head % this.cap; this.held[i] = 0; if (this.head - this.tail >= this.cap) { this.tail++; if (this.lo < this.tail) this.lo = this.tail; } this.head++; this.t[i] = now; this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.y[i] = ground + size * 0.3; this.s[i] = size; this.end[i] = 0; this.sink[i] = -0.15 + 0.5 * r();
    const a = r() * 6.283, b = r() * 6.283, c = Math.sqrt(1 - r()), d = Math.sqrt(1 - c * c); this.q.set([d * Math.sin(a), d * Math.cos(a), c * Math.sin(b), c * Math.cos(b)], i * 4); const sp = q ? 5 : 18; this.w.set([(r() - 0.5) * sp, (r() - 0.5) * sp, (r() - 0.5) * sp], i * 3); if (q) { this.q.set(q as Float32Array, i * 4); this.sink[i] = sink; this.y[i] = ground + size * sink; }
  }
  at(now: number) {
    const m = this.mesh.instanceMatrix, A = m.array as Float32Array; let ch = false, i0 = 1e9, i1 = -1; const mark = (i: number) => { ch = true; if (i < i0) i0 = i; if (i > i1) i1 = i; }, zero = (i: number) => { for (let k = 0; k < 15; k++) A[i * 16 + k] = 0; mark(i); };
    while (this.head > this.tail && this.t[(this.head - 1) % this.cap] > now) { this.head--; zero(this.head % this.cap); } if (this.lo > this.head) this.lo = this.head; while (this.lo > this.tail && this.t[(this.lo - 1) % this.cap] + FLY > now) this.lo--;
    const fwd = now >= this.was, w = this.was; this.was = now; for (let n = this.lo; n < this.head; n++) { const i = n % this.cap; if (fwd && this.end[i] && w - this.t[i] > this.end[i]) continue; this.place(i, Math.min(FLY, now - this.t[i]), A); mark(i); } while (this.lo < this.head && this.t[this.lo % this.cap] + FLY <= now) this.lo++;
    // 开头几秒一直留一个看不见的实例：渲染预热时才会把这种画法的着色器编译好，不留到第一次爆炸
    this.mesh.count = Math.max(1, Math.min(this.head, this.cap)); this.mesh.visible = this.head > this.tail || ++this.seen < 900; if (ch) { if (i1 - i0 < this.cap * 0.6) m.addUpdateRange(i0 * 16, (i1 - i0 + 1) * 16); m.needsUpdate = true; }
  }
  private next = 0; /** 搁在构件上的，不跟石堆抬 */ held: Uint8Array;
  /** 石堆涨了或退了：已经落稳的碎石跟着抬，一次看一部分 */
  seat(h: (x: number, z: number) => number, n: number) {
    const m = this.mesh.instanceMatrix, A = m.array as Float32Array, len = this.head - this.tail; if (!len) return; let a = 1e9, b = -1; for (let k = 0; k < Math.min(n, len); k++) { const i = (this.tail + this.next++ % len) % this.cap, o = i * 16 + 12; if (!this.end[i] || this.held[i] || this.was - this.t[i] < this.end[i]) continue; const y = h(A[o], A[o + 2]) + this.s[i] * this.sink[i]; if (Math.abs(y - A[o + 1]) > 0.012) { A[o + 1] = this.y[i] = y; if (i < a) a = i; if (i > b) b = i; } }
    if (b >= 0) { m.addUpdateRange(a * 16, (b - a + 1) * 16); m.needsUpdate = true; }
  }
  private place(i: number, a: number, A: Float32Array) {
    const j = i * 3, g = 9.81, h = Math.max(0, this.p[j + 1] - this.y[i]), v = this.v[j + 1], T = (v + Math.sqrt(v * v + 2 * g * h)) / g, up = Math.min(2.2, (g * T - v) * 0.24), T2 = 2 * up / g, dragX = a < T ? a : T + Math.min(a - T, T2) * 0.45 + Math.max(0, Math.min(0.35, a - T - T2)) * 0.12;
    let y = this.y[i]; if (a < T) y = this.p[j + 1] + v * a - 0.5 * g * a * a; else if (a < T + T2) { const b = a - T; y += up * b - 0.5 * g * b * b; } const x = this.p[j] + this.v[j] * dragX, z = this.p[j + 2] + this.v[j + 2] * dragX;
    // 转到落稳为止，落稳那一刻正好转到 q 记着的朝向
    const e = Math.min(a, T + T2) - T - T2, rx = this.w[j] * e * 0.5, ry = this.w[j + 1] * e * 0.5, rz = this.w[j + 2] * e * 0.5, l = Math.hypot(rx, ry, rz) || 1e-6, sn = Math.sin(l) / l, bx = rx * sn, by = ry * sn, bz = rz * sn, bw = Math.cos(l), k = i * 4, qx = this.q[k], qy = this.q[k + 1], qz = this.q[k + 2], qw = this.q[k + 3];
    this.end[i] = T + T2 + 0.4; const X = bx * qw + bw * qx + by * qz - bz * qy, Y = by * qw + bw * qy + bz * qx - bx * qz, Z = bz * qw + bw * qz + bx * qy - by * qx, W = bw * qw - bx * qx - by * qy - bz * qz, s = this.s[i], o = i * 16;
    A[o] = (1 - 2 * (Y * Y + Z * Z)) * s; A[o + 1] = 2 * (X * Y + Z * W) * s; A[o + 2] = 2 * (X * Z - Y * W) * s; A[o + 4] = 2 * (X * Y - Z * W) * s; A[o + 5] = (1 - 2 * (X * X + Z * Z)) * s; A[o + 6] = 2 * (Y * Z + X * W) * s; A[o + 8] = 2 * (X * Z + Y * W) * s; A[o + 9] = 2 * (Y * Z - X * W) * s; A[o + 10] = (1 - 2 * (X * X + Y * Y)) * s; A[o + 12] = x; A[o + 13] = y; A[o + 14] = z; A[o + 15] = 1;
  }
  /** 刚放进去那颗的绝对序号；配上出生时刻就能认出位子有没有被别人占走 */ get last() { return this.head - 1; }
  born(n: number) { return n >= this.tail && n < this.head ? this.t[n % this.cap] : -1; } landed(n: number, now: number) { const i = n % this.cap; return this.end[i] > 0 && now - this.t[i] > this.end[i]; } size(n: number) { return this.s[n % this.cap]; }
  /** 跟着别的东西走的那些：直接给位姿 */
  pin(n: number, p: ArrayLike<number>, k: number) {
    const i = n % this.cap, o = i * 16, m = this.mesh.instanceMatrix, A = m.array as Float32Array, X = p[3], Y = p[4], Z = p[5], W = p[6], s = this.s[i] * k; A[o] = (1 - 2 * (Y * Y + Z * Z)) * s; A[o + 1] = 2 * (X * Y + Z * W) * s; A[o + 2] = 2 * (X * Z - Y * W) * s; A[o + 4] = 2 * (X * Y - Z * W) * s; A[o + 5] = (1 - 2 * (X * X + Z * Z)) * s; A[o + 6] = 2 * (Y * Z + X * W) * s; A[o + 8] = 2 * (X * Z + Y * W) * s; A[o + 9] = 2 * (Y * Z - X * W) * s; A[o + 10] = (1 - 2 * (X * X + Y * Y)) * s; A[o + 12] = p[0]; A[o + 13] = p[1]; A[o + 14] = p[2]; A[o + 15] = 1; m.addUpdateRange(o, 16); m.needsUpdate = true;
  }
  clear() { this.head = this.tail = this.lo = 0; (this.mesh.instanceMatrix.array as Float32Array).fill(0); this.mesh.count = 1; this.mesh.instanceMatrix.needsUpdate = true; }
}

export function createGrit(ctx: Ctx, view: View, q: Query) {
  const hi = ctx.quality.level === 'high' ? 1 : ctx.quality.level === 'medium' ? 0.6 : 0.3, S = ctx.render.scene, M = ctx.render.cityMaterial('opaque'), G = ctx.render.cityMaterial('glass'), r = mulberry(99);
  const rock = [new Pile(S, lump(1, 0.75, 2, 0), M, Math.round(1500 * hi), false), new Pile(S, lump(2, 0.6, 2, 0), M, Math.round(1500 * hi), false), new Pile(S, lump(3, 0.9, 1, 0), M, Math.round(1000 * hi), false)],
    /** 石堆面上的碎石，5 到 40 厘米：填在大块和细料之间的那一档 */ stone = [new Pile(S, lump(11, 0.8, 2, 0, 5), M, Math.round(2200 * hi), false), new Pile(S, lump(12, 0.42, 2, 0, 4), M, Math.round(2200 * hi), false), new Pile(S, lump(13, 0.65, 1, 0, 4), M, Math.round(1500 * hi), false), new Pile(S, lump(14, 0.3, 2, 0, 4), M, Math.round(1500 * hi), false)], tile = new Pile(S, lump(4, 0.13, 3, 0), M, Math.round(700 * hi), false), brick = new Pile(S, lump(5, 0.7, 6, 0), M, Math.round(500 * hi), false), shard = new Pile(S, lump(6, 0.07, 31, 1), G, Math.round(1800 * hi), false), bits: { k: Kind; pile: Pile }[] = kinds().map(k => ({ k, pile: new Pile(S, k.geo, M, Math.round(k.cap * hi), false) })), W = bits.reduce((a, b) => a + b.k.w, 0), all = [...rock, tile, brick, shard, ...stone, ...bits.map(b => b.pile)]; let budget = 0, frame = -1;
  const throwOut = (P: (i: number) => Pile, n: number, pos: V3, vel: V3, spread: number, speed: number, size: number) => {
    if (ctx.time.frame !== frame) { frame = ctx.time.frame; budget = 110; } n = Math.min(Math.round(n * hi), budget); budget -= n;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, k = Math.sqrt(r()), x = pos[0] + Math.cos(a) * k * spread, z = pos[2] + Math.sin(a) * k * spread, y = Math.max(0.05, pos[1] + (r() - 0.5) * spread), b = r() * 6.283, sp = speed * (0.3 + r()), vx = Math.max(-14, Math.min(14, vel[0] * 0.7)) + Math.cos(b) * sp, vz = Math.max(-14, Math.min(14, vel[2] * 0.7)) + Math.sin(b) * sp, vy = Math.max(-8, Math.min(7, vel[1] * 0.6)) + r() * speed * 0.7;
      const g0 = q.height(x, z), T = (vy + Math.sqrt(Math.max(0, vy * vy + 19.62 * Math.max(0, y - g0)))) / 9.81, lx = x + vx * T, lz = z + vz * T, n0 = q.inside(lx, lz); if (n0 && view.owner[n0.base] === -1 && r() < 0.8) continue; // 落在楼里的看不见，省了
      P(i).add(ctx.time.now + r() * 0.05, x, y, z, vx, vy, vz, q.height(lx, lz), size * (0.35 + 1.3 * r() ** 2.2), r);
    }
  };
  const B = ctx.bus, on = <K extends keyof GameEvents>(k: K, f: (e: GameEvents[K]) => void) => B.on(k, e => { if (!ctx.time.rewinding) f(e); });
  on('fracture', e => { const m = e.mat, k = m === 'tile' ? 1 : m === 'brick' ? 2 : m === 'concrete' ? 0 : -1; if (k < 0) return; throwOut(i => (k === 1 && i % 3 ? tile : k === 2 && i % 4 ? brick : rock[i % 3]), 5 + e.size * 9 + Math.min(14, e.count), e.pos, e.vel, 0.4 + e.size * 0.6, 2.6, 0.042); });
  on('glass', e => throwOut(() => shard, 6 + Math.min(44, e.area * 11), e.pos, [e.vel[0] + e.normal[0] * 1.2, e.vel[1], e.vel[2] + e.normal[2] * 1.2], 0.3 + Math.sqrt(e.area) * 0.45, 1.5, 0.032));
  on('impact', e => { if (e.energy > 2e4 && (e.mat === 'concrete' || e.mat === 'tile' || e.mat === 'brick')) throwOut(i => rock[i % 3], Math.min(9, 2 + Math.log10(e.energy / 2e4) * 3), e.pos, [0, 1, 0], 0.7, 3, 0.035); });
  /** 加载时空跑一遍，免得第一次爆炸才编译 */
  const warm = () => { for (let k = 0; k < 30; k++) { frame = -1; throwOut(i => all[i % all.length], 60, [0, 5, 0], [1, 1, 1], 2, 3, 0.05); for (let j = 0; j < 4; j++) for (const p of all) p.at(ctx.time.now + j * 0.3); for (const p of all) p.at(-1); } for (const p of all) { p.clear(); p.at(ctx.time.now); } };
  /** 一笔细料落地：在石堆面上撒几块看得清形状的碎石，靠边的滚远一点 */
  const spill = (x: number, z: number, f: number, R: number) => {
    const n = Math.min(12, Math.round((1.2 + f * 24) * hi + r() * 0.9)); for (let i = 0; i < n; i++) {
      const a = r() * 6.283, d = R * (0.2 + 1.15 * r()), px = x + Math.cos(a) * d * 0.5, pz = z + Math.sin(a) * d * 0.5, s = 0.035 + 0.3 * r() ** 3.2, far = r() < 0.18 ? 2.5 : 1, vx = Math.cos(a) * d * 0.9 * far, vz = Math.sin(a) * d * 0.9 * far, g0 = q.height(px, pz), lx = px + vx * 0.75, lz = pz + vz * 0.75;
      stone[(r() * 4) | 0].add(ctx.time.now, px, g0 + 0.35, pz, vx, 0.8 + r(), vz, q.height(lx, lz) - s * 0.25, s, r);
    }
  };
  /** 细料里夹着的零碎：钢筋斜插着露出半截，板子顺着坡面趴着 */
  const Q4 = new Float32Array(4), litter = (x: number, z: number, f: number, R: number) => {
    if (spots.length < 1600) spots.push(x, z); lastT = ctx.time.now; let n = Math.floor((0.25 + f * 1.1) * hi + r()); while (n-- > 0) {
      let u = r() * W, b = bits[0]; for (const c of bits) { b = c; if ((u -= c.k.w) < 0) break; } const k = b.k, a = r() * 6.283, d = R * 0.9 * Math.sqrt(r()), px = x + Math.cos(a) * d * 0.4, pz = z + Math.sin(a) * d * 0.4, vx = Math.cos(a) * d * 0.8, vz = Math.sin(a) * d * 0.8, lx = px + vx * 0.8, lz = pz + vz * 0.8, h = q.height(lx, lz), s = 0.8 + 0.5 * r(), yaw = r() * 6.283, t = k.tilt[0] + (k.tilt[1] - k.tilt[0]) * r() ** 1.8; let pitch = t, roll = k.flat ? (r() - 0.5) * 0.25 : r() * 6.283;
      const g = 0.45, cy = Math.cos(yaw), sy = Math.sin(yaw), ex = (q.height(lx + cy * g, lz - sy * g) - q.height(lx - cy * g, lz + sy * g)) / (2 * g), ez = (q.height(lx + sy * g, lz + cy * g) - q.height(lx - sy * g, lz - cy * g)) / (2 * g); if (k.flat) { pitch = Math.atan(ex) + t * (r() < 0.5 ? -1 : 1); roll -= Math.atan(ez); if (r() < 0.4) roll += Math.PI; }
      // 绕 y 转 yaw，再绕自己的 z 抬 pitch，再绕自己的 x 滚 roll
      const c1 = Math.cos(yaw / 2), s1 = Math.sin(yaw / 2), c2 = Math.cos(pitch / 2), s2 = Math.sin(pitch / 2), c3 = Math.cos(roll / 2), s3 = Math.sin(roll / 2), X = s1 * s2, Y = s1 * c2, Z = c1 * s2, w = c1 * c2; Q4[0] = X * c3 + w * s3; Q4[1] = Y * c3 + Z * s3; Q4[2] = Z * c3 - Y * s3; Q4[3] = w * c3 - X * s3;
      const lift = k.flat ? k.thick : k.thick + Math.sin(Math.min(1.57, Math.abs(pitch))) * k.half * (0.25 + 0.6 * r()); b.pile.add(ctx.time.now + r() * 0.1, px, q.height(px, pz) + 0.4, pz, vx, 0.6 + 1.2 * r(), vz, h, s, r, Q4, lift);
    }
  };
  /** 塌完停稳以后，灰里再落下一批零碎，搁在最上面那些板、梁、墙块上。从此跟着那一块走：再炸飞了就不见，倒流回来又在 */
  interface Rider { pile: Pile; n: number; t: number; part: number; own: number; pose: Float64Array; l: Float64Array; off: boolean }
  const riders: Rider[] = [], spots: number[] = [], At = new THREE.Vector3(), Nn = new THREE.Vector3(), Up = new THREE.Vector3(0, 1, 0), Qa = new THREE.Quaternion(), Qb = new THREE.Quaternion(), P7 = new Float64Array(7), W7 = new Float64Array(7); let lastT = -1e9, todo = 0;
  const topping = (now: number) => {
    if (todo <= 0) { if (spots.length > 60 && now - lastT > 1.2) todo = Math.round(Math.min(190, spots.length * 0.4) * hi); return; }
    for (let k = 0; k < 2 && todo > 0; k++) {
      todo--; const i = Math.floor(r() * spots.length / 2) * 2, x = spots[i] + (r() - 0.5) * 4, z = spots[i + 1] + (r() - 0.5) * 4, part = q.top(x, z, 16, At, Nn); if (part < 0 || Nn.y < 0.55 || view.owner[part] < 0) continue; const small = r() < 0.45; let pile: Pile, s: number, lift: number, flat = true, tilt = 0;
      if (small) { pile = stone[(r() * 4) | 0]; s = 0.035 + 0.13 * r() ** 2; lift = s * 0.35; } else { let u = r() * W, b = bits[0]; for (const c of bits) { b = c; if ((u -= c.k.w) < 0) break; } pile = b.pile; s = 0.8 + 0.4 * r(); flat = b.k.flat; tilt = flat ? 0 : b.k.half > 0.6 ? 0.12 * r() : b.k.tilt[1] * r(); lift = b.k.thick + Math.sin(tilt) * b.k.half * 0.5; }
      Qa.setFromUnitVectors(Up, Nn); Qb.setFromAxisAngle(Up, r() * 6.283); Qa.multiply(Qb); Qb.set(0, 0, Math.sin(tilt / 2), Math.cos(tilt / 2)); Qa.multiply(Qb); if (!flat || small) { const a = r() * 6.283; Qb.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2)); Qa.multiply(Qb); }
      At.addScaledVector(Nn, lift * s); Q4[0] = Qa.x; Q4[1] = Qa.y; Q4[2] = Qa.z; Q4[3] = Qa.w; pile.add(now, At.x, At.y + 1.5 + 2 * r(), At.z, 0, -1, 0, At.y, s, r, Q4, 0); const n = pile.last; pile.held[n % pile.mesh.instanceMatrix.count] = 1;
      const R: Rider = { pile, n, t: pile.born(n), part, own: view.owner[part], pose: new Float64Array(7), l: new Float64Array(7), off: false }; view.partPose(part, R.pose); qrotInv(R.l, 0, R.pose, 3, At.x - R.pose[0], At.y - R.pose[1], At.z - R.pose[2]); Qb.set(-R.pose[3], -R.pose[4], -R.pose[5], R.pose[6]).multiply(Qa); R.l[3] = Qb.x; R.l[4] = Qb.y; R.l[5] = Qb.z; R.l[6] = Qb.w; riders.push(R);
    } if (todo <= 0) spots.length = 0;
  };
  /** 画面摆好以后调：垫在底下的那块动了，上面的跟着动 */
  const ride = (now: number) => {
    let w = 0; for (const R of riders) {
      if (R.pile.born(R.n) !== R.t) { if (R.t <= now) continue; continue; } riders[w++] = R; const gone = view.owner[R.part] !== R.own; if (gone) { if (!R.off) { R.off = true; R.pile.pin(R.n, W7, 0); } continue; } view.partPose(R.part, P7); let d = 0; for (let k = 0; k < 7; k++) d += Math.abs(P7[k] - R.pose[k]); if (d < 1e-5 && !R.off || !R.pile.landed(R.n, now) && !R.off) continue; R.off = false; R.pose.set(P7); pmul(W7, 0, P7, 0, R.l, 0); R.pile.pin(R.n, W7, 1);
    } riders.length = w;
  };
  let turn = 0; const hAt = (x: number, z: number) => q.height(x, z), seat = () => { const k = turn++ % 4, b = bits[turn % bits.length]; b.pile.seat(hAt, 90); stone[k].seat(hAt, 380); };
  return { warm, spill, litter, seat, ride, topping, /** 倒流开始：没撒完的作废 */ stop() { spots.length = 0; todo = 0; }, at(now: number) { for (const p of all) p.at(now); }, clear() { for (const p of all) p.clear(); riders.length = spots.length = todo = 0; }, count: () => all.reduce((s, p) => s + p.mesh.count, 0) };
}
