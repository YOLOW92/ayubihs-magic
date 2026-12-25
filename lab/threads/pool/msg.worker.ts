// 老办法的对照：收到两份快照，算完把数组转移回去
import { place } from './kernels';
onmessage = e => { const { a, M } = e.data as { a: Float32Array; M: Float32Array }; place.run({ in: { k: K, a: a.subarray(0, 8192 * 7), b: a.subarray(8192 * 7) } as any, out: { mat: M } as any, prev: null as any, ext: null as any, deps: [] }, 0, 6000); postMessage({ M }, { transfer: [M.buffer as ArrayBuffer] }); }; const K = new Float32Array([0.4]);
