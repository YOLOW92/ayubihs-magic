// 一个工人线程：平时睡着，主控把 SEQ 加一就醒，干完把 PENDING 减一。node 和浏览器都能用。
import { ready, RAPIER } from '../engines/rapier';
import { C, CMD, tables, type Tables } from './tables';
import { Local, type Opt } from './local';
interface Init { sab: SharedArrayBuffer; id: number; o: Opt; spin: number }
const node = typeof process !== 'undefined' && !!process.versions?.node, port: any = node ? (await import('node:worker_threads')).parentPort : self;
const start = async (m: Init) => {
  await ready(); const T: Tables = tables(m.sab), c = T.ctl, w = new Local(RAPIER, T, m.id, m.o); let seq = 0; port.postMessage('ready');
  for (;;) {
    if (m.spin) { const t = performance.now() + m.spin; while (Atomics.load(c, C.SEQ) === seq && performance.now() < t); } while (Atomics.load(c, C.SEQ) === seq) Atomics.wait(c, C.SEQ, seq); seq++;
    const cmd = c[C.CMD], k = c[C.K]; let err = 0; try { if (cmd === CMD.RESET) w.reset(); else if (cmd === CMD.CATCH) w.catchUp(c[C.BUF]); else if (m.id < k) w.step(T.h[0]); else if (m.id < c[C.WAKE]) w.idle(c[C.BUF]); else w.catchUp(c[C.BUF]); } catch (e) { err = 1; console.error(`世界 ${m.id}`, e); }
    if (err) Atomics.store(c, C.FAIL, m.id + 1); if (Atomics.sub(c, C.PENDING, 1) === 1) Atomics.notify(c, C.PENDING);
  }
};
if (node) port.once('message', start); else port.onmessage = (e: MessageEvent) => start(e.data);
