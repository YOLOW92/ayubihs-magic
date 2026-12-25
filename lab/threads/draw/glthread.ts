// 写端：一个假的 WebGL2 上下文。three 和我们自己的代码照常对它发命令，命令写进共享内存，由 glthread.worker.ts 在专门线程里对着真画布放一遍。
// 场景、材质、贴图对象都还在主线程，别的模块一行不用改。没有共享内存时不建它，three 自己开画布，和现在完全一样。
// 只有四种调用要等回答：编译结果、uniform 清单、回读像素、getParameter 第一次问。它们都只在载入时发生；玩的时候一次都不许有（gl.asked 会数）。
import { Hnd, Writer } from './ops.gen';
import { C, DATA, IDS, MAKE, MASK, OP, REPLY, SIZE, type Shared } from './ring';

const now = () => performance.now(), COMPS: Record<number, number> = { 0x1908: 4, 0x8d99: 4, 0x1907: 3, 0x8d98: 3, 0x8227: 2, 0x8228: 2, 0x1903: 1, 0x8d94: 1, 0x1902: 1, 0x1906: 1, 0x1909: 1, 0x190a: 2, 0x84f9: 1 };
/** 一个像素几个字节 */
const bytesOf = (fmt: number, type: number) => { switch (type) { case 0x8033: case 0x8034: case 0x8363: return 2; case 0x8368: case 0x8c3b: case 0x8c3e: case 0x84fa: return 4; case 0x8dad: return 8; } const c = COMPS[fmt] ?? 4; return type === 0x1400 || type === 0x1401 ? c : type === 0x1402 || type === 0x1403 || type === 0x140b ? c * 2 : c * 4; };
const CAP = Symbol('静态参数'); type Src = ArrayBufferView | null | number | object;
/** 会变的状态，每次都要真问。其余的问过一次就记着 */
const LIVE = new Set([0x0b21, 0x0c10, 0x0ba2, 0x8ca6, 0x8caa, 0x8b8d, 0x8069, 0x85b5]);

export class GLThread extends Writer {
  I: Int32Array; F: Float32Array; B: Uint8Array; private ctl: Int32Array; private rep: Uint8Array; private res: Float64Array; private w = 0; private tail = 0; private n = 0; private ids = 1; private obj = 0; private late = false; private caps = new Map<unknown, unknown>(); private exts = new Map<string, unknown>(); private query = new Map<number, Hnd>();
  private px = { align: 4, row: 0, img: 0, sp: 0, sr: 0, si: 0 }; private sent = 0; private enc = new TextEncoder(); private dec = new TextDecoder(); private back = new Map<string, Hnd>();
  /** 问过几次要等回答的；等满了几毫秒 */ asked = 0; stall = 0; bytes = 0; ops = 0;
  constructor(public canvas: HTMLCanvasElement, private worker: Worker, s: Shared, /** 每写几条叫一次放端；0 是整帧写完再叫 */ private every: number, private attrs: Record<string, unknown>) {
    super(); this.I = new Int32Array(s.ring); this.F = new Float32Array(s.ring); this.B = new Uint8Array(s.ring); this.ctl = new Int32Array(s.ctl); this.rep = new Uint8Array(s.reply); this.res = new Float64Array(s.res);
  }
  // ---- 环
  take(n: number) {
    if (++this.n >= this.every && this.every) this.publish(); this.ops++; let p = this.w & MASK; if (p + n > SIZE) { this.room(SIZE - p); this.I[p] = OP.WRAP; this.w = this.w + SIZE - p | 0; p = 0; } this.room(n); this.w = this.w + n | 0;
    if (!this.late) { this.late = true; queueMicrotask(this.tick); } return p;
  }
  private tick = () => { this.late = false; this.publish(); };
  private room(n: number) { if ((this.w + n - this.tail | 0) < SIZE - 64) return; this.publish(); const t = now(); while ((this.w + n - (this.tail = Atomics.load(this.ctl, C.TAIL)) | 0) >= SIZE - 64) this.nudge(t); this.stall += now() - t; }
  /** 上一条已经写完整了才能调 */
  private publish() { this.n = 0; if (Atomics.load(this.ctl, C.HEAD) === this.w) return; Atomics.store(this.ctl, C.HEAD, this.w); this.wake(); }
  private wake() { if (Atomics.load(this.ctl, C.SLEEP)) Atomics.notify(this.ctl, C.HEAD); else if (!this.ctl[C.INFRAME]) this.worker.postMessage(0); }
  private poked = 0; /** 干等的时候每 2 毫秒再叫一次，防着错过 */
  private nudge(t: number) { const n = now(); if (n - this.poked > 2) { this.poked = n; Atomics.notify(this.ctl, C.HEAD); this.worker.postMessage(0); } if (this.ctl[C.FAIL] && !this.told) { this.told = true; console.error('绘制线程出错，看它自己报的那条'); } if (n - t > this.patience) throw new Error('绘制线程没有回音 ' + [...this.ctl.slice(0, 12)] + ' 已发 ' + this.sent + ' 写到 ' + this.w); }
  private told = false; /** 等多久算死了，毫秒 */ patience = 60000;
  /** 一帧开头调。放端落后超过一帧就等它，免得越攒越晚 */
  frameBegin() { const t = now(); while ((this.sent - Atomics.load(this.ctl, C.DONE) | 0) > 1) this.nudge(t); this.stall += now() - t; Atomics.store(this.ctl, C.INFRAME, 1); }
  /** 一帧画完调：放端放到这里才许上屏 */
  frameEnd() { this.I[this.take(1)] = OP.FRAME; this.sent = this.sent + 1 | 0; Atomics.store(this.ctl, C.HEAD, this.w); this.n = 0; Atomics.store(this.ctl, C.INFRAME, 0); Atomics.notify(this.ctl, C.HEAD); }
  private bytesIn(at: number, a: ArrayBufferView, off: number, len: number) { this.B.set(new Uint8Array(a.buffer, a.byteOffset + off, len), at * 4); this.bytes += len; }
  private text(op: number, o: unknown) { const b = this.enc.encode(JSON.stringify(o, (_k, v) => v instanceof Hnd ? { $: v.id } : v instanceof Float32Array ? [...v] : v)), n = b.length + 3 >> 2, p = this.take(3 + n); this.I[p] = op; this.I[p + 1] = b.length; this.I[p + 2] = this.ctl[C.ASK] + 1; this.B.set(b, (p + 3) * 4); }
  private wait() { this.asked++; const id = this.ctl[C.ASK] + 1, t = now(); this.ctl[C.ASK] = id; this.publish(); this.worker.postMessage(0); this.poked = t; while (Atomics.load(this.ctl, C.ANS) !== id) this.nudge(t); this.stall += now() - t; return this.ctl[C.LEN]; }
  private ask(m: string, ...a: unknown[]): any { this.text(OP.ASK, { m, a }); const n = this.wait(); return JSON.parse(this.dec.decode(this.rep.slice(0, n))).v; }
  private cold(m: string, ...a: unknown[]) { this.text(OP.COLD, { m, a }); }
  // ---- 对象
  private make(k: number, arg = 0) { const h = new Hnd(this.ids++), p = this.take(4); this.I[p] = OP.CREATE; this.I[p + 1] = k; this.I[p + 2] = h.id; this.I[p + 3] = arg; return h; }
  createBuffer() { return this.make(0); } createFramebuffer() { return this.make(1); } createProgram() { return this.make(2); } createQuery() { return this.make(3); } createRenderbuffer() { return this.make(4); } createSampler() { return this.make(5); } createTexture() { return this.make(6); } createVertexArray() { return this.make(7); } createShader(t: number) { return this.make(8, t); }
  isContextLost() { return false; } getContextAttributes() { return this.attrs; } get drawingBufferWidth() { return this.canvas.width; } get drawingBufferHeight() { return this.canvas.height; } drawingBufferColorSpace = 'srgb'; unpackColorSpace = 'srgb';
  size(w: number, h: number) { const p = this.take(3); this.I[p] = OP.SIZE; this.I[p + 1] = w; this.I[p + 2] = h; }
  shaderSource(s: Hnd, t: string) { (s as Hnd & { src?: string }).src = t; this.cold('shaderSource', s, t); } getShaderSource(s: Hnd) { return (s as Hnd & { src?: string }).src ?? null; } getAttachedShaders(p: Hnd): Hnd[] { return (this.ask('getAttachedShaders', p) as { $: number }[]).map(x => new Hnd(x.$)); }
  bindAttribLocation(p: Hnd, i: number, n: string) { this.cold('bindAttribLocation', p, i, n); }
  getUniformLocation(p: Hnd, n: string) { const k = p.id + '/' + n; let h = this.back.get(k); if (h) return h; h = new Hnd(this.ids++); this.back.set(k, h); this.cold('@loc', p, n, h.id); return h; }
  // ---- 要等回答的
  getProgramParameter(p: Hnd, n: number) { return this.ask('getProgramParameter', p, n); } getShaderParameter(p: Hnd, n: number) { return this.ask('getShaderParameter', p, n); } getProgramInfoLog(p: Hnd) { return this.ask('getProgramInfoLog', p) ?? ''; } getShaderInfoLog(p: Hnd) { return this.ask('getShaderInfoLog', p) ?? ''; }
  getActiveUniform(p: Hnd, i: number) { return this.ask('getActiveUniform', p, i); } getActiveAttrib(p: Hnd, i: number) { return this.ask('getActiveAttrib', p, i); } getAttribLocation(p: Hnd, n: string) { return this.ask('getAttribLocation', p, n); } getUniformBlockIndex(p: Hnd, n: string) { return this.ask('getUniformBlockIndex', p, n); }
  checkFramebufferStatus(t: number) { return this.ask('checkFramebufferStatus', t); } getError() { return this.ask('getError'); }
  getShaderPrecisionFormat(a: number, b: number) { return this.memo(`p${a},${b}`, () => this.ask('getShaderPrecisionFormat', a, b)); } getSupportedExtensions() { return this.memo(CAP, () => this.ask('getSupportedExtensions')) as string[]; }
  getParameter(n: number) { if (n === 0x8fbb) return false; /* 计时断没断档由放端自己看，不为它停一次 */ return LIVE.has(n) ? this.ask('getParameter', n) : this.memo(n, () => { const v = this.ask('getParameter', n); return Array.isArray(v) ? new (n === 0x86a3 ? Uint32Array : Int32Array)(v) : v; }); }
  private memo(k: unknown, f: () => unknown): any { if (!this.caps.has(k)) this.caps.set(k, f()); return this.caps.get(k); }
  getExtension(n: string): any {
    if (this.exts.has(n)) return this.exts.get(n); const c = this.ask('@ext', n) as { c: Record<string, number>; f: string[] } | null; let e: any = null;
    if (c) { e = { ...c.c }; for (const f of c.f) e[f] = (...a: unknown[]) => this.ask('@call', n, f, ...a); if (n === 'WEBGL_multi_draw') this.multi(e); } this.exts.set(n, e); return e;
  }
  readPixels(x: number, y: number, w: number, h: number, f: number, t: number, to: ArrayBufferView | number, off = 0) {
    if (typeof to === 'number') { this.cold('readPixels', x, y, w, h, f, t, to); return; } const p = this.take(8), len = w * h * bytesOf(f, t); if (len > REPLY) throw new Error('回读太大'); this.I.set([OP.READ, x, y, w, h, f, t, len], p); this.wait(); new Uint8Array(to.buffer, to.byteOffset + off * ((to as Uint8Array).BYTES_PER_ELEMENT ?? 1), Math.min(len, to.byteLength)).set(this.rep.subarray(0, Math.min(len, to.byteLength)));
  }
  // ---- 计时和栅栏：放端每帧看一眼，写回表里，这边只读表，不等
  beginQuery(t: number, q: Hnd) { q.epoch++; this.query.set(t, q); this._beginQuery(t, q); } endQuery(t: number) { this._endQuery(t); }
  getQueryParameter(q: Hnd, n: number) { const ok = this.res[q.id * 2] === q.epoch; return n === 0x8867 ? ok : ok ? this.res[q.id * 2 + 1] : 0; }
  fenceSync() { const h = new Hnd(this.ids++); h.epoch = this.res[h.id * 2] + 1; const p = this.take(3); this.I[p] = OP.FENCE; this.I[p + 1] = h.id; this.I[p + 2] = h.epoch; return h; }
  getSyncParameter(h: Hnd, _n: number) { return this.res[h.id * 2] === h.epoch ? 0x9119 : 0x9118; } clientWaitSync(h: Hnd, _f: number, _t: number) { return this.res[h.id * 2] === h.epoch ? 0x911a : 0x911b; }
  // ---- 贴图和缓冲的数据
  pixelStorei(n: number, v: number | boolean) { const P = this.px; switch (n) { case 0x0cf2: P.row = +v; return; case 0x0cf3: P.sr = +v; return; case 0x0cf4: P.sp = +v; return; case 0x806e: P.img = +v; return; case 0x806d: P.si = +v; return; case 0x0cf5: P.align = +v; } this._pixelStorei(n, v); }
  /** a：数据以外的整数参数。len 省略就是整块 */
  private data(fn: number, a: number[], src: Src, off = 0, len = -1) {
    const k = a.length, I = this.I; let mode = 0, b = 0, view: ArrayBufferView | null = null;
    if (typeof src === 'number') { mode = 3; b = src; } else if (src) { if (ArrayBuffer.isView(src) || src instanceof ArrayBuffer || typeof SharedArrayBuffer !== 'undefined' && src instanceof SharedArrayBuffer) { view = ArrayBuffer.isView(src) ? src : new Uint8Array(src as ArrayBuffer); b = len < 0 ? view.byteLength - off : len; mode = b > 1 << 22 ? 2 : 1; } else mode = 2; }
    if (mode === 2) { const id = ++this.obj; if (view) { const c = new Uint8Array(view.buffer, view.byteOffset + off, b).slice(); this.bytes += b; this.worker.postMessage({ id, o: c }, [c.buffer]); } else this.worker.postMessage({ id, o: still(src as TexImageSource) }); b = id; }
    const p = this.take(6 + k + (mode === 1 ? b + 3 >> 2 : 0)), q = p + 5; I[p] = OP.DATA; I[p + 1] = fn; I[p + 2] = k; I[p + 3] = mode; I[p + 4] = b; for (let i = 0; i < k; i++) I[q + i] = a[i]; if (mode === 1) this.bytesIn(q + k + 1, view!, off, b);
  }
  bufferData(t: number, s: number | ArrayBufferView | null, u: number, o = 0, n = 0) { const v = s as Uint8Array; this.data(0, [t, u], s, typeof s === 'number' ? 0 : o * (v?.BYTES_PER_ELEMENT ?? 1), n ? n * v.BYTES_PER_ELEMENT : -1); }
  bufferSubData(t: number, at: number, s: ArrayBufferView, o = 0, n = 0) { const v = s as Uint8Array; this.data(1, [t, at], s, o * (v.BYTES_PER_ELEMENT ?? 1), n ? n * v.BYTES_PER_ELEMENT : -1); }
  /** 只搬真正要传的那几行；ROW_LENGTH、SKIP_* 在这边就算完，放端永远是 0 */
  private tex(fn: number, a: number[], w: number, h: number, d: number, f: number, t: number, s: Src, o: number) {
    if (!s || typeof s === 'number' || !ArrayBuffer.isView(s)) { this.data(fn, a, s); return; } const P = this.px, bpp = bytesOf(f, t), up = (n: number) => Math.ceil(n * bpp / P.align) * P.align, stride = up(P.row || w), tight = up(w), rows = P.img || h, start = o * ((s as Uint8Array).BYTES_PER_ELEMENT ?? 1) + ((P.si * rows + P.sr) * stride) + P.sp * bpp;
    if (stride === tight && (d === 1 || rows === h)) { this.data(fn, a, s, start, Math.min(s.byteLength - start, tight * h * d)); return; }
    const out = new Uint8Array(tight * h * d), src = new Uint8Array(s.buffer, s.byteOffset, s.byteLength); for (let z = 0, q = 0; z < d; z++) for (let y = 0; y < h; y++, q += tight) { const b = start + (z * rows + y) * stride; out.set(src.subarray(b, Math.min(b + w * bpp, src.length)), q); } this.data(fn, a, out);
  }
  texImage2D(...a: any[]) { if (a.length <= 6) this.data(2, a.slice(0, 5), a[5]); else this.tex(2, a.slice(0, 8), a[3], a[4], 1, a[6], a[7], a[8] ?? null, a[9] ?? 0); }
  texSubImage2D(...a: any[]) { if (a.length <= 7) this.data(4, a.slice(0, 6), a[6]); else this.tex(4, a.slice(0, 8), a[4], a[5], 1, a[6], a[7], a[8], a[9] ?? 0); }
  texImage3D(...a: any[]) { this.tex(3, a.slice(0, 9), a[3], a[4], a[5], a[7], a[8], a[9] ?? null, a[10] ?? 0); }
  texSubImage3D(...a: any[]) { this.tex(5, a.slice(0, 10), a[5], a[6], a[7], a[8], a[9], a[10], a[11] ?? 0); }
  private comp(fn: number, k: number, a: any[]) { if (typeof a[k] === 'number') throw new Error('还没接：从显卡缓冲传压缩贴图'); const e = a[k].BYTES_PER_ELEMENT ?? 1; this.data(fn, a.slice(0, k), a[k], (a[k + 1] ?? 0) * e, a[k + 2] ? a[k + 2] * e : -1); }
  compressedTexImage2D(...a: any[]) { this.comp(6, 6, a); } compressedTexImage3D(...a: any[]) { this.comp(7, 7, a); } compressedTexSubImage2D(...a: any[]) { this.comp(8, 7, a); } compressedTexSubImage3D(...a: any[]) { this.comp(9, 9, a); }
  /** 合并绘制：几张表各抄 n 个数 */
  private multi(e: any) {
    const put = (kind: number, m: number, t: number, n: number, ...l: (ArrayLike<number> | number)[]) => { const c = l.length / 2, p = this.take(6 + n * c), I = this.I; I[p] = OP.MULTI; I[p + 1] = kind; I[p + 2] = m; I[p + 3] = t; I[p + 4] = n; I[p + 5] = c; let q = p + 6; for (let j = 0; j < c; j++) { const s = l[j * 2] as ArrayLike<number>, o = l[j * 2 + 1] as number; for (let k = 0; k < n; k++) I[q++] = s[o + k]; } };
    e.multiDrawArraysWEBGL = (m: number, f: Int32Array, fo: number, c: Int32Array, co: number, n: number) => put(0, m, 0, n, f, fo, c, co); e.multiDrawElementsWEBGL = (m: number, c: Int32Array, co: number, t: number, s: Int32Array, so: number, n: number) => put(1, m, t, n, c, co, s, so);
    e.multiDrawArraysInstancedWEBGL = (m: number, f: Int32Array, fo: number, c: Int32Array, co: number, i: Int32Array, io: number, n: number) => put(2, m, 0, n, f, fo, c, co, i, io); e.multiDrawElementsInstancedWEBGL = (m: number, c: Int32Array, co: number, t: number, s: Int32Array, so: number, i: Int32Array, io: number, n: number) => put(3, m, t, n, c, co, s, so, i, io);
  }
}
/** 页面里的图片、画布不能发给别的线程，先变成位图 */
function still(s: TexImageSource) { if (s instanceof ImageBitmap || s instanceof ImageData) return s; const w = (s as HTMLImageElement).naturalWidth || (s as HTMLCanvasElement).width, h = (s as HTMLImageElement).naturalHeight || (s as HTMLCanvasElement).height, c = new OffscreenCanvas(w, h); c.getContext('2d')!.drawImage(s as CanvasImageSource, 0, 0); return c.transferToImageBitmap(); }

/** 能开就开。返回 null：没有共享内存、没有 OffscreenCanvas、线程起不来，照现在的老路走 */
export async function openGLThread(attrs: Record<string, unknown>, every = 256): Promise<{ canvas: HTMLCanvasElement; context: GLThread } | null> {
  if (!(self as { crossOriginIsolated?: boolean }).crossOriginIsolated || typeof OffscreenCanvas === 'undefined' || !HTMLCanvasElement.prototype.transferControlToOffscreen) return null;
  const canvas = document.createElement('canvas'), off = canvas.transferControlToOffscreen(), s: Shared = { ctl: new SharedArrayBuffer(256), ring: new SharedArrayBuffer(SIZE * 4), reply: new SharedArrayBuffer(REPLY), res: new SharedArrayBuffer(IDS * 16) }, w = new Worker(new URL('./glthread.worker.ts', import.meta.url), { type: 'module' });
  const ok = await new Promise<string>(r => { w.onmessage = e => r(e.data); w.onerror = e => r(e.message || '起不来'); setTimeout(() => r('超时'), 8000); w.postMessage({ s, off, attrs, nop: new URLSearchParams(location.search).has('nop') }, [off]); }); if (ok !== 'ok') { console.warn('绘制线程没开成：' + ok); w.terminate(); return null; }
  const g = new GLThread(canvas, w, s, every, { ...attrs, alpha: false }), P = WebGL2RenderingContext as unknown as Record<string, unknown>; for (const k in P) if (/^[A-Z]/.test(k) && typeof P[k] === 'number') (g as unknown as Record<string, unknown>)[k] = P[k];
  w.onmessage = e => { if (e.data === 'lost') canvas.dispatchEvent(new Event('webglcontextlost')); else console.error('绘制线程：' + e.data); };
  // three 直接改 canvas.width；交出去的画布改不得，换成写一条命令
  let cw = 300, ch = 150; Object.defineProperty(canvas, 'width', { get: () => cw, set: v => { cw = v | 0; g.size(cw, ch); } }); Object.defineProperty(canvas, 'height', { get: () => ch, set: v => { ch = v | 0; g.size(cw, ch); } }); return { canvas, context: g };
}
