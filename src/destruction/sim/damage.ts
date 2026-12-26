// 打碎：球和胶囊按到构件表面的距离衰减，和 toughness 比。打穿的地方碎块飞走，边上的碎块留在原位当断茬。
import type { DamageQuery } from '../../core/contracts';
import { HIDDEN, K, M, REST } from '../defs';
import { dust, fracture, glass, spark } from './events';
import { CP, distObb, pmul, qrot, qrotInv } from './math';
import { ACTIVE, FROZEN, GONE, INTACT, PARTIAL, TOTAL, tall, type State } from './state';
import { touch } from './structure';

const P = new Float64Array(7), V = new Float64Array(6), Q = new Float64Array(7), T = new Float64Array(3);
export interface Blow { x: number; y: number; z: number; r: number; amount: number; impulse: number; dx?: number; dy?: number; dz?: number; up: number }
export interface BreakOpt { blow?: Blow; crush?: boolean; whole?: boolean; /** 每块碎块直接成细料的概率（塌落时用），给了就按体积记碎料账 */ grind?: number; /** 继承多少原来的速度 */ carry?: number; /** 往外崩的水平速度 */ ox?: number; oz?: number; tumble?: number }
/** 混凝土、砖、瓷砖成渣以后留在地上，别的不留 */
const stone = (s: State, p: number) => s.mat[p] <= M.brick;

/** 冲击给一块的速度变化，写进 V[0..2]，返回大小 */
function kick(s: State, w: Blow, x: number, y: number, z: number, mass: number) {
  let dx = x - w.x, dy = y - w.y, dz = z - w.z; const d = Math.hypot(dx, dy, dz) || 1, f = Math.max(0, 1 - d / (w.r * 1.15)); dx /= d; dy /= d; dz /= d;
  if (w.dx !== undefined) { dx = dx * 0.35 + w.dx; dy = dy * 0.35 + w.dy!; dz = dz * 0.35 + w.dz!; } dy += w.up;
  const l = Math.hypot(dx, dy, dz) || 1, v = w.impulse * f * Math.max(0.3, Math.min(1.35, Math.pow(150 / mass, 0.22))) * (0.75 + 0.5 * s.rand()); V[0] = dx / l * v; V[1] = dy / l * v; V[2] = dz / l * v; return v;
}
/** 单块变成自己的动体 */
export function loose(s: State, p: number, add: boolean, spin: number, from = s.owner[p], carry = 1) {
  if (s.parent[p] >= 0) s.partPose2(p, Q, from); else s.partPose(p, Q); T.fill(0); if (from >= 0) { s.velAt(from, Q[0], Q[1], Q[2], T); }
  if (!add) V[0] = V[1] = V[2] = 0; const mx = 45; for (let k = 0; k < 3; k++) V[k] = Math.max(-mx, Math.min(mx, V[k] + T[k] * carry));
  const sz = Math.max(s.half[p * 3], s.half[p * 3 + 1], s.half[p * 3 + 2]); for (let k = 0; k < 3; k++) V[3 + k] = (s.rand() - 0.5) * spin / Math.max(0.35, sz) + (from >= 0 ? s.av[from * 3 + k] * carry : 0);
  const b = s.newBody(s.bldOf[p], true, Q, 0, V); if (from === REST) s.disturbPart(p); if (b < 0) { s.setOwner(p, HIDDEN); return -1; } s.setOwner(p, b); s.ruin?.left(p, b, from); return b;
}
/** 整件（或一块断茬）直接成细料：按体积落进石堆，扬一阵灰 */
export function grind(s: State, p: number) {
  if (s.owner[p] === HIDDEN) return; if (s.st[p] === PARTIAL) { for (let c = s.chunk0[p]; c < s.chunk0[p] + s.chunkN[p]; c++) if (s.attach[c] === p) grind(s, c); s.setSt(p, GONE); dropStubs(s, p); s.setNode(p, HIDDEN); touch(s, p); return; } const own = s.owner[p]; if (own >= 0 && s.bst[own] === FROZEN) s.setBst(own, ACTIVE); s.disturbPart(p); s.partPose(p, P); const x = P[0], y = P[1], z = P[2], m = s.mass[p]; if (stone(s, p)) s.drop(x, y, z, m, m, 1.3 + s.rand() * 1.4); if (m > 80 || s.rand() < 0.3) dust(s, x, y, z, 0.6 + Math.cbrt(m) * 0.1, 0.5, 0, 0.3, 0);
  touch(s, p); if (s.parent[p] >= 0) { const h = s.attach[p]; s.setAttach(p, -1); s.setOwner(p, HIDDEN); if (h >= 0 && h === s.parent[p]) fewer(s, h); return; } s.setSt(p, GONE); dropStubs(s, p); s.setNode(p, HIDDEN);
}
/** 残件又少了一块：一块不剩就没这件了，不然会留下一个没有形状的空体掉到地底下去 */
function fewer(s: State, h: number) { if (s.st[h] !== PARTIAL) return; s.unbox(h); for (let c = s.chunk0[h]; c < s.chunk0[h] + s.chunkN[h]; c++) if (s.attach[c] === h) return; s.setSt(h, GONE); dropStubs(s, h); s.setNode(h, HIDDEN); }
/** 腾位置：在动的快满了，让小的、远的、老的先淡出。返回还能新建几个 */
export function room(s: State, want: number) {
  let free = s.slots(); if (free >= want) return free; const c: [number, number][] = [], full = TOTAL - s.nAlive < want; // 总数满了才动停稳的：镜头背后、远处、被埋住的先没，不当着人的面缩掉
  for (let b = 0; b < s.nb; b++) if (s.alive[b] && s.fade[b] === Infinity && s.single[b] && s.t - s.born[b] > 0.8 && s.rad[b] < 1.4 && (full || s.bst[b] === ACTIVE)) {
    const x = s.pose[b * 7] - s.eye[0], y = s.pose[b * 7 + 1] - s.eye[1], z = s.pose[b * 7 + 2] - s.eye[2], d = Math.hypot(x, y, z), back = (x * s.look[0] + y * s.look[1] + z * s.look[2]) / (d || 1) < 0.3 ? 60 : 0, deep = s.pose[b * 7 + 1] < s.heap.fine(s.pose[b * 7], s.pose[b * 7 + 2]) - 0.3 ? 50 : 0; c.push([s.rad[b] * 30 - d * 0.35 - Math.min(20, s.t - s.born[b]) - back - deep, b]);
  }
  c.sort((x, y) => x[0] - y[0]); const n = Math.min(c.length, want - free + 24); for (let i = 0; i < n; i++) { const b = c[i][1], p = s.parts[b][0]; if (p !== undefined && stone(s, p)) s.drop(s.pose[b * 7], s.pose[b * 7 + 1], s.pose[b * 7 + 2], s.mass[p], s.mass[p], 1.4); s.startFade(b); } return free;
}

/** 构件碎掉。p 必须还在（完整） */
export function breakPiece(s: State, p: number, o: BreakOpt) {
  if (s.st[p] === GONE || s.owner[p] === HIDDEN) return; if (s.st[p] === PARTIAL) { gone(s, p, true); return; } const own = s.owner[p], n = s.chunkN[p], c0 = s.chunk0[p], w = o.blow, i = p * 3; s.partPose(p, P); const px = P[0], py = P[1], pz = P[2];
  if (own >= 0 && s.bst[own] === FROZEN) s.setBst(own, ACTIVE); touch(s, p); s.disturbPart(p); const hx = s.half[i], hy = s.half[i + 1], hz = s.half[i + 2];
  if (s.mat[p] === M.glass || s.kind[p] === K.glass) {
    if (w) kick(s, w, px, py, pz, 20); else { V.fill(0); if (own >= 0) s.velAt(own, px, py, pz, V, true); } const ax = hx < hy && hx < hz ? 0 : hy < hz ? 1 : 2; qrot(T, 0, P, 3, +(ax === 0), +(ax === 1), +(ax === 2));
    s.setSt(p, GONE); dropStubs(s, p); s.setNode(p, HIDDEN); stuck(s, p, o); glass(s, px, py, pz, T[0], T[1], T[2], 4 * hx * hy * hz / Math.min(hx, hy, hz), V); return;
  }
  const size = Math.cbrt(8 * hx * hy * hz), free = room(s, n + 1);
  // 塌的时候整件掉下来的：磕掉一两个角，剩下的还是一整块，断口露出来。直角方板到处都是就假了
  const chip = o.whole && o.grind !== undefined && n > 2 && free > 2 && stone(s, p);
  // 没有预切块，或位置不够：整件脱落
  if (!chip && (!n || o.whole || free < n + 2)) {
    if (own >= 0 && s.single[own]) { if (w) { kick(s, w, px, py, pz, s.mass[p]); for (let k = 0; k < 3; k++) s.lv[own * 3 + k] += V[k]; s.velDirty[own] = 1; s.touchBody(own); } return; }
    if (free < 2) { grind(s, p); return; }
    dropStubs(s, p); if (w) kick(s, w, px, py, pz, s.mass[p]); else { V[0] = o.ox ?? 0; V[1] = 0; V[2] = o.oz ?? 0; } if (o.grind !== undefined && stone(s, p)) s.drop(px + V[0] * 0.3, py, pz + V[2] * 0.3, s.mass[p], 0, 1.8); loose(s, p, !!w || o.ox !== undefined, w ? 2.5 : o.tumble ?? 0.8, own, o.carry ?? 1); if (!w) fracture(s, px, py, pz, size * 0.4, s.mat[p], V, 2); return;
  }
  // 哪些碎块飞、哪些当断茬留下
  const st0 = stone(s, p);
  const fly: number[] = []; const frame = s.kind[p] === K.wall && s.mat[p] === M.steel && s.mass[p] < 80; /* 窗框：缺一截就整个掉，不留半根立在空窗洞里 */ const keepable = (own === REST || !s.single[own]) && !frame && !(o.grind !== undefined && own >= 0);
  for (let c = c0; c < c0 + n; c++) {
    let f = true; if (keepable && w) { s.partPose2(c, P, own); f = w.amount * (1 - Math.hypot(P[0] - w.x, P[1] - w.y, P[2] - w.z) / w.r) > 0.5 * s.tough[p] * s.brittle[p]; }
    else if (keepable && o.crush && s.kind[p] === K.column) f = s.rand() < 0.8; if (f) fly.push(c);
  }
  // 不全散：离力远的那几块还由钢筋连着，成一大块飞出去，摔狠了再散。所以一堆里大的占一半多，碎的填缝，不会个个一样大
  if (chip) { fly.length = 0; const all: [number, number][] = []; for (let c = c0; c < c0 + n; c++) all.push([Math.hypot(s.loc[c * 7] - s.loc[p * 7], s.loc[c * 7 + 1] - s.loc[p * 7 + 1], s.loc[c * 7 + 2] - s.loc[p * 7 + 2]) * (0.7 + 0.6 * s.rand()), c]); all.sort((a, b) => b[0] - a[0]); for (let q = 0; q < (n > 5 && s.rand() < 0.5 ? 2 : 1); q++) fly.push(all[q][1]); }
  const lump = chip ? all0(c0, n, fly) : st0 && !frame && n > 2 && fly.length > n * 0.7 ? clinch(s, p, own, fly, o) : [];
  if (!fly.length && !lump.length) { let best = c0, bd = 1e9; for (let c = c0; c < c0 + n; c++) { s.partPose2(c, P, own); const d = w ? Math.hypot(P[0] - w.x, P[1] - w.y, P[2] - w.z) : 0; if (d < bd) { bd = d; best = c; } } fly.push(best); }
  const partial = !lump.length && fly.length < n * 0.45 && s.kind[p] !== K.column && s.kind[p] !== K.core;
  if (partial) s.boxed[p] = 0; s.setSt(p, partial ? PARTIAL : GONE); const flying = new Set(fly); for (const c of lump) flying.add(c);
  for (let c = c0; c < c0 + n; c++) if (!flying.has(c)) { const h = partial ? p : holder(s, p, c); if (h < 0) fly.push(c); else { s.setAttach(c, h); s.setOwner(c, own); } }
  // 断柱的料有一部分直接成粉，其余往旁边崩；不然五截碎块原样摞着还能把楼顶住
  const col = s.kind[p] === K.column, st = st0; let fine = 0, solid = 0; if (col && o.grind === undefined && fly.length > 2) for (let q = 0, m = Math.round(fly.length * 0.35); q < m; q++) fine += s.mass[fly.splice(Math.floor(s.rand() * fly.length), 1)[0]];
  if (chip) for (const c of fly.splice(0)) fine += s.mass[c]; /* 磕掉的角成渣：剩下的用整件那个盒子碰撞，角块再单独飞就生在盒子里头了 */
  if (o.grind) for (let q = fly.length - 1; q >= 0; q--) if (s.rand() < o.grind) fine += s.mass[fly.splice(q, 1)[0]]; if (o.grind !== undefined) { for (const c of fly) solid += s.mass[c]; for (const c of lump) solid += s.mass[c]; } if (st && fine + solid > 0) s.drop(px + (o.ox ?? 0) * 0.3, py, pz + (o.oz ?? 0) * 0.3, fine + solid, fine, o.grind === undefined ? 1.1 : 1.5 + 1.3 * s.rand());
  let vx = 0, vy = 0, vz = 0; for (const c of fly) { s.partPose2(c, Q, own); if (w) kick(s, w, Q[0], Q[1], Q[2], s.mass[c]); else for (let k = 0; k < 3; k++) V[k] = (s.rand() - 0.5) * (o.grind !== undefined ? 1 : o.crush ? 2.4 : 1.2) + (k === 0 ? o.ox ?? 0 : k === 2 ? o.oz ?? 0 : 0); if (col && o.grind === undefined) { const a = s.rand() * 6.283; V[0] += Math.cos(a) * 2.6; V[2] += Math.sin(a) * 2.6; } loose(s, c, true, w ? 7 : o.tumble ?? 3, own, o.carry ?? 1); vx += V[0]; vy += V[1]; vz += V[2]; }
  if (lump.length) { dropStubs(s, p); s.setNode(p, HIDDEN); hold(s, p, own, lump, w, o, !fly.length); } else if (!partial) { dropStubs(s, p); s.setNode(p, HIDDEN); } else { s.touchBodyOf(p); trim(s, p); } const nf = Math.max(1, fly.length); T[0] = vx / nf; T[1] = vy / nf; T[2] = vz / nf;
  fracture(s, px, py, pz, size, s.mat[p], T, Math.max(2, fly.length)); if (s.mat[p] <= M.brick) dust(s, px, py, pz, 0.6 + size * 0.7, 0.55, T[0] * 0.4, T[1] * 0.4, T[2] * 0.4); else if (s.mat[p] === M.steel || s.mat[p] === M.car) spark(s, px, py, pz, T[0], T[1], T[2], 12);
}
const all0 = (c0: number, n: number, not: number[]) => { const L: number[] = []; for (let c = c0; c < c0 + n; c++) if (!not.includes(c)) L.push(c); return L; };
/** 从要飞的里头挑出一串挨着的，留成一大块，并从 fly 里去掉。受力狠的地方挑不出来，全碎 */
function clinch(s: State, p: number, own: number, fly: number[], o: BreakOpt): number[] {
  const fall = o.grind !== undefined; if (s.rand() > (o.blow ? 0.55 : fall ? 0.85 : 0.62)) return []; const w = o.blow, need = 0.5 * s.tough[p] * s.brittle[p], hard = (c: number) => { if (!w) return 0; s.partPose2(c, P, own); return w.amount * (1 - Math.hypot(P[0] - w.x, P[1] - w.y, P[2] - w.z) / w.r) / need; };
  const F = fly.map(c => ({ c, f: hard(c) })).filter(q => q.f < 4.5); if (F.length < 2) return []; F.sort((a, b) => a.f - b.f); const want = Math.max(2, Math.round(fly.length * ((fall ? 0.45 : 0.4) + 0.4 * s.rand()))), L = [w ? F[0].c : F[Math.floor(s.rand() * F.length)].c];
  for (let more = true; more && L.length < want;) { more = false; for (const { c } of F) if (!L.includes(c) && L.some(x => s.apart(c, x) < 0.02)) { L.push(c); more = true; break; } } if (L.length < 2) return []; for (const c of L) fly.splice(fly.indexOf(c), 1); return L;
}
/** 把这几块装成一个体：坐标还是整件资产的，和楼里掉下来的一片用同一套 */
function hold(s: State, p: number, own: number, L: number[], w: Blow | undefined, o: BreakOpt, alone: boolean) {
  const b = s.blds[s.bldOf[p]], i = p - b.base; for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) s.cutLink(b.adjLink[a]);
  if (own < 0) A7.set(b.pose); else if (!s.single[own]) A7.set(s.pose.subarray(own * 7, own * 7 + 7)); else { /* 单件的体用的是件自己的坐标，换回整件资产的 */ const l = s.loc, k = p * 7; qrotInv(I7, 0, l, k + 3, -l[k], -l[k + 1], -l[k + 2]); I7[3] = -l[k + 3]; I7[4] = -l[k + 4]; I7[5] = -l[k + 5]; I7[6] = l[k + 6]; pmul(A7, 0, s.pose, own * 7, I7, 0); }
  let m = 0; Q[0] = Q[1] = Q[2] = 0; for (const c of L) { const q = s.mass[c]; m += q; for (let k = 0; k < 3; k++) Q[k] += q * s.loc[c * 7 + k]; } qrot(Q, 0, A7, 3, Q[0] / m, Q[1] / m, Q[2] / m); for (let k = 0; k < 3; k++) Q[k] += A7[k];
  if (w) kick(s, w, Q[0], Q[1], Q[2], m); else { V[0] = (s.rand() - 0.5) * 0.8 + (o.ox ?? 0) * 0.8; V[1] = 0; V[2] = (s.rand() - 0.5) * 0.8 + (o.oz ?? 0) * 0.8; } const cr = o.carry ?? 1; if (own >= 0) { s.velAt(own, Q[0], Q[1], Q[2], T); for (let k = 0; k < 3; k++) V[k] += T[k] * cr; } for (let k = 0; k < 3; k++) { V[k] = Math.max(-45, Math.min(45, V[k])); V[3 + k] = (s.rand() - 0.5) * (w ? 3 : o.tumble ?? 1.2) + (own >= 0 ? s.av[own * 3 + k] * cr : 0); }
  const n = s.newBody(b.id, false, A7, 0, V); if (n < 0) return; s.lump[n] = 1; s.boxed[p] = alone && L.length > s.chunkN[p] * 0.74 ? 1 : 0; s.setSt(p, PARTIAL); s.setOwner(p, n); for (const c of L) { s.setAttach(c, p); s.setOwner(c, n); }
}
const A7 = new Float64Array(7), I7 = new Float64Array(7);
/** 贴在玻璃上的招贴、贴纸：玻璃一碎就跟着碎 */
function stuck(s: State, p: number, o: BreakOpt) { const b = s.blds[s.bldOf[p]], i = p - b.base; if (b.car) return; for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) { const q = b.base + b.adjTo[a]; if ((s.kind[q] === K.prop || s.kind[q] === K.sign) && s.mass[q] < 6 && s.half[q * 3] * s.half[q * 3 + 1] * s.half[q * 3 + 2] / Math.max(s.half[q * 3], s.half[q * 3 + 1], s.half[q * 3 + 2]) < 0.02 && s.st[q] === INTACT && s.owner[q] !== HIDDEN) breakPiece(s, q, o.blow ? { blow: { ...o.blow, amount: 40 } } : { crush: true }); } }
/** 残缺的一件：够不着的连接断开，和谁都不挨着的残块掉下去 */
function trim(s: State, p: number) {
  // 别的断茬挂在这件上的：它挨着的那一角没了，也掉
  const b = s.blds[s.bldOf[p]], i = p - b.base; for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) { const q = b.base + b.adjTo[a]; if (s.st[q] === INTACT) continue; for (let c = s.chunk0[q]; c < s.chunk0[q] + s.chunkN[q]; c++) { if (s.attach[c] !== p) continue; let ok = false; for (let k = s.chunk0[p]; k < s.chunk0[p] + s.chunkN[p] && !ok; k++) if (s.attach[k] === p && s.apart(c, k) < 0.06) ok = true; if (!ok) { s.setAttach(c, -1); loose(s, c, false, 1.5); } } }
  const L = s.trimLinks(p); if (!L.length) return; let n = 0; for (let c = s.chunk0[p]; c < s.chunk0[p] + s.chunkN[p]; c++) if (s.attach[c] === p) n++; if (L.length >= n) { gone(s, p, true); return; } for (const c of L) { s.setAttach(c, -1); loose(s, c, false, 1.5); } touch(s, p); }
/** 断茬挂到最近的、还在的相邻构件上 */
function holder(s: State, p: number, c: number) {
  const b = s.blds[s.bldOf[p]], i = p - b.base; let best = -1, bd = 1e9;
  for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) { const q = b.base + b.adjTo[a]; if (s.st[q] === GONE || s.owner[q] !== s.owner[p] || !s.linkOk[b.adjLink[a]]) continue; const kq = s.kind[q]; if (kq === K.glass || kq === K.prop || kq === K.sign) continue; const d = s.apart(c, q); if (d < bd) { bd = d; best = q; } }
  return bd < 0.06 ? best : -1; // 要真的挨着
}
/** p 没了：挂在 p 上的断茬掉下来 */
export function dropStubs(s: State, p: number) {
  const b = s.blds[s.bldOf[p]], i = p - b.base; const f = (c: number) => { s.setAttach(c, -1); if (s.slots() < 2) { grind(s, c); return; } V[0] = V[1] = V[2] = 0; loose(s, c, false, 1.5); };
  for (let c = s.chunk0[p]; c < s.chunk0[p] + s.chunkN[p]; c++) if (s.attach[c] === p) f(c);
  for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) { const q = b.base + b.adjTo[a]; if (s.st[q] !== INTACT) /* 本体成块掉走了，留在原处的断茬也算 */ for (let c = s.chunk0[q]; c < s.chunk0[q] + s.chunkN[q]; c++) if (s.attach[c] === p) f(c); }
}

/** near0 到 near1：只算离中心（或轴线）这么远的一圈，大范围的伤害由 sim.ts 分好几步往外推 */
export function applyDamage(s: State, q: DamageQuery, near0 = 0, near1 = Infinity) {
  const R = q.radius, a = q.pos, e = q.shape === 'capsule' && q.to ? q.to : q.pos, ux = e[0] - a[0], uy = e[1] - a[1], uz = e[2] - a[2], uu = ux * ux + uy * uy + uz * uz;
  const lo = [0, 1, 2].map(k => Math.min(a[k], e[k]) - R), hi = [0, 1, 2].map(k => Math.max(a[k], e[k]) + R); const w: Blow = { x: 0, y: 0, z: 0, r: R, amount: q.amount, impulse: q.impulse, up: q.upBias ?? 0 };
  if (q.dir) { const l = Math.hypot(...q.dir) || 1; w.dx = q.dir[0] / l; w.dy = q.dir[1] / l; w.dz = q.dir[2] / l; }
  // 胶囊：每块取轴上离它最近的点当中心
  const near = (x: number, y: number, z: number) => { const t = uu > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / uu)) : 0; w.x = a[0] + ux * t; w.y = a[1] + uy * t; w.z = a[2] + uz * t; };
  const soft = (p: number) => { const m = s.mat[p]; return q.kind === 'heat' ? (m === M.wood || m === M.fabric || m === M.plastic ? 0.3 : m === M.glass ? 1 : 4) : q.kind === 'wind' ? (s.kind[p] === K.sign || s.kind[p] === K.prop || m === M.fabric ? 0.6 : 1.5) : q.kind === 'quake' ? (s.kind[p] === K.column ? 0.8 : m === M.glass ? 0.7 : 1.2) : 1; };
  const test = (p: number, pose: Float64Array) => {
    near(pose[0], pose[1], pose[2]); let d = distObb(pose, 0, s.half, p * 3, w.x, w.y, w.z); if (uu > 0) { near(CP[0], CP[1], CP[2]); d = distObb(pose, 0, s.half, p * 3, w.x, w.y, w.z); } if (d >= R || d < near0 || d >= near1) return;
    const f = 1 - d / R; if (q.kind === 'frost') { const br = Math.max(s.kind[p] === K.column || s.kind[p] === K.core ? 0.3 : 0.12, s.brittle[p] * (1 - Math.min(0.9, q.amount * f))); if (br < s.brittle[p] * 0.98) s.setBrittle(p, br); if (s.mat[p] !== M.glass || q.amount * f < 1.5) return; } // 光冻不会自己断，要再挨一下；冻得很猛时玻璃会炸
    const amt = q.amount * f * (q.kind === 'frost' ? 0.3 : 1), tough = s.tough[p] * s.brittle[p] * soft(p), b = s.blds[s.bldOf[p]]; const st = s.st[p];
    if (b.fixed && (s.kind[p] === K.column || s.kind[p] === K.core || s.kind[p] === K.slab || s.kind[p] === K.beam || s.kind[p] === K.stair)) return;
    if (amt >= tough * (1 - 0.6 * Math.min(1, s.wear[p] || 0))) breakPiece(s, p, { blow: { ...w } }); else if (st === INTACT && amt > tough * 0.25) { s.setWear(p, Math.min(1, s.wear[p] + (tall(b) && q.amount < 5 && q.kind !== 'quake' && (s.kind[p] === K.column || s.kind[p] === K.core) ? 0.15 /* 大楼的柱子、剪力墙挨小炮只掉皮：不然三炮都没打断的第二排也算伤了一半，楼有时站有时塌 */ : 0.6) * amt / tough)); touch(s, p); }
  };
  for (const b of s.blds) {
    if (!b || b.min[0] > hi[0] || b.max[0] < lo[0] || b.min[1] > hi[1] || b.max[1] < lo[1] || b.min[2] > hi[2] || b.max[2] < lo[2]) continue;
    if (!uu && (near0 > 0 || near1 < R)) { let n2 = 0, f2 = 0; for (let k = 0; k < 3; k++) { const u = b.min[k] - a[k], v = a[k] - b.max[k]; n2 += Math.max(0, u, v) ** 2; f2 += Math.max(Math.abs(u), Math.abs(v)) ** 2; } if (n2 >= near1 * near1 || f2 < near0 * near0) continue; }
    const far = b.cells.map(c => c.min[0] - 0.3 > hi[0] || c.max[0] + 0.3 < lo[0] || c.min[1] - 0.3 > hi[1] || c.max[1] + 0.3 < lo[1] || c.min[2] - 0.3 > hi[2] || c.max[2] + 0.3 < lo[2]); // 够不着的格整格跳过，次序不变
    for (let p = b.base; p < b.base + b.nP; p++) {
      if (far[b.co[p - b.base]]) continue;
      if (s.owner[p] === REST && s.st[p] === INTACT) { const i = p * 7; Q7.set(s.rest.subarray(i, i + 7)); test(p, Q7); continue; }
      if (s.st[p] === INTACT) continue; let left = 0, cut = 0; // 残块逐个判断
      for (let c = s.chunk0[p]; c < s.chunk0[p] + s.chunkN[p]; c++) if (s.attach[c] >= 0 && s.owner[c] === REST) { left++; if (erode(c, REST)) cut++; }
      if (cut && s.st[p] === PARTIAL && s.owner[p] === REST) { if (left - cut < s.chunkN[p] * 0.5) gone(s, p); else trim(s, p); }
    }
  }
  function erode(c: number, own: number) {
    if (q.kind === 'frost') return false;
    s.partPose2(c, P, own); near(P[0], P[1], P[2]); const d = Math.hypot(P[0] - w.x, P[1] - w.y, P[2] - w.z); if (d >= R || d < near0 || d >= near1 || q.amount * (1 - d / R) < 0.5 * s.tough[c] / 0.7 * s.brittle[c] * soft(c)) return false;
    if (s.slots() < 2 && room(s, 8) < 1) return false; s.setAttach(c, -1); kick(s, w, P[0], P[1], P[2], s.mass[c]); loose(s, c, true, 7); fracture(s, P[0], P[1], P[2], 0.5, s.mat[c], V, 1); return true;
  }
  // 动体：先推，再看碎不碎
  for (let b = 0, n = s.nb; b < n; b++) {
    if (!s.alive[b] || s.fade[b] < Infinity || s.born[b] >= s.t) continue; s.worldCom(b, T); near(T[0], T[1], T[2]); const d0 = Math.hypot(T[0] - w.x, T[1] - w.y, T[2] - w.z); if (d0 - s.rad[b] > R) continue; const edge = Math.max(0, d0 - s.rad[b]), first = edge >= near0 && edge < near1; if (!first && (edge >= near1 || d0 + s.rad[b] < near0)) continue;
    const cx = T[0], cy = T[1], cz = T[2], L = s.parts[b]; let hit = 0, tx = 0, ty = 0, tz = 0, mm = 0;
    for (const p of L) { s.partPose(p, P); near(P[0], P[1], P[2]); const d = distObb(P, 0, s.half, p * 3, w.x, w.y, w.z); if (d < R) { const g = (1 - d / R) * s.mass[p]; hit += g; tx += CP[0] * g; ty += CP[1] * g; tz += CP[2] * g; } mm += s.mass[p]; }
    if (!hit && L.length) continue; if (hit) { tx /= hit; ty /= hit; tz /= hit; } else { tx = cx; ty = cy; tz = cz; hit = mm = 1; }
    if (first && q.impulse && q.kind !== 'frost') {
      if (s.bst[b] === FROZEN) s.setBst(b, ACTIVE); near(cx, cy, cz); const v = kick(s, w, cx, cy, cz, s.bmass[b]) ? 1 : 0, f = Math.min(1, 1.6 * hit / mm) * v, j = b * 3; for (let k = 0; k < 3; k++) s.lv[j + k] += V[k] * f;
      const r2 = s.rad[b] * s.rad[b] * 0.45 + 0.05, rx = tx - cx, ry = ty - cy, rz = tz - cz, wx = (ry * V[2] - rz * V[1]) * f / r2, wy = (rz * V[0] - rx * V[2]) * f / r2, wz = (rx * V[1] - ry * V[0]) * f / r2, wl = Math.hypot(wx, wy, wz), ws = wl > 9 ? 9 / wl : 1;
      s.av[j] += wx * ws; s.av[j + 1] += wy * ws; s.av[j + 2] += wz * ws; s.velDirty[b] = 1; s.touchBody(b);
    }
    for (const p of L.slice()) { if (s.owner[p] !== b) continue; if (s.parent[p] >= 0) { if (s.attach[p] >= 0) { const h = s.parent[p]; if (erode(p, b) && s.st[h] === PARTIAL) { s.unbox(h); let l = 0; for (let c = s.chunk0[h]; c < s.chunk0[h] + s.chunkN[h]; c++) if (s.attach[c] === h) l++; if (l < s.chunkN[h] * 0.5) gone(s, h); else trim(s, h); } } continue; } if (s.st[p] !== INTACT) continue; s.partPose(p, Q7); test(p, Q7); }
  }
}
const Q7 = new Float64Array(7);
/** 残缺构件再也撑不住：剩下的碎块改挂邻居，挂不上的掉 */
export function gone(s: State, p: number, all = false) {
  touch(s, p); s.setSt(p, GONE); for (let c = s.chunk0[p]; c < s.chunk0[p] + s.chunkN[p]; c++) if (s.attach[c] === p) { const h = all ? -1 : holder(s, p, c); s.setAttach(c, h); if (h < 0) loose(s, c, false, 1.5); }
  dropStubs(s, p); s.setNode(p, HIDDEN);
}
