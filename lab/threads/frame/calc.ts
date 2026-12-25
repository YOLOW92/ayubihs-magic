// 每帧计算的线程池。一件活 = 一个工厂函数 make(数据) → run()，主线程和 Worker 引同一份；数据里全是类型数组，有共享内存时两边是同一块。
// 一帧里：早早 send()，画之前 take()。没人接就当场自己算，和没有线程时一样快；有人正在算就等一小会儿；等超了，调用方拿备用表自己算，掉队的那条线程写完之前这件活不再外发。
// 主线程绝不睡，空等的上限是 WAIT 毫秒。任何一条线程出错，整个池子停掉，之后全在主线程算。
import { budget, type Budget } from '../core/budget';
import { C, JOB, claim, done } from '../core/shared';

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
export const B: Budget = budget(navigator.hardwareConcurrency || 4, undefined, params.get('threads'));
/** 等正在算的那条线程最多多久（毫秒） */ const WAIT = 0.4, /** 发一次、收一次主线程自己花的，微秒 */ SEND = 12, KEEP = params.has('calckeep'), /** ?calclate=1：一毫秒都不等，专门逼出掉队那条路 */ LATE = params.has('calclate'), /** ?calconly=cloth,place：只有这几件交给线程，量每件各省多少 */ ONLY = params.get('calconly')?.split(','), J0 = 16, STEP = 16, MAXJ = 16;
type Ctor<T> = { new(n: number): T; new(b: ArrayBufferLike): T; BYTES_PER_ELEMENT: number };
/** 要给线程看的数组都从这里要：有计算线程就放共享内存，没有就是普通内存 */
export const alloc = <T>(A: Ctor<T>, n: number): T => B.calc > 0 ? new A(new SharedArrayBuffer(Math.max(8, n * A.BYTES_PER_ELEMENT))) : new A(n);
export type Make<D> = (data: D) => () => void;
/** 0 线程算好了 1 自己算的 2 掉队：结果没有，调用方自己想办法 */ export type Got = 0 | 1 | 2;
export interface FromMain { k: 'bind'; name: string; i: number; data: unknown; gen: number; ctl: Int32Array }

export class Job<D> {
  /** 发出去还没收 */ out = false; private run: () => void; private lost = false; private inline = false; n = [0, 0, 0]; wait = 0; private sends = 0; /** 最近平均每次省几微秒（线程上花的打七折，减去等的和收发），太少就歇一阵再试 */ gain = 200; private nap = 0; /** 掉队的那条刚写完，持久数组可能被它弄脏过，要重写一遍 */ onBack: (() => void) | null = null;
  constructor(readonly calc: Calc, readonly i: number, readonly name: string, private make: Make<D>, data: D) { this.run = make(data); }
  private get at() { return J0 + this.i * STEP; }
  /** 换了数组（加载时扩容）要重新交给线程 */
  bind(data: D) { this.run = this.make(data); this.calc.post(this.name, this.i, data); }
  /** 能不能往共享表里写输入。掉队的线程还在用就不能 */
  get free() { if (this.lost && Atomics.load(this.calc.ctl, this.at) !== JOB.BUSY) { this.lost = false; Atomics.store(this.calc.ctl, this.at, JOB.NONE); this.onBack?.(); } return !this.lost; }
  /** 输入写好了，发出去。线程没开、或正在预热主线程自己那份代码时，留到 take 时当场算 */
  send() {
    this.out = true; const c = this.calc; this.inline = !c.on || ONLY && !ONLY.includes(this.name) || this.nap > 0 && this.nap-- > 0 || ++this.sends <= 400 && (this.sends & 1) === 1; /* 头四百次隔一次自己算：真要自己算的那一帧，脚本引擎已经编译好了 */
    if (this.inline) return; Atomics.store(c.ctl, this.at, JOB.SENT); Atomics.add(c.ctl, C.SEQ, 1); Atomics.notify(c.ctl, C.SEQ, 1);
  }
  /** 正在算的最多等几毫秒。大活放宽一点：线程没被抢走的话，等它收尾总比从头自己算快 */ most = WAIT;
  take(): Got {
    const wait = LATE ? 0 : this.most;
    if (!this.out) return 0; this.out = false; const c = this.calc, x = c.ctl, a = this.at; if (this.inline) { this.run(); return 1; }
    if (claim(x, a)) { this.earn(-SEND); this.run(); Atomics.store(x, a, JOB.NONE); this.n[1]++; c.miss++; return 1; }
    let ms = 0; if (Atomics.load(x, a) === JOB.BUSY) { const t0 = performance.now(); let t = t0; while (Atomics.load(x, a) === JOB.BUSY && (t = performance.now()) - t0 < wait); this.wait += ms = t - t0; if (Atomics.load(x, a) === JOB.BUSY) { this.lost = true; this.earn(-ms * 1000 - SEND); this.n[2]++; c.miss++; return 2; } }
    if (Atomics.load(x, C.FAIL)) { c.stop('线程里出错'); this.run(); return 1; } Atomics.store(x, a, JOB.NONE); this.n[0]++; this.earn(x[a + 2] * .7 - ms * 1000 - SEND); return 0;
  }
  private earn(us: number) { if (KEEP) return; this.gain += (us - this.gain) * .06; if (this.gain < 0) { this.gain = 60; this.nap = 90; this.naps++; } } naps = 0;
}
export class Calc {
  readonly ctl = alloc(Int32Array, J0 + MAXJ * STEP); private W: Worker[] = []; private gen = 0; private jobs: Job<never>[] = []; on = false; why = ''; /** 这一段里没赶上的次数 */ miss = 0; private frames = 0; private joins: (() => void)[] = [];
  constructor() {
    if (B.calc <= 0) { this.why = B.sab ? '按预算不开' : '没有共享内存'; return; }
    try { for (let k = 0; k < B.calc; k++) { const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); w.onerror = e => this.stop(e.message || '线程起不来'); w.onmessage = () => { this.up++; if (this.up === B.calc && !this.why) this.on = true; }; this.W.push(w); } } catch (e) { this.stop(String(e)); }
  }
  private up = 0;
  add<D>(name: string, make: Make<D>, data: D) { const j = new Job(this, this.jobs.length, name, make, data); if (j.i >= MAXJ) throw new Error('活太多'); this.jobs.push(j as unknown as Job<never>); this.post(name, j.i, data); return j; }
  /** 睡着的线程收不到消息：先换代号把它们叫回消息循环，再发数组过去 */
  post(name: string, i: number, data: unknown) { if (!this.W.length) return; const gen = ++this.gen; Atomics.store(this.ctl, C.CMD, gen); Atomics.add(this.ctl, C.SEQ, 1); Atomics.notify(this.ctl, C.SEQ); for (const w of this.W) w.postMessage({ k: 'bind', name, i, data, gen, ctl: this.ctl } satisfies FromMain); }
  stop(why: string) { if (this.why) return; this.why = why; this.on = false; console.warn('计算线程停用：' + why); }
  /** 画之前要收完的都登记在这里 */ before(f: () => void) { this.joins.push(f); }
  /** main.ts 在所有 late 之后、render 之前调一次 */
  join() { for (const f of this.joins) f(); if (this.on && ++this.frames >= 120) { const sent = this.jobs.length * this.frames; if (this.miss > sent * .2 && !KEEP) this.stop(`两秒里有 ${this.miss} 次没赶上`); this.frames = this.miss = 0; } }
  stats() { return { calc: B.calc, on: this.on ? 1 : 0, why: this.why, jobs: Object.fromEntries(this.jobs.map(j => { const r = [...j.n, +j.wait.toFixed(2), Atomics.load(this.ctl, J0 + j.i * STEP + 1), j.naps]; return [j.name, r]; })) }; }
  /** 清零计数，测试用 */ zero() { for (const j of this.jobs) { j.n.fill(0); j.wait = 0; Atomics.store(this.ctl, J0 + j.i * STEP + 1, 0); } }
}
let one: Calc | null = null;
/** 全游戏一个池子。第一次要的时候才开线程（加载期间） */ export const calc = () => one ??= new Calc();
if (typeof window !== 'undefined') Object.defineProperty(window, '__calc', { get: calc });

/** Worker 那边 */
export function serve(kinds: Record<string, Make<never>>) {
  const runs: (() => void)[] = []; let ctl!: Int32Array;
  onmessage = (e: MessageEvent<FromMain>) => {
    const m = e.data; ctl = m.ctl; runs[m.i] = kinds[m.name](m.data as never); if (m.gen === 1) postMessage(0);
    for (;;) {
      const seq = Atomics.load(ctl, C.SEQ); let any = false;
      for (let i = 0; i < runs.length; i++) {
        const a = J0 + i * STEP; if (Atomics.load(ctl, C.CMD) !== m.gen) return; if (!runs[i] || !claim(ctl, a)) continue; if (Atomics.load(ctl, C.CMD) !== m.gen) { Atomics.store(ctl, a, JOB.SENT); return; }
        const t = performance.now(); try { runs[i](); } catch (x) { Atomics.store(ctl, C.FAIL, i + 1); console.error(`计算线程 ${i} 号活出错：${x}`); } { const us = Math.round((performance.now() - t) * 1000); ctl[a + 2] = us; Atomics.add(ctl, a + 1, us); } done(ctl, a); any = true;
      }
      if (!any) Atomics.wait(ctl, C.SEQ, seq, 1000); // 不空转：试过干完再转 0.3、2 毫秒，乱战省得没更多
    }
  };
}
