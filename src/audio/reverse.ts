// 倒流时把放过的单发声倒着放。每个倒放声都盯着自己的事件时刻：画面倒到那一刻，声音正好收完。
import type { V3 } from '../core/contracts';
import type { Engine, Voice } from './engine';

export interface Hist { t: number; name: string; vi: number; gain: number; rate: number; pos: V3; has: boolean; pr: number; done: boolean }
interface Run { v: Voice; id: number; h: Hist; /** 还剩多少秒素材 */ left: number; rate: number }
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export class Reverse {
  private runs: Run[] = []; private sp = 0; private acc = 0; /** 检验用：每个倒放声收尾时离事件时刻差多少真实秒 */ log: { name: string; err: number; cut: number }[] = [];
  constructor(private e: Engine, private hist: Hist[]) {}
  begin(now: number) { for (const h of this.hist) h.done = !(h.t <= now); this.runs.length = 0; this.sp = 0; this.acc = 0; }
  end() { this.runs.length = 0; }
  /** 倒完 g 秒游戏时间还要多少真实秒：倒流在加速，按匀加速外推 */
  private eta(g: number) { const s = this.sp, a = this.acc; return a > 0.05 ? (Math.sqrt(s * s + 2 * a * g) - s) / a : g / s; }
  update(now: number, dt: number, realDt: number) {
    const e = this.e, sp = clamp(realDt > 0 ? -dt / realDt : 1, 0.05, 6); if (this.sp > 0 && realDt > 0) this.acc += (clamp((sp - this.sp) / realDt, 0, 2.5) - this.acc) * 0.3; this.sp = sp;
    let n = 0; const ct = e.ctx.currentTime;
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const r = this.runs[i], v = r.v, g = now - r.h.t; r.left -= r.rate * realDt;
      if (v.id !== r.id || v.state !== 1) { this.log.push({ name: r.h.name, err: g > 0 ? this.eta(g) : -this.eta(-g), cut: r.left > 0.1 ? -r.left : 0 }); this.runs.splice(i, 1); continue; } // cut<0：半路被别人收掉了
      if (g <= 0) { this.log.push({ name: r.h.name, err: -this.eta(-g), cut: Math.max(0, r.left) }); if (r.left > 0.03) e.kill(v, 0.04); this.runs.splice(i, 1); continue; }
      const T = this.eta(g); n++; if (T < 0.05 || !v.src) continue; const want = r.left / T;
      if (want > 4) { e.kill(v, 0.03); this.runs.splice(i, 1); this.launch(r.h, T, 2.2, 0.03); continue; } // 追不上就跳到更靠后的地方
      r.rate = clamp(want, 0.5, 4); const p = v.src.playbackRate; p.cancelScheduledValues(ct); p.setValueAtTime(r.rate, ct);
    }
    const nom = clamp(Math.pow(sp, 0.55), 0.6, 2.2); let made = false, fresh = 0;
    for (const h of this.hist) {
      if (fresh >= 3) break; if (h.done) continue; const g = now - h.t; if (g <= 0) { h.done = true; continue; } if (h.pr < 3 || n >= (h.pr >= 8 ? e.cap - 2 : h.pr < 7 ? e.cap * 0.4 : e.cap * 0.65)) continue;
      const T = this.eta(g), seg = Math.min(e.bank.info[h.name].v[h.vi].d, e.bank.seg(h.name)), rr = h.rate * nom; if (T > seg / rr) continue; if (T < 0.08) { h.done = true; continue; }
      if (!e.bank.hasRev(h.name, h.vi)) { if (!made) { made = true; e.bank.prep(h.name, h.vi); } continue; } // 没备好的每帧最多现做一个
      h.done = true; if (this.launch(h, T, rr, 0.25)) { n++; fresh++; } // 每帧最多起 3 个，晚一帧的靠变速追上
    }
  }
  private launch(h: Hist, T: number, rate: number, fade: number) {
    const seg = Math.min(this.e.bank.info[h.name].v[h.vi].d, this.e.bank.seg(h.name)), left = Math.min(seg, T * rate);
    const v = this.e.start(h.name, { pos: h.has ? h.pos : undefined, gain: h.gain * 0.8, rate, reverse: true, variant: h.vi, left, fadeIn: Math.min(fade, T / 3) }); if (!v) return false; this.runs.push({ v, id: v.id, h, left, rate }); return true;
  }
}
