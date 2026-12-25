// 定格跑法：从 .scene 文件出发，只有引擎和外力，没有我们自己的断裂、停稳、限速。所有引擎从同一份位姿和速度起跑。
import type { Engine, Flat, Options } from './flat';
import { decode } from './box';
import { Rec } from './rec';
/** 场景自带的外力，写在表头 meta.actions 里。t 从 0 算起 */
export type Action = { k: 'blast'; t: number; pos: number[]; r: number; v: number; up: number } | { k: 'attract'; t: number; t1: number; pos: number[]; r: number; a: number; hold: number; maxMass: number } | { k: 'throw'; t: number; pos: number[]; r: number; dir: number[]; v: number };
export interface SnapFile { meta: { name: string; bodies: number; dynamic: number; shapes: number; actions?: Action[]; secs?: number }; a: { bodyType: Int32Array; body: Float32Array; shapeInt: Int32Array; shape: Float32Array; points: Float32Array; boxes: Float32Array } }
export const loadSnap = (b: Uint8Array) => decode(b) as unknown as SnapFile;
export interface SnapRun { ms: number[]; stats: Record<string, number>[]; cpu: number; rec: Rec | null; hash: string; load: number }
export async function runSnap(S: SnapFile, e: Engine, o: Options & { secs: number; h: number; rec?: boolean; cpu?: () => number }): Promise<SnapRun> {
  const make = await e.make(o), t0 = performance.now(), F = make(), { bodyType: T, body: B, shapeInt: I, shape: D, points, boxes } = S.a, n = T.length / 2, id = new Int32Array(n), pose = new Float64Array(16384 * 7), vel = new Float32Array(16384 * 6), list = new Int32Array(n), mass = new Float64Array(16384); let nd = 0;
  for (let i = 0; i < n; i++) { const j = i * 16, d = T[i * 2] === 1; const k = id[i] = F.body({ dynamic: d, pose: B.subarray(j, j + 7), vel: B.subarray(j + 7, j + 13), linDamp: B[j + 13], angDamp: B[j + 14], ccd: T[i * 2 + 1] === 1 }); if (d) list[nd++] = k; pose.set(B.subarray(j, j + 7), k * 7); vel.set(B.subarray(j + 7, j + 13), k * 6); }
  for (let i = 0; i < I.length / 5; i++) { const [b, kind, groups, off, c] = I.subarray(i * 5, i * 5 + 5), d = D.subarray(i * 16, i * 16 + 16), on = b < 0 ? -1 : id[b]; if (on >= 0) mass[on] += d[10]; F.shape({ body: on, kind: kind as 0, half: [d[0], d[1], d[2]], local: d.subarray(3, 10), mass: d[10], inertia: [d[11], d[12], d[13]], friction: d[14], restitution: d[15], groups, report: Infinity, pts: kind === 1 ? points.slice(off * 3, (off + c) * 3) : undefined, boxes: kind === 3 ? boxes.slice(off * 10, (off + c) * 10) : undefined }); }
  const load = performance.now() - t0, N = Math.round(o.secs / o.h), r: SnapRun = { ms: [], stats: [], cpu: 0, rec: o.rec ? new Rec() : null, hash: '', load }, dirty = new Int32Array(n), R = r.rec, uid = new Map(Array.from(id, (k, i) => [k, i]));
  if (R) { for (let i = 0; i < n; i++) R.body.push(0, -1, mass[id[i]], mass[id[i]], 0, 0); const by: number[][] = Array.from({ length: n }, () => []); for (let i = 0; i < I.length / 5; i++) { const b = I[i * 5]; if (b >= 0) by[b].push(i); else if (I[i * 5 + 1] === 3) for (let k = 0; k < I[i * 5 + 4]; k++) { R.fix.push(...boxes.subarray((I[i * 5 + 3] + k) * 10, (I[i * 5 + 3] + k) * 10 + 10)); R.fixOn.push(0, -1, origin(I[i * 5 + 2])); } else { const d = D.subarray(i * 16); R.fix.push(...d.subarray(3, 10), d[0], d[1], d[2]); R.fixOn.push(0, -1, origin(I[i * 5 + 2])); } } by.forEach((L, b) => { R.epoch.push(b, 0, R.shapeI.n / 3, L.length); for (const i of L) { R.shapeI.push(I[i * 5 + 1], i, I[i * 5 + 2]); R.shapeF.push(...D.subarray(i * 16 + 3, i * 16 + 10), ...D.subarray(i * 16, i * 16 + 3), D[i * 16 + 10]); } }); }
  const c0 = o.cpu?.() ?? 0; for (let s = 0; s < N; s++) {
    const t = s * o.h, a = performance.now(), m = act(S.meta.actions ?? [], t, o.h, list, nd, pose, vel, mass, dirty); if (m) F.setVel(dirty, m, vel); F.step(o.h); F.read(list, nd, pose, vel); r.ms.push(performance.now() - a); const q = F.stats?.(); if (q) r.stats.push(q);
    if (R) { R.start(t + o.h); if (!s) for (let i = 0; i < n; i++) if (T[i * 2] !== 1) R.put(i, false, pose, id[i] * 7); for (let i = 0; i < nd; i++) R.put(uid.get(list[i])!, true, pose, list[i] * 7); R.stat.push(nd, n, 0, 0, 0); }
  } r.cpu = (o.cpu?.() ?? 0) - c0; let H = 2166136261; const V = new Int32Array(pose.buffer); for (let i = 0; i < nd; i++) for (let k = 0; k < 14; k++) H = Math.imul(H ^ V[list[i] * 14 + k], 16777619); r.hash = (H >>> 0).toString(16); F.free(); return r;
}
/** 不动的东西是哪一类，看碰撞组：地面 0、挡体 1、楼上没掉的件 2 */ const origin = (g: number) => { const m = g >>> 16; return m === 0x20 ? 0 : m === 0x40 ? 1 : 2; };
/** 外力：直接改速度，和 fields.ts、damage.ts 的手感同一路数，简化到谁都能照抄 */
function act(L: Action[], t: number, h: number, list: Int32Array, n: number, P: Float64Array, V: Float32Array, M: Float64Array, out: Int32Array): number {
  const on = L.filter(a => a.k === 'attract' ? t >= a.t && t < a.t1 : t >= a.t - 1e-6 && t < a.t + h - 1e-6); if (!on.length) return 0; let m = 0;
  for (let q = 0; q < n; q++) { const b = list[q], i = b * 7, j = b * 6; let hit = false; for (const a of on) {
    const x = a.pos[0] - P[i], y = a.pos[1] - P[i + 1], z = a.pos[2] - P[i + 2], d = Math.hypot(x, y, z) || 1; if (d > a.r) continue; hit = true;
    if (a.k === 'blast') { const f = a.v * (1 - d / a.r) * Math.max(0.3, Math.min(1.35, Math.pow(150 / M[b], 0.22))), ux = -x / d, uy = -y / d + a.up, uz = -z / d, l = Math.hypot(ux, uy, uz) || 1; V[j] += ux / l * f; V[j + 1] += uy / l * f; V[j + 2] += uz / l * f; V[j + 3] += uz / l * f * 0.3; V[j + 5] -= ux / l * f * 0.3; }
    else if (a.k === 'throw') { V[j] = a.dir[0] * a.v; V[j + 1] = a.dir[1] * a.v; V[j + 2] = a.dir[2] * a.v; }
    else { const mf = Math.min(1, a.maxMass / M[b]), over = d - a.hold, sp = over > 0 ? Math.min(16, Math.sqrt(1.1 * a.a * mf * over) + 0.4) : 0.7 * d / a.hold, k = over > 0 ? 5 : 6, lim = over > 0 ? a.a * mf : Math.min(a.a * mf, 14); let ax = (x / d * sp - V[j]) * k, ay = (y / d * sp - V[j + 1]) * k, az = (z / d * sp - V[j + 2]) * k; const l = Math.hypot(ax, ay, az); if (l > lim) { ax *= lim / l; ay *= lim / l; az *= lim / l; } V[j] += ax * h; V[j + 1] += (ay + 9.81 * Math.min(1, mf * 1.5)) * h; V[j + 2] += az * h; if (over <= 0) for (let c = 3; c < 6; c++) V[j + c] *= Math.exp(-5 * h); }
  } if (hit) out[m++] = b; } return m;
}
