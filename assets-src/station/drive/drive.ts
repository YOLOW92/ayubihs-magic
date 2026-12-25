// 按时刻表滑行的整件（电车）。没人碰时不进活动名单、不记关键帧，两边线程按同一个公式各算各的；
// 被伤害、撞上、力场拉到，或者调 drive(id, null)，当步变成普通动体，初速度取公式此刻的值。倒流到那一刻之前自动变回按表走。
import type { V3 } from '../core/contracts';
import { ACTIVE, FROZEN, J, type State } from './sim/state';
export interface Drive { dir: V3; /** 每行 [起始时刻, 起始路程, 速度, 加速度]，按时刻排好 */ rows: Float64Array; /** 大于 0 时时刻按它取余；0 就是绝对时间 */ period: number; /** 路程超出这个区间就藏起来 */ hide: [number, number] }
/** 一件正在（或曾经）按表走的：体号、现在还在不在表上、摆放位姿、上次的路程 */
export interface Run { def: Drive; b: number; on: boolean; home: Float64Array; s: number }
/** 藏起来 = 挪到地底下这么深，碰不到也看不见 */ const BELOW = 400;
const O = { s: 0, v: 0 };
export function driveAt(d: Drive, t: number) {
  const a = d.rows, n = a.length / 4; if (d.period > 0) t = ((t % d.period) + d.period) % d.period; let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m * 4] <= t) lo = m; else hi = m - 1; }
  const j = lo * 4, u = Math.max(0, t - a[j]); O.s = a[j + 1] + a[j + 2] * u + a[j + 3] * u * u / 2; O.v = a[j + 2] + a[j + 3] * u; return O;
}
/** 写出 t 时刻的位置（朝向不变），返回路程 */
export function drivePos(d: Drive, home: ArrayLike<number>, t: number, o: { [k: number]: number }, i: number) { const { s } = driveAt(d, t); for (let k = 0; k < 3; k++) o[i + k] = home[k] + d.dir[k] * s; if (s < d.hide[0] || s > d.hide[1]) o[i + 1] -= BELOW; return s; }

// ---- 物理线程 ----
export function setDrive(s: State, id: number, def: Drive | null) {
  const B = s.blds[id]; if (!B?.car) return; const r = s.drives.get(id); if (!def) { if (r?.on) s.setBst(r.b, ACTIVE); return; } if (r?.on) { r.def = def; r.s = NaN; return; }
  // 只有完整、睡着、还在原地的才能上轨
  const b = s.owner[B.base]; if (b < 0 || s.bst[b] !== FROZEN) return; for (let p = B.base; p < B.base + B.nP; p++) if (s.owner[p] !== b) return; const i = b * 7; for (let k = 0; k < 7; k++) if (Math.abs(s.pose[i + k] - B.pose[k]) > 2e-3) return;
  s.drives.set(id, { def, b, on: true, home: B.pose.slice(), s: NaN }); s.touchBody(b);
}
/** 要变成普通动体了：带上此刻的速度 */
export function leave(s: State, b: number) { for (const [id, r] of s.drives) if (r.on && r.b === b) { r.on = false; s.log(J.DRIVE, id, 1); const { v } = driveAt(r.def, s.t); for (let k = 0; k < 3; k++) for (const a of [s.lv, s.lv1, s.lv2]) a[b * 3 + k] = r.def.dir[k] * v; s.velDirty[b] = 1; } }
export function riding(s: State, b: number) { for (const r of s.drives.values()) if (r.on && r.b === b) return true; return false; }
/** 解算之前：挪到这一步结束时该在的地方。有刚体就用运动学推，碰到的碎块会被真的撞开 */
export function stepDrives(s: State, h: number) {
  for (const r of s.drives.values()) {
    if (!r.on) continue; const b = r.b, i = b * 7, x = s.pose[i], y = s.pose[i + 1], z = s.pose[i + 2], d = drivePos(r.def, r.home, s.t + h, s.pose, i); if (d === r.s) continue; r.s = d; const { v } = O, dx = s.pose[i] - x, dy = s.pose[i + 1] - y, dz = s.pose[i + 2] - z, a = s.aabb, j = b * 6; a[j] += dx; a[j + 3] += dx; a[j + 1] += dy; a[j + 4] += dy; a[j + 2] += dz; a[j + 5] += dz;
    for (let k = 0; k < 3; k++) s.lv[b * 3 + k] = r.def.dir[k] * v; const q = s.rb[b]; if (q) { V.x = s.pose[i]; V.y = s.pose[i + 1]; V.z = s.pose[i + 2]; if (Math.abs(dy) > 1) q.setTranslation(V, false); else q.setNextKinematicTranslation(V); }
  }
}
/** 倒流：还在表上的按公式摆回去 */
export function rewindDrives(s: State, t: number) { for (const r of s.drives.values()) if (r.on) { drivePos(r.def, r.home, t, s.pose, r.b * 7); for (let k = 3; k < 7; k++) s.pose[r.b * 7 + k] = r.home[k]; r.s = NaN; } }
const NONE: number[] = [], V = { x: 0, y: 0, z: 0 };
/** 告诉画面哪些件在按表走：成对 [件号, 体号] */
export function rides(s: State): number[] { if (!s.drives.size) return NONE; const L: number[] = []; for (const [id, r] of s.drives) if (r.on) L.push(id, r.b); return L; }
