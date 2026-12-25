// 尘潮的到达场：从塌的那栋楼脚下往外，在 1 米一格的图上找绕开楼的最短路。纯函数，放在 Worker 里算（arrive.worker.ts），主线程只收结果。
export const N = 128;
/** 中心 x、z，半宽 x、z，绕 +Y 的角度 */ export type Box = [number, number, number, number, number];
export interface Field { /** 左下角的世界坐标 */ x0: number; z0: number; /** 每格四个半精度数：折算路程（窄街打折，越小到得越早）、真路程、撞墙抬升、街有多窄。楼里面路程是 9999 */ d: Uint16Array }

const F = new Float32Array(1), I = new Uint32Array(F.buffer);
export function half(v: number) { F[0] = v; const x = I[0], s = (x >>> 16) & 0x8000, e = (x >>> 23) & 255; if (e < 103) return s; if (e < 113) return s | ((0x0400 | (x & 0x7fffff) >>> 13) >>> (113 - e)); if (e > 142) return s | 0x7bff; return s | ((e - 112) << 10) | ((x & 0x7fffff) >>> 13); }
export function unhalf(h: number) { const e = (h >>> 10) & 31, m = h & 1023, v = e ? (1 + m / 1024) * 2 ** (e - 15) : m / 1024 * 2 ** -14; return h & 0x8000 ? -v : v; }

/** 某点在不在盒子里（外扩 pad 米） */
const hit = (b: Box, x: number, z: number, pad: number) => { const c = Math.cos(b[4]), s = Math.sin(b[4]), dx = x - b[0], dz = z - b[1]; return Math.abs(dx * c - dz * s) <= b[2] + pad && Math.abs(dx * s + dz * c) <= b[3] + pad; };

export function arrive(walls: Box[], src: Box): Field {
  const x0 = Math.round(src[0]) - N / 2, z0 = Math.round(src[1]) - N / 2, M = N * N, solid = new Uint8Array(M), S = new Float32Array(M).fill(1e9), D = new Float32Array(M).fill(1e9);
  for (const b of walls) { const r = Math.hypot(b[2], b[3]) + 1; const i0 = Math.max(0, Math.floor(b[0] - r - x0)), i1 = Math.min(N - 1, Math.ceil(b[0] + r - x0)), j0 = Math.max(0, Math.floor(b[1] - r - z0)), j1 = Math.min(N - 1, Math.ceil(b[1] + r - z0)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (hit(b, x0 + i + .5, z0 + j + .5, .42)) solid[j * N + i] = 1; }
  // 离墙多远（两遍扫，够用）：街窄的地方尘挤着走，快、厚
  const W = new Float32Array(M); for (let i = 0; i < M; i++) W[i] = solid[i] ? 0 : 40; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const c = j * N + i; if (i) W[c] = Math.min(W[c], W[c - 1] + 1); if (j) { W[c] = Math.min(W[c], W[c - N] + 1); if (i) W[c] = Math.min(W[c], W[c - N - 1] + 1.414); if (i < N - 1) W[c] = Math.min(W[c], W[c - N + 1] + 1.414); } }
  for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) { const c = j * N + i; if (i < N - 1) W[c] = Math.min(W[c], W[c + 1] + 1); if (j < N - 1) { W[c] = Math.min(W[c], W[c + N] + 1); if (i < N - 1) W[c] = Math.min(W[c], W[c + N + 1] + 1.414); if (i) W[c] = Math.min(W[c], W[c + N - 1] + 1.414); } }
  const Q: number[][] = Array.from({ length: 4096 }, () => []), nb: [number, number, number][] = []; for (let a = -2; a < 3; a++) for (let b = -2; b < 3; b++) if ((a || b) && (Math.abs(a) < 2 && Math.abs(b) < 2 || Math.abs(a) + Math.abs(b) === 3)) nb.push([a, b, Math.hypot(a, b)]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (hit(src, x0 + i + .5, z0 + j + .5, .6)) { const c = j * N + i; if (solid[c] && !hit(src, x0 + i + .5, z0 + j + .5, -1)) continue; solid[c] = 0; S[c] = D[c] = 0; Q[0].push(c); }
  // 沿途累加的“折算路程”：两边是墙的地方一米只算 0.68 米；真路程另记，浓度和高度照它减
  for (let q = 0; q < 4096; q++) for (let h = 0; h < Q[q].length; h++) { const c = Q[q][h]; if (S[c] * 24 < q - 1) continue; const i = c % N, j = (c / N) | 0; for (const [a, b, w] of nb) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= N || z >= N) continue; const e = z * N + x; if (solid[e] || solid[j * N + x] || solid[z * N + i]) continue; if (Math.abs(a) === 2 && solid[j * N + i + a / 2] || Math.abs(b) === 2 && solid[(j + b / 2) * N + i]) continue; const n = Math.max(0, Math.min(1, (13 - W[e]) / 9)), d = S[c] + w * (1 - .32 * n); if (d < S[e] - 1e-4) { S[e] = d; D[e] = D[c] + w; Q[Math.min(4095, (d * 24) | 0)].push(e); } } }
  // 墙格子拿旁边最近的数顶上，不然双线性取样会把 9999 混进墙根
  const S1 = S.slice(), D1 = D.slice(); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const c = j * N + i; if (S[c] < 1e8) continue; let m = 1e9, k = -1; for (let a = -2; a < 3; a++) for (let b = -2; b < 3; b++) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= N || z >= N) continue; const e = z * N + x, d = S[e] + Math.hypot(a, b); if (d < m) { m = d; k = e; } } if (k >= 0 && m < 1e8) { S1[c] = S[k] + .5; D1[c] = D[k] + .5; } }
  const d = new Uint16Array(M * 4), U = new Float32Array(M); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = j * N + i; let up = 0; if (S1[c] < 1e8 && D1[c] > 1) for (let r = 1; r < 6; r++) for (let k = 0; k < 4; k++) { const a = k === 0 ? 1 : k === 1 ? -1 : 0, b = k === 2 ? 1 : k === 3 ? -1 : 0, x = i + a * r, z = j + b * r; if (x < 0 || z < 0 || x >= N || z >= N || !solid[z * N + x]) continue; const u = i - a, v = j - b; if (u < 0 || v < 0 || u >= N || v >= N) continue; const g = D1[c] - D1[v * N + u]; if (g > .3 && g < 2) up = Math.max(up, (1 - (r - 1) / 5) * Math.min(1, g)); } U[c] = up; } // 迎着墙的那一侧抬
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const c = j * N + i; let up = 0, k = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const x = i + a, z = j + b; if (x >= 0 && z >= 0 && x < N && z < N) { up += U[z * N + x]; k++; } } up /= k;
    const n = Math.max(0, Math.min(1, (13 - W[c]) / 9)), far = S1[c] > 1e8; d[c * 4] = half(far ? 9999 : S1[c]); d[c * 4 + 1] = half(far ? 9999 : D1[c]); d[c * 4 + 2] = half(up); d[c * 4 + 3] = half(n); }
  return { x0, z0, d };
}
