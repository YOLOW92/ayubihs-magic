// 烟尘用的四通道三维噪声（64 立方，可平铺）。node assets-src/fx/v2/dust3.mjs
// R 大包（翻滚的菜花团）  G 细碎的边  B 这一点朝天光有多敞（沿“上偏西”走过去累积的 R，事先积好，画的时候不用再往光那边看一眼）  A 很缓的浓淡，撕缝用
import { writeFileSync } from 'fs';
const N = 64, M = N ** 3, W = (v, c) => ((v % c) + c) % c, at = (a, x, y, z) => a[(W(z, N) * N + W(y, N)) * N + W(x, N)];
const lcg = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
function worley(c, seed) { // 1 = 团心，0 = 缝
  const r = lcg(seed), p = new Float32Array(c ** 3 * 3).map(r), o = new Float32Array(M);
  for (let k = 0, i = 0; k < N; k++) for (let j = 0; j < N; j++) for (let h = 0; h < N; h++, i++) { const x = h / N * c, y = j / N * c, z = k / N * c, X = x | 0, Y = y | 0, Z = z | 0; let m = 9; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let d = -1; d < 2; d++) { const q = ((W(Z + d, c) * c + W(Y + b, c)) * c + W(X + a, c)) * 3, u = X + a + p[q] - x, v = Y + b + p[q + 1] - y, w = Z + d + p[q + 2] - z; m = Math.min(m, u * u + v * v + w * w); } o[i] = 1 - Math.min(1, Math.sqrt(m)); } return o;
}
function perlin(c, seed) {
  const r = lcg(seed), g = new Float32Array(c ** 3 * 3); for (let i = 0; i < c ** 3; i++) { const z = r() * 2 - 1, a = r() * 6.2832, s = Math.sqrt(1 - z * z); g[i * 3] = Math.cos(a) * s; g[i * 3 + 1] = Math.sin(a) * s; g[i * 3 + 2] = z; } const o = new Float32Array(M), f = t => t * t * t * (t * (t * 6 - 15) + 10);
  for (let k = 0, i = 0; k < N; k++) for (let j = 0; j < N; j++) for (let h = 0; h < N; h++, i++) { const x = h / N * c, y = j / N * c, z = k / N * c, X = x | 0, Y = y | 0, Z = z | 0, u = x - X, v = y - Y, w = z - Z; let s = 0; for (let e = 0; e < 8; e++) { const a = e & 1, b = e >> 1 & 1, d = e >> 2, q = ((W(Z + d, c) * c + W(Y + b, c)) * c + W(X + a, c)) * 3; s += (g[q] * (u - a) + g[q + 1] * (v - b) + g[q + 2] * (w - d)) * (a ? f(u) : 1 - f(u)) * (b ? f(v) : 1 - f(v)) * (d ? f(w) : 1 - f(w)); } o[i] = s; } return o;
}
const mix = (L) => { const o = new Float32Array(M); for (const [a, w] of L) for (let i = 0; i < M; i++) o[i] += a[i] * w; return o; };
/** 按名次拉平成 0..1 均匀分布：着色器里的门限直接等于“多少地方过线” */
const flat = a => { const ix = Uint32Array.from(a, (_, i) => i).sort((x, y) => a[x] - a[y]), o = new Float32Array(M); ix.forEach((i, k) => { o[i] = k / (M - 1); }); return o; };
const norm = a => { let l = 1e9, h = -1e9; for (const v of a) { l = Math.min(l, v); h = Math.max(h, v); } return a.map(v => (v - l) / (h - l)); };
const R = norm(mix([[worley(4, 11), .62], [worley(9, 77), .27], [worley(18, 5), .11]])), G = norm(mix([[worley(8, 31), .55], [worley(16, 91), .3], [perlin(16, 7), .25]])), A = flat(mix([[perlin(3, 3), 1], [perlin(6, 19), .5], [perlin(12, 23), .22]]));
const L = [-.42, .84, .34], B = new Float32Array(M), S = [1.5, 3, 5, 7.5, 10.5]; // 往天光方向走五步（64 格 = 18 米时约 0.4 到 3 米）
for (let k = 0, i = 0; k < N; k++) for (let j = 0; j < N; j++) for (let h = 0; h < N; h++, i++) { let s = 0; for (const d of S) s += Math.max(0, at(R, Math.round(h + L[0] * d), Math.round(j + L[1] * d), Math.round(k + L[2] * d)) - .36) * (d < 4 ? 1.2 : 1); B[i] = Math.exp(-s * 1.15) * (.55 + .45 * Math.min(1, R[i] * 1.6)); }
const Bf = flat(B), out = new Uint8Array(M * 4); for (let i = 0; i < M; i++) { out[i * 4] = R[i] * 255; out[i * 4 + 1] = G[i] * 255; out[i * 4 + 2] = (Bf[i] * .5 + norm1(B[i]) * .5) * 255; out[i * 4 + 3] = A[i] * 255; }
function norm1(v) { return Math.min(1, v * 1.25); }
const q = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(a.length * p)]; console.log('R 分位', [.1, .3, .5, .7, .9].map(p => q(R, p).toFixed(2)).join(' '), 'G', [.1, .5, .9].map(p => q(G, p).toFixed(2)).join(' '));
writeFileSync(new URL('../../../public/assets/fx/v2/dust3.bin', import.meta.url), out);
