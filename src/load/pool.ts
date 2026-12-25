// 载入线程池。几条由 budget 定；载完 close()。线程起不来、出错、半天没回话，都退回主线程自己算，走同一份函数，不会黑屏
import { budget, hasShared } from './budget';
import type { Job, Out } from './jobs';
/** 谁先干：先干有人等着接下一步的（近圈楼、贴图），整栋楼的几何只有第一帧才用 */ const FIRST = { near: 0, far: 0, px: 1, rg: 1, ktx: 2, geo: 3 } as const;
interface Wait { job: Job; ok(o: unknown): void; no(e: Error): void; id: number }
export class LoadPool {
  private free: { w: Worker; busy: Map<number, Wait> }[] = []; private q: Wait[] = []; private n = 0; private done = false; readonly shared: boolean; readonly size: number; /** 每件：名字、几时交货、干了几毫秒、哪条线程 */ readonly log: [string, number, number, number][] = []; private lanes: Worker[] = [];
  constructor(force: string | null = new URLSearchParams(location.search).get('threads')) {
    const b = budget(undefined, undefined, force); if (new URLSearchParams(location.search).has('test')) (window as unknown as Record<string, unknown>).__pool = this.log; this.shared = b.sab && hasShared(); this.size = b.load;
    for (let i = 0; i < b.load; i++) { try { const w = new Worker(new URL('./load.worker.ts', import.meta.url), { type: 'module', name: 'load' }), s = { w, busy: new Map<number, Wait>() }; w.onmessage = e => { const m = e.data as { id: number; out?: unknown; err?: string; ms?: number }, t = s.busy.get(m.id); if (!t) return; s.busy.delete(m.id); if (m.err) this.self(t, m.err); else { this.log.push([t.job.k + ' ' + t.job.url.split('/').pop(), performance.now(), m.ms!, s.w ? this.lanes.indexOf(s.w) : 0]); t.ok(m.out); } this.feed(); }; w.onerror = e => { this.free = this.free.filter(x => x !== s); w.terminate(); for (const t of s.busy.values()) this.self(t, e.message); this.feed(); }; this.free.push(s); this.lanes.push(w); } catch { /* 起不来就少一条 */ } }
  }
  /** 主线程自己算。共享内存那边写了一半也没关系，重写一遍结果一样 */
  private self(t: Wait, why: string) { console.warn(`载入线程没干成（${why}），主线程自己来：${t.job.url.split('/').pop()}`); void import('./jobs').then(m => m.run(t.job)).then(t.ok, t.no); }
  /** 每条线程手里最多两件：一件在下载的时候算另一件 */
  private feed() { if (!this.free.length) { for (const t of this.q.splice(0)) this.self(t, '没有线程'); return; } for (const cap of [1, 2]) for (const s of this.free) while (this.q.length && s.busy.size < cap) { const t = this.next(); s.busy.set(t.id, t); s.w.postMessage({ id: t.id, job: t.job }); } }
  private next() { let b = 0; for (let i = 1; i < this.q.length; i++) if (FIRST[this.q[i].job.k] < FIRST[this.q[b].job.k]) b = i; return this.q.splice(b, 1)[0]; }
  run<K extends Job['k']>(job: Extract<Job, { k: K }>): Promise<Out[K]> { if (this.done) throw new Error('载入线程已经关了'); return new Promise((ok, no) => { const abs = (u: string) => new URL(u, document.baseURI).href, j = { ...job, url: abs(job.url) } as Job; if (j.k === 'near' || j.k === 'far') j.meta = abs(j.meta); this.q.push({ job: j, ok: ok as (o: unknown) => void, no, id: this.n++ }); this.feed(); }); }
  close() { this.done = true; for (const s of this.free) s.w.terminate(); this.free = []; }
}
let one: LoadPool | null = null; export const pool = () => (one ??= new LoadPool());
