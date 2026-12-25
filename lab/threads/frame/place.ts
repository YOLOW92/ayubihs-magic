// 碎块摆放：把体的位姿（主线程插值好的 now）乘上每块的本地位姿，写实例矩阵和包围球。只算这一帧动过的体。
// 原来是 体 → 件的数组 → 槽位；这里反过来，每个槽位记着自己归哪个体，线程从头到尾扫一遍在用的槽位。
import { pmul } from '../../destruction/sim/math';
export type F32 = Float32Array; export type F64 = Float64Array; export type I32 = Int32Array;
export interface PlaceBatch { /** 在用的槽位挨着排 */ on: I32; /** 每个槽位归哪个体，-1 不归 */ body: I32; /** 0 以上是第几件（乘本地位姿），-1 单块直接用体的位姿，-2 整层合并的网格（不缩放） */ part: I32; geo: I32; /** 每种形状的包围球 */ gs: F64; m: F32; sph: F32; /** 脏行 */ row: Uint8Array }
export interface PlaceData { now: F64; loc: F64; /** 每个体最后一次动是哪一帧 */ moved: I32; /** 见 P_ */ P: I32; B: [PlaceBatch, PlaceBatch] }
/** STAMP 这一帧的号；SHOWN、PER 每批各一；LO、HI 是结果：脏行范围；STOP 掉队时叫停；N 写了几块 */
export const P_ = { STAMP: 0, SHOWN: 1, PER: 3, STOP: 5, LO: 8, HI: 10, N: 12 } as const;
/** 写一格：位姿从 p7 第 i 格起，k 是统一缩放。PartBatch.placeAt 也用它 */
export function putSlot(m: F32, sph: F32, geo: I32, G: F64, s: number, p7: F64, i: number, k: number) {
  const x = p7[i], y = p7[i + 1], z = p7[i + 2], qx = p7[i + 3], qy = p7[i + 4], qz = p7[i + 5], qw = p7[i + 6], o = s * 16, x2 = qx + qx, y2 = qy + qy, z2 = qz + qz, xx = qx * x2, xy = qx * y2, xz = qx * z2, yy = qy * y2, yz = qy * z2, zz = qz * z2, wx = qw * x2, wy = qw * y2, wz = qw * z2;
  m[o] = (1 - yy - zz) * k; m[o + 1] = (xy + wz) * k; m[o + 2] = (xz - wy) * k; m[o + 3] = 0; m[o + 4] = (xy - wz) * k; m[o + 5] = (1 - xx - zz) * k; m[o + 6] = (yz + wx) * k; m[o + 7] = 0; m[o + 8] = (xz + wy) * k; m[o + 9] = (yz - wx) * k; m[o + 10] = (1 - xx - yy) * k; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
  const g = geo[s] * 4, cx = G[g], cy = G[g + 1], cz = G[g + 2], p = s * 4; sph[p] = m[o] * cx + m[o + 4] * cy + m[o + 8] * cz + x; sph[p + 1] = m[o + 1] * cx + m[o + 5] * cy + m[o + 9] * cz + y; sph[p + 2] = m[o + 2] * cx + m[o + 6] * cy + m[o + 10] * cz + z; sph[p + 3] = G[g + 3] * k;
}
const T = new Float64Array(7);
export function place(D: PlaceData) { return () => { one(D, 0); one(D, 1); }; }
function one(D: PlaceData, w: number) {
  const { now: N, loc: L, moved, P } = D, { on, body, part, geo, gs, m, sph, row } = D.B[w], all = P[P_.SHOWN + w], per = P[P_.PER + w], st = P[P_.STAMP]; let lo = 1e9, hi = -1, n = 0;
  for (let q = 0; q < all; q++) {
    const s = on[q], b = body[s]; if (b < 0 || moved[b] !== st) continue; if (Atomics.load(P, P_.STOP)) return; const j = b * 8, p = part[s];
    if (p < 0) putSlot(m, sph, geo, gs, s, N, j, p === -1 ? N[j + 7] : 1); else { pmul(T, 0, N, j, L, p * 7); putSlot(m, sph, geo, gs, s, T, 0, N[j + 7]); }
    const r = (s / per) | 0; row[r] = 1; if (r < lo) lo = r; if (r > hi) hi = r; n++;
  }
  if (Atomics.load(P, P_.STOP)) return; P[P_.LO + w] = lo; P[P_.HI + w] = hi; P[P_.N + w] = n;
}
