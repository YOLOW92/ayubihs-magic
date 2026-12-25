// 楼层破坏的物理自查，node 里跑（assets-src/ruin/test.sh）。带和不带各跑一遍：钢筋吊没吊住、断没断、二次破碎、前兆、块度、倒流误差、每步毫秒
import { make, run, blast, cut, evs, HIDDEN, REST } from '../test/harness';
import type { Sim } from '../sim/sim';
import type { AssetDef } from '../defs';
import { POOL, RuinSim } from './sim';

declare const process: { env: Record<string, string | undefined>; exit(c: number): void };
/** 备用小块：形状数据用整数近似，和 bits.ts 的尺寸范围一样 */
function pool(): AssetDef { const sizes = Array.from({ length: 16 }, (_, i) => { const L = 0.18 + 0.38 * Math.pow((i + 0.5) / 16, 1.2); return [L / 2 * 0.86, L * 0.28 * 0.86 * 1, L * 0.39 * 0.86]; }), protos = Array.from({ length: 6 }, (_, k) => ({ kind: 3, mat: 0, half: [0.05, 0.05, 0.05] as [number, number, number], mass: 5, toughness: 1e6, collider: 2, chunks: Array.from({ length: 60 }, (_, i) => { const h = sizes[(i + k * 7) % 16] as [number, number, number]; return { pos: [0, 0, 0] as [number, number, number], half: h, mass: 8 * h[0] * h[1] * h[2] * 2290 }; }) })), pieces = new Float32Array(6 * 9); for (let k = 0; k < 6; k++) pieces.set([k, k * 0.3, -60, 0, 0, 0, 0, 1, 0], k * 9); return { name: POOL, size: [2, 1, 1], protos, pieces, anchored: new Uint8Array(6).fill(1), links: new Float32Array(0) }; }
const hash = (s: Sim) => { const S = s.s; let h = 0; for (let b = 0; b < S.nb; b++) if (S.alive[b]) for (let k = 0; k < 3; k++) h += Math.abs(S.pose[b * 7 + k]) * (k + 1); for (let p = 0; p < S.nParts; p++) h += S.owner[p] === HIDDEN ? 0 : S.owner[p] === REST ? 1 : 2; return h; };
async function scene(on: boolean, what: 'wall' | 'fall') {
  const sim = await make(undefined, 1400), s = sim.s as typeof sim.s & { ruin?: RuinSim | null }; s.eye = [0, 3, 25]; if (on) { s.ruin = new RuinSim(s); const O = process.env.OFF ?? ''; if (O.includes('t')) s.ruin.left = () => {}; if (O.includes('b')) s.ruin.shatter = () => false; if (O.includes('o')) s.ruin.warn = () => {}; let base = 0; for (const b of s.blds) if (b) base = Math.max(base, b.base + b.nParts); sim.push({ c: 'asset', id: 9, def: pool() }); sim.push({ c: 'spawn', asset: 9, id: 9, base, pos: [0, 0, 0], yaw: 0, fixed: true }); }
  run(sim, 0.2); evs.length = 0; const z = s.blds[0].def.size[2] / 2; if (what === 'wall') sim.push(blast({ pos: [-1, 6.5, z - 0.9], radius: 4.6, amount: 3, impulse: 11 })); else cut(sim, (x, q, f) => f === 0 && q > -1);
  let ropes = 0, bits = 0, first = -1, warn = -1, down = -1; const t0 = s.t; const each = () => { const r = s.ruin?.stats(); if (r) { ropes = Math.max(ropes, r.ropes); bits = Math.max(bits, r.bits); } for (const e of evs) { if (e.k === 'dust' && first < 0) first = s.t - t0; if (e.k === 'collapse' && down < 0) down = s.t - t0; if (e.k === 'impact' && warn < 0 && s.t - t0 > 0.02) warn = s.t - t0; } evs.length = 0; };
  const acts: string[] = [], sec = (n: number) => { let w = 0, q = 0; for (let k = 0; k < n; k++) { const o = run(sim, 1, each); w = Math.max(w, o.worst); q += o.avg / n; acts.push(`${s.act.length}:${o.avg.toFixed(1)}`); } return { worst: w, avg: +q.toFixed(2) }; }; const a = sec(2), h2 = hash(sim), t2 = s.t, m1 = s.ruin?.stats(), b = sec(6), end = s.ruin?.stats(), act = s.act.length, cen = (s.ruin ?? new RuinSim(s)).census();
  // 倒回两秒那一刻，再往下走一步松手
  const n0 = s.nAlive; for (let t = s.t - 0.05; t > t2; t -= 0.05) sim.rewindTo(t); sim.rewindTo(t2); const back = Math.abs(hash(sim) - h2) / Math.max(1, h2), r2 = s.ruin?.ropes.filter(r => r.born <= s.t && r.cut > s.t).length; const c = run(sim, 1); const err = s.ruin?.stats();
  console.log(JSON.stringify({ 场景: what, 新: on, 最多钢筋: ropes, 两秒: m1, 八秒: end, 小块最多: bits, 前兆到塌: warn >= 0 && down >= 0 ? +(down - warn).toFixed(2) : null, 块度: cen, 动体: n0, 还在动: act, 每秒在动和毫秒: acts.join(' '), 毫秒: { 头两秒: a, 后六秒: b, 松手后: c }, 倒流误差: +back.toExponential(1), 倒回去的钢筋: r2, 松手后的钢筋: err?.ropes })); return { sim };
}
const pick = (process.env.WHAT ?? 'wall fall').split(' ') as ('wall' | 'fall')[]; for (const w of pick) for (const on of process.env.ON ? [true] : [false, true]) await scene(on, w);
