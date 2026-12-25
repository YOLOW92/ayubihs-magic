// 伤痕。没离开原位的件：只记"挨过哪几下"，深浅在着色器里按离中心的距离算（skin.ts），所以跨构件连续、有渐变。
// 已经挪过地方的件：每件一个数。积灰也是每件一个数。全是 now 的函数，倒流自动退回去
import type { DamageQuery } from '../core/contracts';
import { HIDDEN, K, M, REST } from './defs';
import { distObb } from './sim/math';
import { HITS, hitData, hitTex } from './skin';
import type { View } from './view';

const RISE = 0.7, COOL = 6, P = new Float64Array(7);
/** 一类持续时间相同的变化，按开始时刻排好 */
class Track {
  t: number[] = []; p: number[] = []; a: number[] = []; b: number[] = []; lo = 0; /** 正往多深去、到几时：同一处连着挨打（龙卷、寒潮每帧一下）不重复记 */ private goal = new Map<number, number>(); private busy = new Map<number, number>();
  constructor(private v: View, private dur: number, private shape: (x: number) => number) {}
  add(t: number, part: number, ch: number, to: number) { const from = this.v.scar[part * 4 + ch]; if (to <= from + 0.02 && ch !== 3) return; const k = part * 4 + ch, g = this.goal.get(k); if (g !== undefined && g >= to - 0.03 && t < this.busy.get(k)!) return; this.goal.set(k, to); this.busy.set(k, t + this.dur * (ch === 3 ? 0.15 : 1)); this.t.push(t); this.p.push(part * 4 + ch); this.a.push(from); this.b.push(to); }
  at(now: number) {
    while (this.lo > 0 && this.t[this.lo - 1] + this.dur > now) this.lo--;
    for (let i = this.t.length - 1; i >= 0 && this.t[i] > now; i--) { const k = this.p[i]; this.v.setScar(k >> 2, k & 3, this.a[i]); this.goal.delete(k); this.t.pop(); this.p.pop(); this.a.pop(); this.b.pop(); } if (this.lo > this.t.length) this.lo = this.t.length;
    for (let i = this.lo; i < this.t.length; i++) { const k = this.p[i], x = Math.min(1, (now - this.t[i]) / this.dur), f = this.shape(x); this.v.setScar(k >> 2, k & 3, this.a[i] + (this.b[i] - this.a[i]) * f); }
    while (this.lo < this.t.length && this.t[this.lo] + this.dur <= now) this.lo++;
  }
  /** 太老的不会再倒回去了 */
  trim(before: number) { let n = 0; while (n < this.lo && this.t[n] + this.dur < before) n++; if (n > 512) { this.t.splice(0, n); this.p.splice(0, n); this.a.splice(0, n); this.b.splice(0, n); this.lo -= n; } if (this.goal.size > 4000) { this.goal.clear(); this.busy.clear(); } }
  clear() { this.t.length = this.p.length = this.a.length = this.b.length = this.lo = 0; this.goal.clear(); this.busy.clear(); }
}
const hash = (p: number, k: number) => { const x = Math.sin(p * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

interface Recent { id: number; frost: boolean; a: number[]; e: number[]; R: number; k: number; t: number; last: number; /** 登记过的半径 */ done: number }
export class Marks {
  private grow: Track; private heat: Track; private settle: Track; private n = 0;
  /** 挨打记录：时刻、哪块、放在第几格、原来那格是什么 */ private ht: number[] = []; private hp: number[] = []; private next = 0;
  constructor(private v: View) { this.grow = new Track(v, RISE, x => 1 - (1 - x) ** 2); this.heat = new Track(v, COOL, x => (x < 0.02 ? x / 0.02 : Math.exp(-(x - 0.02) * 4.5) * (1 - x))); this.settle = new Track(v, 7, x => x * x * (3 - 2 * x)); }
  at(now: number) {
    this.grow.at(now); this.heat.at(now); this.settle.at(now); if (++this.n % 600 === 0) { this.grow.trim(now - 100); this.heat.trim(now - 100); this.settle.trim(now - 100); let k = 0; while (k < this.ht.length && this.ht[k] < now - 100) k++; if (k > 512) { this.ht.splice(0, k); this.hp.splice(0, k * 2); } }
    while (this.ht.length && this.ht[this.ht.length - 1] > now) { this.ht.pop(); const old = this.hp.pop()!, at = this.hp.pop()!; this.v.setHit(at >> 2, at & 3, old); }
  }
  clear() { this.grow.clear(); this.heat.clear(); this.settle.clear(); this.ht.length = this.hp.length = this.recent.length = 0; }
  /** 从楼上掉下来的件：混凝土、砖、瓷砖裹一层灰，别的少一点 */
  fell(p: number, t: number) { const m = this.v.mat[p], k = m === M.concrete || m === M.brick || m === M.tile ? 0.3 + 0.45 * hash(p, 1) : m === M.car ? 0 : 0.2 + 0.5 * hash(p, 2); if (k > 0 && this.v.kind[p] !== K.glass) this.grow.add(t, p, 2, k); }
  /** 楼塌了：附近的车和街道物件慢慢落一层灰，越远越薄 */
  ash(x: number, z: number, now: number, r: number) {
    for (const n of this.v.insts) { if (!n || n.nP > 200) continue; const d = Math.hypot((n.min[0] + n.max[0]) / 2 - x, (n.min[2] + n.max[2]) / 2 - z) / r; if (d >= 1) continue; const k = 0.62 * (1 - d) ** 0.8; for (let p = n.base; p < n.base + n.nP; p++) if (this.v.owner[p] !== HIDDEN) this.settle.add(now, p, 2, k * (0.8 + 0.3 * hash(p, 5))); }
  }
  private recent: Recent[] = [];
  private log(now: number, p: number, id: number) { const H = this.v.hits, i = p * 4; if (H[i] === id || H[i + 1] === id || H[i + 2] === id || H[i + 3] === id) return; let k = 0; while (k < 4 && H[i + k] >= 0) k++; if (k === 4) k = Math.floor(hash(p, id) * 4); this.ht.push(now); this.hp.push(i + k, H[i + k]); this.v.setHit(p, k, id); }
  hit(q: DamageQuery, now: number) {
    const fire = q.kind === 'blast' || q.kind === 'heat', frost = q.kind === 'frost'; if ((!fire && !frost) || q.amount < 0.6 || q.radius < 1.5) return; const v = this.v, R = q.radius, a = q.pos, e = q.shape === 'capsule' && q.to ? q.to : a, u = [e[0] - a[0], e[1] - a[1], e[2] - a[2]], uu = u[0] ** 2 + u[1] ** 2 + u[2] ** 2, k = Math.min(1, 0.35 + q.amount * 0.3);
    // 圈越推越大、或者中心在慢慢挪：并进刚才那一下，只把半径撑大。不然一秒 60 下，512 个位子几秒就转完，先前的焦痕全乱
    let id = -1; const L = this.recent; while (L.length && (L[L.length - 1].t > now || L.length > 24)) L[L.length - 1].t > now ? L.pop() : L.shift(); let old: Recent | undefined; for (let i = L.length - 1; i >= 0 && !old; i--) { const o = L[i]; if (o.frost === frost && now - o.last < 0.6 && Math.hypot(o.a[0] - a[0], o.a[1] - a[1], o.a[2] - a[2]) < 0.3 * R && Math.hypot(o.e[0] - e[0], o.e[1] - e[1], o.e[2] - e[2]) < 0.3 * R) old = o; }
    if (old) { id = old.id; old.last = now; if (R > old.R) { old.R = R; hitData[id * 4 + 3] = R; hitTex.needsUpdate = true; } if (k > old.k) { old.k = k; hitData[(HITS + id) * 4 + 3] = k; hitTex.needsUpdate = true; } if (R < old.done * 1.12) return; old.done = R; }
    const reg = () => { if (id < 0) { L.push({ id: this.next % HITS, frost, a: [...a], e: [...e], R, k, t: now, last: now, done: R }); id = this.next++ % HITS; hitData.set([a[0], a[1], a[2], R], id * 4); hitData.set([e[0], e[1], e[2], k], (HITS + id) * 4); hitData.set([now, frost ? 1 : 0, hash(id, 7), frost && q.amount > 1.6 ? 2.4 : 0 /* 冰封碎城：霜爬得快 */], (HITS * 2 + id) * 4); hitTex.needsUpdate = true; } return id; };
    const far = (p: number) => { const t = uu ? Math.max(0, Math.min(1, ((P[0] - a[0]) * u[0] + (P[1] - a[1]) * u[1] + (P[2] - a[2]) * u[2]) / uu)) : 0; return distObb(P, 0, v.half, p * 3, a[0] + u[0] * t, a[1] + u[1] * t, a[2] + u[2] * t); };
    const one = (p: number) => { const d = far(p); if (d >= R) return; const f = 1 - d / R, j = 0.75 + 0.5 * hash(p, 3); if (frost) this.grow.add(now, p, 1, Math.min(1, f * 1.7 * k * j)); else { this.grow.add(now, p, 0, Math.min(0.62, f * f * 1.4 * k * j)); if (f > 0.45 && v.kind[p] !== K.glass) this.heat.add(now, p, 3, Math.min(0.4, (f - 0.45) * 0.9 * k * j)); } };
    /** 原位的：连还没露面的碎块一起记，这一下可能就把它打碎 */
    const still = (p: number) => { for (let c = 0; c < 7; c++) P[c] = v.rest[p * 7 + c]; if (far(p) < R * 1.25) { const h = reg(); this.log(now, p, h); for (let c = v.chunk0[p]; c < v.chunk0[p] + v.chunkN[p]; c++) this.log(now, c, h); } };
    const lo = [0, 1, 2].map(i => Math.min(a[i], e[i]) - R * 1.25), hi = [0, 1, 2].map(i => Math.max(a[i], e[i]) + R * 1.25), near = (i: number) => v.aabb[i] < hi[0] && v.aabb[i + 3] > lo[0] && v.aabb[i + 1] < hi[1] && v.aabb[i + 4] > lo[1] && v.aabb[i + 2] < hi[2] && v.aabb[i + 5] > lo[2];
    for (const n of v.insts) { if (!n || n.min[0] > hi[0] || n.max[0] < lo[0] || n.min[1] > hi[1] || n.max[1] < lo[1] || n.min[2] > hi[2] || n.max[2] < lo[2]) continue;
      for (let p = n.base; p < n.base + n.nP; p++) { if (v.owner[p] === REST) { if (near(p * 6)) still(p); } else if (v.owner[p] === HIDDEN) for (let c = v.chunk0[p]; c < v.chunk0[p] + v.chunkN[p]; c++) if (v.owner[c] === REST && near(c * 6)) { for (let x = 0; x < 7; x++) P[x] = v.rest[c * 7 + x]; if (far(c) < R * 1.25) this.log(now, c, reg()); } } }
    for (const b of v.live) { const j = b * 3, r = v.rad[b] + R; if ((v.cen[j] - a[0]) ** 2 + (v.cen[j + 1] - a[1]) ** 2 + (v.cen[j + 2] - a[2]) ** 2 > (r + Math.sqrt(uu)) ** 2) continue; for (const p of v.parts[b]!) { v.partPose(p, P); const i = p * 7, R0 = v.rest; if (Math.abs(P[0] - R0[i]) + Math.abs(P[1] - R0[i + 1]) + Math.abs(P[2] - R0[i + 2]) < 0.03 && Math.abs(P[3] * R0[i + 3] + P[4] * R0[i + 4] + P[5] * R0[i + 5] + P[6] * R0[i + 6]) > 0.9998) still(p); else one(p); } }
  }
}
