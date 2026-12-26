// 记带：只在网址带 test 时开。物理线程按机器快慢调在动上限和步长，同样的操作两回结果就不同；把每一步真正用的数和收到的命令记下来，node 里照着走一遍，逐位相同。
// 浏览器里 t = await __destr.tape() 得到一段文字，await __destr.replay(t) 当场另起一局照着走，逐步比指纹。
// 也能存成文件拿到 node 里放（src/destruction/test/run.sh replay 文件），但 Chrome 和 node 的 sin、exp、cbrt 这些最后一位就不同，浏览器录的到 node 里走一段会岔开，要逐位相同得在同一版浏览器里放
import type { Cmd } from './defs';
import type { Sim } from './sim/sim';
import { clearEvents } from './sim/events';
import { clearImpacts } from './sim/impact';
import { mix } from './sim/state';

export interface Head { maxBodies: number; seed: number; ruin: boolean }
/** 这个环境的数学函数的指纹，录和放的不一样就别指望逐位相同 */
function math() { const f = new Float64Array(1), u = new Int32Array(f.buffer); let h = 7; for (let i = 1; i < 500; i++) for (const g of [Math.sin, Math.cos, Math.exp, Math.cbrt, Math.acos, Math.atan]) { f[0] = g(i * 0.00197); h = Math.imul(h ^ u[0], 16777619); } return h; }
/** 一步 12 个数：步长（0 是倒流）、开始时刻（倒流时是倒到哪）、在动上限、mix、镜头位置 3、朝向 3、走完以后的指纹、在动的件数 */ const W = 12;
/** 走完一步以后的指纹：在动的件的位姿逐位进去 */
function print(sim: Sim) { const s = sim.s, u = new Int32Array(s.pose.buffer, s.pose.byteOffset, s.pose.length * 2); let h = 0x811c9dc5 | 0; for (const b of s.act) for (let k = b * 14; k < b * 14 + 14; k++) h = Math.imul(h ^ u[k], 16777619); return h; }
export class Tape {
  private a: Float64Array; private n = 0; private cmds: [number, Cmd][] = []; private t0 = NaN;
  /** cap 步一圈，写满了从头盖；默认一万八千步，60 步时是五分钟 */
  constructor(private head: Head, private cap = 18000) { this.a = new Float64Array(cap * W); }
  /** 命令照收到的先后，记在它后面那一步名下 */
  cmd(sim: Sim, c: Cmd) { if (this.t0 !== this.t0) this.t0 = sim.s.t; this.cmds.push([this.n, c.c === 'asset' || c.c === 'ground' || c.c === 'static' ? c : structuredClone(c)]); }
  /** 走之前叫：h 是步长；倒流写 0，t 是倒到哪 */
  before(sim: Sim, h: number, t = sim.s.t) { if (this.t0 !== this.t0) this.t0 = t; const s = sim.s; this.a.set([h, t, s.budget, mix.v, ...s.eye, ...s.look], this.n % this.cap * W); }
  after(sim: Sim) { const i = this.n++ % this.cap * W; this.a[i + 10] = print(sim); this.a[i + 11] = sim.s.act.length; }
  save() { const n = Math.min(this.n, this.cap), rows = new Float64Array(n * W); for (let i = 0; i < n; i++) { const k = (this.n - n + i) % this.cap * W; rows.set(this.a.subarray(k, k + W), i * W); } return JSON.stringify({ ...this.head, t0: this.t0, math: math(), lost: this.n - n, rows, cmds: this.cmds }, pack); }
}
/** 数组按原始字节存；JSON 写不出的无穷大、负零单独标 */
const KIND = { Float32Array, Float64Array, Int16Array, Int32Array, Uint8Array, Uint16Array, Uint32Array };
function pack(_: string, v: unknown): unknown {
  if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : { $: 'n', d: Object.is(v, -0) ? '-0' : String(v) };
  if (!ArrayBuffer.isView(v)) return v; const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return { $: v.constructor.name, d: btoa(s) };
}
function unpack(_: string, v: unknown): unknown {
  const o = v as { $?: string; d: string } | null; if (!o || typeof o !== 'object' || typeof o.$ !== 'string') return v; if (o.$ === 'n') return Number(o.d);
  return new KIND[o.$ as keyof typeof KIND](Uint8Array.from(atob(o.d), c => c.charCodeAt(0)).buffer);
}
/** 照带子走一遍。make 按带头造一个新的 Sim；返回第几步开始和当时不同，全同是 -1；same 是两边的数学函数一不一样 */
export function replay(text: string, make: (h: Head) => Sim, each?: (sim: Sim, i: number) => void) {
  const f = JSON.parse(text, unpack) as Head & { t0: number; math: number; lost: number; rows: Float64Array; cmds: [number, Cmd][] }; if (f.lost) throw new Error(`带子写满盖掉了开头 ${f.lost} 步，没法从头重放`);
  clearEvents(); clearImpacts(); const sim = make(f), s = sim.s, keep = mix.v, n = f.rows.length / W; let bad = -1, q = 0; sim.start(f.t0);
  for (let i = 0; i < n; i++) {
    const r = f.rows.subarray(i * W, i * W + W); s.eye = [r[4], r[5], r[6]]; s.look = [r[7], r[8], r[9]]; mix.v = r[3]; while (q < f.cmds.length && f.cmds[q][0] <= i) sim.push(f.cmds[q++][1]);
    s.budget = r[2]; if (r[0]) { s.t = r[1]; sim.advance(r[0]); } else sim.rewindTo(r[1]); sim.give(sim.snapshot().buf); each?.(sim, i); if (bad < 0 && (print(sim) !== r[10] || s.act.length !== r[11])) bad = i;
  }
  mix.v = keep; return { steps: n, bad, same: f.math === math(), sim };
}
