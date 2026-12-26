// 主线程自己的射线和角色碰撞。只用盒子：按楼的包围盒粗筛，再逐块精算，几千块也就几十微秒，不用等物理线程
import * as THREE from 'three';
import type { Destruction, Hit, MatKind, V3 } from '../core/contracts';
import { HIDDEN, MATS, MAX_BODIES, REST, SINGLE } from './defs';
import { carve, footOf, type SBox } from './carve';
import { obbExt, pmul, qrot, qrotInv } from './sim/math';
import type { Inst, View } from './view';

const L = new Float64Array(3), D = new Float64Array(3), P = new Float64Array(7), N = new Float64Array(3), E = new Float64Array(3), best = { t: 0, part: -1, body: -1, nx: 0, ny: 1, nz: 0 };
const SP = new Float64Array(7), SH = new Float64Array(3), SE = new Float64Array(3);
const TO = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), LO = new THREE.Vector3(), LD = new THREE.Vector3();
const cl = (v: number) => { const i = Math.floor(v / 4) + 32; return i < 0 ? 0 : i > 63 ? 63 : i; };
interface Box { p: Float64Array; h: Float32Array; e: number[]; mat: MatKind }
export class Query {
  ground: { x0: number; z0: number; step: number; nx: number; nz: number; y: ArrayLike<number>; scale: number } | null = null; boxes: Box[] = [];
  /** 静止构件的平面网格，4 米一格，只在摆放时建一次；查的时候跳过已经离开原位的 */
  private cells: (number[] | undefined)[] = new Array(4096); private stamp = new Int32Array(0); private tick = 0; private stampB = new Int32Array(MAX_BODIES); private tickB = 0;
  constructor(private v: View) {} /** 碎石堆高多少，算进脚下的高度 */ pile: ((x: number, z: number) => number) | null = null;
  /** 有门洞的墙、楼梯：不拿整件外框挡人，用原型里给的几个小盒子（件号 → 原型的 solid） */ private solid = new Map<number, number[][]>();
  /** 拿这件的位姿 p[i…] 逐个摆好小盒子，交给 f */
  private each(S: number[][], p: ArrayLike<number>, i: number, f: () => void) { for (const b of S) { qrot(SP, 0, p as Float64Array, i + 3, b[0], b[1], b[2]); SP[0] += p[i]; SP[1] += p[i + 1]; SP[2] += p[i + 2]; for (let k = 3; k < 7; k++) SP[k] = p[i + k]; SH[0] = b[3]; SH[1] = b[4]; SH[2] = b[5]; f(); } }
  index(n: Pick<Inst, 'base' | 'nP' | 'L'>) { const J = n.L.json; J.pieces.forEach((q, i) => { const S = J.protos[q.p].solid; if (S) this.solid.set(n.base + i, S); }); const A = this.v.aabb; for (let p = n.base; p < n.base + n.nP; p++) { if (this.v.thin[p]) continue; const i = p * 6, x0 = cl(A[i]), x1 = cl(A[i + 3]), z0 = cl(A[i + 2]), z1 = cl(A[i + 5]); for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) (this.cells[z * 64 + x] ??= []).push(p); } if (this.stamp.length < this.v.owner.length) this.stamp = new Int32Array(this.v.owner.length); if (n.nP > 200 && this.raw.length) this.rebuild(); }
  private raw: SBox[] = [];
  addStatic(b: SBox[]) { this.raw.push(...b); this.rebuild(); }
  /** 楼摆好以后再挖一次盒子（见 carve.ts） */
  rebuild() { this.boxes.length = 0; const F = this.v.insts.filter(i => i).map(i => footOf(i.L.def, [i.pose[0], i.pose[1], i.pose[2]], 2 * Math.atan2(i.pose[4], i.pose[6]))).filter(f => f !== null); for (const o of carve(this.raw, F)) { const p = new Float64Array([...o.pos, 0, Math.sin((o.yaw ?? 0) / 2), 0, Math.cos((o.yaw ?? 0) / 2)]), e = new Float64Array(3); obbExt(e, p, 3, o.half[0], o.half[1], o.half[2]); this.boxes.push({ p, h: new Float32Array(o.half), e: [...e], mat: o.mat ?? 'concrete' }); }
    this.boxAt.fill(undefined); this.boxFar.length = 0; this.boxes.forEach((b, i) => { const x0 = b.p[0] - b.e[0], x1 = b.p[0] + b.e[0], z0 = b.p[2] - b.e[2], z1 = b.p[2] + b.e[2]; if (x0 < -128 || z0 < -128 || x1 > 128 || z1 > 128) { this.boxFar.push(i); return; } for (let z = cl(z0); z <= cl(z1); z++) for (let x = cl(x0); x <= cl(x1); x++) (this.boxAt[z * 64 + x] ??= []).push(i); }); this.stampX = new Int32Array(this.boxes.length); }
  /** 不可破坏的盒子也按 4 米一格放好，伸出 ±128 米的另列 */ private boxAt: (number[] | undefined)[] = new Array(4096); private boxFar: number[] = []; private stampX = new Int32Array(0);
  height(x: number, z: number) { const g = this.land(x, z), p = this.pile ? this.pile(x, z) * 0.95 : 0; return g + (this.rise ? Math.max(p, this.rise.rise(x, z, g)) : p); }
  /** 陨石坑翻起来的土圈、坑里的大石头（spells/pit.ts） */ rise: Parameters<NonNullable<Destruction['setRise']>>[0] | null = null;
  /** 路面本身的高度 */
  land(x: number, z: number) {
    const g = this.ground; if (!g) return 0; const u = (x - g.x0) / g.step, w = (z - g.z0) / g.step, i = Math.floor(u), j = Math.floor(w); if (i < 0 || j < 0 || i >= g.nx - 1 || j >= g.nz - 1) return 0; const a = u - i, b = w - j, k = j * g.nx + i;
    return ((g.y[k] * (1 - a) + g.y[k + 1] * a) * (1 - b) + (g.y[k + g.nx] * (1 - a) + g.y[k + g.nx + 1] * a) * b) * g.scale;
  }
  /** 射线对一个有向盒，近于 best.t 就记下。内部起点不算 */
  private ray(p: ArrayLike<number>, i: number, h: ArrayLike<number>, j: number, o: THREE.Vector3, d: THREE.Vector3, part: number, body: number) { const S = part >= 0 ? this.solid.get(part) : undefined; if (S) this.each(S, p, i, () => this.ray1(SP, 0, SH, 0, o, d, part, body)); else this.ray1(p, i, h, j, o, d, part, body); }
  private ray1(p: ArrayLike<number>, i: number, h: ArrayLike<number>, j: number, o: THREE.Vector3, d: THREE.Vector3, part: number, body: number) {
    qrotInv(L, 0, p as Float64Array, i + 3, o.x - p[i], o.y - p[i + 1], o.z - p[i + 2]); qrotInv(D, 0, p as Float64Array, i + 3, d.x, d.y, d.z); let t0 = -1e9, t1 = 1e9, ax = 0, sg = 1;
    for (let k = 0; k < 3; k++) { if (Math.abs(D[k]) < 1e-9) { if (Math.abs(L[k]) > h[j + k]) return; continue; } const q = 1 / D[k]; let a = (-h[j + k] - L[k]) * q, b = (h[j + k] - L[k]) * q, s = -1; if (a > b) { const c = a; a = b; b = c; s = 1; } if (a > t0) { t0 = a; ax = k; sg = s; } if (b < t1) t1 = b; if (t0 > t1) return; }
    if (t0 < 0 || t0 >= best.t) return; best.t = t0; best.part = part; best.body = body; qrot(N, 0, p as Float64Array, i + 3, ax === 0 ? sg : 0, ax === 1 ? sg : 0, ax === 2 ? sg : 0); best.nx = N[0]; best.ny = N[1]; best.nz = N[2];
  }
  cast(o: THREE.Vector3, d: THREE.Vector3, max: number, dynamic = true): Hit | null {
    const v = this.v; best.t = max; best.part = best.body = -1; let what: Hit['kind'] = 'ground', mat: MatKind = 'asphalt';
    if (d.y < -1e-6) { let t = -o.y / d.y; for (let k = 0; k < 3; k++) t = (this.height(o.x + d.x * t, o.z + d.z * t) - o.y) / d.y; if (t >= 0 && t < best.t) { best.t = t; best.nx = 0; best.ny = 1; best.nz = 0; best.part = -2; } }
    const ix = 1 / (d.x || 1e-12), iy = 1 / (d.y || 1e-12), iz = 1 / (d.z || 1e-12), slab = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => { const a = (x0 - o.x) * ix, b = (x1 - o.x) * ix, c = (y0 - o.y) * iy, e = (y1 - o.y) * iy, f = (z0 - o.z) * iz, g = (z1 - o.z) * iz, n = Math.max(Math.min(a, b), Math.min(c, e), Math.min(f, g)), m = Math.min(Math.max(a, b), Math.max(c, e), Math.max(f, g)); return m >= Math.max(0, n) && n < best.t; };
    const box = (i: number) => { const b = this.boxes[i]; const q = b.p, t = best.t; if (!slab(q[0] - b.e[0], q[1] - b.e[1], q[2] - b.e[2], q[0] + b.e[0], q[1] + b.e[1], q[2] + b.e[2])) return; this.ray(q, 0, b.h, 0, o, d, -1, -1); if (best.t < t) { what = 'static'; mat = b.mat; } }; for (const i of this.boxFar) box(i);
    const body = (b: number) => { const j = b * 8, c = b * 3, x = v.cen[c] - o.x, y = v.cen[c + 1] - o.y, z = v.cen[c + 2] - o.z, t = x * d.x + y * d.y + z * d.z, r = v.rad[b]; if (t < -r || t - r > best.t || x * x + y * y + z * z - t * t > r * r) return; const L = v.parts[b]!;
      if (L.length < 4) { for (const p of L) { if (v.thin[p]) continue; v.partPose(p, P); this.ray(P, 0, v.half, p * 3, o, d, p, b); } return; }
      // 几百件连着的大块：把射线换到它的坐标里，按包围球先筛，不逐件算世界位姿
      qrotInv(P, 0, v.now, j + 3, o.x - v.now[j], o.y - v.now[j + 1], o.z - v.now[j + 2]); qrotInv(P, 3, v.now, j + 3, d.x, d.y, d.z); LO.set(P[0], P[1], P[2]); LD.set(P[3], P[4], P[5]); const hit0 = best.part, l = v.loc, h = v.half;
      for (const p of L) { if (v.thin[p]) continue; if (v.owner[p] & SINGLE) { v.partPose(p, P); this.ray(P, 0, h, p * 3, o, d, p, b); continue; } const i = p * 7, q = p * 3, a = l[i] - LO.x, c = l[i + 1] - LO.y, e = l[i + 2] - LO.z, u = a * LD.x + c * LD.y + e * LD.z, R2 = h[q] * h[q] + h[q + 1] * h[q + 1] + h[q + 2] * h[q + 2]; if (a * a + c * c + e * e - u * u > R2 || u * u > (best.t + 4) * (best.t + 4) + R2) continue; this.ray(l, i, h, q, LO, LD, p, b); }
      if (best.part !== hit0 && best.body === b) { qrot(N, 0, v.now, j + 3, best.nx, best.ny, best.nz); best.nx = N[0]; best.ny = N[1]; best.nz = N[2]; } };
    if (dynamic) for (const b of v.wide) body(b); const TB = ++this.tickB, SB = this.stampB; let nx = -9, nz = -9;
    // 沿射线走平面网格（DDA），碰到更近的就不再往远走
    const A = v.aabb, T = ++this.tick; let gx = Math.floor(o.x / 4) + 32, gz = Math.floor(o.z / 4) + 32; const sx = d.x > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1, tdx = Math.abs(4 * ix), tdz = Math.abs(4 * iz); let tx = ((gx - 32 + (sx > 0 ? 1 : 0)) * 4 - o.x) * ix, tz = ((gz - 32 + (sz > 0 ? 1 : 0)) * 4 - o.z) * iz, t = 0;
    for (let k = 0; k < 160 && t < best.t; k++) {
      if (dynamic && gx > -2 && gx < 65 && gz > -2 && gz < 65) for (let v0 = Math.max(0, gz - 1), v1 = Math.min(63, gz + 1); v0 <= v1; v0++) for (let u = Math.max(0, gx - 1), u1 = Math.min(63, gx + 1); u <= u1; u++) { if (Math.abs(u - nx) < 2 && Math.abs(v0 - nz) < 2) continue; const G = v.grid[v0 * 64 + u]; if (G) for (const b of G) if (SB[b] !== TB) { SB[b] = TB; body(b); } } nx = gx; nz = gz;
      if (gx >= 0 && gx < 64 && gz >= 0 && gz < 64) { const X = this.boxAt[gz * 64 + gx]; if (X) for (const i of X) if (this.stampX[i] !== T) { this.stampX[i] = T; box(i); } const C = this.cells[gz * 64 + gx]; if (C) for (const p of C) { if (this.stamp[p] === T) continue; this.stamp[p] = T; if (v.owner[p] === REST) { const i = p * 6; if (slab(A[i], A[i + 1], A[i + 2], A[i + 3], A[i + 4], A[i + 5])) this.ray(v.rest, p * 7, v.half, p * 3, o, d, p, -1); } else for (let c = v.chunk0[p]; c < v.chunk0[p] + v.chunkN[p]; c++) if (v.owner[c] === REST) { const i = c * 6; if (slab(A[i], A[i + 1], A[i + 2], A[i + 3], A[i + 4], A[i + 5])) this.ray(v.rest, c * 7, v.half, c * 3, o, d, c, -1); } } }
      else if ((gx < 0 && sx < 0) || (gx > 63 && sx > 0) || (gz < 0 && sz < 0) || (gz > 63 && sz > 0)) break;
      if (tx < tz) { t = tx; tx += tdx; gx += sx; } else { t = tz; tz += tdz; gz += sz; }
    }
    if (best.part === -1 && what === 'ground') return null; if (best.part >= 0) { what = best.body >= 0 ? 'body' : 'piece'; mat = MATS[v.mat[best.part]]; }
    return { point: o.clone().addScaledVector(d, best.t), normal: new THREE.Vector3(best.nx, best.ny, best.nz), distance: best.t, mat, kind: what, id: best.body >= 0 ? best.body : best.part >= 0 ? best.part : -1 };
  }

  /** 从天上往下看 (x,z)：最上面是哪块、落点和法线。没碰到构件（是路面、碎料堆）返回 -1 */
  top(x: number, z: number, from: number, at: THREE.Vector3, n: THREE.Vector3) { const h = this.cast(TO.set(x, from, z), DOWN, from + 4); if (!h) return -2; at.copy(h.point); n.copy(h.normal); return h.kind === 'ground' ? -1 : h.kind === 'static' ? -2 : best.part; }
  /** (x,z) 处从 y 往下，还站着的楼有没有挡着（给散落的碎渣找落点，只看完整的板） */
  inside(x: number, z: number) { for (const n of this.v.insts) if (n && n.nP > 200 && x > n.min[0] && x < n.max[0] && z > n.min[2] && z < n.max[2]) return n; return null; }

  // ---- 角色 ----
  private cp = new Float64Array(64 * 7); private ch = new Float32Array(64 * 3); private n = 0;
  private addC(p: ArrayLike<number>, i: number, h: ArrayLike<number>, j: number) { if (this.n >= 64) return; for (let k = 0; k < 7; k++) this.cp[this.n * 7 + k] = p[i + k]; for (let k = 0; k < 3; k++) this.ch[this.n * 3 + k] = h[j + k]; this.n++; }
  /** 一件放进名单。有小盒子的逐个放，离得远的不放（名单只有 64 格） */
  private addP(q: number, p: ArrayLike<number>, i: number, x: number, z: number, r: number, y0: number, y1: number) { const S = this.solid.get(q); if (!S) { this.addC(p, i, this.v.half, q * 3); return; } this.each(S, p, i, () => { obbExt(SE, SP, 3, SH[0], SH[1], SH[2]); if (Math.abs(SP[0] - x) < SE[0] + r && Math.abs(SP[2] - z) < SE[2] + r && SP[1] - SE[1] < y1 && SP[1] + SE[1] > y0) this.addC(SP, 0, SH, 0); }); }
  private gather(x: number, y: number, z: number, r: number, hgt: number) {
    const v = this.v, A = v.aabb; this.n = 0; const x0 = x - r, x1 = x + r, y0 = y - 0.6, y1 = y + hgt, z0 = z - r, z1 = z + r, hit = (i: number) => A[i] < x1 && A[i + 3] > x0 && A[i + 1] < y1 && A[i + 4] > y0 && A[i + 2] < z1 && A[i + 5] > z0;
    const T = ++this.tick, box = (i: number) => { if (this.stampX[i] === T) return; this.stampX[i] = T; const b = this.boxes[i]; if (Math.abs(b.p[0] - x) < b.e[0] + r && Math.abs(b.p[2] - z) < b.e[2] + r && b.p[1] - b.e[1] < y1 && b.p[1] + b.e[1] > y0) this.addC(b.p, 0, b.h, 0); }; this.boxFar.forEach(box); if (this.rise) for (const s of this.rise.rocks(x, z, r)) if (s.p[1] - s.h[1] < y1 && s.p[1] + s.h[1] > y0) this.addC(s.p, 0, s.h, 0);
     for (let cz = cl(z0), ez = cl(z1); cz <= ez; cz++) for (let cx = cl(x0), ex = cl(x1); cx <= ex; cx++) { this.boxAt[cz * 64 + cx]?.forEach(box); const C = this.cells[cz * 64 + cx]; if (C) for (const p of C) { if (this.stamp[p] === T) continue; this.stamp[p] = T; const w = v.owner[p]; if (w === REST) { if (hit(p * 6)) this.addP(p, v.rest, p * 7, x, z, r, y0, y1); } else if (v.chunkN[p]) for (let c = v.chunk0[p]; c < v.chunk0[p] + v.chunkN[p]; c++) if (v.owner[c] === REST && hit(c * 6)) this.addC(v.rest, c * 7, v.half, c * 3); } }
    const near = (b: number) => { const j = b * 8, c = b * 3, R = v.rad[b] + r; if (Math.abs(v.cen[c] - x) > R || Math.abs(v.cen[c + 2] - z) > R || v.cen[c + 1] - R > y1 || v.cen[c + 1] + R < y0) return; const L = v.parts[b]!, big = L.length > 8, l = v.loc, h = v.half; if (big) qrotInv(E, 0, v.now, j + 3, x - v.now[j], (y0 + y1) / 2 - v.now[j + 1], z - v.now[j + 2]); const ex = E[0], ey = E[1], ez = E[2], reach = r + (y1 - y0) / 2;
      for (const p of L) { if (v.thin[p]) continue; if (big && !(v.owner[p] & SINGLE)) { const i = p * 7, q = p * 3, k = reach + h[q] + h[q + 1] + h[q + 2]; if ((l[i] - ex) ** 2 + (l[i + 1] - ey) ** 2 + (l[i + 2] - ez) ** 2 > k * k) continue; } v.partPose(p, P); obbExt(E, P, 3, v.half[p * 3], v.half[p * 3 + 1], v.half[p * 3 + 2]); if (Math.abs(P[0] - x) < E[0] + r && Math.abs(P[2] - z) < E[2] + r && P[1] - E[1] < y1 && P[1] + E[1] > y0) this.addP(p, P, 0, x, z, r, y0, y1); } };
    for (const b of v.wide) near(b); for (let cz = cl(z0 - 4), ez = cl(z1 + 4); cz <= ez; cz++) for (let cx = cl(x0 - 4), ex = cl(x1 + 4); cx <= ex; cx++) { const G = v.grid[cz * 64 + cx]; if (G) for (const b of G) near(b); }
  }
  /** (x,z) 处从 top 往下看到的最高支撑面，不低于 low */
  private floor(x: number, z: number, top: number, low: number) {
    let h = Math.max(low - 1, this.height(x, z)); for (let i = 0; i < this.n; i++) { const p = i * 7, q = i * 3; qrotInv(L, 0, this.cp, p + 3, x - this.cp[p], top - this.cp[p + 1], z - this.cp[p + 2]); qrotInv(D, 0, this.cp, p + 3, 0, -1, 0); let a = -1e9, b = 1e9; for (let k = 0; k < 3; k++) { const s = this.ch[q + k]; if (Math.abs(D[k]) < 1e-9) { if (Math.abs(L[k]) > s) { b = -1e9; break; } continue; } const u = (-s - L[k]) / D[k], w = (s - L[k]) / D[k]; a = Math.max(a, Math.min(u, w)); b = Math.min(b, Math.max(u, w)); } if (a > b || a < 0) continue; const y = top - a; if (y > h && y >= low) h = y; } return h;
  }
  grounded = false; private climb = -1e9; private cx = 0; private cz = 0; private hold = 0;
  /** pos 是脚底。胶囊下面 STEP 高的一段不参与横向碰撞，改由"脚下有多高"托着走：路缘、碎块自然上得去，也不会卡在缝里 */
  move(pos: THREE.Vector3, delta: THREE.Vector3, r: number, height: number) {
    const STEP = 0.42, dist = Math.hypot(delta.x, delta.z);
    if (this.climb > -1e8) { // 正在往上爬：方向没变就继续，到顶以后给十几步不下坠，好迈上去
      if (dist > 1e-4 && delta.y <= 0.001 && (delta.x * this.cx + delta.z * this.cz) / dist > 0.5) { pos.y += Math.min(0.05, Math.max(0, this.climb - pos.y)); if (pos.y >= this.climb - 0.06) { this.climb = -1e9; this.hold = 14; } this.grounded = true; return { grounded: true }; } this.climb = -1e9;
    }
    const n = Math.max(1, Math.min(8, Math.ceil(dist / (r * 0.6)))); this.gather(pos.x + delta.x / 2, pos.y + Math.min(0, delta.y), pos.z + delta.z / 2, r + dist / 2 + 0.15, height + Math.abs(delta.y)); let stuck = 0; const x0 = pos.x, z0 = pos.z;
    for (let s = 0; s < n; s++) {
      pos.x += delta.x / n; pos.z += delta.z / n;
      for (let it = 0; it < 4; it++) {
        let moved = false; for (let i = 0; i < this.n; i++) {
          const p = i * 7, q = i * 3; if (Math.max(this.ch[q], this.ch[q + 1], this.ch[q + 2]) < 0.22) continue; // 小碎块踢得开
          // 胶囊轴上取离盒心最近的点，横着推出去
          const lo = pos.y + STEP + r * 0.5, hi = Math.max(lo, pos.y + height - r), y = Math.max(lo, Math.min(hi, this.cp[p + 1])); qrotInv(L, 0, this.cp, p + 3, pos.x - this.cp[p], y - this.cp[p + 1], pos.z - this.cp[p + 2]); const cx = Math.max(-this.ch[q], Math.min(this.ch[q], L[0])), cy = Math.max(-this.ch[q + 1], Math.min(this.ch[q + 1], L[1])), cz = Math.max(-this.ch[q + 2], Math.min(this.ch[q + 2], L[2]));
          let dx = L[0] - cx, dy = L[1] - cy, dz = L[2] - cz; const d = Math.hypot(dx, dy, dz); if (d >= r) continue; let push = r - d;
          if (d < 1e-5) { let bk = 0, bd = 1e9; for (let k = 0; k < 3; k++) { qrot(N, 0, this.cp, p + 3, +(k === 0), +(k === 1), +(k === 2)); if (Math.abs(N[1]) > 0.7) continue; const g = this.ch[q + k] - Math.abs(L[k]); if (g < bd) { bd = g; bk = k; } } dx = +(bk === 0) * Math.sign(L[0] || 1); dy = +(bk === 1) * Math.sign(L[1] || 1); dz = +(bk === 2) * Math.sign(L[2] || 1); push = bd + r; if (push > 0.6) { stuck++; push = 0.1; } } else { dx /= d; dy /= d; dz /= d; }
          qrot(N, 0, this.cp, p + 3, dx, dy, dz); const h = Math.hypot(N[0], N[2]); if (h < 0.15) continue; pos.x += N[0] / h * push * Math.min(1, h + 0.2); pos.z += N[2] / h * push * Math.min(1, h + 0.2); moved = true;
        } if (!moved) break;
      }
    }
    // 被齐腰以下的东西挡住还往前顶：慢慢爬上去（废墟、车头），不顶就落回来
    if (dist > 1e-4 && delta.y <= 0.001 && Math.hypot(pos.x - x0, pos.z - z0) < dist * 0.45) {
      const ux = delta.x / dist, uz = delta.z / dist, h = this.floor(pos.x + ux * (r + 0.22), pos.z + uz * (r + 0.22), pos.y + 1.2, pos.y + 0.05), head = this.floor(pos.x + ux * r, pos.z + uz * r, h + height + 0.1, h + 0.5);
      if (h > pos.y + 0.1 && h < pos.y + 1.15 && head <= h + 0.45) { this.climb = h; this.cx = ux; this.cz = uz; pos.x = x0; pos.z = z0; this.grounded = true; return { grounded: true }; }
    }
    if (this.hold > 0) { this.hold--; delta.y = Math.max(delta.y, 0); }
    pos.y += delta.y; const top = pos.y + STEP + Math.max(0, -delta.y), low = pos.y - (delta.y <= 0.001 ? 0.3 : 0), g = this.height(pos.x, pos.z); let f = -1e9; for (let k = 0; k < 5; k++) { const a = k * 1.5708, q = k === 4 ? 0 : r * 0.55; f = Math.max(f, this.floor(pos.x + Math.cos(a) * q, pos.z + Math.sin(a) * q, top, low)); }
    let on = false; if (delta.y <= 0.001 && f >= pos.y - 0.3 && f >= low) { const up = f - pos.y; pos.y += up > 0 ? Math.min(up, 0.14) : Math.max(up, -0.2); on = true; } if (stuck) { pos.y += 0.12; on = true; } if (pos.y < g) { pos.y = g; on = true; } this.grounded = on; return { grounded: on };
  }
}
export { HIDDEN, pmul };
