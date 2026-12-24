// 物理核心的自动检查：断柱会塌、断一根不塌、不悬空、倒流精确归位、十次倒放不漏、刚体不超上限。不过就退出码 1
declare const process: { argv: string[]; exit(n: number): never };
import { HIDDEN, REST } from '../defs';
import { FROZEN, GONE, INTACT } from '../sim/state';
import { obbExt } from '../sim/math';
import type { Sim } from '../sim/sim';
import { blast, cut, make, report, run } from './harness';

let bad = 0; const ok = (name: string, pass: boolean, info: unknown = '') => { console.log(pass ? '通过' : '不过', name, typeof info === 'string' ? info : JSON.stringify(info)); if (!pass) bad++; };
const poses = (sim: Sim) => { const s = sim.s, o = new Float64Array(s.nParts * 7); for (let p = 0; p < s.nParts; p++) { if (s.owner[p] === HIDDEN || s.st[p] !== INTACT) o[p * 7] = 1e6; else s.partPose(p, o, p * 7); } return o; };
const diff = (a: Float64Array, b: Float64Array) => { let d = 0, n = 0, ow = 0; for (let p = 0; p < a.length / 7; p++) { if ((a[p * 7] === 1e6) !== (b[p * 7] === 1e6)) { ow++; continue; } if (a[p * 7] === 1e6) continue; n++; d = Math.max(d, Math.hypot(a[p * 7] - b[p * 7], a[p * 7 + 1] - b[p * 7 + 1], a[p * 7 + 2] - b[p * 7 + 2])); } return { mm: +(d * 1000).toFixed(3), n, mismatch: ow }; };
/** 静止的体必须一路挨到地面（按包围盒放宽 8 厘米连通） */
function floating(sim: Sim) {
  const s = sim.s, B: number[][] = [], id: number[] = [], g = 0.08; const P = new Float64Array(7), E = new Float64Array(3);
  for (let b = 0; b < s.nb; b++) if (s.alive[b] && s.fade[b] === Infinity && s.bst[b] === FROZEN) for (const p of s.parts[b]) { s.partPose(p, P); obbExt(E, P, 3, s.half[p * 3], s.half[p * 3 + 1], s.half[p * 3 + 2]); B.push([P[0] - E[0], P[1] - E[1], P[2] - E[2], P[0] + E[0], P[1] + E[1], P[2] + E[2]]); id.push(b); }
  for (let p = 0; p < s.nParts; p++) if (s.owner[p] === REST && s.st[p] === INTACT) { const i = p * 7; obbExt(E, s.rest, i + 3, s.half[p * 3], s.half[p * 3 + 1], s.half[p * 3 + 2]); B.push([s.rest[i] - E[0], s.rest[i + 1] - E[1], s.rest[i + 2] - E[2], s.rest[i] + E[0], s.rest[i + 1] + E[1], s.rest[i + 2] + E[2]]); id.push(-1 - p); }
  const seen = new Uint8Array(B.length), bodySeen = new Set<number>(), Q: number[] = []; const hit = (i: number) => { if (seen[i]) return; seen[i] = 1; Q.push(i); if (id[i] >= 0 && !bodySeen.has(id[i])) { bodySeen.add(id[i]); for (let k = 0; k < B.length; k++) if (id[k] === id[i]) hit(k); } };
  B.forEach((b, i) => { if (b[1] < g + 0.02) hit(i); }); while (Q.length) { const a = B[Q.pop()!]; for (let k = 0; k < B.length; k++) if (!seen[k]) { const b = B[k]; if (a[0] < b[3] + g && a[3] > b[0] - g && a[1] < b[4] + g && a[4] > b[1] - g && a[2] < b[5] + g && a[5] > b[2] - g) hit(k); } }
  const F = new Set<number>(); seen.forEach((v, i) => { if (!v) F.add(id[i]); }); for (const b of [...F].slice(0, 4)) if (b >= 0) { const p = s.parts[b][0]; console.log('   悬空体', b, '件', s.parts[b].length, 'kind', s.kind[p], 'mass', s.mass[p] | 0, 'half', [...s.half.subarray(p * 3, p * 3 + 3)].map(v => v.toFixed(2)).join(), 'pos', [...s.pose.subarray(b * 7, b * 7 + 3)].map(v => v.toFixed(2)).join(), 'q', [...s.pose.subarray(b * 7 + 3, b * 7 + 7)].map(v => v.toFixed(2)).join(), '生', s.born[b].toFixed(1)); } return F.size;
}
const back = (sim: Sim, to: number, speed = 3) => { while (sim.s.t > to + 1e-9) { sim.rewindTo(Math.max(to, sim.s.t - speed / 60)); const q = sim.snapshot(); sim.give(q.buf); } };

{ const sim = await make(), top = report(sim).top; run(sim, 0.4); cut(sim, (x, z, f) => f === 0 && x > sim.s.blds[0].max[0] * 0.55 && z > sim.s.blds[0].max[2] * 0.6); run(sim, 8); const r = report(sim); ok('断一根角柱不倒', r.top > top - 0.5 && r.rest > sim.s.blds[0].nP * 0.9, r); }
{
  const sim = await make(), s0 = poses(sim), top = report(sim).top, col0 = sim.s.world.colliders.len() + 40; run(sim, 0.5); const t0 = sim.s.t; let peak = 0, mid = new Float64Array(0), tm = 0; const s = sim.s;
  cut(sim, (_x, z, f) => f === 0 && z > 0); run(sim, 15, i => { peak = Math.max(peak, s.nAlive); if (i === 149) { mid = poses(sim); tm = s.t; } }); const r = report(sim);
  ok('断前半底柱会塌', r.top < top * 0.8 && r.rest < s.blds[0].nP * 0.2, r); ok('留在原位的都连着地基', r.float === 0, r.float); const fl = floating(sim); ok('静止的碎块没有悬空', fl === 0, fl); ok('刚体不超上限', peak <= s.maxBodies, { peak, max: s.maxBodies }); ok('塌完能停稳', s.act.length < 60, s.act.length); ok('历史内存', (s.keys.bytes + s.jr.bytes) / 1048576 < 150, +((s.keys.bytes + s.jr.bytes) / 1048576).toFixed(1));
  // 回到中途那一刻
  back(sim, tm); const d1 = diff(mid, poses(sim)); ok('倒到中途和当时一样', d1.mm < 2 && d1.mismatch === 0, d1); run(sim, 1); ok('松手后能接着走', report(sim).t > tm);
  back(sim, t0 - 0.2); const d2 = diff(s0, poses(sim)); ok('倒回开头全部归位（毫米）', d2.mm < 1 && d2.mismatch === 0, d2);
  let dirty = 0; for (let p = 0; p < s.nParts; p++) if (s.wear[p] || s.over[p] || s.attach[p] >= 0 || (s.parent[p] < 0 && s.st[p] !== INTACT)) dirty++; let links = 0; for (let l = 0; l < s.nLinks; l++) if (!s.linkOk[l]) links++; ok('损伤和连接也归零', dirty === 0 && links === 0, { dirty, links }); run(sim, 3); ok('倒回以后楼还站着', report(sim).top > top - 0.05, report(sim).top); ok('碰撞体没漏', sim.s.world.colliders.len() <= col0 + 60, { now: s.world.colliders.len(), col0 }); void GONE;
}
{
  const sim = await make(), s = sim.s, s0 = poses(sim); run(sim, 0.5); const base = { bodies: s.nAlive, rb: s.world.bodies.len() }; let worst = 0, mis = 0, fall = 0; const top = report(sim).top;
  for (let k = 0; k < 10; k++) { const t0 = s.t; if (k % 3 === 2) sim.push(blast({ pos: [0, 8, s.blds[0].max[2]], radius: 5, amount: 3, impulse: 16 })); else cut(sim, (_x, z, f) => f === 0 && (k % 2 ? z > 0 : true)); run(sim, 3 + (k % 3)); if (report(sim).top < top - 2) fall++; if (k % 2) { back(sim, s.t - 1); run(sim, 0.7); } back(sim, t0 - 0.02, 5); const d = diff(s0, poses(sim)); worst = Math.max(worst, d.mm); mis += d.mismatch; run(sim, 0.4); }
  ok('十次倒放后归位（毫米）', worst < 1 && mis === 0, { worst, mis, fall }); ok('十次倒放不漏刚体', s.nAlive === base.bodies && s.world.bodies.len() === base.rb, { bodies: s.nAlive, rb: s.world.bodies.len(), base, slots: s.nb - s.freeB.length }); ok('楼照样站着', report(sim).top > top - 0.05);
  const A = await make(), B = await make(); for (const q of [A, B]) { run(q, 0.3); cut(q, (_x, z, f) => f === 0 && z > 0); run(q, 4); } ok('同样的输入同样的结果', diff(poses(A), poses(B)).mm === 0, diff(poses(A), poses(B)));
}
console.log(bad ? `有 ${bad} 项不过` : '全部通过'); process.exit(bad ? 1 : 0);
