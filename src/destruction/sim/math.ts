// 小而快的向量四元数运算：都写进传入的数组，不新建对象
export type A = Float32Array | Float64Array | number[];
export function qmul(o: A, oi: number, a: A, ai: number, b: A, bi: number) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = ax * bw + aw * bx + ay * bz - az * by; o[oi + 1] = ay * bw + aw * by + az * bx - ax * bz;
  o[oi + 2] = az * bw + aw * bz + ax * by - ay * bx; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** o = q * v */
export function qrot(o: A, oi: number, q: A, qi: number, x: number, y: number, z: number) {
  const qx = q[qi], qy = q[qi + 1], qz = q[qi + 2], qw = q[qi + 3], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[oi] = x + qw * tx + qy * tz - qz * ty; o[oi + 1] = y + qw * ty + qz * tx - qx * tz; o[oi + 2] = z + qw * tz + qx * ty - qy * tx;
}
/** o = q^-1 * v */
export function qrotInv(o: A, oi: number, q: A, qi: number, x: number, y: number, z: number) {
  const qx = -q[qi], qy = -q[qi + 1], qz = -q[qi + 2], qw = q[qi + 3], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[oi] = x + qw * tx + qy * tz - qz * ty; o[oi + 1] = y + qw * ty + qz * tx - qx * tz; o[oi + 2] = z + qw * tz + qx * ty - qy * tx;
}
/** 位姿相乘：o = a * b，每个位姿 7 个数（位置 3 四元数 4） */
export function pmul(o: A, oi: number, a: A, ai: number, b: A, bi: number) {
  const x = b[bi], y = b[bi + 1], z = b[bi + 2], px = a[ai], py = a[ai + 1], pz = a[ai + 2];
  qrot(TMP, 0, a, ai + 3, x, y, z); const tx = TMP[0] + px, ty = TMP[1] + py, tz = TMP[2] + pz;
  qmul(o, oi + 3, a, ai + 3, b, bi + 3); o[oi] = tx; o[oi + 1] = ty; o[oi + 2] = tz;
}
const TMP = new Float64Array(3);
export function qnorm(q: A, i: number) { const l = 1 / Math.hypot(q[i], q[i + 1], q[i + 2], q[i + 3]); q[i] *= l; q[i + 1] *= l; q[i + 2] *= l; q[i + 3] *= l; }
/** 近似球面插值（归一化线性，走近路） */
export function qlerp(o: A, oi: number, a: A, ai: number, b: A, bi: number, t: number) {
  const s = a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3] < 0 ? -t : t, u = 1 - t;
  for (let k = 0; k < 4; k++) o[oi + k] = a[ai + k] * u + b[bi + k] * s; qnorm(o, oi);
}
/** 点到有向盒的距离。盒：位姿 p[i..i+6]，半尺寸 h[j..j+2]。最近点写进 CP */
export const CP = new Float64Array(3);
export function distObb(p: A, i: number, h: A, j: number, x: number, y: number, z: number) {
  qrotInv(L, 0, p, i + 3, x - p[i], y - p[i + 1], z - p[i + 2]);
  const cx = Math.max(-h[j], Math.min(h[j], L[0])), cy = Math.max(-h[j + 1], Math.min(h[j + 1], L[1])), cz = Math.max(-h[j + 2], Math.min(h[j + 2], L[2]));
  const d = Math.hypot(L[0] - cx, L[1] - cy, L[2] - cz); qrot(CP, 0, p, i + 3, cx, cy, cz); CP[0] += p[i]; CP[1] += p[i + 1]; CP[2] += p[i + 2]; return d;
}
const L = new Float64Array(3);
/** 有向盒的世界包围半边长 */
export function obbExt(o: A, q: A, qi: number, hx: number, hy: number, hz: number) {
  const x = q[qi], y = q[qi + 1], z = q[qi + 2], w = q[qi + 3];
  o[0] = Math.abs(1 - 2 * (y * y + z * z)) * hx + Math.abs(2 * (x * y - z * w)) * hy + Math.abs(2 * (x * z + y * w)) * hz;
  o[1] = Math.abs(2 * (x * y + z * w)) * hx + Math.abs(1 - 2 * (x * x + z * z)) * hy + Math.abs(2 * (y * z - x * w)) * hz;
  o[2] = Math.abs(2 * (x * z - y * w)) * hx + Math.abs(2 * (y * z + x * w)) * hy + Math.abs(1 - 2 * (x * x + y * y)) * hz;
}
export function mulberry(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
