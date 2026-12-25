// 在 node 里起自写解算器：wasm 从文件读，帮手用 worker_threads。WASM=放 mt.wasm、st.wasm 的目录
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { open, type Host } from '../engine/pool';
import { engine } from '../engine/world';
declare const process: { env: Record<string, string | undefined> };
export const node: Host = {
  wasm: mt => WebAssembly.compile((readFileSync as unknown as (p: string) => BufferSource)(`${process.env.WASM ?? '.'}/${mt ? 'mt' : 'st'}.wasm`)),
  helper: q => new Promise((ok, no) => { const w = new Worker(`const { parentPort: p, workerData: q } = require('worker_threads'); const x = new WebAssembly.Instance(q.mod, { env: { memory: q.mem, now: () => 0 } }).exports; x.__stack_pointer.value = q.sp; p.postMessage(1); x.helper(q.id);`, { eval: true, workerData: q }); w.once('message', () => { w.unref(); ok(() => void w.terminate()); }); w.once('error', no); }),
};
/** 每次给一个新池子：一个池子同时只装得下一个世界 */ export const fresh = async (threads: number) => engine(await open(node, threads));
