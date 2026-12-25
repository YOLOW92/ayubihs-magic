// 最慢的那几步各花在哪一段：spike.mjs <场景> <开关> [几步]。场景写法同 ab.ts
import { readFileSync } from 'node:fs';
import { unpack } from '../../core/pack';
import { prepare, SEG } from '../../core/full';
import { scene } from '../../core/scenes';
import { counts, engine } from '../engines';
const [name, x = '', top = '8'] = process.argv.slice(2), [kind, s] = name.includes(':') ? name.split(':') : ['full', name], extra = Object.fromEntries([...x.split(',').filter(Boolean), 'timers:1'].map(q => q.split(':'))) as Record<string, string>, P = unpack(readFileSync((process.env.PHYSLAB ?? 'lab/physics') + '/data/city.pack'));
const max = kind === 'nocut' ? 6000 : 1400, go = await prepare(P, engine('tune'), { threads: 1, sleep: false, extra, seed: 7, maxBodies: max, budget: kind === 'nocut' ? 1e9 : 602, mix: 35, h: 1 / 60, onStep() { C.push(counts()); } }), C: number[][] = []; go(scene(s)).sim.free(); C.length = 0; const r = go(scene(s)), off = C.length - r.steps.length, n = SEG.length;
const f = (v: number) => v.toFixed(1), I = r.steps.map((_, i) => i).sort((a, b) => r.steps[b].ms - r.steps[a].ms).slice(0, +top); console.log(`平均 ${f(r.steps.reduce((a, q) => a + q.ms, 0) / r.steps.length)}；分段平均 ` + SEG.map((q, k) => { let t = 0; for (let i = k; i < r.seg.length; i += n) t += r.seg[i]; return `${q} ${(t / r.steps.length).toFixed(2)}`; }).join(' '));
for (const i of I) { const q = r.engine[i]; console.log(`${f(r.steps[i].t)} 秒 ${f(r.steps[i].ms)} 毫秒 动 ${r.steps[i].act} | ` + SEG.map((k, j) => [k, r.seg[i * n + j]] as const).filter(k => k[1] > 0.5).map(k => `${k[0]} ${f(k[1])}`).join(' ') + (q ? ` | 引擎 ${Object.entries(q).filter(k => k[1] > 0.4).map(k => `${k[0]} ${f(k[1])}`).join(' ')}` : '') + (C[0].length ? ' | ' + ['查', '跳', '沿用', '细查', '全算', '没碰', '扫掠', '免', '分离'].map((k, j) => `${k} ${(C[off + i][j] - C[off + i - 1][j]) >>> 0}`).join(' ') : '')); }
