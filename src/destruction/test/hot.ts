// 第二次塌楼的墙钟耗时：先塌一遍热身，再塌一遍逐步计时。hot [打法 all|half]
declare const process: { argv: string[]; env: Record<string, string | undefined> };
import { cut, make, run } from './harness';
import { warmUp } from '../sim/warm';
import RAPIER from '@dimforge/rapier3d-simd-compat';
const m = process.argv[2] ?? 'all', w0 = performance.now(), first = await make(), info = warmUp(RAPIER, first.s.blds[0].def); console.log('预热', Math.round(performance.now() - w0), 'ms', info ?? '');
for (const round of ['第一次', '第二次']) {
  const sim = await make(), s = sim.s, E = process.env, I = s.world.integrationParameters; if (E.IT) I.numSolverIterations = +E.IT; if (E.PD) I.normalizedPredictionDistance = +E.PD; if (E.IN) I.numInternalPgsIterations = +E.IN; run(sim, 0.4); cut(sim, (_x, z, f) => f === 0 && (m === 'all' || z > 0)); const T: number[] = [], top: { d: number; s: string }[] = [], sum = new Array(9).fill(0); sim.marks = []; let sol = 0, act = 0, line = '';
  for (let k = 0; k < 6; k++) { let a = 0, b = 0, mx = 0; for (let i = 0; i < 60; i++) { const t = performance.now(); sim.advance(1 / 60); const q = sim.snapshot(); sim.give(q.buf); const d = performance.now() - t; T.push(d); const M = sim.marks!; for (let q = 1; q < M.length; q++) sum[q] += M[q] - M[q - 1]; top.push({ d, s: `${s.t.toFixed(2)}: ${d.toFixed(0)}ms = ${M.slice(1).map((v, q) => (v - M[q]).toFixed(1)).join(' ')} 动${s.act.length}` }); a += d; b += sim.last; mx = Math.max(mx, d); act = Math.max(act, s.act.length); } sol += b; line += ` ${(a / 60).toFixed(1)}(${(b / 60).toFixed(1)})<${mx.toFixed(0)}`; }
  console.log('  分段合计 命令 结构 分体 同步 解算 读回 撞击', sum.slice(1).map(v => Math.round(v)).join(' ')); top.sort((x, y) => y.d - x.d); for (const q of top.slice(0, 7)) console.log('   ', q.s); T.sort((x, y) => x - y); console.log(round, '每秒 平均(解算)<最大', line, '| 在动最多', act, '中位', T[180].toFixed(1), 'p95', T[342].toFixed(1), '最大', T[359].toFixed(1), '物理占实时', (T.reduce((x, y) => x + y, 0) / 6000 * 100).toFixed(0) + '%');
}
