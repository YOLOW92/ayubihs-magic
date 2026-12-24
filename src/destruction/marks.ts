// 伤痕：焦黑、霜、积灰、余热。每条记"哪块、从多少到多少、几时开始"，值是 now 的函数，所以倒流自动退回去
import type { DamageQuery } from '../core/contracts';
import { HIDDEN, K, M, REST } from './defs';
import { distObb } from './sim/math';
import type { View } from './view';

const RISE = 0.7, COOL = 6, P = new Float64Array(7);
/** 一类持续时间相同的变化，按开始时刻排好 */
class Track {
  t: number[] = []; p: number[] = []; a: number[] = []; b: number[] = []; lo = 0;
  constructor(private v: View, private dur: number, private shape: (x: number) => number) {}
  add(t: number, part: number, ch: number, to: number) { const from = this.v.scar[part * 4 + ch]; if (to <= from + 0.02 && ch !== 3) return; this.t.push(t); this.p.push(part * 4 + ch); this.a.push(from); this.b.push(to); }
  at(now: number) {
    while (this.lo > 0 && this.t[this.lo - 1] + this.dur > now) this.lo--;
    for (let i = this.t.length - 1; i >= 0 && this.t[i] > now; i--) { const k = this.p[i]; this.v.setScar(k >> 2, k & 3, this.a[i]); this.t.pop(); this.p.pop(); this.a.pop(); this.b.pop(); } if (this.lo > this.t.length) this.lo = this.t.length;
    for (let i = this.lo; i < this.t.length; i++) { const k = this.p[i], x = Math.min(1, (now - this.t[i]) / this.dur), f = this.shape(x); this.v.setScar(k >> 2, k & 3, this.a[i] + (this.b[i] - this.a[i]) * f); }
    while (this.lo < this.t.length && this.t[this.lo] + this.dur <= now) this.lo++;
  }
  /** 太老的不会再倒回去了 */
  trim(before: number) { let n = 0; while (n < this.lo && this.t[n] + this.dur < before) n++; if (n > 512) { this.t.splice(0, n); this.p.splice(0, n); this.a.splice(0, n); this.b.splice(0, n); this.lo -= n; } }
  clear() { this.t.length = this.p.length = this.a.length = this.b.length = this.lo = 0; }
}
const hash = (p: number, k: number) => { const x = Math.sin(p * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

export class Marks {
  private grow: Track; private heat: Track; private n = 0;
  constructor(private v: View) { this.grow = new Track(v, RISE, x => 1 - (1 - x) ** 2); this.heat = new Track(v, COOL, x => (x < 0.02 ? x / 0.02 : Math.exp(-(x - 0.02) * 4.5) * (1 - x))); }
  at(now: number) { this.grow.at(now); this.heat.at(now); if (++this.n % 600 === 0) { this.grow.trim(now - 100); this.heat.trim(now - 100); } }
  clear() { this.grow.clear(); this.heat.clear(); }
  /** 从楼上掉下来的件：混凝土、砖、瓷砖裹一层灰，别的少一点 */
  fell(p: number, t: number) { const m = this.v.mat[p], k = m === M.concrete || m === M.brick || m === M.tile ? 0.35 + 0.5 * hash(p, 1) : m === M.car ? 0 : 0.2 + 0.45 * hash(p, 2); if (k > 0 && this.v.kind[p] !== K.glass) this.grow.add(t, p, 2, k); }
  hit(q: DamageQuery, now: number) {
    const fire = q.kind === 'blast' || q.kind === 'heat', frost = q.kind === 'frost'; if ((!fire && !frost) || q.amount < 0.6 || q.radius < 1.5) return; const v = this.v, R = q.radius, a = q.pos, e = q.shape === 'capsule' && q.to ? q.to : a, u = [e[0] - a[0], e[1] - a[1], e[2] - a[2]], uu = u[0] ** 2 + u[1] ** 2 + u[2] ** 2, k = Math.min(1, 0.35 + q.amount * 0.3);
    const one = (p: number) => {
      const t = uu ? Math.max(0, Math.min(1, ((P[0] - a[0]) * u[0] + (P[1] - a[1]) * u[1] + (P[2] - a[2]) * u[2]) / uu)) : 0, d = distObb(P, 0, v.half, p * 3, a[0] + u[0] * t, a[1] + u[1] * t, a[2] + u[2] * t); if (d >= R) return; const f = 1 - d / R, j = 0.75 + 0.5 * hash(p, 3);
      if (frost) this.grow.add(now, p, 1, Math.min(1, f * 1.7 * k * j)); else { this.grow.add(now, p, 0, Math.min(0.95, f * f * 1.7 * k * j)); if (f > 0.35 && v.kind[p] !== K.glass) this.heat.add(now, p, 3, Math.min(0.55, (f - 0.35) * 1.1 * k * j)); }
    };
    const lo = [0, 1, 2].map(i => Math.min(a[i], e[i]) - R), hi = [0, 1, 2].map(i => Math.max(a[i], e[i]) + R);
    for (const n of v.insts) { if (!n || n.min[0] > hi[0] || n.max[0] < lo[0] || n.min[1] > hi[1] || n.max[1] < lo[1] || n.min[2] > hi[2] || n.max[2] < lo[2]) continue;
      for (let p = n.base; p < n.base + n.nP; p++) { const o = v.owner[p]; if (o === REST) { const i = p * 6; if (v.aabb[i] > hi[0] || v.aabb[i + 3] < lo[0] || v.aabb[i + 1] > hi[1] || v.aabb[i + 4] < lo[1] || v.aabb[i + 2] > hi[2] || v.aabb[i + 5] < lo[2]) continue; for (let k = 0; k < 7; k++) P[k] = v.rest[p * 7 + k]; one(p); }
        // 这一下可能把它打碎：还没露面的碎块先按原位上色
        if (o === REST || o === HIDDEN) for (let c = v.chunk0[p]; c < v.chunk0[p] + v.chunkN[p]; c++) if (v.owner[c] === REST || o === REST) { for (let k = 0; k < 7; k++) P[k] = v.rest[c * 7 + k]; one(c); } } }
    for (const b of v.live) { const j = b * 8, r = v.rad[b] + R; if ((v.now[j] - a[0]) ** 2 + (v.now[j + 1] - a[1]) ** 2 + (v.now[j + 2] - a[2]) ** 2 > (r + Math.sqrt(uu)) ** 2) continue; for (const p of v.parts[b]!) { v.partPose(p, P); one(p); } }
  }
}
