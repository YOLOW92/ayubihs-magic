// 自动画质：优先用显卡计时器，没有就看帧间隔。升降有迟滞；升完又掉就记住，隔更久再试。
import type { Quality } from '../core/contracts';
const L: [number, number, boolean, boolean][] = [[.9, .5, true, true], [.82, .5, true, true], [.76, .45, true, true], [.7, .4, true, true], [.65, .35, true, false], [.6, .33, false, false]]; // 渲染比例, 特效比例, 反射, 遮蔽。最高档从 0.9 上采样到满分辨率：TAA 累积后和 1.0 看不出差别，省约半毫秒；?scale=1 可强制原生
export class GpuTimer {
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null; private q: { q: WebGLQuery; n: string }[] = []; private pool: WebGLQuery[] = []; ms: Record<string, number> = {}; ring: Record<string, number[]> = {}; private open = false;
  constructor(private g: WebGL2RenderingContext) { this.ext = g.getExtension('EXT_disjoint_timer_query_webgl2') as never; }
  get ok() { return !!this.ext; }
  /** 最近 240 次的中位数，汇报用（平均值会被别的进程抢显卡带偏） */
  med(n: string) { const r = [...(this.ring[n] ?? [])].sort((a, b) => a - b); return r[r.length >> 1] ?? 0; }
  begin(n: string) { if (!this.ext || this.open || this.q.length > 60) return; const q = this.pool.pop() ?? this.g.createQuery()!; this.g.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.q.push({ q, n }); this.open = true; }
  end() { if (this.open) { this.g.endQuery(this.ext!.TIME_ELAPSED_EXT); this.open = false; } }
  poll() { if (!this.ext) return; const bad = this.g.getParameter(this.ext.GPU_DISJOINT_EXT); while (this.q.length && this.g.getQueryParameter(this.q[0].q, this.g.QUERY_RESULT_AVAILABLE)) { const { q, n } = this.q.shift()!, v = this.g.getQueryParameter(q, this.g.QUERY_RESULT) / 1e6; this.pool.push(q); if (!bad) { const r = this.ring[n] ??= []; r.push(v); if (r.length > 240) r.shift(); } if (!bad) this.ms[n] = this.ms[n] === undefined ? v : this.ms[n] * .92 + v * .08; } }
}
export class AutoQuality {
  lv: number; private slow = 0; private fast = 0; private wait = 0; private backoff = 4; private lastUp = -99; private t = 0; private ema = 12;
  constructor(private Q: Quality) { this.lv = Q.level === 'high' ? 0 : Q.level === 'medium' ? 2 : 4; }
  apply() { const [s, f, r, a] = L[this.lv]; this.Q.scale = s; this.Q.fxScale = f; this.Q.reflections = r; this.Q.ao = a; }
  /** gpu 毫秒（没有就传 0）；dt 真实帧间隔秒。返回是否换档 */
  tick(gpu: number, dt: number) {
    if (dt <= 0 || dt > .25) return false; this.t += dt; this.ema += (dt * 1000 - this.ema) * .05; if ((this.wait -= dt) > 0) return false;
    // 有显卡计时就只看显卡：主线程慢的时候降画质没有用，只会白白关掉反射和遮蔽
    const over = gpu ? gpu > 13 : this.ema > 18.2, under = gpu ? gpu < 8.2 : this.ema < 17.1; this.slow = over ? this.slow + dt : Math.max(0, this.slow - dt * 2); this.fast = under ? this.fast + dt : 0;
    if (this.slow > .7 && this.lv < L.length - 1) { if (this.t - this.lastUp < 6) this.backoff = Math.min(this.backoff * 2, 90); this.lv++; this.slow = this.fast = 0; this.wait = 1; this.apply(); return true; }
    if (this.fast > this.backoff && this.lv > 0) { this.lv--; this.lastUp = this.t; this.slow = this.fast = 0; this.wait = 1; this.apply(); return true; }
    return false;
  }
}
