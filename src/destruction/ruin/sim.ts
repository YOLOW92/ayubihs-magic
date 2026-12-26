// 楼层破坏在物理线程里的那一半：钢筋吊着断板、大块摔狠了再碎一次、塌之前掉渣、块度统计。都挂在 State 上（state.ts 的 ruin 字段），破坏模块只在几处各调一行。
// 倒流：新体、归属都走 State 自己的日志；钢筋按 born、cut 两个时刻求在不在，倒回去自动复原。
import type RAPIER from '@dimforge/rapier3d-simd-compat';
import { HIDDEN, K, M, REST } from '../defs';
import { ACTIVE, FROZEN, GONE, INTACT, type State } from '../sim/state';
import { breakPiece } from '../sim/damage';
import { dust, fracture, impact, spark } from '../sim/events';
import { mulberry, qrot, qrotInv } from '../sim/math';
import { census, type Census } from './census';
import { every, omen } from './omen';
import { BAR, pull, tie } from './tether';

/** 同时最多几处钢筋，满了先断最老的 */ const MOST = 40;
/** 碎第二次的真刚体：一共备这么多，同时活着的不超过 */ const SHATTER = 250;
/** 备用小块的资产名（ruin/bits.ts 摆在地底下，平时看不见） */ export const POOL = 'ruin_bits';
interface Rope { /** 编号，画面按它认 */ id: number; /** 断下来的块、它的体、体的出生时刻（体号会重用） */ c: number; b: number; age: number; /** 拴在谁身上、那时它归谁 */ h: number; ho: number; /** 拴点：块那头按体坐标；站着那头，原位的按世界坐标，在动体里的按那个体的坐标 */ a: number[]; w: number[]; L: number; bars: number; born: number; life: number; cut: number; j: RAPIER.ImpulseJoint | null; rb: RAPIER.RigidBody | null }
const P = new Float64Array(7), A = new Float64Array(3), W = new Float64Array(3), V = new Float64Array(3), U = new Float64Array(3), C6 = new Float64Array(6), H6 = new Float64Array(6), S6 = new Float64Array(6);

export class RuinSim {
  ropes: Rope[] = []; private cand: number[] = []; /** 整片吊顶掉下来：二十平方米一整张不会完好地落地，离开原位就散 */ private sheets: number[] = []; private next = 1; private world: RAPIER.World | null = null; private post: RAPIER.RigidBody | null = null; /** 名单变了，下个快照带上 */ private news = true; private sent = -1;
  private pool: number[] = []; private at = 0; /** 每根柱子上次掉渣的时刻 */ private said = new Map<number, number>(); /** 这一局碎过几回 */ broke = 0;
  /** 自己的一串随机数：不动物理原来那串，开关这一套时别的都照旧 */ private rand = mulberry(4177);
  constructor(private s: State) {}
  /** 重来 */ clear() { this.ropes.length = this.cand.length = this.sheets.length = 0; this.world = this.post = null; this.said.clear(); this.edge.clear(); this.news = true; this.broke = 0; this.rand = mulberry(4177); }

  // ---------- 钢筋 ----------
  /** 一块刚离开还站着（或还连着）的一片：记下来，等这一步的伤害都算完再看拴不拴得住 */
  left(c: number, b: number, from: number) { const s = this.s, k = s.kind[c]; if (k === K.prop && s.mat[c] === M.concrete && s.chunkN[c] > 1 && s.half[c * 3] * s.half[c * 3 + 2] > 1) { this.sheets.push(c, b); return; } if (s.mat[c] > M.tile || (k !== K.slab && k !== K.wall && k !== K.beam && k !== K.stair) || s.mass[c] < 60 || s.mass[c] > 3000 || (from >= 0 && s.falling[from])) return; if (this.cand.length < 600) this.cand.push(c, b); }
  private box(p: number, o: Float64Array) { const s = this.s; for (let k = 0; k < 3; k++) { o[k] = s.loc[p * 7 + k]; o[k + 3] = s.lbox[p * 3 + k]; } }
  /** 挨着 c 的、还连着的混凝土：同一件剩下的断茬，或相邻的整件 */
  private holder(c: number) {
    const s = this.s, p = s.parent[c] >= 0 ? s.parent[c] : c, b = s.blds[s.bldOf[c]], i = p - b.base; this.box(c, C6); let best = -1, bw = 0.3; const own = s.owner[c];
    const look = (q: number) => { if (q === c || s.mat[q] > M.tile || s.owner[q] === HIDDEN || s.owner[q] === own || (s.owner[q] >= 0 && (s.parts[s.owner[q]].length < 3 || s.lump[s.owner[q]]))) return; this.box(q, H6); let w = 0, gap = -1e9; for (let k = 0; k < 3; k++) { const g = Math.abs(C6[k] - H6[k]) - C6[k + 3] - H6[k + 3]; if (g > gap) gap = g; w = Math.max(w, -g); } if (gap < 0.05 && w > bw) { bw = w; best = q; } };
    if (s.parent[c] >= 0) for (let q = s.chunk0[p]; q < s.chunk0[p] + s.chunkN[p]; q++) if (s.attach[q] >= 0) look(q);
    for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) { const q = b.base + b.adjTo[a], k = s.kind[q]; if (k !== K.slab && k !== K.beam && k !== K.wall && k !== K.column && k !== K.core) continue; if (s.st[q] === INTACT) look(q); else if (s.st[q] !== GONE) for (let z = s.chunk0[q]; z < s.chunk0[q] + s.chunkN[q]; z++) if (s.attach[z] >= 0) look(z); }
    return best;
  }
  private bind() {
    const s = this.s, L = this.cand; if (!L.length) return; let made = 0; for (let i = 0; i < L.length; i += 2) {
      const c = L[i], b = L[i + 1]; if (made > 7 || s.owner[c] !== b || !s.alive[b] || s.fade[b] < Infinity || this.rand() > 0.6) continue; const j = b * 3, sp = Math.hypot(s.lv[j], s.lv[j + 1], s.lv[j + 2]); if (sp > 9) continue; const h = this.holder(c); if (h < 0) continue;
      this.box(c, C6); this.box(h, H6); const T = tie(C6, H6, s.mass[c], this.rand); if (!T || (sp > 0.5 && pull(s.mass[c], sp, T.at.length) > BAR * T.bars * 1.3)) continue;
      const ho = s.owner[h], bl = s.blds[s.bldOf[c]]; for (const q of T.at) { // 件坐标 → 世界（断下来的一刻，两边都还在原来的地方）
        const fr = ho >= 0 ? s.pose : bl.pose, fi = ho >= 0 ? ho * 7 : 0; qrot(W, 0, fr, fi + 3, q[0], q[1], q[2]); for (let k = 0; k < 3; k++) W[k] += fr[fi + k]; qrotInv(A, 0, s.pose, b * 7 + 3, W[0] - s.pose[b * 7], W[1] - s.pose[b * 7 + 1], W[2] - s.pose[b * 7 + 2]);
        if (this.live().length >= MOST) this.snap(this.live()[0], false); this.ropes.push({ id: this.next++, c, b, age: s.born[b], h, ho, a: [A[0], A[1], A[2]], w: ho >= 0 ? q.slice() : [W[0], W[1], W[2]], L: T.L, bars: T.bars, born: s.t, life: s.t + T.life, cut: Infinity, j: null, rb: null }); } made++; this.news = true;
    } L.length = 0;
  }
  private live() { return this.ropes.filter(r => r.cut === Infinity); }
  private drop(r: Rope) { if (r.j && this.world === this.s.world) { try { if (r.rb && r.rb === this.s.rb[r.b] && r.j.isValid()) this.world.removeImpulseJoint(r.j, true); else this.world.impulseJoints.unmap(r.j.handle); } catch { /* 体已经拆了，约束跟着没了 */ } } r.j = null; r.rb = null; }
  /** 断：绷断的有火星和一声响 */
  private snap(r: Rope, loud: boolean) { const s = this.s; if (r.cut < Infinity) return; r.cut = s.t; this.drop(r); this.news = true; if (s.alive[r.b] && s.bst[r.b] === FROZEN) s.setBst(r.b, ACTIVE); if (loud && this.foot(r)) { spark(s, W[0], W[1], W[2], 0, -1, 0, 5); impact(s, W[0], W[1], W[2], 0, 1, 0, 9000, M.steel); } }
  /** 站着那头的世界位置写进 W；那头已经不在了返回 false */
  private foot(r: Rope) { const s = this.s; if (r.ho < 0) { W[0] = r.w[0]; W[1] = r.w[1]; W[2] = r.w[2]; return true; } if (!s.alive[r.ho]) return false; qrot(W, 0, s.pose, r.ho * 7 + 3, r.w[0], r.w[1], r.w[2]); for (let k = 0; k < 3; k++) W[k] += s.pose[r.ho * 7 + k]; return true; }
  private head(r: Rope) { const s = this.s; qrot(A, 0, s.pose, r.b * 7 + 3, r.a[0], r.a[1], r.a[2]); for (let k = 0; k < 3; k++) A[k] += s.pose[r.b * 7 + k]; }
  /** 每步，刚体同步之后、解算之前：该断的断，该有约束的建上 */
  step() {
    const s = this.s; for (let i = 0; i < this.sheets.length; i += 2) if (s.owner[this.sheets[i]] === this.sheets[i + 1] && s.st[this.sheets[i]] === INTACT) breakPiece(s, this.sheets[i], {}); this.sheets.length = 0; this.bind(); if (!this.ropes.length) return; if (this.world !== s.world) { this.world = s.world; this.post = null; for (const r of this.ropes) { r.j = null; r.rb = null; } }
    for (const r of this.ropes) {
      if (r.cut < Infinity) continue; if (!s.alive[r.b] || s.born[r.b] !== r.age || s.owner[r.c] !== r.b || s.owner[r.h] !== r.ho || s.fade[r.b] < Infinity || !this.foot(r)) { this.snap(r, false); continue; } if (s.t > r.life) { this.snap(r, true); continue; }
      if (s.bst[r.b] !== ACTIVE || !s.rb[r.b]) { this.drop(r); continue; }
      // 绷直那一下的力：拴点往外跑的速度，加上自己的重量
      this.head(r); const dx = A[0] - W[0], dy = A[1] - W[1], dz = A[2] - W[2], d = Math.hypot(dx, dy, dz) || 1e-6; s.velAt(r.b, A[0], A[1], A[2], V); if (r.ho >= 0) { s.velAt(r.ho, W[0], W[1], W[2], U); for (let k = 0; k < 3; k++) V[k] -= U[k]; } const v = (V[0] * dx + V[1] * dy + V[2] * dz) / d; if (d > r.L * 0.97 && d + v * s.h > r.L && pull(s.bmass[r.b], v, 2) > BAR * r.bars) { this.snap(r, true); continue; } if (d > r.L + 0.6) { this.snap(r, true); continue; }
      const far = r.ho >= 0 ? s.rb[r.ho] : (this.post ??= s.world.createRigidBody(s.R.RigidBodyDesc.fixed())); if (!far) { this.drop(r); continue; } if (r.j && r.rb === s.rb[r.b] && r.j.isValid() /* 拴着的那头重建过刚体，约束就跟着没了，要补 */) continue; this.drop(r); r.rb = s.rb[r.b]; r.j = s.world.createImpulseJoint(s.R.JointData.rope(r.L, { x: r.w[0], y: r.w[1], z: r.w[2] }, { x: r.a[0], y: r.a[1], z: r.a[2] }), far, r.rb!, true);
    }
    if (s.eps === 0 && this.ropes.length > 200) this.ropes = this.ropes.filter(r => r.cut > s.t - 70);
  }
  /** 吊着的算有依托，可以停 */
  hung(b: number) { for (const r of this.ropes) if (r.b === b && r.cut === Infinity) { this.head(r); if (this.foot(r) && Math.hypot(A[0] - W[0], A[1] - W[1], A[2] - W[2]) > r.L * 0.9) return true; } return false; }
  /** 倒流松手：之后的作废，断了又没断的接回去 */
  release() { const s = this.s; this.cand.length = this.sheets.length = 0; for (const r of this.ropes) { this.drop(r); if (r.cut > s.t) r.cut = Infinity; } this.ropes = this.ropes.filter(r => r.born <= s.t); for (const [p, t] of this.said) if (t > s.t) this.said.delete(p); this.news = true; }
  /** 发给画面的名单，每根 12 个数：编号、块号、拴在哪块上（原位的给 -1）、块坐标里的拴点 3、另一头 3（原位给世界坐标，动体给块坐标）、长、根数、什么时候开始。没变就不发 */
  out(rew: boolean): number[] | undefined {
    const s = this.s; let n = 0; for (const r of this.ropes) if (r.born <= s.t && r.cut > s.t) n++; if (!this.news && !(rew && n !== this.sent)) return undefined; this.news = false; this.sent = n; const o: number[] = [];
    for (const r of this.ropes) if (r.born <= s.t && r.cut > s.t) { const e = (p: number, body: number, q: number[]) => { if (s.single[body]) return q; qrotInv(U, 0, s.loc, p * 7 + 3, q[0] - s.loc[p * 7], q[1] - s.loc[p * 7 + 1], q[2] - s.loc[p * 7 + 2]); return [U[0], U[1], U[2]]; }; o.push(r.id, r.c, r.ho < 0 ? -1 : r.h, ...e(r.c, r.b, r.a), ...(r.ho < 0 ? r.w : e(r.h, r.ho, r.w)), r.L, r.bars, r.born); } return o;
  }

  // ---------- 摔碎第二次 ----------
  /** 备用小块摆好了：它们是地底下几个壳子的碎块，平时没有归属 */
  stock() { const s = this.s; this.pool.length = 0; for (const b of s.blds) if (b?.name === POOL) for (let p = b.base; p < b.base + b.nP; p++) for (let c = s.chunk0[p]; c < s.chunk0[p] + s.chunkN[p]; c++) this.pool.push(c); }
  private alive() { let n = 0; for (const c of this.pool) if (this.s.owner[c] !== HIDDEN) n++; return n; }
  private take(want: number) { const s = this.s, n = this.pool.length; let bc = -1, bd = 1e9; for (let i = 0; i < 40 && n; i++) { const c = this.pool[(this.at = (this.at + 7) % n)]; if (s.owner[c] !== HIDDEN) continue; const d = Math.abs(Math.cbrt(s.mass[c]) - Math.cbrt(want)); if (d < bd) { bd = d; bc = c; } } return bc; }
  /** 碎块以 6 米每秒以上摔到什么上头：换成三到五块更小的真刚体，剩下的成细料。只在镜头近处、物理有余力时。返回 true = 已经处理掉 */
  shatter(p: number, b: number, dv: number) {
    const s = this.s; if (!this.pool.length || s.parent[p] < 0 || s.mat[p] > M.brick || s.lump[b] || s.parts[b].length !== 1 || s.mass[p] < 45 || dv < 6 * Math.sqrt(s.brittle[p]) || s.t - s.born[b] < 0.12 || this.pool.includes(p)) return false;
    s.partPose(p, P); if (Math.hypot(P[0] - s.eye[0], P[1] - s.eye[1], P[2] - s.eye[2]) > 45 || this.rand() > 0.25 + 0.75 * s.spare() || s.act.length > s.budget * 0.9 || this.alive() > SHATTER - 5) return false;
    const m = s.mass[p], n = m < 110 ? 3 : m < 300 ? 4 : 5, i = p * 3, hx = s.half[i], hy = s.half[i + 1], hz = s.half[i + 2]; if (s.slots() < n + 2) return false; const own = b, vel = [s.lv[b * 3], s.lv[b * 3 + 1], s.lv[b * 3 + 2]]; let used = 0; const pose = P.slice(), ax = hx > hz ? 0 : 1; s.touchBody(own);
    const L: number[] = []; for (let k = 0; k < n; k++) { const c = this.take(m * (0.10 + 0.17 * this.rand())); if (c < 0) break; if (used + s.mass[c] > m * 0.85) break; L.push(c);
      const u = ((k + 0.5) / n * 2 - 1) * 0.72, v = (k % 2 ? 0.35 : -0.35) * (0.6 + 0.6 * this.rand()); S6[0] = ax === 0 ? u * hx : v * hx; S6[1] = (this.rand() - 0.5) * 0.6 * hy; S6[2] = ax === 0 ? v * hz : u * hz; qrot(U, 0, pose, 3, S6[0], S6[1], S6[2]); const q = new Float64Array(7); for (let a = 0; a < 3; a++) q[a] = pose[a] + U[a]; const e = this.rand() * 6.283, w = this.rand() * 6.283, z = Math.sqrt(1 - this.rand()), y = Math.sqrt(1 - z * z); q[3] = y * Math.sin(e); q[4] = y * Math.cos(e); q[5] = z * Math.sin(w); q[6] = z * Math.cos(w);
      const o = 0.9 + 1.5 * this.rand(), l = Math.hypot(U[0], U[2]) || 1, nb = s.newBody(s.bldOf[c], true, q, 0, [vel[0] * 0.55 + U[0] / l * o, Math.max(-1, vel[1] * 0.2) + 0.7 * this.rand(), vel[2] * 0.55 + U[2] / l * o, (this.rand() - 0.5) * 7, (this.rand() - 0.5) * 7, (this.rand() - 0.5) * 7]); if (nb < 0) { L.pop(); break; } s.setOwner(c, nb); used += s.mass[c]; }
    if (L.length < 2) return L.length > 0; // 没凑够小块：原来那块照旧
    s.disturbPart(p); s.setAttach(p, -1); s.setOwner(p, HIDDEN); s.drop(P[0], P[1], P[2], m - used, m - used, 0.9 + 0.5 * this.rand()); fracture(s, P[0], P[1], P[2], Math.cbrt(8 * hx * hy * hz), s.mat[p], vel, L.length + 2); dust(s, P[0], P[1], P[2], 0.5 + Math.cbrt(m) * 0.1, 0.5, 0, 0.5, 0); this.broke++; return true;
  }

  // ---------- 前兆 ----------
  /** 柱子超载时每步都来问：到点了就掉一次渣。over 0..1 */
  warn(p: number, over: number) {
    const s = this.s, t0 = this.said.get(p) ?? -9; if (s.t - t0 < every(over)) return; this.said.set(p, s.t); const o = omen(over, this.rand), b = s.blds[s.bldOf[p]], i = p * 7, top = s.loc[i + 1] + s.half[p * 3 + 1] - 0.55;
    for (const d of o.dust) { qrot(U, 0, b.pose, 3, s.loc[i] + d.x, top, s.loc[i + 2] + d.z); dust(s, U[0] + b.pose[0], U[1] + b.pose[1], U[2] + b.pose[2], 0.22 + 0.2 * over, d.d, 0, -2.2, 0); }
    for (const d of o.bits) { qrot(U, 0, b.pose, 3, s.loc[i] + d.x, top, s.loc[i + 2] + d.z); fracture(s, U[0] + b.pose[0], U[1] + b.pose[1], U[2] + b.pose[2], d.size, M.concrete, [0, -0.6, 0], d.n); } s.partPose(p, P); impact(s, P[0], P[1], P[2], 0, 1, 0, o.crack, s.mat[p]);
  }
  /** 一层要歪过去之前先撑一小会儿：剩下的柱子一起被压，掉渣、裂、保护层崩掉，到时候才真倒。返回 true = 倒吧。一根柱子都不剩就不等 */
  private edge = new Map<number, [number, number]>();
  brink(b: { id: number; hot: number }, cols: number[], floor: number, alive: number) {
    const s = this.s; if (!alive) return true; const k = b.id * 256 + floor; let e = this.edge.get(k); if (!e || e[0] > s.t || s.t - e[0] > 3) this.edge.set(k, e = [s.t, 0.32 + 0.22 * this.rand()]); const u = (s.t - e[0]) / e[1]; b.hot = Math.max(b.hot, s.t + 0.5); if (u >= 1) { this.edge.delete(k); return true; }
    for (const p of cols) if (s.owner[p] === REST && s.st[p] === INTACT) { if (s.over[p] < 0.97 * u) s.setOver(p, 0.97 * u); this.warn(p, u); } return false;
  }
  // ---------- 统计 ----------
  census(near?: { x: number; z: number; r: number }): Census {
    const s = this.s, L: { size: number; kg: number }[] = []; for (let b = 0; b < s.nb; b++) { if (!s.alive[b] || s.fade[b] < Infinity || !s.parts[b].length || s.blds[s.bbld[b]]?.car) continue; s.worldCom(b, A); if (near && Math.hypot(A[0] - near.x, A[2] - near.z) > near.r) continue; let kg = 0, vol = 0; for (const p of s.parts[b]) { if (s.mat[p] > M.brick || s.st[p] !== INTACT) continue; const i = p * 3, h = s.half; kg += s.mass[p]; vol += 8 * h[i] * h[i + 1] * h[i + 2]; } if (kg > 0) { /* 板按板面大小算，不按体积：一块 1.5 米见方的板是大块 */ let big = 0; for (const p of s.parts[b]) { const h = [s.half[p * 3], s.half[p * 3 + 1], s.half[p * 3 + 2]].sort((x, y) => y - x); big = Math.max(big, 2 * Math.sqrt(h[0] * h[1])); } L.push({ size: Math.max(big, Math.cbrt(vol)), kg }); } }
    return census(L, s.fineKg);
  }
  stats() { let n = 0; for (const r of this.ropes) if (r.cut === Infinity) n++; return { ropes: n, bits: this.pool.length ? this.alive() : 0, broke: this.broke }; }
}
export { REST };
