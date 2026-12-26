// 主线程这边的画面：收物理快照，按时间插值，决定每块画在哪。整层没坏时画一整块合并网格，坏了才拆成单件。
import * as THREE from 'three';
import { K, HIDDEN, MAX_BODIES, REST, SINGLE, STRIDE, type Snap } from './defs';
import { merge, type Loaded } from './asset';
import { PartBatch } from './batch';
import { cellsOf } from '../load/cells';
import { dst, type Shared } from '../load/geo';
import { pool } from '../load/pool';
import { obbExt, pmul, qrot, qrotInv } from './sim/math';
import { Marks } from './marks';
import { rooms, wrap, DENTS, dentData, dentTex } from './skin';
import { drivePos, type Drive } from './drive';
import { low, on as ruinOn } from './ruin/load';
import { params } from '../core/flags';
import { saved } from '../ui/settings';
const NODRV: number[] = [];
import type { DamageQuery } from '../core/contracts';

interface AssetGpu { L: Loaded; piece: Int32Array; chunk: Int32Array[]; pieceGlass: Uint8Array; cells: { geo: number; floor: number; inner: boolean; shaft?: boolean }[]; cellOf: Int32Array }
/** 车灯跟着车走，别的街道物件（贩卖机、灯箱）一离开原地就断电 */ const VEHICLE = /^(car|taxi|bus|train|truck|van|scooter|bicycle)/;
export interface Inst { id: number; name: string; L: Loaded; base: number; nP: number; nParts: number; pose: Float64Array; min: Float64Array; max: Float64Array; cell0: number; fixed: boolean; /** 最重的一件，整件的位置朝向按它算 */ main: number; /** 没有地基，整件是一个动体 */ loose: boolean; /** 还在原位的件数 */ still: number; /** 每层外皮缺了几件 */ open: Int32Array; /** 大楼资产（室内件的楼层加了 100） */ tower: boolean; /** 大屏的箱体，按 列*64+行 */ led: Map<number, number> | null; /** 有柱群、能整栋塌的大楼才有 */ frame: Frame | null }
/** 能整栋塌的大楼另记的账。除了 dim 都只由各件现在归谁算出来，倒流、重置自动对 */
interface Frame { /** 每层外皮一共几件（楼层号小于 100 的） */ skin: Int32Array; /** 体号 → 每层有几件外皮在这个体里，最后一格是合计 */ by: Map<number, Int32Array>; /** 每层：楼板断了要一起灭的件（屋里件、楼板、剪力墙） */ wire: number[][]; /** 每层少了几块楼板 */ gap: Int32Array; /** 每层几时停的电，1e9 是没停 */ dim: Float64Array; /** 楼上的轻家具，低画质塌楼时不画 */ light: number[] }
/** 一层外皮有这么多还连在同一大块上，就算没破，屋里不画 */ const HELD = 0.85; /** 低画质 */ const THRIFT = params.has('q') ? params.get('q') === 'low' : !params.has('test') && saved.q === 'low';
/** 断电一帧最多写几件 */ const STAMPS = 800; /** 一个快照里换归属的件数过了这个，就是整栋松开 */ const MASS = 800;
const RESTBODY = REST; /** 整层合并画的记号：半边长写负数，着色器据此分得清它和碎块 */ const CELL = [-1, -1, -1];

export class View {
  batch: { opaque: PartBatch; glass: PartBatch }; insts: Inst[] = []; private gpu = new Map<Loaded, AssetGpu>();
  nParts = 0; loc = new Float64Array(0); rest = new Float64Array(0); half = new Float32Array(0); mat = new Uint8Array(0); kind = new Uint8Array(0); /** 架空电线这类：画得出来，但不挡人、不挡法术（玻璃也没有碰撞体，另算） */ thin = new Uint8Array(0); owner = new Int32Array(0); private geo = new Int32Array(0); private glass = new Uint8Array(0); private slot = new Int32Array(0); private cell = new Int32Array(0); instOf = new Uint16Array(0); parentOf = new Int32Array(0); chunk0 = new Int32Array(0); chunkN = new Uint8Array(0); aabb = new Float32Array(0);
  /** 每块的伤痕：焦黑、霜、积灰、余热 */ scar = new Float32Array(0); /** 每块挨过的四下（skin.ts 里的号），-1 空 */ hits = new Float32Array(0); /** 断电时刻 */ private off = new Float64Array(0); /** 插着电的街道物件：体 → 它的几件 */ private plug = new Map<number, number>(); private marks = new Marks(this);
  // 每个格子（一层）：里面的构件、合并网格、现在是不是整块画
  private cells: { geo: number; parts: number[]; slot: number; owner: number; inst: number; /** 屋里的：这一层和上下层的外皮都完好时不画 */ inner: boolean; floor: number; /** 大楼的楼梯井：各层的梯段、平台、轿厢算一格，哪层开了都整条露出来 */ shaft: boolean }[] = []; private dirtyCells = new Set<number>();
  // 体
  a = new Float32Array(MAX_BODIES * 8); b = new Float32Array(MAX_BODIES * 8); now = new Float64Array(MAX_BODIES * 8); private seen = new Int32Array(MAX_BODIES).fill(-9); parts: (number[] | undefined)[] = []; rad = new Float32Array(MAX_BODIES); /** 体的中心：自己坐标里的，和现在的世界位置。几件连着的体，位姿是整栋原点的，离它自己可能十几米 */ private mid = new Float32Array(MAX_BODIES * 3); cen = new Float32Array(MAX_BODIES * 3);
  private tick = 0; private carry: number[] = []; private posed = true; movers: number[] = []; private last: number[] = []; tA = 0; tB = 0; private dirtyBodies = new Set<number>(); live = new Set<number>();

  constructor(scene: THREE.Scene, opaque: THREE.Material, glass: THREE.Material, eye: THREE.Camera, gpu: THREE.WebGLRenderer | null = null, /** 整个街区：几何缓冲一次开够，载入线程要直接往里写，中途不许搬家。开大了不吃亏，没用到的尾巴载完就不传了 */ full = false) {
    const so = wrap(opaque, true), sg = wrap(glass, false); this.batch = { opaque: new PartBatch(24576, full ? 8000000 : ruinOn ? 1400000 : 700000, full ? 16000000 : ruinOn ? 3800000 : 1200000, so.mat), glass: new PartBatch(3072, 72000, 120000, sg.mat) }; so.use(this.batch.opaque.inst); sg.use(this.batch.glass.inst); this.batch.opaque.castShadow = this.batch.opaque.receiveShadow = true; this.batch.glass.receiveShadow = true; this.batch.opaque.eye = this.batch.glass.eye = eye; this.batch.opaque.useGpu(gpu); this.batch.glass.useGpu(gpu); this.batch.opaque.name = 'city-opaque'; this.batch.glass.name = 'city-glass'; scene.add(this.batch.opaque, this.batch.glass);
    if (full) { const sab = pool().shared, o = [this.batch.opaque.adopt(sab), this.batch.glass.adopt(sab)] as [Shared, Shared]; if (sab) this.shared = o; this.open = true; }
  }
  private prep(L: Loaded): AssetGpu {
    let g = this.gpu.get(L); if (g) return g; this.flush?.(); const { json, geo, def, pack } = L, C = pack?.cells ?? cellsOf(json, def), { names, glass: isGlass } = C, ids = new Map<string, number>(), far = (p: Loaded['json']['protos'][string]) => (p.lod && (pack ? pack.shapes[p.lod] : geo.has(p.lod)) ? p.lod : p.mesh);
    // 有包：这里只分位置，记下“哪个形状搬到哪”，填内容是载入线程的事。没有包：照旧当场拷
    const B = (gl: boolean) => this.batch[gl ? 'glass' : 'opaque'], from = [this.batch.opaque, this.batch.glass].map(b => [b.inner._nextVertexStart, b.inner._nextIndexStart]), copies: number[] = [], lays: number[] = [], at: number[] = [];
    const one = (n: string, gl: boolean) => { const s = pack!.shapes[n], b = B(gl), i = b.room(s[1], s[3], s, 4), f = b.inner._geometryInfo[i] as unknown as { vertexStart: number; start: number }; copies.push(gl ? 1 : 0, s[0], s[1], s[2], s[3], f.vertexStart, f.start); return i; };
    const id = (n: string, gl: boolean, lod?: string) => { let i = ids.get(n); if (i === undefined) { if (pack) { i = one(n, gl); if (lod && pack.shapes[lod]) B(gl).stand(i, one(lod, gl)); } else i = B(gl).put(geo.get(n)!, lod ? geo.get(lod) : null); ids.set(n, i); } return i; };
    const nP = json.pieces.length, piece = new Int32Array(nP), pieceGlass = new Uint8Array(nP), cellOf = new Int32Array(nP).fill(-1), chunk = names.map((n, k) => new Int32Array(json.protos[n].chunks.map(c => id(c.mesh, isGlass[k], low(geo, c.mesh)))));
    for (let i = 0; i < nP; i++) { const k = def.pieces[i * 9]; piece[i] = id(json.protos[names[k]].mesh, isGlass[k], json.protos[names[k]].lod); pieceGlass[i] = isGlass[k] ? 1 : 0; }
    // 玻璃和实体各自并，屋里的另并
    const cells: AssetGpu['cells'] = []; let shaft = -1; for (const [floor, list] of C.floors) {
      // 大楼屋里：平时不画，露出来时外皮也破了，多半已经要拆成单件，不值得占一份整层的缓冲。只登记哪几件是一格
      if (floor >= 400) { let c = -1; for (const i of list) { const p = json.pieces[i].p; if (json.protos[p].kind === 'stair' || p === 'lift') { if (shaft < 0) shaft = cells.push({ geo: -1, floor: 0, inner: true, shaft: true }) - 1; cellOf[i] = shaft; } else { if (c < 0) c = cells.push({ geo: -1, floor: (floor >> 2) % 100, inner: true }) - 1; cellOf[i] = c; } } continue; }
      if (list.length < 2) continue; const gl = (floor & 1) > 0, b = B(gl), full = (p: Loaded['json']['protos'][string]) => p.mesh, low = list.some(i => far(json.protos[json.pieces[i].p]) !== json.protos[json.pieces[i].p].mesh); let cell: number;
      if (pack) {
        const join = (f: typeof far, s: number) => { let nv = 0, ni = 0; for (const i of list) { const q = pack.shapes[f(json.protos[json.pieces[i].p])]; nv += q[1]; ni += q[3]; } const r = b.room(nv, ni, pack.balls[floor], s), o = b.inner._geometryInfo[r] as unknown as { vertexStart: number; start: number }; let v = o.vertexStart, x = o.start; for (const i of list) { const q = pack.shapes[f(json.protos[json.pieces[i].p])]; lays.push(gl ? 1 : 0, q[0], q[1], q[2], q[3], v, x); for (let k = 1; k < 8; k++) at.push(def.pieces[i * 9 + k]); v += q[1]; x += q[3]; } return r; };
        cell = join(full, 0); if (low) b.stand(cell, join(far, 4));
      } else { const join = (f: typeof far) => merge(list.map(i => ({ g: geo.get(f(json.protos[json.pieces[i].p]))!, t: def.pieces.subarray(i * 9 + 1, i * 9 + 8) }))); cell = b.put(join(full), low ? join(far) : null); }
      for (const i of list) cellOf[i] = cells.length; cells.push({ geo: cell, floor: (floor >> 2) % 100, inner: (floor & 2) > 0 });
    }
    // 摆好以后 ruin/ 紧接着还要放断茬、鼓柱子的形状（geo 里只有名字）：也在这里分位置，等这一轮同步的活做完再一起发给线程
    if (pack) { this.batch.opaque.named = (n, lod) => id(n, false, lod); const flush = this.flush = () => { if (this.flush !== flush) return; this.flush = null; this.batch.opaque.named = null; const span = [this.batch.opaque, this.batch.glass].map((b, i) => [from[i][0], b.inner._nextVertexStart - from[i][0], from[i][1], b.inner._nextIndexStart - from[i][1]]) as [number[], number[]], sab = this.shared;
      this.jobs.push(pool().run<'geo'>({ k: 'geo', url: pack.url, nv: pack.nv, ni: pack.ni, copies: Int32Array.from(copies), lays: Int32Array.from(lays), at: Float32Array.from(at), span, sab }).then(own => own.forEach((o, i) => { if (o) (i ? this.batch.glass : this.batch.opaque).fill(dst(o, span[i][1], span[i][3], span[i][0], span[i][2])); })).catch(e => console.error(`${json.name} 的几何没读到，这件看不见（照样能撞、能塌）：${String(e)}`))); }; queueMicrotask(flush); }
    g = { L, piece, chunk, pieceGlass, cells, cellOf }; this.gpu.set(L, g); return g;
  }
  /** 刚分好位置、还没发出去的那一件。下一件动手之前必须先发，不然两件的地盘叠在一起，没有共享内存时后到的会把别人的盖成空白 */ private flush: (() => void) | null = null;
  /** 载入线程还在填的几何 */ private jobs: Promise<void>[] = []; private shared: [Shared, Shared] | undefined;
  /** 都填好了才许画第一帧 */
  async filled() { while (this.jobs.length) await Promise.all(this.jobs.splice(0)); if (this.open) { this.open = false; this.batch.opaque.trim(); this.batch.glass.trim(); } }
  private open = false;
  count(L: Loaded) { let n = L.json.pieces.length; for (const p of L.json.pieces) n += L.json.protos[p.p].chunks.length; return n; }
  private grow(n: number) {
    if (n <= this.owner.length) return; const cap = Math.max(n, this.owner.length * 2, 8192), o = this as unknown as Record<string, Float64Array>, g = (k: string, C: new (n: number) => { set(a: never): void }, w = 1) => { const a = new C(cap * w); a.set(o[k] as never); o[k] = a as never; };
    g('loc', Float64Array, 7); g('rest', Float64Array, 7); g('half', Float32Array, 3); g('aabb', Float32Array, 6); g('scar', Float32Array, 4); { const n0 = this.owner.length; g('hits', Float32Array, 4); this.hits.fill(-1, n0 * 4); g('off', Float64Array); g('wear', Float32Array); this.off.fill(1e9, n0); } for (const k of ['mat', 'kind', 'thin', 'glass', 'chunkN', 'sink', 'stale']) g(k, Uint8Array); for (const k of ['owner', 'geo', 'slot', 'cell', 'parentOf', 'chunk0']) g(k, Int32Array); g('instOf', Uint16Array);
  }
  add(L: Loaded, id: number, pos: number[], yaw: number, fixed: boolean): Inst {
    const G = this.prep(L), base = this.nParts, n = this.count(L), nP = L.json.pieces.length, def = L.def; this.grow(base + n); this.nParts += n; const pose = new Float64Array([pos[0], pos[1], pos[2], 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]), inst: Inst = { id, name: L.json.name, L, base, nP, nParts: n, pose, min: new Float64Array(3).fill(1e9), max: new Float64Array(3).fill(-1e9), cell0: this.cells.length, fixed, main: base, loose: !L.json.pieces.some(p => p.anchored), still: 0, tower: L.json.pieces.some(p => p.floor >= 100), open: new Int32Array(104), led: null, frame: null }; let heavy = -1; this.insts[id] = inst;
    for (const c of G.cells) this.cells.push({ geo: c.geo, parts: [], slot: -1, owner: HIDDEN, inst: id, inner: c.inner, floor: c.floor, shaft: !!c.shaft }); let c = base + nP; const e = new Float64Array(3);
    const init = (p: number, h: ArrayLike<number>, k: number) => { this.half[p * 3] = h[0]; this.half[p * 3 + 1] = h[1]; this.half[p * 3 + 2] = h[2]; this.mat[p] = def.protos[k].mat; this.kind[p] = def.protos[k].kind; this.thin[p] = +(def.protos[k].collider === 2 && this.kind[p] !== K.glass); this.slot[p] = -1; this.instOf[p] = id; pmul(this.rest, p * 7, pose, 0, this.loc, p * 7); obbExt(e, this.rest, p * 7 + 3, h[0], h[1], h[2]); for (let a = 0; a < 3; a++) { this.aabb[p * 6 + a] = this.rest[p * 7 + a] - e[a]; this.aabb[p * 6 + 3 + a] = this.rest[p * 7 + a] + e[a]; } };
    for (let i = 0; i < nP; i++) {
      const p = base + i, k = def.pieces[i * 9]; if (def.protos[k].mass > heavy) { heavy = def.protos[k].mass; inst.main = p; } for (let a = 0; a < 7; a++) this.loc[p * 7 + a] = def.pieces[i * 9 + 1 + a]; init(p, def.protos[k].half, k); this.geo[p] = G.piece[i]; this.glass[p] = G.pieceGlass[i]; this.parentOf[p] = -1; this.chunk0[p] = c; this.chunkN[p] = def.protos[k].chunks.length; this.owner[p] = HIDDEN; for (let a = 0; a < 3; a++) { inst.min[a] = Math.min(inst.min[a], this.aabb[p * 6 + a]); inst.max[a] = Math.max(inst.max[a], this.aabb[p * 6 + 3 + a]); }
      const lm = /^led(\d+)_(\d+)$/.exec(L.json.pieces[i].p); if (lm) (inst.led ??= new Map()).set(+lm[1] * 64 + +lm[2], p); const cl = G.cellOf[i]; this.cell[p] = cl < 0 ? -1 : inst.cell0 + cl; if (cl >= 0) this.cells[inst.cell0 + cl].parts.push(p);
      def.protos[k].chunks.forEach((ch, j) => { pmul(this.loc, c * 7, this.loc, p * 7, [...ch.pos, 0, 0, 0, 1], 0); init(c, ch.half, k); this.geo[c] = G.chunk[k][j]; this.glass[c] = G.pieceGlass[i]; this.parentOf[c] = p; this.cell[c] = -1; this.owner[c] = HIDDEN; this.chunkN[c] = 0; c++; });
    }
    for (const q of L.json.pieces) if (q.floor < 100) inst.open[q.floor]++;
    if (inst.tower && def.protos.some(p => p.kind === K.column)) {
      const F: Frame = inst.frame = { skin: inst.open.slice(), by: new Map(), wire: Array.from({ length: 104 }, () => []), gap: new Int32Array(104), dim: new Float64Array(104).fill(1e9), light: [] };
      L.json.pieces.forEach((q, i) => { const p = base + i, k = this.kind[p]; if (k !== K.sign && (q.floor >= 100 || k === K.slab || k === K.core)) F.wire[q.floor % 100].push(p); if (k === K.slab) F.gap[q.floor % 100]++; if (THRIFT && q.floor >= 100 && k === K.prop && def.protos[def.pieces[i * 9]].mass < 60) F.light.push(p); });
    }
    this.filling = true; for (let p = base; p < base + nP; p++) this.setOwner(p, REST); this.filling = false; this.refresh(); return inst;
  }
  /** 加载时把"整栋拆成单件、再装回去"空跑几遍，让脚本引擎先编译好；画面还没开始，看不出来 */
  warm(i: Inst) {
    const B = MAX_BODIES - 1, j = B * 8; for (let k = 0; k < 7; k++) this.a[j + k] = this.b[j + k] = this.now[j + k] = k < 6 ? 0 : 1; this.a[j + 7] = this.b[j + 7] = this.now[j + 7] = 1; const keep = this.movers;
    for (let n = 0; n < 24; n++) { this.movers = [B]; for (let p = i.base; p < i.base + i.nP; p++) if (p % 3 || n % 2) this.setOwner(p, B); this.refresh(); this.pose(0.5); this.pose(0.7); for (let p = i.base; p < i.base + i.nP; p++) this.setOwner(p, REST); this.refresh(); }
    // 伤痕也空跑：打上、推一会儿、倒回去
    for (let n = 0; n < 12; n++) { for (const kind of ['blast', 'frost'] as const) this.marks.hit({ shape: 'sphere', pos: [(i.min[0] + i.max[0]) / 2, 6, i.max[2]], radius: 5, amount: 2, kind, impulse: 1 }, 1e6); for (let t = 0; t < 5; t++) { this.marks.at(1e6 + t * 0.2); this.refresh(); } this.marks.at(0); this.refresh(); this.shake.set(i.id, 1); this.tremble(n); this.shake.clear(); this.tremble(n); }
    // 收快照也空跑：假装整栋脱落、三分之一散成单块、碎块露面，再倒回去
    const S = [this.tick, this.tA, this.tB] as const, L0 = this.last, C0 = this.carry, n1 = 300, buf = new Float32Array((n1 + 1) * STRIDE); for (let q = 0; q <= n1; q++) { buf[q * STRIDE] = B - q; buf[q * STRIDE + 2] = 5; buf[q * STRIDE + 7] = 1; buf[q * STRIDE + 8] = 1; }
    const snap = (ops: number[], n: number, rew: boolean): Snap => ({ k: 'snap', t: 1, h: 1 / 60, n, buf: buf.buffer as ArrayBuffer, ops: Int32Array.from(ops), ev: [], dep: [], ext: [], oldest: 0, rew, settled: false, reset: false, trem: [], stats: {} }), all: number[] = [], bits: number[] = [], back: number[] = []; this.last = []; this.carry = [];
    for (let p = i.base; p < i.base + i.nP; p++) { all.push(p, B); back.push(p, REST); if (p % 3 === 0 && bits.length < n1 * 2 - 12) { bits.push(p, HIDDEN); for (let c = this.chunk0[p]; c < this.chunk0[p] + this.chunkN[p] && bits.length < n1 * 2; c++) { bits.push(c, (B - 1 - bits.length / 2) | SINGLE); back.push(c, HIDDEN); } } }
    for (let n = 0; n < 16; n++) { this.consume(snap(all, 1, false)); this.pose(0.5); this.consume(snap(bits, n1, false)); this.pose(0.3); this.marks.at(1.5 + n * 0.01); this.pose(0.8); this.marks.at(0); this.consume(snap(back, 0, true)); this.pose(1); }
    this.marks.clear(); for (let p = i.base; p < i.base + i.nParts; p++) { this.off[p] = 1e9; for (let c = 0; c < 4; c++) { this.scar[p * 4 + c] = 0; this.hits[p * 4 + c] = -1; } } for (let q = 0; q <= n1; q++) { this.seen[B - q] = -9; this.live.delete(B - q); }
    [this.tick, this.tA, this.tB] = S; this.last = L0; this.carry = C0; for (const c of new Set(Array.from({ length: i.nP }, (_, k) => this.cell[i.base + k]))) if (c >= 0) this.dirtyCells.add(c); this.refresh();
    this.movers = keep; this.live.delete(B); this.settle(); this.batch.opaque.upload();
  }
  /** 全部回到初始。只碰变过的：带伤的、断过电的、离开过原位的 */
  reset() {
    const sore: number[] = []; for (let p = 0; p < this.nParts; p++) if (this.off[p] < 1e9 || this.hurt(p)) sore.push(p); this.scar.fill(0); this.wear.fill(0); this.hits.fill(-1); this.off.fill(1e9); this.plug.clear(); this.dark.length = 0; this.undent(-1); this.marks.clear(); this.shake.clear(); this.riding.clear(); this.rideAt.clear();
    for (const i of this.insts) i?.frame?.dim.fill(1e9); for (const i of this.insts) if (i) for (let p = i.base; p < i.base + i.nParts; p++) this.setOwner(p, p < i.base + i.nP ? REST : HIDDEN); for (const p of sore) { const c = this.cell[p]; if (c >= 0) this.dirtyCells.add(c); this.paint(p); this.stamp(p); }
    this.seen.fill(-9); this.last.length = this.movers.length = this.carry.length = this.owed.length = this.worn.length = this.busy = 0; this.refresh();
  }

  /** 动体按中心放进 4 米一格的平面网格，半径大于 4 米的另列：射线、角色碰撞只看路过的格子，不用每次把一两千块废墟全翻一遍 */
  readonly grid: (number[] | undefined)[] = new Array(4096); readonly wide: number[] = []; private home = new Int32Array(MAX_BODIES).fill(-1);
  private hop(b: number) {
    const j = b * 8, i = b * 3, N = this.now, m = this.mid, C = this.cen; if (m[i] || m[i + 1] || m[i + 2]) { qrot(Q3, 0, N, j + 3, m[i], m[i + 1], m[i + 2]); C[i] = N[j] + Q3[0]; C[i + 1] = N[j + 1] + Q3[1]; C[i + 2] = N[j + 2] + Q3[2]; } else { C[i] = N[j]; C[i + 1] = N[j + 1]; C[i + 2] = N[j + 2]; }
    const c = !this.parts[b]?.length ? -1 : this.rad[b] > 4 ? 4096 : Math.max(0, Math.min(63, Math.floor(C[i + 2] / 4) + 32)) * 64 + Math.max(0, Math.min(63, Math.floor(C[i] / 4) + 32)), h = this.home[b]; if (c === h) return;
    if (h >= 0) { const L = h === 4096 ? this.wide : this.grid[h]!, i = L.indexOf(b); if (i >= 0) { L[i] = L[L.length - 1]; L.pop(); } } if (c >= 0) (c === 4096 ? this.wide : this.grid[c] ??= []).push(b); this.home[b] = c;
  }
  /** 中心的速度，按手里两个快照算 */
  speed(b: number, dt: number): [number, number, number] { const j = b * 8, i = b * 3, A = this.a, B = this.b, m = this.mid; qrot(Q3, 0, B, j + 3, m[i], m[i + 1], m[i + 2]); const x = B[j] + Q3[0], y = B[j + 1] + Q3[1], z = B[j + 2] + Q3[2]; qrot(Q3, 0, A, j + 3, m[i], m[i + 1], m[i + 2]); return [(x - A[j] - Q3[0]) / dt, (y - A[j + 1] - Q3[1]) / dt, (z - A[j + 2] - Q3[2]) / dt]; }
  private setOwner(p: number, o: number) {
    const old = this.owner[p]; if (old === o) return; if (old >= 0) { const L = this.parts[old & ~SINGLE]!, i = L.indexOf(p); if (i >= 0) { L[i] = L[L.length - 1]; L.pop(); } if (!L.length) this.live.delete(old & ~SINGLE); this.dirtyBodies.add(old & ~SINGLE); }
    let flip: Inst | null = null; if (this.parentOf[p] < 0 && (old === REST || o === REST)) { const n = this.insts[this.instOf[p]], f = n.L.json.pieces[p - n.base].floor, up = this.down(n); n.still += o === REST ? 1 : -1; if (n.frame) { if (this.kind[p] === K.slab) n.frame.gap[f % 100] += o === REST ? -1 : 1; if (n.frame.light.length && up !== this.down(n)) flip = n; } if (f < 100) { const was = n.open[f] > 0; n.open[f] += o === REST ? -1 : 1; if (was !== n.open[f] > 0 && !this.filling) this.peek(n, f); } }
    if (this.parentOf[p] < 0 && (old >= 0 || o >= 0)) { const n = this.insts[this.instOf[p]]; if (n.frame) { const f = n.L.json.pieces[p - n.base].floor; if (f < 100) { if (old >= 0 && !(old & SINGLE)) this.tally(n, old, f, -1); if (o >= 0 && !(o & SINGLE)) this.tally(n, o, f, 1); } } }
    this.owner[p] = o; if (o >= 0) { const b = o & ~SINGLE; (this.parts[b] ??= []).push(p); this.live.add(b); this.dirtyBodies.add(b); }
    const c = this.cell[p]; if (c >= 0) this.dirtyCells.add(c); else this.showPart(p, o !== HIDDEN && !this.skip(p));
    if (flip) for (const q of flip.frame!.light) { this.dirtyCells.add(this.cell[q]); for (let k = this.chunk0[q]; k < this.chunk0[q] + this.chunkN[q]; k++) if (this.owner[k] >= 0) { this.showPart(k, !this.skip(k)); this.dirtyBodies.add(this.owner[k] & ~SINGLE); } }
  }
  /** 某层外皮归进、脱出某个大块。跨过门槛时屋里重新决定画不画 */
  private tally(n: Inst, b: number, f: number, d: number) { const F = n.frame!; let a = F.by.get(b); if (!a) F.by.set(b, a = new Int32Array(105)); const was = a[f] >= HELD * F.skin[f]; a[f] += d; if (!(a[104] += d)) F.by.delete(b); if (was !== a[f] >= HELD * F.skin[f]) this.peek(n, f); }
  private whole(b: number) { const L = this.parts[b], F = L?.length ? this.insts[this.instOf[L[0]]].frame : null; return !!F && (F.by.get(b)?.[104] ?? 0) > 60; }
  /** 楼已经散架了 */ private down(n: Inst) { return n.still < n.nP * 0.6; }
  /** 低画质：楼散架以后，离开原位的轻家具和它的碎块不画。物理照算 */
  private skip(p: number) { if (!THRIFT || this.owner[p] < 0) return false; const q = this.parentOf[p] < 0 ? p : this.parentOf[p], n = this.insts[this.instOf[p]]; return !!n.frame && this.down(n) && this.kind[q] === K.prop && n.L.json.pieces[q - n.base].floor >= 100 && n.L.def.protos[n.L.def.pieces[(q - n.base) * 9]].mass < 60; }
  private filling = false;
  /** 每块：正跟着一大块整栋的楼往下坐（那一块还带着六十件以上外皮）。天光按它原来的位置查，见 skin.ts */ sink = new Uint8Array(0); private sunk = new Set<number>();
  /** 有大楼正在整块往下坐 */ get sinking() { return this.sunk.size > 0; }
  /** 某层外皮破了或补上了：这层和上下层屋里的件重新决定画不画 */
  private peek(n: Inst, f: number) { for (let c = n.cell0; c < this.cells.length && this.cells[c].inst === n.id; c++) if (this.cells[c].inner && (this.cells[c].shaft || Math.abs(this.cells[c].floor - f) < 2)) this.dirtyCells.add(c); }
  /** 镜头、主角各在哪栋楼第几层（indoor.ts 每帧报）：那一层和上下各一层的屋里不管外皮破没破都画，楼梯井整条画 */
  private eyes = [{ inst: -1, floor: 0 }, { inst: -1, floor: 0 }];
  watch(k: number, inst: number, floor: number) { const e = this.eyes[k]; if (e.inst === inst && e.floor === floor) return; const n = this.insts[e.inst], m = this.insts[inst]; if (n) this.peek(n, e.floor); e.inst = inst; e.floor = floor; if (m) this.peek(m, floor); }
  private seen1(C: { inst: number; floor: number; shaft: boolean }) { for (const e of this.eyes) if (e.inst === C.inst && (C.shaft || Math.abs(C.floor - e.floor) < 2)) return true; return false; }
  private shut(C: { inst: number; floor: number; shaft: boolean }) { if (this.seen1(C)) return false; const o = this.insts[C.inst].open, f = C.floor; if (C.shaft) { for (let k = 0; k < 104; k++) if (o[k]) return false; return true; } return o[f] + o[f + 1] + (f ? o[f - 1] : 0) === 0; }
  /** 整块往下落、这层和上下层的外皮基本还在上面：里面照样看不见 */
  private held(C: { inst: number; floor: number; shaft: boolean }, o: number) { const F = this.insts[C.inst].frame, a = F?.by.get(o); if (!a) return false; for (let f = C.shaft ? 0 : Math.max(0, C.floor - 1), e = C.shaft ? 103 : C.floor + 1; f <= e; f++) if (a[f] < HELD * F!.skin[f]) return false; return true; }
  /** 这一格屋里是不是整格看不见。o 是整格共同归谁 */
  private veiled(C: { inner: boolean; inst: number; floor: number; shaft: boolean }, o: number) { return C.inner && (o === REST ? this.shut(C) : this.held(C, o)); }
  private of(p: number) { return this.glass[p] ? this.batch.glass : this.batch.opaque; }
  private showPart(p: number, on: boolean) { const B = this.of(p); if (on) { if (this.slot[p] < 0) { this.slot[p] = B.take(this.geo[p]); this.stamp(p); } this.paint(p); if (this.owner[p] === REST) this.drawRest(p); } else if (this.slot[p] >= 0) { B.drop(this.slot[p]); this.slot[p] = -1; } }
  paint(p: number) { const s = this.slot[p], i = p * 4, S = this.scar; if (s >= 0) this.of(p).scar(s, S[i], S[i + 1], S[i + 2], S[i + 3]); }
  /** 原位位姿、断电时刻、挨过哪几下：只在换槽位、挨打、断电时写。先记下，摆完、上传之前一起写：整栋松开那一帧，同一件会被断电、换槽位、开始下坐各叫一次 */
  private stamp(p: number) { if (this.slot[p] < 0 || this.stale[p] === 2) return; this.stale[p] = 2; this.must.push(p); }
  /** 只改了断电时刻：晚几帧写也看不出来（灯按时刻自己闪、自己灭），一帧写不完就排着 */
  private fade(p: number) { if (this.slot[p] < 0 || this.stale[p]) return; this.stale[p] = 1; this.late.push(p); }
  /** 0 都写好了，1 排着，2 这一帧必须写 */ private stale = new Uint8Array(0); private must: number[] = []; private late: number[] = []; private lateAt = 0;
  /** 最近收下的是倒流的快照：欠着的一次还清 */ back = false; /** 刚有整栋松开，还有几帧让路：断茬和断电先不动，事件也分开派。换归属本身必须当帧做完，别的错开一两帧看不出来 */ busy = 0;
  /** 整栋松开那一帧先不派事件；下一帧派塌楼、震动这些大的，再下一帧派碎块、尘、火花。每个快照一次，倒流、重来就作废 */ private owed: Snap['ev'] = []; /** 柱子的磨损也一样欠着；它要记账，倒流时先补上，不能作废 */ private worn: number[] = [];
  private stagger(s: Snap) {
    if (s.reset) this.worn.length = 0; const mass = !s.rew && !s.reset && s.ops.length > MASS * 2; if (s.wear && (mass || this.worn.length)) { this.worn.push(...s.wear); s.wear = []; } if (!mass && !this.busy && this.worn.length || s.rew && this.worn.length) { s.wear = this.worn; this.worn = []; }
    if (s.rew || s.reset) { this.owed.length = this.busy = 0; return; } if (mass) this.busy = 2; if (!mass && !this.owed.length) return;
    const all = this.owed.concat(s.ev); if (all.length > 200) { s.ev = all; this.owed = []; return; } if (mass || !this.posed) { s.ev = []; this.owed = all; return; }
    const big = all.filter(v => v.k === 'collapse' || v.k === 'shake'); s.ev = big.length ? big : all; this.owed = big.length ? all.filter(v => v.k !== 'collapse' && v.k !== 'shake') : [];
  }
  private settle() {
    const M = this.must, L = this.late, n = this.back ? L.length : this.busy ? this.lateAt : Math.min(L.length, this.lateAt + STAMPS); for (const p of M) { this.stale[p] = 0; this.etch(p); } M.length = 0;
    let i = this.lateAt; for (; i < n; i++) { const p = L[i]; if (this.stale[p] === 1) { this.stale[p] = 0; this.etch(p); } } if (i >= L.length) L.length = i = 0; this.lateAt = i;
  }
  private etch(p: number) { const s = this.slot[p]; if (s >= 0) this.of(p).origin(s, this.rest, p * 7, this.off[p], this.hits, p * 4, ...this.shape(p), this.sink[p] > 0); }
  private shape(p: number): [ArrayLike<number> | undefined, number, number] { const D = this.dents.size && this.parentOf[p] < 0 ? this.dents.get(this.instOf[p]) : undefined; const h = this.parentOf[p]; return D ? [D, 0, D[3]] : [h < 0 ? this.half : undefined, p * 3, h < 0 ? -this.wear[p] : this.hits[p * 4] >= 0 && this.owner[p] === REST ? -0.6 : 0]; }
  setHit(p: number, k: number, id: number) { const was = this.hits[p * 4] >= 0; this.hits[p * 4 + k] = id; const c = this.cell[p]; if (c >= 0 && was !== this.hits[p * 4] >= 0) this.dirtyCells.add(c); this.stamp(p); }
  /** 这块断电了（已经断过、又没倒回去的不再改） */
  private cutPower(p: number, t: number) { if (this.off[p] <= t) return; this.off[p] = t; this.fade(p); }
  private hurt(p: number) { const i = p * 4, S = this.scar; return this.hits[i] >= 0 || this.wear[p] > 0.1 || S[i] + S[i + 1] + S[i + 2] + S[i + 3] > 0; }
  /** 改一块的伤痕（由 Marks 调）。整层合并画的要先拆开才能单独上色 */
  setScar(p: number, ch: number, v: number) { const was = this.hurt(p); this.scar[p * 4 + ch] = v; if (this.cell[p] >= 0 && was !== this.hurt(p)) this.dirtyCells.add(this.cell[p]); this.paint(p); }
  private drawRest(p: number) { const r = this.rest, i = p * 7; this.of(p).place(this.slot[p], r[i], r[i + 1], r[i + 2], r[i + 3], r[i + 4], r[i + 5], r[i + 6], 1); }
  private refresh() {
    for (const c of this.dirtyCells) {
      const C = this.cells[c], o = this.owner[C.parts[0]]; let same = o !== HIDDEN && (o < 0 || !(o & SINGLE)); for (const p of C.parts) if (this.owner[p] !== o || this.hurt(p)) { same = false; break; }
      if (same && this.veiled(C, o)) { for (const p of C.parts) this.showPart(p, false); if (C.slot >= 0) { this.of(C.parts[0]).drop(C.slot); C.slot = -1; } C.owner = HIDDEN; continue; }
      if (same && C.geo >= 0) { for (const p of C.parts) this.showPart(p, false); const B = this.of(C.parts[0]); if (C.slot < 0) C.slot = B.take(C.geo); B.scar(C.slot, 0, 0, 0, 0); C.owner = o; const dn = this.dents.get(C.inst); B.origin(C.slot, this.insts[C.inst].pose, 0, this.off[C.parts[0]], null, 0, dn ?? CELL, 0, dn ? dn[3] + 1 : 0, o >= 0 && this.whole(o)); if (o >= 0) this.dirtyBodies.add(o & ~SINGLE); else { const q = this.insts[C.inst].pose; B.place(C.slot, q[0], q[1], q[2], q[3], q[4], q[5], q[6], 1); } }
      else { if (C.slot >= 0) { this.of(C.parts[0]).drop(C.slot); C.slot = -1; } C.owner = HIDDEN; for (const p of C.parts) { const w = this.owner[p]; this.showPart(p, w !== HIDDEN && !this.skip(p)); if (w >= 0) this.dirtyBodies.add(w & ~SINGLE); } } // 睡着的体不在每帧更新的名单里，换了槽位要补画一次
    } this.dirtyCells.clear();
    for (const b of this.dirtyBodies) { let r = 0; const L = this.parts[b], m = this.mid, i = b * 3, l = this.loc, H = this.half; m[i] = m[i + 1] = m[i + 2] = 0; if (L?.length && !(this.owner[L[0]] & SINGLE)) { for (let k = 0; k < 3; k++) { let lo = 1e9, hi = -1e9; for (const p of L) { const v = l[p * 7 + k]; if (v < lo) lo = v; if (v > hi) hi = v; } m[i + k] = (lo + hi) / 2; } }
      if (L) for (const p of L) { const h = Math.hypot(H[p * 3], H[p * 3 + 1], H[p * 3 + 2]); r = Math.max(r, this.owner[p] & SINGLE ? h : h + Math.hypot(l[p * 7] - m[i], l[p * 7 + 1] - m[i + 1], l[p * 7 + 2] - m[i + 2])); } this.rad[b] = r; const S = this.whole(b); if (S) this.sunk.add(b); else this.sunk.delete(b); if (L) for (const p of L) if (this.sink[p] > 0 !== S) { this.sink[p] = +S; this.stamp(p); } if (L?.length) this.drawBody(b); this.hop(b); } this.dirtyBodies.clear();
  }

  /** 被砸瘪的车：挨砸点（原位坐标）和塌进去多深。一辆车最多四个坑（skin.ts 的坑表） */
  /** 每件的磨损 0..1（fx2 才有值，见 ruin/glsl.ts） */ wear = new Float32Array(0); /** 每帧摆好位置之后、上传之前再加点东西（ruin/） */ extra: (() => void) | null = null;
  setWear(p: number, v: number) { const was = this.hurt(p); this.wear[p] = v; const c = this.cell[p]; if (c >= 0 && was !== this.hurt(p)) this.dirtyCells.add(c); this.stamp(p); }
  /** 换一种形状画，-1 是换回原来的 */ private geo0 = new Map<number, number>(); regeo(p: number, g: number) { const o = this.geo0.get(p); if (g < 0) { if (o === undefined) return; g = o; this.geo0.delete(p); } else if (o === undefined) this.geo0.set(p, this.geo[p]); if (this.geo[p] === g) return; this.geo[p] = g; if (this.slot[p] >= 0) { this.showPart(p, false); this.showPart(p, true); const w = this.owner[p]; if (w >= 0) this.dirtyBodies.add(w & ~SINGLE); } }
  private dents = new Map<number, Float32Array>(); private dentLog: { t: number; id: number; old: Float32Array | undefined; /** 改的是哪个坑、原来什么样 */ k: number; was: Float32Array }[] = []; private dentRow = 0;
  dent(pos: ArrayLike<number>, energy: number, t: number) {
    const d = Math.min(0.62, 0.05 + energy / 6e4); if (energy < 2500) return; let n: Inst | null = null, bd = 9; for (const i of this.insts) { if (!i?.loose || !VEHICLE.test(i.name) || this.owner[i.main] === HIDDEN) continue; this.partPose(i.main, T); const u = (T[0] - pos[0]) ** 2 + (T[1] - pos[1]) ** 2 + (T[2] - pos[2]) ** 2; if (u < bd + (i.nP > 40 ? 60 : 0)) { bd = u; n = i; } }
    if (!n) return; this.partPose(n.main, T); const L = new Float64Array(3), i = n.main * 7; qrotInv(L, 0, T, 3, pos[0] - T[0], pos[1] - T[1], pos[2] - T[2]); qrot(L, 0, this.rest, i + 3, L[0], L[1], L[2]); const x = L[0] + this.rest[i], y = Math.max(n.pose[1] + 0.35, L[1] + this.rest[i + 1]), z = L[2] + this.rest[i + 2];
    // 挨着旧坑：砸得更深就加深；别处：另开一个，四个满了换掉最浅的
    const D = this.dents.get(n.id), row = D ? D[0] : (this.dentRow = (this.dentRow + 1) % DENTS), o = row * 16; let c = D ? D[1] : 0, k = -1; for (let q = 0; q < c; q++) if (Math.hypot(dentData[o + q * 4] - x, dentData[o + q * 4 + 1] - y, dentData[o + q * 4 + 2] - z) < 0.7) { if (dentData[o + q * 4 + 3] >= d * 0.95) return; k = q; break; }
    if (k < 0) { if (c < 4) k = c; else { k = 0; for (let q = 1; q < 4; q++) if (dentData[o + q * 4 + 3] < dentData[o + k * 4 + 3]) k = q; if (dentData[o + k * 4 + 3] >= d) return; } }
    this.dentLog.push({ t, id: n.id, old: D, k: o + k * 4, was: dentData.slice(o + k * 4, o + k * 4 + 4) }); if (k === c) c++; dentData.set([x, y, z, d], o + k * 4); dentTex.needsUpdate = true; this.dents.set(n.id, new Float32Array([row, c, 0, 1])); this.restamp(n);
  }
  private restamp(n: Inst) { for (let p = n.base; p < n.base + n.nP; p++) this.stamp(p); for (let c = n.cell0; c < this.cells.length && this.cells[c].inst === n.id; c++) { const C = this.cells[c], D = this.dents.get(n.id); if (C.slot >= 0) this.of(C.parts[0]).origin(C.slot, n.pose, 0, this.off[C.parts[0]], null, 0, D ?? CELL, 0, D ? D[3] + 1 : 0); } }
  private undent(now: number) { while (this.dentLog.length && this.dentLog[this.dentLog.length - 1].t > now) { const { id, old, k, was } = this.dentLog.pop()!; dentData.set(was, k); dentTex.needsUpdate = true; if (old) this.dents.set(id, old); else this.dents.delete(id); this.restamp(this.insts[id]); } }
  /** 按时刻表走的整件：时刻表、现在还在表上的体、上次画在哪段路程 */ rides = new Map<number, Drive>(); riding = new Map<number, number>(); private rideAt = new Map<number, number>();
  /** 不等快照，直接按公式摆到显示的那一刻 */
  private glide(t: number) { for (const [id, b] of this.riding) { const d = this.rides.get(id); if (!d) continue; const h = this.insts[id].pose, j = b * 8, s = drivePos(d, h, t, this.now, j); if (this.rideAt.get(id) === s) continue; this.rideAt.set(id, s); for (let k = 3; k < 7; k++) this.now[j + k] = h[k]; this.now[j + 7] = 1; for (let k = 0; k < 8; k++) this.a[j + k] = this.b[j + k] = this.now[j + k]; this.drawBody(b); this.hop(b); } }
  /** 收下一个快照 */
  consume(s: Snap) {
    this.back = s.rew; this.stagger(s);
    const f = new Float32Array(s.buf), t = ++this.tick, prev = this.last, late = !s.rew && this.shownAt > this.tB + 1e-6 && s.t > this.shownAt, F = late ? this.now : this.b; this.tA = late ? this.shownAt : this.tB; this.tB = s.t; this.shownAt = -1; const cur: number[] = []; // 上一帧已经顺着往前推了一点：从画面上现在的位置接着走，不跳回去
    for (let i = 0; i < s.n; i++) {
      const o = i * STRIDE, b = f[o], j = b * 8, was = this.seen[b] === t - 1; let jump = 0; for (let k = 0; k < 3; k++) jump += Math.abs(this.b[j + k] - f[o + 1 + k]);
      const fresh = this.seen[b] < 0 || (!was && jump > 0.5) || s.rew; for (let k = 0; k < 8; k++) { this.a[j + k] = fresh ? f[o + 1 + k] : F[j + k]; this.b[j + k] = f[o + 1 + k]; } this.seen[b] = t; cur.push(b);
    }
    for (const b of prev) if (this.seen[b] !== t) { const j = b * 8; for (let k = 0; k < 8; k++) this.a[j + k] = F[j + k]; cur.push(b); this.seen[b] = t - 2; }
    const drv = s.drv ?? NODRV; if (this.riding.size || drv.length) { for (const id of this.riding.keys()) { let on = false; for (let i = 0; i < drv.length; i += 2) if (drv[i] === id) on = true; if (!on) { this.riding.delete(id); this.rideAt.delete(id); } } for (let i = 0; i < drv.length; i += 2) if (!this.riding.has(drv[i])) this.riding.set(drv[i], drv[i + 1]); }
    this.shake.clear(); for (let i = 0; i < s.trem.length; i += 2) this.shake.set(s.trem[i], s.trem[i + 1]);
    this.last = cur.filter(b => this.seen[b] === t); if (!this.posed) this.carry.push(...this.movers); this.posed = false; this.movers = cur;
    for (let i = 0; i < s.ops.length; i += 2) { const p = s.ops[i], o = s.ops[i + 1]; if (!s.rew && o >= 0 && o & SINGLE && this.owner[p] !== o && !(this.owner[p] === REST && this.insts[this.instOf[p]].loose)) this.marks.fell(p, s.t); /* 路锥、垃圾袋刚摆好交给物理时不算掉下来，不落灰 */ if (!s.rew) this.power(p, o, s.t); else if (this.off[p] < 1e9 && (o === REST ? this.off[p] >= s.t : o >= 0 && this.off[p] > s.t)) { /* 回到原位，或者掉下来的车灯又装回车上 */ this.off[p] = this.due(p); this.stamp(p); } const c = this.parentOf[p]; if (c >= 0) { const i = p * 4, j = c * 4, S = this.scar; if (o === HIDDEN) S[i] = S[i + 1] = S[i + 2] = S[i + 3] = 0; else if (this.owner[p] === HIDDEN) { S[i] = Math.max(S[i], S[j]); S[i + 1] = Math.max(S[i + 1], S[j + 1]); } } this.setOwner(p, o); }
    if (!s.rew && this.plug.size) this.unplug(s.t);
    if (s.rew) for (const n of this.insts) if (n?.frame) this.relight(n);
    if (s.rew) for (const [b, id] of this.plug) for (const p of this.parts[b] ?? []) if (this.instOf[p] === id && this.off[p] < 1e9 && this.off[p] >= s.t) { this.off[p] = 1e9; this.stamp(p); if (this.cell[p] >= 0) this.dirtyCells.add(this.cell[p]); } // 灯箱、贩卖机一开局就交给物理了，倒回去也不会变回原位，要按时刻来电
    if (s.rew && this.dark.length) this.dark = this.dark.filter(d => { if (d.t < s.t) return true; if (this.off[d.p] >= d.t) { this.off[d.p] = 1e9; this.stamp(d.p); } return false; });
  }
  /** 归属变了：楼里的件离开原位就断电；整件的街道物件先记着，挪了窝再断 */
  private power(p: number, o: number, t: number) {
    const n = this.insts[this.instOf[p]], c = this.parentOf[p]; if (c < 0 && this.owner[p] === REST && o !== REST) { if (n.led && o === HIDDEN) this.chain(n, p, t); if (n.tower && this.kind[p] === K.slab) this.outage(n, p, t); } if (o === HIDDEN || o === REST && c < 0) return; if (c >= 0) { this.cutPower(p, t); return; } const b = o & ~SINGLE;
    if (!n.loose) { this.cutPower(p, t); if (n.led && this.owner[p] === REST) this.chain(n, p, t); } else if (this.owner[p] === REST) { if (p === n.main && !VEHICLE.test(n.name)) this.plug.set(b, n.id); } else if (this.owner[p] !== o) this.cutPower(p, t);
  }
  /** 大楼的楼板断了：这一层的线也断了，还在原位的灯、天花、核心墙闪几下一起黑（招牌另有线路，不管） */
  private outage(n: Inst, p: number, t: number) {
    const F = n.frame; if (F) { const f = n.L.json.pieces[p - n.base].floor % 100; if (F.dim[f] < 1e9) return; F.dim[f] = t; for (const q of F.wire[f]) if (this.owner[q] === REST) this.cutPower(q, this.due(q)); return; }
    const J = n.L.json.pieces, f0 = J[p - n.base].floor, f = f0 === 0 && this.loc[p * 7 + 1] > 1 ? 101 : f0 /* 二楼的楼板记在一层名下 */, k = f % 100; for (let i = 0; i < n.nP; i++) { const q = n.base + i, g = J[i].floor; if ((g === f || g === k && this.kind[q] === K.core) && this.kind[q] !== K.sign && this.owner[q] === REST && this.off[q] > t) { this.cutPower(q, t + 0.1 + 0.05 * (i % 5)); this.dark.push({ p: q, t }); } }
  }
  /** 还在原位的话，这块该在几时断电：跟着它那层的线走，没停电就是 1e9 */
  private due(p: number) { const n = this.insts[this.instOf[p]], F = n.frame; if (!F || this.parentOf[p] >= 0) return 1e9; const i = p - n.base, f = n.L.json.pieces[i].floor, k = this.kind[p]; return k !== K.sign && (f >= 100 || k === K.slab || k === K.core) ? Math.min(1e9, F.dim[f % 100] + 0.1 + 0.05 * (i % 5)) : 1e9; }
  /** 倒流：哪层的楼板都回来了，那层就来电 */
  private relight(n: Inst) { const F = n.frame!; for (let f = 0; f < 104; f++) if (F.dim[f] < 1e9 && !F.gap[f]) { const t = F.dim[f]; F.dim[f] = 1e9; for (const q of F.wire[f]) if (this.off[q] < 1e9 && this.off[q] >= t) { this.off[q] = 1e9; this.stamp(q); } } }
  /** 大屏的信号一块串一块，从中间往两边走：坏一块，它外侧那几块跟着花屏、熄灭 */
  private dark: { p: number; t: number }[] = []; /** 每块大屏：件 → 列*64+行，和一共几列 */ private wall = new Map<number, { key: Map<number, number>; cols: number }>();
  private chain(n: Inst, p: number, t: number) {
    let W = this.wall.get(n.id); if (!W) { this.wall.set(n.id, W = { key: new Map(), cols: 0 }); for (const [k, q] of n.led!) { W.key.set(q, k); W.cols = Math.max(W.cols, (k >> 6) + 1); } } const key = W.key.get(p) ?? -1, cols = W.cols; if (key < 0) return; const i = key >> 6, d = i * 2 < cols ? -1 : 1, len = (p * 7 + key) % 4 - 1;
    for (let k = 1; k <= len; k++) { const q = n.led!.get(key + d * k * 64); if (q === undefined) break; if (this.owner[q] === REST && this.off[q] > t) { this.cutPower(q, t + 0.05 + 0.13 * k); this.dark.push({ p: q, t }); } }
  }
  private unplug(t: number) { for (const b of this.last) { const id = this.plug.get(b); if (id === undefined) continue; const n = this.insts[id], j = b * 8, q = n.pose, up = 1 - 2 * (this.b[j + 3] ** 2 + this.b[j + 5] ** 2); if (Math.hypot(this.b[j] - q[0], this.b[j + 1] - q[1], this.b[j + 2] - q[2]) < 0.12 && up > 0.97) continue; for (const p of this.parts[b] ?? []) this.cutPower(p, t); } }
  private shake = new Map<number, number>(); private shaken = new Set<number>();
  /** 断之前先抖：还站着的部分按高度左右晃一两厘米。只动画面，不动碰撞 */
  tremble(now: number) {
    for (const id of this.shaken) if (!this.shake.has(id)) { this.shaken.delete(id); this.sway(this.insts[id], 0, 0); }
    for (const [id, a] of this.shake) { this.shaken.add(id); const k = 0.016 * a * a + 0.003; this.sway(this.insts[id], k * (Math.sin(now * 61 + id) * 0.6 + Math.sin(now * 37.3) * 0.5), k * (Math.sin(now * 53 + 2) * 0.6 + Math.sin(now * 29.1 + id) * 0.5)); }
  }
  private sway(n: Inst, x: number, z: number) {
    const h = Math.max(1, n.max[1]), q = n.pose, r = this.rest; for (let c = n.cell0; c < this.cells.length && this.cells[c].inst === n.id; c++) { const C = this.cells[c]; if (C.slot >= 0 && C.owner === REST) { const f = 0.25 + r[C.parts[0] * 7 + 1] / h; this.of(C.parts[0]).place(C.slot, q[0] + x * f, q[1], q[2] + z * f, q[3], q[4], q[5], q[6], 1); } }
    for (let p = n.base; p < n.base + n.nParts; p++) if (this.owner[p] === REST && this.slot[p] >= 0) { const i = p * 7, f = 0.25 + r[i + 1] / h; this.of(p).place(this.slot[p], r[i] + x * f, r[i + 1], r[i + 2] + z * f, r[i + 3], r[i + 4], r[i + 5], r[i + 6], 1); }
  }
  /** 离镜头最近的几栋还立着的楼，屋里亮着灯：交给材质给断口和碎块补光。楼一散架就灭 */
  lit(x: number, z: number) {
    const L = this.near; L.length = 0; for (const n of this.insts) if (n && n.nP > 200 && n.still > n.nP * 0.4) L.push(n); if (L.length > 6) L.sort((a, b) => (a.pose[0] - x) ** 2 + (a.pose[2] - z) ** 2 - (b.pose[0] - x) ** 2 - (b.pose[2] - z) ** 2);
    const k = Math.min(6, L.length); rooms.n.value = k; for (let i = 0; i < k; i++) { const n = L[i], q = n.pose, y = 2 * Math.atan2(q[4], q[6]), s = n.L.json.size, f = n.still / n.nP; rooms.A[i].set(q[0], q[2], Math.cos(y), Math.sin(y)); rooms.B[i].set(s[0] / 2, s[2] / 2, q[1] + s[1], 0.55 * Math.min(1, (f - 0.4) * 5)); }
  } private near: Inst[] = [];
  /** 伤痕随时间：now 往回走也行 */
  age(now: number) { this.marks.at(now); this.undent(now); }
  hit(q: DamageQuery, now: number) { this.marks.hit(q, now); }
  ash(x: number, z: number, now: number, r: number) { this.marks.ash(x, z, now, r); }
  /** 画面上现在摆的是哪一刻；物理没跟上、顺着往前推过才记 */ shownAt = -1;
  /** alpha：在前后两个快照之间的位置。略大于 1 是物理还没算出来，顺着现在的速度往前推一点点 */
  pose(alpha: number) {
    const A = this.a, B = this.b, N = this.now, u = 1 - alpha; this.posed = true;
    // 一帧里连收了几个快照时，中间那些已经停下的体也要画到最终位置
    if (this.carry.length) { for (const b of this.carry) { const j = b * 8; for (let k = 0; k < 8; k++) N[j + k] = B[j + k]; this.dirtyBodies.add(b); } this.carry.length = 0; }
    const M = this.movers, V = this.rad; for (let n = 0; n < M.length; n++) {
      const b = M[n], j = b * 8, x = A[j] * u + B[j] * alpha, y = A[j + 1] * u + B[j + 1] * alpha, z = A[j + 2] * u + B[j + 2] * alpha, a3 = A[j + 3], a4 = A[j + 4], a5 = A[j + 5], a6 = A[j + 6], b3 = B[j + 3], b4 = B[j + 4], b5 = B[j + 5], b6 = B[j + 6], s = a3 * b3 + a4 * b4 + a5 * b5 + a6 * b6 < 0 ? -alpha : alpha, k = Math.max(0, Math.min(1, A[j + 7] * u + B[j + 7] * alpha));
      let q0 = a3 * u + b3 * s, q1 = a4 * u + b4 * s, q2 = a5 * u + b5 * s, q3 = a6 * u + b6 * s; const l = 1 / Math.sqrt(q0 * q0 + q1 * q1 + q2 * q2 + q3 * q3 || 1); q0 *= l; q1 *= l; q2 *= l; q3 *= l;
      // 石堆里近一半的块只是在微微蹭动：离画着的位置不到零点二毫米就不重写矩阵、不重传
      if (Math.abs(x - N[j]) + Math.abs(y - N[j + 1]) + Math.abs(z - N[j + 2]) + (Math.abs(q0 - N[j + 3]) + Math.abs(q1 - N[j + 4]) + Math.abs(q2 - N[j + 5]) + Math.abs(q3 - N[j + 6])) * V[b] < 2e-4 && N[j + 7] === k) continue;
      N[j] = x; N[j + 1] = y; N[j + 2] = z; N[j + 3] = q0; N[j + 4] = q1; N[j + 5] = q2; N[j + 6] = q3; N[j + 7] = k; this.drawBody(b); this.hop(b);
    } if (this.riding.size) this.glide(this.tA + (this.tB - this.tA) * alpha); this.refresh(); if (this.shake.size || this.shaken.size) this.tremble(this.tA + (this.tB - this.tA) * alpha); this.extra?.(); this.settle(); if (this.busy) this.busy--; this.batch.opaque.upload(); this.batch.glass.upload();
  }
  private drawBody(b: number) {
    const L = this.parts[b]; if (!L) return; const N = this.now, j = b * 8, k = N[j + 7]; let cell = -1;
    for (const p of L) {
      const c = this.cell[p]; if (c >= 0 && this.cells[c].slot >= 0) { if (c !== cell) { cell = c; this.of(p).placeAt(this.cells[c].slot, N, j, 1); } continue; }
      const s = this.slot[p]; if (s < 0) continue; const B = this.of(p);
      if (this.owner[p] & SINGLE) B.placeAt(s, N, j, k); else { pmul(T, 0, N, j, this.loc, p * 7); B.placeAt(s, T, 0, k); }
    }
  }
  /** 自检：画面上每一块的矩阵和它该在的位置差多少毫米；lost 该画没画，over 不该画却画了，book 账和从零重算对不上的格数 */
  audit() {
    let mm = 0, lost = 0, bad = 0, over = 0; const P = new Float64Array(7), q = new Float64Array(3), veil = this.cells.map(C => { const o = this.owner[C.parts[0]]; return C.inner && o !== HIDDEN && (o < 0 || !(o & SINGLE)) && C.parts.every(p => this.owner[p] === o && !this.hurt(p)) && this.veiled(C, o); });
    for (const n of this.insts) if (n) for (let p = n.base; p < n.base + n.nParts; p++) {
      const c = this.cell[p], whole = c >= 0 && this.cells[c].slot >= 0, s = whole ? this.cells[c].slot : this.slot[p], no = this.owner[p] === HIDDEN || c >= 0 && veil[c] || this.skip(p); if (s < 0) { if (!no) lost++; continue; } if (no) { over++; continue; } if (this.owner[p] >= 0 ? this.now[(this.owner[p] & ~SINGLE) * 8 + 7] < 0.99 : this.shaken.has(n.id)) continue; // 正在淡出的、楼断之前正在抖的，本来就不在原位
      this.partPose(p, P); const m = this.of(p).inner._matricesTexture.image.data as unknown as Float32Array, o = s * 16, L = this.loc, i = p * 7, x = whole ? L[i] : 0, y = whole ? L[i + 1] : 0, z = whole ? L[i + 2] : 0; for (let k = 0; k < 3; k++) q[k] = m[o + k] * x + m[o + 4 + k] * y + m[o + 8 + k] * z + m[o + 12 + k]; const d = 1000 * Math.hypot(q[0] - P[0], q[1] - P[1], q[2] - P[2]); if (d > 1) bad++; if (d > mm) mm = d;
    } return { mm: +mm.toFixed(3), bad, lost, over, book: this.book() };
  }
  /** 大楼那几本账从零重算一遍，数对不上的格子 */
  private book() {
    let k = 0; for (const n of this.insts) if (n?.frame) { const F = n.frame, skin = new Int32Array(104), gap = new Int32Array(104), open = new Int32Array(104), by = new Map<number, Int32Array>(); let still = 0;
      n.L.json.pieces.forEach((q, i) => { const p = n.base + i, o = this.owner[p], f = q.floor; if (o === REST) still++; else if (this.kind[p] === K.slab) gap[f % 100]++; if (f >= 100) return; skin[f]++; if (o !== REST) open[f]++; if (o >= 0 && !(o & SINGLE)) { let a = by.get(o); if (!a) by.set(o, a = new Int32Array(105)); a[f]++; a[104]++; } });
      if (still !== n.still) k++; if (by.size !== F.by.size) k++; for (const [b, a] of by) { const c = F.by.get(b); for (let f = 0; f < 105; f++) if (a[f] !== c?.[f]) k++; }
      for (let f = 0; f < 104; f++) { if (skin[f] !== F.skin[f] || gap[f] !== F.gap[f] || open[f] !== n.open[f] || (F.dim[f] < 1e9) !== gap[f] > 0) k++; if (F.dim[f] < 1e9) for (const p of F.wire[f]) if (this.owner[p] === REST && this.off[p] > this.due(p)) k++; } if (gap.every(v => !v)) for (const L of F.wire) for (const p of L) if (this.owner[p] === REST && this.off[p] < 1e9) k++; } return k;
  }
  /** 槽位用量：实体、玻璃各用到多少、一共多少，和借不到的次数 */
  slots() { return [this.batch.opaque, this.batch.glass].map(b => ({ used: b.peak, max: b.slots, miss: b.miss })); }
  /** 一块现在的世界位姿 */
  partPose(p: number, o: Float64Array) { const w = this.owner[p]; if (w === RESTBODY) for (let k = 0; k < 7; k++) o[k] = this.rest[p * 7 + k]; else if (w & SINGLE) { const j = (w & ~SINGLE) * 8; for (let k = 0; k < 7; k++) o[k] = this.now[j + k]; } else pmul(o, 0, this.now, w * 8, this.loc, p * 7); }
}
const T = new Float64Array(7), Q3 = new Float64Array(3);
