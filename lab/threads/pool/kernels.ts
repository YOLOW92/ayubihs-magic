// 测试和跑分用的几个函数。接进游戏时在 src/core/calc/kernels.ts 里写一张同样的表，页面和 Worker 都引它
import { task, type Kernels } from './pool';
const env = globalThis as unknown as { __bad?: { mode: string; ms: number; every: number }; __k?: number };
/** 只在 Worker 里捣乱：抛错、磨蹭、死循环。页面里没有 __bad，所以主线程自己算总是对的 */
const mischief = () => { const b = env.__bad; if (!b) return; const k = env.__k = (env.__k ?? 0) + 1; if (k % b.every) return; if (b.mode === 'throw') throw new Error('故意的'); if (b.mode === 'hang') for (;;); const t = performance.now() + b.ms; while (performance.now() < t); };
/** 碎块摆放的样子：两份快照之间插值，拼成 4×4 矩阵。6000 件约等于乱战时的量 */
export const place = task({ name: 'place', grain: 256, in: [['k', Float32Array, 1], ['a', Float32Array, 8192 * 7], ['b', Float32Array, 8192 * 7]], out: [['mat', Float32Array, 8192 * 16]],
  run({ in: { a, b, k: K }, out: { mat: M } }, from, to) {
    const k = K[0], h = 1 - k; for (let i = from; i < to; i++) {
      const j = i * 7, o = i * 16; let x = a[j + 3], y = a[j + 4], z = a[j + 5], w = a[j + 6]; const X = b[j + 3], Y = b[j + 4], Z = b[j + 5], W = b[j + 6], s = x * X + y * Y + z * Z + w * W < 0 ? -k : k; x = x * h + X * s; y = y * h + Y * s; z = z * h + Z * s; w = w * h + W * s; const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w || 1); x *= l; y *= l; z *= l; w *= l;
      M[o] = 1 - 2 * (y * y + z * z); M[o + 1] = 2 * (x * y + z * w); M[o + 2] = 2 * (x * z - y * w); M[o + 3] = 0; M[o + 4] = 2 * (x * y - z * w); M[o + 5] = 1 - 2 * (x * x + z * z); M[o + 6] = 2 * (y * z + x * w); M[o + 7] = 0; M[o + 8] = 2 * (x * z + y * w); M[o + 9] = 2 * (y * z - x * w); M[o + 10] = 1 - 2 * (x * x + y * y); M[o + 11] = 0;
      M[o + 12] = a[j] * h + b[j] * k; M[o + 13] = a[j + 1] * h + b[j + 1] * k; M[o + 14] = a[j + 2] * h + b[j + 2] * k; M[o + 15] = 1;
    }
  } });
/** 纯算，不碰内存：一件约 1 微秒，看核数的伸缩 */
export const burn = task({ name: 'burn', grain: 32, in: [['k', Float32Array, 1]], out: [['v', Float64Array, 32768]], run({ in: { k }, out: { v } }, from, to) { for (let i = from; i < to; i++) { let x = i * 1e-3 + k[0]; for (let j = 0; j < 128; j++) x = x * 0.9999 + 1 / (1 + x * x); v[i] = x; } } });
/** 带上一次状态的（布料那种）：每一点看左右邻居。只有一整块，因为要按次序算 */
export const rope = task({ name: 'rope', grain: 4096, in: [['wind', Float32Array, 1]], out: [['p', Float32Array, 2048], ['v', Float32Array, 2048]],
  run({ in: { wind }, prev, out }, from, to) { mischief(); const p = prev.p, v = prev.v, q = out.p, u = out.v; for (let i = from; i < to; i++) { const a = p[i ? i - 1 : 0], b = p[i + 1 < to ? i + 1 : i]; u[i] = (v[i] + ((a + b) * 0.5 - p[i]) * 0.4 + wind[0] * Math.sin(i * 0.1)) * 0.98; } for (let i = from; i < to; i++) q[i] = p[i] + u[i]; } });
/** 分好多块、会捣乱的 */
export const mash = task({ name: 'mash', grain: 64, in: [['k', Float32Array, 1]], out: [['v', Float64Array, 8192]], run({ in: { k }, prev, out: { v } }, from, to) { mischief(); for (let i = from; i < to; i++) v[i] = prev.v[i] * 0.5 + Math.sqrt(i + k[0]); } });
/** 等前两件都好了再算 */
export const join = task({ name: 'join', grain: 128, in: [['k', Float32Array, 1]], out: [['v', Float64Array, 8192]], run({ in: { k }, deps, out: { v } }, from, to) { const a = deps[0].v as Float64Array, b = deps[1].p as Float32Array; for (let i = from; i < to; i++) v[i] = a[i] * k[0] + b[i & 2047]; } });
/** 空活，量收发要多久 */
export const nil = task({ name: 'nil', grain: 1, in: [], out: [['v', Int32Array, 64]], run({ out: { v } }, from, to) { for (let i = from; i < to; i++) v[i]++; } });
/** 读物理那边的环：一格 8192 个数，全是同一个编号，读到两种就是撕了 */
export const RINGK = 4, RINGW = 8192, ringSpec = [['ctl', Int32Array, 32], ['d', Int32Array, RINGK * RINGW]] as const;
export const torn = task({ name: 'torn', grain: 1024, in: [['slot', Int32Array, 1]], ext: ringSpec, out: [['bad', Int32Array, RINGW]], run({ in: { slot }, ext: { d }, out: { bad } }, from, to) { const o = slot[0] * RINGW, s = d[o]; for (let i = from; i < to; i++) bad[i] = d[o + i] === s ? s : -1; } });
export const kernels: Kernels = { place, burn, rope, mash, join, nil, torn };
