import { arrive, type Box } from './arrive';
onmessage = (e: MessageEvent<{ id: number; walls: Box[]; src: Box }>) => { const { id, walls, src } = e.data, t = performance.now(), f = arrive(walls, src); (postMessage as (m: unknown, t: Transferable[]) => void)({ id, f, ms: performance.now() - t }, [f.d.buffer]); };
