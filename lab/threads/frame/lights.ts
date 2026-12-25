// 灯进格子：整张重排的那一下（几帧一次）。每格留最亮的八盏，算法原样来自 src/render/lights.ts 的 put()。亮度、贴图里每盏灯的数据仍在主线程写。
import type { F32, F64 } from './place';
export const GRID = 64, CELL = 4, MAXL = 192;
/** 输入 I：几盏、弱多少倍不进、爆炸那类弱多少倍不进、多亮算爆炸、最多留几盏、这批是不是瞬时灯 */
export const G_ = { N: 0, CUT: 1, BURST: 2, HOT: 3, CAP: 4, FLASH: 5, SIZE: 6 } as const;
export interface GridTable { I: F64; /** 每盏六个数：x z 半径 亮度 号 是不是投影灯，已经从亮到暗排好 */ L: F64; grid: Uint8Array; W: F32 }
export interface GridData { /** 常亮灯排好的底图，只有它们变了主线程才改 */ base: Uint8Array; baseW: F32; T: GridTable }
export const lights = ({ base, baseW, T }: GridData) => () => { T.grid.set(base); T.W.set(baseW); const { I, L } = T; for (let q = 0, n = I[G_.N]; q < n; q++) { const o = q * 6; putLight(L[o], L[o + 1], L[o + 2], L[o + 3], L[o + 4], L[o + 5] > 0, T.grid, T.W, I[G_.CUT], I[G_.BURST], I[G_.HOT], I[G_.CAP], I[G_.FLASH] > 0); } };
const HALF = GRID * CELL / 2;
export function putLight(px: number, pz: number, r: number, k: number, i: number, h: boolean, grid: Uint8Array, W: F32, cut: number, burst: number, HOT: number, cap: number, hot: boolean) {
  const x0 = Math.max(0, Math.floor((px - r + HALF) / CELL)), x1 = Math.min(GRID - 1, Math.floor((px + r + HALF) / CELL)), z0 = Math.max(0, Math.floor((pz - r + HALF) / CELL)), z1 = Math.min(GRID - 1, Math.floor((pz + r + HALF) / CELL));
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const dx = Math.max(0, Math.abs((x + .5) * CELL - HALF - px) - CELL / 2), dz = Math.max(0, Math.abs((z + .5) * CELL - HALF - pz) - CELL / 2), d2 = dx * dx + dz * dz; if (d2 > r * r) continue;
    const w = k / (d2 + 4) * (1 - d2 / (r * r)), c = (z * GRID + x) * 8, g = z * GRID * 16 + x * 16; if (w < .02 && !h || w < W[c] * (hot || W[c] > HOT ? burst : cut)) continue; let s = 0; while (s < 8 && W[c + s] >= w) s++; if (s === 8) continue;
    for (let t = 7; t > s; t--) { W[c + t] = W[c + t - 1]; grid[g + t] = grid[g + t - 1]; } W[c + s] = w; grid[g + s] = i;
    if (hot && s === 0) for (let t = 7; t > 0 && (t >= cap || W[c + t] < w * burst); t--) { grid[g + t] = 255; W[c + t] = 0; }
  }
}
