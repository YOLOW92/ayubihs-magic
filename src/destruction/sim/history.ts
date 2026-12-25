// 倒流用的两本账：Journal 记"哪个数在何时从什么改成什么"，Keys 记活动体的关键帧。
// 都是环形，按时间淘汰；倒流就是从尾巴往回翻，翻过的作废。

/** 日志：写数组前先过这里，倒流时按相反顺序写回 */
export class Journal {
  private t: Float64Array; private k: Uint8Array; private i: Int32Array; private o: Float64Array;
  private a = 0; n = 0;
  constructor(cap = 1 << 16) { this.t = new Float64Array(cap); this.k = new Uint8Array(cap); this.i = new Int32Array(cap); this.o = new Float64Array(cap); }
  get size() { return this.n - this.a; }
  get bytes() { return this.t.length * 21; }
  push(time: number, kind: number, index: number, old: number) {
    if (this.n === this.t.length) {
      // 前半作废就挪下来，否则翻倍
      const live = this.n - this.a, grow = live > this.t.length * 0.6, cap = grow ? this.t.length * 2 : this.t.length;
      const mv = <T extends Float64Array | Uint8Array | Int32Array>(s: T, d: T) => { d.set(s.subarray(this.a, this.n) as never); return d; };
      if (grow) { this.t = mv(this.t, new Float64Array(cap)); this.k = mv(this.k, new Uint8Array(cap)); this.i = mv(this.i, new Int32Array(cap)); this.o = mv(this.o, new Float64Array(cap)); }
      else { this.t.copyWithin(0, this.a, this.n); this.k.copyWithin(0, this.a, this.n); this.i.copyWithin(0, this.a, this.n); this.o.copyWithin(0, this.a, this.n); }
      this.a = 0; this.n = live;
    }
    const n = this.n++; this.t[n] = time; this.k[n] = kind; this.i[n] = index; this.o[n] = old;
  }
  /** 撤销晚于 time 的所有改动 */
  undo(time: number, f: (kind: number, index: number, old: number) => void) {
    while (this.n > this.a && this.t[this.n - 1] > time + 1e-7) { const n = --this.n; f(this.k[n], this.i[n], this.o[n]); }
  }
  /** 淘汰 time 以前的；f 让调用方回收只剩历史里才用得到的东西 */
  evict(time: number, f: (kind: number, index: number) => void) { while (this.a < this.n && this.t[this.a] < time) { f(this.k[this.a], this.i[this.a]); this.a++; } }
  clear() { this.a = this.n = 0; }
}

const BITS = 15, BLK = 1 << BITS, MASK = BLK - 1;
interface Block { body: Uint16Array; prev: Int32Array; time: Float32Array; pos: Float32Array; rot: Int16Array; vel: Int16Array }
const q16 = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v)));
export class Keys {
  private blk: (Block | null)[] = []; private free: Block[] = [];
  /** 绝对键号，只增；倒流时截短 */
  n = 0; tail = 0;
  /** 因为内存满而丢掉的最晚时刻 */ lost = 0;
  private ft: number[] = []; private fs: number[] = []; private fa = 0;
  /** 每个体最近一个键 */
  last: Int32Array;
  constructor(bodies: number, private maxBlocks = 100) { this.last = new Int32Array(bodies).fill(-1); }
  /** 一块 32768 个键，约 1.4MB */
  get bytes() { let c = this.free.length; for (const b of this.blk) if (b) c++; return c * BLK * 42; }
  get oldest() { return this.fa < this.ft.length ? this.ft[this.fa] : Infinity; }
  get newest() { return this.fa < this.ft.length ? this.ft[this.ft.length - 1] : -Infinity; }
  frame(t: number) { this.ft.push(t); this.fs.push(this.n); }
  add(body: number, t: number, p: Float64Array | Float32Array, pi: number, lv: Float32Array, av: Float32Array, vi: number) {
    const bi = this.n >> BITS; let b = this.blk[bi];
    if (!b) b = this.blk[bi] = this.free.pop() ?? { body: new Uint16Array(BLK), prev: new Int32Array(BLK), time: new Float32Array(BLK), pos: new Float32Array(BLK * 3), rot: new Int16Array(BLK * 4), vel: new Int16Array(BLK * 6) };
    const i = this.n & MASK, i3 = i * 3, i4 = i * 4, i6 = i * 6;
    b.body[i] = body; b.prev[i] = this.last[body]; b.time[i] = t; this.last[body] = this.n++;
    b.pos[i3] = p[pi]; b.pos[i3 + 1] = p[pi + 1]; b.pos[i3 + 2] = p[pi + 2];
    for (let k = 0; k < 4; k++) b.rot[i4 + k] = Math.round(p[pi + 3 + k] * 32767);
    for (let k = 0; k < 3; k++) { b.vel[i6 + k] = q16(lv[vi + k] * 256); b.vel[i6 + 3 + k] = q16(av[vi + k] * 512); }
  }
  valid(n: number) { return n >= this.tail && n >= 0; }
  timeOf(n: number) { return this.blk[n >> BITS]!.time[n & MASK]; }
  prevOf(n: number) { return this.blk[n >> BITS]!.prev[n & MASK]; }
  bodyOf(n: number) { return this.blk[n >> BITS]!.body[n & MASK]; }
  pose(n: number, o: Float64Array, oi: number) {
    const b = this.blk[n >> BITS]!, i = n & MASK; for (let k = 0; k < 3; k++) o[oi + k] = b.pos[i * 3 + k];
    for (let k = 0; k < 4; k++) o[oi + 3 + k] = b.rot[i * 4 + k] / 32767;
  }
  /** k 0..2 线速度，3..5 角速度 */
  vel(n: number, k: number) { return this.blk[n >> BITS]!.vel[(n & MASK) * 6 + k] / (k < 3 ? 256 : 512); }
  /** 倒流：把晚于 t 的帧摘掉，逐键回调（从新到旧） */
  pop(t: number, f: (key: number, body: number) => void) {
    while (this.ft.length > this.fa && this.ft[this.ft.length - 1] > t) {
      const s = this.fs[this.fs.length - 1]; for (let n = this.n - 1; n >= s; n--) f(n, this.bodyOf(n)); this.n = s; this.ft.pop(); this.fs.pop();
    }
  }
  evict(t: number) {
    const over = (this.n >> BITS) - (this.tail >> BITS) >= this.maxBlocks;
    while (this.fa < this.ft.length - 2 && (this.ft[this.fa] < t || (over && (this.n >> BITS) - (this.fs[this.fa] >> BITS) >= this.maxBlocks))) { if (this.ft[this.fa] >= t) this.lost = this.ft[this.fa]; this.fa++; }
    const nt = this.fa < this.fs.length ? this.fs[this.fa] : this.n;
    for (let b = this.tail >> BITS; b < nt >> BITS; b++) { const k = this.blk[b]; if (k) { this.blk[b] = null; if (this.free.length < 4) this.free.push(k); } }
    this.tail = nt; if (this.fa > 4096) { this.ft.splice(0, this.fa); this.fs.splice(0, this.fa); this.fa = 0; }
  }
  /** 截短后腾出的块可以重用 */
  trim() { for (let b = (this.n >> BITS) + 1; b < this.blk.length; b++) { const k = this.blk[b]; if (k) { this.blk[b] = null; if (this.free.length < 4) this.free.push(k); } } }
  clear() { this.blk = []; this.free = []; this.n = this.tail = 0; this.ft = []; this.fs = []; this.fa = 0; this.last.fill(-1); }
}
