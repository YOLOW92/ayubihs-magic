// 钢筋吊着断板（docs/FX.md 9.4）。这里都是纯函数：在哪儿拴、多长、拉多狠会断。约束由 ruin/sim.ts 在物理线程里建。
/** 每根钢筋拉断要多少牛 */ export const BAR = 60000;
export interface Tie { /** 两个拴点，断边两侧各偏一点，板子就像合页一样折下来，不会绕着一个点乱转 */ at: [number, number, number][]; /** 露出来的钢筋多长（米） */ L: number; /** 每个拴点几根 */ bars: number; /** 撑几秒后疲劳拉断，Infinity 是一直吊着 */ life: number }
/** c、h：断下来的和还站着的，各给 [中心 3, 半边长 3]，同一个（件的）坐标系，都横平竖直。r 是随机数。挨不着返回 null */
export function tie(c: ArrayLike<number>, h: ArrayLike<number>, mass: number, r: () => number): Tie | null {
  const lo = [0, 0, 0], hi = [0, 0, 0]; let gap = -1; for (let k = 0; k < 3; k++) { lo[k] = Math.max(c[k] - c[k + 3], h[k] - h[k + 3]); hi[k] = Math.min(c[k] + c[k + 3], h[k] + h[k + 3]); if (lo[k] - hi[k] > 0.08) return null; if (lo[k] - hi[k] > gap) gap = lo[k] - hi[k]; if (hi[k] < lo[k]) lo[k] = hi[k] = (lo[k] + hi[k]) / 2; }
  // 接缝最长的那个方向上取两点
  let ax = 0; for (let k = 1; k < 3; k++) if (hi[k] - lo[k] > hi[ax] - lo[ax]) ax = k; const w = hi[ax] - lo[ax]; if (w < 0.25) return null; const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], at: [number, number, number][] = [];
  const two = w > 0.55 && r() < 0.8; for (const s of two ? [-1, 1] : [r() < 0.5 ? -0.5 : 0.5]) { const p = [...mid] as [number, number, number]; p[ax] += s * w * (0.24 + 0.16 * r()); at.push(p); }
  return { at, L: 0.14 + 0.32 * r() * r(), bars: Math.min(3, Math.max(1, Math.round(w * 1.6 / at.length))), life: r() < (mass > 1200 ? 0.15 : 0.4) ? Infinity : 1.2 + 7 * r() };
}
/** 绷直的那一下多大力：v 是拴点往外跑的速度，m 是千克，share 是分担的拴点数。钢筋有弹性，按零点零三秒停住算，再加上静止时的重量 */
export const pull = (m: number, v: number, share: number) => (m / share) * (Math.max(0, v) / 0.03 + 9.81);
