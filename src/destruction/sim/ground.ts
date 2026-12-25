// 高度图 → 互不重叠的盒子，再按 20 米一块分组。整个街区并成一个碰撞体的话，每个活动块每步都要去翻一遍整张表，
// 重叠的大盒子还会把同一处接触算上几十次，实测占解算时间的三分之二。
type G = { x0: number; z0: number; step: number; nx: number; nz: number; y: ArrayLike<number>; scale: number };
/** 每个盒子 5 个数：中心 x、z，半宽，半深，顶面高 */
export function groundBoxes(g: G): number[][] {
  const m = Math.max(1, Math.round(0.5 / g.step)), nx = Math.floor((g.nx - 1) / m), nz = Math.floor((g.nz - 1) / m), c = m * g.step, L = new Int16Array(nx * nz), out: number[][] = [], Q = 0.0375;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { let s = 0; for (let b = 0; b <= m; b++) for (let a = 0; a <= m; a++) s += g.y[(j * m + b) * g.nx + i * m + a]; const h = s / (m + 1) ** 2 * g.scale; L[j * nx + i] = h > 0.03 ? Math.round(h / Q) : 0; }
  // 从左上角起，每次取能盖住的最大矩形（不跨块），盖过的清零
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const v = L[j * nx + i]; if (v <= 0) continue; const T = Math.round(20 / c), i1 = Math.min(nx, (Math.floor(i / T) + 1) * T), j1 = Math.min(nz, (Math.floor(j / T) + 1) * T); let r = i; while (r + 1 < i1 && L[j * nx + r + 1] === v) r++; let best = 0, bw = 1, bh = 1, w = r - i + 1;
    for (let k = j; k < j1; k++) { let a = 0; while (a < w && L[k * nx + i + a] === v) a++; if (!a) break; w = a; if (w * (k - j + 1) > best) { best = w * (k - j + 1); bw = w; bh = k - j + 1; } }
    for (let b = 0; b < bh; b++) for (let a = 0; a < bw; a++) L[(j + b) * nx + i + a] = 0; if (best < 2) continue; out.push([g.x0 + (i + bw / 2) * c, g.z0 + (j + bh / 2) * c, bw * c / 2, bh * c / 2, v * Q]);
  } return out;
}
/** 按中心所在的 20 米格分组 */
export function tiles<T>(L: T[], x: (v: T) => number, z: (v: T) => number): T[][] { const M = new Map<number, T[]>(); for (const v of L) { const k = Math.floor(x(v) / 20) * 4096 + Math.floor(z(v) / 20); let g = M.get(k); if (!g) M.set(k, g = []); g.push(v); } return [...M.values()]; }
