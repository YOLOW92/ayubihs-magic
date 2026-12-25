// 同一个进程里几个变体轮流跑，一轮挨着一轮，机器忽快忽慢时大家一起快慢。只用来比变体；报成绩用 ../tools/cli.ts 单独跑。
//   ab.mjs rounds=5 json=out/x.json scenes=meteor,nocut:meteor,snap:clump base= fast=wasm:fast,fast:1 …
// 场景：meteor 是整局现状设置，nocut:meteor 不缩减，snap:clump 定格。第一个变体当基准。
import { readFileSync, writeFileSync } from 'node:fs';
import { unpack } from '../../core/pack';
import { prepare } from '../../core/full';
import { scene } from '../../core/scenes';
import { loadSnap, runSnap } from '../../core/snap';
import { engine, stat } from '../engines';
const A = process.argv.slice(2).map(s => { const i = s.indexOf('='); return [s.slice(0, i), s.slice(i + 1)] as const; }), opt = new Map(A.filter(a => ['rounds', 'json', 'scenes', 'seeds', 'warm', 'secs'].includes(a[0]))), V = A.filter(a => !opt.has(a[0])), rounds = +(opt.get('rounds') ?? 5), data = (process.env.PHYSLAB ?? 'lab/physics') + '/data', seeds = (opt.get('seeds') ?? '7').split(',').map(Number);
const X = (s: string) => Object.fromEntries(s.split(',').filter(Boolean).map(q => q.split(':'))) as Record<string, string>, pct = (L: number[], p: number) => { const S = Float64Array.from(L).sort(); return S[Math.min(S.length - 1, Math.floor(p * S.length))]; }, med = (L: number[]) => pct(L, .5), e = engine('tune'), P = unpack(readFileSync(data + '/city.pack')), out: any = { date: new Date().toISOString(), args: process.argv.slice(2), rows: [] }, thr = () => { const c = (process as any).threadCpuUsage(); return (c.user + c.system) / 1000; };
for (const name of (opt.get('scenes') ?? 'meteor').split(',')) for (const seed of name.startsWith('snap:') ? [0] : seeds) {
  const [kind, s] = name.includes(':') ? name.split(':') : ['full', name], snap = kind === 'snap' ? loadSnap(new Uint8Array(readFileSync(`${data}/snap/${s}.scene`))) : null, R = V.map(() => ({ mean: [] as number[], p95: [] as number[], max: [] as number[], hash: '', act: 0, awake: 0, stat: '' }));
  for (let r = -(+(opt.get('warm') ?? 1)); r < rounds; r++) for (let v = 0; v < V.length; v++) {
    const extra = X(V[v][1]), hz = +(extra.hz ?? 60); delete extra.hz; const o = { threads: 1, sleep: false, extra, cpu: thr }; const AW: number[] = []; let ms: number[], hash: string, act = 0; stat(true);
    if (snap) { const q = await runSnap(snap, e, { ...o, secs: +(opt.get('secs') ?? 5), h: 1 / hz }); ms = q.ms; hash = q.hash; }
    else { const max = kind === 'nocut' ? 6000 : 1400, q = (await prepare(P, e, { ...o, seed, maxBodies: max, budget: kind === 'nocut' ? 1e9 : 602, mix: 35, h: 1 / hz, onStep: (x, i) => { if (i % 30 === 0 && x.steps.length) { let n = 0; const w = x.sim.s.world as any; ((w.real ?? w).islands.raw).forEachActiveRigidBodyHandle(() => { n++; }); AW.push(n); } } }))(scene(s)); ms = q.steps.map(z => z.ms); hash = q.hash; act = q.steps.reduce((a, z) => a + z.act, 0) / q.steps.length; q.sim.free(); R[v].awake = AW.reduce((a, b) => a + b, 0) / AW.length; }
    const w = R[v]; w.hash = hash; w.act = act; w.stat = stat(false, ms.length); if (r >= 0) { w.mean.push(ms.reduce((a, b) => a + b, 0) / ms.length); w.p95.push(pct(ms, .95)); w.max.push(pct(ms, 1)); }
  }
  console.log(`== ${name}${snap ? '' : ' 种子 ' + seed}（${rounds} 轮，中位；省：对第一个，逐轮相比的中位）`); R.forEach((w, v) => { const g = med(w.mean.map((m, i) => (1 - m / R[0].mean[i]) * 100)); console.log(`${V[v][0].padEnd(12)} 平均 ${med(w.mean).toFixed(2).padStart(6)}（差 ${Math.max(...w.mean).toFixed(2)}） 95分位 ${med(w.p95).toFixed(1).padStart(5)} 最慢 ${med(w.max).toFixed(1).padStart(5)}  省 ${g.toFixed(1).padStart(5)}%  动 ${w.act.toFixed(0)}（引擎里醒着 ${w.awake.toFixed(0)}）  ${w.hash === R[0].hash ? '逐位同' : w.hash}  ${w.stat}`); out.rows.push({ scene: name, seed, variant: V[v][0], x: V[v][1], ...w, save: g }); });
}
if (opt.get('json')) writeFileSync(opt.get('json')!, JSON.stringify(out));
