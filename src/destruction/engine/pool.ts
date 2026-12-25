// 自写解算器的线程池：一份 wasm 内存、一个作者（物理线程）、若干帮手线程。C++ 源码和编译脚本在 lab/physics/custom，改完跑它的 build.sh 会把 mt.wasm、st.wasm 拷到这里。
// 带线程那份要 SharedArrayBuffer，也就是网页要有 COOP、COEP 响应头。没有头、核少、帮手起不来，都退回不带线程那份，算出来的结果逐位相同。
export type Api = Record<string, (...a: number[]) => number> & { __stack_pointer: WebAssembly.Global };
/** 发给帮手线程的东西 */ export interface Job { mod: WebAssembly.Module; mem: WebAssembly.Memory; id: number; sp: number }
/** 浏览器和 node 各给一份 */ export interface Host { wasm(threads: boolean): Promise<WebAssembly.Module>; /** 起一条帮手线程，它报到以后才算好；返回关掉它的办法 */ helper(q: Job): Promise<() => void> }
export interface Pool { x: Api; mem: WebAssembly.Memory; threads: number; /** 为什么没用多线程，用了就是空 */ why: string; close(): void }
/** 160 兆，编译时写死；没用到的页系统不真给 */ const PAGES = 2560;

/** 物理用几条线程（算上物理线程自己）。逻辑核的一半大致是真核数，再留一个真核给主线程、声音和显卡进程；四核以下单线程，免得抢核 */
export function crew(cores: number) { return cores <= 4 ? 1 : Math.max(2, Math.min(8, Math.floor(cores / 2) - 1)); }

export async function open(host: Host, threads: number): Promise<Pool> {
  let why = threads < 2 ? '核少，单线程' : typeof SharedArrayBuffer === 'undefined' || (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === false ? '网页没有 COOP、COEP 头，单线程' : '';
  if (!why) try { return await start(host, Math.min(16, threads), ''); } catch (e) { why = '帮手线程起不来，单线程：' + String(e); }
  return start(host, 1, why);
}
async function start(host: Host, n: number, why: string): Promise<Pool> {
  const share = n > 1, mod = await host.wasm(share), mem = new WebAssembly.Memory({ initial: PAGES, maximum: PAGES, shared: share }), x = (await WebAssembly.instantiate(mod, { env: { memory: mem, now: () => performance.now() } })).exports as unknown as Api, stops: (() => void)[] = [];
  const close = () => { if (share) x.quit(); for (const f of stops) f(); stops.length = 0; };
  const r = await Promise.allSettled(Array.from({ length: n - 1 }, (_, i) => host.helper({ mod, mem, id: i + 1, sp: x.stackTop(i + 1) }))); for (const q of r) if (q.status === 'fulfilled') stops.push(q.value);
  const bad = r.find(q => q.status === 'rejected'); if (bad) { close(); throw (bad as PromiseRejectedResult).reason; } x.threads(n); return { x, mem, threads: n, why, close };
}
