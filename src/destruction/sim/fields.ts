// 力场：每步直接改速度（质量无关的加速度），用"想要的速度"加限幅，不会越推越快，也不会在中心来回荡
import type { ForceField } from '../../core/contracts';
import { K, REST } from '../defs';
import { breakPiece, loose } from './damage';
import { ACTIVE, FROZEN, GONE, INTACT, type State } from './state';

const C = new Float64Array(3), P = new Float64Array(7), clump = new Map<number, number>();
const sm = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

export function stepFields(s: State, step: number) {
  for (const [id, f] of s.fields) {
    const R = f.radius, h = f.height ?? R; let vol = 0, woke = 0; const H = Math.max(f.hold ?? Math.min(2.5, R * 0.2), clump.get(id) ?? 0), wake: number[] = [];
    for (let b = 0; b < s.nb; b++) {
      if (!s.alive[b] || s.fade[b] < Infinity) continue; if (Math.abs(s.pose[b * 7] - f.pos[0]) > R + 30) continue; s.worldCom(b, C); const x = f.pos[0] - C[0], y = f.pos[1] - C[1], z = f.pos[2] - C[2], cyl = f.type === 'vortex' || f.type === 'uplift', d = cyl ? Math.hypot(x, z) : Math.hypot(x, y, z);
      if (d > R || (cyl && (C[1] > f.pos[1] + h || C[1] < f.pos[1] - 3))) continue; const mf = Math.min(1, (f.maxMass ?? 6000) / s.bmass[b]);
      if (s.bst[b] === FROZEN) { if (f.strength * mf * sm((1 - d / R) * 2.5) > (f.type === 'wind' ? 7 / Math.min(1.5, area(s, b)) : 5)) wake.push(b); continue; }
      const i = b * 3, vx = s.lv[i], vy = s.lv[i + 1], vz = s.lv[i + 2], edge = sm((1 - d / R) * 3), A = f.strength * mf * edge; let ax = 0, ay = 0, az = 0, dampW = 0.5;
      if (f.type === 'attract') {
        const n = d || 1, ux = x / n, uy = y / n, uz = z / n, over = d - H; let k: number, wx: number, wy: number, wz: number;
        if (over > 0) { const sp = Math.min(16, Math.sqrt(1.1 * f.strength * mf * over) + 0.4), sw = Math.min(3, 0.25 * d); wx = ux * sp + uz * sw; wy = uy * sp; wz = uz * sp - ux * sw; k = 5; }
        else { const sp = 0.7 * d / H, w = 0.3; wx = ux * sp - z * w; wy = uy * sp; wz = uz * sp + x * w; k = f.damping ?? 6; dampW = 5; vol += volume(s, b); }
        ax = (wx - vx) * k; ay = (wy - vy) * k; az = (wz - vz) * k; const l = Math.hypot(ax, ay, az), lim = over > 0 ? A : Math.min(A, 14); if (l > lim) { ax *= lim / l; ay *= lim / l; az *= lim / l; } ay += 9.81 * Math.min(1, mf * 1.5) * edge;
      } else if (f.type === 'vortex') {
        const n = d || 1, core = f.hold ?? R * 0.22, r = d / core, prof = r < 1 ? r : 1 / Math.sqrt(r), ar = area(s, b), vt = f.strength * 0.75 * prof, up = f.strength * 0.42 * Math.exp(-((r - 1) ** 2) * 0.35) * (1 - sm((C[1] - f.pos[1]) / h));
        const wx = z / n * vt + x / n * vt * 0.32 * (r > 1 ? 1 : -0.4), wz = -x / n * vt + z / n * vt * 0.32 * (r > 1 ? 1 : -0.4), k = Math.min(4, 1.1 * ar) * mf; ax = (wx - vx) * k; ay = (up - vy) * k + (up > 1 ? 9.81 * Math.min(1, ar) * mf * Math.min(1, up / 8) : 0); az = (wz - vz) * k; const l = Math.hypot(ax, ay, az), lim = f.strength * 1.6; if (l > lim) { ax *= lim / l; ay *= lim / l; az *= lim / l; }
        s.av[i + 1] += (1.2 - s.av[i + 1]) * 0.6 * s.h; s.av[i] += (s.rand() - 0.5) * 3 * s.h; s.av[i + 2] += (s.rand() - 0.5) * 3 * s.h; dampW = 0.2;
      } else if (f.type === 'wind') { const q = f.dir ?? [1, 0, 0], l = Math.hypot(...q) || 1, g = A * area(s, b) * (0.75 + 0.5 * Math.sin(s.t * 3 + C[0] * 0.3)); // 东西跑得和风一样快就不再加速
        const along = (vx * q[0] + vy * q[1] + vz * q[2]) / l, G = g * Math.max(0, 1 - along / Math.max(8, f.strength * 1.1)); ax = q[0] / l * G - vx * 0.05; ay = q[1] / l * G; az = q[2] / l * G - vz * 0.05; }
      else if (f.type === 'uplift') { ay = A + 9.81 * mf * edge - vy * (f.damping ?? 1.2); ax = -vx * 0.6; az = -vz * 0.6; }
      else { const k = f.damping ?? 0.8; ay = 9.81 * mf * edge + (0.35 * Math.sin(s.t * 0.7 + b) + 0.25 - vy) * k; ax = -vx * k; az = -vz * k; dampW = 0.4; }
      s.lv[i] += ax * s.h; s.lv[i + 1] += ay * s.h; s.lv[i + 2] += az * s.h; const w = Math.exp(-dampW * s.h); for (let k = 0; k < 3; k++) s.av[i + k] *= w; s.velDirty[b] = 1; s.touchBody(b); s.still[b] = 0;
    }
    if (f.type === 'attract') { const want = Math.max(f.hold ?? 0, 1.1 * Math.cbrt(3 * vol / (4 * Math.PI * 0.42))), c = clump.get(id) ?? 0; clump.set(id, c + (want - c) * 0.06); }
    // 睡着的从上往下醒，一步醒几个，不一下子全炸起来
    wake.sort((a, b) => s.pose[b * 7 + 1] - s.pose[a * 7 + 1]); for (const b of wake) { if (woke++ >= 8 || s.act.length > s.budget * 1.6) break; s.setBst(b, ACTIVE); s.disturb(b); }
    if (step % 6 === 0) tear(s, f);
  }
  for (const id of clump.keys()) if (!s.fields.has(id)) clump.delete(id);
}
/** 迎风面积和质量之比，1 约等于一块 10 厘米厚的混凝土板 */
function area(s: State, b: number) { const r = s.rad[b]; return Math.min(6, 240 * r * r * 1.6 / Math.max(5, s.bmass[b]) + 0.15); }
function volume(s: State, b: number) { let v = 0; for (const p of s.parts[b]) v += 8 * s.half[p * 3] * s.half[p * 3 + 1] * s.half[p * 3 + 2]; return v; }

/** 从楼上扯松动的东西：力和连接强度比 */
function tear(s: State, f: ForceField) {
  if (f.type === 'zeroG' || f.strength < 8 || s.maxBodies - s.nAlive < 30) return; const R = f.radius; let n = 0;
  for (const b of s.blds) {
    if (!b || b.car || b.min[0] > f.pos[0] + R || b.max[0] < f.pos[0] - R || b.min[2] > f.pos[2] + R || b.max[2] < f.pos[2] - R) continue;
    for (let t = 0; t < 40 && n < 4; t++) {
      const p = b.base + Math.floor(s.rand() * b.nP), i = p * 7; const d = Math.hypot(s.rest[i] - f.pos[0], s.rest[i + 1] - f.pos[1], s.rest[i + 2] - f.pos[2]); if (d > R * 0.85) continue; const a = f.strength * sm((1 - d / R) * 2);
      if (s.st[p] !== INTACT) { for (let c = s.chunk0[p]; c < s.chunk0[p] + s.chunkN[p]; c++) if (s.attach[c] >= 0 && s.owner[c] === REST && s.rand() < a / 90) { s.setAttach(c, -1); loose(s, c, false, 2); n++; break; } continue; }
      if (s.owner[p] !== REST || s.anchored[p] || (b.fixed && s.kind[p] < K.wall)) continue; let hold = 0; for (let e = b.adj0[p - b.base]; e < b.adj0[p - b.base + 1]; e++) { const q = b.base + b.adjTo[e]; if (s.linkOk[b.adjLink[e]] && s.owner[q] === REST && s.st[q] !== GONE) hold += s.linkKN[b.adjLink[e]]; }
      const r = s.mass[p] * a * 3e-3 / Math.max(0.5, hold * s.brittle[p] * (1 - 0.7 * Math.min(1, s.wear[p]))); if (r > 1) { breakPiece(s, p, s.kind[p] === K.glass ? {} : { whole: true }); n++; } else if (r > 0.25) s.setWear(p, Math.min(1, s.wear[p] + r * 0.12));
    }
  }
}
