import '../core/net';
import { moved, run, type Job } from './jobs';
const port = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent<{ id: number; job: Job }>) => void) | null };
port.onmessage = async e => { const { id, job } = e.data, a = performance.now(); try { const out = await run(job); port.postMessage({ id, out, ms: performance.now() - a }, moved(out)); } catch (x) { port.postMessage({ id, err: String(x) }); } };
