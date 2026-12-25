// 块度统计（docs/FX.md 9.8）：废墟里大板、中块、细料各占多少。按质量和个数。目标：1 米以上 45 到 60%，0.3 到 1 米 25 到 35%，更小的 15 到 25%。
export interface Census { /** 按质量的百分比：大于 1 米、0.3 到 1 米、小于 0.3 米（含细料） */ mass: [number, number, number]; count: [number, number, number]; tonnes: number; bodies: number }
/** 尺寸按体积折算的边长取，不取最长边：一根细钢筋再长也不算大块 */
export function census(L: Iterable<{ size: number; kg: number }>, fineKg: number): Census { const m = [0, 0, fineKg], c: [number, number, number] = [0, 0, 0]; let all = fineKg, n = 0; for (const q of L) { const k = q.size >= 1 ? 0 : q.size >= 0.3 ? 1 : 2; m[k] += q.kg; c[k]++; all += q.kg; n++; } const p = (x: number) => +(100 * x / Math.max(1, all)).toFixed(1); return { mass: [p(m[0]), p(m[1]), p(m[2])], count: c, tonnes: +(all / 1000).toFixed(1), bodies: n }; }
