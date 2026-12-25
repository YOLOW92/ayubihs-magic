// 对不对：pool/run.sh test（在云上的 node 里跑）。每一种情况都和“全在主线程算”逐位比
import { Worker, isMainThread } from 'node:worker_threads'; import { createHash } from 'node:crypto';
import { createPool, type Options, type Job } from './pool'; import { kernels, place, rope, mash, join, nil, torn, burn, ringSpec, RINGK } from './kernels'; import { table } from '../core/shared'; import { RingReader } from './ring';
const URLW = new URL('./pool.worker.mjs', import.meta.url), T = +(process.argv[2] ?? 4), nap = (ms: number) => new Promise(r => setTimeout(r, ms)), spin = (ms: number) => { const t = performance.now() + ms; while (performance.now() < t); };
const ok = (n: string, x: boolean, more: unknown = '') => { console.log((x ? '过   ' : '没过 ') + n, more); if (!x) process.exitCode = 1; };
const mk = (data: Record<string, unknown> = {}, url: URL = URLW) => () => { const w = new Worker(url, { workerData: data }), o = { postMessage: (m: unknown) => w.postMessage(m), terminate: () => w.terminate(), onerror: null as any, onmessage: null as any }; w.on('error', e => o.onerror?.(e)); w.on('message', d => o.onmessage?.({ data: d })); w.unref(); return o; };
const hash = (...a: ArrayBufferView[]) => { const h = createHash('md5'); for (const x of a) h.update(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)); return h.digest('hex'); };
/** 一条固定的戏：每帧四件活，两件有先后，件数和中间隔多久都在变。返回每帧结果的指纹 */
async function play(frames: number, o: Partial<Options>, shared: boolean, gap: boolean, each?: (f: number, p: ReturnType<typeof createPool>) => void) {
  const p = createPool({ n: 0, kernels, worker: mk(), log: () => {}, ...o }, shared); let r = 1; const rnd = () => (r = Math.imul(r, 48271) >>> 0 & 0x7fffffff) / 0x7fffffff;
  const pl = p.job(place), ro = p.job(rope), ma = p.job(mash), jo = p.job(join, { after: [ma, ro] }), all: Job<any>[] = [pl, ro, ma, jo]; for (let i = 0; i < pl.in.a.length; i++) { pl.in.a[i] = rnd() - 0.5; pl.in.b[i] = rnd() - 0.5; } ma.in.k[0] = 3; if (gap) await nap(150);
  const H: string[] = []; let late: Job<any> | null = null; for (let f = 0; f < frames; f++) {
    pl.in.k[0] = rnd(); ro.in.wind[0] = rnd() - 0.5; ma.in.k[0] = rnd(); jo.in.k[0] = rnd(); const n = 1 + rnd() * 6000 | 0; pl.send(n); ro.send(2048); ma.send(8192); jo.send(4096 + (rnd() * 4096 | 0)); if (f === 40) { const x: Job<any> = p.job(mash); late = x; all.push(x); } if (late) late.in.k[0] = f, late.send(8192); each?.(f, p);
    const g = rnd(), order = rnd(); if (gap) { if (g < 0.5) spin(g); if (f % 50 === 0) await nap(1); } if (order < 0.5) { jo.take(); pl.take(); ro.take(); ma.take(); } else { ma.take(); pl.take(); jo.take(); ro.take(); } late?.take(); H.push(hash(pl.out.mat.subarray(0, n * 16), ro.out.p, ma.out.v, jo.out.v.subarray(0, 4096), ...(late ? [late.out.v] : [])));
  } const st = all.map(j => j.stats()), why = p.why, th = p.threads; p.off(''); return { H, st, why, th };
}
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]), sum = (s: any[], k: string) => s.reduce((n, x) => n + x[k], 0), brief = (r: { st: any[] }) => Object.fromEntries(['sent', 'ready', 'help', 'redo', 'self', 'off'].map(k => [k, sum(r.st, k)]));
const F = 1500, base = await play(F, {}, false, false);
{ const r = await play(F, { n: 0 }, true, false); ok('有共享内存、0 条线程', same(base.H, r.H)); }
{ const r = await play(F, { n: T, guard: false }, true, true); ok(`${T} 条线程`, same(base.H, r.H) && sum(r.st, 'sent') > F * 4, brief(r)); }
{ const r = await play(F, { n: T, guard: false, chain: true, spin: 0.2 }, true, true); ok('接力叫醒加空转', same(base.H, r.H), brief(r)); }
{ const r = await play(F, { n: T }, true, true); ok('看门的开着', same(base.H, r.H), brief(r)); }
{ const r = await play(F, { n: 12, guard: false, limit: 0.02 }, true, true); ok('12 条线程、几乎不等', same(base.H, r.H), brief(r)); }
{ const r = await play(F, { n: T, guard: false, worker: mk({ bad: 'slow', ms: 3, every: 29 }) }, true, true); ok('线程时不时磨蹭 3 毫秒，主线程不要那份自己算', same(base.H, r.H) && sum(r.st, 'redo') > 5, brief(r)); }
{ const e = console.error; let n = 0; console.error = () => { n++; }; const r = await play(F, { n: T, guard: false, worker: mk({ bad: 'throw', every: 200 }) }, true, true); console.error = e; ok('线程里抛错，三次后那件活不再送', same(base.H, r.H) && sum(r.st, 'redo') > 0, brief(r)); }
{ const t = performance.now(), r = await play(F, { n: T, guard: false, worker: mk({ bad: 'hang', every: 400 }) }, true, true, () => spin(0.8)); ok('线程死循环，一秒后全停、改自己算', same(base.H, r.H) && r.why.includes('卡住'), [r.why, brief(r), Math.round(performance.now() - t) + 'ms']); }
{ const r = await play(300, { n: T, guard: false, worker: mk({}, new URL('./没有这个文件.mjs', import.meta.url)) }, true, true); ok('Worker 文件没了', same(base.H.slice(0, 300), r.H) && !!r.why, r.why.slice(0, 60)); }
{ const p = createPool({ n: 6, kernels, worker: mk(), guard: false }), j = p.job(burn); await nap(200); j.in.k[0] = 1; j.send(20000); await j.wait(); const a = hash(j.out.v), h = j.stats().ready; p.shrink(2); await nap(50); j.send(20000); j.take(); ok('载入用 wait()，主线程一块没算；再减到 2 条', h === 1 && p.threads === 2 && hash(j.out.v) === a, j.stats().ready); p.off(''); }
for (const pinned of [true, false]) { // 假物理狂写，计算线程隔着钉子读；不钉的那遍是反证，应该读到撕开的
  const p = createPool({ n: T, kernels, worker: mk(), guard: false }), ring = table(ringSpec), w = new Worker(URLW, { workerData: { writer: 1 } }), j = p.job(torn, { ext: ring.sab }), rd = new RingReader(ring.ctl, RINGK); await nap(200); w.postMessage({ sab: ring.sab }); let bad = 0, miss = 0, n = 0, last = 0; const t = performance.now();
  while (performance.now() - t < 3000) { const s = rd.top; if (!s || pinned && !rd.pin(s)) { miss++; continue; } j.in.slot[0] = rd.at(s); j.send(8192); if (n % 3 === 0) spin(0.05); const o = j.take().bad; for (let i = 0; i < o.length; i++) if (o[i] < 0) { bad++; break; } if (o[0] < last) bad++; last = o[0]; if (j.stats().redo === 0) rd.free(); n++; }
  Atomics.store(ring.ctl, 31, 1); const r: any = await new Promise(k => w.once('message', k)); ok(pinned ? '和写环的线程同时跑，钉住读，没有撕开的' : '反证：不钉就会读到撕开的', pinned === (bad === 0) && n > 300, { 读: n, 来晚: miss, 写: r.wrote, 被钉住: r.full, 撕: bad }); p.off(''); }
{ // 分不分配：热好以后跑 20 万次，看堆长了多少
  const p = createPool({ n: T, kernels, worker: mk(), guard: true }), a = p.job(nil), b = p.job(nil, { after: [a] }); await nap(200); const go = (n: number) => { for (let i = 0; i < n; i++) { a.send(4); b.send(4); b.take(); a.take(); } }; go(3e4); (globalThis as any).gc?.(); const h0 = process.memoryUsage().heapUsed; go(1e5); const h1 = process.memoryUsage().heapUsed; ok('20 万次收发，堆的增长', h1 - h0 < 4e6, `${((h1 - h0) / 2e5).toFixed(1)} 字节一次`); p.off(''); }
void isMainThread; process.exit();
