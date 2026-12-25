// 平铺数组上的四元数和向量运算，运行中不分配内存。四元数顺序 xyzw。
export type F32 = Float32Array;
export const qmul = (o: F32, oi: number, a: F32, ai: number, b: F32, bi: number) => {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = ax * bw + aw * bx + ay * bz - az * by; o[oi + 1] = ay * bw + aw * by + az * bx - ax * bz; o[oi + 2] = az * bw + aw * bz + ax * by - ay * bx; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
};
/** 共轭(a) * b */
export const qmulInv = (o: F32, oi: number, a: F32, ai: number, b: F32, bi: number) => {
  const ax = -a[ai], ay = -a[ai + 1], az = -a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = ax * bw + aw * bx + ay * bz - az * by; o[oi + 1] = ay * bw + aw * by + az * bx - ax * bz; o[oi + 2] = az * bw + aw * bz + ax * by - ay * bx; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
};
export const qrot = (o: F32, oi: number, q: F32, qi: number, x: number, y: number, z: number) => {
  const a = q[qi], b = q[qi + 1], c = q[qi + 2], w = q[qi + 3], tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  o[oi] = x + w * tx + b * tz - c * ty; o[oi + 1] = y + w * ty + c * tx - a * tz; o[oi + 2] = z + w * tz + a * ty - b * tx;
};
export const qnlerp = (o: F32, oi: number, a: F32, ai: number, b: F32, bi: number, t: number) => {
  let s = 1 - t; if (a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3] < 0) s = -s;
  const x = a[ai] * s + b[bi] * t, y = a[ai + 1] * s + b[bi + 1] * t, z = a[ai + 2] * s + b[bi + 2] * t, w = a[ai + 3] * s + b[bi + 3] * t, l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); o[oi] = x * l; o[oi + 1] = y * l; o[oi + 2] = z * l; o[oi + 3] = w * l;
};
export const qaxis = (o: F32, oi: number, x: number, y: number, z: number, rad: number) => { const s = Math.sin(rad / 2); o[oi] = x * s; o[oi + 1] = y * s; o[oi + 2] = z * s; o[oi + 3] = Math.cos(rad / 2); };
/** 把方向 a 转到方向 b 的最短旋转（a、b 已归一） */
export const qarc = (o: F32, oi: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
  let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, w = 1 + ax * bx + ay * by + az * bz; if (w < 1e-5) { x = -ay; y = ax; z = 0; w = 0; if (x * x + y * y < 1e-6) { x = 0; y = -az; z = ay; } }
  const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); o[oi] = x * l; o[oi + 1] = y * l; o[oi + 2] = z * l; o[oi + 3] = w * l;
};
/** 三个正交列向量 -> 四元数 */
export const qbasis = (o: F32, oi: number, a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => { // 列：(a,b,c) (d,e,f) (g,h,i)
  const t = a + e + i; let x, y, z, w;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (f - h) / s; y = (g - c) / s; z = (b - d) / s; } else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; w = (f - h) / s; x = s / 4; y = (d + b) / s; z = (g + c) / s; }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; w = (g - c) / s; x = (d + b) / s; y = s / 4; z = (h + f) / s; } else { const s = Math.sqrt(1 + i - a - e) * 2; w = (b - d) / s; x = (g + c) / s; y = (h + f) / s; z = s / 4; }
  o[oi] = x; o[oi + 1] = y; o[oi + 2] = z; o[oi + 3] = w;
};
export const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const wrap = (a: number) => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
/** 指数趋近：每秒速率 k */
export const damp = (a: number, b: number, k: number, dt: number) => b + (a - b) * Math.exp(-k * dt);
export const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** 连续噪声，-1..1，一阶导连续 */
export const noise1 = (t: number, seed: number) => { const i = Math.floor(t), f = t - i, u = f * f * f * (f * (f * 6 - 15) + 10), a = hash(i + seed * 57), b = hash(i + 1 + seed * 57); return (a + (b - a) * u) * 2 - 1; };
