// 复测用的常驻进程：一个方案一个进程，先热一遍，之后收到一行 go 就跑一遍、吐一行 JSON。driver.mjs 让几个方案轮流跑。
// 整局和定格的代码就是擂台的 core/（各方案同一份）；这里另外拿自己的表从外面量一遍，看有没有活藏在计时之外。
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { engine } from '../engines/index';
import { unpack } from '../core/pack';
import { prepare, type FullOpts, type Run } from '../core/full';
import { scene } from '../core/scenes';
import { loadSnap, runSnap } from '../core/snap';
const A = Object.fromEntries(process.argv.slice(2).map(s => { const i = s.indexOf('='); return [s.slice(0, i), s.slice(i + 1)]; })) as Record<string, string>, D = process.env.PHYSLAB + '/data';
const extra = Object.fromEntries((A.x ?? '').split(',').filter(Boolean).map(s => s.split(':'))) as Record<string, string>, base = { threads: +A.threads, sleep: false, extra };
const cpu = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; }, busy = () => { const v = readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1, 9).map(Number); return (v.reduce((a, b) => a + b, 0) - v[3] - v[4]) * 10; };
const pct = (L: number[], p: number) => { const S = Float64Array.from(L).sort(); return S[Math.min(S.length - 1, Math.floor(p * S.length))]; }, sum = (L: number[]) => L.reduce((a, b) => a + b, 0), f = (v: number) => +v.toFixed(3);
function pack(ms: number[], act: number[], c: number, o: number, wall: number, inner: number, hash: string) { return { mean: f(sum(ms) / ms.length), p50: f(pct(ms, .5)), p95: f(pct(ms, .95)), p99: f(pct(ms, .99)), max: f(Math.max(...ms)), over8: f(ms.filter(v => v > 8.33).length / ms.length * 100), over16: f(ms.filter(v => v > 16.7).length / ms.length * 100), cpu: f(c / ms.length), others: f(Math.max(0, o - c) / wall), /** 我在外面量的每步，含喂命令和擂台自己的杂活 */ outer: f(wall / ms.length), hidden: f((wall - inner) / ms.length), hash, act: act.length ? f(sum(act) / act.length) : 0, peak: act.length ? Math.max(...act) : 0 }; }
let one: () => Promise<unknown>, ms: number[] = [], acts: number[] = [];
if (A.kind === 'snap') { const S = loadSnap(new Uint8Array(readFileSync(`${D}/snap/${A.scene}.scene`))), e = engine(A.engine), o = { ...base, secs: 5, h: 1 / 60 }; one = async () => { const c = cpu(), b = busy(), w = performance.now(), r = await runSnap(S, e, o); ms = r.ms; const W = performance.now() - w; return pack(r.ms, [], cpu() - c, busy() - b, W, sum(r.ms) + r.load, r.hash); }; }
else { const P = unpack(readFileSync(D + '/city.pack')), nc = A.kind === 'nocut', max = nc ? 6000 : 1400, o: FullOpts = { ...base, seed: +(A.seed ?? 7), maxBodies: max, budget: nc ? 1e9 : max * .43, mix: +(A.mix ?? 35), h: 1 / 60 }, go = await prepare(P, engine(A.engine), o), sc = scene(A.scene), from = Math.round(sc.from * 60); let last: Run | null = null;
  one = async () => { last?.sim.free(); let c = 0, b = 0, w = 0; o.onStep = (_r, i) => { if (i === from - 1) { c = cpu(); b = busy(); w = performance.now(); } }; const r = last = go(sc), W = performance.now() - w; ms = r.steps.map(s => s.ms); acts = r.steps.map(s => s.act); return pack(ms, acts, cpu() - c, busy() - b, W, sum(ms), r.hash); }; }
const say = (o: unknown) => process.stdout.write('@' + JSON.stringify(o) + '\n');
await one(); say({ ready: 1 }); let q = Promise.resolve(); createInterface({ input: process.stdin }).on('line', l => { q = q.then(async () => { if (l === 'go') say(await one()); else if (l === 'curve') say({ ms: ms.map(f), acts }); else process.exit(0); }); });
