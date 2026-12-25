// 楼层破坏（fx2=1）主线程这边的总口：破坏模块的门面只跟这里打交道。规格 docs/FX.md 第 9 节，接法 assets-src/ruin/hook.py
import type { Ctx } from '../../core/contracts';
import { HIDDEN, K, M, MATS, type Snap } from '../defs';
import type { Inst, View } from '../view';
import { bitsAsset, isBits, preload } from './bits';
import { Edges } from './edge';
import { on } from './load';
import { Rods } from './rods';
import { POOL } from './sim';

/** 接上口子（hook.py）以后 View 和 Snap 多出来的几样。口子没开时这里照样能过类型检查 */
type View2 = View & { extra: (() => void) | null; wear: Float32Array; setWear(p: number, v: number): void; regeo(p: number, g: number): void };
type Snap2 = Snap & { wear?: number[]; rope?: number[] };
export class Ruin {
  edges: Edges; rods: Rods; private bulge = new Map<string, Map<string, number>>();
  private view: View2;
  constructor(private ctx: Ctx, v: View) { const view = this.view = v as View2; this.edges = new Edges(view); this.rods = new Rods(ctx, view); this.edges.onShow = (p, at, out, kind) => this.dangle(p, at, out, kind); view.extra = () => { this.edges.at(); this.rods.at(ctx.time.now); }; }
  /** 摆好一栋以后 */
  add(i: Inst) {
    this.edges.add(i); const G = i.L.geo, m = new Map<string, number>(); for (const n of Object.keys(i.L.json.protos)) { const g = G.get(n + '_b'); if (g) m.set(n, this.view.batch.opaque.put(g, G.get(n + '_b_l') ?? null)); } if (m.size) this.bulge.set(i.name, m);
  }
  /** 收到一个快照，view.consume 之后 */
  eat(q: Snap) {
    const s = q as Snap2;
    this.peeled = this.papers = 0; if (!s.rew) for (let i = 0; i < s.ops.length; i += 2) if (s.ops[i + 1] === HIDDEN) this.spill(s.ops[i], s.t);
    this.edges.feed(s.ops); if (s.rope) this.rods.ropes = s.rope; if (s.wear) for (let i = 0; i < s.wear.length; i += 2) this.worn(s.wear[i], s.wear[i + 1], s.rew); }
  private peeled = 0; private papers = 0; private flown = -9;
  /** 桌子、文件柜散架：纸飞出来（特效的纸片） */
  private spill(p: number, t: number) { const V = this.view; if (V.kind[p] !== K.prop || V.parentOf[p] >= 0 || this.papers > 1 || (t >= this.flown && t - this.flown < 0.12)) return; const n = V.insts[V.instOf[p]], name = n.L.json.pieces[p - n.base]?.p ?? ''; if (!/desk|shelf|table|counter|cabinet|office/.test(name)) return; this.papers++; this.flown = t; V.partPose(p, PP); this.ctx.fx.spawn('paper', { pos: [PP[0], PP[1] + 0.3, PP[2]], radius: 1.1, intensity: 0.7, seed: p % 97 }); }
  /** 柱子压到七成以上：换成鼓出来、保护层崩掉、主筋外鼓的那一版（贴面，碰撞盒不变） */
  private worn(p: number, v: number, rew: boolean) {
    const V = this.view, was = V.wear[p]; V.setWear(p, v);
    // 刚伤到掉皮那一档：崩下来一把瓷砖或抹灰片（真碰撞的大块归物理，这里是碎渣那一套）
    if (!rew && was < 0.35 && v >= 0.35 && V.owner[p] !== HIDDEN && V.mat[p] <= M.brick && this.peeled < 5) { this.peeled++; V.partPose(p, PP); const n = V.insts[V.instOf[p]].pose, dx = PP[0] - n[0], dz = PP[2] - n[2], d = Math.hypot(dx, dz) || 1; this.ctx.bus.emit('fracture', { pos: [PP[0] + dx / d * 0.25, PP[1], PP[2] + dz / d * 0.25], size: 0.35, mat: MATS[V.mat[p]], vel: [dx / d * 1.4, 0.2, dz / d * 1.4], count: 5 }); }
    if (V.kind[p] !== K.column || V.parentOf[p] >= 0) return; const n = V.insts[V.instOf[p]], id = this.bulge.get(n.name)?.get(n.L.json.pieces[p - n.base].p); if (id !== undefined) V.regeo(p, v > 0.7 ? id : -1); }
  /** 断茬露出来的那一刻，有的楼板边上垂下一截线，头几秒还带着电 */
  private dangle(p: number, at: [number, number, number], out: [number, number, number], kind: number) {
    const t = this.ctx.time; if (t.rewinding || (kind !== K.slab && kind !== K.beam)) return; const h = Math.abs(Math.sin(p * 12.9898 + at[0] * 78.233 + at[2] * 37.7) * 43758.5453) % 1; if (h > 0.13) return; const s = h / 0.13, live = this.rods.wires.filter(w => w.live).length < 6 && s < 0.6;
    this.rods.hang({ p, at: [at[0] + out[0] * 0.03, at[1] - this.view.half[p * 3 + 1] * 0.8, at[2] + out[2] * 0.03], len: 0.5 + 1.5 * ((s * 7.3) % 1), amp: 0.5 + 0.5 * ((s * 3.1) % 1), yaw: Math.atan2(out[2], out[0]) + (s - 0.5), born: t.now, seed: (s * 5.7) % 1, lamp: kind === K.slab && (s * 11.3) % 1 < 0.35, live, next: t.now + 0.15 + s });
  }
  reset() { this.edges.reset(); this.rods.clear(); for (const n of this.view.insts) if (n && this.bulge.has(n.name)) for (let p = n.base; p < n.base + n.nP; p++) if (this.view.kind[p] === K.column) this.view.regeo(p, -1); }
  stats() { return { 断茬: this.edges.count(), 筋线: this.rods.count() }; }
}
const PP = new Float64Array(7);
export const createRuin = (ctx: Ctx, view: View) => (on ? new Ruin(ctx, view) : null);
export { on, POOL, bitsAsset, isBits, preload };
