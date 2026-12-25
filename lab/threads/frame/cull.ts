// 剔除、细节分级、排绘制命令。三个小函数原样来自 src/destruction/batch.ts，只是暂存数组改成每条线程自己一份。
// 主镜头、倒影这两趟的机位在 render() 一开头就能算出来：先发给线程，画到那一趟时核对镜头参数，逐位一样才用，不一样就当场重算。
import type { F32, F64, I32 } from './place';
type U32 = Uint32Array;
/** 批次里长期不换的数组。g0 起点、gn 个数、far 低面数替身，按形状排 */
export interface CullShare { on: I32; sph: F32; geo: I32; far: I32; g0: I32; gn: I32 }
export interface CullOut { st: I32; ct: I32; many: I32; ind: U32; /** 命令条数、件数、索引数、间接表用到哪 */ O: F64 }
/** 一趟：K 是输入（见 K_），每批一份输出 */
export interface CullView { K: F64; B: [CullOut, CullOut] }
export const K_ = { /** 六个面，各四个数 */ PL: 0, EYE: 24, ORTHO: 27, KK: 28, LOD: 29, GROUP: 30, BYTES: 31, /** 每批：在用几个槽位、阴影里多小的不画、版本号 */ SHOWN: 32, MIN: 34, VER: 36, N: 38 } as const;
interface Scratch { num: I32; pos: I32; dist: F32; list: I32; vs: I32; vg: I32; key: F64 }
const mk = (slots: number, geos: number): Scratch => ({ num: new Int32Array(geos), pos: new Int32Array(geos), dist: new Float32Array(geos), list: new Int32Array(geos), vs: new Int32Array(slots), vg: new Int32Array(slots), key: new Float64Array(geos) });
let X: Scratch = mk(1, 1); const M = [0, 0];
export function cull(D: { S: [CullShare, CullShare]; V: CullView }) { return () => { cullOne(D.S[0], D.V.K, 0, D.V.B[0]); cullOne(D.S[1], D.V.K, 1, D.V.B[1]); }; }
export function cullOne(S: CullShare, K: F64, w: number, o: CullOut) {
  if (X.vs.length < S.on.length || X.num.length < S.far.length) X = mk(Math.max(X.vs.length, S.on.length), Math.max(X.num.length, S.far.length));
  const all = K[K_.SHOWN + w], ortho = K[K_.ORTHO] > 0, n = ortho ? cullFlat(K, S.on, all, S.sph, S.geo, S.far, X.num, X.vs, X.vg, X.list, K[K_.MIN + w]) : cullEye(K, S.on, all, S.sph, S.geo, S.far, X.num, X.vs, X.vg, X.list, X.dist, K[K_.EYE], K[K_.EYE + 1], K[K_.EYE + 2], K[K_.KK], K[K_.LOD]);
  o.O[0] = pack(K[K_.GROUP] > 0, ortho, n, M[0], X.list, X.dist, X.num, X.pos, S.g0, S.gn, X.vs, X.vg, o.st, o.ct, o.many, o.ind, K[K_.BYTES], X.key, o.O); o.O[1] = n;
}
/** 平行投影（太阳阴影、俯视高度图）：小件先剔，一律低面数 */
function cullFlat(PL: F64, on: I32, all: number, S: F32, geo: I32, far: I32, num: I32, vs: I32, vg: I32, list: I32, min: number) {
  const a0 = PL[0], b0 = PL[1], c0 = PL[2], d0 = PL[3], a1 = PL[4], b1 = PL[5], c1 = PL[6], d1 = PL[7], a2 = PL[8], b2 = PL[9], c2 = PL[10], d2 = PL[11], a3 = PL[12], b3 = PL[13], c3 = PL[14], d3 = PL[15]; let n = 0, m = 0;
  for (let q = 0; q < all; q++) {
    const s = on[q], p = s * 4, r = S[p + 3]; if (r < min) continue; const x = S[p], y = S[p + 1], z = S[p + 2];
    if (a0 * x + b0 * y + c0 * z + d0 < -r || a1 * x + b1 * y + c1 * z + d1 < -r || a2 * x + b2 * y + c2 * z + d2 < -r || a3 * x + b3 * y + c3 * z + d3 < -r) continue; const g = far[geo[s]]; vs[n] = s; vg[n++] = g; if (num[g]++ === 0) list[m++] = g;
  } M[0] = m; return n;
}
/** 透视：看不清的小件不画，远的换低面数，顺便记每种形状最近的一件多远 */
function cullEye(PL: F64, on: I32, all: number, S: F32, geo: I32, far: I32, num: I32, vs: I32, vg: I32, list: I32, near: F32, cx: number, cy: number, cz: number, kk: number, lf: number) {
  const a0 = PL[0], b0 = PL[1], c0 = PL[2], d0 = PL[3], a1 = PL[4], b1 = PL[5], c1 = PL[6], d1 = PL[7], a2 = PL[8], b2 = PL[9], c2 = PL[10], d2 = PL[11], a3 = PL[12], b3 = PL[13], c3 = PL[14], d3 = PL[15], a4 = PL[16], b4 = PL[17], c4 = PL[18], d4 = PL[19], a5 = PL[20], b5 = PL[21], c5 = PL[22], d5 = PL[23]; let n = 0, m = 0;
  for (let q = 0; q < all; q++) {
    const s = on[q], p = s * 4, x = S[p], y = S[p + 1], z = S[p + 2], r = S[p + 3]; if (a0 * x + b0 * y + c0 * z + d0 < -r || a1 * x + b1 * y + c1 * z + d1 < -r || a2 * x + b2 * y + c2 * z + d2 < -r || a3 * x + b3 * y + c3 * z + d3 < -r || a4 * x + b4 * y + c4 * z + d4 < -r || a5 * x + b5 * y + c5 * z + d5 < -r) continue;
    const dx = x - cx, dy = y - cy, dz = z - cz, e2 = dx * dx + dy * dy + dz * dz; if (r < 0.6 && r * r * kk < e2) continue; let g = geo[s]; if (e2 > (lf + r) * (lf + r)) g = far[g]; vs[n] = s; vg[n++] = g; if (num[g]++ === 0) { list[m++] = g; near[g] = e2; } else if (e2 < near[g]) near[g] = e2;
  } M[0] = m; return n;
}
/** 排成绘制命令。合并时近的形状先画，后面被挡住的像素就不用算了 */
function pack(grouped: boolean, ortho: boolean, n: number, m: number, list: I32, near: F32, num: I32, pos: I32, g0: I32, gn: I32, vs: I32, vg: I32, st: I32, ct: I32, many: I32, ind: U32, bytes: number, KEY: F64, O: F64) {
  let tri = 0; if (!grouped) { for (let k = 0; k < n; k++) { const g = vg[k]; st[k] = g0[g] * bytes; ct[k] = gn[g]; tri += gn[g]; ind[k] = vs[k]; num[g] = 0; } O[2] = tri; O[3] = n; return n; }
  if (!ortho) { for (let d = 0; d < m; d++) KEY[d] = Math.floor(Math.min(near[list[d]], 1e6) * 16) * 65536 + list[d]; KEY.subarray(0, m).sort(); for (let d = 0; d < m; d++) list[d] = KEY[d] % 65536; }
  let b = m; for (let d = 0; d < m; d++) { const g = list[d], c = num[g]; st[d] = g0[g] * bytes; ct[d] = gn[g]; tri += gn[g] * c; many[d] = c; ind[d] = (b | 0x80000000) >>> 0; pos[g] = b; b += c; num[g] = 0; } for (let k = 0; k < n; k++) { const g = vg[k]; ind[pos[g]++] = vs[k]; } O[2] = tri; O[3] = b; return m;
}
