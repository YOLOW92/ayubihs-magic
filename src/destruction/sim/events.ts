// 事件收集：每步按种类合并相邻的、只留最重的几条，免得特效和声音被淹
import { MATS } from '../defs';
import type { Bld, State } from './state';
import { obbExt, qrot } from './math';

type Row = { w: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; nx: number; ny: number; nz: number; a: number; c: number; mat: number };
const CAP: Record<string, number> = { impact: 10, fracture: 14, glass: 18, dust: 12, spark: 4 }, NEAR: Record<string, number> = { impact: 1.5, fracture: 1.2, glass: 1.5, dust: 2.2, spark: 1 };
const Q: Record<string, Row[]> = { impact: [], fracture: [], glass: [], dust: [], spark: [] };
function put(k: string, w: number, x: number, y: number, z: number, mat: number, vx = 0, vy = 0, vz = 0, a = 0, c = 1, nx = 0, ny = 1, nz = 0) {
  const L = Q[k], r2 = NEAR[k] ** 2;
  for (let i = L.length - 1, n = 0; i >= 0 && n < 48; i--, n++) { const r = L[i]; if (r.mat === mat && (r.x - x) ** 2 + (r.y - y) ** 2 + (r.z - z) ** 2 < r2) { const t = r.w + w, f = t > 0 ? w / t : 0; r.x += (x - r.x) * f; r.y += (y - r.y) * f; r.z += (z - r.z) * f; r.vx += (vx - r.vx) * f; r.vy += (vy - r.vy) * f; r.vz += (vz - r.vz) * f; r.w = t; r.a += a; r.c += c; return; } }
  if (L.length < 256) L.push({ w, x, y, z, vx, vy, vz, nx, ny, nz, a, c, mat });
}
export const impact = (_: State, x: number, y: number, z: number, nx: number, ny: number, nz: number, energy: number, mat: number) => put('impact', energy, x, y, z, mat, 0, 0, 0, 0, 1, nx, ny, nz);
export const fracture = (_: State, x: number, y: number, z: number, size: number, mat: number, v: ArrayLike<number>, count: number) => put('fracture', size * size * size + 0.01, x, y, z, mat, v[0], v[1], v[2], size, count);
export const glass = (_: State, x: number, y: number, z: number, nx: number, ny: number, nz: number, area: number, v: ArrayLike<number>) => put('glass', area, x, y, z, 4, v[0], v[1], v[2], area, 1, nx, ny, nz);
export const dust = (_: State, x: number, y: number, z: number, radius: number, density: number, vx: number, vy: number, vz: number) => put('dust', radius * radius * density, x, y, z, 0, vx, vy, vz, radius, density);
export const spark = (_: State, x: number, y: number, z: number, dx: number, dy: number, dz: number, n: number) => put('spark', n, x, y, z, 3, dx, dy, dz, 0, n);

export function flushEvents(s: State) {
  for (const k in Q) {
    const L = Q[k]; if (!L.length) continue; if (L.length > CAP[k]) { L.sort((a, b) => b.w - a.w); L.length = CAP[k]; }
    for (const r of L) {
      const pos = [r.x, r.y, r.z], vel = [r.vx, r.vy, r.vz], normal = [r.nx, r.ny, r.nz], mat = MATS[r.mat];
      s.ev.push({ k: k as never, e: k === 'impact' ? { pos, normal, energy: r.w, mat } : k === 'fracture' ? { pos, size: Math.min(6, Math.cbrt(r.w)), mat, vel, count: Math.min(60, Math.round(r.c)) } : k === 'glass' ? { pos, normal, area: r.a, vel } : k === 'spark' ? { pos, dir: vel, count: Math.min(80, Math.round(r.w)) } : { pos, radius: Math.min(9, Math.sqrt(r.w / Math.max(0.2, Math.min(1, r.c)))), density: Math.min(1, r.c), vel } });
    }
    L.length = 0;
  }
}
export function clearEvents() { for (const k in Q) Q[k].length = 0; }

const P = new Float64Array(7), E = new Float64Array(3);
/** 一片构件的世界包围盒 */
export function bounds(s: State, L: number[], o = { min: [0, 0, 0], max: [0, 0, 0] }) {
  o.min.fill(1e9); o.max.fill(-1e9); for (const p of L) { s.partPose(p, P); obbExt(E, P, 3, s.half[p * 3], s.half[p * 3 + 1], s.half[p * 3 + 2]); for (let k = 0; k < 3; k++) { o.min[k] = Math.min(o.min[k], P[k] - E[k]); o.max[k] = Math.max(o.max[k], P[k] + E[k]); } } return o;
}
export function collapseEvent(s: State, b: Bld, L: number[], mass: number) {
  const o = bounds(s, L); s.ev.push({ k: 'collapse', e: { pos: o.min.map((v, i) => (v + o.max[i]) / 2), size: o.min.map((v, i) => o.max[i] - v), mass: mass / 1000, building: b.name } });
  s.ev.push({ k: 'shake', e: { pos: o.min.map((v, i) => (v + o.max[i]) / 2), amount: Math.min(1, mass / 4e5), duration: 1.2 } }); puff(s, b, o, 1);
}
/** 一层被压扁，空气带着灰从四周喷出去 */
export function puff(s: State, b: Bld, o: { min: number[]; max: number[] }, amount: number) {
  const cx = (o.min[0] + o.max[0]) / 2, cz = (o.min[2] + o.max[2]) / 2, hx = (b.def.size[0] / 2), hz = (b.def.size[2] / 2), y = o.min[1] + 0.8, N = 8;
  for (let i = 0; i < N; i++) { const a = (i + s.rand() * 0.6) / N * 6.283, c = Math.cos(a), d = Math.sin(a), r = Math.min(hx / Math.max(0.01, Math.abs(c)), hz / Math.max(0.01, Math.abs(d))); qrot(E, 0, b.pose, 3, c, 0, d); dust(s, cx + E[0] * r, y + s.rand(), cz + E[2] * r, 2.2 + 1.5 * s.rand(), 0.9 * amount, E[0] * 7 * amount, 0.8, E[2] * 7 * amount); }
}
