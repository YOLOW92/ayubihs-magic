// 可平铺的三维噪声：三档细胞噪声叠起来，像翻滚的烟团。64 立方、单通道。node assets-src/fx/v2/noise3.mjs
import { writeFileSync } from 'fs';
const N = 64, out = new Uint8Array(N ** 3), sum = new Float32Array(N ** 3); let lo = 9, hi = -9;
for (const [c, w, s0] of [[4, .6, 11], [8, .28, 77], [16, .12, 5]]) {
  let s = s0; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, p = new Float32Array(c ** 3 * 3).map(rnd), W = v => (v + c) % c;
  for (let i = 0; i < N ** 3; i++) {
    const x = (i % N) / N * c, y = (Math.floor(i / N) % N) / N * c, z = Math.floor(i / N / N) / N * c, X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let m = 9;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let d = -1; d < 2; d++) { const q = ((W(X + a) * c + W(Y + b)) * c + W(Z + d)) * 3, u = X + a + p[q] - x, v = Y + b + p[q + 1] - y, t = Z + d + p[q + 2] - z; m = Math.min(m, u * u + v * v + t * t); }
    sum[i] += (1 - Math.min(1, Math.sqrt(m))) * w;
  }
}
for (const v of sum) { if (v < lo) lo = v; if (v > hi) hi = v; }
for (let i = 0; i < out.length; i++) out[i] = (sum[i] - lo) / (hi - lo) * 255;
writeFileSync(new URL('../../../public/assets/fx/v2/noise3.bin', import.meta.url), out);
