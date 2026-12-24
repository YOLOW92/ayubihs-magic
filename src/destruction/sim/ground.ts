// 高度图 → 尽量少的盒子：先降到 0.5 米一格、按 3 厘米分级，再贪心合并成矩形。盒子比高度场碰撞便宜得多
export function groundBoxes(g: { x0: number; z0: number; step: number; nx: number; nz: number; y: ArrayLike<number>; scale: number }): number[][] {
  const m = Math.max(1, Math.round(0.5 / g.step)), nx = Math.floor((g.nx - 1) / m), nz = Math.floor((g.nz - 1) / m), c = m * g.step, L = new Int16Array(nx * nz), out: number[][] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { let s = 0; for (let b = 0; b <= m; b++) for (let a = 0; a <= m; a++) s += g.y[(j * m + b) * g.nx + i * m + a]; const h = s / (m + 1) ** 2 * g.scale; L[j * nx + i] = h > 0.03 ? Math.round(h / 0.03) : 0; }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const v = L[j * nx + i]; if (v <= 0) continue; let w = 1; while (i + w < nx && L[j * nx + i + w] === v) w++; let d = 1; grow: while (j + d < nz) { for (let a = 0; a < w; a++) if (L[(j + d) * nx + i + a] !== v) break grow; d++; }
    for (let b = 0; b < d; b++) for (let a = 0; a < w; a++) L[(j + b) * nx + i + a] = 0; out.push([g.x0 + (i + w / 2) * c, g.z0 + (j + d / 2) * c, w * c / 2, d * c / 2, v * 0.03]);
  } return out;
}
