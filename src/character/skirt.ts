// 雨衣下摆：左右各 9 列 x 6 行的控制点布（XPBD），上两行跟着胯，其余受重力、惯性、风、爆炸气浪，和腿碰撞。
// 每个控制点输出一个刚体变换，网格按双线性权重跟着走。后衩和前襟下半截左右两片是分开的。
import { qbasis, qmulInv, qrot, clamp, noise1, type F32 } from './qmath';
import { putMat, type ModelJson, type Rig } from './rig';

export interface Gust { x: number; y: number; z: number }
export class Skirt {
  readonly C: number; readonly R: number; readonly n: number; readonly p: F32; private v: F32; private q: F32; private rest: F32; private rf: F32; private out: F32; private e: Uint16Array; private el: F32; private ek: F32; private goal: F32; private g = new Float32Array(3); private t = new Float32Array(24); private warm = false; private acc = 0; private weld: number[] = []; private vent: number[] = []; private lim: F32; private dev = new Float32Array(4); private mid: Uint16Array; private rd = new Float32Array(12); private time = 0;
  /** 行刚度：越往下越自由 */
  private hold = [1, 1, .085, .042, .018, .009];
  constructor(m: ModelJson, private rig: Rig, private first: number) {
    const C = this.C = m.skirt.cols, R = this.R = m.skirt.rows.length, n = this.n = 2 * C * R; this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.q = new Float32Array(n * 3); this.goal = new Float32Array(n * 3); this.rest = new Float32Array(m.skirt.nodes.flat(3)); this.rf = new Float32Array(n * 4); this.out = new Float32Array(n * 3);
    const e: number[] = [], l: number[] = [], k: number[] = [], r = this.rest, id = (s: number, c: number, j: number) => (s * C + c) * R + j, add = (a: number, b: number, w: number) => { e.push(a, b); l.push(Math.hypot(r[a * 3] - r[b * 3], r[a * 3 + 1] - r[b * 3 + 1], r[a * 3 + 2] - r[b * 3 + 2])); k.push(w); };
    for (let s = 0; s < 2; s++) for (let c = 0; c < C; c++) for (let j = 1; j < R; j++) { if (j > 1) add(id(s, c, j), id(s, c, j - 1), 1); if (j > 1 && c < C - 1) add(id(s, c, j), id(s, c + 1, j), .9); if (c < C - 1 && j > 1) { add(id(s, c, j), id(s, c + 1, j - 1), .35); add(id(s, c + 1, j), id(s, c, j - 1), .35); } if (j > 2) add(id(s, c, j), id(s, c, j - 2), .12); if (c < C - 2 && j > 1) add(id(s, c, j), id(s, c + 2, j), .06); }
    for (let j = 0; j <= 3; j++) { this.weld.push(id(0, 0, j), id(1, 0, j), id(0, C - 1, j), id(1, C - 1, j)); }
    for (let j = 4; j < R; j++) this.vent.push(id(0, 0, j), id(1, 0, j), id(0, C - 1, j), id(1, C - 1, j));
    // 静止时离腿本来就近的点，碰撞半径不能比静止距离还大，否则站着也会被撑开
    this.lim = new Float32Array(n * 4).fill(9); const bp = rig.bp, leg = ['L', 'R'].flatMap(s => [[rig.id['thigh' + s], rig.id['calf' + s]], [rig.id['calf' + s], rig.id['foot' + s]]]); for (let i = 0; i < n; i++) leg.forEach(([a, b], c) => { const ex = bp[b * 3] - bp[a * 3], ey = bp[b * 3 + 1] - bp[a * 3 + 1], ez = bp[b * 3 + 2] - bp[a * 3 + 2], x = r[i * 3] - bp[a * 3], y = r[i * 3 + 1] - bp[a * 3 + 1], z = r[i * 3 + 2] - bp[a * 3 + 2], u = clamp((x * ex + y * ey + z * ez) / (ex * ex + ey * ey + ez * ez), 0, 1); this.lim[i * 4 + c] = Math.hypot(x - ex * u, y - ey * u, z - ez * u) - .004; });
    leg.forEach(([a, b], c) => { const l = rig.len[b]; for (let z = 0; z < 3; z++) this.rd[c * 3 + z] = (bp[b * 3 + z] - bp[a * 3 + z]) / l; }); const md: number[] = []; for (let s = 0; s < 2; s++) for (let c = 0; c < C; c++) for (let j = 2; j < R; j++) { if (c < C - 1) md.push(id(s, c, j), id(s, c + 1, j)); md.push(id(s, c, j), id(s, c, j - 1)); } this.mid = new Uint16Array(md);
    this.e = new Uint16Array(e); this.el = new Float32Array(l); this.ek = new Float32Array(k);
    for (let i = 0; i < n; i++) { const x = r[i * 3], z = r[i * 3 + 2] - .0, d = Math.hypot(x, z) || 1; this.out[i * 3] = x / d; this.out[i * 3 + 2] = z / d; }
    this.p.set(r); this.frames(this.rf);
  }
  private frames(o: F32) { // 每个控制点按邻居建局部坐标
    const { C, R, p } = this; for (let s = 0; s < 2; s++) for (let c = 0; c < C; c++) for (let j = 0; j < R; j++) {
      const i = (s * C + c) * R + j, a = (s * C + Math.min(c + 1, C - 1)) * R + j, b = (s * C + Math.max(c - 1, 0)) * R + j, u = (s * C + c) * R + Math.max(j - 1, 0), w = (s * C + c) * R + Math.min(j + 1, R - 1);
      let yx = p[u * 3] - p[w * 3], yy = p[u * 3 + 1] - p[w * 3 + 1], yz = p[u * 3 + 2] - p[w * 3 + 2], l = 1 / (Math.hypot(yx, yy, yz) || 1); yx *= l; yy *= l; yz *= l; let xx = p[a * 3] - p[b * 3], xy = p[a * 3 + 1] - p[b * 3 + 1], xz = p[a * 3 + 2] - p[b * 3 + 2]; l = xx * yx + xy * yy + xz * yz; xx -= l * yx; xy -= l * yy; xz -= l * yz; l = 1 / (Math.hypot(xx, xy, xz) || 1); xx *= l; xy *= l; xz *= l;
      qbasis(o, i * 4, xx, xy, xz, yx, yy, yz, xy * yz - xz * yy, xz * yx - xx * yz, xx * yy - xy * yx);
    }
  }
  reset() { this.warm = false; }
  /** 平均速度，查抖动用 */
  get jitter() { let s = 0; for (let i = 0; i < this.n * 3; i++) s += Math.abs(this.v[i]); return s / this.n; }
  /** px 角色世界位置；w 稳定风速；gust 在某点的瞬时气流 */
  step(dt: number, px: number, py: number, pz: number, wind: Gust, yaw: number, gust: (x: number, y: number, z: number, o: F32) => void) {
    const { rig, n, p, v, q, rest, goal, R, C } = this, h0 = rig.id.hips, a = this.t; if (dt <= 0) { this.warm = this.warm && true; return; }
    const cy = Math.cos(yaw), sy = Math.sin(yaw), hx = rig.P[h0 * 3], hy = rig.P[h0 * 3 + 1], hz = rig.P[h0 * 3 + 2], bx = rig.bp[h0 * 3], by = rig.bp[h0 * 3 + 1], bz = rig.bp[h0 * 3 + 2];
    for (let i = 0; i < n; i++) { const j = i % R; if (j < 2 || !this.warm) rig.carry(h0, rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], goal, i * 3); else { const x = rest[i * 3] - bx, y = rest[i * 3 + 1] - by, z = rest[i * 3 + 2] - bz; goal[i * 3] = hx + x * cy + z * sy; goal[i * 3 + 1] = hy + y; goal[i * 3 + 2] = hz - x * sy + z * cy; } goal[i * 3] += px; goal[i * 3 + 1] += py; goal[i * 3 + 2] += pz; }
    const jump = this.warm && Math.hypot(p[0] - goal[0], p[1] - goal[1], p[2] - goal[2]) > 1.5; if (!this.warm || jump) { p.set(goal); v.fill(0); this.warm = true; }
    const sub = Math.max(2, Math.min(6, Math.ceil(dt * 180))), h = dt / sub, ih = 1 / h; this.time += dt; const T = this.time;
    const cap = this.capsules(px, py, pz); // 腿偏离站姿越多，碰撞半径越放开
    for (let c = 0; c < 4; c++) { const o = c * 8, l = 1 / Math.hypot(cap[o + 4] - cap[o], cap[o + 5] - cap[o + 1], cap[o + 6] - cap[o + 2]), x = this.rd[c * 3], y = this.rd[c * 3 + 1], z = this.rd[c * 3 + 2]; this.dev[c] = .004 + .30 * Math.hypot((cap[o + 4] - cap[o]) * l - (x * cy + z * sy), (cap[o + 5] - cap[o + 1]) * l - y, (cap[o + 6] - cap[o + 2]) * l - (z * cy - x * sy)); }
    for (let s = 0; s < sub; s++) {
      const f = 1 / (sub - s);
      for (let i = 0; i < n; i++) {
        const j = i % R, o = i * 3; q[o] = p[o]; q[o + 1] = p[o + 1]; q[o + 2] = p[o + 2];
        if (j < 2) { p[o] += (goal[o] - p[o]) * f; p[o + 1] += (goal[o + 1] - p[o + 1]) * f; p[o + 2] += (goal[o + 2] - p[o + 2]) * f; continue; }
        // 气流：法向受力大，切向小
        gust(p[o], p[o + 1], p[o + 2], a); const nx0 = this.out[o], nz0 = this.out[o + 2], nx = nx0 * cy + nz0 * sy, nz = -nx0 * sy + nz0 * cy, tb = noise1(T * 1.7 + p[o] * 1.3, i >> 2) * .5 + noise1(T * 4.1 + p[o + 2] * 2, 9 + j) * .3; let wx = wind.x * (1 + tb) + a[0] - v[o], wy = wind.y + a[1] - v[o + 1], wz = wind.z * (1 + tb) + a[2] - v[o + 2]; const wl = Math.hypot(wx, wy, wz), wn = wx * nx + wz * nz, kn = 1.15 * (.35 + .11 * wl), kt = .42;
        v[o] += (wn * nx * kn + wx * kt) * h; v[o + 1] += (wy * kt * 1.5 - 9.81) * h; v[o + 2] += (wn * nz * kn + wz * kt) * h; const m = Math.hypot(v[o], v[o + 1], v[o + 2]); if (m > 22) { const c = 22 / m; v[o] *= c; v[o + 1] *= c; v[o + 2] *= c; }
        p[o] += v[o] * h; p[o + 1] += v[o + 1] * h; p[o + 2] += v[o + 2] * h; const g = 1 - Math.pow(1 - this.hold[j], h * 60); p[o] += (goal[o] - p[o]) * g; p[o + 1] += (goal[o + 1] - p[o + 1]) * g; p[o + 2] += (goal[o + 2] - p[o + 2]) * g;
      }
      const { e, el, ek, weld } = this;
      for (let it = 0; it < 3; it++) {
        for (let c = 0, E = el.length; c < E; c++) { const i = e[c * 2] * 3, k = e[c * 2 + 1] * 3, dx = p[i] - p[k], dy = p[i + 1] - p[k + 1], dz = p[i + 2] - p[k + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6; let u = (l - el[c]) / l * ek[c]; if (l < el[c]) u *= .35; const wa = (e[c * 2] % R) < 2 ? 0 : 1, wb = (e[c * 2 + 1] % R) < 2 ? 0 : 1; u /= wa + wb || 1; p[i] -= dx * u * wa; p[i + 1] -= dy * u * wa; p[i + 2] -= dz * u * wa; p[k] += dx * u * wb; p[k + 1] += dy * u * wb; p[k + 2] += dz * u * wb; }
        for (let c = 0; c < weld.length; c += 2) { const i = weld[c] * 3, k = weld[c + 1] * 3; for (let z = 0; z < 3; z++) { const m = (p[i + z] + p[k + z]) / 2, d = (rest[i + z] - rest[k + z]) / 2; p[i + z] = m + d; p[k + z] = m - d; } }
        const { vent } = this; for (let c = 0; c < vent.length; c += 2) { const i = vent[c] * 3, k = vent[c + 1] * 3, dx = p[i] - p[k], dy = p[i + 1] - p[k + 1], dz = p[i + 2] - p[k + 2], l = Math.hypot(dx, dy, dz) || 1e-6, m = .05; if (l > m) { const u = (l - m) / l * .10; p[i] -= dx * u; p[i + 1] -= dy * u; p[i + 2] -= dz * u; p[k] += dx * u; p[k + 1] += dy * u; p[k + 2] += dz * u; } } // 开衩两片有叠门，会互相带着
        this.collide(cap, cy, sy);
      }
      for (let i = 0; i < n * 3; i++) v[i] = (p[i] - q[i]) * ih; const dm = 1 - Math.min(.5, 2.0 * h); for (let i = 0; i < n * 3; i++) v[i] *= dm;
    }
    void C;
  }
  private cap = new Float32Array(4 * 8);
  private capsules(px: number, py: number, pz: number) { const { rig, cap } = this; let o = 0; for (const s of ['L', 'R']) { const a = rig.id['thigh' + s] * 3, b = rig.id['calf' + s] * 3, c = rig.id['foot' + s] * 3, P = rig.P; for (const [i, j, r0, r1] of [[a, b, .098, .078], [b, c, .080, .074]]) { cap[o] = P[i] + px; cap[o + 1] = P[i + 1] + py; cap[o + 2] = P[i + 2] + pz; cap[o + 3] = r0 + .016; cap[o + 4] = P[j] + px; cap[o + 5] = P[j + 1] + py; cap[o + 6] = P[j + 2] + pz; cap[o + 7] = r1 + .016; o += 8; } } return cap; }
  private hit = new Float32Array(3);
  /** 点 (x,y,z) 推出腿的胶囊，位移写进 hit；o 是取朝外方向的控制点 */
  private push(cap: F32, x: number, y: number, z: number, o: number, l0: number, l1: number, cy: number, sy: number) {
    const { out, hit, lim, dev } = this; let X = x, Y = y, Z = z, any = false; const nx = out[o * 3] * cy + out[o * 3 + 2] * sy, nz = -out[o * 3] * sy + out[o * 3 + 2] * cy;
    for (let k = 0; k < 4; k++) { const c = k * 8, ex = cap[c + 4] - cap[c], ey = cap[c + 5] - cap[c + 1], ez = cap[c + 6] - cap[c + 2], u = clamp(((X - cap[c]) * ex + (Y - cap[c + 1]) * ey + (Z - cap[c + 2]) * ez) / (ex * ex + ey * ey + ez * ez), 0, 1), r = Math.min(cap[c + 3] + (cap[c + 7] - cap[c + 3]) * u, Math.min(lim[l0 * 4 + k], lim[l1 * 4 + k]) + dev[k]); let a = X - cap[c] - ex * u, b = Y - cap[c + 1] - ey * u, d = Z - cap[c + 2] - ez * u; if (a * a + b * b + d * d >= r * r) continue; if (a * nx + d * nz < -.02) { a += nx * r * .7; d += nz * r * .7; } const l = r / (Math.sqrt(a * a + b * b + d * d) || 1e-6); X = cap[c] + ex * u + a * l; Y = cap[c + 1] + ey * u + b * l; Z = cap[c + 2] + ez * u + d * l; any = true; }
    hit[0] = X - x; hit[1] = Y - y; hit[2] = Z - z; return any;
  }
  private collide(cap: F32, cy: number, sy: number) {
    const { p, n, R, mid, hit } = this; for (let i = 0; i < n; i++) { if (i % R < 2) continue; const o = i * 3; if (this.push(cap, p[o], p[o + 1], p[o + 2], i, i, i, cy, sy)) { p[o] += hit[0]; p[o + 1] += hit[1]; p[o + 2] += hit[2]; } }
    for (let m = 0; m < mid.length; m += 2) { const i = mid[m], k = mid[m + 1], a = i * 3, b = k * 3; if (!this.push(cap, (p[a] + p[b]) / 2, (p[a + 1] + p[b + 1]) / 2, (p[a + 2] + p[b + 2]) / 2, i, i, k, cy, sy)) continue; const w = k % R < 2 ? 2 : 1; p[a] += hit[0] * w; p[a + 1] += hit[1] * w; p[a + 2] += hit[2] * w; if (w === 1) { p[b] += hit[0]; p[b + 1] += hit[1]; p[b + 2] += hit[2]; } }
  }
  private fr: F32 | null = null;
  write(m: F32, px: number, py: number, pz: number) { const { n, p, rest, rf, t } = this; const fr = this.fr ??= new Float32Array(n * 4); this.frames(fr); for (let i = 0; i < n; i++) { t[0] = -rf[i * 4]; t[1] = -rf[i * 4 + 1]; t[2] = -rf[i * 4 + 2]; t[3] = rf[i * 4 + 3]; // fr * rf^-1
      const ax = fr[i * 4], ay = fr[i * 4 + 1], az = fr[i * 4 + 2], aw = fr[i * 4 + 3], bx = t[0], by = t[1], bz = t[2], bw = t[3]; t[4] = ax * bw + aw * bx + ay * bz - az * by; t[5] = ay * bw + aw * by + az * bx - ax * bz; t[6] = az * bw + aw * bz + ax * by - ay * bx; t[7] = aw * bw - ax * bx - ay * by - az * bz; qrot(t, 8, t, 4, rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]); putMat(m, this.first + i, t, 4, p[i * 3] - px - t[8], p[i * 3 + 1] - py - t[9], p[i * 3 + 2] - pz - t[10]); } void qmulInv; }
}
