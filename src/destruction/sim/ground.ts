// 高度图 → 尽量少的盒子：降到 0.5 米一格、按 4 厘米分级，再用尽量大的矩形盖住同高的格子（允许重叠）。盒子比高度场碰撞便宜得多
export function groundBoxes(g: { x0: number; z0: number; step: number; nx: number; nz: number; y: ArrayLike<number>; scale: number }): number[][] {
  const m = Math.max(1, Math.round(0.5 / g.step)), nx = Math.floor((g.nx - 1) / m), nz = Math.floor((g.nz - 1) / m), c = m * g.step, L = new Int16Array(nx * nz), done = new Uint8Array(nx * nz), out: number[][] = [], Q = 0.0375;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { let s = 0; for (let b = 0; b <= m; b++) for (let a = 0; a <= m; a++) s += g.y[(j * m + b) * g.nx + i * m + a]; const h = s / (m + 1) ** 2 * g.scale; L[j * nx + i] = h > 0.03 ? Math.round(h / Q) : 0; }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const v = L[j * nx + i]; if (v <= 0 || done[j * nx + i]) continue; let bx0 = i, bx1 = i, bj0 = j, bj1 = j, best = 0;
    // 从这格的上沿往下扫，每多一行取公共宽度，挑面积最大的
    let top = j; while (top > 0 && L[(top - 1) * nx + i] === v) top--; for (const s of top < j ? [j, top, (j + top) >> 1] : [j]) { let l = 0, r = nx - 1; for (let k = s; k < nz && L[k * nx + i] === v; k++) { let a = i, b = i; while (a > l && L[k * nx + a - 1] === v) a--; while (b < r && L[k * nx + b + 1] === v) b++; l = a; r = b; if (k < j) continue; const A = (r - l + 1) * (k - s + 1); if (A > best) { best = A; bx0 = l; bx1 = r; bj0 = s; bj1 = k; } } }
    for (let b = bj0; b <= bj1; b++) for (let a = bx0; a <= bx1; a++) done[b * nx + a] = 1; if (best < 3) continue; const w = bx1 - bx0 + 1, d = bj1 - bj0 + 1; out.push([g.x0 + (bx0 + w / 2) * c, g.z0 + (bj0 + d / 2) * c, w * c / 2, d * c / 2, v * Q]);
  } return out;
}
