// 自动画质。两本账分开算：显卡超时降内部分辨率（TAA 补回来，看不出）；主线程超时降"重画频率"（倒影、阴影隔更多帧画一次，见 Quality.lite），降分辨率帮不上主线程。
// 降得快、升得慢；刚升完又掉就记住，隔更久再试。倒影一直留着：摊到每帧只有一毫秒，关掉却一眼看得出。
import type { Quality } from '../core/contracts';
/** 渲染比例, 特效比例, 倒影 */
export const STEPS: [number, number, boolean][] = [[.9, .5, true], [.82, .5, true], [.75, .45, true], [.68, .42, true], [.61, .38, true], [.54, .34, true]]; // 最高档从 0.9 上采样到满分辨率：TAA 累积后和 1.0 看不出差别，省约半毫秒；?scale=1 可强制原生
const L = STEPS;
/** 某档相对最高档大约花多少显卡：阴影、后期不随分辨率变 */
const cost = (i: number) => .3 + .7 * (L[i][0] / .9) ** 2;
const OVER = 13, AIM = 11.8, UNDER = 10.4; // 毫秒，按 60 帧一帧 16.7 留余量
export class GpuTimer {
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null; private q: { q: WebGLQuery; n: string }[] = []; private pool: WebGLQuery[] = []; ms: Record<string, number> = {}; ring: Record<string, number[]> = {}; private open = false;
  constructor(private g: WebGL2RenderingContext) { this.ext = g.getExtension('EXT_disjoint_timer_query_webgl2') as never; }
  get ok() { return !!this.ext; }
  /** 最近 240 次的中位数，汇报用（平均值会被别的进程抢显卡带偏） */
  med(n: string) { const r = [...(this.ring[n] ?? [])].sort((a, b) => a - b); return r[r.length >> 1] ?? 0; }
  /** 最近六次的平均：倒影、阴影隔帧画，单看一帧会忽高忽低 */
  fast(n: string) { const r = this.ring[n]; if (!r || r.length < 6) return 0; let t = 0; for (let i = 1; i <= 6; i++) t += r[r.length - i]; return t / 6; }
  /** 测试台用：从上次清零起，每趟一共花了多少毫秒（除以帧数就是平均每帧，隔帧画的也摊匀了） */ sum: Record<string, number> = {}; private polls = 0;
  begin(n: string) { if (!this.ext || this.open || this.q.length > 60) return; const q = this.pool.pop() ?? this.g.createQuery()!; this.g.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.q.push({ q, n }); this.open = true; }
  end() { if (this.open) { this.g.endQuery(this.ext!.TIME_ELAPSED_EXT); this.open = false; } }
  /** 问“有没有断档”要和显卡进程同步往返一次，六十四回才问一回 */
  poll() { if (!this.ext || !this.q.length) return; const bad = ++this.polls % 64 === 0 && this.g.getParameter(this.ext.GPU_DISJOINT_EXT); while (this.q.length && this.g.getQueryParameter(this.q[0].q, this.g.QUERY_RESULT_AVAILABLE)) { const { q, n } = this.q.shift()!, v = this.g.getQueryParameter(q, this.g.QUERY_RESULT) / 1e6; this.pool.push(q); if (!bad) { const r = this.ring[n] ??= []; r.push(v); if (r.length > 240) r.shift(); this.sum[n] = (this.sum[n] ?? 0) + v; } if (!bad) this.ms[n] = this.ms[n] === undefined ? v : this.ms[n] * .92 + v * .08; } }
}
export class AutoQuality {
  lv: number; private lo: number; private slow = 0; private fast = 0; private wait = 0; private back = 4; private upAt = -99; private t = 0; private ema = 12; private busy = 6; private hot = 0; private cool = 0; private hold = 0; private backC = 5; private upC = -99;
  constructor(private Q: Quality) { this.lo = this.lv = Q.level === 'high' ? 0 : Q.level === 'medium' ? 2 : 4; }
  apply() { const [s, f, r] = L[this.lv]; this.Q.scale = s; this.Q.fxScale = f; this.Q.reflections = r && this.Q.level !== 'low'; }
  /** gpu 毫秒（没有计时器就传 0）；busy 主线程这一帧忙了多少毫秒；dt 真实帧间隔秒。返回分辨率是否换档 */
  tick(gpu: number, busy: number, dt: number) {
    if (dt <= 0 || dt > .25) return false; this.t += dt; const k = Math.min(1, dt * 5); this.ema += (dt * 1000 - this.ema) * k; this.busy += (Math.min(busy, 60) - this.busy) * k; this.main(dt);
    if ((this.wait -= dt) > 0) return false;
    // 有显卡计时就只看显卡；没有的话，帧慢又不是主线程忙出来的，才算显卡的
    const over = gpu ? gpu > OVER : this.ema > 18.5 && this.busy < 13, room = this.lv > this.lo && (gpu ? gpu * cost(this.lv - 1) / cost(this.lv) < UNDER : this.ema < 17.1);
    this.slow = over ? this.slow + dt : Math.max(0, this.slow - dt * 2); this.fast = room ? this.fast + dt : 0;
    if (this.slow > .25 && this.lv < L.length - 1) { if (this.t - this.upAt < 6) this.back = Math.min(this.back * 2, 60); let n = this.lv + 1; if (gpu) while (n < L.length - 1 && gpu * cost(n) / cost(this.lv) > AIM) n++; this.lv = n; return this.done(.5); } // 一步降到估计够用的那档，不一级一级试
    if (this.fast > this.back) { this.lv -= gpu && this.lv - 2 >= this.lo && gpu * cost(this.lv - 2) / cost(this.lv) < UNDER * .9 ? 2 : 1; /* 余量很大就一次升两档 */ this.upAt = this.t; return this.done(1); }
    if (this.t - this.upAt > 60) this.back = 4; return false;
  }
  private done(w: number) { this.slow = this.fast = 0; this.wait = w; this.apply(); return true; }
  /** 主线程：忙过头就把倒影、阴影的重画间隔拉长 */
  private main(dt: number) {
    if ((this.hold -= dt) > 0) return; const Q = this.Q, n = Q.lite ?? 0; this.hot = this.busy > 11.5 ? this.hot + dt : 0; this.cool = this.busy < 7.5 ? this.cool + dt : 0;
    if (this.hot > .4 && n < 2) { if (this.t - this.upC < 5) this.backC = Math.min(this.backC * 2, 60); Q.lite = n + 1; this.hot = 0; this.hold = .5; } else if (this.cool > this.backC && n > 0) { Q.lite = n - 1; this.upC = this.t; this.cool = 0; this.hold = 1; }
  }
}
