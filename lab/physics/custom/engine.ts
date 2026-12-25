// 自写解算器接进统一接口。wasm 有带线程和不带线程两份：有 SharedArrayBuffer 而且线程数大于 1 用前一份，否则退到后一份，算出来的结果逐位相同。
// 选项（x=键:值）：sub 每步切几小步，inner 每片接触里来回解几遍，hz 接触硬度，push 挤出速度上限，slop，zeta，gyro:0 关陀螺力矩，fric 每隔几小步多扫一遍摩擦（0 不扫），timers:1 分段计时，st:1 强制不带线程的那份。
import type { Engine, Flat, Options, ShapeDef } from '../core/flat';
import { MT, ST } from './wasm.gen';
type X = Record<string, (...a: number[]) => number> & { __stack_pointer: WebAssembly.Global };
interface Pool { x: X; mem: WebAssembly.Memory; threads: number; workers: { terminate(): void }[] }
const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0)), PAGES = 2560;
const HELP = `const go = (q, tell) => { const i = new WebAssembly.Instance(q.mod, { env: { memory: q.mem, now: () => 0 } }); i.exports.__stack_pointer.value = q.sp; tell('up'); i.exports.helper(q.id); };`;
export let last: Pool | null = null; const pools = new Map<string, Promise<Pool>>();
export async function pool(threads: number, st: boolean): Promise<Pool> {
  const share = !st && threads > 1 && typeof SharedArrayBuffer !== 'undefined' && ((globalThis as any).crossOriginIsolated ?? true), T = share ? Math.min(16, threads) : 1, mod = await WebAssembly.compile(bytes(share ? MT : ST)), mem = new WebAssembly.Memory({ initial: PAGES, maximum: PAGES, shared: share }), x = (await WebAssembly.instantiate(mod, { env: { memory: mem, now: () => performance.now() } })).exports as unknown as X, workers: Pool['workers'] = [], up: Promise<void>[] = [], nodeW = (globalThis as any).process?.getBuiltinModule?.('worker_threads');
  for (let id = 1; id < T; id++) {
    const q = { mod, mem, id, sp: x.stackTop(id) }; if (nodeW) { const w = new nodeW.Worker(`const { parentPort: p, workerData: q } = require('worker_threads'); ${HELP} go(q, m => p.postMessage(m));`, { eval: true, workerData: q }); up.push(new Promise(r => w.once('message', () => { w.unref(); r(); }))); workers.push(w); }
    else { const w = new Worker(URL.createObjectURL(new Blob([`onmessage = e => { ${HELP} go(e.data, m => postMessage(m)); };`], { type: 'text/javascript' }))); up.push(new Promise((r, no) => { w.onmessage = () => r(); w.onerror = e => no(new Error(e.message)); })); w.postMessage(q); workers.push(w); }
  } await Promise.all(up); x.threads(T); return { x, mem, threads: T, workers };
}
const KEYS = ['sub', 'inner', 'hz', 'push', 'slop', 'zeta', 'rest', 'reuse', 'gap', 'relax', 'gyro', 'fric'], TM = ['整理', '体和包围盒', '排序建树', '找对和接触', '跨步缓存', '分区', '拼组建约束', '解算', '写回'];
class Custom implements Flat {
  name = 'custom'; private f: Float32Array; private i: Int32Array; private io: number; private pp: number; private vp: number; private x: X;
  constructor(private p: Pool, private o: Options) { const x = this.x = p.x; this.f = new Float32Array(p.mem.buffer); this.i = new Int32Array(p.mem.buffer); this.io = x.ioPtr() >> 2; this.pp = x.posePtr() >> 2; this.vp = x.velPtr() >> 2; x.reset(); KEYS.forEach((k, n) => { if (o.extra[k]) x.param(n, +o.extra[k]); }); }
  private pose(p: ArrayLike<number>) { const f = this.f, a = this.io; f[a] = p[0]; f[a + 1] = p[1]; f[a + 2] = p[2]; f[a + 4] = p[3]; f[a + 5] = p[4]; f[a + 6] = p[5]; f[a + 7] = p[6]; }
  body(d: Parameters<Flat['body']>[0]) { this.pose(d.pose); const f = this.f, a = this.io, v = d.vel; for (let k = 0; k < 3; k++) { f[a + 8 + k] = v ? v[k] : 0; f[a + 12 + k] = v ? v[k + 3] : 0; } return this.x.body(d.dynamic ? 1 : 0, d.linDamp, d.angDamp); }
  dropBody(i: number) { this.x.dropBody(i); } setType(i: number, d: boolean) { this.x.setType(i, d ? 1 : 0); } setPose(i: number, p: ArrayLike<number>) { this.pose(p); this.x.setPose(i); } setDamp(i: number, l: number, a: number) { this.x.setDamp(i, l, a); } mass(i: number) { return this.x.mass(i); }
  setVel(L: Int32Array, n: number, v: Float32Array) { const { f, i: I, io, vp } = this; for (let k = 0; k < n; k++) { const b = L[k], j = b * 6, o = vp + b * 8; I[io + k] = b; f[o] = v[j]; f[o + 1] = v[j + 1]; f[o + 2] = v[j + 2]; f[o + 4] = v[j + 3]; f[o + 5] = v[j + 4]; f[o + 6] = v[j + 5]; } this.x.setVel(n); }
  shape(d: ShapeDef) { const f = this.f, a = this.io; for (let k = 0; k < 3; k++) { f[a + k] = d.half[k]; f[a + 11 + k] = d.inertia[k]; } for (let k = 0; k < 7; k++) f[a + 3 + k] = d.local[k]; f[a + 10] = d.mass; f[a + 14] = d.friction; f[a + 15] = d.restitution; f[a + 16] = d.report; let n = 0; if (d.pts) { f.set(d.pts, a + 32); n = d.pts.length / 3; } if (d.boxes) { f.set(d.boxes, a + 32); n = d.boxes.length / 10; } return this.x.shape(d.body, d.kind, d.groups, n); }
  dropShape(i: number) { this.x.dropShape(i); } setGroups(i: number, g: number) { this.x.setGroups(i, g); }
  step(h: number) { if (this.o.extra.timers) this.last.set(new Float64Array(this.p.mem.buffer, this.x.tmPtr(), 12)); this.x.step(h); }
  read(L: Int32Array, n: number, P: Float64Array, v: Float32Array) { const { f, pp, vp } = this; for (let k = 0; k < n; k++) { const b = L[k], i = b * 7, j = b * 6, p = pp + b * 8, q = vp + b * 8; P[i] = f[p]; P[i + 1] = f[p + 1]; P[i + 2] = f[p + 2]; P[i + 3] = f[p + 4]; P[i + 4] = f[p + 5]; P[i + 5] = f[p + 6]; P[i + 6] = f[p + 7]; v[j] = f[q]; v[j + 1] = f[q + 1]; v[j + 2] = f[q + 2]; v[j + 3] = f[q + 4]; v[j + 4] = f[q + 5]; v[j + 5] = f[q + 6]; } }
  reports(cb: Parameters<Flat['reports']>[0]) { const n = this.x.reports(), { f, i } = this; const I = i.slice(this.io, this.io + n * 6), F = f.slice(this.io, this.io + n * 6); for (let k = 0; k < n; k++) { const a = k * 6; cb(I[a], I[a + 1], F[a + 2], F[a + 3], F[a + 4], F[a + 5]); } }
  touching(s: number, cb: (o: number) => void) { const n = this.x.touching(s), L = this.i.slice(this.io, this.io + n); for (const o of L) cb(o); }
  private last = new Float64Array(12);
  stats(): Record<string, number> { if (!this.o.extra.timers) return {}; const t = new Float64Array(this.p.mem.buffer, this.x.tmPtr(), 12), r: Record<string, number> = {}; TM.forEach((k, i) => { r[k] = t[i] - this.last[i]; }); ['对', '接触片', '接触点', '组', '零头组', '动体', '超界', '凸包种', '最大份0', '最大份1', '最大份2', '最大份3', '层0', '层1', '层2', '层3', '份', '在用线程'].forEach((k, i) => { r[k] = this.x.info(i); }); if (this.x.count) ['盒盒毫秒', '凸包毫秒', '球毫秒', '查树毫秒', '盒盒', '凸包', '球', '查树', '盒盒碰', '凸包碰', '球碰', '', '沿用', 'D0', 'D1', 'D2', 'P0', 'P1', 'P2', 'S0', 'S1', 'S2'].forEach((k, i) => { if (k) r[k] = this.x.count(i); }); return r; }
  free() { this.x.reset(); }
}
export const custom: Engine = { name: 'custom', note: '自写：小步长软接触，图着色并行，SIMD，多线程；没有 SharedArrayBuffer 时退到单线程', async make(o) { const st = o.extra.st === '1', k = `${o.threads}${st}`; let p = pools.get(k); if (!p) pools.set(k, p = pool(o.threads, st)); const q = last = await p; return () => new Custom(q, o); } };
