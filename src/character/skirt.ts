// 雨衣下摆：左右各 9 列 x 6 行的控制点布（XPBD），上两行跟着胯，其余受重力、惯性、风、爆炸气浪，和腿碰撞。
// 每个控制点输出一个刚体变换，网格按双线性权重跟着走。后衩和前襟下半截左右两片是分开的。
import { qrot, qnlerp, clamp, noise1, smooth, wrap, type F32 } from './qmath';
import { putMat, type ModelJson, type Rig } from './rig';

/** 从胸口垂下来的程度，后中（有腰带收着）→ 前中 */
const HANG = [0, 0, 0, .25, .6, .85, .95, .95, .95];
/** 单膝跪地：左前片搭在抬平的大腿上，跟着大腿走的列（后中→前中）和行 */
const KN = [0, 0, 0, .25, .65, 1, 1, 1, .9], KF = [0, .55, .95, 1, .70, .12];
/** 各行随阵风甩动的幅度 */
const FL = [0, .14, .42, .90, 1.35, 1.75];
export interface Gust { x: number; y: number; z: number }
export class Skirt {
  readonly C: number; readonly R: number; readonly n: number; readonly p: F32; private v: F32; private q: F32; private rest: F32; private rf: F32; private out: F32; private e: Uint16Array; private el: F32; private ek: F32; private goal: F32; private g = new Float32Array(3); private t = new Float32Array(24); private warm = false; private weld: number[] = []; private vent: number[] = []; private lim: F32; private dev = new Float32Array(6); private mid: Uint16Array; private rd = new Float32Array(18); private time = 0; private loose = 0; private wave = 0; /** 布已经静下来多久（秒），静了就少算一点 */ private quiet = 0; private wf = 2; /** 低画质：少迭代、不做中点碰撞 */ low = false;
  /** 跟大腿走的程度 */
  private fol = [.30, .58, .88, .92, .75, .5];
  /** 行刚度：越往下越自由 */
  private hold = [1, .80, .30, .16, .045, .014];
  /** 人倒下去的程度 0..1（胯倾斜 25 度内是 0，70 度以上是 1）：下摆的目标形状、朝外方向从“只跟朝向”过渡到“跟着胯” */ private lie = 0; /** 上面那个过渡后的转动（3x3）和各控制点的朝外方向 */ private bm = new Float32Array(9); private nw: F32; /** 左右膝弯了多少：弯过 60 度，膝头的碰撞加粗一点 */ private kb = new Float32Array(2); /** 大腿抬过胯的程度：前襟就搭在大腿上跟着走（下蹲、跪、打滚、爬起） */ private lap = new Float32Array(2);
  /** 弓步的程度 0..1：两条大腿张开过 50 度、人又没在跑。这时候衣摆不再裹着每条腿走（那样像两只裤腿），而是搭在腿上、两边直着垂下去，开衩放开 */ private wide = 0;
  constructor(m: ModelJson, private rig: Rig, private first: number) {
    const C = this.C = m.skirt.cols, R = this.R = m.skirt.rows.length, n = this.n = 2 * C * R; this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.q = new Float32Array(n * 3); this.goal = new Float32Array(n * 3); this.rest = new Float32Array(m.skirt.nodes.flat(3)); this.rf = new Float32Array(n * 4); this.out = new Float32Array(n * 3); this.nw = new Float32Array(n * 3);
    const e: number[] = [], l: number[] = [], k: number[] = [], r = this.rest, id = (s: number, c: number, j: number) => (s * C + c) * R + j, add = (a: number, b: number, w: number) => { e.push(a, b); l.push(Math.hypot(r[a * 3] - r[b * 3], r[a * 3 + 1] - r[b * 3 + 1], r[a * 3 + 2] - r[b * 3 + 2])); k.push(w); };
    for (let s = 0; s < 2; s++) for (let c = 0; c < C; c++) for (let j = 1; j < R; j++) add(id(s, c, j), id(s, c, j - 1), 1); this.nv = l.length; // 竖向的边排在最前
    for (let s = 0; s < 2; s++) for (let c = 0; c < C; c++) for (let j = 1; j < R; j++) { if (c < C - 1) add(id(s, c, j), id(s, c + 1, j), .9); if (c < C - 1) { add(id(s, c, j), id(s, c + 1, j - 1), .35); add(id(s, c + 1, j), id(s, c, j - 1), .35); } if (j > 1) add(id(s, c, j), id(s, c, j - 2), .12); if (c < C - 2) add(id(s, c, j), id(s, c + 2, j), .06); }
    for (let j = 0; j <= 3; j++) { this.weld.push(id(0, 0, j), id(1, 0, j), id(0, C - 1, j), id(1, C - 1, j)); }
    for (let j = 4; j < R; j++) this.vent.push(id(0, 0, j), id(1, 0, j), id(0, C - 1, j), id(1, C - 1, j));
    // 静止时离腿本来就近的点，碰撞半径不能比静止距离还大，否则站着也会被撑开
    this.lim = new Float32Array(n * 6).fill(9); const bp = rig.bp, leg = ['L', 'R'].flatMap(s => [[rig.id['thigh' + s], rig.id['calf' + s]], [rig.id['calf' + s], rig.id['foot' + s]], [rig.id['foot' + s], rig.id['toe' + s]]]); for (let i = 0; i < n; i++) leg.forEach(([a, b], c) => { const ex = bp[b * 3] - bp[a * 3], ey = bp[b * 3 + 1] - bp[a * 3 + 1], ez = bp[b * 3 + 2] - bp[a * 3 + 2], x = r[i * 3] - bp[a * 3], y = r[i * 3 + 1] - bp[a * 3 + 1], z = r[i * 3 + 2] - bp[a * 3 + 2], u = clamp((x * ex + y * ey + z * ez) / (ex * ex + ey * ey + ez * ez), 0, 1); this.lim[i * 6 + c] = Math.hypot(x - ex * u, y - ey * u, z - ez * u) - .004; });
    this.vl = new Float32Array(n); for (let i = 0; i < n; i++) if (i % R) this.vl[i] = Math.hypot(r[i * 3] - r[i * 3 - 3], r[i * 3 + 1] - r[i * 3 - 2], r[i * 3 + 2] - r[i * 3 - 1]);
    this.legs = leg.flat(); leg.forEach(([a, b], c) => { const l = rig.len[b]; for (let z = 0; z < 3; z++) this.rd[c * 3 + z] = (bp[b * 3 + z] - bp[a * 3 + z]) / l; }); const md: number[] = []; for (let s = 0; s < 2; s++) for (let c = 0; c < C; c++) for (let j = 2; j < R; j++) { if (c < C - 1) md.push(id(s, c, j), id(s, c + 1, j), 33, id(s, c, j), id(s, c + 1, j), 67); if (j > 2) md.push(id(s, c, j), id(s, c, j - 1), 50); } this.mid = new Uint16Array(md); const mf: number[] = []; for (let s = 0; s < 2; s++) for (let c = 3; c < C; c++) for (let j = 1; j < 3; j++) mf.push(id(s, c, j), id(s, c, j - 1), 35, id(s, c, j), id(s, c, j - 1), 70); this.fold = new Uint16Array(mf);
    this.e = new Uint16Array(e); this.el = new Float32Array(l); this.ek = new Float32Array(k);
    for (let i = 0; i < n; i++) { const x = r[i * 3], z = r[i * 3 + 2] - .0, d = Math.hypot(x, z) || 1; this.out[i * 3] = x / d; this.out[i * 3 + 2] = z / d; }
    this.nb = new Int16Array(n * 4).fill(-1); for (let s = 0; s < 2; s++) for (let c = 0; c < C; c++) for (let j = 0; j < R; j++) { const i = id(s, c, j) * 4; if (c > 0) this.nb[i] = i - R * 4; if (c < C - 1) this.nb[i + 1] = i + R * 4; if (j > 0) this.nb[i + 2] = i - 4; if (j < R - 1) this.nb[i + 3] = i + 4; }
    this.wn = new Float32Array(n * 3); const E = l.length; this.wa = new Float32Array(E); this.wb = new Float32Array(E); for (let c = 0; c < E; c++) { const a = e[c * 2] % R ? 1 : 0, b = e[c * 2 + 1] % R ? 1 : 0; this.wa[c] = a / (a + b || 1); this.wb[c] = b / (a + b || 1); }
    this.p.set(r); this.frames(this.rf);
  }
  private frames(o: F32) { // 每个控制点按邻居建局部坐标
    const { C, R, p } = this; for (let s = 0; s < 2; s++) for (let c = 0; c < C; c++) for (let j = 0; j < R; j++) {
      const i = (s * C + c) * R + j, a = (s * C + Math.min(c + 1, C - 1)) * R + j, b = (s * C + Math.max(c - 1, 0)) * R + j, u = (s * C + c) * R + Math.max(j - 1, 0), w = (s * C + c) * R + Math.min(j + 1, R - 1);
      let yx = p[u * 3] - p[w * 3], yy = p[u * 3 + 1] - p[w * 3 + 1], yz = p[u * 3 + 2] - p[w * 3 + 2], l = 1 / (Math.sqrt(yx * yx + yy * yy + yz * yz) || 1); yx *= l; yy *= l; yz *= l; let xx = p[a * 3] - p[b * 3], xy = p[a * 3 + 1] - p[b * 3 + 1], xz = p[a * 3 + 2] - p[b * 3 + 2]; l = xx * yx + xy * yy + xz * yz; xx -= l * yx; xy -= l * yy; xz -= l * yz; l = 1 / (Math.sqrt(xx * xx + xy * xy + xz * xz) || 1); xx *= l; xy *= l; xz *= l;
      // 就是 qmath 的 qbasis，展开写：九个小数当参数传会装箱
      const g = xy * yz - xz * yy, h = xz * yx - xx * yz, k = xx * yy - xy * yx, t = xx + yy + k, q = i * 4;
      if (t > 0) { const s = Math.sqrt(t + 1) * 2; o[q] = (yz - h) / s; o[q + 1] = (g - xz) / s; o[q + 2] = (xy - yx) / s; o[q + 3] = s / 4; } else if (xx > yy && xx > k) { const s = Math.sqrt(1 + xx - yy - k) * 2; o[q] = s / 4; o[q + 1] = (yx + xy) / s; o[q + 2] = (g + xz) / s; o[q + 3] = (yz - h) / s; }
      else if (yy > k) { const s = Math.sqrt(1 + yy - xx - k) * 2; o[q] = (yx + xy) / s; o[q + 1] = s / 4; o[q + 2] = (h + yz) / s; o[q + 3] = (g - xz) / s; } else { const s = Math.sqrt(1 + k - xx - yy) * 2; o[q] = (g + xz) / s; o[q + 1] = (h + yz) / s; o[q + 2] = s / 4; o[q + 3] = (xy - yx) / s; }
    }
  }
  private xf = new Float32Array(72);
  private mat(b: number, o: number) { const { rig, t, xf: m } = this, { bp, P } = rig; rig.delta(b, t, 0); const x = t[0], y = t[1], z = t[2], w = t[3]; m[o] = 1 - 2 * (y * y + z * z); m[o + 1] = 2 * (x * y - z * w); m[o + 2] = 2 * (x * z + y * w); m[o + 3] = 2 * (x * y + z * w); m[o + 4] = 1 - 2 * (x * x + z * z); m[o + 5] = 2 * (y * z - x * w); m[o + 6] = 2 * (x * z - y * w); m[o + 7] = 2 * (y * z + x * w); m[o + 8] = 1 - 2 * (x * x + y * y); for (let k = 0; k < 3; k++) m[o + 9 + k] = P[b * 3 + k] - m[o + k * 3] * bp[b * 3] - m[o + k * 3 + 1] * bp[b * 3 + 1] - m[o + k * 3 + 2] * bp[b * 3 + 2]; }
  private owe = 0; /** 上次解算时人的位置，和之后平移了多少 */ private body = new Float64Array(6);
  private shift(x: number, y: number, z: number) { if (x === 0 && y === 0 && z === 0) return; const p = this.p; for (let o = 0; o < p.length; o += 3) { p[o] += x; p[o + 1] += y; p[o + 2] += z; } }
  reset() { this.warm = false; this.wide = 0; this.owe = 0; this.body.fill(0); }
  /** 平均速度，查抖动用 */
  get jitter() { let s = 0; for (let i = 0; i < this.n * 3; i++) s += Math.abs(this.v[i]); return s / this.n; }
  /** px 角色世界位置；w 稳定风速；gust 在某点的瞬时气流 */
  step(dt: number, px: number, py: number, pz: number, wind: Gust, yaw: number, gust: (x: number, y: number, z: number, o: F32) => void, vy0 = 0, kneel = 0) {
    const { rig, n, p, v, q, rest, goal, R, C } = this, h0 = rig.id.hips, a = this.t; if (dt <= 0) { this.warm = this.warm && true; return; }
    // 高刷新率下不必每帧都解：攒够七十五分之一秒再算，中间几帧整片布只跟着人平移，下次解之前退回来，惯性不丢
    const b0 = this.body; this.owe += dt; if (this.warm && this.owe < .0133 && Math.abs(px - b0[0]) + Math.abs(py - b0[1]) + Math.abs(pz - b0[2]) < .4) { this.shift(px - b0[0] - b0[3], py - b0[1] - b0[4], pz - b0[2] - b0[5]); b0[3] = px - b0[0]; b0[4] = py - b0[1]; b0[5] = pz - b0[2]; return; }
    this.shift(-b0[3], -b0[4], -b0[5]); const pace = Math.sqrt((px - b0[0]) ** 2 + (pz - b0[2]) ** 2) / Math.min(this.owe, .05); b0[0] = px; b0[1] = py; b0[2] = pz; b0[3] = b0[4] = b0[5] = 0; dt = Math.min(this.owe, .05); this.owe = 0;
    { rig.delta(h0, a, 0); const d = wrap(2 * Math.atan2(a[1], a[3]) - yaw), m = Math.abs(d) - .4; if (m > 0) yaw += d < 0 ? -m : m; } // 胯转得比朝向多（侧身、打滚、爬起）：布跟着胯
    const cy = Math.cos(yaw), sy = Math.sin(yaw), hx = rig.P[h0 * 3], hy = rig.P[h0 * 3 + 1], hz = rig.P[h0 * 3 + 2], bx = rig.bp[h0 * 3], by = rig.bp[h0 * 3 + 1], bz = rig.bp[h0 * 3 + 2];
    // 胯和两条大腿的刚体变换各算一次，控制点直接乘
    const X = this.xf, legs = this.legs, warm = this.warm; this.mat(h0, 0); this.mat(legs[0], 12); this.mat(legs[6], 24); this.mat(rig.id.spine1, 36); this.mat(rig.id.spine2, 48); this.mat(rig.id.chest, 60);
    const M = this.bm, nw = this.nw, lie = this.lie = warm ? 1 - smooth(.342, .906, X[4]) : 0; if (lie > 0) { rig.delta(h0, a, 0); a[4] = a[6] = 0; a[5] = Math.sin(yaw / 2); a[7] = Math.cos(yaw / 2); qnlerp(a, 8, a, 4, a, 0, lie); const x = a[8], y = a[9], z = a[10], w = a[11]; M[0] = 1 - 2 * (y * y + z * z); M[1] = 2 * (x * y - z * w); M[2] = 2 * (x * z + y * w); M[3] = 2 * (x * y + z * w); M[4] = 1 - 2 * (x * x + z * z); M[5] = 2 * (y * z - x * w); M[6] = 2 * (x * z - y * w); M[7] = 2 * (y * z + x * w); M[8] = 1 - 2 * (x * x + y * y); } else { M[0] = M[8] = cy; M[2] = sy; M[6] = -sy; M[1] = M[3] = M[5] = M[7] = 0; M[4] = 1; }
    for (let i = 0, o0 = this.out; i < n * 3; i += 3) { const x = o0[i], z = o0[i + 2]; nw[i] = x * M[0] + z * M[2]; nw[i + 1] = x * M[3] + z * M[5]; nw[i + 2] = x * M[6] + z * M[8]; }
    this.sit = false; if (warm) for (let g = 0; g < 2; g++) { const A = legs[g * 6] * 3, B = legs[g * 6 + 1] * 3, P = rig.P, x = P[B] - P[A], y = P[B + 1] - P[A + 1], z = P[B + 2] - P[A + 2], l = 1 / Math.sqrt(x * x + y * y + z * z), dn = -(x * M[1] + y * M[4] + z * M[7]) * l, fw = (x * M[2] + y * M[5] + z * M[8]) * l; if (dn < .84 && pace < 1.5) this.sit = true; this.steep[g] = smooth(.30, .62, dn); this.lap[g] = Math.max(g ? 0 : kneel, fw > 0 ? .9 * (1 - smooth(-.05, .46, dn)) : 0); }
    { const P = rig.P, a = legs[0] * 3, b = legs[1] * 3, c = legs[6] * 3, d = legs[7] * 3, x = P[b] - P[a], y = P[b + 1] - P[a + 1], z = P[b + 2] - P[a + 2], u = P[d] - P[c], v = P[d + 1] - P[c + 1], w = P[d + 2] - P[c + 2], q = (x * u + y * v + z * w) / Math.sqrt((x * x + y * y + z * z) * (u * u + v * v + w * w)), to = (1 - smooth(.30, .72, q)) * (1 - smooth(.5, 1.1, pace)) * (1 - lie); this.wide = warm ? this.wide + (to - this.wide) * (1 - Math.exp(-(to > this.wide ? 22 : 7) * dt)) : 0; if (this.wide < .003) this.wide = 0; }
    const wide = this.wide; for (let i = 0, j = 0, hf = n / 2; i < n; i++, j = j + 1 === R ? 0 : j + 1) {
      const o = i * 3, rx = rest[o], ry = rest[o + 1], rz = rest[o + 2]; let gx, gy, gz; if (j < 2 || !warm) { gx = X[0] * rx + X[1] * ry + X[2] * rz + X[9]; gy = X[3] * rx + X[4] * ry + X[5] * rz + X[10]; gz = X[6] * rx + X[7] * ry + X[8] * rz + X[11]; if (j < 2) for (let m = 36, k = j ? .16 : .34; m < 60; m += 12, k *= .75) { gx += (X[m] * rx + X[m + 1] * ry + X[m + 2] * rz + X[m + 9] - gx) * k; gy += (X[m + 3] * rx + X[m + 4] * ry + X[m + 5] * rz + X[m + 10] - gy) * k; gz += (X[m + 6] * rx + X[m + 7] * ry + X[m + 8] * rz + X[m + 11] - gz) * k; } /* 腰线跟着脊柱弯一部分，前倾时不塌 */ } else { const x = rx - bx, y = ry - by, z = rz - bz; gx = hx + x * M[0] + y * M[1] + z * M[2]; gy = hy + x * M[3] + y * M[4] + z * M[5]; gz = hz + x * M[6] + y * M[7] + z * M[8]; }
      { const w = HANG[(i / R | 0) % C]; if (j < 3 && w > 0) { // 前襟是从胸口垂下来的，不贴着腰：前倾时垂线在肚子前面，布就在那条垂线上
        const up = .20 + j * .10, ay = ry + up, hx_ = X[60] * rx + X[61] * ay + X[62] * rz + X[69] - gx, hz_ = X[66] * rx + X[67] * ay + X[68] * rz + X[71] - gz, nx = nw[o], nz = nw[o + 2], d = (hx_ * nx + hz_ * nz) * w * (1 - j * .22) * (1 - lie); if (d > 0) { const k = d < .16 ? d : .16; gx += nx * k; gz += nz * k; } } }
      if (warm) { // 大腿往哪边顶，那一侧的布就跟着走；往反方向走时布只是垂着
        const m = i < hf ? 12 : 24, dx = X[m] * rx + X[m + 1] * ry + X[m + 2] * rz + X[m + 9] - gx, dy = X[m + 3] * rx + X[m + 4] * ry + X[m + 5] * rz + X[m + 10] - gy, dz = X[m + 6] * rx + X[m + 7] * ry + X[m + 8] * rz + X[m + 11] - gz, d = dx * nw[o] + dy * nw[o + 1] + dz * nw[o + 2], kn = this.lap[i < hf ? 0 : 1] * KN[(i / R | 0) % C]; if (kn > .01) { const k = kn * KF[j]; gx += dx * k; gy += dy * k; gz += dz * k; } else if (d > 0) { let k = (d > .07 ? 1 : d / .07) * this.fol[j]; if (wide > 0) k *= 1 - wide * this.steep[i < hf ? 0 : 1] * (1 - smooth(.35, .90, d / Math.sqrt(dx * dx + dy * dy + dz * dz + 1e-9))); /* 弓步时只有正对着腿去的那几列搭在腿上，两侧的不跟 */  gx += dx * k; gy += (dy > -.05 || lie > .5 ? dy : -.05) * k; gz += dz * k; } }
      if (wide > 0 && j > 3) { const g = i < hf ? 0 : 1, k = wide * .9 * Math.max(this.steep[g], this.kb[g]), l = this.vl[i]; gx += (goal[o - 3] - px + nw[o] * .03 - gx) * k; gy += (goal[o - 2] - py - l - gy) * k; gz += (goal[o - 1] - pz + nw[o + 2] * .03 - gz) * k; } // 过了膝盖直着往下垂
      goal[o] = gx + px; goal[o + 1] = gy + py; goal[o + 2] = gz + pz; }
    if (wide > 0) for (let j = 2; j < R; j++) { // 弓步时后片是绷在两胯之间的一整块：中间几列按静止时的样子摆在左右两端连线后面，不各自跟着一条腿走
      const L = (3 * R + j) * 3, Q = ((C + 3) * R + j) * 3; for (let c = 0; c < 3; c++) for (let e = 0; e < 2; e++) { const o = ((e ? C : 0) + c) * R * 3 + j * 3, f = e ? .5 + c / 6 : .5 - c / 6, x = rest[o] - rest[L] * (1 - f) - rest[Q] * f, z = rest[o + 2] - rest[L + 2] * (1 - f) - rest[Q + 2] * f, k = wide * .9; goal[o] += (goal[L] * (1 - f) + goal[Q] * f + x * M[0] + z * M[2] - goal[o]) * k; goal[o + 1] += (goal[L + 1] * (1 - f) + goal[Q + 1] * f - goal[o + 1]) * k * .5; goal[o + 2] += (goal[L + 2] * (1 - f) + goal[Q + 2] * f + x * M[6] + z * M[8] - goal[o + 2]) * k; } }
    const jump = this.warm && Math.hypot(p[0] - goal[0], p[1] - goal[1], p[2] - goal[2]) > 1.5; if (!this.warm || jump) { p.set(goal); v.fill(0); this.warm = true; }
    const calm = this.quiet > .4 && this.loose < .05, sub = calm ? 1 + +(dt > .012) : Math.max(2, Math.min(5, Math.ceil(dt * 120 - .1))), h = dt / sub, ih = 1 / h; this.time += dt; const T = this.time, { e, el, ek, wa, wb, weld, vent, wn, out, hold } = this, E = el.length, n3 = n * 3, NV = this.nv;
    const cap = this.capsules(px, py, pz); // 腿偏离站姿越多，碰撞半径越放开
    for (let c = 0; c < 6; c++) { const o = c * 8, ax = cap[o + 4] - cap[o], ay = cap[o + 5] - cap[o + 1], az = cap[o + 6] - cap[o + 2], l = 1 / Math.sqrt(ax * ax + ay * ay + az * az), x = this.rd[c * 3], y = this.rd[c * 3 + 1], z = this.rd[c * 3 + 2]; const u = ax * l - (x * M[0] + y * M[1] + z * M[2]), v = ay * l - (x * M[3] + y * M[4] + z * M[5]), w = az * l - (x * M[6] + y * M[7] + z * M[8]); this.dev[c] = .006 + .16 * Math.sqrt(u * u + v * v + w * w); }
    for (let g = 0; g < 2; g++) { const o = g * 24, x = cap[o + 4] - cap[o], y = cap[o + 5] - cap[o + 1], z = cap[o + 6] - cap[o + 2], u = cap[o + 12] - cap[o + 8], v = cap[o + 13] - cap[o + 9], w = cap[o + 14] - cap[o + 10]; this.kb[g] = 1 - smooth(-.2, .5, (x * u + y * v + z * w) / Math.sqrt((x * x + y * y + z * z) * (u * u + v * v + w * w))); }
    // 气流每帧取一次。阵风是顺着风向传过布面的行波：不同列相位错开，越往下甩得越大
    const gustAt = (gust as { at?: (p: F32, i: number, o: F32) => void }).at; let gx0 = 0; for (let i = 0; i < n; i++) if (i % R) {
      const o = i * 3, j = i % R, tb = 1 + noise1(T * 1.7 + p[o] * 1.3, i >> 2) * .5 + noise1(T * 4.1 + p[o + 2] * 2, 9 + j) * .3; if (gustAt) gustAt(p, o, a); else gust(p[o], p[o + 1], p[o + 2], a); const gm = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); if (gm > gx0) gx0 = gm; let fl = 1; wn[o] = wind.x * tb; wn[o + 1] = wind.y; wn[o + 2] = wind.z * tb;
      if (gm > .5) { const c = i / R | 0, nx = nw[o], nz = nw[o + 2], al = (p[o] * a[0] + p[o + 2] * a[2]) / gm, f = 2.1 + Math.min(gm, 14) * .17, ph = this.wave + al * 7 - (j * .9) + c * .55, lull = .55 + .45 * noise1(T * .8, 40) + .35 * noise1(T * 2.7 + al, 41), w = (Math.sin(ph) + .55 * Math.sin(ph * 1.63 + c * 1.7)) * gm * FL[j] * (.5 + .5 * lull); this.wf = f; fl = .55 + .6 * lull; wn[o] += a[0] * fl + nx * w; wn[o + 1] += a[1] * (.6 + .6 * fl) + Math.abs(w) * .25; wn[o + 2] += a[2] * fl + nz * w; }
    }
    this.wave += dt * 6.2832 * this.wf;
    // 大风和气浪里布松开，自由甩一阵再慢慢收回来
    this.loose = Math.max(this.loose * Math.exp(-1.5 * dt), clamp(gx0 / 11, 0, 1)); const lo = this.loose, vk = .10 * (1 - lo * .95) + .22 * wide, aero = .80 * (1 + 1.5 * lo), drag = .36 * (1 + .5 * lo); for (let j = 0; j < R; j++) this.gk[j] = 1 - Math.pow(1 - hold[j] * (j > 1 ? (1 - .92 * lo) * (j > 2 ? 1 - .45 * wide : 1) : 1 - .3 * lo), h * 60);
    const gk = this.gk, lap = this.lap, low = this.low, half = n / 2, up = clamp(.42 + (vy0 < 0 ? vy0 * .12 : 0), -.35, .42) - 3 * lie; // 下落时允许掀起来，人倒下去就不管上下了
    for (let s = 0; s < sub; s++) {
      const f = 1 / (sub - s);
      for (let i = 0, j = 0; i < n; i++, j = j + 1 === R ? 0 : j + 1) {
        const o = i * 3; let x = p[o], y = p[o + 1], z = p[o + 2]; q[o] = x; q[o + 1] = y; q[o + 2] = z;
        if (j < 1) { p[o] = x + (goal[o] - x) * f; p[o + 1] = y + (goal[o + 1] - y) * f; p[o + 2] = z + (goal[o + 2] - z) * f; continue; }
        // 法向受力大，切向小
        const nx = nw[o], ny = nw[o + 1], nz = nw[o + 2]; let vx = v[o], vy = v[o + 1], vz = v[o + 2]; const wx = wn[o] - vx, wy = wn[o + 1] - vy, wz = wn[o + 2] - vz, wl = Math.sqrt(wx * wx + wy * wy + wz * wz), w = (wx * nx + wy * ny + wz * nz) * aero * (.35 + .11 * wl);
        vx += (w * nx + wx * drag) * h; vy += (w * ny + wy * .54 - 9.81) * h; vz += (w * nz + wz * drag) * h; const m = vx * vx + vy * vy + vz * vz; if (m > 484) { const c = 22 / Math.sqrt(m); vx *= c; vy *= c; vz *= c; }
        x += vx * h; y += vy * h; z += vz * h; const lp = lap[i < half ? 0 : 1], g = lp > .01 ? gk[j] + (1 - gk[j]) * lp * KN[(i / R | 0) % C] * KF[j] * .55 : gk[j]; p[o] = x + (goal[o] - x) * g; p[o + 1] = y + (goal[o + 1] - y) * g; p[o + 2] = z + (goal[o + 2] - z) * g;
      }
      for (let it = low ? 1 : 0; it < 3; it++) {
        for (let c = 0; c < E; c++) { const i = e[c * 2] * 3, k = e[c * 2 + 1] * 3, dx = p[i] - p[k], dy = p[i + 1] - p[k + 1], dz = p[i + 2] - p[k + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6, r = el[c], u = (l - r) / l * ek[c] * (l < r ? (c < NV && l < r * .82 ? .7 : .10) : 1), ua = u * wa[c], ub = u * wb[c]; p[i] -= dx * ua; p[i + 1] -= dy * ua; p[i + 2] -= dz * ua; p[k] += dx * ub; p[k + 1] += dy * ub; p[k + 2] += dz * ub; }
        for (let c = 0; c < weld.length; c += 2) { const i = weld[c] * 3, k = weld[c + 1] * 3; for (let z = 0; z < 3; z++) { const m = (p[i + z] + p[k + z]) / 2, d = (rest[i + z] - rest[k + z]) / 2; p[i + z] = m + d; p[k + z] = m - d; } }
        for (let c = 0; c < vent.length; c += 2) { const i = vent[c] * 3, k = vent[c + 1] * 3, dx = p[i] - p[k], dy = p[i + 1] - p[k + 1], dz = p[i + 2] - p[k + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6; if (l > .05) { const u = (l - .05) / l * (c % 8 < 4 || wide === 0 ? vk : vk * (1 - .8 * wide)); p[i] -= dx * u; p[i + 1] -= dy * u; p[i + 2] -= dz * u; p[k] += dx * u; p[k + 1] += dy * u; p[k + 2] += dz * u; } } // 开衩两片有叠门，会互相带着
        // 后片和前襟绷在两条腿之间，不会陷进两腿中缝（不然从背后看像条裤子）
        if (it === 2 && lie < 1) for (let e_ = 0; e_ < 2; e_++) { const a0 = e_ ? C - 4 : 3, dir = e_ ? 1 : -1, bx_ = sy * dir, bz_ = cy * dir; for (let j = 1; j < R; j++) { const A = (a0 * R + j) * 3, B = ((C + a0) * R + j) * 3, da = (p[A] - px) * bx_ + (p[A + 2] - pz) * bz_, db = (p[B] - px) * bx_ + (p[B + 2] - pz) * bz_, md = (da + db) / 2, k = (j < 4 ? .85 : .50) * (e_ ? 1 - Math.max(lap[0], lap[1]) : 1) * (1 - lie); for (let s_ = 0; s_ < 2; s_++) for (let q_ = 0; q_ < 3; q_++) { const o = ((s_ * C + (e_ ? C - 1 - q_ : q_)) * R + j) * 3, want = md + ((s_ ? db : da) - md) * q_ / 3 - .018, d = (p[o] - px) * bx_ + (p[o + 2] - pz) * bz_; if (d < want) { const m = (want - d) * k; p[o] += bx_ * m; p[o + 2] += bz_ * m; } } } }
        for (let i = 0, j = 0; i < n; i++, j = j + 1 === R ? 0 : j + 1) if (j > 0) { const o = i * 3 + 1, mx = p[o - 3] - (lap[i < half ? 0 : 1] > .01 ? up - lap[i < half ? 0 : 1] * KN[(i / R | 0) % C] * 1.4 : up) * this.vl[i]; if (p[o] > mx) p[o] += (mx - p[o]) * .5; } // 布不会自己翻到腰上去
        if (it === 1) { this.collide(cap); if (lie > .02) this.torso(px, py, pz); }
      }
      if (vy0 === 0 || lie > 0) for (let o = 0; o < n3; o += 3) if (p[o + 1] < py + .02) { p[o + 1] = py + .02; p[o] += (q[o] - p[o]) * .5; p[o + 2] += (q[o + 2] - p[o + 2]) * .5; } // 蹲下时下摆铺在地上
      const dm = (1 - Math.min(.5, 2.0 * h)) * ih; for (let i = 0; i < n3; i++) v[i] = (p[i] - q[i]) * dm;
    }
    this.quiet = this.jitter < .35 ? this.quiet + dt : 0;
  }
  private cap = new Float32Array(6 * 8);
  private capsules(px: number, py: number, pz: number) { const { cap, legs: L, ct } = this, P = this.rig.P; for (let k = 0; k < 6; k++) { const s = k % 3, a = L[k * 2] * 3, b = L[k * 2 + 1] * 3, o = k * 8; cap[o] = P[a] + px; cap[o + 1] = P[a + 1] + py; cap[o + 2] = P[a + 2] + pz; cap[o + 3] = s === 0 ? .104 : s === 1 ? .100 : .075; cap[o + 4] = P[b] + px; cap[o + 5] = P[b + 1] + py; cap[o + 6] = P[b + 2] + pz; cap[o + 7] = s === 0 ? .096 : s === 1 ? .094 : .062; if (s === 2) { const g = this.t; qrot(g, 0, this.rig.G, L[k * 2] * 4, 0, -.042, 0); for (let z = 0; z < 3; z++) { cap[o + z] += g[z] * 1.15 - (cap[o + 4 + z] - cap[o + z]) * .52; cap[o + 4 + z] += g[z] * .3; } } /* 轴线挪到靴子中间，后端伸到鞋跟 */ const x = cap[o + 4] - cap[o], y = cap[o + 5] - cap[o + 1], z = cap[o + 6] - cap[o + 2]; ct[k * 4] = x; ct[k * 4 + 1] = y; ct[k * 4 + 2] = z; ct[k * 4 + 3] = 1 / (x * x + y * y + z * z); } return cap; }
  private legs: number[]; private nv: number; private vl: F32;
  /** push 的入参和结果都走这里：把小数当参数传，没被内联时每个都要装箱，一帧二十几 KB */ private hit = new Float64Array(3); private wn: F32; private wa: F32; private wb: F32; private gk = new Float32Array(8); private ct = new Float32Array(24);
  /** 点 hit 推出腿的胶囊，位移写回 hit；o 是取朝外方向的控制点 */
  private push(cap: F32, o: number, l0: number, l1: number) {
    const { nw, bm: M, hit, lim, dev, ct } = this, x = hit[0], y = hit[1], z = hit[2]; const half = this.n / 2; let X = x, Y = y, Z = z, any = false; const nx = nw[o * 3], ny = nw[o * 3 + 1], nz = nw[o * 3 + 2];
    for (let k = 0; k < 6; k++) { const c = k * 8, ex = ct[k * 4], ey = ct[k * 4 + 1], ez = ct[k * 4 + 2]; let a = X - cap[c], b = Y - cap[c + 1], d = Z - cap[c + 2], u = (a * ex + b * ey + d * ez) * ct[k * 4 + 3]; u = u < 0 ? 0 : u > 1 ? 1 : u; a -= ex * u; b -= ey * u; d -= ez * u; const dd = a * a + b * b + d * d, own = (k < 3) === (o < half);
      if (own) { // 自己这一侧的腿：布必须在腿的外面，穿过去了也要推回来
        let ux = nx, uy = ny, uz = nz; if (k % 3 === 0) { const L = Math.sqrt(ct[k * 4 + 3]), vt = (ex * M[1] + ey * M[4] + ez * M[7]) * L, hz = Math.sqrt(Math.max(0, 1 - vt * vt)), m = hz < .72 ? 0 : hz > .97 ? 1 : (hz - .72) * 4; if (m > 0 && ex * nx + ey * ny + ez * nz > 0) { const f = 1 - m * .75; ux = ux * f + M[1] * m; uy = uy * f + M[4] * m; uz = uz * f + M[7] * m; const l = 1 / Math.sqrt(ux * ux + uy * uy + uz * uz); ux *= l; uy *= l; uz *= l; } } // 蹲下时大腿放平，布搭在腿面上
        const al = a * ux + b * uy + d * uz, pp = dd - al * al; const ft = k % 3 === 2, r2 = ft ? (this.sit ? .0190 : .0112) : .0108; /* 跪、弓步时鞋跟竖起来，正好从控制点之间顶出去：放大一圈 */ if (al < -.32 || pp > r2) continue; const w = Math.sqrt(r2 - pp), m0 = Math.max(k % 3 ? .095 : .086, Math.min(lim[l0 * 6 + k], lim[l1 * 6 + k]) + dev[k]) / .104, g = (m0 < 1 && !ft ? w * m0 : w) - al + (ft ? 0 : this.kb[k < 3 ? 0 : 1] * .018 * (k % 3 ? 1 - u : u)); if (g <= 0) continue; const e = g > .06 ? .06 : g; X += ux * e; Y += uy * e; Z += uz * e; any = true; continue;
      }
      if (dd > .0109) continue; const m0 = lim[l0 * 6 + k], m1 = lim[l1 * 6 + k], r = Math.max(.084, Math.min(cap[c + 3] + (cap[c + 7] - cap[c + 3]) * u, (m0 < m1 ? m0 : m1) + dev[k])); if (dd >= r * r) continue; if (a * nx + b * ny + d * nz < -.02) { a += nx * r * .7; b += ny * r * .7; d += nz * r * .7; } const l = r / (Math.sqrt(a * a + b * b + d * d) || 1e-6); X = cap[c] + ex * u + a * l; Y = cap[c + 1] + ey * u + b * l; Z = cap[c + 2] + ez * u + d * l; any = true; }
    hit[0] = X - x; hit[1] = Y - y; hit[2] = Z - z; return any;
  }
  /** 人倒下去时布会翻向上身：别陷进躯干里 */
  private torso(px: number, py: number, pz: number) { const { p, n, R, rig } = this, P = rig.P, A = rig.id.hips * 3, B = rig.id.neck * 3, ax = P[A] + px, ay = P[A + 1] + py, az = P[A + 2] + pz, ex = P[B] + px - ax, ey = P[B + 1] + py - ay, ez = P[B + 2] + pz - az, il = 1 / (ex * ex + ey * ey + ez * ez); for (let i = 0; i < n; i++) { if (i % R < 2) continue; const o = i * 3; let a = p[o] - ax, b = p[o + 1] - ay, c = p[o + 2] - az; const u = clamp((a * ex + b * ey + c * ez) * il, 0, 1); if (u <= 0) continue; a -= ex * u; b -= ey * u; c -= ez * u; const d = Math.sqrt(a * a + b * b + c * c) + 1e-6, r = .165; if (d < r) { const k = (r / d - 1) * .7; p[o] += a * k; p[o + 1] += b * k; p[o + 2] += c * k; } } }
  /** 腰到大腿根那两行之间的点，只有大腿抬起来、人又没在跑的时候才查：胯前折进去的地方，大腿会从口袋那儿顶出来 */ private fold: Uint16Array; private sit = false; /** 大腿有多竖：放平了的腿，布整片躺在腿面上，不从两侧滑下去 */ private steep = new Float32Array(2);
  private between(cap: F32, mid: Uint16Array) { const { p, R, hit } = this;
    for (let m = 0; m < mid.length; m += 3) { const i = mid[m], k = mid[m + 1], f = mid[m + 2] / 100, e = 1 - f, a = i * 3, b = k * 3; hit[0] = p[a] * e + p[b] * f; hit[1] = p[a + 1] * e + p[b + 1] * f; hit[2] = p[a + 2] * e + p[b + 2] * f; if (!this.push(cap, f > .5 ? k : i, i, k)) continue; const pin = k % R < 1, s = pin ? 0 : e * e + f * f, w0 = pin ? 1 / e : e / s, w1 = pin ? 0 : f / s; for (let z = 0; z < 3; z++) { p[a + z] += hit[z] * w0; p[b + z] += hit[z] * w1; } }
  }
  private collide(cap: F32) {
    const { p, n, R, hit } = this; for (let i = 0; i < n; i++) { if (i % R < 1) continue; const o = i * 3; hit[0] = p[o]; hit[1] = p[o + 1]; hit[2] = p[o + 2]; if (this.push(cap, i, i, i)) { p[o] += hit[0]; p[o + 1] += hit[1]; p[o + 2] += hit[2]; } }
    if (!this.low) this.between(cap, this.mid); if (this.sit) this.between(cap, this.fold);
  }
  /** 相邻控制点的转动互相平均一下，网格不出尖角 */
  private blur(fr: F32) { const { rf } = this, d = this.dq ??= new Float32Array(this.n * 4), e = this.dr ??= new Float32Array(this.n * 4); for (let i = 0; i < this.n * 4; i += 4) { const ax = fr[i], ay = fr[i + 1], az = fr[i + 2], aw = fr[i + 3], bx = -rf[i], by = -rf[i + 1], bz = -rf[i + 2], bw = rf[i + 3]; d[i] = ax * bw + aw * bx + ay * bz - az * by; d[i + 1] = ay * bw + aw * by + az * bx - ax * bz; d[i + 2] = az * bw + aw * bz + ax * by - ay * bx; d[i + 3] = aw * bw - ax * bx - ay * by - az * bz; }
    const N = this.nb; for (let i = 0, n4 = this.n * 4; i < n4; i += 4) { let x = d[i] * 2, y = d[i + 1] * 2, z = d[i + 2] * 2, w = d[i + 3] * 2; for (let m = 0; m < 4; m++) { const k = N[i + m]; if (k < 0) continue; const u = m < 2 ? 1 : .8, g = d[k] * d[i] + d[k + 1] * d[i + 1] + d[k + 2] * d[i + 2] + d[k + 3] * d[i + 3] < 0 ? -u : u; x += d[k] * g; y += d[k + 1] * g; z += d[k + 2] * g; w += d[k + 3] * g; } const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); e[i] = x * l; e[i + 1] = y * l; e[i + 2] = z * l; e[i + 3] = w * l; }
    for (let c = 0; c < this.weld.length; c += 2) { const i = this.weld[c] * 4, k = this.weld[c + 1] * 4, g = e[i] * e[k] + e[i + 1] * e[k + 1] + e[i + 2] * e[k + 2] + e[i + 3] * e[k + 3] < 0 ? -1 : 1; let l = 0; for (let z = 0; z < 4; z++) { const v = e[i + z] + e[k + z] * g; e[i + z] = v; l += v * v; } l = 1 / Math.sqrt(l); for (let z = 0; z < 4; z++) e[k + z] = e[i + z] *= l; } // 缝在一起的点转动也一致，缝不裂
    for (let i = 0; i < this.n * 4; i += 4) { const ax = e[i], ay = e[i + 1], az = e[i + 2], aw = e[i + 3], bx = rf[i], by = rf[i + 1], bz = rf[i + 2], bw = rf[i + 3]; fr[i] = ax * bw + aw * bx + ay * bz - az * by; fr[i + 1] = ay * bw + aw * by + az * bx - ax * bz; fr[i + 2] = az * bw + aw * bz + ax * by - ay * bx; fr[i + 3] = aw * bw - ax * bx - ay * by - az * bz; } }
  private nb: Int16Array; private dq: F32 | null = null; private dr: F32 | null = null;
  private fr: F32 | null = null;
  write(m: F32, px: number, py: number, pz: number) { const { n, p, rest, rf, t } = this; const fr = this.fr ??= new Float32Array(n * 4); this.frames(fr); this.blur(fr); for (let i = 0; i < n; i++) { t[0] = -rf[i * 4]; t[1] = -rf[i * 4 + 1]; t[2] = -rf[i * 4 + 2]; t[3] = rf[i * 4 + 3]; // fr * rf^-1
      const ax = fr[i * 4], ay = fr[i * 4 + 1], az = fr[i * 4 + 2], aw = fr[i * 4 + 3], bx = t[0], by = t[1], bz = t[2], bw = t[3]; t[4] = ax * bw + aw * bx + ay * bz - az * by; t[5] = ay * bw + aw * by + az * bx - ax * bz; t[6] = az * bw + aw * bz + ax * by - ay * bx; t[7] = aw * bw - ax * bx - ay * by - az * bz; qrot(t, 8, t, 4, rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]); putMat(m, this.first + i, t, 4, p[i * 3] - px - t[8], p[i * 3 + 1] - py - t[9], p[i * 3 + 2] - pz - t[10]); } }
}
