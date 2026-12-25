// 电车时刻表：纯函数。一张表 = 行驶折线（起始时刻、起始路程、速度、加速度，路程 0 = 停在站台，正 = 往北开走，负 = 从南边进站）
// 加门的折线、每次停站的时刻。全部用绝对游戏时间，一次排好两小时。中途出事就从那一刻起换一张，之前的部分原样留着，倒流才对得上。
export interface Plan { rail: { x: number; y: number; dir: number; stop: number; pitch: number; cars: number; portalS: number[]; portalN: number[] }; timetable: { period: number; phase: number; doorsOpen: number[]; chime: number[]; doorsClose: number[]; depart: number; accel: number; vmax: number; arrive: number; brake: number } }
export interface Table { /** 从这一刻起换成这张表 */ t: number; rows: Float64Array; /** 每 4 个：开始、结束、从几、到几（1 全开） */ doors: Float64Array; /** 每 3 个：停稳、旋律响、起步 */ stops: Float64Array; why: 'plan' | 'halt' | 'go' }
export interface Motion { s: number; v: number }
const LEN = 19.7, CYCLES = 60;
/** 二分找最后一个起始时刻不晚于 t 的 */
function last(a: Float64Array, w: number, t: number) { let lo = 0, hi = a.length / w - 1; if (hi < 0 || a[0] > t) return -1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m * w] <= t) lo = m; else hi = m - 1; } return lo; }
export function motion(q: Table, t: number, o: Motion): Motion { const i = last(q.rows, 4, t); if (i < 0) { o.s = 0; o.v = 0; return o; } const j = i * 4, d = t - q.rows[j]; o.s = q.rows[j + 1] + q.rows[j + 2] * d + q.rows[j + 3] * d * d / 2; o.v = q.rows[j + 2] + q.rows[j + 3] * d; return o; }
const ease = (x: number) => x * x * (3 - 2 * x);
/** 门开了多少，0 关 1 开 */
export function door(q: Table, t: number) { const i = last(q.doors, 4, t); if (i < 0) return 0; const j = i * 4, a = q.doors[j], b = q.doors[j + 1], u = b > a ? Math.min(1, (t - a) / (b - a)) : 1; return q.doors[j + 2] + (q.doors[j + 3] - q.doors[j + 2]) * ease(u); }
/** 现在这趟或下一趟停站的下标 */
export function stop(q: Table, t: number) { let i = last(q.stops, 3, t); if (i < 0) return 0; if (t > q.stops[i * 3 + 2]) i = Math.min(i + 1, q.stops.length / 3 - 1); return i; }
/** 第 k 节在这个路程区间里才看得见，之外都藏在洞里 */
export function hide(p: Plan, k: number): [number, number] { const z = p.rail.stop + LEN / 2 + k * p.rail.pitch, S = (p.rail.portalS[0] + p.rail.portalS[1]) / 2, N = (p.rail.portalN[0] + p.rail.portalN[1]) / 2; return [z - S, z - N]; }
/** 末车藏进北洞口的路程 */
export const farEnd = (p: Plan) => hide(p, p.rail.cars - 1)[1];

class Build {
  r: number[] = []; d: number[] = []; s: number[] = [];
  constructor(private p: Plan) {}
  row(t: number, s: number, v: number, a: number) { this.r.push(t, s, v, a); }
  /** 停稳在 t：开门、旋律、关门、起步 */
  dwell(t: number) { const T = this.p.timetable; this.d.push(t + T.doorsOpen[0], t + T.doorsOpen[1], 0, 1, t + T.doorsClose[0], t + T.doorsClose[1], 1, 0); this.s.push(t, t + T.chime[0], t + T.depart); return t + T.depart; }
  /** 从 (s0, 静止) 开走，返回藏好的时刻 */
  leave(t: number, s0 = 0) { const { accel: a, vmax: v } = this.p.timetable, ta = v / a; this.row(t, s0, 0, a); this.row(t + ta, s0 + v * ta / 2, v, 0); const end = Math.max(farEnd(this.p), s0 + v * ta / 2); return t + ta + (end - s0 - v * ta / 2) / v; }
  /** 停稳时刻是 t 的进站 */
  arrive(t: number) { const { brake: b, period, arrive } = this.p.timetable, d = period - arrive, v = b * d; this.row(t - d, -v * d / 2, v, -b); this.row(t, 0, 0, 0); }
  /** 此后每个周期一趟，第一趟停稳在 t */
  cycles(t: number, n = CYCLES) { for (let i = 0; i < n; i++) { this.arrive(t); this.leave(this.dwell(t)); t += this.p.timetable.period; } }
  done(t: number, why: Table['why']): Table { return { t, rows: Float64Array.from(this.r), doors: Float64Array.from(this.d), stops: Float64Array.from(this.s), why }; }
  /** 把旧表 t 以前的部分抄过来 */
  keep(q: Table, t: number) { for (const [a, o, w] of [[q.rows, this.r, 4], [q.doors, this.d, 4], [q.stops, this.s, 3]] as const) for (let i = 0; i < a.length && a[i] <= t; i += w) for (let k = 0; k < w; k++) o.push(a[i + k]); if (this.s.length && this.s[this.s.length - 1] > t) this.s[this.s.length - 1] = Math.max(t, this.s[this.s.length - 3]) + 1e6; }
}
/** 正常的一天：base 那一刻车已停了 phase 秒 */
export function plan(p: Plan, base = 0): Table { const b = new Build(p), t0 = base - p.timetable.phase; b.row(-1e6, 0, 0, 0); b.leave(b.dwell(t0)); b.cycles(t0 + p.timetable.period); return b.done(-1e9, 'plan'); }
const M: Motion = { s: 0, v: 0 };
/** 出事或停电：从 t 起按 brake 减速停下，门停在当时的样子，之后不再有车 */
export function halt(p: Plan, q: Table, t: number, brake: number): Table {
  const b = new Build(p); b.keep(q, t); motion(q, t, M); const { s, v } = M, u = door(q, t); b.d.push(t, t, u, u); if (v > 1e-3) { b.row(t, s, v, -brake); b.row(t + v / brake, s + v * v / 2 / brake, 0, 0); } else b.row(t, s, 0, 0); return b.done(t, 'halt');
}
/** 来电了：从停下的地方接着走。在站台就重新关门发车；还没进站的慢慢开进来；已经开走的继续走 */
export function resume(p: Plan, q: Table, t: number): Table {
  const b = new Build(p), T = p.timetable; b.keep(q, t); motion(q, t, M); const s = M.s, u = door(q, t); let free: number;
  if (s < -0.05) { // 起步、滑行、制动，正好停在 0
    const d = -s, a = T.accel, k = T.brake, v = Math.min(8, Math.sqrt(2 * d * a * k / (a + k))), d1 = v * v / 2 / a, d2 = v * v / 2 / k, t1 = v / a, t2 = Math.max(0, d - d1 - d2) / v; b.row(t + 2, s, 0, a); b.row(t + 2 + t1, s + d1, v, 0); b.row(t + 2 + t1 + t2, -d2, v, -k); const at = t + 2 + t1 + t2 + v / k; b.row(at, 0, 0, 0); free = b.leave(b.dwell(at));
  } else if (s < 0.05) { b.d.push(t + 4, t + 7, u, 0); b.s.push(t, t + 1, t + 10); free = b.leave(t + 10); }
  else free = b.leave(t + 3, s);
  b.cycles(free + T.period - T.depart - 20); return b.done(t, 'go');
}
