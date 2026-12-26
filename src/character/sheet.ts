// 一片布的底子：左右各 C 列、每列 R 行控制点，管相邻关系、朝向、抹平、写骨头矩阵，还有高刷新率下隔几帧才解一次。怎么受力由各自的类写：skirt.ts 旧雨衣下摆，dress.ts 百褶裙和长发。
import { qrot, qnlerp, smooth, wrap, type F32 } from './qmath';
import { putMat, type ModelJson, type Rig } from './rig';

export interface Gust { x: number; y: number; z: number }
export type GustAt = (x: number, y: number, z: number, o: F32) => void;
export abstract class Sheet {
  readonly C: number; readonly R: number; readonly n: number; readonly p: F32; protected v: F32; protected q: F32; protected rest: F32; protected rf: F32; protected out: F32; protected goal: F32; protected t = new Float32Array(24); protected warm = false; protected weld: number[] = []; /** 低画质：少迭代、不做中点碰撞 */ low = false;
  /** 人倒下去的程度 0..1（胯倾斜 25 度内是 0，70 度以上是 1）：目标形状、朝外方向从“只跟朝向”过渡到“跟着胯” */ protected lie = 0; /** 上面那个过渡后的转动（3x3）和各控制点的朝外方向 */ protected bm = new Float32Array(9); protected nw: F32; /** 人在地上走多快，米/秒 */ protected pace = 0;
  /** tied(行)：和上一行连着；side(行, 列)：和后一列连着。断开的地方，朝向和抹平都不跨过去（新主角上三行是裙子、下三行是头发） */
  constructor(m: ModelJson, protected rig: Rig, protected first: number, tied: (j: number) => boolean = () => true, side: (j: number, c: number) => boolean = () => true) {
    const C = this.C = m.skirt.cols, R = this.R = m.skirt.rows.length, n = this.n = 2 * C * R; this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.q = new Float32Array(n * 3); this.goal = new Float32Array(n * 3); this.rest = new Float32Array(m.skirt.nodes.flat(3)); this.rf = new Float32Array(n * 4); this.out = new Float32Array(n * 3); this.nw = new Float32Array(n * 3); this.nb = new Int16Array(n * 4).fill(-1); this.fi = new Uint16Array(n * 4);
    for (let s = 0; s < 2; s++) for (let c = 0; c < C; c++) for (let j = 0; j < R; j++) { const k = (s * C + c) * R + j, i = k * 4, W = c > 0 && side(j, c - 1), E = c < C - 1 && side(j, c), U = j > 0 && tied(j), D = j < R - 1 && tied(j + 1); if (W) this.nb[i] = i - R * 4; if (E) this.nb[i + 1] = i + R * 4; if (U) this.nb[i + 2] = i - 4; if (D) this.nb[i + 3] = i + 4; this.fi[i] = E ? k + R : k; this.fi[i + 1] = W ? k - R : k; this.fi[i + 2] = U ? k - 1 : k; this.fi[i + 3] = D ? k + 1 : k; }
  }
  /** 每个控制点建朝向用的四个邻居：后一列 前一列 上一行 下一行，没有就是自己 */ private fi: Uint16Array;
  protected frames(o: F32) { // 每个控制点按邻居建局部坐标
    const { n, p, fi } = this; for (let i = 0; i < n; i++) {
      const a = fi[i * 4], b = fi[i * 4 + 1], u = fi[i * 4 + 2], w = fi[i * 4 + 3];
      let yx = p[u * 3] - p[w * 3], yy = p[u * 3 + 1] - p[w * 3 + 1], yz = p[u * 3 + 2] - p[w * 3 + 2], l = 1 / (Math.sqrt(yx * yx + yy * yy + yz * yz) || 1); yx *= l; yy *= l; yz *= l; let xx = p[a * 3] - p[b * 3], xy = p[a * 3 + 1] - p[b * 3 + 1], xz = p[a * 3 + 2] - p[b * 3 + 2]; l = xx * yx + xy * yy + xz * yz; xx -= l * yx; xy -= l * yy; xz -= l * yz; l = 1 / (Math.sqrt(xx * xx + xy * xy + xz * xz) || 1); xx *= l; xy *= l; xz *= l;
      // 就是 qmath 的 qbasis，展开写：九个小数当参数传会装箱
      const g = xy * yz - xz * yy, h = xz * yx - xx * yz, k = xx * yy - xy * yx, t = xx + yy + k, q = i * 4;
      if (t > 0) { const s = Math.sqrt(t + 1) * 2; o[q] = (yz - h) / s; o[q + 1] = (g - xz) / s; o[q + 2] = (xy - yx) / s; o[q + 3] = s / 4; } else if (xx > yy && xx > k) { const s = Math.sqrt(1 + xx - yy - k) * 2; o[q] = s / 4; o[q + 1] = (yx + xy) / s; o[q + 2] = (g + xz) / s; o[q + 3] = (yz - h) / s; }
      else if (yy > k) { const s = Math.sqrt(1 + yy - xx - k) * 2; o[q] = (yx + xy) / s; o[q + 1] = s / 4; o[q + 2] = (h + yz) / s; o[q + 3] = (g - xz) / s; } else { const s = Math.sqrt(1 + k - xx - yy) * 2; o[q] = (g + xz) / s; o[q + 1] = (h + yz) / s; o[q + 2] = s / 4; o[q + 3] = (xy - yx) / s; }
    }
  }
  /** 骨头的刚体变换（3x3 加平移），每根 12 个数 */ protected xf = new Float32Array(72);
  protected mat(b: number, o: number) { const { rig, t, xf: m } = this, { bp, P } = rig; rig.delta(b, t, 0); const x = t[0], y = t[1], z = t[2], w = t[3]; m[o] = 1 - 2 * (y * y + z * z); m[o + 1] = 2 * (x * y - z * w); m[o + 2] = 2 * (x * z + y * w); m[o + 3] = 2 * (x * y + z * w); m[o + 4] = 1 - 2 * (x * x + z * z); m[o + 5] = 2 * (y * z - x * w); m[o + 6] = 2 * (x * z - y * w); m[o + 7] = 2 * (y * z + x * w); m[o + 8] = 1 - 2 * (x * x + y * y); for (let k = 0; k < 3; k++) m[o + 9 + k] = P[b * 3 + k] - m[o + k * 3] * bp[b * 3] - m[o + k * 3 + 1] * bp[b * 3 + 1] - m[o + k * 3 + 2] * bp[b * 3 + 2]; }
  /** 攒够多久才解一次 */ protected due = .0133; private owe = 0; /** 上次解算时人的位置，和之后平移了多少 */ private body = new Float64Array(6);
  private shift(x: number, y: number, z: number) { if (x === 0 && y === 0 && z === 0) return; const p = this.p; for (let o = 0; o < p.length; o += 3) { p[o] += x; p[o + 1] += y; p[o + 2] += z; } }
  reset() { this.warm = false; this.owe = 0; this.body.fill(0); }
  /** 平均速度，查抖动用 */
  get jitter() { let s = 0; for (let i = 0; i < this.n * 3; i++) s += Math.abs(this.v[i]); return s / this.n; }
  /** 高刷新率下不必每帧都解：攒够七十五分之一秒再算，中间几帧整片布只跟着人平移，下次解之前退回来，惯性不丢。返回这次要解多久，0 = 这一帧不解 */
  protected wait(dt: number, px: number, py: number, pz: number) {
    if (dt <= 0) return 0; const b0 = this.body; this.owe += dt; if (this.warm && this.owe < this.due && Math.abs(px - b0[0]) + Math.abs(py - b0[1]) + Math.abs(pz - b0[2]) < .4) { this.shift(px - b0[0] - b0[3], py - b0[1] - b0[4], pz - b0[2] - b0[5]); b0[3] = px - b0[0]; b0[4] = py - b0[1]; b0[5] = pz - b0[2]; return 0; }
    this.shift(-b0[3], -b0[4], -b0[5]); this.pace = Math.sqrt((px - b0[0]) ** 2 + (pz - b0[2]) ** 2) / Math.min(this.owe, .05); b0[0] = px; b0[1] = py; b0[2] = pz; b0[3] = b0[4] = b0[5] = 0; dt = Math.min(this.owe, .05); this.owe = 0; return dt;
  }
  /** 胯转得比朝向多（侧身、打滚、爬起）：布跟着胯 */
  protected face(yaw: number) { const a = this.t; this.rig.delta(this.rig.id.hips, a, 0); const d = wrap(2 * Math.atan2(a[1], a[3]) - yaw), m = Math.abs(d) - .4; if (m > 0) yaw += d < 0 ? -m : m; return yaw; }
  /** 算出 lie、bm、nw。先要 mat(胯, 0) */
  protected lean(yaw: number) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), { rig, n, t: a, xf: X, bm: M, nw } = this, lie = this.lie = this.warm ? 1 - smooth(.342, .906, X[4]) : 0; if (lie > 0) { rig.delta(rig.id.hips, a, 0); a[4] = a[6] = 0; a[5] = Math.sin(yaw / 2); a[7] = Math.cos(yaw / 2); qnlerp(a, 8, a, 4, a, 0, lie); const x = a[8], y = a[9], z = a[10], w = a[11]; M[0] = 1 - 2 * (y * y + z * z); M[1] = 2 * (x * y - z * w); M[2] = 2 * (x * z + y * w); M[3] = 2 * (x * y + z * w); M[4] = 1 - 2 * (x * x + z * z); M[5] = 2 * (y * z - x * w); M[6] = 2 * (x * z - y * w); M[7] = 2 * (y * z + x * w); M[8] = 1 - 2 * (x * x + y * y); } else { M[0] = M[8] = cy; M[2] = sy; M[6] = -sy; M[1] = M[3] = M[5] = M[7] = 0; M[4] = 1; }
    for (let i = 0, o0 = this.out; i < n * 3; i += 3) { const x = o0[i], z = o0[i + 2]; nw[i] = x * M[0] + z * M[2]; nw[i + 1] = x * M[3] + z * M[5]; nw[i + 2] = x * M[6] + z * M[8]; }
  }
  /** 相邻控制点的转动互相平均一下，网格不出尖角 */
  private blur(fr: F32) { const { rf } = this, d = this.dq ??= new Float32Array(this.n * 4), e = this.dr ??= new Float32Array(this.n * 4); for (let i = 0; i < this.n * 4; i += 4) { const ax = fr[i], ay = fr[i + 1], az = fr[i + 2], aw = fr[i + 3], bx = -rf[i], by = -rf[i + 1], bz = -rf[i + 2], bw = rf[i + 3]; d[i] = ax * bw + aw * bx + ay * bz - az * by; d[i + 1] = ay * bw + aw * by + az * bx - ax * bz; d[i + 2] = az * bw + aw * bz + ax * by - ay * bx; d[i + 3] = aw * bw - ax * bx - ay * by - az * bz; }
    const N = this.nb; for (let i = 0, n4 = this.n * 4; i < n4; i += 4) { let x = d[i] * 2, y = d[i + 1] * 2, z = d[i + 2] * 2, w = d[i + 3] * 2; for (let m = 0; m < 4; m++) { const k = N[i + m]; if (k < 0) continue; const u = m < 2 ? 1 : .8, g = d[k] * d[i] + d[k + 1] * d[i + 1] + d[k + 2] * d[i + 2] + d[k + 3] * d[i + 3] < 0 ? -u : u; x += d[k] * g; y += d[k + 1] * g; z += d[k + 2] * g; w += d[k + 3] * g; } const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); e[i] = x * l; e[i + 1] = y * l; e[i + 2] = z * l; e[i + 3] = w * l; }
    for (let c = 0; c < this.weld.length; c += 2) { const i = this.weld[c] * 4, k = this.weld[c + 1] * 4, g = e[i] * e[k] + e[i + 1] * e[k + 1] + e[i + 2] * e[k + 2] + e[i + 3] * e[k + 3] < 0 ? -1 : 1; let l = 0; for (let z = 0; z < 4; z++) { const v = e[i + z] + e[k + z] * g; e[i + z] = v; l += v * v; } l = 1 / Math.sqrt(l); for (let z = 0; z < 4; z++) e[k + z] = e[i + z] *= l; } // 缝在一起的点转动也一致，缝不裂
    for (let i = 0; i < this.n * 4; i += 4) { const ax = e[i], ay = e[i + 1], az = e[i + 2], aw = e[i + 3], bx = rf[i], by = rf[i + 1], bz = rf[i + 2], bw = rf[i + 3]; fr[i] = ax * bw + aw * bx + ay * bz - az * by; fr[i + 1] = ay * bw + aw * by + az * bx - ax * bz; fr[i + 2] = az * bw + aw * bz + ax * by - ay * bx; fr[i + 3] = aw * bw - ax * bx - ay * by - az * bz; } }
  private nb: Int16Array; private fr: F32 | null = null; private dq: F32 | null = null; private dr: F32 | null = null;
  write(m: F32, px: number, py: number, pz: number) { const { n, p, rest, rf, t } = this; const fr = this.fr ??= new Float32Array(n * 4); this.frames(fr); this.blur(fr); for (let i = 0; i < n; i++) { t[0] = -rf[i * 4]; t[1] = -rf[i * 4 + 1]; t[2] = -rf[i * 4 + 2]; t[3] = rf[i * 4 + 3]; // fr * rf^-1
      const ax = fr[i * 4], ay = fr[i * 4 + 1], az = fr[i * 4 + 2], aw = fr[i * 4 + 3], bx = t[0], by = t[1], bz = t[2], bw = t[3]; t[4] = ax * bw + aw * bx + ay * bz - az * by; t[5] = ay * bw + aw * by + az * bx - ax * bz; t[6] = az * bw + aw * bz + ax * by - ay * bx; t[7] = aw * bw - ax * bx - ay * by - az * bz; qrot(t, 8, t, 4, rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]); putMat(m, this.first + i, t, 4, p[i * 3] - px - t[8], p[i * 3 + 1] - py - t[9], p[i * 3 + 2] - pz - t[10]); } }
  abstract step(dt: number, px: number, py: number, pz: number, wind: Gust, yaw: number, gust: GustAt, vy0?: number, kneel?: number): void;
}
