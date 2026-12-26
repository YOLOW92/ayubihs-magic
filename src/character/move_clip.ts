// 移动层的片段工具：左右镜像取样、行进轨迹的速度、每一帧像跑步的哪个相位（换片时脚不倒腾）。全部在加载时算好，运行中不分配。
import { BI, take, wayAt, type Take } from './act';
import { qarc, qmul, qmulInv, qnlerp, qrot, smooth, wrap, type F32 } from './qmath';
import type { Pose, Rig } from './rig';
const PAIR = [[BI.clavL, BI.clavR], [BI.uparmL, BI.uparmR], [BI.loarmL, BI.loarmR], [BI.handL, BI.handR], [BI.thighL, BI.thighR], [BI.calfL, BI.calfR], [BI.footL, BI.footR], [BI.toeL, BI.toeR]], MID = [0, 1, 2, 3, 4, 5], w3 = new Float32Array(6), t = new Float32Array(24);
/** 姿势左右互换 */
export function mirror(p: Pose) {
  p[0] = -p[0]; for (const i of MID) { const k = 3 + i * 4; p[k + 1] = -p[k + 1]; p[k + 2] = -p[k + 2]; }
  for (const [a, b] of PAIR) { const i = 3 + a * 4, j = 3 + b * 4; for (let k = 0; k < 4; k++) { const s = k === 1 || k === 2 ? -1 : 1, x = p[i + k]; p[i + k] = p[j + k] * s; p[j + k] = x * s; } }
}
/** 骨头绕父骨坐标系的轴再转一点 */
export function turnBone(p: Pose, i: number, x: number, y: number, z: number, a: number) { if (Math.abs(a) < 1e-5) return; const s = Math.sin(a / 2), k = 3 + i * 4; t[16] = x * s; t[17] = y * s; t[18] = z * s; t[19] = Math.cos(a / 2); qmul(t, 20, t, 16, p, k); for (let q = 0; q < 4; q++) p[k + q] = t[20 + q]; }
/** 整个人倾倒：fwd 向前、left 向左（弧度）。pivot 1 = 绕脚下的地面（双脚留在原地），0 = 绕胯 */
export function tilt(p: Pose, fwd: number, left: number, pivot: number) { if (Math.abs(fwd) + Math.abs(left) < 1e-5) return; const a = Math.sin(fwd / 2), b = Math.cos(fwd / 2), c = Math.sin(-left / 2), d = Math.cos(-left / 2); t[0] = 0; t[1] = 0; t[2] = c; t[3] = d; t[4] = a; t[5] = 0; t[6] = 0; t[7] = b; qmul(t, 8, t, 0, t, 4); qmul(t, 12, t, 8, p, 3); for (let q = 0; q < 4; q++) p[3 + q] = t[12 + q]; qrot(t, 0, t, 8, p[0], p[1], p[2]); for (let k = 0; k < 3; k++) p[k] += (t[k] - p[k]) * pivot; }

/** 上身歪得太厉害时，腰背一节一节往竖直方向弯回来：胸口歪过 lim 弧度的那部分收掉 k 成。人是弯的，不是一根斜棍 */
export function arch(p: Pose, lim: number, k: number) {
  for (let q = 0; q < 4; q++) t[q] = p[3 + q]; for (let i = 1; i < 4; i++) { qmul(t, i * 4, t, i * 4 - 4, p, 3 + i * 4); } qrot(t, 16, t, 12, 0, 1, 0); const a = Math.acos(Math.min(1, Math.max(-1, t[17]))); if (a < lim + .01 || a > 1.5) return; const l = Math.hypot(t[16], t[18]) || 1, ax = -t[18] / l, az = t[16] / l, d = (a - lim) * k * (1 - smooth(.9, 1.5, a)); /* 快躺平了（扎进翻滚）就慢慢放手，不能到某个角度一下撤掉 */ /* 绕水平轴把胸口的“上”转回去 */
  for (let i = 1; i < 4; i++) { const b = (i - 1) * 4; qrot(rA, 0, INV(b), 0, ax, 0, az); turnBone(p, i, rA[0], rA[1], rA[2], d * (i === 1 ? .4 : i === 2 ? .38 : .22)); }
}
const rA = new Float32Array(3), rB = new Float32Array(4), INV = (o: number) => { rB[0] = -t[o]; rB[1] = -t[o + 1]; rB[2] = -t[o + 2]; rB[3] = t[o + 3]; return rB; };

/** 手臂反解：把一只手（side 0 左 1 右）拉到身体坐标系里的一点（脚下为原点、朝 +Z），肘保持原来弯的方向。在 Pose 上直接做，w 是权重 */
const g = new Float32Array(64);
export function reach(rig: Rig, p: Pose, side: 0 | 1, x: number, y: number, z: number, w: number) {
  if (w < .005) return; const ch = side ? [BI.hips, BI.spine1, BI.spine2, BI.chest, BI.clavR, BI.uparmR, BI.loarmR, BI.handR] : [BI.hips, BI.spine1, BI.spine2, BI.chest, BI.clavL, BI.uparmL, BI.loarmL, BI.handL]; let px = p[0], py = p[1], pz = p[2]; for (let q = 0; q < 4; q++) g[q] = p[3 + q]; // g[0..3] 父骨世界旋转；[8..] 肩胛 上臂 小臂；[24..] 肩 肘 手 位置
  for (let i = 1; i < 8; i++) { const o = rig.core[ch[i]] * 3; qrot(g, 40, g, 0, rig.off[o], rig.off[o + 1], rig.off[o + 2]); px += g[40]; py += g[41]; pz += g[42]; if (i > 4) { const k = 24 + (i - 5) * 3; g[k] = px; g[k + 1] = py; g[k + 2] = pz; } qmul(g, 4, g, 0, p, 3 + ch[i] * 4); for (let q = 0; q < 4; q++) g[q] = g[4 + q]; if (i > 3 && i < 7) for (let q = 0; q < 4; q++) g[8 + (i - 4) * 4 + q] = g[q]; }
  const sx = g[24], sy = g[25], sz = g[26], ax = g[27] - sx, ay = g[28] - sy, az = g[29] - sz, bx = g[30] - g[27], by = g[31] - g[28], bz = g[32] - g[29], l1 = Math.hypot(ax, ay, az), l2 = Math.hypot(bx, by, bz); let dx = x - sx, dy = y - sy, dz = z - sz; const d0 = Math.hypot(dx, dy, dz) || 1e-6, d = Math.min(Math.max(d0, .12), (l1 + l2) * .995); dx /= d0; dy /= d0; dz /= d0;
  let k = ax * dx + ay * dy + az * dz, ex = ax - k * dx, ey = ay - k * dy, ez = az - k * dz; k = 1 / (Math.hypot(ex, ey, ez) || 1); ex *= k; ey *= k; ez *= k; const u = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - u * u)), nx = dx * u + ex * h, ny = dy * u + ey * h, nz = dz * u + ez * h;
  qarc(g, 44, ax / l1, ay / l1, az / l1, nx / l1, ny / l1, nz / l1); qrot(g, 40, g, 44, bx, by, bz); qarc(g, 48, g[40] / l2, g[41] / l2, g[42] / l2, (dx * d - nx) / l2, (dy * d - ny) / l2, (dz * d - nz) / l2); qmul(g, 52, g, 44, g, 12); /* 上臂 */ qmul(g, 56, g, 44, g, 16); qmul(g, 60, g, 48, g, 56); /* 小臂 */
  qmulInv(g, 40, g, 8, g, 52); const a = 3 + ch[5] * 4, c = 3 + ch[6] * 4; qnlerp(p, a, p, a, g, 40, w); qmulInv(g, 40, g, 52, g, 60); qnlerp(p, c, p, c, g, 40, w);
}
/** 双脚相对胯的位置（6 个数） */
function feet(rig: Rig, p: Pose, o: F32, oi: number) {
  for (let s = 0; s < 2; s++) { const b = s ? [BI.thighR, BI.calfR, BI.footR] : [BI.thighL, BI.calfL, BI.footL]; t[0] = p[3]; t[1] = p[4]; t[2] = p[5]; t[3] = p[6]; let x = 0, y = 0, z = 0; for (const i of b) { const c = rig.core[i] * 3; qrot(t, 8, t, 0, rig.off[c], rig.off[c + 1], rig.off[c + 2]); x += t[8]; y += t[9]; z += t[10]; qmul(t, 4, t, 0, p, 3 + i * 4); for (let k = 0; k < 4; k++) t[k] = t[4 + k]; } o[oi + s * 3] = x; o[oi + s * 3 + 1] = y; o[oi + s * 3 + 2] = z; }
}
/** 一次性的段，外加算好的表 */
export interface One { c: Take; name: string; /** 每帧：路程、速度、行进方向（弧度，连续）、朝向 */ s: F32; v: F32; dir: F32; /** 每帧最像循环步态的哪个相位 */ ph: F32 }
export function prepare(rig: Rig, name: string, like: Take, tmp: Pose): One {
  const c = rig.clips[name] as Take, n = c.n, w = c.way!, s = new Float32Array(n), v = new Float32Array(n), dir = new Float32Array(n), ph = new Float32Array(n), F = new Float32Array(n * 6), K = like.n, L = new Float32Array(K * 6), fps = (n - 1) / c.dur, lf = K / like.dur;
  for (let i = 0; i < n; i++) { rig.sample(c, i, tmp); feet(rig, tmp, F, i * 6); const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = w[b * 3] - w[a * 3], dz = w[b * 3 + 1] - w[a * 3 + 1]; v[i] = Math.hypot(dx, dz) / (b - a) * fps; if (i) s[i] = s[i - 1] + Math.hypot(w[i * 3] - w[i * 3 - 3], w[i * 3 + 1] - w[i * 3 - 2]); const d = Math.atan2(dx, dz); dir[i] = i ? dir[i - 1] + (v[i] > .12 ? wrap(d - dir[i - 1]) : 0) : v[i] > .12 ? d : 0; }
  for (let i = 0; i < K; i++) { rig.sample(like, i, tmp); feet(rig, tmp, L, i * 6); }
  for (let i = 0; i < n; i++) { let m = 1e9; const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); for (let j = 0; j < K; j++) { const x = (j + K - 1) % K, y = (j + 1) % K; let e = 0; for (let k = 0; k < 6; k++) { const q = F[i * 6 + k] - L[j * 6 + k], r = ((F[b * 6 + k] - F[a * 6 + k]) / (b - a) * fps - (L[y * 6 + k] - L[x * 6 + k]) / 2 * lf) * .06; e += q * q + r * r; } if (e < m) { m = e; ph[i] = j / K; } } }
  return { c, name, s, v, dir, ph };
}
/** 按秒从表里取值（线性） */
export const look = (o: One, a: F32, sec: number) => { const f = Math.min(Math.max(sec / o.c.dur, 0), 1) * (o.c.n - 1), i = Math.min(o.c.n - 2, Math.floor(f)); return a[i] + (a[i + 1] - a[i]) * (f - i); };
export const phaseAt = (o: One, sec: number) => o.ph[Math.round(Math.min(Math.max(sec / o.c.dur, 0), 1) * (o.c.n - 1))];
export function yawAt(o: One, sec: number) { wayAt(o.c, sec, w3); return w3[2]; }
export function sample(rig: Rig, o: One, sec: number, m: boolean, p: Pose) { take(rig, o.c, Math.min(sec, o.c.dur), p); if (m) mirror(p); }
