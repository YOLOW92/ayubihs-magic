// 计算线程的入口。接进游戏时就这两行，另把 kernels 换成游戏自己的表
import { serve, type Port } from './pool';
import { kernels } from './kernels';
import { table } from '../core/shared';
import { RingWriter } from './ring';
import { ringSpec, RINGW } from './kernels';
const node = typeof process !== 'undefined' && !!process.versions?.node, q: any = node ? (await import('node:worker_threads')).workerData : Object.fromEntries(new URLSearchParams(location.search)), port: Port = node ? (await import('node:worker_threads')).parentPort as unknown as Port : self as unknown as Port;
if (q?.bad) (globalThis as any).__bad = { mode: q.bad, ms: +(q.ms ?? 5), every: +(q.every ?? 7) };
if (q?.writer) port.onmessage = e => { // 假物理：不停地写环
  const T = table(ringSpec, e.data.sab), w = new RingWriter(T.ctl, 4); let v = 0, full = 0; for (;;) { v++; const k = w.begin(); if (k < 0) { full++; if (Atomics.load(T.ctl, 31)) break; continue; } T.d.fill(v, k * RINGW, k * RINGW + RINGW); w.commit(); if (Atomics.load(T.ctl, 31)) break; } port.postMessage({ wrote: v, full });
}; else serve(port, kernels);
