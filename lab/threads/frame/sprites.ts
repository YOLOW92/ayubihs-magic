// 特效面片：按机位算占屏多大、挑、排、装箱，顺带把贴脸的几张换成高斯尘团。算法原样来自 src/fx/sprites.ts 的 end()，参数和结果改成一张表。
import type { F32, F64 } from './place';
export const MAX_SPRITES = 900, DRAWN = 200, STRIDE = 32, HAZE = 10;
/** 输入：0 观察矩阵 16，16 投影矩阵 16，32 机位 3，35 几张，36 填充预算，37 是不是主画面，38 哪一帧。结果 R：0 画几张，1 占屏，2 尘团几个，3 色调 3，6 起尘团每个 6 个数（心 3、浓度、横竖半径倒数），66 起深浅 */
export interface SprView { I: F64; R: F64; out: F32 }
export const I_ = { VIEW: 0, PROJ: 16, EYE: 32, N: 35, BUDGET: 36, MAIN: 37, FRAME: 38, SIZE: 39 } as const, RN = 6 + HAZE * 7;
export const sprites = (D: { data: F32; V: SprView }) => () => pick(D.data, D.V);
let TW = 0, hzN = 0; const hz = new Float32Array(HAZE), k = new Float32Array(MAX_SPRITES), ix = new Uint16Array(MAX_SPRITES), cov = new Float32Array(MAX_SPRITES), FADE = new Float32Array(MAX_SPRITES), IMP = new Float32Array(MAX_SPRITES), PACK = new Uint32Array(MAX_SPRITES);
/** 离镜头太近、已经淡出的那一张，换成一团高斯尘 */
function fog(d: F32, R: F64, o: number, w: number, cx: number, cy: number, cz: number, ex: number, ey: number) {
  const sx = Math.max(ex * .30, .3), sy = Math.max(ey * .34, .3), rho = Math.min(d[o + 19], 1.1) * w * 1.05 / (sx * 2.5), f = rho * sx; if (f < .01) return; let k = hzN < HAZE ? hzN++ : -1; if (k < 0) { let m = 0; for (let i = 1; i < HAZE; i++) if (hz[i] < hz[m]) m = i; if (hz[m] >= f) return; k = m; }
  hz[k] = f; const r = 6 + k * 7; R[r] = cx; R[r + 1] = cy; R[r + 2] = cz; R[r + 3] = rho; R[r + 4] = 1 / sx; R[r + 5] = 1 / sy; R[r + 6] = d[o + 17] < .12 ? 0 : 1; const q = d[o + 17] < .12 ? 0 : f; TW += q; R[3] += d[o + 16] * q; R[4] += d[o + 17] * q; R[5] += d[o + 18] * q;
}
function pick(d: F32, V: SprView) {
  const { I, R, out: q } = V, N = I[I_.N], budget = I[I_.BUDGET], main = I[I_.MAIN] > 0, e = I, p0 = I[16], p5 = I[21], f = p5, as = f / p0, X = I[32], Y = I[33], Z = I[34]; let n = 0, total = 0; if (main) { hzN = 0; TW = 0; R[3] = R[4] = R[5] = 0; }
  for (let i = 0; i < N; i++) {
    const o = i * STRIDE, lay = d[o + 8], lie = d[o + 28] < 0, ex = d[o + 4] * (d[o + 14] - d[o + 12]), ey = d[o + 5] * (d[o + 15] - d[o + 13]), x = d[o], y = lie ? d[o + 1] : d[o + 1] + ((d[o + 13] + d[o + 15]) * .5 - (d[o + 23] > 0 ? d[o + 23] - 1 : .5)) * d[o + 5], z = d[o + 2], vz = -(e[2] * x + e[6] * y + e[10] * z + e[14]), up = d[o + 7];
    const dx = X - x, dy = Y - y, dz = Z - z, dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, sy = Math.abs(dy) / dist; let nearK = 1, vis = 1; if (!main && Math.max(ex, ey) < dist * .10) continue; // 倒影里不画小的
    if (!lie && lay >= 0) { const qy = Math.max(Math.abs(dy) - ey * .42 * up, 0), nk = Math.hypot(dx, qy, dz) / Math.max(.5 * (up * ex + (1 - up) * Math.max(ex, ey)), .05); if (nk < 1.25) { nearK = nk < .45 ? 0 : (nk - .45) / .8; nearK *= nearK * (3 - 2 * nearK); if (main) fog(d, R, o, 1 - nearK, x, y, z, ex, ey); } }
    const w7 = d[o + 31]; if (w7 && !lie) { let t = sy < .34 ? 0 : sy > .74 ? 1 : (sy - .34) / .4; t *= t * (3 - 2 * t); vis = w7 > 0 ? 1 - w7 + w7 * t : 1 + w7 * t; } vis *= nearK; if (vis <= .004) continue;
    const r = Math.max(ex, ey) * .5; if (vz < -r * (lie ? 1 : .3)) continue;
    const vx = e[0] * x + e[4] * y + e[8] * z + e[12], vy = e[1] * x + e[5] * y + e[9] * z + e[13], w = Math.max(vz, .5), sx = vx / w * f / as, py = vy / w * f;
    const ry0 = lie ? ey * .5 * Math.max(sy, .08) : .5 * Math.sqrt(ey * ey * (1 - sy * sy) + ex * ex * sy * sy), hx = ex * .5 / w * f / as, hy = ry0 / w * f, rx = Math.hypot(hx, d[o + 3] ? hy * .3 : 0), ry = Math.hypot(hy, d[o + 3] ? hx * .3 : 0);
    const cx = Math.min(1, sx + rx) - Math.max(-1, sx - rx), cy = Math.min(1, py + ry) - Math.max(-1, py - ry); if (cx <= 0 || cy <= 0) continue;
    cov[i] = cx * cy * .25 * (.3 + .7 * vis); IMP[i] = cov[i] * (d[o + 20] > 0 ? 5 : 1) * Math.min(1, .25 + d[o + 19]); k[i] = (lie ? dist : vz) - d[o + 27]; ix[n++] = i;
  }
  // 先按屏幕面积从大到小累加（发光的多给几倍分量），超预算的（远的、小的）渐隐掉
  sortDesc(n, IMP, 6e5); let m = 0;
  for (let i = 0; i < n && i < DRAWN; i++) { const s = ix[i]; total += cov[s]; const w = Math.min(1 - Math.max(0, Math.min(1, (total - budget * .85) / (budget * .15))), n > DRAWN ? Math.min(1, (DRAWN - i) / 40) : 1); // 名额不够时末尾 40 张渐隐，不突然消失
    if (w <= .01) continue; FADE[s] = w; ix[m++] = s; }
  sortDesc(m, k, 6e3); for (let i = 0; i < m; i++) { const o = i * STRIDE, p = ix[i] * STRIDE, w = FADE[ix[i]]; for (let j = 0; j < STRIDE; j++) q[o + j] = d[p + j]; q[o + 19] *= w; q[o + 20] *= w; }
  R[0] = m; R[1] = Math.min(total, budget); if (main) { R[2] = hzN; if (TW > 0) { const t = 1 / TW; R[3] *= t; R[4] *= t; R[5] *= t; } else { R[3] = .28; R[4] = .275; R[5] = .26; } }
}
/** 按 key 从大到小排：量化成 22 位和下标拼在一个整数里，走原生排序 */
function sortDesc(n: number, key: F32, scale: number) { for (let i = 0; i < n; i++) PACK[i] = (4194303 - Math.max(0, Math.min(4194303, key[ix[i]] * scale | 0))) * 1024 + ix[i]; const a = PACK.subarray(0, n).sort(); for (let i = 0; i < n; i++) ix[i] = a[i] & 1023; }
