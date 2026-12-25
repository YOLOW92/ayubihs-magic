// 主线程这一侧的接线：建表、填输入、收结果、掉队时换备用表。src 里各模块只调这里的几个函数。
import { alloc, calc, type Job } from './calc';
import { cloth, A, NS, type ClothData, type ClothTable } from './cloth';
import { lights, G_, MAXL, type GridData, type GridTable } from './lights';
import type { Skirt } from '../../character/skirt';
import type { ModelJson, Rig } from '../../character/rig';
import { place, P_, type F32, type PlaceBatch, type PlaceData } from './place';

export interface GustSrc { pack(I: Float64Array, blast: number, wind: number, counts: number): void }
/** 雨衣下摆：角色算完骨架就 send，画之前 join。skirt 仍是主线程手里的正本 */
export class ClothLink {
  private T: ClothTable; private S: ClothTable; private runS: (() => void) | null = null; private job: Job<ClothData>; private D: (T: ClothTable) => ClothData; private use!: ClothTable;
  constructor(m: ModelJson, private rig: Rig, private skirt: Skirt, private mats: F32, private first: number) {
    const n3 = skirt.n * 3, table = (): ClothTable => ({ I: alloc(Float64Array, A.N), P: alloc(Float32Array, rig.P.length), G: alloc(Float32Array, rig.G.length), a: { p: alloc(Float32Array, n3), v: alloc(Float32Array, n3), s: alloc(Float64Array, NS) }, b: { p: alloc(Float32Array, n3), v: alloc(Float32Array, n3), s: alloc(Float64Array, NS) }, mats: alloc(Float32Array, skirt.n * 16) });
    this.T = table(); this.S = table(); this.D = T => ({ model: { skirt: m.skirt }, rig: { nB: rig.nB, id: { ...rig.id }, bp: rig.bp, br: rig.br, len: rig.len }, T }); this.job = calc().add('cloth', cloth, this.D(this.T)); this.job.most = 1;
  }
  send(dt: number, x: number, y: number, z: number, wind: { x: number; y: number; z: number }, yaw: number, vy: number, kneel: number, now: number, gust: GustSrc) {
    this.join(); const ok = this.job.free, T = this.use = ok ? this.T : this.S, I = T.I; I[A.DT] = dt; I[A.POS] = x; I[A.POS + 1] = y; I[A.POS + 2] = z; I[A.WIND3] = wind.x; I[A.WIND3 + 1] = wind.y; I[A.WIND3 + 2] = wind.z; I[A.YAW] = yaw; I[A.VY] = vy; I[A.KNEEL] = kneel; I[A.LOW] = this.skirt.low ? 1 : 0; I[A.NOW] = now; gust.pack(I, A.BLAST, A.WIND, A.NBLAST);
    T.P.set(this.rig.P); T.G.set(this.rig.G); this.skirt.save(T.a); this.skirt.redo = false; this.pending = true; if (ok) this.job.send();
  }
  private pending = false;
  /** 骨架第一次要上传时才收（skel.update 里），越晚收线程越来得及 */
  join() {
    if (!this.pending) return; this.pending = false; let T = this.use;
    if (T === this.S) this.self(); else if (this.job.take() === 2) { const S = this.S; S.I.set(T.I); S.P.set(T.P); S.G.set(T.G); S.a.p.set(T.a.p); S.a.v.set(T.a.v); S.a.s.set(T.a.s); this.self(); T = S; }
    const again = this.skirt.redo; this.skirt.load(T.b); if (again) this.skirt.reset(); /* 发出去之后被瞬移、重置过：下一步从头摆 */ this.mats.set(T.mats, this.first * 16);
  }
  private self() { (this.runS ??= cloth(this.D(this.S)))(); }
}

export interface Placer { placing: PlaceBatch; perRow: number; shown: number; rev: number; placed(lo: number, hi: number): void }
/** 碎块摆放：View.pose 插值好就 send，画之前 join。掉队时叫停那条线程，主线程整个重算；它回来以后再把动过的体重写一遍，免得它最后那一格写的是旧位置 */
export class PlaceLink {
  readonly P = alloc(Int32Array, 16); private job: Job<PlaceData> | null = null; private rev = -1; private D!: PlaceData; private loc: Float64Array | null = null; private own = false; pending = false; private stamp = 1;
  constructor(private now: Float64Array, /** 每个体最后一次动是哪一帧 */ readonly moved: Int32Array, private A: Placer, private B: Placer, private again: () => void) {}
  /** 这个体这一帧动了 */ mark(b: number) { this.moved[b] = this.stamp; }
  send(loc: Float64Array) {
    const { A, B, P } = this, r = A.rev + B.rev; if (r !== this.rev || loc !== this.loc) { this.rev = r; this.loc = loc; this.D = { now: this.now, loc, moved: this.moved, P, B: [A.placing, B.placing] }; if (this.job) this.job.bind(this.D); else { this.job = calc().add('place', place, this.D); this.job.onBack = () => { Atomics.store(P, P_.STOP, 0); this.again(); }; } }
    this.own = !this.job!.free; P[P_.STAMP] = this.stamp; P[P_.SHOWN] = A.shown; P[P_.SHOWN + 1] = B.shown; P[P_.PER] = A.perRow; P[P_.PER + 1] = B.perRow; this.pending = true; if (!this.own) this.job!.send();
  }
  join() {
    if (!this.pending) return; this.pending = false; const { A, B, P } = this; let own = this.own; if (!own && this.job!.take() === 2) { own = true; Atomics.store(P, P_.STOP, 1); }
    const R = own ? this.alone() : P; if (R[P_.HI] >= 0) A.placed(R[P_.LO], R[P_.HI]); if (R[P_.HI + 1] >= 0) B.placed(R[P_.LO + 1], R[P_.HI + 1]); this.stamp++;
  }
  /** 掉队期间自己算：STOP 是给那条线程看的，自己用另一张参数表 */
  private alone() { const Q = new Int32Array(this.P); Q[P_.STOP] = 0; place({ ...this.D, P: Q })(); return Q; }
}

/** 灯整张重排：render 模块的 late 里定好名单就 send，头一次要画场景前 join。只改每格前 8 个字节，后 8 个是贴花的 */
export class GridLink {
  private T: GridTable; private S: GridTable; private job: Job<GridData>; private runS: (() => void) | null = null; private use!: GridTable; pending = false;
  constructor(private base: Uint8Array, private baseW: Float32Array, private grid: Uint8Array, private W: Float32Array, private done: () => void) { const t = (): GridTable => ({ I: alloc(Float64Array, G_.SIZE), L: alloc(Float64Array, MAXL * 6), grid: alloc(Uint8Array, base.length), W: alloc(Float32Array, baseW.length) }); this.T = t(); this.S = t(); this.job = calc().add('lights', lights, { base, baseW, T: this.T }); }
  get on() { return calc().on; }
  /** 返回要填的表；填完调 send */ open(): GridTable { this.join(); return this.use = this.job.free ? this.T : this.S; }
  send() { this.pending = true; if (this.use === this.T) this.job.send(); }
  join() {
    if (!this.pending) return; this.pending = false; let T = this.use; if (T === this.S) this.self(); else if (this.job.take() === 2) { this.S.I.set(T.I); this.S.L.set(T.L); this.self(); T = this.S; }
    const a = new Uint32Array(T.grid.buffer, T.grid.byteOffset, T.grid.length >> 2), b = new Uint32Array(this.grid.buffer, this.grid.byteOffset, this.grid.length >> 2); for (let i = 0; i < a.length; i += 4) { b[i] = a[i]; b[i + 1] = a[i + 1]; } this.W.set(T.W); this.done();
  }
  private self() { (this.runS ??= lights({ base: this.base, baseW: this.baseW, T: this.S }))(); }
}
