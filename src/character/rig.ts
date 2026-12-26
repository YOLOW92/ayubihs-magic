// 骨架：动作采样和混合、正向运动学、两节反解。位置都相对角色脚底点（世界轴向）。
import { qmul, qmulInv, qrot, qnlerp, qarc, qbasis, smooth, type F32 } from './qmath';

export interface ModelJson { bones: string[]; parents: number[]; bindPos: number[][]; bindRot: number[][]; hoodPivot: number[]; yokePivot: number[]; sole: number; skirt: { cols: number; rows: number[]; nodes: number[][][][]; /** 有它就是新主角：每列前 split 行是裙子，后面是头发 */ split?: number }; /** 新主角：左右眼球中心（绑定姿势），转眼珠用 */ eyes?: number[][]; /** 新主角：贴图文件名，键见 wear.ts 的 GAL，null = 没有这张 */ tex?: Record<string, string | null>; /** 新主角的画法：anime 平涂（缺省），real 写实 */ style?: 'anime' | 'real'; meshes: Record<string, { /** 头发内层有几个三角，排在最前面，低画质只画这些 */ core?: number; attr: Record<string, { off: number; n: number; size: number; type: string; norm: boolean }> }> }
export interface ClipsJson { bones: string[]; ankle: number; toeh: number; clips: Record<string, { off: number; n: number; dur: number; speed: number; loop: boolean; con?: { L: [number, number]; R: [number, number] } }> }
/** con：左右脚 [支撑中点相位, 支撑半宽] */
export interface Clip { n: number; dur: number; speed: number; loop: boolean; root: F32; q: Int16Array; con: number[] }
export const CORE = 22;
/** 一个姿势：hips 位置 3 个数 + 核心骨局部四元数 */
export type Pose = Float32Array;
export const newPose = (): Pose => new Float32Array(3 + CORE * 4);

export class Rig {
  readonly nB: number; readonly par: number[]; readonly id: Record<string, number> = {}; readonly core: number[];
  readonly off: F32; readonly bp: F32; readonly br: F32; readonly L: F32; readonly G: F32; readonly P: F32; readonly len: F32; readonly clips: Record<string, Clip> = {};
  readonly ankle: number; readonly toeh: number; /** 新主角的身材 */ readonly gal: boolean; private t = new Float32Array(32);
  constructor(m: ModelJson, c: ClipsJson, bin: ArrayBuffer) {
    const n = this.nB = m.parents.length; this.gal = !!m.skirt.split; this.par = m.parents; m.bones.forEach((b, i) => { this.id[b] = i; }); this.core = c.bones.map(b => this.id[b]); this.ankle = c.ankle; this.toeh = c.toeh;
    this.bp = new Float32Array(m.bindPos.flat()); this.br = new Float32Array(m.bindRot.flat()); this.off = new Float32Array(n * 3); this.len = new Float32Array(n); this.L = new Float32Array(n * 4); this.G = new Float32Array(n * 4); this.P = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { this.L[i * 4 + 3] = 1; const p = this.par[i]; if (p < 0) continue; const q = this.t; q[0] = -this.br[p * 4]; q[1] = -this.br[p * 4 + 1]; q[2] = -this.br[p * 4 + 2]; q[3] = this.br[p * 4 + 3]; qrot(this.off, i * 3, q, 0, this.bp[i * 3] - this.bp[p * 3], this.bp[i * 3 + 1] - this.bp[p * 3 + 1], this.bp[i * 3 + 2] - this.bp[p * 3 + 2]); this.len[i] = Math.hypot(this.off[i * 3], this.off[i * 3 + 1], this.off[i * 3 + 2]); }
    for (const [k, v] of Object.entries(c.clips)) this.clips[k] = { n: v.n, dur: v.dur, speed: v.speed, loop: v.loop, root: new Float32Array(bin, v.off, v.n * 3), q: new Int16Array(bin, v.off + v.n * 12, v.n * CORE * 4), con: v.con ? [v.con.L, v.con.R].flatMap(([a, b]) => [(a + b) / 2, (b - a) / 2]) : [] };
  }
  /** t 是帧号（小数），循环段自动回绕 */
  sample(c: Clip, t: number, o: Pose) {
    let a = Math.floor(t); const f = t - a; let b = a + 1; if (c.loop) { a = ((a % c.n) + c.n) % c.n; b = (a + 1) % c.n; } else { a = Math.min(Math.max(a, 0), c.n - 1); b = Math.min(Math.max(b, 0), c.n - 1); }
    for (let k = 0; k < 3; k++) o[k] = c.root[a * 3 + k] * (1 - f) + c.root[b * 3 + k] * f;
    const q = c.q; for (let i = 0; i < CORE; i++) { const x = (a * CORE + i) * 4, y = (b * CORE + i) * 4, z = 3 + i * 4; const s = q[x] * q[y] + q[x + 1] * q[y + 1] + q[x + 2] * q[y + 2] + q[x + 3] * q[y + 3] < 0 ? -f : f; let l = 0; for (let k = 0; k < 4; k++) { const v = q[x + k] * (1 - f) + q[y + k] * s; o[z + k] = v; l += v * v; } l = 1 / Math.sqrt(l); for (let k = 0; k < 4; k++) o[z + k] *= l; }
  }
  mix(o: Pose, a: Pose, b: Pose, w: number, from = 0, to = CORE) { if (from === 0) for (let k = 0; k < 3; k++) o[k] = a[k] + (b[k] - a[k]) * w; for (let i = from; i < to; i++) qnlerp(o, 3 + i * 4, a, 3 + i * 4, b, 3 + i * 4, w); }
  apply(p: Pose) { for (let i = 0; i < CORE; i++) for (let k = 0, j = this.core[i] * 4; k < 4; k++) this.L[j + k] = p[3 + i * 4 + k]; }
  /** 左乘一个局部增量：绕父骨坐标系的轴转 */
  pre(b: number, q: F32, qi = 0) { qmul(this.t, 0, q, qi, this.L, b * 4); this.L.set(this.t.subarray(0, 4), b * 4); }
  post(b: number, q: F32, qi = 0) { qmul(this.t, 0, this.L, b * 4, q, qi); this.L.set(this.t.subarray(0, 4), b * 4); }
  fkOne(i: number) { const p = this.par[i], { G, P, L, off } = this; qmul(G, i * 4, G, p * 4, L, i * 4); qrot(P, i * 3, G, p * 4, off[i * 3], off[i * 3 + 1], off[i * 3 + 2]); P[i * 3] += P[p * 3]; P[i * 3 + 1] += P[p * 3 + 1]; P[i * 3 + 2] += P[p * 3 + 2]; }
  fk(from = 1) { for (let i = from; i < this.nB; i++) this.fkOne(i); }
  /** 父骨算好以后由世界旋转反推局部 */
  setG(i: number, q: F32, qi = 0) { for (let k = 0; k < 4; k++) this.G[i * 4 + k] = q[qi + k]; qmulInv(this.L, i * 4, this.G, this.par[i] * 4, this.G, i * 4); }
  /** 腿：把 c 关节拉到 (x,y,z)，保持原来的弯曲方向。fx fz 是膝盖朝向，腿伸直时用 */
  leg(a: number, b: number, c: number, x: number, y: number, z: number, fx: number, fz: number) {
    const { P, G, t } = this, A = a * 3, B = b * 3, C = c * 3, l1 = this.len[b], l2 = this.len[c]; let tx = x - P[A], ty = y - P[A + 1], tz = z - P[A + 2], d = Math.sqrt(tx * tx + ty * ty + tz * tz); const mx = (l1 + l2) * .9985; const D = Math.min(Math.max(d, .25), mx); tx /= d; ty /= d; tz /= d; d = D;
    let bx = P[B] - P[A], by = P[B + 1] - P[A + 1], bz = P[B + 2] - P[A + 2]; const cx = P[C] - P[A], cy = P[C + 1] - P[A + 1], cz = P[C + 2] - P[A + 2], cl = 1 / Math.hypot(cx, cy, cz); qarc(t, 0, cx * cl, cy * cl, cz * cl, tx, ty, tz); qrot(t, 4, t, 0, bx, by, bz); let px = t[4] + fx * .06, py = t[5], pz = t[6] + fz * .06; let k = px * tx + py * ty + pz * tz; px -= k * tx; py -= k * ty; pz -= k * tz; k = 1 / (Math.hypot(px, py, pz) || 1);
    const u = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - u * u)) * k, kx = tx * u + px * h, ky = ty * u + py * h, kz = tz * u + pz * h, i1 = 1 / l1; bx *= i1; by *= i1; bz *= i1; qarc(t, 0, bx, by, bz, kx * i1, ky * i1, kz * i1); qmul(t, 8, t, 0, G, a * 4); this.setG(a, t, 8);
    const ex = (P[C] - P[B]) / l2, ey = (P[C + 1] - P[B + 1]) / l2, ez = (P[C + 2] - P[B + 2]) / l2, gx = (tx * d - kx) / l2, gy = (ty * d - ky) / l2, gz = (tz * d - kz) / l2; qarc(t, 0, ex, ey, ez, gx, gy, gz); qmul(t, 8, t, 0, G, b * 4); this.setG(b, t, 8); this.fkP(b); this.fkP(c);
  }
  fkP(i: number) { const p = this.par[i], { P, off } = this; qrot(P, i * 3, this.G, p * 4, off[i * 3], off[i * 3 + 1], off[i * 3 + 2]); P[i * 3] += P[p * 3]; P[i * 3 + 1] += P[p * 3 + 1]; P[i * 3 + 2] += P[p * 3 + 2]; }
  /** 手臂：手腕到目标，肘朝 pole，手的朝向由手指方向 f 和掌心方向 p 定。s=1 左 -1 右；w 是权重 */
  arm(ua: number, s: number, T: F32, ti: number, pole: F32, pi: number, f: F32, fi: number, pm: F32, pmi: number, w: number) {
    const { P, G, t } = this, fa = ua + 1, ha = ua + 2, l1 = this.len[fa], l2 = this.len[ha], ax = P[ua * 3], ay = P[ua * 3 + 1], az = P[ua * 3 + 2]; let x = T[ti] - ax, y = T[ti + 1] - ay, z = T[ti + 2] - az; const d0 = Math.hypot(x, y, z) || 1e-6, d = Math.min(d0, (l1 + l2) * .992); x /= d0; y /= d0; z /= d0;
    let px = pole[pi], py = pole[pi + 1], pz = pole[pi + 2], k = px * x + py * y + pz * z; px -= k * x; py -= k * y; pz -= k * z; k = 1 / (Math.hypot(px, py, pz) || 1); px *= k; py *= k; pz *= k; const u = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(1e-6, l1 * l1 - u * u)), i1 = 1 / l1, i2 = 1 / l2;
    const ux = (x * u + px * h) * i1, uy = (y * u + py * h) * i1, uz = (z * u + pz * h) * i1, vx = (x * (d - u) - px * h) * i2, vy = (y * (d - u) - py * h) * i2, vz = (z * (d - u) - pz * h) * i2;
    // 肘的转轴：左手 = -Y（T 字坐标），右手 = +Y；骨头朝 s*X
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; k = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= k; ny *= k; nz *= k; const Yx = -s * nx, Yy = -s * ny, Yz = -s * nz;
    const col = (o: number, X: number, Y: number, Z: number) => { const a = X * s, b = Y * s, c = Z * s; qbasis(t, o, a, b, c, Yx, Yy, Yz, b * Yz - c * Yy, c * Yx - a * Yz, a * Yy - b * Yx); };
    col(0, ux, uy, uz); qnlerp(t, 4, G, ua * 4, t, 0, w); this.setG(ua, t, 4); this.fkP(fa); this.fkOneG(fa);
    // 手：手指方向 = s*X，掌心 = -Y
    let hx = f[fi], hy = f[fi + 1], hz = f[fi + 2]; k = 1 / Math.hypot(hx, hy, hz); hx *= k; hy *= k; hz *= k; let qx = pm[pmi], qy = pm[pmi + 1], qz = pm[pmi + 2]; k = qx * hx + qy * hy + qz * hz; qx -= k * hx; qy -= k * hy; qz -= k * hz; k = -1 / (Math.hypot(qx, qy, qz) || 1); qx *= k; qy *= k; qz *= k; const a = hx * s, b = hy * s, c = hz * s; qbasis(t, 12, a, b, c, qx, qy, qz, b * qz - c * qy, c * qx - a * qz, a * qy - b * qx);
    // 小臂跟着手转一部分，袖口不拧
    col(0, vx, vy, vz); { /* 手相对小臂的转动拆成摆动和扭转，只要绕小臂的那一份。推掌时手背正好顺着小臂，拿手背方向量会一帧乱跳 */ qmulInv(t, 16, t, 0, t, 12); let raw = 2 * Math.atan2(t[16], t[19]) * s; if (raw > Math.PI) raw -= 6.283185; else if (raw < -Math.PI) raw += 6.283185; const an = raw * .45 * (1 - smooth(2.1, 3.05, Math.abs(raw))) /* 快到半圈时收回去，过了半圈才不会一下翻到另一边 */, q = Math.sin(an / 2); t[20] = vx * q; t[21] = vy * q; t[22] = vz * q; t[23] = Math.cos(an / 2); qmul(t, 24, t, 20, t, 0); for (let i = 0; i < 4; i++) t[i] = t[24 + i]; }
    qnlerp(t, 4, G, fa * 4, t, 0, w); this.setG(fa, t, 4); this.fkP(ha); this.fkOneG(ha); qnlerp(t, 4, G, ha * 4, t, 12, w); this.setG(ha, t, 4); for (let i = 0; i < 15; i++) this.fkOne(ha + 1 + i);
  }
  private fkOneG(i: number) { qmul(this.G, i * 4, this.G, this.par[i] * 4, this.L, i * 4); }
  /** 写蒙皮矩阵：世界旋转 × 绑定旋转的逆 */
  write(m: F32) { const { t, G, P, br, bp } = this; for (let i = 0; i < this.nB; i++) { t[0] = -br[i * 4]; t[1] = -br[i * 4 + 1]; t[2] = -br[i * 4 + 2]; t[3] = br[i * 4 + 3]; qmul(t, 4, G, i * 4, t, 0); qrot(t, 8, t, 4, bp[i * 3], bp[i * 3 + 1], bp[i * 3 + 2]); putMat(m, i, t, 4, P[i * 3] - t[8], P[i * 3 + 1] - t[9], P[i * 3 + 2] - t[10]); } }
  /** 某根骨头从绑定姿势到现在的旋转 */
  delta(i: number, o: F32, oi: number) { const { t, br } = this; t[0] = -br[i * 4]; t[1] = -br[i * 4 + 1]; t[2] = -br[i * 4 + 2]; t[3] = br[i * 4 + 3]; qmul(o, oi, this.G, i * 4, t, 0); }
  /** 绑定空间的点跟着骨头走 */
  carry(i: number, x: number, y: number, z: number, o: F32, oi: number) { const { t, bp, P } = this; this.delta(i, t, 4); qrot(o, oi, t, 4, x - bp[i * 3], y - bp[i * 3 + 1], z - bp[i * 3 + 2]); o[oi] += P[i * 3]; o[oi + 1] += P[i * 3 + 1]; o[oi + 2] += P[i * 3 + 2]; }
}
export function putMat(m: F32, i: number, q: F32, qi: number, tx: number, ty: number, tz: number) {
  const x = q[qi], y = q[qi + 1], z = q[qi + 2], w = q[qi + 3], o = i * 16; m[o] = 1 - 2 * (y * y + z * z); m[o + 1] = 2 * (x * y + z * w); m[o + 2] = 2 * (x * z - y * w); m[o + 3] = 0; m[o + 4] = 2 * (x * y - z * w); m[o + 5] = 1 - 2 * (x * x + z * z); m[o + 6] = 2 * (y * z + x * w); m[o + 7] = 0; m[o + 8] = 2 * (x * z + y * w); m[o + 9] = 2 * (y * z - x * w); m[o + 10] = 1 - 2 * (x * x + y * y); m[o + 11] = 0; m[o + 12] = tx; m[o + 13] = ty; m[o + 14] = tz; m[o + 15] = 1;
}
