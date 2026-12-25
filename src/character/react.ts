// 爆炸气浪和旋风：按游戏时间 now 记出生时刻，倒流时倒着吹回去；松开倒流，晚于现在的全部作废。
import type { Ctx, V3 } from '../core/contracts';
import { clamp, smooth, wrap, type F32 } from './qmath';
interface Blast { x: number; y: number; z: number; birth: number; s: number; done: boolean }
interface Wind { id: string; pos: V3; birth: number; end: number; strong: number }
/** 近处爆炸要身体做出的反应。k 0..1 强度，near=护头踉跄，否则只侧身眯眼 */
export interface Reaction { k: number; near: boolean; x: number; z: number; /** 爆炸强度、到胸口的距离（米） */ s: number; d: number }
export class React {
  private blasts: Blast[] = []; private winds: Wind[] = []; private queue: Reaction = { k: 0, near: false, x: 0, z: 0, s: 0, d: 0 };
  /** 当前位置的持续风强（米/秒量级），雨衣和上身用 */
  windy = 0;
  constructor(private ctx: Ctx, private at: { x: number; y: number; z: number }) {
    const b = ctx.bus, T = ctx.time;
    b.on('explosion', e => { if (T.rewinding) return; const d = Math.hypot(e.pos[0] - at.x, e.pos[1] - at.y - 1, e.pos[2] - at.z); if (d > 90) return; if (this.blasts.length > 23) this.blasts.shift(); this.blasts.push({ x: e.pos[0], y: e.pos[1], z: e.pos[2], birth: T.now + d / 340, s: e.strength, done: false }); });
    b.on('spell', e => { if (T.rewinding || (e.id !== 'wind' && e.id !== 'firestorm')) return; const w = this.winds.find(q => q.id === e.id && q.end === Infinity); if (e.phase === 'end') { if (w) w.end = T.now; } else if (w) { w.pos = e.pos; if (e.phase === 'release' && w.strong === Infinity) w.strong = T.now; } else { if (this.winds.length > 5) this.winds.shift(); this.winds.push({ id: e.id, pos: e.pos, birth: T.now, strong: e.phase === 'release' ? T.now : Infinity, end: Infinity }); } });
    b.on('rewind', e => { if (e.active) return; this.trim(); }); b.on('reset', () => { this.blasts.length = this.winds.length = 0; this.queue.k = 0; });
  }
  private trim() { const n = this.ctx.time.now; this.blasts = this.blasts.filter(b => b.birth <= n); this.winds = this.winds.filter(w => w.birth <= n); for (const w of this.winds) if (w.end !== Infinity && w.end > n) w.end = n; }
  /** 预热用：当面放一股假气浪，让布和上身先走一遍这条路；不出事件，用完拿掉 */
  sham(on: boolean) { this.blasts.length = 0; if (on) this.blasts.push({ x: this.at.x + 1.2, y: this.at.y + .8, z: this.at.z + .5, birth: this.ctx.time.now - .04, s: 1, done: true }); }
  /** 某点的瞬时气流 */
  gust = Object.assign((x: number, y: number, z: number, o: F32) => { const g = this.g; g[0] = x; g[1] = y; g[2] = z; this.flow(g, 0, o); }, { /** 坐标在数组 p 的第 i 个数起，不装箱 */ at: (p: F32, i: number, o: F32) => this.flow(p, i, o) });
  private g = new Float64Array(3);
  private flow(p: ArrayLike<number>, i: number, o: F32) {
    const x = p[i], y = p[i + 1], z = p[i + 2]; const now = this.ctx.time.now; o[0] = o[1] = o[2] = 0;
    for (const b of this.blasts) { const a = now - b.birth; if (a < 0 || a > 1.4) continue; const dx = x - b.x, dy = y - b.y, dz = z - b.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + .5, m = b.s * 46 / (1 + (d / 9) ** 2) * (Math.exp(-a * 5.5) - .30 * Math.exp(-((a - .52) ** 2) * 22)) / d; o[0] += dx * m; o[1] += (dy * .6 + d * .25) * m; o[2] += dz * m; } // 先推，再往回吸一口
    for (const w of this.winds) { if (now < w.birth || now > w.end + .8) continue; const s = (now >= w.strong ? 1 : .4) * smooth(-.05, .5, now - w.birth) * (now > w.end ? 1 - (now - w.end) / .8 : 1), dx = x - w.pos[0], dz = z - w.pos[2], d = Math.sqrt(dx * dx + dz * dz) + .5, m = s * 11 * smooth(35, 6.6, d) / d; o[0] += (-dz - dx * .35) * m; o[1] += 2.2 * m * d / 11; o[2] += (dx - dz * .35) * m; }
  }
  /** 每步调一次。返回这一步新到达的气浪反应（没有就 null），对象复用 */
  take(): Reaction | null {
    const now = this.ctx.time.now, { at, queue: q } = this; let hit = false;
    { let m = 0; for (const w of this.winds) if (now >= w.birth && now <= w.end) m = Math.max(m, (now >= w.strong ? 11 : 4.4) * smooth(35, 6.6, Math.hypot(at.x - w.pos[0], at.z - w.pos[2]))); this.windy += (m - this.windy) * .08; }
    if (this.ctx.time.rewinding) return null;
    for (const b of this.blasts) { if (b.done || now < b.birth + .02) continue; b.done = true; const dx = at.x - b.x, dz = at.z - b.z, d = Math.hypot(dx, at.y + 1 - b.y, dz), r = 8 * Math.cbrt(Math.max(b.s, .05)); if (d > r * 2.5) continue; const near = d < r, k = near ? clamp(1.15 - d / r * .7, .45, 1) : (1 - (d - r) / (r * 1.5)) * .6, l = Math.hypot(dx, dz) || 1; if (hit && k < q.k) continue; q.k = k; q.near = near; q.x = dx / l; q.z = dz / l; q.s = b.s; q.d = d; hit = true; }
    while (this.blasts.length && now - this.blasts[0].birth > 70) this.blasts.shift(); return hit ? q : null;
  }
}
/** 物体在身体的哪一侧，弧度，正 = 左（逆时针） */
export const side = (x: number, z: number, heading: number) => wrap(Math.atan2(x, z) - heading);
