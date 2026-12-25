// 人偶和破坏模块之间唯一的接口：摆进物理世界、每帧读回位姿和归属。画面和声音只看这里给出的结果，自己不存位姿历史，所以倒流自动成立。
// 位姿先从 window.__destr.view 读；破坏模块提供了可选的 partPose 就改用它（docs/LOG.md「人偶 → 破坏」）。
import type { Ctx, V3 } from '../core/contracts';
import { groundY } from '../city';
import { EV, FRAGS, PARTS, type Link, type Recipe, type Spot } from './types';

const N = PARTS + FRAGS, REST = -1, HIDDEN = -2, SINGLE = 1 << 20;
interface View { insts: { base: number; main: number; pose: Float64Array; nParts: number }[]; owner: Int32Array; now: Float64Array; loc: Float64Array; partPose(p: number, o: Float64Array): void }
const view = () => (window as unknown as { __destr?: { view?: View } }).__destr?.view;
export interface Placed { spot: Spot; recipe: Recipe; /** 实际落脚点 */ at: V3; scale: number }
export interface LinkX extends Link { readonly at: Placed[]; /** 给推人、风用：某一件现在的中心 */ centre(d: number, k: number, out: Float64Array): boolean; /** 整体现在的竖直程度 1 = 立着 */ upright(d: number): number; stats(): Record<string, number> }

export async function createLink(ctx: Ctx, recipes: Recipe[], spots: Spot[]): Promise<LinkX> {
  const at: Placed[] = [], ids: number[] = [], cls = (r: Recipe) => r.pose[0];
  for (const s of spots) { // 指定的配方还没做出来，就按姿势大类找一个，按种子错开
    let r = recipes.find(q => q.id === s.r); if (!r) { const L = recipes.filter(q => cls(q) === (s.pose ?? 'S')[0] && !(s.zone === 'window' && q.clear)); if (!L.length) continue; r = L[Math.floor(s.seed * 9973) % L.length]; }
    const y = s.on === 'ground' ? groundY(s.p[0], s.p[2]) : s.p[1]; at.push({ spot: s, recipe: r, at: [s.p[0], y, s.p[2]], scale: 0.975 + 0.05 * ((s.seed * 57.31) % 1) });
  }
  ids.push(...await Promise.all(at.map(q => ctx.destruction.spawn(`../mannequin/${q.recipe.proxy}`, q.at, q.spot.yaw))));
  const n = at.length, V = view()!, base = Int32Array.from(ids, i => V.insts[i].base), /** 每个人偶 16 件各是 base 往后第几块，没有就 -1 */ off = new Int32Array(n * N).fill(-1), inv = new Float64Array(n * N * 4), mass = new Float32Array(n * N);
  at.forEach((q, d) => {
    const R = q.recipe; R.parts.forEach((p, i) => { off[d * N + p.i] = i; });
    // 碎块在 view 里接在所有整件后面，按件的次序、块的次序排
    const nf = new Int32Array(PARTS); for (const f of R.frags) nf[f.of]++; const c0 = new Int32Array(PARTS); let c = R.parts.length; for (const p of R.parts) { c0[p.i] = c; c += nf[p.i]; } R.frags.forEach((f, j) => { if (j < FRAGS) off[d * N + PARTS + j] = c0[f.of] + f.k; });
    if (c !== V.insts[ids[d]].nParts) console.error(`人偶 ${R.id}：替身有 ${V.insts[ids[d]].nParts} 块，配方表说 ${c} 块，对不上`);
    // 件在资产里可以带自己的朝向，画面用的是人偶坐标，要除掉
    for (let k = 0; k < N; k++) { const o = off[d * N + k]; if (o < 0) continue; const i = (base[d] + o) * 7, L = V.loc, j = (d * N + k) * 4; inv[j] = -L[i + 3]; inv[j + 1] = -L[i + 4]; inv[j + 2] = -L[i + 5]; inv[j + 3] = L[i + 6]; mass[d * N + k] = k >= PARTS ? 0.9 : [2, 3.6, 1.6, 3.6, 0.9, 0.7, 0.7, 0.5, 0.5][k]; }
  });
  const main = Int32Array.from(at, (q, d) => off[d * N + 1] >= 0 ? off[d * N + 1] : 0), state = new Uint8Array(n), dirty = new Int32Array(n), W = new Float64Array(n * 7), raw = new Float64Array(n * N * 8).fill(NaN), own = new Int32Array(n * N).fill(-9), vel = new Float32Array(n * N * 3), wv = new Float32Array(n * 3), ev = new Float32Array(EV * 96), T = new Float64Array(8), fresh = new Uint8Array(n).fill(1); let nDirty = 0, nEv = 0, t0 = ctx.time.now, quiet = 3, busy = 0;
  for (let d = 0; d < n; d++) W.set(V.insts[ids[d]].pose, d * 7);
  const say = (kind: number, d: number, k: number, x: number, y: number, z: number, dv: number, m: number) => { if (nEv >= 96) return; const o = nEv++ * EV; ev[o] = kind; ev[o + 1] = d; ev[o + 2] = k; ev[o + 3] = x; ev[o + 4] = y; ev[o + 5] = z; ev[o + 6] = dv; ev[o + 7] = m; };
  /** 速度突变 = 碰着东西了：新速度和旧速度的差指向旧速度的反方向 */
  const bump = (d: number, k: number, v: Float32Array, i: number, dx: number, dy: number, dz: number, dt: number, x: number, y: number, z: number, m: number) => { const vx = dx / dt, vy = dy / dt, vz = dz / dt, ax = vx - v[i], ay = vy - v[i + 1], az = vz - v[i + 2], a = Math.sqrt(ax * ax + ay * ay + az * az); if (a > 0.9 && ax * v[i] + ay * v[i + 1] + az * v[i + 2] < 0) say(0, d, k, x, y, z, a, m); v[i] = vx; v[i + 1] = vy; v[i + 2] = vz; };
  const L: LinkX = {
    count: n, at, recipe: d => at[d].recipe, spot: d => at[d].spot, dirty, get nDirty() { return nDirty; }, state, ev, get nEv() { return nEv; },
    sync() {
      const v = view()!, O = v.owner, A = v.now, dt = ctx.time.now - t0, talk = !ctx.time.rewinding && dt > 1e-4 && dt < 0.2 && quiet <= 0; t0 = ctx.time.now; if (ctx.time.rewinding || dt < 0) quiet = 3; else quiet--; nDirty = nEv = busy = 0;
      for (let d = 0; d < n; d++) {
        const b = base[d], o0 = O[b + main[d]], q = d * N; let same = o0 !== HIDDEN, moved = fresh[d] === 1, seams = false;
        for (let k = 0; k < N; k++) { const f = off[q + k]; if (f < 0) continue; const o = O[b + f]; if (k < PARTS ? o !== o0 : o !== HIDDEN) same = false; if (o !== own[q + k]) { seams = moved = true; if (talk && own[q + k] !== -9) { const was = own[q + k]; if (k < PARTS && o === HIDDEN) say(2, d, k, W[d * 7], W[d * 7 + 1], W[d * 7 + 2], 6, mass[q + k]); else if (k < PARTS && was !== HIDDEN && o !== o0) { v.partPose(b + f, T); say(1, d, k, T[0], T[1], T[2], 2, mass[q + k]); } } own[q + k] = o; } }
        fresh[d] = 0;
        if (same) { // 还连着：整体一个位姿，体的坐标就是资产的坐标
          const w = d * 7, P = o0 === REST ? v.insts[ids[d]].pose : A, j = o0 === REST ? 0 : o0 * 8, x = P[j], y = P[j + 1], z = P[j + 2]; if (!moved && x === W[w] && y === W[w + 1] && z === W[w + 2] && P[j + 3] === W[w + 3] && P[j + 4] === W[w + 4] && P[j + 5] === W[w + 5] && P[j + 6] === W[w + 6]) { if (wv[d * 3] !== 0 || wv[d * 3 + 1] !== 0 || wv[d * 3 + 2] !== 0) wv[d * 3] = wv[d * 3 + 1] = wv[d * 3 + 2] = 0; continue; }
          if (talk && !seams) { const qx = P[j + 3], qy = P[j + 4], qz = P[j + 5], qw = P[j + 6], ox = 2 * (qx * qy - qw * qz), oy = 1 - 2 * (qx * qx + qz * qz), oz = 2 * (qy * qz + qw * qx), a = W[w + 3], c = W[w + 4], e = W[w + 5], g = W[w + 6], px = 2 * (a * c - g * e), py = 1 - 2 * (a * a + e * e), pz = 2 * (c * e + g * a); /* 一米高处那一点的速度，倒地时它最快 */ bump(d, -1, wv, d * 3, x + ox - W[w] - px, y + oy - W[w + 1] - py, z + oz - W[w + 2] - pz, dt, x + ox, y + oy, z + oz, 13); }
          for (let k = 0; k < 7; k++) W[w + k] = P[j + k]; busy++; const p = v.insts[ids[d]].pose, turn = Math.abs(W[w + 3] * p[3] + W[w + 4] * p[4] + W[w + 5] * p[5] + W[w + 6] * p[6]); state[d] = Math.abs(x - p[0]) + Math.abs(y - p[1]) + Math.abs(z - p[2]) < 4e-4 && turn > 0.9999999 ? 0 : 1; dirty[nDirty++] = d; continue;
        }
        state[d] = 2; for (let k = 0; k < N; k++) {
          const f = off[q + k]; if (f < 0) continue; const o = O[b + f], r = (q + k) * 8; if (o === HIDDEN) continue; if (o === REST) { continue; } const j = (o & ~SINGLE) * 8; let diff = false; for (let c = 0; c < 8; c++) if (raw[r + c] !== A[j + c]) { diff = true; break; } if (!diff) { const i = (q + k) * 3; vel[i] = vel[i + 1] = vel[i + 2] = 0; continue; }
          if (talk && o & SINGLE && !seams && raw[r] === raw[r]) bump(d, k, vel, (q + k) * 3, A[j] - raw[r], A[j + 1] - raw[r + 1], A[j + 2] - raw[r + 2], dt, A[j], A[j + 1], A[j + 2], mass[q + k]); for (let c = 0; c < 8; c++) raw[r + c] = A[j + c]; moved = true;
        } if (moved) { busy++; dirty[nDirty++] = d; }
      }
    },
    whole(d, out) { const w = d * 7; for (let k = 0; k < 7; k++) out[k] = W[w + k]; },
    part(d, k, out) {
      const f = off[d * N + k]; if (f < 0) return false; const v = view()!, p = base[d] + f, o = v.owner[p]; if (o === HIDDEN) return false; v.partPose(p, T); const i = (d * N + k) * 4, ax = T[3], ay = T[4], az = T[5], aw = T[6], bx = inv[i], by = inv[i + 1], bz = inv[i + 2], bw = inv[i + 3]; out[0] = T[0]; out[1] = T[1]; out[2] = T[2];
      out[3] = aw * bx + ax * bw + ay * bz - az * by; out[4] = aw * by - ax * bz + ay * bw + az * bx; out[5] = aw * bz + ax * by - ay * bx + az * bw; out[6] = aw * bw - ax * bx - ay * by - az * bz; out[7] = o >= 0 && o & SINGLE ? v.now[(o & ~SINGLE) * 8 + 7] : 1; return out[7] > 0.01;
    },
    centre(d, k, out) { const f = off[d * N + k]; if (f < 0) return false; const v = view()!, p = base[d] + f; if (v.owner[p] === HIDDEN) return false; v.partPose(p, out); return true; },
    upright(d) { const w = d * 7; return 1 - 2 * (W[w + 3] ** 2 + W[w + 5] ** 2); },
    stats() { let s1 = 0, s2 = 0; for (let d = 0; d < n; d++) if (state[d] === 1) s1++; else if (state[d] === 2) s2++; return { count: n, moved: s1, split: s2, busy }; },
  }; return L;
}
