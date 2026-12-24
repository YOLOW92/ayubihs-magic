// 大楼：低层和外皮能碎，核心和上部不倒；倒流归位。A=tower_a（或 b、c）
declare const process: { env: Record<string, string | undefined> };
import { blast, make, run } from './harness';
import { HIDDEN, K, REST } from '../defs';
const sim = await make(), s = sim.s, b = s.blds[0], hz = b.def.size[2] / 2, hx = b.def.size[0] / 2, ok = (c: boolean, n: string, i: unknown = '') => { console.log(c ? '通过' : '不过', n, JSON.stringify(i)); if (!c) (process as unknown as { exitCode: number }).exitCode = 1; };
const left = () => { let r = 0, core = 0; for (let p = b.base; p < b.base + b.nP; p++) if (s.owner[p] === REST && s.st[p] !== 2) { r++; if (s.kind[p] === K.core) core++; } return { r, core }; }, a0 = left(); run(sim, 1); ok(left().r === a0.r && !s.act.length, '自己站着不动', a0);
sim.push({ c: 'damage', q: { shape: 'sphere', pos: [0, 5, hz], radius: 0.4, amount: 0.3, kind: 'blast', impulse: 1 } } as never); run(sim, 2); ok(a0.r - left().r < 25, '碎一小块不连累别处', left());
let w = 0; for (let k = 0; k < 9; k++) { sim.push(blast({ pos: [(k % 3 - 1) * hx * 0.7, 2 + 4 * ((k / 3) | 0), hz], radius: 5, amount: 3.3, impulse: 15 })); w = Math.max(w, run(sim, 0.5).worst); } const a1 = left(); ok(a1.core === a0.core && a0.r - a1.r > 100, '低层正面炸烂，核心还在', { ...a1, 最慢一步: w }); let high = 0; for (let p = b.base; p < b.base + b.nP; p++) if (s.loc[p * 7 + 1] > 22 && s.owner[p] !== REST) high++; ok(high < 40, '上面的不跟着掉', { 高处掉了: high });
run(sim, 8); ok(s.act.length < 10, '停得下来', s.act.length); sim.push({ c: 'damage', q: { shape: 'sphere', pos: [0, 8, hz + 2], radius: 40, amount: 1.4, kind: 'quake', impulse: 9 } } as never); const u = run(sim, 5); ok(left().core === a0.core, '强震以后核心还在', { ...left(), 最慢一步: u.worst, 平均: u.avg, 体: s.nAlive });
for (let t = s.t; t > 0.02; t -= 0.05) { sim.rewindTo(t); sim.give(sim.snapshot().buf); } sim.rewindTo(0); let away = 0; for (let p = b.base; p < b.base + b.nParts; p++) if (p < b.base + b.nP ? s.owner[p] !== REST : s.owner[p] !== HIDDEN) away++; ok(away === 0, '倒流全部归位', away);
