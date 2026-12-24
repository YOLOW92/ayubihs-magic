// eslint-disable-next-line
declare const process: { argv: string[] };
import { make, run, cut, report, evs, blast } from './harness';
const mode = process.argv[2] ?? 'row', sec = +(process.argv[3] ?? 10); const sim = await make(); console.log('start', report(sim)); console.log('idle', run(sim, 0.5), report(sim));
const s = sim.s, W = s.blds[0].def.size, C = s.blds[0].storeys[0].cols.map(p => [s.loc[p * 7], s.loc[p * 7 + 2]]), X = Math.max(...C.map(c => c[0])) - 0.3, Xn = Math.min(...C.map(c => c[0])) + 0.3, Z = Math.max(...C.map(c => c[1])) - 0.3;
if (mode === 'corner') cut(sim, (x, z, f) => f === 0 && (x > X || x < Xn) && z > Z); else if (mode === 'one') cut(sim, (x, z, f) => f === 0 && x > X && z > Z); else if (mode === 'half') cut(sim, (x, z, f) => f === 0 && z > 0); else if (mode === 'row') cut(sim, (x, z, f) => f === 0 && z > Z); else if (mode === 'all') cut(sim, (_x, _z, f) => f === 0); else if (mode === 'mid') cut(sim, (_x, _z, f) => f === 2);
else if (mode === 'wall') sim.push(blast({ pos: [0, 6, W[2] / 2], radius: 4.5, amount: 2.5, impulse: 16, dir: undefined }));
let worst = 0; for (let i = 0; i < sec * 2; i++) { const r = run(sim, 0.5); worst = Math.max(worst, r.worst); console.log(JSON.stringify(report(sim)), 'ms', r.avg, r.worst); }
const c: Record<string, number> = {}; for (const e of evs) c[e.k] = (c[e.k] ?? 0) + 1; console.log('events', c, 'worst', worst, sim.snapshot().stats);
