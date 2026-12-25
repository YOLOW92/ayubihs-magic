// 打分和对照。node .run/physlab/score.mjs a.rec [b.rec …] [band=现状换种子的几份,用逗号隔开] [json=out.json]
// 第一份当基准；给了 band 就用那几份的最小到最大当“正常波动”，超出去的打星号。
import { readFileSync, writeFileSync } from 'node:fs';
import { decode } from '../core/box';
import { score, type RecFile } from '../core/score';
const A = process.argv.slice(2), files = A.filter(a => !a.includes('=')), opt = Object.fromEntries(A.filter(a => a.includes('=')).map(a => a.split(/=(.*)/s).slice(0, 2))) as Record<string, string>, load = (f: string) => { const R = decode(new Uint8Array(readFileSync(f))) as unknown as RecFile; return { f, meta: R.meta, ...score(R, opt.last ? { last: +opt.last } : {}) }; };
const L = files.map(load), band = (opt.band ?? '').split(',').filter(Boolean).map(load), K = Object.keys(L[0]?.score ?? band[0].score), w = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - [...s].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0)));
console.log(w('', 34) + (band.length ? w(`正常波动（${band.length} 份）`, 24) : '') + L.map(r => w(`${r.meta.engine}/${r.meta.scene}`, 22)).join('')); let off = 0;
for (const k of K) { const B = band.map(r => r.score[k]).filter(v => v === v), lo = Math.min(...B), hi = Math.max(...B), pad = Math.max((hi - lo) * 0.25, Math.abs(hi) * 0.1, 1e-9); console.log(w(k, 34) + (band.length ? w(B.length ? `${lo} … ${hi}` : '—', 24) : '') + L.map(r => { const v = r.score[k], bad = B.length && (v < lo - pad || v > hi + pad); if (bad) off++; return w(`${v}${bad ? ' *' : ''}`, 22); }).join('')); }
if (band.length && L.length) console.log(`\n出了正常波动的：${off} 项（带 * 的。落在好的一侧也会带星，要看方向）`); for (const r of L) { console.log(`\n${r.f} 最差的几处：`); for (const s of r.worst) console.log('  ' + s); } if (opt.json) writeFileSync(opt.json, JSON.stringify({ rows: L.map(r => ({ file: r.f, meta: r.meta, score: r.score, quant: r.quant, series: r.series })), band: band.map(r => ({ file: r.f, score: r.score })) }));
