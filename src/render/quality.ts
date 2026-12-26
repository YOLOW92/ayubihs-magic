// 自动画质。两本账分开算：显卡超时降内部分辨率（TAA 补回来，看不出）；主线程超时降"重画频率"（倒影、阴影隔更多帧画一次，见 Quality.lite），降分辨率帮不上主线程。
// 降得快、升得慢；刚升完又掉就记住，隔更久再试；余量超过四成就一秒升回去。被别的进程抢核时不降分辨率。倒影一直留着：摊到每帧只有一毫秒，关掉却一眼看得出。
import type { Quality } from '../core/contracts';
/** 渲染比例, 特效比例, 倒影 */
/** 极高：先按一倍半渲染再缩下来，特效画到屏幕原生精度。横向最多画到 MAXW，4K 屏自动少超一点 */
export const ULTRA: [number, number] = [1.5, .67], MAXW = 5120;
export const STEPS: [number, number, boolean][] = [[1, .5, true], [.9, .5, true], [.82, .5, true], [.75, .45, true], [.68, .42, true], [.61, .38, true], [.54, .34, true]]; // 比例是对屏幕真实像素说的（见 index.ts 的 fit）。显卡有余量就按原生画，不够才一档档降
const L = STEPS;
/** 某档相对最高档大约花多少显卡：阴影、后期不随分辨率变 */
const cost = (i: number) => .3 + .7 * (L[i][0] / .9) ** 2;
const NINE = new Float64Array(9), SOFT = 4; // 平时最低降到第 4 档（0.68），再往下要连着超时两秒
const OVER = 13, AIM = 11.8, UNDER = 10.4; // 毫秒，按 60 帧一帧 16.7 留余量
export class GpuTimer {
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null; private q: { q: WebGLQuery; n: string }[] = []; private pool: WebGLQuery[] = []; ms: Record<string, number> = {}; ring: Record<string, number[]> = {}; private open = false;
  constructor(private g: WebGL2RenderingContext) { this.ext = g.getExtension('EXT_disjoint_timer_query_webgl2') as never; }
  get ok() { return !!this.ext; }
  /** 最近 240 次的中位数，汇报用（平均值会被别的进程抢显卡带偏） */
  med(n: string) { const r = [...(this.ring[n] ?? [])].sort((a, b) => a - b); return r[r.length >> 1] ?? 0; }
  /** 最近九次里第四小的（三帧量一次，约半秒）：别的进程抢走显卡进程时单帧能虚高几倍，平均值会被它骗去降画质；真超时则每次都高 */
  fast(n: string) { const r = this.ring[n]; if (!r || r.length < 9) return 0; const k = NINE; for (let i = 0; i < 9; i++) { const v = r[r.length - 1 - i]; let j = i; while (j > 0 && k[j - 1] > v) { k[j] = k[j - 1]; j--; } k[j] = v; } return k[3]; }
  /** 测试台用：从上次清零起，每趟一共花了多少毫秒（除以帧数就是平均每帧，隔帧画的也摊匀了） */ sum: Record<string, number> = {}; private polls = 0;
  begin(n: string) { if (!this.ext || this.open || this.q.length > 60) return; const q = this.pool.pop() ?? this.g.createQuery()!; this.g.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.q.push({ q, n }); this.open = true; }
  end() { if (this.open) { this.g.endQuery(this.ext!.TIME_ELAPSED_EXT); this.open = false; } }
  /** 问“有没有断档”要和显卡进程同步往返一次，六十四回才问一回 */
  poll() { if (!this.ext || !this.q.length) return; const bad = ++this.polls % 64 === 0 && this.g.getParameter(this.ext.GPU_DISJOINT_EXT); while (this.q.length && this.g.getQueryParameter(this.q[0].q, this.g.QUERY_RESULT_AVAILABLE)) { const { q, n } = this.q.shift()!, v = this.g.getQueryParameter(q, this.g.QUERY_RESULT) / 1e6; this.pool.push(q); if (!bad) { const r = this.ring[n] ??= []; r.push(v); if (r.length > 240) r.shift(); this.sum[n] = (this.sum[n] ?? 0) + v; } if (!bad) this.ms[n] = this.ms[n] === undefined ? v : this.ms[n] * .92 + v * .08; } }
}
export class AutoQuality {
  lv: number; private lo: number; private slow = 0; private fast = 0; private wait = 0; private back = 4; private upAt = -99; private t = 0; private ema = 12; private busy = 6; private hot = 0; private cool = 0; private hold = 0; private backC = 4; private upC = -99; private fight = 0; private quick = 1;
  constructor(private Q: Quality) { this.lo = this.lv = Q.level === 'high' ? 0 : Q.level === 'medium' ? 3 : 5; }
  apply() { if (this.Q.ultra) { [this.Q.scale, this.Q.fxScale] = ULTRA; this.Q.reflections = true; return; } const [s, f, r] = L[this.lv]; this.Q.scale = s; this.Q.fxScale = f; this.Q.reflections = r && this.Q.level !== 'low'; }
  /** gpu 毫秒（没有计时器就传 0）；busy 主线程这一帧忙了多少毫秒；dt 真实帧间隔秒。返回分辨率是否换档 */
  tick(gpu: number, busy: number, dt: number) {
    if (dt <= 0 || dt > .25) return false; this.t += dt; const k = Math.min(1, dt * 5); this.ema += (dt * 1000 - this.ema) * k; this.busy += (Math.min(busy, 60) - this.busy) * k; this.main(dt);
    if ((this.wait -= dt) > 0) return false;
    // 主线程和帧间隔同时超时：处理器被抢走了，显卡计时里混着等命令的时间，降分辨率帮不上。连着三秒都这样才当真
    const grab = this.busy > 13 && this.ema > 20; this.fight = grab && gpu > OVER ? this.fight + dt : 0;
    // 有显卡计时就只看显卡；没有的话，帧慢又不是主线程忙出来的，才算显卡的
    const over = gpu ? gpu > OVER && (!grab || this.fight > 3) : this.ema > 18.5 && this.busy < 13, up = (n: number) => gpu * cost(this.lv - n) / cost(this.lv), room = this.lv > this.lo && (gpu ? up(1) < UNDER : this.ema < 17.1), big = gpu > 0 && room && up(1) < OVER * .6;
    this.slow = over ? this.slow + dt : Math.max(0, this.slow - dt * 2); this.fast = room ? this.fast + dt : 0;
    if (this.slow > (this.lv >= SOFT ? 2 : .25) && this.lv < L.length - 1) { // 一步降到估计够用的那档，但一次最多两档
      if (this.t - this.upAt < 6) { this.back = Math.min(this.back * 2, 30); this.quick = Math.min(this.quick * 2, 8); } let n = this.lv + 1; const end = Math.min(this.lv + 2, this.lv < SOFT ? SOFT : L.length - 1); if (gpu) while (n < end && gpu * cost(n) / cost(this.lv) > AIM) n++; this.lv = n; return this.done(.5); }
    if (this.fast > (big ? this.quick : this.back)) { this.lv -= gpu && this.lv - 2 >= this.lo && up(2) < UNDER * .9 ? 2 : 1; /* 余量很大就一秒升回去，一次两档 */ this.upAt = this.t; return this.done(.6); }
    if (this.t - this.upAt > 20) { this.back = 4; this.quick = 1; } return false;
  }
  private done(w: number) { this.slow = this.fast = 0; this.wait = w; this.apply(); return true; }
  /** 主线程：忙过头就把倒影、阴影的重画间隔拉长。进游戏头三秒脚本还在热身，不算 */
  private main(dt: number) {
    if ((this.hold -= dt) > 0 || this.t < 3) return; const Q = this.Q, n = Q.lite ?? 0; this.hot = this.busy > 11.5 ? this.hot + dt : 0; this.cool = this.busy < 7.5 ? this.cool + dt : 0;
    if (this.hot > .6 && n < 2) { if (this.t - this.upC < 5) this.backC = Math.min(this.backC * 2, 20); Q.lite = n + 1; this.hot = 0; this.hold = .5; } else if (this.cool > (this.busy < 5 ? 1.5 : this.backC) && n > 0) { Q.lite = n - 1; this.upC = this.t; this.cool = 0; this.hold = .6; }
    if (this.t - this.upC > 30) this.backC = 4;
  }
}
