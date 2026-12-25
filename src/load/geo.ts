// 几何活儿的纯函数：只吃类型数组，不碰 three。载入线程算、线程不能用时主线程自己算，走的是同一份。
// 每个函数都要和原来的写法逐字节一样（lab/threads/load/verify.ts 拿全部资产比过），改之前先跑那个。

/** 一个资产的形状数据：一整块，按下面的次序紧挨着排；法线只存三个数，索引存 16 位，所以比 GLB 还小 */
export interface Blob { pos: Float32Array; uv: Float32Array; uv1: Float32Array; col: Uint8Array; nor: Int16Array; idx: Uint16Array }
export const blobBytes = (nv: number, ni: number) => nv * 38 + ni * 2;
export function blob(b: ArrayBuffer | SharedArrayBuffer, nv: number, ni: number, at = 0): Blob {
  const B = b as ArrayBuffer; return { pos: new Float32Array(B, at, nv * 3), uv: new Float32Array(B, at + nv * 12, nv * 2), uv1: new Float32Array(B, at + nv * 20, nv * 2), col: new Uint8Array(B, at + nv * 28, nv * 4), nor: new Int16Array(B, at + nv * 32, nv * 3), idx: new Uint16Array(B, at + nv * 38, ni) };
}
/** 画面那边的总缓冲（或其中一段）。v0、i0：这一段从总缓冲的第几个顶点、第几个索引开始 */
export interface Dst { pos: Float32Array; nor: Int16Array; uv: Float32Array; uv1: Float32Array; col: Uint8Array; idx: Uint32Array; v0: number; i0: number }
export const dstBytes = (nv: number, ni: number) => nv * 40 + ni * 4;
export function dst(b: ArrayBuffer | SharedArrayBuffer, nv: number, ni: number, v0 = 0, i0 = 0): Dst {
  const B = b as ArrayBuffer; return { pos: new Float32Array(B, 0, nv * 3), uv: new Float32Array(B, nv * 12, nv * 2), uv1: new Float32Array(B, nv * 20, nv * 2), nor: new Int16Array(B, nv * 28, nv * 4), col: new Uint8Array(B, nv * 36, nv * 4), idx: new Uint32Array(B, nv * 40, ni), v0, i0 };
}
/** 搬一个形状：B 里第 v 个顶点起 nv 个、第 i 个索引起 ni 个，放到总缓冲的 dv、di */
export function copy(D: Dst, B: Blob, v: number, nv: number, i: number, ni: number, dv: number, di: number) {
  const o = dv - D.v0, p = di - D.i0, N = D.nor, S = B.nor, I = D.idx, X = B.idx; D.pos.set(B.pos.subarray(v * 3, (v + nv) * 3), o * 3); D.uv.set(B.uv.subarray(v * 2, (v + nv) * 2), o * 2); D.uv1.set(B.uv1.subarray(v * 2, (v + nv) * 2), o * 2); D.col.set(B.col.subarray(v * 4, (v + nv) * 4), o * 4);
  for (let k = 0, a = o * 4, b = v * 3; k < nv; k++, a += 4, b += 3) { N[a] = S[b]; N[a + 1] = S[b + 1]; N[a + 2] = S[b + 2]; N[a + 3] = 0; } for (let k = 0; k < ni; k++) I[p + k] = X[i + k] + dv;
}
/** 整层合并里的一件：按位姿 t[at..at+7]（位置、四元数）转过去再放。base 是这一整层在总缓冲里的起点（索引从那儿数） */
export function lay(D: Dst, B: Blob, v: number, nv: number, i: number, ni: number, dv: number, di: number, t: ArrayLike<number>, at: number) {
  const o = dv - D.v0, p = di - D.i0, P = B.pos, S = B.nor, Q = D.pos, N = D.nor, I = D.idx, X = B.idx, tx = t[at], ty = t[at + 1], tz = t[at + 2], qx = t[at + 3], qy = t[at + 4], qz = t[at + 5], qw = t[at + 6];
  for (let k = 0; k < nv; k++) {
    const b = (v + k) * 3, a = (o + k) * 3, c = (o + k) * 4; let x = P[b], y = P[b + 1], z = P[b + 2], ax = 2 * (qy * z - qz * y), ay = 2 * (qz * x - qx * z), az = 2 * (qx * y - qy * x);
    Q[a] = x + qw * ax + qy * az - qz * ay + tx; Q[a + 1] = y + qw * ay + qz * ax - qx * az + ty; Q[a + 2] = z + qw * az + qx * ay - qy * ax + tz;
    x = S[b]; y = S[b + 1]; z = S[b + 2]; ax = 2 * (qy * z - qz * y); ay = 2 * (qz * x - qx * z); az = 2 * (qx * y - qy * x); N[c] = x + qw * ax + qy * az - qz * ay; N[c + 1] = y + qw * ay + qz * ax - qx * az; N[c + 2] = z + qw * az + qx * ay - qy * ax; N[c + 3] = 0;
  }
  D.uv.set(B.uv.subarray(v * 2, (v + nv) * 2), o * 2); D.uv1.set(B.uv1.subarray(v * 2, (v + nv) * 2), o * 2); D.col.set(B.col.subarray(v * 4, (v + nv) * 4), o * 4); for (let k = 0; k < ni; k++) I[p + k] = X[i + k] + dv;
}
/** 顶点全算上的盒子和球，写法照 BufferGeometry.computeBoundingBox、computeBoundingSphere，也和 src/destruction/batch.ts 的 bounds 一样 */
export function bounds(pos: Float32Array): { box: number[]; ball: number[] } {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity; for (let a = 0; a < pos.length; a += 3) { const x = pos[a], y = pos[a + 1], z = pos[a + 2]; if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z; if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z; }
  const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5; let r = 0; for (let a = 0; a < pos.length; a += 3) { const x = cx - pos[a], y = cy - pos[a + 1], z = cz - pos[a + 2], d = x * x + y * y + z * z; if (d > r) r = d; } return { box: [x0, y0, z0, x1, y1, z1], ball: [cx, cy, cz, Math.sqrt(r)] };
}

/** 一件资产要干的活：要搬的形状和要并的楼层，每件带着在总缓冲里的位置 */
export interface GeoJob { k: 'geo'; url: string; nv: number; ni: number;
  /** 每 6 个数一条：批（0 实体 1 玻璃）、源顶点、几个、源索引、几个、目标顶点；目标索引另放（可能超过 2^31 也不怕，但类型统一用 Int32） */ copies: Int32Array;
  /** 每 7 个数一条，同上，末尾多目标索引 */ lays: Int32Array; /** 和 lays 一一对应，每条 7 个数 */ at: Float32Array;
  /** 这件资产在两批里各占哪一段：[v0, nv, i0, ni] */ span: [number[], number[]];
  /** 有共享内存：两批总缓冲本身，直接写进去 */ sab?: [Shared, Shared] }
export interface Shared { pos: Float32Array; nor: Int16Array; uv: Float32Array; uv1: Float32Array; col: Uint8Array; idx: Uint32Array }
/** 干活。没有共享内存就各开一段，返回给主线程整段搬进去 */
export function runGeo(j: GeoJob, data: ArrayBuffer): (ArrayBuffer | null)[] {
  const B = blob(data, j.nv, j.ni), own = j.span.map(s => (j.sab || !s[1] ? null : new ArrayBuffer(dstBytes(s[1], s[3])))), D = j.span.map((s, b) => (j.sab ? { ...j.sab[b], v0: 0, i0: 0 } : own[b] ? dst(own[b]!, s[1], s[3], s[0], s[2]) : null)), C = j.copies, L = j.lays;
  for (let c = 0; c < C.length; c += 7) copy(D[C[c]]!, B, C[c + 1], C[c + 2], C[c + 3], C[c + 4], C[c + 5], C[c + 6]); for (let c = 0; c < L.length; c += 7) lay(D[L[c]]!, B, L[c + 1], L[c + 2], L[c + 3], L[c + 4], L[c + 5], L[c + 6], j.at, c); return own;
}

/** 近圈楼一块：四边形流 → 顶点数组。写法照 src/city/near.ts */
export interface NearChunk { n: number; off: number; k: number; min: number[] }
export interface NearOut { pos: Float32Array; nor: Int8Array; uv: Float32Array; uv1: Float32Array; col: Uint8Array; idx: Uint32Array; box: number[]; ball: number[] }
export function near(buf: ArrayBuffer, c: NearChunk): NearOut {
  const n = c.n, q = new Uint16Array(buf, c.off, n * 3), f = new Float32Array(buf.slice(c.off + n * 6, c.off + n * 14)), b = new Uint8Array(buf, c.off + n * 14, n * 6), pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), uv = new Float32Array(n * 2), uv1 = new Float32Array(n * 2), col = new Uint8Array(n * 4), idx = new Uint32Array(n / 4 * 6);
  for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) pos[i * 3 + k] = q[k * n + i] / c.k + c.min[k]; uv[i * 2] = f[i]; uv[i * 2 + 1] = f[n + i]; uv1[i * 2] = b[i]; uv1[i * 2 + 1] = b[n + i] / 255; for (let k = 0; k < 4; k++) col[i * 4 + k] = b[(2 + k) * n + i]; }
  for (let i = 0, j = 0; i < n; i += 4) {
    const a = i * 3, ax = pos[a + 6] - pos[a], ay = pos[a + 7] - pos[a + 1], az = pos[a + 8] - pos[a + 2], bx = pos[a + 9] - pos[a + 3], by = pos[a + 10] - pos[a + 4], bz = pos[a + 11] - pos[a + 5], x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = 127 / (Math.sqrt(x * x + y * y + z * z) || 1); for (let k = 0; k < 4; k++) { nor[(i + k) * 4] = x * l; nor[(i + k) * 4 + 1] = y * l; nor[(i + k) * 4 + 2] = z * l; }
    idx[j++] = i; idx[j++] = i + 1; idx[j++] = i + 2; idx[j++] = i + 3; idx[j++] = i; idx[j++] = i + 2; /* 两个三角形最后一点相同，见 city/near.ts */
  }
  return { pos, nor, uv, uv1, col, idx, ...bounds(pos) };
}
/** 天际线：合成一份顶点，三角形按方位分九瓣。写法照 src/city/far.ts */
export interface FarMeta { chunks: { n: number; i: number; off: number; ioff: number }[]; scale: number; uvScale: number }
export interface FarOut { pos: Float32Array; nor: Int8Array; uv: Float32Array; at: Uint8Array; sec: { idx: Uint32Array; box: number[] }[]; tris: number }
export function far(buf: ArrayBuffer, meta: FarMeta): FarOut {
  const N = meta.chunks.reduce((s, c) => s + c.n, 0), SEC = 9, all = meta.chunks.reduce((s, c) => s + c.i, 0), pos = new Float32Array(N * 3), uv = new Float32Array(N * 2), at = new Uint8Array(N * 4), nor = new Int8Array(N * 4), I = new Uint32Array(all), W = new Uint8Array(all / 3), num = new Uint32Array(SEC); let o = 0, w = 0, tris = 0;
  for (const c of meta.chunks) {
    const n = c.n, p = new Int16Array(buf, c.off, n * 3), u = new Int16Array(buf, c.off + n * 6, n * 2), a = new Uint8Array(buf, c.off + n * 10, n * 4), r = new Int8Array(buf, c.off + n * 14, n * 3), d = new Int32Array(buf, c.ioff, c.i), i0 = w * 3;
    for (let i = 0, k = o; i < n; i++, k++) { for (let q = 0; q < 3; q++) { pos[k * 3 + q] = p[q * n + i] * meta.scale; nor[k * 4 + q] = r[q * n + i]; } uv[k * 2] = u[i] * meta.uvScale; uv[k * 2 + 1] = u[n + i] * meta.uvScale; for (let q = 0; q < 4; q++) at[k * 4 + q] = a[q * n + i]; }
    for (let i = 0, v = o; i < c.i; i++) I[i0 + i] = v += d[i];
    for (let i = 0; i < c.i; i += 3) { let x = 0, z = 0; for (let q = 0; q < 3; q++) { x += pos[I[i0 + i + q] * 3]; z += pos[I[i0 + i + q] * 3 + 2]; } const s = Math.min(SEC - 1, Math.floor((Math.atan2(z, x) / 6.28319 + 0.5) * SEC)); W[w++] = s; num[s] += 3; } o += n; tris += c.i / 3;
  }
  const S = Array.from(num, n => new Uint32Array(n)), k = new Uint32Array(SEC); for (let t = 0; t < w; t++) { const s = W[t], q = k[s]; S[s][q] = I[t * 3]; S[s][q + 1] = I[t * 3 + 1]; S[s][q + 2] = I[t * 3 + 2]; k[s] = q + 3; }
  return { pos, nor, uv, at, tris, sec: S.map(idx => { let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity; for (let q = 0; q < idx.length; q++) { const a = idx[q] * 3, x = pos[a], y = pos[a + 1], z = pos[a + 2]; if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z; if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z; } return { idx, box: [x0, y0, z0, x1, y1, z1] }; }) };
}
