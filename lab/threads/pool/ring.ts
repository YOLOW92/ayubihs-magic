// 一个线程写、主线程读的共享格子（物理的快照这样交给计算线程）。写的人从不等；读的人先钉住要用的那几份，钉着的不会被盖掉。
// 这里的编号只管格子，从 1 起连着数，第 s 份在第 s % k 格；快照自己的编号写在内容里。同一套约定：主线程开表，写的人拿到 sab 再套一遍。
export const R = { /** 写好的最新一份 */ TOP: 0, /** 正要写的那一份 */ CLAIM: 1, /** 读的人还要用的最老一份，0 是没有 */ PIN: 16 } as const;
export class RingWriter {
  private c: Int32Array; private k: number; constructor(c: Int32Array, k: number) { this.c = c; this.k = k; }
  /** 返回能写的格号；-1 是还被人钉着，这一份改发消息 */
  begin(): number { const c = this.c, s = Atomics.load(c, R.TOP) + 1; Atomics.store(c, R.CLAIM, s); const p = Atomics.load(c, R.PIN); if (p && s - this.k >= p) { Atomics.store(c, R.CLAIM, s - 1); return -1; } return s % this.k; }
  commit() { Atomics.store(this.c, R.TOP, Atomics.load(this.c, R.CLAIM)); }
}
export class RingReader {
  private c: Int32Array; private k: number; constructor(c: Int32Array, k: number) { this.c = c; this.k = k; }
  get top() { return Atomics.load(this.c, R.TOP); }
  /** 钉住第 s 份和它以后的。false 是来晚了，已经被盖掉。先钉再看，写的人先占再看，所以不会两边都以为没事 */
  pin(s: number): boolean { Atomics.store(this.c, R.PIN, s); if (Atomics.load(this.c, R.CLAIM) - this.k >= s) { Atomics.store(this.c, R.PIN, 0); return false; } return true; }
  free() { Atomics.store(this.c, R.PIN, 0); } at(s: number) { return s % this.k; }
}
