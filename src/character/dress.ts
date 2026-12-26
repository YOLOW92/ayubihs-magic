// 新主角的百褶裙和长发，共用一片控制点：左右各 9 列 x 6 行，第 0–2 行裙子（腰下、中段、裙边），第 3–5 行头发（发束根、肩、发梢），中间断开。
// 第 0 行跟胯、第 3 行跟头，其余 72 个点受重力、惯性、风和气浪。裙子和头发各解各的，哪边静了哪边少算。
// 裙子翻起来有上限（limit），什么姿势都不关：每列和“胯的正下方”夹角人正着时不过 52 度（裙子短就更小，保证裙边至少低于胯关节 13 厘米）、倒立时 32 度；前面和侧面的列还可以搭在抬起的大腿上，大腿折着又弯腰、倒过来时后片压在大腿后侧（cones）。
import { GU } from './look_gal';
import { clamp, noise1, smooth, type F32 } from './qmath';
import type { ModelJson, Rig } from './rig';
import { Sheet, type Gust, type GustAt } from './sheet';

/** 头发前面那几列搭在锁骨前，和后面的不连：相邻两列离得最远的地方就是断口，都挨着就没有断口（-1） */
const parting = (m: ModelJson) => { const N = m.skirt.nodes[0]; let k = 0, d = 0; for (let c = 0; c < N.length - 1; c++) { const a = N[c][S + 1], b = N[c + 1][S + 1], l = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); if (l > d) { d = l; k = c; } } return d > .09 ? k : -1; };
const S = 3, RAD = Math.PI / 180, UP = 52 * RAD, DOWN = 32 * RAD, /** 贴着大腿时最多翘开多少：腿抬一点时，腿抬过七十度以后，人倒着、后片压在大腿后侧时 */ LEG = 30 * RAD, FLAT = 9 * RAD, BACK = 22 * RAD;
/** 大腿抬起来时搭在腿上的列（后中→前中）和行 */
const KN = [0, 0, 0, .25, .65, 1, 1, .8, .55], KF = [.4, 1, 1];
/** 人弯下去、倒过来而且大腿折着时，后面这几列压在大腿后侧；每列听另一条腿几成（前后正中各听一半，两腿分开时裙片横着绷在中间，不会被两边扯出尖角） */
const BK = [1, 1, 1, .7, .3, 0, 0, 0, 0], OTHER = [.5, .32, .12, 0, 0, 0, .12, .32, .5];
/** 各行：随阵风甩动的幅度、跟着大腿往外走几成、保形刚度。前三个裙子，后三个头发 */
const FL = [0, .4, .9, 0, .7, 1.5], FOL = [.3, .75, .9], HIP = [1, .75, .6], HOLD = [1, .22, .09, 1, .10, .025], /** 短发（发束根到梢不到 20 厘米）：硬一些，自己弹回来 */ BOB = [1, .20, .11];
/** 腿的四根胶囊：左大腿 左小腿 右大腿 右小腿，两端半径（带一层布的余量）。关节不在腿的正中：大腿的肉偏前、小腿的偏后，轴线往前（正）往后（负）挪这么多 */
const LR = [[.088, .062], [.062, .045]], LZ = [[.019, .014], [-.018, -.010]];
/** 手和小臂多粗 */
const HAND = .056;
/** 目标形状里各行离中轴放大几成：裙边撑开一点、中段收一点，是 A 字不是灯笼 */
export const FLARE = [1, .94, 1.10];
/** 骨盆：两个大腿关节之间横着的一根，往后挪一点，半径 */
const PV = [-.03, -.022, .100];
/** 头发的碰撞体半径（故意偏大，实际用的是它和静止距离里小的那个：头发不能比站着时更贴近身体）：脖子 头 胸左右 锁骨左右 上臂左右 */
const HR = [.080, .112, .135, .135, .085, .085, .066, .066], HN = HR.length;
/** 一根边：a b 最短 最长 力度；在最短和最长之间不管 */
class Edges {
  private i: number[] = []; private f: number[] = []; e = new Uint16Array(0); k = new Float32Array(0);
  add(a: number, b: number, l: number, lo: number, hi: number, w: number, free: (i: number) => number) { const x = free(a), y = free(b); this.i.push(a * 3, b * 3); this.f.push(l * lo, l * hi, w * x / (x + y || 1), w * y / (x + y || 1)); }
  done() { this.e = new Uint16Array(this.i); this.k = new Float32Array(this.f); return this; }
  pull(p: F32) { const { e, k } = this; for (let c = 0, m = 0; c < e.length; c += 2, m += 4) { const i = e[c], j = e[c + 1], x = p[i] - p[j], y = p[i + 1] - p[j + 1], z = p[i + 2] - p[j + 2], l = Math.sqrt(x * x + y * y + z * z) + 1e-6, r = l < k[m] ? k[m] : l > k[m + 1] ? k[m + 1] : 0; if (r === 0) continue; const u = (l - r) / l, a = u * k[m + 2], b = u * k[m + 3]; p[i] -= x * a; p[i + 1] -= y * a; p[i + 2] -= z * a; p[j] += x * b; p[j + 1] += y * b; p[j + 2] += z * b; } }
}

export class Dress extends Sheet {
  private skE = new Edges(); private hrE = new Edges(); /** 会动的点：裙子 1–2 行、头发 4–5 行 */ private skI: Uint16Array; private hrI: Uint16Array; /** 边中点：a b，都查 .5 处 */ private skM: Uint16Array; private hrM: Uint16Array;
  private legs: number[]; private lim: F32; private slack: F32; private hl: F32; private rd = new Float32Array(12); private dev = new Float32Array(4); private cap = new Float32Array(32); private ct = new Float32Array(16); /** 左右小臂加手：起点 方向 1/长平方，在裙子边上才算 */ private hv = new Float32Array(14); private near = [false, false]; /** 两个大腿关节的正中 */ private hj = new Float64Array(3); /** 离骨盆那根的静止距离；骨盆的端点和方向 */ private pl: F32; private pv = new Float32Array(7); private hc = new Float32Array(HN * 8); private hb = new Float32Array(HN * 6); private hd = new Float32Array(HN);
  /** 每一点离腰至少这么远（静止长度的八成八） */ private drop: F32; private lap = new Float32Array(2); private T = new Float32Array(6); /** 后片压着大腿后侧几成，左右 */ private fold = new Float32Array(2); /** 每列跟大腿走几成；每列许可的方向，九个数：靠胯的方向和余弦；从它朝大腿方向转过去的那根垂直轴、最多转几弧度、转到头时的余弦（不许靠大腿的列转角是 0） */ private kn: F32; private cone: F32; /** 每个头发点跟胸口走几成（其余跟头）：长发越往下越跟身子，短发到不了肩，全跟头 */ private torso: F32; private hold = HOLD; private sit = false; private wn: F32; private gk = new Float32Array(6); private hit = new Float64Array(3); private time = 0; private wave = 0; private wf = 2; private loose = 0; private qs = 0; private qh = 0; /** 人正着时的上限 */ private up = UP; private cos0 = 1;
  /** 头发相对身体飘得多快，米/秒，给抗锯齿那层看 */ hairV = 0; private was = new Float64Array(3);
  constructor(m: ModelJson, rig: Rig, first: number) {
    const cut = parting(m); super(m, rig, first, j => j !== S, (j, c) => j < S || c !== cut); this.due = .0035; /* 裙子翻起的上限一帧都不许漏，高刷新率下也每帧解 */ const { C, R, n, rest: r } = this, id = (s: number, c: number, j: number) => (s * C + c) * R + j, free = (i: number) => +(i % R % S > 0), len = (a: number, b: number) => Math.hypot(r[a * 3] - r[b * 3], r[a * 3 + 1] - r[b * 3 + 1], r[a * 3 + 2] - r[b * 3 + 2]), sk = (a: number, b: number, lo: number, hi: number, w: number) => this.skE.add(a, b, len(a, b), lo, hi, w, free), hr = (a: number, b: number, lo: number, hi: number, w: number) => this.hrE.add(a, b, len(a, b), lo, hi, w, free);
    const si: number[] = [], hi: number[] = [], sm: number[] = [], hm: number[] = [];
    for (let s = 0; s < 2; s++) for (let c = 0; c < C; c++) {
      for (let j = 1; j < S; j++) { si.push(id(s, c, j)); sk(id(s, c, j), id(s, c, j - 1), .9, 1, 1); if (c < C - 1) { sk(id(s, c, j), id(s, c + 1, j), .6, j > 1 ? 1.8 : 1.5, .9); /* 褶里还藏着一倍多的布，能打开，拉过头才往回收 */ sk(id(s, c, j), id(s, c + 1, j - 1), .75, 1.25, .35); sk(id(s, c + 1, j), id(s, c, j - 1), .75, 1.25, .35); sm.push(id(s, c, j), id(s, c + 1, j)); } } sk(id(s, c, 2), id(s, c, 0), .9, 1, .6); sm.push(id(s, c, 2), id(s, c, 1));
      for (let j = S + 1; j < R; j++) { hi.push(id(s, c, j)); hr(id(s, c, j), id(s, c, j - 1), .85, 1.01, 1); hm.push(id(s, c, j), id(s, c, j - 1)); if (c < C - 1 && c !== cut) hr(id(s, c, j), id(s, c + 1, j), .5, 1.2, .15); } hr(id(s, c, S + 2), id(s, c, S), .7, 1, .15);
    }
    for (let j = 0; j < S; j++) this.weld.push(id(0, 0, j), id(1, 0, j), id(0, C - 1, j), id(1, C - 1, j)); for (let j = S; j < R; j++) this.weld.push(id(0, 0, j), id(1, 0, j));
    this.kn = new Float32Array(2 * C); this.cone = new Float32Array(18 * C); this.skE.done(); this.hrE.done(); this.skI = new Uint16Array(si); this.hrI = new Uint16Array(hi); this.skM = new Uint16Array(sm); this.hrM = new Uint16Array(hm); this.wn = new Float32Array(n * 3);
    const bp = rig.bp, I = rig.id, leg = ['L', 'R'].flatMap(s => [[I['thigh' + s], I['calf' + s]], [I['calf' + s], I['foot' + s]]]), P = (b: string, x = 0, y = 0, z = 0) => [bp[I[b] * 3] + x, bp[I[b] * 3 + 1] + y, bp[I[b] * 3 + 2] + z], far = (i: number, A: number[], B: number[]) => { const e = B.map((v, k) => v - A[k]), d = A.map((v, k) => r[i * 3 + k] - v), u = clamp((d[0] * e[0] + d[1] * e[1] + d[2] * e[2]) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2 || 1), 0, 1); return Math.hypot(d[0] - e[0] * u, d[1] - e[1] * u, d[2] - e[2] * u); }, J = (b: number) => [bp[b * 3], bp[b * 3 + 1], bp[b * 3 + 2]];
    // 静止时离身体本来就近的点，碰撞半径不能比静止距离还大，否则站着也会被撑开
    this.legs = leg.flat(); const legs0 = leg[0][0]; this.lim = new Float32Array(n * 4); this.slack = new Float32Array(n); leg.forEach(([a, b], k) => { const A = J(a), B = J(b); A[2] += LZ[k & 1][0]; B[2] += LZ[k & 1][1]; const l = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]); for (let z = 0; z < 3; z++) this.rd[k * 3 + z] = (B[z] - A[z]) / l; for (let i = 0; i < n; i++) this.lim[i * 4 + k] = far(i, A, B) - .004; }); for (let i = 0; i < n; i++) this.slack[i] = Math.max(0, this.lim[i * 4 + (i < n / 2 ? 0 : 2)] - LR[0][0]) * .7;
    { const a = J(leg[0][0]), b = J(leg[2][0]); for (const e of [a, b]) { e[1] += PV[0]; e[2] += PV[1]; } this.pl = new Float32Array(n); for (let i = 0; i < n; i++) this.pl[i] = Math.min(PV[2], far(i, a, b) - .004); }
    const cz = bp[I.chest * 3 + 2], top = bp[I.clavL * 3 + 1] - .03, low = bp[I.spine2 * 3 + 1], hs = ['L', 'R'].map(s => (s === 'L' ? 1 : -1)); const B = [P('neck'), P('head', 0, .02), P('head', 0, .085, .015), P('head', 0, .086, .015), ...hs.flatMap(s => [[s * .052, low, cz], [s * .052, top, cz]]), ...hs.flatMap(s => [P('neck', s * .03, -.03), P(s > 0 ? 'uparmL' : 'uparmR')]), ...hs.flatMap(s => [P(s > 0 ? 'uparmL' : 'uparmR'), P(s > 0 ? 'loarmL' : 'loarmR')])];
    this.hb.set(B.flat()); this.hl = new Float32Array(n * HN); for (let i = 0; i < n; i++) for (let k = 0; k < HN; k++) this.hl[i * HN + k] = far(i, B[k * 2], B[k * 2 + 1]) - .001;
    const nz = bp[I.neck * 3 + 2]; for (let i = 0; i < n; i++) { const x = r[i * 3], z = r[i * 3 + 2] - (i % R < S ? 0 : nz), d = Math.hypot(x, z) || 1; this.out[i * 3] = x / d; this.out[i * 3 + 2] = z / d; }
    this.drop = new Float32Array(n); for (let i = 0; i < n; i++) if (i % R > 0 && i % R < S) this.drop[i] = len(i, i - i % R) * .88;
    { let up = UP; for (let c = 0; c < 2 * C; c++) { const a = c * R, y = r[a * 3 + 1] - bp[legs0 * 3 + 1]; up = Math.min(up, Math.acos(clamp((y + .13) / len(a, a + 2), .3, .95))); } this.up = up; }
    { const y0 = bp[I.neck * 3 + 1] - .02; this.torso = new Float32Array(n); for (let i = 0; i < n; i++) if (i % R > S) this.torso[i] = (i % R === S + 1 ? .5 : 1) * smooth(y0, y0 - .09, r[i * 3 + 1]); if (r[S * 3 + 1] - r[(R - 1) * 3 + 1] < .2) this.hold = [...HOLD.slice(0, S), ...BOB]; }
    this.p.set(r); this.frames(this.rf);
  }
  reset() { super.reset(); this.qs = this.qh = 0; this.loose = 0; }
  /** 一个绑定空间的点经 xf 的第 o 组变换，写进 q[i] */
  private put(o: number, x: number, y: number, z: number, q: F32, i: number) { const X = this.xf; q[i] = X[o] * x + X[o + 1] * y + X[o + 2] * z + X[o + 9]; q[i + 1] = X[o + 3] * x + X[o + 4] * y + X[o + 5] * z + X[o + 10]; q[i + 2] = X[o + 6] * x + X[o + 7] * y + X[o + 8] * z + X[o + 11]; }
  /** px py pz 角色世界位置；wind 稳定风速；gust 某点的瞬时气流；vy0 腾空时的竖直速度；kneel 单膝跪地几成 */
  step(dt: number, px: number, py: number, pz: number, wind: Gust, yaw: number, gust: GustAt, vy0 = 0, kneel = 0) {
    dt = this.wait(dt, px, py, pz); if (dt <= 0) return; const { rig, n, p, v, rest, goal, R, C, legs, xf: X, bm: M, nw, T, t: a, pace } = this, I = rig.id, h0 = I.hips * 3, P = rig.P; yaw = this.face(yaw);
    this.mat(I.hips, 0); this.mat(legs[0], 12); this.mat(legs[4], 24); this.mat(I.spine1, 36); this.mat(I.head, 48); this.mat(I.chest, 60); this.lean(yaw); const warm = this.warm, lie = this.lie, half = n / 2;
    for (let i = 0; i < n; i++) if (i % R >= S) { const o = i * 3, x = this.out[o], z = this.out[o + 2]; nw[o] = x * X[60] + z * X[62]; nw[o + 1] = x * X[63] + z * X[65]; nw[o + 2] = x * X[66] + z * X[68]; }
    this.sit = false; for (let g = 0; g < 2; g++) { const A = legs[g * 4] * 3, B = legs[g * 4 + 1] * 3, x = P[B] - P[A], y = P[B + 1] - P[A + 1], z = P[B + 2] - P[A + 2], l = 1 / Math.sqrt(x * x + y * y + z * z), dn = -(x * M[1] + y * M[4] + z * M[7]) * l, fw = (x * M[2] + y * M[5] + z * M[8]) * l; T[g * 3] = x * l; T[g * 3 + 1] = y * l; T[g * 3 + 2] = z * l; if (dn < (pace < 1.5 ? .84 : .5)) this.sit = true; this.lap[g] = Math.max(g ? 0 : kneel, fw > 0 ? .9 * (1 - smooth(-.05, .46, dn)) : 0); this.fold[g] = warm ? (1 - smooth(.30, .72, X[4])) * smooth(.22, .75, T[g * 3] * X[2] + T[g * 3 + 1] * X[5] + T[g * 3 + 2] * X[8]) : 0; }
    GU.uSit.value.set(smooth(.45, .9, this.lap[0]), smooth(.45, .9, this.lap[1])); this.cos0 = Math.cos(this.up + (Math.min(DOWN, this.up) - this.up) * smooth(.2, -.5, X[4])); this.cones();
    // 目标形状
    const hx = P[h0] + px, hy = P[h0 + 1] + py, hz = P[h0 + 2] + pz, bx = rig.bp[h0], by = rig.bp[h0 + 1], bz = rig.bp[h0 + 2];
    for (let i = 0; i < n; i++) {
      const o = i * 3, j = i % R, rx = rest[o], ry = rest[o + 1], rz = rest[o + 2];
      if (j >= S) { const u = this.torso[i]; this.put(48, rx, ry, rz, a, 0); if (u > 0) { this.put(60, rx, ry, rz, a, 3); for (let k = 0; k < 3; k++) a[k] += (a[3 + k] - a[k]) * u; } goal[o] = a[0] + px; goal[o + 1] = a[1] + py; goal[o + 2] = a[2] + pz; continue; }
      if (j === 0) { this.put(0, rx, ry, rz, a, 0); this.put(36, rx, ry, rz, a, 3); for (let k = 0; k < 3; k++) goal[o + k] = a[k] + (a[3 + k] - a[k]) * .25; goal[o] += px; goal[o + 1] += py; goal[o + 2] += pz; continue; } // 腰线跟着腰椎弯一部分，前倾时不塌
      const wide = FLARE[j] + (.86 - FLARE[j]) * lie /* 躺着、趴着时布塌下来贴着腿，不撑成筒 */, fx = rx * wide, fz = rz * wide, x = fx - bx, y = ry - by, z = fz - bz; let gx = hx + x * M[0] + y * M[1] + z * M[2], gy = hy + x * M[3] + y * M[4] + z * M[5], gz = hz + x * M[6] + y * M[7] + z * M[8];
      { const k = HIP[j]; this.put(0, fx, ry, fz, a, 0); gx += (a[0] + px - gx) * k; gy += (a[1] + py - gy) * k; gz += (a[2] + pz - gz) * k; } // 胯前后倾时，中段跟着胯走（不然臀部从后面顶出来），裙边也跟六成，保持上窄下宽
      if (warm) { // 大腿顶到裙子那一侧，布才跟着走
        const g = i < half ? 0 : 1; const c = i / R | 0, kn = this.kn[c], fl = kn > .01 ? 1 - .14 * kn : 1; this.put(g ? 24 : 12, rx, ry, rz * fl, a, 0); /* 坐着、跪着时布贴在腿面上，不像站着那样离腿一掌远 */ const dx = a[0] + px - gx, dy = a[1] + py - gy, dz = a[2] + pz - gz; if (kn > .01) { const k = kn * KF[j]; gx += dx * k; gy += dy * k; gz += dz * k; } else { const d = dx * nw[o] + dy * nw[o + 1] + dz * nw[o + 2], e = d - this.slack[i]; if (e > 0) { const k = (e > .07 ? 1 : e / .07) * FOL[j] * e / d; gx += dx * k; gy += (dy > -.05 || lie > .5 ? dy : -.05) * k; gz += dz * k; } }
      }
      goal[o] = gx; goal[o + 1] = gy; goal[o + 2] = gz;
    }
    if (!warm || Math.hypot(p[0] - goal[0], p[1] - goal[1], p[2] - goal[2]) > 1.5) { p.set(goal); v.fill(0); this.warm = true; }
    this.colliders(px, py, pz); this.air(dt, wind, gust); const lo = this.loose; this.time += dt;
    const most = Math.max(2, Math.min(5, Math.ceil(dt * 120 - .1))), least = 1 + +(dt > .012), a1 = this.qs > .4 && lo < .05 ? least : most, a2 = this.qh > .4 && lo < .05 ? least : most;
    this.skirt(dt / a1, a1, px, py, pz, yaw, vy0); this.hair(dt / a2, a2, py); this.qs = this.speed(this.skI) < .35 ? this.qs + dt : 0; this.qh = this.speed(this.hrI) < .35 ? this.qh + dt : 0;
    { const w = this.was, x = (px - w[0]) / dt, y = (py - w[1]) / dt, z = (pz - w[2]) / dt, H = this.hrI; w[0] = px; w[1] = py; w[2] = pz; let s = 0; for (let k = 0; k < H.length; k++) { const o = H[k] * 3, a = v[o] - x, b = v[o + 1] - y, c = v[o + 2] - z; s += Math.sqrt(a * a + b * b + c * c); } this.hairV += (Math.min(9, s / H.length) - this.hairV) * Math.min(1, dt * 12); }
  }
  /** 平均速度，每个分量绝对值之和，和旧下摆同一把尺 */
  private speed(I: Uint16Array) { const v = this.v; let s = 0; for (let k = 0; k < I.length; k++) { const o = I[k] * 3; s += Math.abs(v[o]) + Math.abs(v[o + 1]) + Math.abs(v[o + 2]); } return s / I.length; }
  /** 每个点的风。阵风是顺着风向传过布面的行波：不同列相位错开，越往下甩得越大 */
  private air(dt: number, wind: Gust, gust: GustAt) {
    const { p, R, n, t: a, wn, nw, time: T } = this, at = (gust as { at?: (p: F32, i: number, o: F32) => void }).at; let top = 0;
    for (let i = 0; i < n; i++) { const o = i * 3, j = i % R; if (j % S === 0) continue; const tb = 1 + noise1(T * 1.7 + p[o] * 1.3, i >> 2) * .5 + noise1(T * 4.1 + p[o + 2] * 2, 9 + j) * .3; if (at) at(p, o, a); else gust(p[o], p[o + 1], p[o + 2], a); const gm = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); if (gm > top) top = gm; wn[o] = wind.x * tb; wn[o + 1] = wind.y; wn[o + 2] = wind.z * tb;
      if (gm > .5) { const c = i / R | 0, al = (p[o] * a[0] + p[o + 2] * a[2]) / gm, ph = this.wave + al * 7 - (j * .9) + c * .55, lull = .55 + .45 * noise1(T * .8, 40) + .35 * noise1(T * 2.7 + al, 41), w = (Math.sin(ph) + .55 * Math.sin(ph * 1.63 + c * 1.7)) * gm * FL[j] * (.5 + .5 * lull), fl = .55 + .6 * lull; this.wf = 2.1 + Math.min(gm, 14) * .17; wn[o] += a[0] * fl + nw[o] * w; wn[o + 1] += a[1] * (.6 + .6 * fl) + Math.abs(w) * .25; wn[o + 2] += a[2] * fl + nw[o + 2] * w; } }
    this.wave += dt * 6.2832 * this.wf; this.loose = Math.max(this.loose * Math.exp(-1.5 * dt), clamp(top / 11, 0, 1)); // 大风和气浪里松开，自由甩一阵再慢慢收回来
  }
  /** 受力走一步。aero 法向受风、drag 切向受风、wy 上下 */
  private fly(I: Uint16Array, h: number, f: number, aero: number, drag: number, wy: number) {
    const { p, q, v, goal, wn, nw, R, gk, kn } = this, base = I[0] - 1, B = R; // 根上那一行（裙腰、发根）先跟着骨头走
    for (let i = base; i < this.n; i += B) { const o = i * 3; for (let z = 0; z < 3; z++) { q[o + z] = p[o + z]; p[o + z] += (goal[o + z] - p[o + z]) * f; } }
    for (let m = 0; m < I.length; m++) {
      const i = I[m], o = i * 3, j = i % R; let x = p[o], y = p[o + 1], z = p[o + 2]; q[o] = x; q[o + 1] = y; q[o + 2] = z; const nx = nw[o], ny = nw[o + 1], nz = nw[o + 2]; let vx = v[o], vy = v[o + 1], vz = v[o + 2]; const wx = wn[o] - vx, wY = wn[o + 1] - vy, wz = wn[o + 2] - vz, wl = Math.sqrt(wx * wx + wY * wY + wz * wz), w = (wx * nx + wY * ny + wz * nz) * aero * (.35 + .11 * wl); // 法向受力大，切向小
      vx += (w * nx + wx * drag) * h; vy += (w * ny + wY * wy - 9.81) * h; vz += (w * nz + wz * drag) * h; const s = vx * vx + vy * vy + vz * vz; if (s > 484) { const c = 22 / Math.sqrt(s); vx *= c; vy *= c; vz *= c; } x += vx * h; y += vy * h; z += vz * h;
      let g = gk[j]; if (j < S) { const lp = kn[i / R | 0]; if (lp > .01) g += (1 - g) * lp * KF[j] * .62; } p[o] = x + (goal[o] - x) * g; p[o + 1] = y + (goal[o + 1] - y) * g; p[o + 2] = z + (goal[o + 2] - z) * g;
    }
  }
  private stiff(from: number, h: number) { const lo = this.loose; for (let j = from; j < from + S; j++) this.gk[j] = 1 - Math.pow(1 - this.hold[j] * (1 - (j % S === 1 ? .6 : .92) * lo), h * 60); }
  /** 不穿地面 */
  private land(I: Uint16Array, py: number) { const { p, q } = this; for (let m = 0; m < I.length; m++) { const o = I[m] * 3; if (p[o + 1] < py + .02) { p[o + 1] = py + .02; p[o] += (q[o] - p[o]) * .5; p[o + 2] += (q[o + 2] - p[o + 2]) * .5; } } }
  /** 速度由位置差来 */
  private speeds(I: Uint16Array, h: number, dm: number) { const { p, q, v } = this, k = (1 - Math.min(.5, dm * h)) / h; for (let m = 0; m < I.length; m++) { const o = I[m] * 3; for (let z = 0; z < 3; z++) v[o + z] = (p[o + z] - q[o + z]) * k; } }
  private seam(from: number, to: number) { const { p, rest, weld } = this; for (let c = from; c < to; c += 2) { const i = weld[c] * 3, k = weld[c + 1] * 3; for (let z = 0; z < 3; z++) { const m = (p[i + z] + p[k + z]) / 2, d = (rest[i + z] - rest[k + z]) / 2; p[i + z] = m + d; p[k + z] = m - d; } } }
  // ---------------------------------------------------------------- 裙子
  private skirt(h: number, sub: number, px: number, py: number, pz: number, yaw: number, vy0: number) {
    this.stiff(0, h); const lo = this.loose, { p, skI, skE, low, C, R, lie, lap } = this, sy = Math.sin(yaw), cy = Math.cos(yaw);
    for (let s = 0; s < sub; s++) {
      this.fly(skI, h, 1 / (sub - s), .80 * (1 + 1.5 * lo), .36 * (1 + .5 * lo), .54);
      for (let it = low ? 1 : 0; it < 3; it++) {
        skE.pull(p); this.seam(0, S * 4);
        // 前后中间那几列绷在两条腿之间，不会陷进两腿中缝
        if (it === 2 && lie < 1) for (let e = 0; e < 2; e++) { const a0 = e ? C - 4 : 3, dir = e ? 1 : -1, x = sy * dir, z = cy * dir, k = .85 * (e ? 1 - Math.max(lap[0], lap[1]) : 1) * (1 - lie); for (let j = 1; j < S; j++) { const A = (a0 * R + j) * 3, B = ((C + a0) * R + j) * 3, da = (p[A] - px) * x + (p[A + 2] - pz) * z, db = (p[B] - px) * x + (p[B + 2] - pz) * z, md = (da + db) / 2; for (let g = 0; g < 2; g++) for (let c = 0; c < 3; c++) { const o = ((g * C + (e ? C - 1 - c : c)) * R + j) * 3, want = md + ((g ? db : da) - md) * c / 3 - .018, d = (p[o] - px) * x + (p[o + 2] - pz) * z; if (d < want) { p[o] += x * (want - d) * k; p[o + 2] += z * (want - d) * k; } } } }
        if (it > 0) this.collide(it === 1 || this.sit); this.limit();
      }
      if (vy0 === 0 || lie > 0) { this.land(skI, py); this.limit(); } this.speeds(skI, h, 2); // 上限说了算，哪怕裙边陷进地面一点
    }
  }
  /** 每列许可的方向和张角，一帧算一次。靠胯的：平时就是胯的正下方；人弯下去、倒过来而且大腿折着时，后片的方向转向大腿后侧，不会留一个朝天的空筒。前面和侧面的列还可以从胯的正下方一路抬到大腿的方向，搭在腿上、垂在两腿中间都行；后片不可能搭在大腿前面 */
  private cones() {
    const { C, xf: X, T, fold, lap, kn, cone: o } = this; for (let c = 0; c < 2 * C; c++) {
      const m = c % C, g = c < C ? 0 : 1, s = g * 3, u = 3 - s, w = OTHER[m], k = c * 9; let x = T[s] * (1 - w) + T[u] * w, y = T[s + 1] * (1 - w) + T[u + 1] * w, z = T[s + 2] * (1 - w) + T[u + 2] * w, l = 1 / (Math.sqrt(x * x + y * y + z * z) || 1); x *= l; y *= l; z *= l; const f = (fold[g] * (1 - w) + fold[1 - g] * w) * BK[m], b = .52 * f; kn[c] = Math.max(lap[g] * KN[m], .75 * f);
      let hx = -X[1] * (1 - b) + x * b, hy = -X[4] * (1 - b) + y * b, hz = -X[7] * (1 - b) + z * b; l = 1 / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1); hx *= l; hy *= l; hz *= l; const cb = Math.cos(BACK), c0 = this.cos0; o[k] = hx; o[k + 1] = hy; o[k + 2] = hz; o[k + 3] = c0 + (Math.max(c0, cb) - c0) * f;
      const d = x * hx + y * hy + z * hz, a = KN[m] > 0 && f < .9 ? Math.acos(clamp(d, -1, 1)) : 0; x -= hx * d; y -= hy * d; z -= hz * d; l = 1 / (Math.sqrt(x * x + y * y + z * z) || 1); o[k + 4] = x * l; o[k + 5] = y * l; o[k + 6] = z * l; o[k + 7] = a < .02 ? 0 : a; o[k + 8] = Math.cos(LEG + (FLAT - LEG) * smooth(.8, 1.35, a));
    }
  }
  /** 翻起来的上限。d = 从腰到这一点，离许可的那段弧太远就转回弧边上，长度不变。裙边另按高度收：腰那一行抬高了、布压短了，角度也跟着收小，总归低于胯关节 12.5 厘米（沿靠胯的那个方向量；搭在大腿上的不算）。倒过来时裙边会往里折进去，长度也有个底 */
  private limit() {
    const { p, R, C, drop, kn, cone: O } = this, jx = this.hj[0], jy = this.hj[1], jz = this.hj[2];
    for (let c = 0; c < 2 * C; c++) { const a = c * R * 3, k9 = c * 9, ux = O[k9], uy = O[k9 + 1], uz = O[k9 + 2], cu = O[k9 + 3], ex = O[k9 + 4], ey = O[k9 + 5], ez = O[k9 + 6], arc = O[k9 + 7], ct = O[k9 + 8]; for (let j = 1; j < S; j++) {
      const o = a + j * 3, x = p[o] - p[a], y = p[o + 1] - p[a + 1], z = p[o + 2] - p[a + 2], d = Math.sqrt(x * x + y * y + z * z) || 1e-6, l0 = drop[c * R + j] * (1 - .22 * kn[c]) /* 搭在腿上时布在胯前折一下，直线距离短一截 */, pu = x * ux + y * uy + z * uz; let t = 0; if (arc > 0) { t = Math.atan2(x * ex + y * ey + z * ez, pu); t = t < 0 ? 0 : t > arc ? arc : t; }
      const low = j < S - 1 || t > .3 ? 0 : (1 - t / .3) * (.125 - (p[a] - jx) * ux - (p[a + 1] - jy) * uy - (p[a + 2] - jz) * uz) / .97, l1 = l0 > low ? l0 : low, top = arc > 0 ? drop[c * R + j] * (1.14 - .42 * kn[c] * t / arc) : 9 /* 大腿往外张、抬起来时布在胯边堆起来一截，裙边到不了膝盖外面 */, l = d < l1 ? l1 : d > top && top > l1 ? top : d, need = low * .97 / l, q = arc > 0 ? cu + (ct - cu) * t / arc : cu, cos0 = need > q ? need : q, st = Math.sin(t), cs = Math.cos(t), ax = ux * cs + ex * st, ay = uy * cs + ey * st, az = uz * cs + ez * st, h = x * ax + y * ay + z * az;
      if (h >= cos0 * d) { if (l !== d) { const k = l / d; p[o] = p[a] + x * k; p[o + 1] = p[a + 1] + y * k; p[o + 2] = p[a + 2] + z * k; } continue; }
      let bx = x - ax * h, by = y - ay * h, bz = z - az * h; const sn = Math.sqrt(1 - cos0 * cos0) * l / (Math.sqrt(bx * bx + by * by + bz * bz) || 1e-6), hc = cos0 * l; p[o] = p[a] + ax * hc + bx * sn; p[o + 1] = p[a + 1] + ay * hc + by * sn; p[o + 2] = p[a + 2] + az * hc + bz * sn; }
      if (KN[c % C] === 0) { /* 后片说什么也不翻过胯关节 */ const X = this.xf, o = a + (S - 1) * 3, e = (p[o] - jx) * X[1] + (p[o + 1] - jy) * X[4] + (p[o + 2] - jz) * X[7] + .012; if (e > 0) { p[o] -= X[1] * e; p[o + 1] -= X[4] * e; p[o + 2] -= X[7] * e; } } }
  }
  private collide(mid: boolean) {
    const { p, skI, skM, hit, n } = this, half = n / 2; for (let m = 0; m < skI.length; m++) { const i = skI[m], o = i * 3; hit[0] = p[o]; hit[1] = p[o + 1]; hit[2] = p[o + 2]; if (this.push(i, i, i < half)) { p[o] = hit[0]; p[o + 1] = hit[1]; p[o + 2] = hit[2]; } }
    if (mid) for (let m = 0; m < skM.length; m += 2) { const i = skM[m], k = skM[m + 1], a = i * 3, b = k * 3, x = hit[0] = (p[a] + p[b]) / 2, y = hit[1] = (p[a + 1] + p[b + 1]) / 2, z = hit[2] = (p[a + 2] + p[b + 2]) / 2; if (this.push(i, k, i < half)) { const u = hit[0] - x, v = hit[1] - y, w = hit[2] - z; p[a] += u; p[a + 1] += v; p[a + 2] += w; p[b] += u; p[b + 1] += v; p[b + 2] += w; } }
    if (mid) for (const g of SIDES) for (let c = 0; c < this.C; c++) { const k = (g * this.C + c) * this.R, a = (k + 1) * 3, b = k * 3; hit[0] = p[a] * .6 + p[b] * .4; hit[1] = p[a + 1] * .6 + p[b + 1] * .4; hit[2] = p[a + 2] * .6 + p[b + 2] * .4; const x = hit[0], y = hit[1], z = hit[2]; if (this.push(k + 1, k, g === 0)) { p[a] += (hit[0] - x) / .6; p[a + 1] += (hit[1] - y) / .6; p[a + 2] += (hit[2] - z) / .6; } } // 臀部、抬起来的大腿会从腰下第一行和第二行之间顶出来
  }
  /** 点 hit 推出腿的胶囊，结果写回 hit；朝外方向取控制点 i 的 */
  private push(i: number, k2: number, left: boolean) {
    const { nw, bm: M, hit, lim, dev, ct, cap } = this, nx = nw[i * 3], ny = nw[i * 3 + 1], nz = nw[i * 3 + 2]; let X = hit[0], Y = hit[1], Z = hit[2], any = false;
    { const g = left ? 0 : 1, h = this.hv, o = g * 7; if (this.near[g]) { let a = X - h[o], b = Y - h[o + 1], d = Z - h[o + 2], u = (a * h[o + 3] + b * h[o + 4] + d * h[o + 5]) * h[o + 6]; u = u < 0 ? 0 : u > 1 ? 1 : u; a -= h[o + 3] * u; b -= h[o + 4] * u; d -= h[o + 5] * u; const dd = a * a + b * b + d * d; if (dd < HAND * HAND) { const f = a * nx + b * ny + d * nz, e = f > 0 ? f * 2 : 0, l = HAND / (Math.sqrt(dd) || 1e-6); /* 跑到手外面去的，从手的里侧送回来 */ X += ((a - nx * e) * l - a) * .6; Y += ((b - ny * e) * l - b) * .6; Z += ((d - nz * e) * l - d) * .6; any = true; } } } // 垂着的手挡住飘过来的裙子。放在腿前面算：两头挤时听腿的
    for (let k = 0; k < 4; k++) { const c = k * 8, ex = ct[k * 4], ey = ct[k * 4 + 1], ez = ct[k * 4 + 2], il = ct[k * 4 + 3]; let a = X - cap[c], b = Y - cap[c + 1], d = Z - cap[c + 2], u = (a * ex + b * ey + d * ez) * il; u = u < 0 ? 0 : u > 1 ? 1 : u; a -= ex * u; b -= ey * u; d -= ez * u; const dd = a * a + b * b + d * d, r0 = cap[c + 3] + (cap[c + 7] - cap[c + 3]) * u; if (dd > .04) continue; const m0 = lim[i * 4 + k], m1 = lim[k2 * 4 + k], rl = (m0 < m1 ? m0 : m1) + dev[k], r = rl > r0 ? r0 : rl > r0 * .85 ? rl : r0 * .85;
      if (k < 2 === left) { // 自己这一侧的腿：布必须在腿的外面，穿过去了也要推回来
        let ux = nx, uy = ny, uz = nz; if ((k & 1) === 0) { const L = Math.sqrt(il), vt = (ex * M[1] + ey * M[4] + ez * M[7]) * L, hz = Math.sqrt(Math.max(0, 1 - vt * vt)), m = hz < .72 ? 0 : hz > .97 ? 1 : (hz - .72) * 4; if (m > 0 && ex * nx + ey * ny + ez * nz > 0) { const f = 1 - m * .75; ux = ux * f + M[1] * m; uy = uy * f + M[4] * m; uz = uz * f + M[7] * m; const l = 1 / Math.sqrt(ux * ux + uy * uy + uz * uz); ux *= l; uy *= l; uz *= l; } } // 大腿放平时，布搭在腿面上
        const al = a * ux + b * uy + d * uz, w2 = r * r - dd + al * al; if (w2 <= 0) continue; const g = Math.sqrt(w2) - al; if (g <= 0) continue; const e = g > .06 ? .06 : g; X += ux * e; Y += uy * e; Z += uz * e; any = true; continue;
      }
      if (dd >= r * r) continue; if (a * nx + b * ny + d * nz < -.02) { a += nx * r * .7; b += ny * r * .7; d += nz * r * .7; } const l = r / (Math.sqrt(a * a + b * b + d * d) || 1e-6); X = cap[c] + ex * u + a * l; Y = cap[c + 1] + ey * u + b * l; Z = cap[c + 2] + ez * u + d * l; any = true; }
    { const { pv, pl } = this; let a = X - pv[0], b = Y - pv[1], d = Z - pv[2], u = (a * pv[3] + b * pv[4] + d * pv[5]) * pv[6]; u = u < 0 ? 0 : u > 1 ? 1 : u; a -= pv[3] * u; b -= pv[4] * u; d -= pv[5] * u; const r = pl[i] < pl[k2] ? pl[i] : pl[k2], dd = a * a + b * b + d * d; if (dd < r * r) { if (a * nx + b * ny + d * nz < -.02) { a += nx * r; b += ny * r; d += nz * r; } const k = r / (Math.sqrt(a * a + b * b + d * d) || 1e-6); X = pv[0] + pv[3] * u + a * k; Y = pv[1] + pv[4] * u + b * k; Z = pv[2] + pv[5] * u + d * k; any = true; } }
    hit[0] = X; hit[1] = Y; hit[2] = Z; return any;
  }
  // ---------------------------------------------------------------- 头发
  private hair(h: number, sub: number, py: number) {
    this.stiff(S, h); const lo = this.loose, { p, hrI, hrE, low } = this, weld = S * 4;
    for (let s = 0; s < sub; s++) { this.fly(hrI, h, 1 / (sub - s), .5 * (1 + 1.2 * lo), .5 * (1 + .5 * lo), .5); for (let it = low ? 1 : 0; it < 3; it++) { hrE.pull(p); this.seam(weld, this.weld.length); if (it > 0) this.shed(it === 1 && !low); } this.land(hrI, py); this.speeds(hrI, h, 3.5); }
  }
  /** 头发推出脖子、头、胸背、锁骨、上臂 */
  private shed(mid: boolean) {
    const { p, hrI, hrM, hit } = this; for (let m = 0; m < hrI.length; m++) { const o = hrI[m] * 3; hit[0] = p[o]; hit[1] = p[o + 1]; hit[2] = p[o + 2]; if (this.comb(hrI[m], hrI[m])) { p[o] = hit[0]; p[o + 1] = hit[1]; p[o + 2] = hit[2]; } }
    if (mid) for (let m = 0; m < hrM.length; m += 2) { const i = hrM[m], k = hrM[m + 1], a = i * 3, b = k * 3, x = hit[0] = (p[a] + p[b]) / 2, y = hit[1] = (p[a + 1] + p[b + 1]) / 2, z = hit[2] = (p[a + 2] + p[b + 2]) / 2; if (!this.comb(i, k)) continue; const pin = k % this.R === S, e = pin ? 2 : 1; for (let c = 0; c < 3; c++) { const d = (hit[c] - (c ? c > 1 ? z : y : x)) * e; p[a + c] += d; if (!pin) p[b + c] += d; } }
  }
  private comb(i: number, k2: number) {
    const { hc, hl, hd, hit, nw } = this, nx = nw[i * 3], ny = nw[i * 3 + 1], nz = nw[i * 3 + 2]; let X = hit[0], Y = hit[1], Z = hit[2], any = false;
    for (let k = 0; k < HN; k++) { const c = k * 8; let a = X - hc[c], b = Y - hc[c + 1], d = Z - hc[c + 2]; const ex = hc[c + 3], ey = hc[c + 4], ez = hc[c + 5]; let u = (a * ex + b * ey + d * ez) * hc[c + 6]; u = u < 0 ? 0 : u > 1 ? 1 : u; a -= ex * u; b -= ey * u; d -= ez * u; const dd = a * a + b * b + d * d, m0 = hl[i * HN + k], m1 = hl[k2 * HN + k], rl = (m0 < m1 ? m0 : m1) + hd[k], r = rl < HR[k] ? rl : HR[k]; if (r <= 0 || dd >= r * r) continue;
      if ((k === 2 || k === 3) && a * nx + b * ny + d * nz < -.02) { a += nx * r; b += ny * r; d += nz * r; } const l = r / (Math.sqrt(a * a + b * b + d * d) || 1e-6); X = hc[c] + ex * u + a * l; Y = hc[c + 1] + ey * u + b * l; Z = hc[c + 2] + ez * u + d * l; any = true; }
    hit[0] = X; hit[1] = Y; hit[2] = Z; return any;
  }
  // ---------------------------------------------------------------- 碰撞体
  private colliders(px: number, py: number, pz: number) {
    const { cap, legs: L, ct, dev, rd, bm: M, hc, hb, hd, xf: X, t: a } = this, P = this.rig.P, I = this.rig.id;
    { const A = L[0] * 3, B = L[4] * 3, j = this.hj; j[0] = (P[A] + P[B]) / 2 + px; j[1] = (P[A + 1] + P[B + 1]) / 2 + py; j[2] = (P[A + 2] + P[B + 2]) / 2 + pz; }
    for (let g = 0; g < 2; g++) { const e = (g ? I.loarmR : I.loarmL) * 3, w = (g ? I.middle2R : I.middle2L) * 3, h = this.hv, o = g * 7, x0 = (P[e] + P[e + 3]) / 2, y0 = (P[e + 1] + P[e + 4]) / 2, z0 = (P[e + 2] + P[e + 5]) / 2, x = P[w] - x0, y = P[w + 1] - y0, z = P[w + 2] - z0, H = I.hips * 3; h[o] = x0 + px; h[o + 1] = y0 + py; h[o + 2] = z0 + pz; h[o + 3] = x; h[o + 4] = y; h[o + 5] = z; h[o + 6] = 1 / (x * x + y * y + z * z); const u = P[w] - P[H], v = P[w + 1] - P[H + 1], t = P[w + 2] - P[H + 2]; this.near[g] = u * u + v * v + t * t < .2; }
    for (let k = 0; k < 4; k++) { const A = L[k * 2], B = L[k * 2 + 1] * 3, o = k * 8, r = LR[k & 1], e = LZ[k & 1], bp = this.rig.bp; this.rig.carry(A, bp[A * 3], bp[A * 3 + 1], bp[A * 3 + 2] + e[0], a, 8); this.rig.carry(A, bp[B], bp[B + 1], bp[B + 2] + e[1], a, 11); cap[o] = a[8] + px; cap[o + 1] = a[9] + py; cap[o + 2] = a[10] + pz; cap[o + 3] = r[0]; cap[o + 4] = a[11] + px; cap[o + 5] = a[12] + py; cap[o + 6] = a[13] + pz; cap[o + 7] = r[1]; const ex = cap[o + 4] - cap[o], ey = cap[o + 5] - cap[o + 1], ez = cap[o + 6] - cap[o + 2], il = 1 / (ex * ex + ey * ey + ez * ez), l = Math.sqrt(il); ct[k * 4] = ex; ct[k * 4 + 1] = ey; ct[k * 4 + 2] = ez; ct[k * 4 + 3] = il;
      const x = rd[k * 3], y = rd[k * 3 + 1], z = rd[k * 3 + 2], u = ex * l - (x * M[0] + y * M[1] + z * M[2]), v = ey * l - (x * M[3] + y * M[4] + z * M[5]), w = ez * l - (x * M[6] + y * M[7] + z * M[8]); dev[k] = .006 + .16 * Math.sqrt(u * u + v * v + w * w); } // 腿偏离站姿越多，碰撞半径越放开
    { const { pv, rig } = this, A = L[0] * 3, B = L[4] * 3, bp = rig.bp; this.put(0, bp[A], bp[A + 1] + PV[0], bp[A + 2] + PV[1], a, 0); this.put(0, bp[B], bp[B + 1] + PV[0], bp[B + 2] + PV[1], a, 3); const x = a[3] - a[0], y = a[4] - a[1], z = a[5] - a[2]; pv[0] = a[0] + px; pv[1] = a[1] + py; pv[2] = a[2] + pz; pv[3] = x; pv[4] = y; pv[5] = z; pv[6] = 1 / (x * x + y * y + z * z); }
    for (let k = 0; k < HN; k++) { const o = k * 8, b = k * 6; // 脖子和头跟头骨，胸口跟胸骨，锁骨的外端和上臂用关节位置
      const X0 = k === 1 ? 48 : 60; this.put(X0, hb[b], hb[b + 1], hb[b + 2], a, 0); this.put(k < 2 ? 48 : X0, hb[b + 3], hb[b + 4], hb[b + 5], a, 3); hd[k] = 0;
      if (k > 3) { const up = (k & 1 ? I.uparmR : I.uparmL) * 3, lo = (k & 1 ? I.loarmR : I.loarmL) * 3; if (k < 6) for (let z = 0; z < 3; z++) a[3 + z] = P[up + z]; else { const wx = a[3] - a[0], wy = a[4] - a[1], wz = a[5] - a[2]; for (let z = 0; z < 3; z++) { a[z] = P[up + z]; a[3 + z] = P[lo + z]; } hd[k] = .5 * Math.hypot(a[3] - a[0] - wx, a[4] - a[1] - wy, a[5] - a[2] - wz); } }
      const ex = a[3] - a[0], ey = a[4] - a[1], ez = a[5] - a[2]; hc[o] = a[0] + px; hc[o + 1] = a[1] + py; hc[o + 2] = a[2] + pz; hc[o + 3] = ex; hc[o + 4] = ey; hc[o + 5] = ez; hc[o + 6] = 1 / (ex * ex + ey * ey + ez * ez + 1e-9); }
  }
}
const SIDES = [0, 1];
