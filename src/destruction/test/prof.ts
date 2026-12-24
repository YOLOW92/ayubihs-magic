// 量耗时和堆里还在动的东西：prof <模式> <秒>
declare const process: { argv: string[] };
import { make, run, cut, report } from './harness';
const sim = await make(), s = sim.s; run(sim, 0.4); const m = process.argv[2] ?? 'all'; cut(sim, (_x, z, f) => f === 0 && (m === 'all' || z > 0));
for (let k = 0; k < +(process.argv[3] ?? 8); k++) {
  const t0 = performance.now(); let solve = 0; for (let i = 0; i < 60; i++) { sim.advance(1 / 60); solve += sim.last; const q = sim.snapshot(); sim.give(q.buf); } const tot = (performance.now() - t0) / 60; let pairs = 0, con = 0; const H = [0, 0, 0, 0, 0], W = [0, 0, 0, 0, 0], big: string[] = [];
  for (const b of s.act) { const j = b * 3, v = Math.hypot(s.lv[j], s.lv[j + 1], s.lv[j + 2]), w = Math.hypot(s.av[j], s.av[j + 1], s.av[j + 2]); H[v < 0.05 ? 0 : v < 0.17 ? 1 : v < 0.5 ? 2 : v < 2 ? 3 : 4]++; W[w < 0.1 ? 0 : w < 0.35 ? 1 : w < 1 ? 2 : w < 4 ? 3 : 4]++; const r = s.rb[b]; if (r) for (let c = 0; c < r.numColliders(); c++) s.world.contactPairsWith(r.collider(c), o => { pairs++; s.world.contactPair(r.collider(c), o, m => { con += m.numContacts(); }); }); }
  console.log(JSON.stringify(report(sim)), 'step', tot.toFixed(1), 'solve', (solve / 60).toFixed(1), 'pairs', pairs, 'contacts', con, 'v', H.join('/'), 'w', W.join('/'), 'cols', s.world.colliders.len());
}
for (const b of s.act.slice(0, 12)) { const p = s.parts[b][0]; console.log(b, 'n', s.parts[b].length, 'p', p, 'kind', s.kind[p], 'mat', s.mat[p], 'mass', s.mass[p], 'parent', s.parent[p], 'shape', s.shape[p], 'st', s.st[p], 'pos', [...s.pose.subarray(b * 7, b * 7 + 3)].map(v => v.toFixed(2)).join(','), 'v', [...s.lv.subarray(b * 3, b * 3 + 3)].map(v => v.toFixed(2)).join(','), 'fade', s.fade[b], 'cols', s.rb[b]?.numColliders(), 'm', s.rb[b]?.mass(), 'half', [...s.half.subarray(p * 3, p * 3 + 3)].join(',')); }
