// 共享内存里的一张总表：全部体和形状的说明、两份位姿速度（这一步读一份、写另一份）、改动日志。主控线程写说明，每个世界自己挑要用的抄走。
// 编号就是 Flat 的编号，各世界一致。
import type { BodyDef, ShapeDef } from '../core/flat';
export const NB = 16384, NS = 32768, LOG = 1 << 19, POOL = 1 << 21, W = 16, TOUCH = 1 << 15, REP = 1 << 13;
/** 控制格 */ export const C = { SEQ: 0, PENDING: 1, CMD: 2, STEP: 3, BUF: 4, ND: 5, LOG: 6, K: 7, WANT: 8, WEIGH: 9, WAKE: 10, FAIL: 11, NREP: 32, STAT: 64 } as const;
export const CMD = { STEP: 1, CATCH: 2, RESET: 3, IDLE: 4 } as const;
/** 日志里的种类 */ export const E = { NEWB: 1, DROPB: 2, TYPE: 3, POSE: 4, DAMP: 5, VEL: 6, NEWS: 7, DROPS: 8, GROUP: 9 } as const;
/** 每个世界报上来的数，毫秒和个数 */ export const ST = ['log', 'member', 'statics', 'sync', 'solve', 'write', 'own', 'ring1', 'ring2', 'fixed', 'made', 'total', 'rUser', 'rBroad', 'rNarrow', 'rSolver', 'rStep', 'cleaned', 'rest', 'passes'] as const, NST = 24;
const parts = [['ctl', Int32Array, 1024], ['stat', Float64Array, W * NST], ['h', Float64Array, 4],
  ['bType', Int32Array, NB], ['bCcd', Int32Array, NB], ['bDamp', Float32Array, NB * 2], ['bOwner', Int32Array, NB], ['bFirst', Int32Array, NB], ['bLoad', Float32Array, NB], ['dl', Int32Array, NB], ['want', Int32Array, NB],
  ['pose', Float32Array, NB * 14], ['vel', Float32Array, NB * 12],
  ['sBody', Int32Array, NS], ['sNext', Int32Array, NS], ['sKind', Int32Array, NS], ['sGroups', Int32Array, NS], ['sOff', Int32Array, NS], ['sCnt', Int32Array, NS], ['sF', Float32Array, NS * 16], ['box', Float32Array, NS * 12], ['obb', Float32Array, NS * 32],
  ['sR', Float32Array, NS], ['tAt', Int32Array, NS], ['tN', Int32Array, NS], ['tStep', Int32Array, NS], ['touch', Int32Array, W * TOUCH], ['rep', Float64Array, W * REP * 6],
  ['log', Int32Array, LOG], ['pool', Float32Array, POOL]] as const;
type Arr = { [P in (typeof parts)[number] as P[0]]: InstanceType<P[1]> };
export interface Tables extends Arr { sab: SharedArrayBuffer }
export function tables(sab?: SharedArrayBuffer): Tables { let n = 0; const at: number[] = []; for (const [, A, k] of parts) { n = (n + 63) & ~63; at.push(n); n += A.BYTES_PER_ELEMENT * k; } const s = sab ?? new SharedArrayBuffer(n), T = { sab: s } as Record<string, unknown>; parts.forEach(([k, A, c], i) => { T[k] = new A(s, at[i], c); }); return T as unknown as Tables; }
/** sF 里的位置：半边长 3、相对位姿 7、质量、惯量 3、摩擦、弹性；报告阈值放 sR */ export const F = { HALF: 0, LOCAL: 3, MASS: 10, INERTIA: 11, FRICTION: 14, REST: 15 } as const;
/** 算一个形状的包围盒写进第 buf 份，g 是额外余量 */
export function boxOf(T: Tables, s: number, buf: number, g: number) {
  const f = T.sF, o = s * 16, b = T.sBody[s], q = (buf * NS + s) * 6, B = T.box; let x = f[o + 3], y = f[o + 4], z = f[o + 5], a = f[o + 6], c = f[o + 7], d = f[o + 8], w = f[o + 9];
  if (b >= 0) { const P = T.pose, i = (buf * NB + b) * 7, A = P[i + 3], K = P[i + 4], D = P[i + 5], Q = P[i + 6], tx = 2 * (K * z - D * y), ty = 2 * (D * x - A * z), tz = 2 * (A * y - K * x), X = x + Q * tx + K * tz - D * ty, Y = y + Q * ty + D * tx - A * tz, Z = z + Q * tz + A * ty - K * tx; x = X + P[i]; y = Y + P[i + 1]; z = Z + P[i + 2]; const a2 = Q * a + A * w + K * d - D * c, c2 = Q * c - A * d + K * w + D * a, d2 = Q * d + A * c - K * a + D * w; w = Q * w - A * a - K * c - D * d; a = a2; c = c2; d = d2; }
  const hx = f[o], hy = f[o + 1], hz = f[o + 2], ex = Math.abs(1 - 2 * (c * c + d * d)) * hx + Math.abs(2 * (a * c - d * w)) * hy + Math.abs(2 * (a * d + c * w)) * hz + g, ey = Math.abs(2 * (a * c + d * w)) * hx + Math.abs(1 - 2 * (a * a + d * d)) * hy + Math.abs(2 * (c * d - a * w)) * hz + g, ez = Math.abs(2 * (a * d - c * w)) * hx + Math.abs(2 * (c * d + a * w)) * hy + Math.abs(1 - 2 * (a * a + c * c)) * hz + g;
  const U = T.obb, u = (buf * NS + s) * 16; U[u] = x; U[u + 1] = y; U[u + 2] = z; U[u + 3] = 1 - 2 * (c * c + d * d); U[u + 4] = 2 * (a * c + d * w); U[u + 5] = 2 * (a * d - c * w); U[u + 6] = 2 * (a * c - d * w); U[u + 7] = 1 - 2 * (a * a + d * d); U[u + 8] = 2 * (c * d + a * w); U[u + 9] = 2 * (a * d + c * w); U[u + 10] = 2 * (c * d - a * w); U[u + 11] = 1 - 2 * (a * a + c * c); U[u + 12] = hx; U[u + 13] = hy; U[u + 14] = hz; U[u + 15] = g;
  B[q] = x - ex; B[q + 1] = y - ey; B[q + 2] = z - ez; B[q + 3] = x + ex; B[q + 4] = y + ey; B[q + 5] = z + ez;
}
/** 两个斜盒子隔没隔开（只查六条面轴，偏保守）。包围盒叠着的里头五分之四其实没碰，重叠圈里要尽量少装 */
export function apart(U: Float32Array, a: number, b: number): boolean {
  const g = U[a + 15] + U[b + 15], dx = U[b] - U[a], dy = U[b + 1] - U[a + 1], dz = U[b + 2] - U[a + 2]; for (let t = 0; t < 2; t++) { const p = t ? b : a, o = t ? a : b; for (let k = 0; k < 3; k++) { const x = U[p + 3 + k * 3], y = U[p + 4 + k * 3], z = U[p + 5 + k * 3]; if (Math.abs(dx * x + dy * y + dz * z) > g + U[p + 12 + k] + U[o + 12] * Math.abs(U[o + 3] * x + U[o + 4] * y + U[o + 5] * z) + U[o + 13] * Math.abs(U[o + 6] * x + U[o + 7] * y + U[o + 8] * z) + U[o + 14] * Math.abs(U[o + 9] * x + U[o + 10] * y + U[o + 11] * z)) return true; } } return false; }
/** 一步里包围盒要多留多少：这一步能走多远，加接触的预判距离 */
export function slack(T: Tables, b: number, buf: number, h: number) { const v = T.vel, i = (buf * NB + b) * 6; return 0.02 + h * (Math.sqrt(v[i] * v[i] + v[i + 1] * v[i + 1] + v[i + 2] * v[i + 2]) + 0.3 * Math.min(8, Math.sqrt(v[i + 3] * v[i + 3] + v[i + 4] * v[i + 4] + v[i + 5] * v[i + 5]))); }
/** 两个形状按碰撞组该不该碰 */ export const meet = (a: number, b: number) => ((a >>> 16) & b) !== 0 && ((b >>> 16) & a & 0xffff) !== 0;
export type { BodyDef, ShapeDef };
