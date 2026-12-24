// 主线程这边的画面：收物理快照，按时间插值，决定每块画在哪。整层没坏时画一整块合并网格，坏了才拆成单件。
import * as THREE from 'three';
import { HIDDEN, MAX_BODIES, REST, SINGLE, STRIDE, type Snap } from './defs';
import { merge, type Loaded } from './asset';
import { PartBatch } from './batch';
import { obbExt, pmul } from './sim/math';

interface AssetGpu { L: Loaded; piece: Int32Array; chunk: Int32Array[]; pieceGlass: Uint8Array; cells: { geo: number; floor: number }[]; cellOf: Int32Array }
export interface Inst { id: number; name: string; L: Loaded; base: number; nP: number; nParts: number; pose: Float64Array; min: Float64Array; max: Float64Array; cell0: number; fixed: boolean }
const RESTBODY = REST;

export class View {
  batch: { opaque: PartBatch; glass: PartBatch }; insts: Inst[] = []; private gpu = new Map<Loaded, AssetGpu>();
  nParts = 0; loc = new Float64Array(0); rest = new Float64Array(0); half = new Float32Array(0); mat = new Uint8Array(0); kind = new Uint8Array(0); owner = new Int32Array(0); private geo = new Int32Array(0); private glass = new Uint8Array(0); private slot = new Int32Array(0); private cell = new Int32Array(0); instOf = new Uint16Array(0); parentOf = new Int32Array(0); chunk0 = new Int32Array(0); chunkN = new Uint8Array(0); aabb = new Float32Array(0);
  // 每个格子（一层）：里面的构件、合并网格、现在是不是整块画
  private cells: { geo: number; parts: number[]; slot: number; owner: number; inst: number }[] = []; private dirtyCells = new Set<number>();
  // 体
  a = new Float32Array(MAX_BODIES * 8); b = new Float32Array(MAX_BODIES * 8); now = new Float64Array(MAX_BODIES * 8); private seen = new Int32Array(MAX_BODIES).fill(-9); parts: (number[] | undefined)[] = []; rad = new Float32Array(MAX_BODIES);
  private tick = 0; movers: number[] = []; private last: number[] = []; tA = 0; tB = 0; private dirtyBodies = new Set<number>(); live = new Set<number>();

  constructor(scene: THREE.Scene, opaque: THREE.Material, glass: THREE.Material) {
    this.batch = { opaque: new PartBatch(8192, 400000, 700000, opaque), glass: new PartBatch(2048, 20000, 40000, glass) }; this.batch.opaque.castShadow = this.batch.opaque.receiveShadow = true; this.batch.glass.receiveShadow = true; this.batch.opaque.name = 'city-opaque'; this.batch.glass.name = 'city-glass'; scene.add(this.batch.opaque, this.batch.glass);
  }
  private prep(L: Loaded): AssetGpu {
    let g = this.gpu.get(L); if (g) return g; const { json, geo, def } = L, names = Object.keys(json.protos), ids = new Map<string, number>(), isGlass = names.map(n => json.protos[n].mat === 'glass' || json.protos[n].kind === 'glass');
    const id = (n: string, gl: boolean) => { let i = ids.get(n); if (i === undefined) ids.set(n, i = this.batch[gl ? 'glass' : 'opaque'].put(geo.get(n)!)); return i; };
    const nP = json.pieces.length, piece = new Int32Array(nP), pieceGlass = new Uint8Array(nP), cellOf = new Int32Array(nP).fill(-1), byFloor = new Map<number, number[]>(), chunk = names.map((n, k) => new Int32Array(json.protos[n].chunks.map(c => id(c.mesh, isGlass[k]))));
    for (let i = 0; i < nP; i++) { const k = def.pieces[i * 9]; piece[i] = id(json.protos[names[k]].mesh, isGlass[k]); pieceGlass[i] = isGlass[k] ? 1 : 0; if (!isGlass[k]) { const f = json.pieces[i].floor; if (!byFloor.has(f)) byFloor.set(f, []); byFloor.get(f)!.push(i); } }
    const cells: AssetGpu['cells'] = []; for (const [floor, list] of byFloor) { if (list.length < 2) continue; const m = merge(list.map(i => ({ g: geo.get(json.protos[json.pieces[i].p].mesh)!, t: def.pieces.subarray(i * 9 + 1, i * 9 + 8) }))); for (const i of list) cellOf[i] = cells.length; cells.push({ geo: this.batch.opaque.put(m), floor }); }
    g = { L, piece, chunk, pieceGlass, cells, cellOf }; this.gpu.set(L, g); return g;
  }
  count(L: Loaded) { let n = L.json.pieces.length; for (const p of L.json.pieces) n += L.json.protos[p.p].chunks.length; return n; }
  private grow(n: number) {
    if (n <= this.owner.length) return; const cap = Math.max(n, this.owner.length * 2, 8192), o = this as unknown as Record<string, Float64Array>, g = (k: string, C: new (n: number) => { set(a: never): void }, w = 1) => { const a = new C(cap * w); a.set(o[k] as never); o[k] = a as never; };
    g('loc', Float64Array, 7); g('rest', Float64Array, 7); g('half', Float32Array, 3); g('aabb', Float32Array, 6); for (const k of ['mat', 'kind', 'glass', 'chunkN']) g(k, Uint8Array); for (const k of ['owner', 'geo', 'slot', 'cell', 'parentOf', 'chunk0']) g(k, Int32Array); g('instOf', Uint16Array);
  }
  add(L: Loaded, id: number, pos: number[], yaw: number, fixed: boolean): Inst {
    const G = this.prep(L), base = this.nParts, n = this.count(L), nP = L.json.pieces.length, def = L.def; this.grow(base + n); this.nParts += n; const pose = new Float64Array([pos[0], pos[1], pos[2], 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]), inst: Inst = { id, name: L.json.name, L, base, nP, nParts: n, pose, min: new Float64Array(3).fill(1e9), max: new Float64Array(3).fill(-1e9), cell0: this.cells.length, fixed }; this.insts[id] = inst;
    for (const c of G.cells) this.cells.push({ geo: c.geo, parts: [], slot: -1, owner: HIDDEN, inst: id }); let c = base + nP; const e = new Float64Array(3);
    const init = (p: number, h: ArrayLike<number>, k: number) => { this.half[p * 3] = h[0]; this.half[p * 3 + 1] = h[1]; this.half[p * 3 + 2] = h[2]; this.mat[p] = def.protos[k].mat; this.kind[p] = def.protos[k].kind; this.slot[p] = -1; this.instOf[p] = id; pmul(this.rest, p * 7, pose, 0, this.loc, p * 7); obbExt(e, this.rest, p * 7 + 3, h[0], h[1], h[2]); for (let a = 0; a < 3; a++) { this.aabb[p * 6 + a] = this.rest[p * 7 + a] - e[a]; this.aabb[p * 6 + 3 + a] = this.rest[p * 7 + a] + e[a]; } };
    for (let i = 0; i < nP; i++) {
      const p = base + i, k = def.pieces[i * 9]; for (let a = 0; a < 7; a++) this.loc[p * 7 + a] = def.pieces[i * 9 + 1 + a]; init(p, def.protos[k].half, k); this.geo[p] = G.piece[i]; this.glass[p] = G.pieceGlass[i]; this.parentOf[p] = -1; this.chunk0[p] = c; this.chunkN[p] = def.protos[k].chunks.length; this.owner[p] = HIDDEN; for (let a = 0; a < 3; a++) { inst.min[a] = Math.min(inst.min[a], this.aabb[p * 6 + a]); inst.max[a] = Math.max(inst.max[a], this.aabb[p * 6 + 3 + a]); }
      const cl = G.cellOf[i]; this.cell[p] = cl < 0 ? -1 : inst.cell0 + cl; if (cl >= 0) this.cells[inst.cell0 + cl].parts.push(p);
      def.protos[k].chunks.forEach((ch, j) => { pmul(this.loc, c * 7, this.loc, p * 7, [...ch.pos, 0, 0, 0, 1], 0); init(c, ch.half, k); this.geo[c] = G.chunk[k][j]; this.glass[c] = G.pieceGlass[i]; this.parentOf[c] = p; this.cell[c] = -1; this.owner[c] = HIDDEN; this.chunkN[c] = 0; c++; });
    }
    for (let p = base; p < base + nP; p++) this.setOwner(p, REST); this.refresh(); return inst;
  }
  /** 全部回到初始 */
  reset() { for (const i of this.insts) if (i) for (let p = i.base; p < i.base + i.nParts; p++) this.setOwner(p, p < i.base + i.nP ? REST : HIDDEN); this.seen.fill(-9); this.last.length = this.movers.length = 0; this.refresh(); }

  private setOwner(p: number, o: number) {
    const old = this.owner[p]; if (old === o) return; if (old >= 0) { const L = this.parts[old & ~SINGLE]!, i = L.indexOf(p); if (i >= 0) { L[i] = L[L.length - 1]; L.pop(); } if (!L.length) this.live.delete(old & ~SINGLE); this.dirtyBodies.add(old & ~SINGLE); }
    this.owner[p] = o; if (o >= 0) { const b = o & ~SINGLE; (this.parts[b] ??= []).push(p); this.live.add(b); this.dirtyBodies.add(b); }
    const c = this.cell[p]; if (c >= 0) this.dirtyCells.add(c); else this.showPart(p, o !== HIDDEN);
  }
  private showPart(p: number, on: boolean) { const B = this.glass[p] ? this.batch.glass : this.batch.opaque; if (on) { if (this.slot[p] < 0) this.slot[p] = B.take(this.geo[p]); if (this.owner[p] === REST) this.drawRest(p); } else if (this.slot[p] >= 0) { B.drop(this.slot[p]); this.slot[p] = -1; } }
  private drawRest(p: number) { const r = this.rest, i = p * 7; (this.glass[p] ? this.batch.glass : this.batch.opaque).place(this.slot[p], r[i], r[i + 1], r[i + 2], r[i + 3], r[i + 4], r[i + 5], r[i + 6], 1); }
  private refresh() {
    for (const c of this.dirtyCells) {
      const C = this.cells[c], o = this.owner[C.parts[0]]; let same = o !== HIDDEN && (o < 0 || !(o & SINGLE)); for (const p of C.parts) if (this.owner[p] !== o) { same = false; break; }
      if (same) { for (const p of C.parts) this.showPart(p, false); if (C.slot < 0) C.slot = this.batch.opaque.take(C.geo); C.owner = o; if (o < 0) { const q = this.insts[C.inst].pose; this.batch.opaque.place(C.slot, q[0], q[1], q[2], q[3], q[4], q[5], q[6], 1); } }
      else { if (C.slot >= 0) { this.batch.opaque.drop(C.slot); C.slot = -1; } C.owner = HIDDEN; for (const p of C.parts) this.showPart(p, this.owner[p] !== HIDDEN); }
    } this.dirtyCells.clear();
    for (const b of this.dirtyBodies) { let r = 0; const L = this.parts[b]; if (L) for (const p of L) { const h = Math.hypot(this.half[p * 3], this.half[p * 3 + 1], this.half[p * 3 + 2]); r = Math.max(r, this.owner[p] & SINGLE ? h : h + Math.hypot(this.loc[p * 7], this.loc[p * 7 + 1], this.loc[p * 7 + 2])); } this.rad[b] = r; if (L?.length) this.drawBody(b); } this.dirtyBodies.clear();
  }

  /** 收下一个快照 */
  consume(s: Snap) {
    const f = new Float32Array(s.buf), t = ++this.tick, prev = this.last; if (s.reset) this.reset(); this.tA = this.tB; this.tB = s.t; const cur: number[] = [];
    for (let i = 0; i < s.n; i++) {
      const o = i * STRIDE, b = f[o], j = b * 8, was = this.seen[b] === t - 1; let jump = 0; for (let k = 0; k < 3; k++) jump += Math.abs(this.b[j + k] - f[o + 1 + k]);
      const fresh = this.seen[b] < 0 || (!was && jump > 0.5) || s.rew; for (let k = 0; k < 8; k++) { this.a[j + k] = fresh ? f[o + 1 + k] : this.b[j + k]; this.b[j + k] = f[o + 1 + k]; } this.seen[b] = t; cur.push(b);
    }
    for (const b of prev) if (this.seen[b] !== t) { const j = b * 8; for (let k = 0; k < 8; k++) this.a[j + k] = this.b[j + k]; cur.push(b); this.seen[b] = t - 2; }
    this.last = cur.filter(b => this.seen[b] === t); this.movers = cur;
    for (let i = 0; i < s.ops.length; i += 2) this.setOwner(s.ops[i], s.ops[i + 1]);
  }
  /** alpha：在前后两个快照之间的位置 */
  pose(alpha: number) {
    const A = this.a, B = this.b, N = this.now, u = 1 - alpha; for (const b of this.movers) {
      const j = b * 8; for (let k = 0; k < 3; k++) N[j + k] = A[j + k] * u + B[j + k] * alpha; const s = A[j + 3] * B[j + 3] + A[j + 4] * B[j + 4] + A[j + 5] * B[j + 5] + A[j + 6] * B[j + 6] < 0 ? -alpha : alpha; let l = 0; for (let k = 3; k < 7; k++) { const v = A[j + k] * u + B[j + k] * s; N[j + k] = v; l += v * v; } l = 1 / Math.sqrt(l || 1); for (let k = 3; k < 7; k++) N[j + k] *= l; N[j + 7] = A[j + 7] * u + B[j + 7] * alpha; this.drawBody(b);
    } this.refresh(); this.batch.opaque.upload(); this.batch.glass.upload();
  }
  private drawBody(b: number) {
    const L = this.parts[b]; if (!L) return; const N = this.now, j = b * 8, k = N[j + 7]; let cell = -1;
    for (const p of L) {
      const c = this.cell[p]; if (c >= 0 && this.cells[c].slot >= 0) { if (c !== cell) { cell = c; this.batch.opaque.place(this.cells[c].slot, N[j], N[j + 1], N[j + 2], N[j + 3], N[j + 4], N[j + 5], N[j + 6], 1); } continue; }
      const s = this.slot[p]; if (s < 0) continue; const B = this.glass[p] ? this.batch.glass : this.batch.opaque;
      if (this.owner[p] & SINGLE) B.place(s, N[j], N[j + 1], N[j + 2], N[j + 3], N[j + 4], N[j + 5], N[j + 6], k); else { pmul(T, 0, N, j, this.loc, p * 7); B.place(s, T[0], T[1], T[2], T[3], T[4], T[5], T[6], k); }
    }
  }
  /** 一块现在的世界位姿 */
  partPose(p: number, o: Float64Array) { const w = this.owner[p]; if (w === RESTBODY) for (let k = 0; k < 7; k++) o[k] = this.rest[p * 7 + k]; else if (w & SINGLE) { const j = (w & ~SINGLE) * 8; for (let k = 0; k < 7; k++) o[k] = this.now[j + k]; } else pmul(o, 0, this.now, w * 8, this.loc, p * 7); }
}
const T = new Float64Array(7);
