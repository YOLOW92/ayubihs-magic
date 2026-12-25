// 小任务池：页面和 Worker 都引这个文件。用法和规矩在同目录 README.md。
// 一件活（Job）= 一个只碰类型数组的纯函数，切成若干块，谁空谁领，主线程自己也领。
// 主线程 send() 之后不等，要用时 take()：干完了直接拿；没人接就当场自己算；别人攥着不放超过 limit 就不要那份、自己重算。所以 take() 给的永远是当帧的结果，和不开线程逐位相同。
// 没有共享内存、没有 Worker、线程出错、线程卡死，走的都是同一条路：take() 里自己算。
import { table, C as CORE, type Spec, type Table } from '../core/shared';

/** 公用格沿用 core/shared.ts 的编号（SEQ 号令，FAIL 出错的线程号加一）；抢得凶的几格各占一条缓存线 */
export const C = { ...CORE, MAIL: 3, LIVE: 4, HEAD: 16, TAIL: 32, SLEEP: 48, GOT: 64, RING: 128, JOBS: 384 } as const;
const RN = 256, JN = 128, JL = 32, MAXT = 32, MAXB = 1023, IDX = 0x7ff;
/** 每件活两条缓存线：第一条只放领块的号（总块数 << 11 | 领到第几块），第二条放其余。W 这次写哪份，R 上次结果是哪份，RES 别人该读哪份 */
const J = { WORD: 0, STATE: 16, LEFT: 17, N: 18, GRAIN: 19, W: 20, R: 21, RES: 22 } as const;
/** 状态 = 第几轮 << 3 | 下面这个。NONE 没送过；SENT 可以领；DONE 干完；WAIT 等前面的活；LOST 主线程不要了，或者出错了，或者本来就打算自己算；SELF 主线程算好了 */
export const S = { NONE: 0, SENT: 1, DONE: 3, WAIT: 4, LOST: 5, SELF: 6 } as const;
const good = (s: number) => { s &= 7; return s === S.DONE || s === S.SELF || s === S.NONE; };
const left = (w: number) => (w & IDX) < (w >>> 11);

/** 函数拿到的东西。in、ext、deps、prev 只读；prev 是自己上一次的结果；out 是这次要写的，里面是旧数，要写全；deps 是前面几件活这次的结果 */
export interface Args<I extends Spec, O extends Spec, X extends Spec> { in: Table<I>; ext: Table<X>; prev: Table<O>; out: Table<O>; deps: Table<Spec>[] }
/** grain：一块最少几件，宜让一块在 0.05 到 0.5 毫秒 */
export interface Task<I extends Spec = any, O extends Spec = any, X extends Spec = any> { name: string; in: I; out: O; ext?: X; grain: number; run(a: Args<I, O, X>, from: number, to: number): void }
export const task = <const I extends Spec, const O extends Spec, const X extends Spec = readonly []>(t: Task<I, O, X>) => t;
export type Kernels = Record<string, Task>;
type Buf = SharedArrayBuffer | ArrayBuffer;
export const bytes = (s: Spec) => s.reduce((n, [, A, k]) => ((n + 63) & ~63) + A.BYTES_PER_ELEMENT * k, 0);
interface Def { id: number; name: string; in: Buf; out: Buf[]; ext?: Buf; after: number[] }
interface Node { id: number; o: number; k: Task; a: Args<any, any, any>; outs: Table<any>[]; after: number[]; next: number[] }

/** 两边共用的一半：领块、干活、收尾、放行后面的活 */
class Core {
  readonly c: Int32Array; readonly nodes: Node[] = []; private readonly kernels: Kernels; /** 线程号，主线程是 -1 */ readonly me: number; chain = false; private said = 0;
  constructor(ctl: Buf, kernels: Kernels, me: number) { this.c = new Int32Array(ctl); this.kernels = kernels; this.me = me; }
  add(d: Def): Node {
    const k = this.kernels[d.name]; if (!k) throw new Error('没有登记这个函数：' + d.name); const outs = d.out.map(b => table(k.out as Spec, b)) as Table<any>[];
    const n: Node = { id: d.id, o: C.JOBS + d.id * JL, k, outs, after: d.after, next: [], a: { in: table(k.in as Spec, d.in), ext: d.ext && table((k.ext ?? []) as Spec, d.ext), prev: outs[0], out: outs[0], deps: d.after.map(i => this.nodes[i].outs[0]) } as Args<any, any, any> };
    this.nodes[d.id] = n; for (const i of d.after) this.nodes[i].next.push(d.id); return n;
  }
  /** 领一块干掉，没有可领的返回 false。先看再加，所以号码最多冲过头“线程数”那么多 */
  one(n: Node): boolean {
    const c = this.c, o = n.o; if (!left(Atomics.load(c, o))) return false;
    const w = Atomics.add(c, o, 1); if (!left(w)) return false; // 总块数和号在同一个数里，领到了就一定是现在这一轮的，而且这一轮在我还回去之前不会换
    const run = Atomics.load(c, o + J.STATE) & ~7, g = c[o + J.GRAIN], from = (w & IDX) * g; let err: unknown;
    try { this.bind(n, c[o + J.R], c[o + J.W]); n.k.run(n.a, from, Math.min(c[o + J.N], from + g)); } catch (e) { err = e ?? '?'; Atomics.store(c, C.FAIL, this.me + 1); Atomics.compareExchange(c, o + J.STATE, run | S.SENT, run | S.LOST); }
    if (Atomics.sub(c, o + J.LEFT, 1) === 1 && Atomics.compareExchange(c, o + J.STATE, run | S.SENT, run | S.DONE) === (run | S.SENT)) this.release(n);
    if (err && this.me >= 0 && this.said++ < 3) console.error(`计算线程 ${this.me}，${n.k.name}：`, err); return true;
  }
  bind(n: Node, r: number, w: number) { const a = n.a; a.prev = n.outs[r]; a.out = n.outs[w]; for (let k = 0; k < n.after.length; k++) { const d = this.nodes[n.after[k]]; a.deps[k] = d.outs[this.c[d.o + J.RES]]; } }
  release(n: Node) { for (let k = 0; k < n.next.length; k++) this.open(this.nodes[n.next[k]]); }
  /** 前面的都好了就放行。送活的人和干完前一件的人都会来试：各自先改自己的状态再看对方的，所以至少有一个看得到；真正放行只有一个能成 */
  open(n: Node) {
    const c = this.c, st = Atomics.load(c, n.o + J.STATE); if ((st & 7) !== S.WAIT) return; for (let k = 0; k < n.after.length; k++) if (!good(Atomics.load(c, this.nodes[n.after[k]].o + J.STATE))) return;
    const b = Atomics.load(c, n.o + J.LEFT); if (Atomics.compareExchange(c, n.o + J.STATE, st, st & ~7 | S.SENT) !== st) return; Atomics.store(c, n.o, b << 11);
    if ((Atomics.load(c, C.TAIL) - Atomics.load(c, C.HEAD) | 0) > RN - MAXT) return; // 队满了就不排，主线程收的时候自己干
    const t = Atomics.add(c, C.TAIL, 1); Atomics.store(c, C.RING + (t & RN - 1), t << 8 | n.id + 1); Atomics.add(c, C.SEQ, 1);
    const s = Atomics.load(c, C.SLEEP), k = this.me < 0 ? b : b - 1; if (s > 0 && k > 0) Atomics.notify(c, C.SEQ, this.chain ? 1 : Math.min(k, s));
  }
  /** 队头第一件还有块可领的活；领完的顺手出队 */
  look(): Node | null {
    const c = this.c; for (;;) { const h = Atomics.load(c, C.HEAD), v = Atomics.load(c, C.RING + (h & RN - 1)); if (!(v & 255) || v >> 8 !== h << 8 >> 8) return null; const n = this.nodes[(v & 255) - 1]; if (left(Atomics.load(c, n.o))) return n; Atomics.compareExchange(c, C.HEAD, h, h + 1 | 0); }
  }
}

// ───────────── Worker 这边 ─────────────
interface Init { ctl: SharedArrayBuffer; id: number; spin: number; chain: boolean }
type Mail = { init: Init } | { job: Def };
export interface Port { postMessage(m: unknown): void; onmessage: ((e: { data: any }) => void) | null; close?(): void }
/** Worker 入口里调一次：serve(self, kernels) */
export function serve(port: Port, kernels: Kernels) {
  let core: Core, spin = 0, got = 0;
  /** 睡在 Atomics.wait 里收不到消息，所以有信（MAIL 变了）就退回事件循环去收，收完再进来 */
  const loop = () => {
    const c = core.c, me = core.me; let until = 0;
    for (;;) {
      const n = core.look(); if (n) { if (core.chain && Atomics.load(c, C.SLEEP) > 0) Atomics.notify(c, C.SEQ, 1); while (core.one(n)); until = 0; continue; }
      if (Atomics.load(c, C.MAIL) !== got) return; if (me >= Atomics.load(c, C.LIVE)) { port.close?.(); return; }
      if (spin) { const t = performance.now(); if (!until) until = t + spin; if (t < until) continue; }
      const q = Atomics.load(c, C.SEQ); Atomics.add(c, C.SLEEP, 1); if (!core.look() && Atomics.load(c, C.MAIL) === got && me < Atomics.load(c, C.LIVE)) Atomics.wait(c, C.SEQ, q); Atomics.sub(c, C.SLEEP, 1); until = 0;
    }
  };
  port.onmessage = e => {
    const m = e.data as Mail; try { if ('init' in m) { core = new Core(m.init.ctl, kernels, m.init.id); core.chain = m.init.chain; spin = m.init.spin; } else core.add(m.job); } catch (x) { port.postMessage({ bad: String((x as Error)?.stack ?? x) }); return; }
    Atomics.store(core.c, C.GOT + core.me, ++got); loop();
  };
}

// ───────────── 主线程这边 ─────────────
interface Thread { postMessage(m: unknown): void; terminate(): unknown; onerror: any; onmessage: any }
export interface Options {
  /** 开几条，从 budget() 领，别自己定。0 就全在主线程算 */ n: number; kernels: Kernels; worker: () => Thread;
  /** 收的时候最多干等几毫秒 */ limit?: number; /** 干完活多空转几毫秒再睡。默认 0，两三个核上绝不能开 */ spin?: number; /** 只叫醒一个，由它再叫下一个。机器闲时没好处，十条以上又挤时主线程少花些 */ chain?: boolean;
  /** 自己盯着：主线程没省下一成就停用这件活，30 秒后再试，还不行就翻倍。默认开 */ guard?: boolean; log?: (s: string) => void;
}
export class Pool {
  readonly core: Core; readonly shared: boolean; readonly limit: number; readonly guard: boolean; readonly jobs: Job<any>[] = []; /** 为什么停的 */ why = '';
  private readonly n: number; private readonly ws: Thread[] = []; private readonly log: (s: string) => void; private mail = 0; private seen = 0; private live: boolean;
  constructor(o: Options, shared = typeof SharedArrayBuffer !== 'undefined') {
    this.shared = shared; this.limit = o.limit ?? 0.3; this.guard = o.guard ?? true; this.log = o.log ?? (s => console.warn(s)); this.n = shared ? Math.min(o.n, MAXT) : 0; this.live = this.n > 0; const size = (C.JOBS + JN * JL) * 4;
    this.core = new Core(shared ? new SharedArrayBuffer(size) : new ArrayBuffer(size), o.kernels, -1); this.core.chain = !!o.chain; const c = this.core.c; c[C.LIVE] = this.n;
    try { for (let i = 0; i < this.n; i++) { const w = o.worker(); w.onerror = (e: any) => this.off('线程出错：' + (e?.message ?? e)); w.onmessage = (e: any) => { if (e?.data?.bad) this.off(e.data.bad); }; this.ws.push(w); } } catch (e) { this.off(String(e)); }
    this.post(i => ({ init: { ctl: c.buffer as SharedArrayBuffer, id: i, spin: o.spin ?? 0, chain: this.core.chain } }));
  }
  private post(m: (i: number) => Mail) { if (!this.live) return; const c = this.core.c; Atomics.store(c, C.MAIL, ++this.mail); for (let i = 0; i < this.ws.length; i++) this.ws[i].postMessage(m(i)); /* 先改数再发信：反过来的话，收得快的线程以为还有信，退回去等一封不会来的 */ Atomics.add(c, C.SEQ, 1); Atomics.notify(c, C.SEQ); }
  /** 登记一件活，载入时做，玩的时候不做（要开内存）。after 是要等的活；ext 是别人（物理）的共享内存。线程还没收到之前照样能用，只是主线程自己算 */
  job<K extends Task>(k: K, p: { after?: Job<any>[]; ext?: Buf } = {}): Job<K> {
    const id = this.jobs.length; if (id >= JN) throw new Error('活太多了'); if (p.ext && this.shared && !(p.ext instanceof SharedArrayBuffer)) throw new Error('ext 要用共享内存');
    const mk = (s: Spec) => this.shared ? new SharedArrayBuffer(bytes(s)) : new ArrayBuffer(bytes(s)), d: Def = { id, name: k.name, in: mk(k.in), out: [mk(k.out), mk(k.out), mk(k.out)], ext: p.ext, after: (p.after ?? []).map(j => j.id) };
    const node = this.core.add(d); this.post(() => ({ job: d })); return this.jobs[id] = new Job<K>(this, node, this.mail);
  }
  /** 第几封信为止，每条线程都收到了 */
  got(mail: number) { if (!this.live) return false; if (mail <= this.seen) return true; const c = this.core.c; let m = this.mail; for (let i = 0; i < this.ws.length; i++) m = Math.min(m, Atomics.load(c, C.GOT + i)); this.seen = m; return mail <= m; }
  /** 现在有几条线程能用 */ get threads() { return this.live && this.seen ? this.ws.length : 0; } get alive() { return this.live; }
  /** 载入完只留 k 条，多的自己退出 */
  shrink(k: number) { if (!this.live || k >= this.ws.length) return; if (k <= 0) { this.off(''); return; } const c = this.core.c; this.ws.length = k; Atomics.store(c, C.LIVE, k); Atomics.add(c, C.SEQ, 1); Atomics.notify(c, C.SEQ); }
  /** 全停，以后都在主线程算。why 给空就是正常收工 */
  off(why: string) { if (!this.live) return; this.live = false; this.why = why; if (why) this.log('计算线程停用，改回主线程算：' + why); for (const w of this.ws) w.terminate(); this.ws.length = 0; }
}

/** 统计格：送出几次、收时已干完、收时帮了忙、不等了重算、没送直接自己算、主线程一共花的毫秒、干等的毫秒、被停用几次 */
const ST = { SENT: 0, READY: 1, HELP: 2, REDO: 3, SELF: 4, MAIN: 5, WAITED: 6, OFF: 7 } as const;
export class Job<K extends Task = Task> {
  /** 主线程填 */ readonly in: Table<K['in']>; readonly ext: Table<any>; /** 最近一次收到的结果，take() 之后才换 */ out: Table<K['out']>; readonly id: number;
  private readonly p: Pool; private readonly node: Node; private readonly c: Int32Array; private readonly o: number; private readonly mail: number; private readonly st = new Float64Array(8);
  private n = 0; private count = 0; private open = false; private sent = false; /** 被别人攥着没还的那一份 */ private held = -1; private lostAt = 0; private lostN = 0; private errs = 0;
  /** 看门的：自己算每件几毫秒、量过几次、这一批开线程花的毫秒和件数和次数、停到什么时候、停多久 */ private readonly g = new Float64Array(8);
  constructor(p: Pool, node: Node, mail: number) { this.p = p; this.node = node; this.id = node.id; this.c = p.core.c; this.o = node.o; this.in = node.a.in; this.ext = node.a.ext; this.out = node.outs[0]; this.mail = mail; }
  /** 干完没有，只看一眼 */ get ready() { return !this.open || good(Atomics.load(this.c, this.o + J.STATE)); }

  /** 送出去，n 是件数，每次可以不同。输入先填好；前面的活先送 */
  send(n: number) {
    if (this.open) this.take(); for (let k = 0; k < this.node.next.length; k++) { const j = this.p.jobs[this.node.next[k]]; if (j.open) j.take(); } // 上次的没收就先收；后面还有人在读我的结果，也先让它读完
    const { c, o, p } = this, t = performance.now(), run = (Atomics.load(c, o + J.STATE) & ~7) + 8, grain = Math.max(this.node.k.grain, Math.ceil(n / MAXB)); this.n = n; this.open = true; this.count++; c[o + J.N] = n; c[o + J.GRAIN] = grain;
    // 头 8 次、第 64 次、以后每 600 次自己算一遍：把函数跑热，也刷新“自己算要多久”
    this.sent = n > 0 && p.got(this.mail) && !(p.guard && (this.count <= 8 || this.count === 64 || this.count % 600 === 0 || t < this.g[5])) && !this.stuck(t); if (!this.sent) { Atomics.store(c, o + J.STATE, run | S.LOST); return; }
    const r = c[o + J.RES], w = this.spare(r); c[o + J.R] = r; c[o + J.W] = w; c[o + J.RES] = w; Atomics.store(c, o + J.LEFT, Math.ceil(n / grain)); Atomics.store(c, o + J.STATE, run | S.WAIT); p.core.open(this.node); this.g[7] = performance.now() - t;
  }
  private spare(r: number) { for (let i = 0; i < 3; i++) if (i !== r && i !== this.held) return i; return 0; }
  /** 上回不要的那份还没还回来，这次就自己算。过了一秒、又送过三十次还不还，就当线程死了（两条都要满足：电脑睡一觉回来不能算） */
  private stuck(t: number) { if (this.held < 0) return this.errs > 2; if (Atomics.load(this.c, this.o + J.LEFT) <= 0) { this.held = -1; return this.errs > 2; } if (++this.lostN > 30 && t - this.lostAt > 1000) this.p.off(`${this.node.k.name} 卡住 ${(t - this.lostAt).toFixed(0)} 毫秒没还`); return true; }

  /** 要用了。回来时 out 一定是这次的结果 */
  take(): Table<K['out']> {
    if (!this.open) return this.out; const { c, o, p, node, st } = this, t = performance.now(), at = o + J.STATE; this.open = false; let s = Atomics.load(c, at) & 7, how: number = ST.READY;
    if (!this.sent) { this.self(); how = ST.SELF; } else {
      if (s === S.WAIT) { for (let k = 0; k < node.after.length; k++) p.jobs[node.after[k]].take(); p.core.open(node); s = Atomics.load(c, at) & 7; }
      if (s === S.SENT) { if (p.core.one(node)) { how = ST.HELP; while (p.core.one(node)); } const u = performance.now(), end = u + p.limit; while ((s = Atomics.load(c, at) & 7) === S.SENT && p.alive && performance.now() < end); st[ST.WAITED] += performance.now() - u; p.core.look(); }
      if (s !== S.DONE) { const run = Atomics.load(c, at) & ~7; if (Atomics.compareExchange(c, at, run | S.SENT, run | S.LOST) !== (run | S.DONE)) { how = ST.REDO; if (s === S.LOST && ++this.errs === 3) console.error(node.k.name + ' 在线程里出错三次，以后都在主线程算'); this.drop(t); this.self(); } }
    }
    this.out = node.outs[c[o + J.RES]]; const ms = performance.now() - t + (this.sent ? this.g[7] : 0); st[how]++; st[ST.MAIN] += ms; if (this.sent) st[ST.SENT]++; if (p.guard) this.watch(ms); return this.out;
  }
  /** 不要别人那份了：没人领的块作废，正在写的那一份在它还回来之前不碰 */
  private drop(t: number) { const { c, o } = this; while (left(Atomics.load(c, o))) if (left(Atomics.add(c, o, 1))) Atomics.sub(c, o + J.LEFT, 1); this.held = c[o + J.W]; c[o + J.RES] = c[o + J.R]; this.lostAt = t; this.lostN = 0; }
  /** 主线程从头算一遍，前面的活也得是这次的 */
  private self() {
    const { c, o, p, node } = this, g = c[o + J.GRAIN]; for (let k = 0; k < node.after.length; k++) p.jobs[node.after[k]].take(); const r = c[o + J.RES], w = this.spare(r);
    p.core.bind(node, r, w); for (let a = 0; a < this.n; a += g) node.k.run(node.a, a, Math.min(this.n, a + g)); c[o + J.RES] = w; Atomics.store(c, o + J.STATE, Atomics.load(c, o + J.STATE) & ~7 | S.SELF); p.core.release(node);
  }
  /** 主线程花掉的，和全由自己算比 */
  private watch(ms: number) {
    const g = this.g, n = this.n; if (n <= 0) return; if (!this.sent) { if (this.count > 4) g[0] += (ms / n - g[0]) * Math.max(0.34, 1 / ++g[1]); return; }
    g[2] += ms; g[3] += n; if (++g[4] < 120) return; if (g[2] > g[3] * g[0] * 0.9) { this.st[ST.OFF]++; g[6] = Math.min(480e3, (g[6] || 15e3) * 2); g[5] = performance.now() + g[6]; } g[2] = g[3] = g[4] = 0;
  }
  /** 不急着要的（载入用）：主线程不帮忙、不死等，干完才回来。超过 max 毫秒就当线程死了，自己算 */
  async wait(max = 20000): Promise<Table<K['out']>> {
    for (const i of this.node.after) await this.p.jobs[i].wait(max); this.p.core.open(this.node); const end = performance.now() + max;
    while (this.open && this.sent && this.p.alive && (Atomics.load(this.c, this.o + J.STATE) & 7) === S.SENT) { if (performance.now() > end) this.p.off(`${this.node.k.name} ${max} 毫秒没算完`); else await new Promise(r => setTimeout(r, 1)); } return this.take();
  }
  stats() { const s = this.st; return { sent: s[0], ready: s[1], help: s[2], redo: s[3], self: s[4], main: s[5], waited: s[6], off: s[7], base: this.g[0] }; }
}
export const createPool = (o: Options, shared?: boolean) => new Pool(o, shared);
