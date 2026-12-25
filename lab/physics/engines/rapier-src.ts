// 自己从源码编的 Rapier（lab/physics/rapier-src）。同一份物理，区别只在：接口成批走共享内存、编译选项、能开多线程。
// 多线程要 SharedArrayBuffer（网页带 COOP、COEP 两个头）。没有、或只给一条线程时，自动退回单线程那份 wasm，不用共享内存。
import type { Engine, Flat, Options, ShapeDef } from '../core/flat';
type X = Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory; __stack_pointer: WebAssembly.Global; __tls_size: WebAssembly.Global; __tls_align: WebAssembly.Global };
const node = typeof process !== 'undefined' && !!process.versions?.node, bi = (n: string) => (process as unknown as { getBuiltinModule(n: string): any }).getBuiltinModule(n);
const mods = new Map<string, Promise<WebAssembly.Module>>(), STACK = 2 << 20;
const load = (f: string) => { let m = mods.get(f); if (!m) mods.set(f, m = (async () => WebAssembly.compile(node ? bi('node:fs').readFileSync(`${process.env.PHYSLAB ?? 'lab/physics'}/data/rapier-src/${f}.wasm`) : await (await fetch(`data/rapier-src/${f}.wasm`)).arrayBuffer()))()); return m; };
/** 工人的全部代码：同一个模块、同一块内存，换自己的栈和线程变量，进去领活，直到池子散掉 */
const WORKER = `const go=async(m,post)=>{const I=await WebAssembly.instantiate(m.mod,{env:{memory:m.memory,now:()=>performance.now()}}),e=I.exports;e.__stack_pointer.value=m.stack;e.__wasm_init_tls(m.tls);post('up');try{e.worker()}catch(x){if(typeof process!=='undefined'&&process.getBuiltinModule)process.getBuiltinModule('node:fs').writeSync(2,'工人线程崩了 '+x.stack+'\\n');throw x}};
if(typeof process!=='undefined'&&process.versions&&process.versions.node){const w=process.getBuiltinModule('node:worker_threads');w.parentPort.once('message',m=>go(m,x=>w.parentPort.postMessage(x)))}else onmessage=e=>go(e.data,x=>postMessage(x));`;
interface Up { x: X; n: number; workers: { terminate(): void }[] }
const ups = new Map<string, Promise<Up>>();
export const canThread = () => typeof SharedArrayBuffer !== 'undefined' && (node || (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true);
async function start(file: string, n: number): Promise<Up> {
  const mod = await load(file), now = () => performance.now(); if (!file.startsWith('mt')) return { x: (await WebAssembly.instantiate(mod, { env: { now } })).exports as unknown as X, n: 1, workers: [] };
  const pages = WebAssembly.Module.imports(mod).some(i => i.kind === 'memory') ? 16384 : 0, memory = new WebAssembly.Memory({ initial: 4096, maximum: pages, shared: true }), x = (await WebAssembly.instantiate(mod, { env: { memory, now } })).exports as unknown as X; const e = { ...x, memory } as X;
  if (e.pool(n)) throw new Error('线程池没建成'); const workers: Up['workers'] = [], align = e.__tls_align.value as number, size = e.__tls_size.value as number, up: Promise<void>[] = [];
  for (let i = 1; i < n; i++) { const stack = e.mem(STACK) + STACK, tls = Math.ceil(e.mem(size + align) / align) * align, msg = { mod, memory, stack, tls }; if (node) { const w = new (bi('node:worker_threads').Worker)(WORKER, { eval: true }); w.unref(); up.push(new Promise((ok, no) => { w.once('message', () => ok()); w.once('error', no); })); w.postMessage(msg); workers.push(w); } else { const w = new Worker(URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }))); up.push(new Promise((ok, no) => { w.onmessage = () => ok(); w.onerror = no; })); w.postMessage(msg); workers.push(w); } }
  await Promise.all(up); return { x: e, n, workers };
}
export class RapierSrc implements Flat {
  private w: number; private x: X; private P: number; private L = 0; private O = 0; private cap = 0; private f!: Float32Array; private i!: Int32Array; private timers: boolean; private laps: boolean; private sub: number;
  constructor(public name: string, private up: Up, o: Options) { const x = this.x = up.x, e = o.extra; x.knob(0, +(e.color ?? 8)); x.knob(1, +(e.batch ?? 4)); x.knob(2, +(e.split ?? 1)); x.knob(3, +(e.cluster ?? 1)); x.knob(4, +(e.gap ?? 1)); if (e.hot && x.hot) x.hot(+e.hot); this.timers = !!e.timers; this.sub = +(e.sub ?? 1); this.laps = !!e.laps; this.w = x.world(+(e.freq ?? 22), +(e.iters ?? 0), +o.sleep, +this.timers); this.P = x.mem(256) >>> 2; this.room(4096); }
  private view() { const b = this.x.memory.buffer; if (this.f?.buffer !== b) { this.f = new Float32Array(b); this.i = new Int32Array(b); } }
  private room(n: number) { if (n > this.cap) { if (this.cap) { this.x.mem_free(this.L * 4, this.cap * 4); this.x.mem_free(this.O * 4, this.cap * 52); } this.cap = Math.max(n, this.cap * 2); this.L = this.x.mem(this.cap * 4) >>> 2; this.O = this.x.mem(this.cap * 52) >>> 2; } this.view(); }
  body(d: Parameters<Flat['body']>[0]) { this.view(); const p = this.P, f = this.f; for (let k = 0; k < 7; k++) f[p + k] = d.pose[k]; for (let k = 0; k < 6; k++) f[p + 7 + k] = d.vel?.[k] ?? 0; f[p + 13] = d.linDamp; f[p + 14] = d.angDamp; return this.x.body(this.w, +d.dynamic | +d.ccd << 1, p * 4); }
  dropBody(i: number) { this.x.body_drop(this.w, i); } setType(i: number, d: boolean) { this.x.body_type(this.w, i, +d); }
  setPose(i: number, q: ArrayLike<number>) { this.view(); for (let k = 0; k < 7; k++) this.f[this.P + k] = q[k]; this.x.body_pose(this.w, i, this.P * 4); }
  setDamp(i: number, l: number, a: number) { this.x.body_damp(this.w, i, l, a); } mass(i: number) { return this.x.body_mass(this.w, i); }
  setVel(L: Int32Array, n: number, v: Float32Array) { this.room(n); const f = this.f, I = this.i; for (let k = 0, o = this.O; k < n; k++) { const b = L[k], j = b * 6; I[this.L + k] = b; for (let q = 0; q < 6; q++) f[o++] = v[j + q]; } this.x.vel(this.w, this.L * 4, n, this.O * 4); }
  shape(d: ShapeDef) {
    const q = d.pts ?? d.boxes, n = q?.length ?? 0, m = n ? this.x.mem(n * 4) : 0; this.view(); const f = this.f, p = this.P; if (q) f.set(q, m >>> 2); f.set(d.half, p); for (let k = 0; k < 7; k++) f[p + 3 + k] = d.local[k]; f[p + 10] = d.mass; f.set(d.inertia, p + 11); f[p + 14] = d.friction; f[p + 15] = d.restitution; f[p + 16] = d.report;
    const i = this.x.shape(this.w, d.body, d.kind, d.groups, p * 4, m, n); if (m) this.x.mem_free(m, n * 4); if (i < 0) throw new Error('凸包没做成'); return i;
  }
  dropShape(i: number) { this.x.shape_drop(this.w, i); } setGroups(i: number, g: number) { this.x.shape_groups(this.w, i, g); }
  step(h: number) { for (let k = 0; k < this.sub; k++) this.x.step(this.w, h / this.sub); }
  read(L: Int32Array, n: number, P: Float64Array, v: Float32Array) { this.room(n); this.i.set(n === L.length ? L : L.subarray(0, n), this.L); this.x.read_all(this.w, this.L * 4, n, this.O * 4); const f = this.f; for (let k = 0, o = this.O; k < n; k++, o += 13) { const i = L[k] * 7, j = L[k] * 6; P[i] = f[o]; P[i + 1] = f[o + 1]; P[i + 2] = f[o + 2]; P[i + 3] = f[o + 3]; P[i + 4] = f[o + 4]; P[i + 5] = f[o + 5]; P[i + 6] = f[o + 6]; v[j] = f[o + 7]; v[j + 1] = f[o + 8]; v[j + 2] = f[o + 9]; v[j + 3] = f[o + 10]; v[j + 4] = f[o + 11]; v[j + 5] = f[o + 12]; } }
  reports(cb: Parameters<Flat['reports']>[0]) { const n = this.x.reports_n(this.w), a = (this.x.reports(this.w) >>> 2); this.view(); const f = this.f; for (let k = 0, i = a; k < n; k++, i += 6) cb(f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4], f[i + 5]); }
  touching(s: number, cb: (o: number) => void) { const n = this.x.touching(this.w, s); this.view(); const a = this.x.touching_at(this.w) >>> 2, L = this.i.slice(a, a + n); for (let k = 0; k < n; k++) cb(L[k]); }
  stats() { if (!this.timers) return {}; const a = this.x.times(this.w) >>> 3, t = new Float64Array(this.x.memory.buffer, a * 8, 56), r: Record<string, number> = {}; NAMES.forEach((k, i) => { r[k] = t[i]; }); if (this.laps) for (let i = 0; i < 40; i++) r['_' + i] = t[15 + i]; return r; }
  free() { if (this.x.prof && node) { const p = this.x.prof(0) >>> 0, b = new Uint8Array(this.x.memory.buffer), n = new DataView(this.x.memory.buffer).getUint32(p, true); bi('node:fs').writeFileSync(`/tmp/rp-${process.pid}-${performance.now() | 0}.profraw`, b.slice(p + 4, p + 4 + n)); } this.x.world_free(this.w); this.x.mem_free(this.P * 4, 256); this.x.mem_free(this.L * 4, this.cap * 4); this.x.mem_free(this.O * 4, this.cap * 52); }
}
const NAMES = ['step', 'user', 'detect', 'broad', 'broad2', 'narrow', 'island', 'collect', 'solver', 'assemble', 'resolve', 'update', 'ccd', 'pairs', 'points'];
/** 附加选项：split 静止盒子组拆成单个盒子放（0 关），cluster 按空间分块求解（0 关，回到上游逐色求解），gap 没挨着的对按已知间隙歇着（0 关），color、batch 是并行颗粒，hot 是一步之内闲线程多转几圈，laps 细分账。split:0,cluster:0,gap:0,color:32,batch:8 时结果和 npm 上的 0.21 逐位相同。
 *  x=file:mt 指定哪份 wasm；不写就看能不能开线程、给了几条 */
const pick = async (o: Options) => { const n = Math.max(1, o.threads | 0), th = o.extra.file ?? (canThread() && n > 1 ? 'mt' : 'st'), k = th + (th.startsWith('mt') ? n : ''); let u = ups.get(k); if (!u) ups.set(k, u = start(th, n)); return u; };
export const rapierSrc: Engine = { name: 'rapier-src', note: '自己编的 Rapier：批量接口，能开多线程就开，开不了退回单线程', async make(o) { const u = await pick(o); return () => new RapierSrc('rapier-src', u, o); } };
