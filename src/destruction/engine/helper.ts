// 帮手线程：装上同一份内存，然后一直在 wasm 里等活。步与步之间是睡着的，不占核
import type { Api, Job } from './pool';
const port = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage(m: number): void };
port.onmessage = e => { const q = e.data, x = new WebAssembly.Instance(q.mod, { env: { memory: q.mem, now: () => 0 } }).exports as unknown as Api; x.__stack_pointer.value = q.sp; port.postMessage(1); x.helper(q.id); };
