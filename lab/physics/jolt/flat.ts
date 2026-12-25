// Jolt 5.7（MIT，LICENSE-Jolt）自己编的 WebAssembly，两份：多线程（要 SharedArrayBuffer，网页得带 COOP、COEP 两个头）、单线程（什么都不要）。同样的输入两份结果逐位相同，几条线程也相同。
// 包装在 wrap.cpp，改过的 Jolt 源码在 patch.sh。用法：把 dist/ 当成 jolt/ 放在打包产物旁边。擂台里：engines/index.ts 加 import { jolt, joltSt } from '../jolt/flat'，或者直接用 run.sh（自己打包，不碰别人的）。
// x= 里能调的（默认值是整局五个种子、四个定格对着现状和参照答案扫出来的）：
//   vel 12 速度迭代 · pos 2 位置迭代 · baum 0.3 每次修正几成 · md 0.05 单次最多修正几米（大了会把薄片推穿） · slop 0.005 允许陷多深 · spec 0.02 提前多远找接触 · cr 0.02 圆角 · gyr 0.05 惯量半径下限（三厘米的小件夹着不乱转）
//   th 线程数上限 · spin 1 空转等活（实测没好处） · rej、sat 盒对盒的快速判离和求接触，0 关 · timers 1 分任务计时、2 时间线
import type { BodyDef, Engine, Flat, Options, ShapeDef } from '../core/flat';
interface Mod { HEAPF32: Float32Array; HEAPF64: Float64Array; HEAP32: Int32Array; HEAPU8: Uint8Array; UTF8ToString(p: number): string; [k: `_${string}`]: (...a: number[]) => number }
/** 现在这个地方能不能开多线程 */ export const canThread = () => typeof SharedArrayBuffer !== 'undefined' && (typeof crossOriginIsolated === 'undefined' || crossOriginIsolated);
const loaded = new Map<string, Promise<Mod>>();
/** 产物和 cli.mjs、worker.mjs 放在同一处的 jolt/ 里 */
async function load(kind: string, threads: number): Promise<Mod> { let p = loaded.get(kind); if (!p) loaded.set(kind, p = (async () => { const u = new URL(`jolt/jolt-${kind}.mjs`, import.meta.url).href, m = await import(/* @vite-ignore */ u); return await m.default({ poolSize: threads - 1 }) as Mod; })()); return p; }
export class JoltFlat implements Flat {
  private w: number; private A: number; private P: number; private V: number; private L: number;
  constructor(public name: string, private m: Mod, o: Options) {
    const x = o.extra, a = this.A = m._j_arg() >> 2; this.P = m._j_pose() >> 3; this.V = m._j_vel() >> 2; this.L = m._j_list() >> 2;
    m.HEAPF32.set([+(x.vel ?? 12), +(x.pos ?? 2), +(x.sub ?? 1), +(x.cr ?? 0.02), +o.sleep, +(x.slop ?? 0.005), +(x.spec ?? 0.02), +(x.baum ?? 0.3), +(x.noreduce ?? 0), +(x.cpos ?? 0), +(x.crot ?? 0.035), +(x.gyro ?? 1), +(x.rej ?? 1), +(x.batch ?? 8), +(x.sat ?? 1), +(x.gyr ?? 0.05), +(x.ib ?? 0), +(x.ic ?? 0), +(x.md ?? 0.05)], a); this.w = m._w_new();
  }
  body(d: BodyDef) { const H = this.m.HEAPF32, a = this.A, v = d.vel; H[a] = +d.dynamic; H[a + 1] = +d.ccd; H[a + 2] = d.linDamp; H[a + 3] = d.angDamp; for (let k = 0; k < 7; k++) H[a + 4 + k] = d.pose[k]; for (let k = 0; k < 6; k++) H[a + 11 + k] = v ? v[k] : 0; return this.m._w_body(this.w); }
  dropBody(i: number) { this.m._w_dropBody(this.w, i); } setType(i: number, d: boolean) { this.m._w_type(this.w, i, +d); }
  setPose(i: number, p: ArrayLike<number>) { const H = this.m.HEAPF64, j = this.P + i * 7; for (let k = 0; k < 7; k++) H[j + k] = p[k]; this.m._w_poseSet(this.w, i); }
  setDamp(i: number, l: number, a: number) { this.m._w_damp(this.w, i, l, a); } mass(i: number) { return this.m._w_mass(this.w, i); }
  setVel(L: Int32Array, n: number, v: Float32Array) { const m = this.m, H = m.HEAPF32, I = m.HEAP32, V = this.V; for (let k = 0; k < n; k++) { const i = L[k] * 6; I[this.L + k] = L[k]; for (let c = 0; c < 6; c++) H[V + i + c] = v[i + c]; } m._w_velSet(this.w, n); }
  shape(d: ShapeDef) { const m = this.m, q = d.kind === 1 ? d.pts! : d.kind === 3 ? d.boxes! : null, n = q ? q.length : 0; if (q) m.HEAPF32.set(q, m._j_buf(n) >> 2); const H = m.HEAPF32, a = this.A, h = d.half; H[a] = d.body; H[a + 1] = d.kind; H[a + 2] = h[0]; H[a + 3] = h[1]; H[a + 4] = h[2]; for (let k = 0; k < 7; k++) H[a + 5 + k] = d.local[k]; H[a + 12] = d.mass; for (let k = 0; k < 3; k++) H[a + 13 + k] = d.inertia[k]; H[a + 16] = d.friction; H[a + 17] = d.restitution; H[a + 18] = Math.min(d.report, 3e38); return m._w_shape(this.w, d.groups, n); }
  dropShape(i: number) { this.m._w_dropShape(this.w, i); } setGroups(i: number, g: number) { this.m._w_groups(this.w, i, g); }
  step(h: number) { this.m._w_step(this.w, h); }
  read(L: Int32Array, n: number, P: Float64Array, v: Float32Array) { const m = this.m; m.HEAP32.set(n === L.length ? L : L.subarray(0, n), this.L); m._w_read(this.w, n); const D = m.HEAPF64, H = m.HEAPF32, p = this.P, V = this.V; for (let k = 0; k < n; k++) { const i = L[k] * 7, j = L[k] * 6; for (let c = 0; c < 7; c++) P[i + c] = D[p + i + c]; for (let c = 0; c < 6; c++) v[j + c] = H[V + j + c]; } }
  reports(cb: Parameters<Flat['reports']>[0]) { const m = this.m, n = m._w_reports(this.w), H = m.HEAPF32.slice(m._j_buf(0) >> 2, (m._j_buf(0) >> 2) + n * 6); for (let i = 0; i < n * 6; i += 6) cb(H[i], H[i + 1], H[i + 2], H[i + 3], H[i + 4], H[i + 5]); }
  touching(s: number, cb: (o: number) => void) { const m = this.m, n = m._w_touching(this.w, s), p = m._j_buf(0) >> 2; for (let i = 0; i < n; i++) cb(m.HEAP32[p + i]); }
  stats() { const m = this.m, a = this.A; m._w_stats(this.w); const H = m.HEAPF32, r: Record<string, number> = { flush: H[a], step: H[a + 1], gather: H[a + 2], read: H[a + 3], manifolds: H[a + 4], points: H[a + 5], bodies: H[a + 6], err: H[a + 7] }; for (let i = 0; i < 32; i++) { const p = m._j_jobName(i); if (!p) break; r['job ' + m.UTF8ToString(p)] = m._j_jobMs(i); } return r; }
  /** 一批射线：每条 6 个数（起点、方向乘长度），返回每条 [走到几成（-1 没中）, 形状号] */ rays(R: Float32Array, groups: number) { const m = this.m, n = R.length / 6, p = m._j_buf(R.length) >> 2; m.HEAPF32.set(R, p); m._w_rays(this.w, n, groups); const o = new Float32Array(n * 2); for (let i = 0; i < n; i++) { o[i * 2] = m.HEAPF32[p + i * 6]; o[i * 2 + 1] = m.HEAPF32[p + i * 6 + 1]; } return o; }
  /** 人形胶囊走一步，v 是想走的水平速度（reset 时是出生点），写回位置 */ walk(v: number[], h: number, reset = false) { const H = this.m.HEAPF32; H.set(v, this.A); const s = this.m._w_walk(this.w, h, +reset); for (let k = 0; k < 3; k++) v[k] = H[this.A + k]; return s; }
  /** 这一步的时间线：[名字, 线程, 开始, 结束]，要 x=timers:2 */ events() { const m = this.m, L: [string, number, number, number][] = []; for (let i = 0; ; i++) { const p = m._j_event(i); if (!p) return L; const H = m.HEAPF32, a = this.A; L.push([m.UTF8ToString(p), H[a], H[a + 1], H[a + 2]]); } }
  free() { this.m._w_free(this.w); }
}
const mk = (name: string, note: string, kind: (o: Options) => string): Engine => ({ name, note, async make(o) { const k = o.extra.wasm ?? kind(o), th = k.startsWith('st') ? 1 : Math.max(1, Math.min(+(o.extra.th ?? 99), o.threads)), m = await load(k, th); return () => { m._j_init(th, +(o.extra.spin ?? 0), +(o.extra.timers ?? 0)); return new JoltFlat(name, m, o); }; } });
export const jolt = mk('jolt', 'Jolt 5.7 多线程。线程数照 threads，x=th:N 可压低；没有 SharedArrayBuffer 自动退回单线程', o => canThread() && o.threads > 1 ? 'mt' : 'st');
export const joltSt = mk('jolt-st', 'Jolt 5.7 单线程，不要 SharedArrayBuffer', () => 'st');
