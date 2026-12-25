// 线程预算：全游戏只有这一处决定开几条线程。物理、计算、载入都来这里领数，谁也不自己读 hardwareConcurrency 去算。
// 表和理由在 lab/threads/README.md 第 3 节。页面、Worker、node 都能用。
export interface Budget { /** 逻辑核 */ hc: number; /** 有没有共享内存 */ sab: boolean; /** 物理一共几条（含主控那条），1 就是现在这样 */ physics: number; /** 游戏里的计算线程，0 就全在主线程上算，和现在一样 */ calc: number; /** 载入时的线程，载完就关，只留 calc 条 */ load: number }
/** 逻辑核 → [物理, 计算]。从大往小找第一个够得着的 */
const TABLE: [number, number, number][] = [[16, 4, 2], [12, 3, 2], [8, 2, 1], [6, 2, 0], [0, 1, 0]];
export const hasShared = (): boolean => typeof SharedArrayBuffer !== 'undefined' && (!!(globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node || (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true);
/** force：网址里的 ?threads=物理,计算,载入，测试用；写 0,0,0 或 1,0,1 看退路 */
export function budget(hc = navigator.hardwareConcurrency || 4, sab = hasShared(), force?: string | null): Budget {
  let [, physics, calc] = TABLE.find(r => hc >= r[0])!, load = Math.max(1, Math.min(6, (hc >> 1) - 1)); if (!sab) physics = 1, calc = 0; // 载入用转移所有权就行，没有共享内存照样并行
  if (force) { const f = force.split(',').map(Number); if (f[0] > 0) physics = sab ? f[0] : 1; if (f[1] >= 0) calc = sab ? f[1] : 0; if (f[2] > 0) load = f[2]; } return { hc, sab, physics, calc, load };
}
