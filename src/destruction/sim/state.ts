// 物理线程的全部状态。块（part）= 构件或碎块，编号两边线程一致；体（body）= 一个刚体，可带一块或一大片。
// 逻辑状态（owner、alive…）先改，flush() 再把差异同步给 Rapier；倒流只改逻辑状态，松手时同步一次。
import type RAPIER from '@dimforge/rapier3d-simd-compat';
import { HIDDEN, K, M, MAX_BODIES, REST, SINGLE, type AssetDef, type SimEvent } from '../defs';
import type { DamageQuery, ForceField } from '../../core/contracts';
import { KEEP } from '../../core/history';
import { FILL, Heap, bulk } from './heap';
import { Journal, Keys } from './history';
import type { Fall } from './fall';
import type { RuinSim } from '../ruin/sim';
import { leave, riding, type Run } from '../drive';
import { mulberry, obbExt, pmul, qrot, qmul, qrotInv, distObb } from './math';

/** 日志里的种类 */
export const J = { OWNER: 0, ST: 1, ATTACH: 2, WEAR: 3, BRITTLE: 4, LINK: 5, BORN: 6, DEAD: 7, BST: 8, FADE: 9, OVER: 10, TREM: 11, FINE: 12, DRIVE: 13 } as const;
/** 构件状态：完整、缺了一块但还连着、没了 */
export const INTACT = 0, PARTIAL = 1, GONE = 2;
/** 体的状态 */
export const ACTIVE = 1, FROZEN = 2;

export interface Bld {
  id: number; name: string; def: AssetDef; base: number; nP: number; nParts: number; fixed: boolean; pose: Float64Array; linkBase: number;
  adj0: Int32Array; adjTo: Int32Array; adjLink: Int32Array;
  min: Float64Array; max: Float64Array;
  /** 每层：柱子清单、柱顶高度（本地 y）、设计荷载 */
  storeys: { cols: number[]; y: number; k: Float32Array; cap: Float32Array; /** 完好时本来就有的偏心 */ lean: number }[];
  storeyMass: number; mass: number; /** 还在原位的构件数 */ rest: number;
  /** 压在这栋楼上的外来大块：多少牛、作用点（本地坐标），按层摊给柱子 */
  push: { n: number; x: number; y: number; z: number };
  /** 快断的时候整栋发抖，0..1 */ trem: number;
  /** 最重那件的材质：整件磕了碰了按它响 */ mat: number; /** 这一局里挨过打：没挨过的楼松手以后不用重算 */ sore: boolean; dirty: boolean; hot: number; pending: number; releasedAt: number; car: boolean;
  /** 每条连接完好时两件相距多少（本地包围盒）：碎了一块以后离得比这远，就是没挨着了 */ gap: Float32Array;
  /** 按层开关静止碰撞体：附近没有动的东西就不放进物理世界，几千个静止盒子每步也要几毫秒 */
  cells: { floor: number; parts: number[]; min: number[]; max: number[]; near: number }[];
  /** 每个构件在第几格 */ co: Uint16Array;
}
/** 一栋楼最多几件：算支撑距离的数组是定长的 */
export const MAX_PIECES = 8192;
/** 有柱群的大楼（小楼六到八层；旧大楼没有柱群，是 0 层）：塌法、余量另算 */
export const tall = (b: Bld) => b.storeys.length >= 9;

export class State {
  world!: RAPIER.World; q!: RAPIER.EventQueue; t = 0; h = 1 / 60; rand: () => number;
  jr = new Journal(); keys = new Keys(MAX_BODIES);
  // ---- 块 ----
  nParts = 0; cap = 0;
  loc!: Float64Array; rest!: Float64Array; half!: Float32Array; mass!: Float32Array; tough!: Float32Array; wear!: Float32Array; brittle!: Float32Array; over!: Float32Array;
  /** 碎块碰撞盒相对包围盒的缩小：按真实体积折算，斜切的块包围盒大、体积小 */ shr!: Float32Array;
  kind!: Uint8Array; mat!: Uint8Array; shape!: Uint8Array; st!: Uint8Array; floor!: Int8Array; anchored!: Uint8Array;
  /** 残件剩下的还占大半，碰撞仍用整件那一个盒子，不给每块碎块各装一个 */ boxed!: Uint8Array;
  owner!: Int32Array; attach!: Int32Array; parent!: Int32Array; chunk0!: Int32Array; chunkN!: Uint8Array; bldOf!: Uint16Array;
  col: (RAPIER.Collider | null)[] = []; colOwner!: Int32Array; hull: (Float32Array | undefined)[] = [];
  colPart = new Map<number, number>();
  linkOk = new Uint8Array(0); linkKN = new Float32Array(0); nLinks = 0;
  blds: Bld[] = []; assets: AssetDef[] = [];
  // ---- 体 ----
  nb = 0; alive = new Uint8Array(MAX_BODIES); bst = new Uint8Array(MAX_BODIES); single = new Uint8Array(MAX_BODIES); /** 一件碎了以后还连着的几块（钢筋拉着），摔狠了再散 */ lump = new Uint8Array(MAX_BODIES);
  pose = new Float64Array(MAX_BODIES * 7); prev = new Float64Array(MAX_BODIES * 7);
  lv = new Float32Array(MAX_BODIES * 3); av = new Float32Array(MAX_BODIES * 3);
  /** 前一步、前两步的速度：撞击要用撞之前的 */
  lv1 = new Float32Array(MAX_BODIES * 3); av1 = new Float32Array(MAX_BODIES * 3); lv2 = new Float32Array(MAX_BODIES * 3); av2 = new Float32Array(MAX_BODIES * 3);
  com = new Float32Array(MAX_BODIES * 3); bmass = new Float32Array(MAX_BODIES); pmass = new Float32Array(MAX_BODIES); /** 装了碰撞盒的那些件的质量 */ cmass = new Float32Array(MAX_BODIES); hollow = new Uint8Array(MAX_BODIES); fLo = new Int8Array(MAX_BODIES); fHi = new Int8Array(MAX_BODIES); rad = new Float32Array(MAX_BODIES);
  bbld = new Int32Array(MAX_BODIES); born = new Float64Array(MAX_BODIES); fade = new Float64Array(MAX_BODIES).fill(Infinity); still = new Float32Array(MAX_BODIES); cool = new Float64Array(MAX_BODIES);
  aabb = new Float32Array(MAX_BODIES * 6); /** 判断停没停用的参照位姿 */ ref = new Float64Array(MAX_BODIES * 7); wakePos = new Float32Array(MAX_BODIES * 3); wakeRot = new Float32Array(MAX_BODIES * 4);
  parts: number[][] = []; rb: (RAPIER.RigidBody | null)[] = []; massDirty = new Uint8Array(MAX_BODIES); velDirty = new Uint8Array(MAX_BODIES); poseDirty = new Uint8Array(MAX_BODIES);
  freeB: number[] = []; act: number[] = []; actAt = new Int32Array(MAX_BODIES).fill(-1); nAlive = 0;
  /** nAlive 是真有刚体的个数，淡出中的不算 */
  /** 投射物 */
  /** 按时刻表走的整件 */ drives = new Map<number, Run>();
  shot = new Map<number, { radius: number; density: number; hit?: Partial<DamageQuery>; /** 撞上的时刻，没撞是无穷大：倒回这之前就又是一发新的 */ doneAt: number; ext: number }>(); /** 投射物的碰撞体 → 体号 */ shotCol = new Map<number, number>();
  // ---- 塌落 ----
  falls: Fall[] = []; falling = new Uint8Array(MAX_BODIES); /** 往下坐的大块最近一次靠在旁边楼上的时刻 */ leanAt = new Float64Array(MAX_BODIES).fill(-1); /** 细长件立着停下时推倒过几次 */ tipped = new Uint8Array(MAX_BODIES); heap = new Heap(1); /** 等着告诉画面的细料 */ dep: number[] = []; /** 构件在本地坐标里的包围半边长 */ lbox!: Float32Array; look = [0, 0, -1]; /** 到现在一共成了多少公斤细料 */ fineKg = 0; extOf = new Map<number, number>();
  // ---- 杂 ----
  dirtyParts: number[] = []; partFlag!: Uint8Array; /** 所在的层现在放进物理世界了没有 */ awake!: Uint8Array; /** 在楼的外皮上 */ skin!: Uint8Array; dirtyBodies: number[] = []; bodyFlag = new Uint8Array(MAX_BODIES);
  ops: number[] = []; ev: SimEvent[] = []; fields = new Map<number, ForceField>(); extOps: [number, number][] = [];
  /** 本步里有东西离开或挪动的地方：压在上面的静止块要醒 */
  disturbed: number[] = []; splitQueue = new Set<number>(); extraKeys = new Set<number>();
  /** 画面要再收一次位姿的体：刚停下、刚出生、倒流里变了的 */
  sendOnce = new Set<number>(); sendFlag = new Uint8Array(MAX_BODIES); moved = new Uint8Array(MAX_BODIES); /** 停住的体现在有没有碰撞体 */ solid = new Uint8Array(MAX_BODIES); nearT = new Float64Array(MAX_BODIES); /** 倒流时改过位姿、归属或状态 */ undone = new Uint8Array(MAX_BODIES); private gLo = new Float32Array(4096); private gHi = new Float32Array(4096); private uLo = new Float32Array(4096); private uHi = new Float32Array(4096); remass: number[] = []; quiet = new Float32Array(MAX_BODIES); ready = new Uint8Array(MAX_BODIES); /** 到这个时刻为止还在垮：支点会被压碎。过了就让它搁住，不然几百吨的块会像化掉一样慢慢往下磨 */ lively = new Float64Array(MAX_BODIES); /** 最后一块也走了的体，等着清掉 */ empty: number[] = [];
  eye = [0, 2, 40]; wokeAny = false; /** 同时在动的体希望不超过这么多。实时运行时按这台机器一步花多久自动调 */ budget = 600; maxBodies: number; undoing = false;
  static = { boxes: [] as { p: number[]; q: number[]; h: number[] }[] };

  constructor(public R: typeof RAPIER, maxBodies: number, seed: number) { this.maxBodies = maxBodies; this.budget = maxBodies * 0.43; this.rand = mulberry(seed); this.grow(4096); this.newWorld(); }
  newWorld() {
    this.world?.free(); this.q?.free(); const w = this.world = new this.R.World({ x: 0, y: -9.81, z: 0 }); this.q = new this.R.EventQueue(true);
    w.integrationParameters.contact_natural_frequency = 48; w.integrationParameters.maxCcdSubsteps = 1;
    this.colPart.clear(); this.shotCol.clear(); this.groundCol = null;
  }
  groundCol: RAPIER.Collider | null = null;
  /** 地面顶面高，半米一格，和放进物理世界的那些盒子一致；没有的地方是 0 */ private gy = new Float32Array(0); private gx0 = 0; private gz0 = 0; private gc = 1; private gn = 0; private gm = 0; /** 最高的地面 */ gTop = 0;
  /** L：groundBoxes 的结果，c：一格多宽 */
  relief(L: number[][], x0: number, z0: number, c: number, nx: number, nz: number) { this.gx0 = x0; this.gz0 = z0; this.gc = c; this.gn = nx; this.gm = nz; this.gy = new Float32Array(nx * nz); this.gTop = 0; for (const g of L) { this.gTop = Math.max(this.gTop, g[4]); for (let j = Math.round((g[1] - g[3] - z0) / c); j < Math.round((g[1] + g[3] - z0) / c); j++) for (let i = Math.round((g[0] - g[2] - x0) / c); i < Math.round((g[0] + g[2] - x0) / c); i++) this.gy[j * nx + i] = g[4]; } }
  floorAt(x: number, z: number) { const i = Math.floor((x - this.gx0) / this.gc), j = Math.floor((z - this.gz0) / this.gc); return i < 0 || j < 0 || i >= this.gn || j >= this.gm ? 0 : this.gy[j * this.gn + i]; }
  // ---------- 原地重来 ----------
  /** 每件刚摆好时的样子：楼里各件归谁（汽车一类开局就是停着的动体）、有哪些体 */
  private first: { b: Bld; own: Int32Array; rest: number; bodies: { id: number; single: number; parts: number[]; pose: Float64Array; com: Float32Array; m: number[]; box: Float32Array }[] }[] = [];
  /** 刚摆好、还没受过力时记下来。nb0：摆它之前有几个体 */
  keep(b: Bld, nb0: number) {
    const bodies = []; for (let i = 0; i < this.nb; i++) if (this.alive[i] && this.bbld[i] === b.id && (i >= nb0 || this.born[i] < 0)) { if (this.massDirty[i]) this.recalc(i); bodies.push({ id: i, single: this.single[i], parts: this.parts[i].slice(), pose: this.pose.slice(i * 7, i * 7 + 7), com: this.com.slice(i * 3, i * 3 + 3), m: [this.bmass[i], this.pmass[i], this.cmass[i], this.rad[i], this.hollow[i], this.fLo[i], this.fHi[i]], box: this.aabb.slice(i * 6, i * 6 + 6) }); }
    this.first.push({ b, own: this.owner.slice(b.base, b.base + b.nParts), rest: b.rest, bodies });
  }
  /** 全部写回摆好那一刻。物理世界换新的，地面和静态盒子由调用方放回去 */
  restore(rand: () => number) {
    const n = this.nParts; this.rb.fill(null); this.col.fill(null, 0, n); this.newWorld(); this.shot.clear(); this.drives.clear(); this.extOf.clear(); this.fields.clear(); this.splitQueue.clear(); this.extraKeys.clear(); this.sendOnce.clear(); this.jr.clear(); this.keys.clear(); this.ruin?.clear(); this.heap.clear(); this.falls.length = 0; this.fineKg = 0; this.eps = 0; this.wokeAny = false; this.undoing = false; this.rand = rand;
    for (const L of [this.wops, this.dep, this.dirtyParts, this.dirtyBodies, this.ops, this.ev, this.extOps, this.disturbed, this.remass, this.empty, this.freeB, this.act, this.later]) L.length = 0;
    this.owner.fill(HIDDEN, 0, n); this.colOwner.fill(HIDDEN, 0, n); this.attach.fill(-1, 0, n); this.st.fill(INTACT, 0, n); this.wear.fill(0, 0, n); this.over.fill(0, 0, n); this.brittle.fill(1, 0, n); this.awake.fill(0, 0, n); this.partFlag.fill(0, 0, n); this.linkOk.fill(1, 0, this.nLinks);
    for (const A of [this.alive, this.bst, this.falling, this.tipped, this.lump, this.bodyFlag, this.massDirty, this.velDirty, this.poseDirty, this.sendFlag, this.moved, this.solid, this.undone, this.ready, this.lv, this.av, this.lv1, this.av1, this.lv2, this.av2, this.still, this.quiet, this.cool, this.lively, this.nearT, this.born]) A.fill(0); this.fade.fill(Infinity); this.leanAt.fill(-1); this.actAt.fill(-1);
    // 体号从头重排：旧号可能早就让给别人用了，画面收到 reset 会把归属全清一遍，不认旧号
    this.nb = this.nAlive = 0; for (const f of this.first) {
      const b = f.b; b.rest = f.rest; b.sore = b.dirty = false; b.hot = b.pending = b.trem = 0; b.releasedAt = -1; b.push = { n: 0, x: 0, y: 0, z: 0 }; for (const c of b.cells) c.near = -1; this.owner.set(f.own, b.base);
      for (const q of f.bodies) {
        const i = this.nb++; this.parts[i] ??= []; this.rb[i] ??= null; this.parts[i].length = 0; for (const p of q.parts) { this.parts[i].push(p); this.owner[p] = i; this.ops.push(p, q.single ? i | SINGLE : i); } this.alive[i] = 1; this.nAlive++; this.bst[i] = FROZEN; this.single[i] = q.single; this.bbld[i] = b.id; this.born[i] = -1e3;
        this.pose.set(q.pose, i * 7); this.prev.set(q.pose, i * 7); this.ref.set(q.pose, i * 7); this.com.set(q.com, i * 3); this.aabb.set(q.box, i * 6); [this.bmass[i], this.pmass[i], this.cmass[i], this.rad[i], this.hollow[i], this.fLo[i], this.fHi[i]] = q.m; this.mark(i); this.sendOnce.add(i); // 停着、附近没动静：不进物理世界，等 wakeCells 需要时再放
      }
    } for (let i = this.nb; i < this.parts.length; i++) this.parts[i].length = 0;
  }
  private grow(n: number) {
    if (n <= this.cap) return; const cap = Math.max(n, this.cap * 2), old = this as unknown as Record<string, unknown>;
    const g = (name: string, C: new (n: number) => { set(a: never): void }, w: number) => { const a = new C(cap * w); if (old[name]) a.set(old[name] as never); old[name] = a; };
    g('loc', Float64Array, 7); g('rest', Float64Array, 7); g('half', Float32Array, 3); g('lbox', Float32Array, 3);
    for (const k of ['mass', 'tough', 'wear', 'brittle', 'over', 'shr']) g(k, Float32Array, 1);
    for (const k of ['kind', 'mat', 'shape', 'st', 'anchored', 'chunkN', 'partFlag', 'awake', 'skin', 'boxed']) g(k, Uint8Array, 1); g('floor', Int8Array, 1); g('bldOf', Uint16Array, 1);
    for (const k of ['owner', 'attach', 'parent', 'chunk0', 'colOwner']) g(k, Int32Array, 1); this.cap = cap;
  }

  // ---------- 摆放 ----------
  spawn(def: AssetDef, id: number, base: number, pos: number[], yaw: number, fixed: boolean) {
    const nP = def.pieces.length / 9, quad = nP > 1200, cellAt = new Map<number, number>(); if (nP > MAX_PIECES) throw new Error(`${def.name} 有 ${nP} 件，一栋最多 ${MAX_PIECES}`); let nParts = nP; for (let i = 0; i < nP; i++) nParts += def.protos[def.pieces[i * 9]].chunks.length;
    this.grow(base + nParts); this.nParts = Math.max(this.nParts, base + nParts);
    const pose = new Float64Array([pos[0], pos[1], pos[2], 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]), nL = def.links.length / 3;
    if (this.nLinks + nL > this.linkOk.length) { const n = (this.nLinks + nL) * 2, a = new Uint8Array(n), b = new Float32Array(n); a.set(this.linkOk); b.set(this.linkKN); this.linkOk = a; this.linkKN = b; }
    const b: Bld = { id, name: def.name, def, base, nP, nParts, fixed, pose, linkBase: this.nLinks, adj0: new Int32Array(nP + 1), adjTo: new Int32Array(nL * 2), adjLink: new Int32Array(nL * 2), gap: new Float32Array(nL), min: new Float64Array(3).fill(1e9), max: new Float64Array(3).fill(-1e9), storeys: [], storeyMass: 0, mass: 0, rest: nP, mat: 0, sore: false, dirty: false, hot: 0, pending: 0, releasedAt: -1, car: false, cells: [], co: new Uint16Array(nP), push: { n: 0, x: 0, y: 0, z: 0 }, trem: 0 };
    this.nLinks += nL; this.blds[id] = b; let c = base + nP;
    for (let i = 0; i < nP; i++) {
      const p = base + i, pr = def.protos[def.pieces[i * 9]]; for (let k = 0; k < 7; k++) this.loc[p * 7 + k] = def.pieces[i * 9 + 1 + k];
      this.set(p, pr.kind, pr.mat, pr.half, pr.mass, pr.toughness, pr.collider, id); this.floor[p] = def.pieces[i * 9 + 8] % 100 /* 百位只给画面分临街和里间 */; this.anchored[p] = def.anchored[i]; this.parent[p] = -1; this.chunk0[p] = c; this.chunkN[p] = pr.chunks.length; this.hull[p] = pr.hull;
      this.owner[p] = REST; this.colOwner[p] = HIDDEN; pmul(this.rest, p * 7, pose, 0, this.loc, p * 7); this.touchPart(p); b.mass += pr.mass;
      for (const ch of pr.chunks) {
        const L = [ch.pos[0], ch.pos[1], ch.pos[2], 0, 0, 0, 1]; pmul(this.loc, c * 7, this.loc, p * 7, L, 0); pmul(this.rest, c * 7, pose, 0, this.loc, c * 7);
        this.set(c, pr.kind, pr.mat, ch.half, ch.mass, pr.toughness * 0.7, 0, id); this.shr[c] = Math.max(0.5, Math.min(0.96, 0.97 * Math.cbrt(ch.mass / pr.mass * (pr.half[0] * pr.half[1] * pr.half[2]) / Math.max(1e-6, ch.half[0] * ch.half[1] * ch.half[2])))); this.floor[c] = this.floor[p]; this.anchored[c] = 0; this.parent[c] = p; this.chunkN[c] = 0; this.owner[c] = HIDDEN; this.colOwner[c] = HIDDEN; this.col[c] = null; c++;
      }
      obbExt(E3, this.loc, p * 7 + 3, pr.half[0], pr.half[1], pr.half[2]); this.lbox.set(E3, p * 3); for (let k = this.chunk0[p]; k < c; k++) { obbExt(D3, this.loc, k * 7 + 3, this.half[k * 3], this.half[k * 3 + 1], this.half[k * 3 + 2]); this.lbox.set(D3, k * 3); } const mg = pr.kind <= K.beam ? 0.75 : 0.5 /* 大楼临街的柱子缩在窗后 .67 米，也算外皮，不然塌的时候质心偏、临街一侧没有碰撞盒 */; this.skin[p] = Math.abs(this.loc[p * 7]) + E3[0] > def.size[0] / 2 - mg || Math.abs(this.loc[p * 7 + 2]) + E3[2] > def.size[2] / 2 - mg ? 1 : 0; for (let k = this.chunk0[p]; k < c; k++) this.skin[k] = this.skin[p];
      const e = E3; obbExt(e, this.rest, p * 7 + 3, pr.half[0], pr.half[1], pr.half[2]);
      const ck = quad ? this.floor[p] * 4 + (this.loc[p * 7] > 0 ? 1 : 0) + (this.loc[p * 7 + 2] > 0 ? 2 : 0) : this.floor[p]; let ci = cellAt.get(ck); // 件多的楼一层再分四个象限
      if (ci === undefined) { cellAt.set(ck, ci = b.cells.length); b.cells.push({ floor: this.floor[p], parts: [], min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9], near: -1 }); } const cl = b.cells[ci]; b.co[i] = ci; cl.parts.push(p); for (let k = 0; k < 3; k++) { cl.min[k] = Math.min(cl.min[k], this.rest[p * 7 + k] - e[k]); cl.max[k] = Math.max(cl.max[k], this.rest[p * 7 + k] + e[k]); }
      for (let k = 0; k < 3; k++) { b.min[k] = Math.min(b.min[k], this.rest[p * 7 + k] - e[k]); b.max[k] = Math.max(b.max[k], this.rest[p * 7 + k] + e[k]); }
    }
    for (let i = 0; i < nL; i++) { this.linkOk[b.linkBase + i] = 1; this.linkKN[b.linkBase + i] = def.links[i * 3 + 2]; b.adj0[def.links[i * 3] + 1]++; b.adj0[def.links[i * 3 + 1] + 1]++; }
    for (let i = 0; i < nP; i++) b.adj0[i + 1] += b.adj0[i]; const at = b.adj0.slice();
    for (let i = 0; i < nL; i++) { const x = def.links[i * 3], y = def.links[i * 3 + 1], l = b.linkBase + i; b.adjTo[at[x]] = y; b.adjLink[at[x]++] = l; b.adjTo[at[y]] = x; b.adjLink[at[y]++] = l; b.gap[i] = this.apart(base + x, base + y); }
    return b;
  }
  /** 两块在本地坐标里的包围盒隔多远，重叠是负数。楼里的件都横平竖直，这样算就够准 */
  apart(a: number, b: number) { let g = -1e9; for (let k = 0; k < 3; k++) g = Math.max(g, Math.abs(this.loc[a * 7 + k] - this.loc[b * 7 + k]) - this.lbox[a * 3 + k] - this.lbox[b * 3 + k]); return g; }
  /** p 缺了一块：剩下的残块够不着的邻居，连接断开；几块残块里和谁都不挨着的那些返回给调用方扔下去。不然招贴、窗框、半截管子会挂在空气上 */
  trimLinks(p: number): number[] {
    const b = this.blds[this.bldOf[p]], i = p - b.base; if (this.st[p] !== PARTIAL) return []; const left = (x: number) => { if (this.st[x] !== PARTIAL) return [x]; const L: number[] = []; for (let c = this.chunk0[x]; c < this.chunk0[x] + this.chunkN[x]; c++) if (this.attach[c] === x) L.push(c); return L; }, A = left(p), held = new Set<number>(), near = (x: number, y: number, g: number) => this.apart(x, y) <= g; if (this.anchored[p]) for (const x of A) if (this.loc[x * 7 + 1] - this.lbox[x * 3 + 1] < 0.4) held.add(x);
    for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) { const l = b.adjLink[a], q = b.base + b.adjTo[a]; if (!this.linkOk[l] || this.st[q] === GONE) continue; let g = 1e9; const lim = Math.max(0, b.gap[l - b.linkBase]) + 0.05; for (const y of left(q)) for (const x of A) { const d = this.apart(x, y); if (d <= lim) held.add(x); if (d < g) g = d; } if (g > lim) this.cutLink(l); }
    for (let more = true; more;) { more = false; for (const x of A) if (!held.has(x)) for (const y of held) if (near(x, y, 0.05)) { held.add(x); more = true; break; } } return A.filter(x => !held.has(x));
  }
  private set(p: number, kind: number, mat: number, h: number[], mass: number, tough: number, shape: number, bld: number) {
    this.kind[p] = kind; this.mat[p] = mat; this.half.set(h, p * 3); this.mass[p] = Math.max(mass, 0.5); this.tough[p] = tough; this.shape[p] = shape; this.bldOf[p] = bld; this.wear[p] = 0; this.brittle[p] = 1; this.over[p] = 0; this.st[p] = INTACT; this.attach[p] = -1; this.col[p] = null;
  }

  // ---------- 改逻辑状态（都记日志） ----------
  private touchPart(p: number) { if (!this.partFlag[p]) { this.partFlag[p] = 1; this.dirtyParts.push(p); } }
  touchBody(b: number) { if (this.undoing) this.undone[b] = 1; if (!this.bodyFlag[b]) { this.bodyFlag[b] = 1; this.dirtyBodies.push(b); } }
  /** 一步开头做的改动（命令、断裂）记在这一刻之后一点点，步末的改动记在这一刻：倒到整步时刻才和当时看到的完全一样 */ eps = 0;
  log(k: number, i: number, old: number) { if (!this.undoing) this.jr.push(this.t + this.eps, k, i, old); }
  /** 楼层破坏那一套开没开（fx2=1） */ ruin: RuinSim | null = null; /** 等着发给画面的磨损，成对 */ wops: number[] = []; private shownWear(p: number) { return Math.max(Math.min(1, this.wear[p]), this.over[p] > 0 ? 0.25 + 0.7 * Math.min(1, this.over[p]) : 0); }
  private wearOp(p: number) { if (this.ruin) this.wops.push(p, this.shownWear(p)); }
  setWear(p: number, v: number) { this.log(J.WEAR, p, this.wear[p]); this.wear[p] = v; this.wearOp(p); }
  setBrittle(p: number, v: number) { if (this.brittle[p] !== v) { this.log(J.BRITTLE, p, this.brittle[p]); this.brittle[p] = v; } }
  setOver(p: number, v: number) { const old = this.over[p]; this.log(J.OVER, p, old); this.over[p] = v; if (Math.floor(old * 16) !== Math.floor(v * 16)) this.wearOp(p); }
  setTrem(b: Bld, v: number) { if (Math.abs(b.trem - v) > 0.08 || (v === 0 && b.trem > 0)) { this.log(J.TREM, b.id, b.trem); b.trem = v; } }
  cutLink(l: number) { if (this.linkOk[l]) { this.log(J.LINK, l, 1); this.linkOk[l] = 0; } }
  setSt(p: number, v: number) { if (this.st[p] !== v) { this.log(J.ST, p, this.st[p]); const seen = this.st[p] === INTACT; this.st[p] = v; if (seen !== (v === INTACT)) this.op(p); this.touchPart(p); } }
  setAttach(c: number, v: number) { if (this.attach[c] !== v) { this.log(J.ATTACH, c, this.attach[c]); this.attach[c] = v; } }
  /** 告诉画面：这块现在跟着谁 */
  op(p: number) { const o = this.st[p] === INTACT ? this.owner[p] : HIDDEN; this.ops.push(p, o >= 0 && this.single[o] ? o | SINGLE : o); }
  setOwner(p: number, o: number) {
    const old = this.owner[p]; if (old === o) return; this.log(J.OWNER, p, old); if (this.parent[p] < 0 && (old === REST || o === REST)) this.blds[this.bldOf[p]].rest += o === REST ? 1 : -1;
    if (old >= 0) { const L = this.parts[old], i = L.indexOf(p); if (i >= 0) { L[i] = L[L.length - 1]; L.pop(); } if (!L.length && !this.undoing) this.empty.push(old); this.massDirty[old] = 1; this.touchBody(old); }
    this.owner[p] = o; if (o >= 0) { this.parts[o].push(p); this.massDirty[o] = 1; this.touchBody(o); } this.op(p); this.touchPart(p);
  }
  /** 构件连同挂在它身上的残块一起换归属 */
  setNode(p: number, o: number) {
    this.setOwner(p, o); if (this.st[p] === PARTIAL) this.follow(p, p, o);
    const b = this.blds[this.bldOf[p]], i = p - b.base; for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) { const q = b.base + b.adjTo[a]; if (this.st[q] !== INTACT) this.follow(q, p, o); }
  }
  /** 又掉了一块：整件那个盒子不准了，换成一块碎块一个 */
  unbox(p: number) { if (!this.boxed[p]) return; this.boxed[p] = 0; this.touchPart(p); for (let c = this.chunk0[p]; c < this.chunk0[p] + this.chunkN[p]; c++) this.touchPart(c); this.touchBodyOf(p); }
  private follow(q: number, holder: number, o: number) { const c0 = this.chunk0[q], n = this.chunkN[q]; for (let c = c0; c < c0 + n; c++) if (this.attach[c] === holder) this.setOwner(c, o); }

  // ---------- 体 ----------
  /** frame: single=这块自己的坐标；否则整件资产的坐标 */
  newBody(bld: number, single: boolean, pose: ArrayLike<number>, pi: number, vel?: ArrayLike<number>) {
    if (!this.ids()) this.squeeze(RESERVE, 5); let b = this.freeB.pop(); if (b !== undefined) { this.falling[b] = this.tipped[b] = this.lump[b] = 0; /* 倒流撤销了出生，松手头一步 flush 之前就又用上这个号：旧刚体还没拆，不先拆干净，新的会瞬移到它那儿去，或者带着它的碰撞体 */ const r = this.rb[b]; if (r) this.scrap(b, r); } else { if (this.nb >= MAX_BODIES) return -1; b = this.nb++; this.parts[b] = []; this.rb[b] = null; }
    this.log(J.BORN, b, 0); this.alive[b] = 1; this.rad[b] = 0; this.bmass[b] = 0; this.hollow[b] = 0; this.nAlive++; this.single[b] = single ? 1 : 0; this.bbld[b] = bld; this.parts[b].length = 0; this.keys.last[b] = -1;
    for (let k = 0; k < 7; k++) this.pose[b * 7 + k] = this.prev[b * 7 + k] = pose[pi + k]; this.com[b * 3] = this.com[b * 3 + 1] = this.com[b * 3 + 2] = 0;
    for (let k = 0; k < 3; k++) { const v = vel ? vel[k] : 0, w = vel ? vel[3 + k] : 0; this.lv[b * 3 + k] = this.lv1[b * 3 + k] = this.lv2[b * 3 + k] = v; this.av[b * 3 + k] = this.av1[b * 3 + k] = this.av2[b * 3 + k] = w; }
    this.born[b] = this.t; this.fade[b] = Infinity; this.still[b] = 0; this.cool[b] = 0; this.lively[b] = this.t + 3.5; this.bst[b] = 0; this.solid[b] = 1; this.setBst(b, ACTIVE, true); this.massDirty[b] = 1; this.touchBody(b); this.extraKeys.add(b); return b;
  }
  setBst(b: number, s: number, quiet = false) {
    if (this.bst[b] === s) return; if (s === ACTIVE && this.drives.size && !this.undoing) leave(this, b); if (!quiet) this.log(J.BST, b, this.bst[b]); this.bst[b] = s; this.touchBody(b); this.extraKeys.add(b); this.sendOnce.add(b); this.still[b] = 0; this.quiet[b] = 0; this.ready[b] = 0; this.moved[b] = quiet && s === ACTIVE && !this.undoing ? 1 : 0;
    if (s === ACTIVE && !this.solid[b]) this.bodyOn(b, 1); if (s === FROZEN) this.nearT[b] = this.t;
    if (s === ACTIVE) { this.wokeAny = true; if (this.actAt[b] < 0) { this.actAt[b] = this.act.length; this.act.push(b); } this.mark(b); for (let k = 0; k < 7; k++) this.ref[b * 7 + k] = this.pose[b * 7 + k]; }
    else { this.dropAct(b); for (let k = 0; k < 3; k++) this.lv[b * 3 + k] = this.av[b * 3 + k] = 0; if (s === FROZEN) this.bodyAabb(b); }
  }
  /** 记住现在的位姿，之后挪远了就通知压在上面的 */
  mark(b: number) { for (let k = 0; k < 3; k++) this.wakePos[b * 3 + k] = this.pose[b * 7 + k]; for (let k = 0; k < 4; k++) this.wakeRot[b * 4 + k] = this.pose[b * 7 + 3 + k]; }
  private dropAct(b: number) { const i = this.actAt[b]; if (i < 0) return; const l = this.act.pop()!; if (l !== b) { this.act[i] = l; this.actAt[l] = i; } this.actAt[b] = -1; }
  /** 淡出：先不再碰撞，缩没以后 kill */
  startFade(b: number) { if (this.fade[b] < Infinity || !this.alive[b]) return; this.log(J.FADE, b, Infinity); this.fade[b] = this.t; this.nAlive--; this.disturb(b); this.touchBody(b); }
  kill(b: number) {
    if (!this.alive[b]) return; for (const p of this.parts[b].slice()) this.setOwner(p, HIDDEN);
    this.log(J.DEAD, b, this.bst[b]); this.alive[b] = 0; if (this.fade[b] === Infinity) this.nAlive--; this.dropAct(b); this.touchBody(b); this.splitQueue.delete(b); this.extraKeys.add(b);
    const e = this.extOf.get(b); if (e !== undefined) this.extOps.push([e, -1]);
  }
  /** 块在世界里的位姿 */
  partPose(p: number, o: Float64Array, oi = 0) {
    const b = this.owner[p];
    if (b < 0) for (let k = 0; k < 7; k++) o[oi + k] = this.rest[p * 7 + k]; else if (this.single[b]) for (let k = 0; k < 7; k++) o[oi + k] = this.pose[b * 7 + k]; else pmul(o, oi, this.pose, b * 7, this.loc, p * 7);
  }
  /** 还没露面的碎块，假设它跟着 own 时的位姿 */
  partPose2(c: number, o: Float64Array, own: number) { const old = this.owner[c]; this.owner[c] = own; if (own >= 0 && this.single[own]) { pmul(o, 0, this.pose, own * 7, REL(this, c), 0); } else this.partPose(c, o); this.owner[c] = old; }
  touchBodyOf(p: number) { if (this.owner[p] >= 0) { this.massDirty[this.owner[p]] = 1; this.touchBody(this.owner[p]); } }
  worldCom(b: number, o: Float64Array) { qrot(o, 0, this.pose, b * 7 + 3, this.com[b * 3], this.com[b * 3 + 1], this.com[b * 3 + 2]); for (let k = 0; k < 3; k++) o[k] += this.pose[b * 7 + k]; }
  /** 体上某个世界点的速度；pre=true 取撞之前的 */
  velAt(b: number, x: number, y: number, z: number, o: Float64Array, pre = false) {
    const c = C3; this.worldCom(b, c); const L = pre ? this.lv2 : this.lv, W = pre ? this.av2 : this.av, i = b * 3, rx = x - c[0], ry = y - c[1], rz = z - c[2];
    o[0] = L[i] + W[i + 1] * rz - W[i + 2] * ry; o[1] = L[i + 1] + W[i + 2] * rx - W[i] * rz; o[2] = L[i + 2] + W[i] * ry - W[i + 1] * rx;
  }
  /** 质量、质心、半径。构件少了质心会移，速度跟着换算到新质心 */
  recalc(b: number) {
    this.massDirty[b] = 0; const L = this.parts[b], s = this.shot.get(b);
    if (s) { this.bmass[b] = s.density * 4.19 * s.radius ** 3; this.pmass[b] = phys(this.bmass[b]); this.rad[b] = s.radius; this.cmass[b] = this.bmass[b]; return; }
    let m = 0, x = 0, y = 0, z = 0; const sg = this.single[b];
    // 几百件连成的大块：里头的梁板柱碰不到外面，只给外皮和最上最下两层装碰撞盒，步进能省一半
    let lo = 99, hi = -99; const hol = !sg && (this.falling[b] || L.length > 150) && !this.blds[this.bbld[b]].car ? 1 : 0; if (hol) for (const p of L) { const k = this.kind[p]; if (k <= K.slab) { lo = Math.min(lo, this.floor[p]); hi = Math.max(hi, this.floor[p]); } }
    if (hol !== this.hollow[b] || (hol && (lo !== this.fLo[b] || hi !== this.fHi[b]))) { this.hollow[b] = hol; this.fLo[b] = lo; this.fHi[b] = hi; for (const p of L) this.touchPart(p); } let all = 0;
    for (const p of L) { if (this.st[p] === PARTIAL) continue; /* 残件只剩几块碎块，质量算在碎块头上 */ const w = this.mass[p]; all += w; if (hol && !this.shell(p, b)) continue; m += w; if (!sg) { x += w * this.loc[p * 7]; y += w * this.loc[p * 7 + 1]; z += w * this.loc[p * 7 + 2]; } }
    if (!m) { m = all = 0; for (const p of L) { const w = this.mass[p]; m += w; all += w; x += w * this.loc[p * 7]; y += w * this.loc[p * 7 + 1]; z += w * this.loc[p * 7 + 2]; } if (!m) return; } x /= m; y /= m; z /= m; const i = b * 3;
    if (this.bmass[b] > 0 && !sg && this.rb[b]) {
      const d = D3; qrot(d, 0, this.pose, b * 7 + 3, x - this.com[i], y - this.com[i + 1], z - this.com[i + 2]);
      for (const [l, w] of [[this.lv, this.av], [this.lv1, this.av1], [this.lv2, this.av2]] as const) { const a = w[i], e = w[i + 1], f = w[i + 2]; l[i] += e * d[2] - f * d[1]; l[i + 1] += f * d[0] - a * d[2]; l[i + 2] += a * d[1] - e * d[0]; }
      this.velDirty[b] = 1;
    }
    this.com[i] = x; this.com[i + 1] = y; this.com[i + 2] = z; this.bmass[b] = all; this.cmass[b] = m; this.pmass[b] = phys(all); let r = 0;
    for (const p of L) { if (this.st[p] === PARTIAL) continue; const h = Math.hypot(this.half[p * 3], this.half[p * 3 + 1], this.half[p * 3 + 2]); r = Math.max(r, h + (sg ? 0 : Math.hypot(this.loc[p * 7] - x, this.loc[p * 7 + 1] - y, this.loc[p * 7 + 2] - z))); } this.rad[b] = r;
  }
  private shell(p: number, b: number) { const f = this.floor[p]; if (this.falling[b]) return this.skin[p] === 1 && this.kind[p] <= K.beam; return (this.skin[p] === 1 && this.mass[p] > 40) || f <= this.fLo[b] + 1 || f >= this.fHi[b]; }
  bodyAabb(b: number, L = this.parts[b]) {
    const a = this.aabb, i = b * 6; a[i] = a[i + 1] = a[i + 2] = 1e9; a[i + 3] = a[i + 4] = a[i + 5] = -1e9;
    for (const p of L) { if (this.st[p] === PARTIAL) continue; this.partPose(p, P7); obbExt(E3, P7, 3, this.half[p * 3], this.half[p * 3 + 1], this.half[p * 3 + 2]); for (let k = 0; k < 3; k++) { a[i + k] = Math.min(a[i + k], P7[k] - E3[k]); a[i + 3 + k] = Math.max(a[i + 3 + k], P7[k] + E3[k]); } }
    if (!L.length) for (let k = 0; k < 3; k++) { a[i + k] = this.pose[b * 7 + k] - this.rad[b]; a[i + 3 + k] = this.pose[b * 7 + k] + this.rad[b]; }
  }
  /** 这个体（或这块）要离开原地：登记它占的地方 */
  disturb(b: number, L = this.parts[b]) { this.bodyAabb(b, L); this.disturbed.push(...this.aabb.subarray(b * 6, b * 6 + 6)); }
  disturbPart(p: number) { this.partPose(p, P7); obbExt(E3, P7, 3, this.half[p * 3], this.half[p * 3 + 1], this.half[p * 3 + 2]); this.disturbed.push(P7[0] - E3[0], P7[1] - E3[1], P7[2] - E3[2], P7[0] + E3[0], P7[1] + E3[1], P7[2] + E3[2]); }
  /** 一大片楼要走了：先前掉在各层楼板上、已经停稳的东西全叫醒，不然会留在半空 */
  wakeIn(n: number, L: number[]) { this.bodyAabb(n, L); const a = this.aabb, i = n * 6, g = 0.3; for (let b = 0; b < this.nb; b++) { if (b === n || !this.alive[b] || this.bst[b] !== FROZEN || this.fade[b] < Infinity) continue; const j = b * 6; if (a[j] < a[i + 3] + g && a[j + 3] > a[i] - g && a[j + 1] < a[i + 4] + g && a[j + 4] > a[i + 1] - g && a[j + 2] < a[i + 5] + g && a[j + 5] > a[i + 2] - g) this.setBst(b, ACTIVE); } }
  /** 压在被惊动的地方上面的，底下没别的托着就叫醒。停稳的体先按 4 米一格摊开再找，不全场两两比 */
  settleDisturbed() {
    const D = this.disturbed; if (!D.length || this.act.length >= this.maxBodies) return; if (D.length > 6 * 400) D.splice(0, D.length - 6 * 400); // 底下还有别的东西托着就不醒：石堆里互相咬死的块不会因为少了一个邻居就散，否则会一圈圈传下去没完没了
    const a = this.aabb, g = 0.06, n = this.nb, S = SG, I = SI; let m = 0; S.fill(0); const box = (i: number, e: number) => { G4[0] = cl((a[i] - e) / 4 + 32); G4[1] = cl((a[i + 2] - e) / 4 + 32); G4[2] = cl((a[i + 3] + e) / 4 + 32); G4[3] = cl((a[i + 5] + e) / 4 + 32); };
    for (let b = 0; b < n; b++) if (this.alive[b] && this.bst[b] === FROZEN) { box(b * 6, 0); for (let z = G4[1]; z <= G4[3]; z++) for (let x = G4[0]; x <= G4[2]; x++) S[z * 64 + x + 1]++; }
    for (let k = 0; k < 4096; k++) S[k + 1] += S[k]; m = S[4096]; if (m > SI.length) SI = new Int32Array(m * 2); const J = m > I.length ? SI : I, At = SA; At.set(S);
    for (let b = 0; b < n; b++) if (this.alive[b] && this.bst[b] === FROZEN) { box(b * 6, 0); for (let z = G4[1]; z <= G4[3]; z++) for (let x = G4[0]; x <= G4[2]; x++) J[At[z * 64 + x]++] = b; }
    const hit = HITS, L: number[] = []; for (let d = 0; d < D.length; d += 6) { const x0 = cl((D[d] - g) / 4 + 32), z0 = cl((D[d + 2] - g) / 4 + 32), x1 = cl((D[d + 3] + g) / 4 + 32), z1 = cl((D[d + 5] + g) / 4 + 32), y0 = (D[d + 1] + D[d + 4]) / 2 - g; for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) for (let k = S[z * 64 + x]; k < S[z * 64 + x + 1]; k++) { const b = J[k], i = b * 6; if (!hit[b] && a[i] < D[d + 3] + g && a[i + 3] > D[d] - g && a[i + 1] < D[d + 4] + g && a[i + 4] > y0 && a[i + 2] < D[d + 5] + g && a[i + 5] > D[d + 2] - g) { hit[b] = 1; L.push(b); } } }
    L.sort((x, y) => x - y); for (const b of L) { hit[b] = 0; const i = b * 6, my = (a[i + 1] + a[i + 4]) / 2; let under = a[i + 1] < 0.25 ? 2 : 0; box(i, 0); const x0 = G4[0], z0 = G4[1], x1 = G4[2], z1 = G4[3];
      for (let z = z0; z <= z1 && under < 3; z++) for (let x = x0; x <= x1 && under < 3; x++) for (let k = S[z * 64 + x]; k < S[z * 64 + x + 1] && under < 3; k++) { const c = J[k]; if (c === b || this.bst[c] !== FROZEN) continue; const j = c * 6; if (Math.max(x0, cl(a[j] / 4 + 32)) !== x || Math.max(z0, cl(a[j + 2] / 4 + 32)) !== z) continue; if (a[j + 1] + a[j + 4] < 2 * my - 0.05 && a[j + 4] > a[i + 1] - g && a[j] < a[i + 3] && a[j + 3] > a[i] && a[j + 2] < a[i + 5] && a[j + 5] > a[i + 2]) under++; }
      if (under < (this.parts[b].length > 1 ? 3 : 2)) this.setBst(b, ACTIVE); }
    D.length = 0;
  }
  /** 每隔几步看一次：活动体附近的层放进物理世界，两秒没人靠近就拿出来。马上要碰到的（两步之内）当步放，其余一次最多放两百来件，剩下的下一步接着放，免得松手、出手那一步一口气建两千个碰撞体 */
  wakeCells() {
    const a = this.act, P = this.pose, lo = this.gLo, hi = this.gHi, lo2 = this.uLo, hi2 = this.uHi, t = this.t; lo.fill(1e9); hi.fill(-1e9); lo2.fill(1e9); hi2.fill(-1e9); let room = 220, left = false;
    // 先把活动体（加上余量）涂到 4 米一格的平面图上，每格记高度范围，再让静止的东西去查。近的一张、急的一张
    for (let n = 0; n < a.length; n++) {
      const b = a[n], i = b * 7, j = b * 3, v = Math.abs(this.lv[j]) + Math.abs(this.lv[j + 1]) + Math.abs(this.lv[j + 2]), m = this.rad[b] + 1.2 + 0.1 * v, u0 = this.rad[b] + 0.3 + 0.04 * v; let x = P[i], y = P[i + 1], z = P[i + 2]; if (!this.single[b]) { this.worldCom(b, C3); x = C3[0]; y = C3[1]; z = C3[2]; }
      for (let q = 0; q < 2; q++) { const r = q ? u0 : m, L = q ? lo2 : lo, H = q ? hi2 : hi, x0 = cl((x - r) / 4 + 32), x1 = cl((x + r) / 4 + 32), z0 = cl((z - r) / 4 + 32), z1 = cl((z + r) / 4 + 32); for (let u = z0; u <= z1; u++) for (let w = x0; w <= x1; w++) { const k = u * 64 + w; if (y - r < L[k]) L[k] = y - r; if (y + r > H[k]) H[k] = y + r; } }
    }
    const near = (L: Float32Array, H: Float32Array, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => { const x0 = cl(ax / 4 + 32), x1 = cl(bx / 4 + 32), z0 = cl(az / 4 + 32), z1 = cl(bz / 4 + 32); for (let u = z0; u <= z1; u++) for (let v = x0; v <= x1; v++) { const k = u * 64 + v; if (L[k] < by && H[k] > ay) return true; } return false; };
    for (const b of this.blds) { if (!b || b.car) continue; for (const c of b.cells) { const m = c.min, M0 = c.max; if (a.length && near(lo, hi, m[0], m[1], m[2], M0[0], M0[1], M0[2])) { if (c.near < 0) { if (room <= 0 && !near(lo2, hi2, m[0], m[1], m[2], M0[0], M0[1], M0[2])) { left = true; continue; } room -= c.parts.length; this.cellOn(c, 1); } c.near = t; } else if (c.near >= 0 && t - c.near > 1.5) { c.near = -1; this.cellOn(c, 0); } } }
    const A = this.aabb; for (let b = 0; b < this.nb; b++) { if (!this.alive[b] || this.bst[b] !== FROZEN) continue; const i = b * 6; if (a.length && near(lo, hi, A[i], A[i + 1], A[i + 2], A[i + 3], A[i + 4], A[i + 5])) { if (!this.solid[b]) { if (room <= 0 && !near(lo2, hi2, A[i], A[i + 1], A[i + 2], A[i + 3], A[i + 4], A[i + 5])) { left = true; continue; } room -= this.parts[b].length; this.bodyOn(b, 1); } this.nearT[b] = t; } else if (this.solid[b] && t - this.nearT[b] > 1.5) this.bodyOn(b, 0); }
    return left;
  }
  private bodyOn(b: number, v: number) { this.solid[b] = v; this.touchBody(b); for (const p of this.parts[b]) this.touchPart(p); }
  private cellOn(c: Bld['cells'][number], v: number) { for (const p of c.parts) { this.awake[p] = v; this.touchPart(p); for (let k = this.chunk0[p]; k < this.chunk0[p] + this.chunkN[p]; k++) { this.awake[k] = v; if (this.owner[k] === REST) this.touchPart(k); } } }

  /** 还能多几块在动：上限只数在动的，停稳的几乎不花物理时间 */
  slots() { return Math.min(this.maxBodies - this.act.length, TOTAL - this.nAlive, this.ids() - RESERVE); }
  /** 还剩几个空号 */ ids() { return MAX_BODIES - this.nb + this.freeB.length; }
  /** 号快用完了：把最老的历史提前忘掉，一秒一秒地忘，腾够 want 个为止，至少留最近 least 秒。能倒回的时间短一点，好过整栋楼变没 */
  private squeeze(want: number, least: number) {
    for (let age = KEEP - 1; age >= least && this.ids() < want; age--) { const t = this.t - age; this.keys.evict(t); this.jr.evict(t, (k, i) => this.evicted(k, i)); this.heap.evict(t); this.keys.lost = Math.max(this.keys.lost, t); }
  }
  /** 该裂开却没拿到号的体：下一步再裂 */ later: number[] = [];
  /** 还有多少余地把撞坏的打成碎块，0..1。动着的越多越吝啬，省下来的变成细料堆，不会凭空少 */
  spare() { return Math.max(0.04, Math.min(1, 1.7 * (1 - this.act.length / this.budget))) * Math.min(1, 3 * (1 - this.act.length / this.maxBodies)) * Math.min(1, 4 * (1 - this.nAlive / TOTAL)) * Math.min(1, Math.max(0, this.ids() - RESERVE) / LOW); }
  /** 记一笔碎料：kg 总共多少，fine 其中多少是细料。y 高就晚一点落地 */
  drop(x: number, y: number, z: number, kg: number, fine: number, R: number) { if (kg < 2) return; this.log(J.FINE, 0, this.fineKg); this.fineKg += fine; const v = bulk(kg), f = bulk(fine) * FILL; if (kg > 60) [x, z] = this.heap.slide(x, z, this.rand()); this.heap.add(this.t + this.eps, x, z, v, f, R); if (f > 0.002) this.dep.push(this.t + Math.sqrt(Math.max(0, y - this.heap.high(x, z)) / 4.9), x, z, f, R); }
  /** 体换了碰撞规则（开始塌、塌完）：已有的碰撞体跟着改组 */
  regroup(b: number) { for (const p of this.parts[b]) { this.touchPart(p); const c = this.col[p]; if (c && this.colOwner[p] === b) c.setCollisionGroups(this.group(p, b)); } }
  /** 碰撞组。1 站着的构件 2 重的 4 轻的 8 汽车和街道物件 16 正在往下坐的大块 32 地面 64 不可破坏的盒子。
   *  轻的杂物之间不互相碰；往下坐的大块只碰旁边的楼，和石堆、汽车的关系由 fall.ts 的压溃面管 */
  private group(p: number, o: number) { return this.falling[o] ? 0x0010_0040 : this.blds[this.bbld[o]]?.car ? 0x0008_006f : this.parts[o].length === 1 && (this.mass[p] < (mix.v > 0 ? LIGHT : 0) || (this.parent[p] >= 0 && (p * 7919) % 100 < mix.v)) ? 0x0004_006b : 0x0002_006f; }

  sweep() { for (const b of this.empty) if (this.alive[b] && !this.parts[b].length && !this.shot.has(b)) this.kill(b); this.empty.length = 0; }

  // ---------- 同步给 Rapier ----------
  flush() {
    const { R, world: w } = this; if (this.ids() < LOW) this.squeeze(LOW, 25); if (this.later.length) { for (const b of this.later) this.splitQueue.add(b); this.later.length = 0; }
    for (const b of this.dirtyBodies) if (this.alive[b] && this.massDirty[b]) { this.recalc(b); this.remass.push(b); }
    for (const p of this.dirtyParts) { this.partFlag[p] = 0; if (this.col[p] && this.colOwner[p] !== this.colWant(p)) { this.colPart.delete(this.col[p]!.handle); w.removeCollider(this.col[p]!, false); this.col[p] = null; this.colOwner[p] = HIDDEN; } }
    for (const b of this.dirtyBodies) {
      let r = this.rb[b]; const live = this.alive[b] && this.fade[b] === Infinity && (this.bst[b] === ACTIVE || this.solid[b] === 1);
      if (r && !live) this.scrap(b, r);
      else if (live) {
        // 停住的要拆了重建成不动的：只改类型的话它仍留在引擎“醒着”的名单里，每步照样搬来搬去，动的只有两三百件，醒着的有一千多件
        if (r && this.bst[b] === FROZEN && r.bodyType() === R.RigidBodyType.Dynamic) { this.drop1(b, r); r = null; for (const p of this.parts[b]) this.touchPart(p); }
        const i = b * 7, j = b * 3, fixed = this.bst[b] === FROZEN, P = this.pose;
        if (!r) {
          const s = this.shot.get(b);
          const d = (fixed ? this.drives.size && riding(this, b) ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed() : R.RigidBodyDesc.dynamic()).setTranslation(P[i], P[i + 1], P[i + 2]).setRotation({ x: P[i + 3], y: P[i + 4], z: P[i + 5], w: P[i + 6] }).setCanSleep(false).setLinearDamping(0.02).setAngularDamping(0.15); if (s && s.doneAt < Infinity) d.setLinearDamping(1.6).setAngularDamping(2);
          if (!fixed) d.setLinvel(this.lv[j], this.lv[j + 1], this.lv[j + 2]).setAngvel({ x: this.av[j], y: this.av[j + 1], z: this.av[j + 2] });
          if (s) d.setCcdEnabled(true); this.rb[b] = w.createRigidBody(d); this.velDirty[b] = 1; this.poseDirty[b] = 0;
          if (s) this.shotCol.set(w.createCollider(R.ColliderDesc.ball(s.radius).setMass(this.pmass[b]).setFriction(0.8).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(this.pmass[b] * 40), this.rb[b]!).handle, b);
          for (const p of this.parts[b]) if (!this.partFlag[p]) { this.partFlag[p] = 1; this.dirtyParts.push(p); }
        } else {
          if (this.poseDirty[b]) { r.setTranslation({ x: P[i], y: P[i + 1], z: P[i + 2] }, false); r.setRotation({ x: P[i + 3], y: P[i + 4], z: P[i + 5], w: P[i + 6] }, false); this.poseDirty[b] = 0; }
          const want = fixed ? this.drives.size && riding(this, b) ? R.RigidBodyType.KinematicPositionBased : R.RigidBodyType.Fixed : R.RigidBodyType.Dynamic; if (r.bodyType() !== want) { r.setBodyType(want, !fixed); this.velDirty[b] = 1; }
        }
      }
    }
    for (const p of this.dirtyParts) { this.partFlag[p] = 0; const o = this.colWant(p); if (!this.col[p] && o !== HIDDEN) this.makeCollider(p, o); }
    this.dirtyParts.length = 0;
    for (const b of this.dirtyBodies) { this.bodyFlag[b] = 0; const r = this.rb[b]; if (r && this.velDirty[b]) this.pushVel(b); }
    this.dirtyBodies.length = 0;
  }
  /** 这个号不用了：刚体、碰撞体、投射物的登记一起拆 */
  private scrap(b: number, r: RAPIER.RigidBody) { if (this.shotCol.size) for (const [k, q] of this.shotCol) if (q === b) this.shotCol.delete(k); this.drop1(b, r); }
  /** 从物理世界里拿掉一个体，连它的碰撞体。自带的 removeRigidBody 每删一个都把全世界的碰撞体包装过一遍，几百个一起删能卡五十多毫秒；这里只摘它自己的（物理试验组查出来的） */
  private drop1(b: number, r: RAPIER.RigidBody) {
    for (const p of this.parts[b]) if (this.col[p] && this.colOwner[p] === b) { this.colPart.delete(this.col[p]!.handle); this.col[p] = null; this.colOwner[p] = HIDDEN; } type Raw = { raw: { rbNumColliders(h: number): number; rbCollider(h: number, i: number): number; remove(...a: unknown[]): void }; map: { delete(h: number): void }; unmap(h: number): void }; const w = this.world as unknown as Record<string, Raw>, B = w.bodies, C = w.colliders, h = r.handle;
    if (!B?.raw?.rbNumColliders) { for (let i = 0; i < r.numColliders(); i++) { const c = r.collider(i).handle, p = this.colPart.get(c); if (p !== undefined) { this.colPart.delete(c); this.col[p] = null; this.colOwner[p] = HIDDEN; } } this.world.removeRigidBody(r); this.rb[b] = null; return; } // 换成别的引擎时没有这些内部口子，走公开的
    for (let i = 0, n = B.raw.rbNumColliders(h); i < n; i++) { const c = B.raw.rbCollider(h, i), p = this.colPart.get(c); if (p !== undefined) { this.colPart.delete(c); this.col[p] = null; this.colOwner[p] = HIDDEN; } C.unmap(c); } B.raw.remove(h, w.islands.raw, C.raw, w.softBodies.raw, w.impulseJoints.raw, w.multibodyJoints.raw); B.map.delete(h); this.rb[b] = null;
  }
  pushVel(b: number) { this.velDirty[b] = 0; const r = this.rb[b], j = b * 3; if (!r || this.bst[b] !== ACTIVE) return; V.x = this.lv[j]; V.y = this.lv[j + 1]; V.z = this.lv[j + 2]; r.setLinvel(V, true); V.x = this.av[j]; V.y = this.av[j + 1]; V.z = this.av[j + 2]; r.setAngvel(V, true); }
  /** 这块现在该有哪种碰撞体 */
  private colWant(p: number) { const o = this.owner[p], h = this.parent[p], hull = this.st[p] === PARTIAL && this.boxed[p] === 1; if (h >= 0 && this.boxed[h] && this.attach[p] === h && this.st[h] === PARTIAL) return HIDDEN; return (o >= 0 && this.hollow[o] === 1 && !this.shell(p, o)) || (o === REST && !this.awake[p]) || (o >= 0 && this.bst[o] === FROZEN && !this.solid[o]) || (this.shape[p] === 2 && (o === REST || this.mat[p] === M.glass || this.parts[o]?.length > 1)) || (this.st[p] !== INTACT && !hull) || o === HIDDEN || (o >= 0 && (!this.alive[o] || this.fade[o] < Infinity)) ? HIDDEN : o; }
  private makeCollider(p: number, o: number) {
    const R = this.R, h = this.half, i = p * 3, j = p * 7; let hx = h[i], hy = h[i + 1], hz = h[i + 2]; const chunk = this.parent[p] >= 0;
    // 动体的碰撞盒略小：预切块的包围盒互相重叠，不缩会一出生就弹开
    if (o >= 0) { const s = chunk ? this.shr[p] : 1, g = chunk ? 0 : 0.012; hx = Math.max(0.015, Math.min(hx * s, hx - g)); hy = Math.max(0.015, Math.min(hy * s, hy - g)); hz = Math.max(0.015, Math.min(hz * s, hz - g)); }
    let d = this.shape[p] === 1 && this.hull[p] ? R.ColliderDesc.convexHull(this.hull[p]!) : null; d ??= R.ColliderDesc.cuboid(hx, hy, hz);
    const fr = this.mat[p] === M.car || this.mat[p] === M.steel ? 0.5 : 0.75;
    if (o < 0) { const r = this.rest; d.setTranslation(r[j], r[j + 1], r[j + 2]).setRotation({ x: r[j + 3], y: r[j + 4], z: r[j + 5], w: r[j + 6] }).setFriction(fr).setRestitution(0).setCollisionGroups(0x0001_000e); this.col[p] = this.world.createCollider(d); }
    else {
      const f = this.pmass[o] / Math.max(this.cmass[o], 0.01), m = this.boxed[p] && this.st[p] === PARTIAL ? this.pmass[o] : this.mass[p] * f, a = (m / 3) * (hy * hy + hz * hz), b = (m / 3) * (hx * hx + hz * hz), c = (m / 3) * (hx * hx + hy * hy), L = this.loc;
      if (!this.single[o]) d.setTranslation(L[j], L[j + 1], L[j + 2]).setRotation({ x: L[j + 3], y: L[j + 4], z: L[j + 5], w: L[j + 6] });
      // 薄板的惯量垫高一点，免得在石堆里抖
      const lo = 0.25 * Math.max(a, b, c); d.setMassProperties(m, ZERO, { x: Math.max(a, lo), y: Math.max(b, lo), z: Math.max(c, lo) }, IDQ).setFriction(fr).setRestitution(this.mat[p] === M.steel || this.mat[p] === M.car ? 0.12 : 0.03)
        .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(this.parts[o].length > 1 && !this.lump[o] ? this.pmass[o] * 0.35 : this.pmass[o] * 55);
      d.setCollisionGroups(this.group(p, o));
      this.col[p] = this.world.createCollider(d, this.rb[o]!);
    }
    this.colOwner[p] = o; this.colPart.set(this.col[p]!.handle, p);
  }

  // ---------- 倒流 ----------
  undo(kind: number, i: number, old: number) {
    this.undoing = true;
    switch (kind) {
      case J.OWNER: this.setOwner(i, old); break; case J.ST: this.setSt(i, old); break; case J.ATTACH: this.attach[i] = old; break;
      case J.WEAR: this.wear[i] = old; this.wearOp(i); break; case J.BRITTLE: this.brittle[i] = old; break; case J.OVER: this.over[i] = old; this.wearOp(i); break; case J.LINK: this.linkOk[i] = 1; break; case J.TREM: this.blds[i].trem = old; break; case J.FINE: this.fineKg = old; break;
      case J.BORN: { this.alive[i] = 0; this.nAlive--; this.dropAct(i); this.touchBody(i); this.keys.last[i] = -1; this.freeB.push(i); const e = this.extOf.get(i); if (e !== undefined) { this.extOps.push([e, -1]); this.extOf.delete(i); this.shot.delete(i); } break; }
      case J.DEAD: { this.alive[i] = 1; if (this.fade[i] === Infinity) this.nAlive++; this.bst[i] = 0; this.setBst(i, old, true); this.touchBody(i); this.sendFlag[i] = 1; const e = this.extOf.get(i); if (e !== undefined) this.extOps.push([e, i]); break; }
      case J.BST: this.setBst(i, old, true); break; case J.DRIVE: this.drives.get(i)!.on = true; break; case J.FADE: this.fade[i] = Infinity; this.nAlive++; this.sendFlag[i] = 1; this.touchBody(i); break;
    }
    this.undoing = false;
  }
  /** 死掉的体从历史里淘汰后，体号可以再用 */
  evicted(kind: number, i: number) { if (kind === J.DEAD && !this.alive[i]) { this.freeB.push(i); this.shot.delete(i); this.extOf.delete(i); } }
}
/** 物理用的质量压缩过：几百吨的大块压着几十公斤的碎块，原样给解算器会抖会炸。能量按真实质量另算 */
/** 轻于这么多公斤的、外加三分之一的碎块，互相之间不碰：堆里看不出来，接触对少三成 */ const LIGHT = 200; /** 碎块里互相不碰的占百分之几，弱机器调高；0 就是全都互相碰，轻的也碰（自写引擎多线程时用） */ export const mix = { v: 35 };
const SG = new Int32Array(4097), SA = new Int32Array(4097), G4 = new Int32Array(4), HITS = new Uint8Array(MAX_BODIES); let SI = new Int32Array(16384);
const cl = (v: number) => (v < 0 ? 0 : v > 63 ? 63 : v | 0);
export const phys = (m: number) => 1000 * Math.pow(Math.max(m, 4) / 1000, 0.55);
const E3 = new Float64Array(3), C3 = new Float64Array(3), D3 = new Float64Array(3), P7 = new Float64Array(7), V = { x: 0, y: 0, z: 0 }, ZERO = { x: 0, y: 0, z: 0 }, IDQ = { x: 0, y: 0, z: 0, w: 1 };
/** 碎块相对它的构件的位姿（预切块和构件同向） */
const R7 = new Float64Array([0, 0, 0, 0, 0, 0, 1]); const REL = (s: State, c: number) => { const p = s.parent[c], i = c * 7, j = p * 7; qrotInv(R7, 0, s.loc, j + 3, s.loc[i] - s.loc[j], s.loc[i + 1] - s.loc[j + 1], s.loc[i + 2] - s.loc[j + 2]); return R7; };
/** 连停稳的在内最多几个体：画面实例的上限管着，到了就让镜头外、最远最小的先没 */ export const TOTAL = 6500;
/** 体号：留给大片的几个；少于多少就开始省着用，碎块多半直接成细料 */ const RESERVE = 500, LOW = 3000;
export { qmul, distObb, K };
