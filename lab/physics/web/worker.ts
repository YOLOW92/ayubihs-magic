// 同一套跑分搬进浏览器 Worker。页面发 { cmd: 'full'|'snap', engine, scene, reps, … }，回 { log } 和 { done }。
import { engine } from '../engines/index';
import { unpack } from '../core/pack';
import { prepare } from '../core/full';
import { scene } from '../core/scenes';
import { mathSig } from '../core/mathsig';
import { loadSnap, runSnap } from '../core/snap';
const pct = (L: number[], p: number) => { const S = Float64Array.from(L).sort(); return +S[Math.min(S.length - 1, Math.floor(p * S.length))].toFixed(2); }, avg = (L: number[]) => +(L.reduce((a, b) => a + b, 0) / L.length).toFixed(2), port = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent) => void) | null }, get = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u} ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
port.onmessage = async e => {
  const q = e.data; try {
    const env = { isolated: self.crossOriginIsolated, sab: typeof SharedArrayBuffer !== 'undefined', cores: navigator.hardwareConcurrency, chrome: navigator.userAgent.match(/Chrome\/\S+/)?.[0] }, base = { threads: +(q.threads ?? env.cores), sleep: false, extra: {} }, rows: Record<string, unknown>[] = [];
    if (q.cmd === 'math') rows.push(mathSig()); else if (q.cmd === 'snap') { const S = loadSnap(await get(q.data + `snap/${q.scene}.scene`)); for (let k = 0; k <= q.reps; k++) { const r = await runSnap(S, engine(q.engine), { ...base, secs: q.secs ?? 5, h: 1 / 60 }); if (k) rows.push({ mean: avg(r.ms), p95: pct(r.ms, .95), max: pct(r.ms, 1), hash: r.hash }); } }
    else { const go = await prepare(unpack(await get(q.data + 'city.pack')), engine(q.engine), { ...base, seed: 7, maxBodies: 1400, budget: 602, mix: 35, h: 1 / 60 }), s = scene(q.scene); for (let k = 0; k <= q.reps; k++) { const r = go(s), ms = r.steps.map(v => v.ms); r.sim.free(); if (k) rows.push({ mean: avg(ms), p95: pct(ms, .95), max: pct(ms, 1), hash: r.hash }); port.postMessage({ log: `第 ${k} 遍` }); } }
    port.postMessage({ done: { ...q, env, rows } });
  } catch (x) { port.postMessage({ done: { ...q, error: String((x as Error)?.stack ?? x) } }); }
};
