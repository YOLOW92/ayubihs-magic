// 整局跑法：游戏里物理线程的代码一字不改，喂同样的命令，量每步，录每帧。不碰 node 专有的东西，浏览器 Worker 里也能跑。
import '#src/core/hypot';
import { Sim } from '#src/destruction/sim/sim';
import { ACTIVE, mix } from '#src/destruction/sim/state';
import { type Pack, cityCmds } from './city';
import { Ctl, type Scene } from './scenes';
import { facade } from './facade';
import type { Engine, Options } from './flat';
import { FullRec } from './rec';
import { timers } from '../engines/rapier';
export interface FullOpts extends Options { seed: number; /** 游戏高画质档是 1400 */ maxBodies: number; /** 同时在动的希望不超过这么多，超了游戏就把碎块直接变渣。步进测试的定值是 maxBodies*0.43=602 */ budget: number; /** 百分之几的碎块互相不碰（现状 35，弱机器 65） */ mix: number; h: number; /** 只量到这一秒 */ until?: number; rec?: boolean; /** 每隔几步数一次接触（不计时） */ census?: number; cpu?: () => number; /** 每步算完叫一声 */ onStep?: (x: Run, i: number) => void }
export const SEG = ['命令', '结构和力场', '分体和唤醒', '同步给引擎', '引擎解算', '读回和限速', '撞击断裂停稳录制', '事件', '打包快照'];
export interface Step { i: number; t: number; ms: number; act: number; alive: number }
export interface Run { sim: Sim; steps: Step[]; /** 每步各段毫秒，SEG.length 个一组 */ seg: number[]; engine: Record<string, number>[]; census: Record<string, number>[]; rec: FullRec | null; cpu: number; wall: number; hash: string; world: ReturnType<ReturnType<typeof facade>['last']> | null; setup: number }
/** 准备好引擎，返回能反复跑的函数 */
export async function prepare(P: Pack, e: Engine, o: FullOpts) {
  const nat = e.native ? await e.native(o) : null, fac = nat ? null : facade(await e.make(o)), { cmds } = cityCmds(P);
  return (sc: Scene): Run => {
    const t0 = performance.now(), sim = new Sim((nat ?? fac) as never, o.maxBodies, o.seed), x = sim as unknown as { solveStep: unknown; staticDirty: boolean; buildStatics(): void }; if (fac) { const L: number[] = []; x.solveStep = (w: any, q: unknown) => { if (w.flat.want) { L.length = 0; const s = sim.s, t = (sim.step + 1) % 3 === 0; for (const b of s.act) if (!s.falling[b] && (s.still[b] + o.h >= 0.3 || (s.ready[b] && t))) { const r = s.rb[b]; if (r) L.push(r.handle); } w.flat.want(L); } w.step(q); }; } mix.v = o.mix; for (const c of cmds) sim.push(c); x.buildStatics(); sim.start(0); sim.s.budget = o.budget;
    const w = sim.s.world as any; if (nat && o.extra.timers) w.physicsPipeline.raw.set_profiler_enabled(true); const ctl = new Ctl(sim, P), cues = sc.cues.map((q, i) => ({ t: q[0], f: q[1], i })).sort((a, b) => a.t - b.t || a.i - b.i); let k = 0;
    const r: Run = { sim, steps: [], seg: [], engine: [], census: [], rec: o.rec ? new FullRec(sim, cmds) : null, cpu: 0, wall: 0, hash: '', world: fac ? fac.last() : null, setup: performance.now() - t0 }; let H = 2166136261; const mark: number[] = sim.marks = [], N = Math.round(Math.min(sc.secs, o.until ?? 1e9) / o.h), from = Math.round(sc.from / o.h);
    let c0 = 0; for (let i = 0; i < N; i++) {
      const t = i * o.h; while (k < cues.length && cues[k].t <= t + 1e-6) cues[k++].f(ctl); sc.each?.(ctl, t); if (i === from) c0 = o.cpu?.() ?? 0;
      const a = performance.now(); sim.advance(o.h); const b = performance.now(), q = sim.snapshot(), c = performance.now(); sim.give(q.buf);
      if (i >= from) { r.steps.push({ i, t, ms: c - a, act: q.stats.active, alive: q.stats.bodies }); r.wall += c - a; for (let g = 1; g < mark.length; g++) r.seg.push(mark[g] - mark[g - 1]); r.seg.push(b - mark[mark.length - 1], c - b); if (o.extra.timers) r.engine.push(fac ? fac.last().flat.stats?.() ?? {} : timers(w)); }
      r.rec?.frame(q.ev); if (i % 10 === 0) H = hash(H, sim.s.pose, sim.s.nb * 7); if (o.census && i >= from && i % o.census === 0) r.census.push(census(sim)); o.onStep?.(r, i);
    }
    r.cpu = (o.cpu?.() ?? 0) - c0; r.hash = (hash(H, sim.s.pose, sim.s.nb * 7) >>> 0).toString(16); return r;
  };
}
const HB = new Float64Array(1), HI = new Int32Array(HB.buffer); function hash(h: number, a: Float64Array, n: number) { for (let i = 0; i < n; i++) { HB[0] = a[i]; h = Math.imul(h ^ HI[0], 16777619); h = Math.imul(h ^ HI[1], 16777619); } return h; }
/** 数接触：对（包围盒挨着）、真挨着的对、接触点；动体、停住的、形状和顶点。只对 Rapier 有接触数 */
export function census(sim: Sim): Record<string, number> {
  const s = sim.s, w = s.world as any, o = { t: +s.t.toFixed(3), active: s.act.length, frozen: 0, frozenSolid: 0, multi: 0, shapes: w.colliders.len(), activeShapes: 0, vertices: 0, hulls: 0, pairs: 0, touching: 0, points: 0, solver: 0 }; const seen = new Set<number>(), id = new Map<number, number>(), no = (h: number) => { let i = id.get(h); if (i === undefined) id.set(h, i = id.size); return i; }; // Rapier 的句柄是把下标塞进浮点数的位里，不能拿来做算术
  for (let b = 0; b < s.nb; b++) if (s.alive[b] && s.fade[b] === Infinity && s.bst[b] !== ACTIVE) { o.frozen++; if (s.solid[b]) o.frozenSolid++; }
  for (const b of s.act) { const r = s.rb[b] as any; if (!r) continue; const n = r.numColliders(); if (n > 1) o.multi++; for (let i = 0; i < n; i++) { const c = r.collider(i), p = s.colPart.get(c.handle); o.activeShapes++; const h = p !== undefined && s.shape[p] === 1 ? s.hull[p] : undefined; if (h) { o.hulls++; o.vertices += h.length / 3; } else o.vertices += 8;
    w.contactPairsWith(c, (q: any) => { const u = no(c.handle), z = no(q.handle), k = Math.min(u, z) * 1e6 + Math.max(u, z); if (seen.has(k)) return; seen.add(k); o.pairs++; let n = 0, v = 0; w.contactPair(c, q, (m: any) => { n += m.numContacts(); v += m.numSolverContacts?.() ?? 0; }); if (n) o.touching++; o.points += n; o.solver += v; }); } }
  return o;
}
