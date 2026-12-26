// 在 node 里起自写解算器：wasm 从文件读，帮手用 worker_threads。WASM=放 mt.wasm、st.wasm 的目录
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { open, type Host } from '../engine/pool';
import { engine } from '../engine/world';
import { State } from '../sim/state';
declare const process: { env: Record<string, string | undefined> };
export const node: Host = {
  wasm: mt => WebAssembly.compile((readFileSync as unknown as (p: string) => BufferSource)(`${process.env.WASM ?? '.'}/${mt ? 'mt' : 'st'}.wasm`)),
  helper: q => new Promise((ok, no) => { const w = new Worker(`const { parentPort: p, workerData: q } = require('worker_threads'); const x = new WebAssembly.Instance(q.mod, { env: { memory: q.mem, now: () => 0 } }).exports; x.__stack_pointer.value = q.sp; p.postMessage(1); x.helper(q.id);`, { eval: true, workerData: q }); w.once('message', () => { w.unref(); ok(() => void w.terminate()); }); w.once('error', no); }),
};
/** 每次给一个新池子：一个池子同时只装得下一个世界 */ export const fresh = async (threads: number) => engine(await open(node, threads));
/** 还没淡出就被直接删掉的体，质心其实在 -3 米以上：好端端的件凭空没了，必须是 0。质心在这里当场算，不信 com（当步刚生出的体还没算） */
export const popped = { bodies: 0, parts: 0, tons: 0, first: '' };
{ const kill = State.prototype.kill, P = new Float64Array(7); State.prototype.kill = function (this: State, b: number) {
  if (this.alive[b] && this.fade[b] === Infinity && !this.undoing && this.parts[b].length) { let m = 0, y = 0; for (const p of this.parts[b]) { this.partPose(p, P); m += this.mass[p]; y += this.mass[p] * P[1]; } if (y / m > -3) { popped.bodies++; popped.parts += this.parts[b].length; popped.tons += m / 1000; popped.first ||= `${this.t.toFixed(2)} 秒 ${this.parts[b].length} 件 高 ${(y / m).toFixed(1)}`; } }
  kill.call(this, b); }; }
