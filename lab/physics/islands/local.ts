// 一个世界：一份独立的 Rapier，只装自己那一片的东西。
//   自己的动体：归我算，算完写回总表。
//   第一圈：挨着我的、归别人算的动体。我也当真动体算一遍（质量、摩擦、受力都是真的），这样跨界的一推一挡两边都有真反作用；算完扔掉，下一步按作者的结果重放。
//   第二圈：挨着第一圈的。按它眼下的速度匀速走、推不动，只负责托住第一圈，不然第一圈底下是空的、会往下陷。
//   不动的：地面、挡体、楼、停稳的碎块，附近有动静才放进来。
import type RAPIER from '@dimforge/rapier3d-simd-compat';
import { quick } from './unmap';
import { C, E, F, LOG, NB, NS, NST, REP, TOUCH, type Tables, apart, boxOf, meet, slack } from './tables';
const OWN = 1, DYN = 2, KIN = 3, FIX = 4, KEEP = 4, HOLD = 60, GRID = 4096, M = 64;
const X = { x: 0, y: 0, z: 0 }, Q = { x: 0, y: 0, z: 0, w: 1 }, O = { x: 0, y: 0, z: 0 }, ID = { x: 0, y: 0, z: 0, w: 1 }, now = () => performance.now();
/** 平面格子，装包围盒，问有没有谁和我相碰 */
class Grid { head = new Int32Array(GRID); next = new Int32Array(1 << 16); item = new Int32Array(1 << 16); n = 1; lo = new Float32Array(3); hi = new Float32Array(3);
  clear() { this.head.fill(0); this.n = 1; this.lo.fill(1e9); this.hi.fill(-1e9); }
  add(B: Float32Array, q: number, s: number) { const lo = this.lo, hi = this.hi; for (let k = 0; k < 3; k++) { if (B[q + k] < lo[k]) lo[k] = B[q + k]; if (B[q + 3 + k] > hi[k]) hi[k] = B[q + 3 + k]; } const x0 = Math.floor(B[q]), x1 = Math.floor(B[q + 3]), z0 = Math.floor(B[q + 2]), z1 = Math.floor(B[q + 5]); for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { if (this.n >= this.item.length) return; const k = (Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) & (GRID - 1); this.item[this.n] = s; this.next[this.n] = this.head[k]; this.head[k] = this.n++; } }
  hit(T: Tables, o: number, s: number): boolean { const B = T.box, q = (o + s) * 6, lo = this.lo, hi = this.hi; const ax = B[q], ay = B[q + 1], az = B[q + 2], bx = B[q + 3], by = B[q + 4], bz = B[q + 5]; if (ax > hi[0] || bx < lo[0] || ay > hi[1] || by < lo[1] || az > hi[2] || bz < lo[2]) return false; const g = T.sGroups[s], x0 = Math.floor(ax), x1 = Math.floor(bx), z0 = Math.floor(az), z1 = Math.floor(bz);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) for (let e = this.head[(Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) & (GRID - 1)]; e; e = this.next[e]) { const t = this.item[e], p = (o + t) * 6; if (B[p] <= bx && B[p + 3] >= ax && B[p + 1] <= by && B[p + 4] >= ay && B[p + 2] <= bz && B[p + 5] >= az && meet(g, T.sGroups[t]) && !apart(T.obb, (o + s) * 16, (o + t) * 16)) return true; } return false; }
}
export interface Opt { freq: number; iters: number; ring: number; timers: number; clean: number }
export class Local {
  w!: RAPIER.World; q!: RAPIER.EventQueue; rb: (RAPIER.RigidBody | null)[] = new Array(NB).fill(null); co: (RAPIER.Collider | null)[] = new Array(NS).fill(null); of = new Map<number, number>();
  mode = new Uint8Array(NB); private l1 = new Int32Array(NB); private l2 = new Int32Array(NB); private mine = new Int32Array(NB); private here = new Int32Array(NB); private nh = 0; private at = new Int32Array(NB).fill(-1); private own = new Int32Array(NB); private no = 0; private r1 = new Int32Array(NB); private stamp = new Int32Array(NB);
  private cursor = 0; private n = 0; private made = 0; /** 不动的：体和直接挂在世界上的形状 */ private fb: number[] = []; private inB = new Uint8Array(NB); private fs: number[] = []; private inS = new Uint8Array(NS); private seen = new Int32Array(NS); private seenB = new Int32Array(NB); private newS: number[] = []; private newB: number[] = []; private slice = 0; /** 停稳以后还记着一堆“谁挨着谁”的体，等着清 */ private rest: number[] = []; private inR = new Uint8Array(NB); cleaned = 0;
  private g1 = new Grid(); private g2 = new Grid(); private lo = new Float32Array(M * M); private hi = new Float32Array(M * M);
  constructor(private R: typeof RAPIER, private T: Tables, private id: number, private o: Opt) { this.open(); }
  private open() { const w = this.w = quick(new this.R.World({ x: 0, y: -9.81, z: 0 })), p = w.integrationParameters; p.contact_natural_frequency = this.o.freq; p.maxCcdSubsteps = 1; if (this.o.timers) w.physicsPipeline.raw.set_profiler_enabled(true); if (this.o.iters) p.numSolverIterations = this.o.iters; this.q = new this.R.EventQueue(true); }
  reset() { this.w.free(); this.q.free(); this.rb.fill(null); this.co.fill(null); this.of.clear(); for (const a of [this.mode, this.l1, this.l2, this.mine, this.stamp, this.inB, this.inS, this.seen, this.seenB]) a.fill(0); this.at.fill(-1); this.nh = this.no = this.n = this.ticks = 0; this.k0 = -1; this.sAt = this.passes = this.cleaned = 0; this.lo.fill(1e9); this.hi.fill(-1e9); this.cursor = 0; this.fb.length = this.fs.length = 0; this.newS.length = this.newB.length = this.rest.length = 0; this.inR.fill(0); this.open(); }
  // ---------- 建和删 ----------
  private enter(b: number) { if (this.at[b] < 0) { this.at[b] = this.nh; this.here[this.nh++] = b; } }
  private leave(b: number) { const i = this.at[b]; if (i < 0) return; const l = this.here[--this.nh]; this.here[i] = l; this.at[l] = i; this.at[b] = -1; }
  private kind(m: number) { const K = this.R.RigidBodyType; return m === FIX ? K.Fixed : m === KIN ? K.KinematicVelocityBased : K.Dynamic; }
  private make(b: number, m: number, buf: number) {
    const T = this.T, D = this.R.RigidBodyDesc, i = (buf * NB + b) * 7, j = (buf * NB + b) * 6, P = T.pose, V = T.vel, d = (m === FIX ? D.fixed() : m === KIN ? D.kinematicVelocityBased() : D.dynamic()).setTranslation(P[i], P[i + 1], P[i + 2]).setRotation({ x: P[i + 3], y: P[i + 4], z: P[i + 5], w: P[i + 6] }).setCanSleep(false).setLinearDamping(T.bDamp[b * 2]).setAngularDamping(T.bDamp[b * 2 + 1]);
    if (m !== FIX) d.setLinvel(V[j], V[j + 1], V[j + 2]).setAngvel({ x: V[j + 3], y: V[j + 4], z: V[j + 5] }); if (T.bCcd[b]) d.setCcdEnabled(true); this.rb[b] = this.w.createRigidBody(d); this.mode[b] = m; this.enter(b); this.made++; for (let s = T.bFirst[b]; s >= 0; s = T.sNext[s]) this.shape(s);
  }
  private shape(s: number) {
    if (this.co[s]) return; const T = this.T, D = this.R.ColliderDesc, f = T.sF, o = s * 16, k = T.sKind[s], b = T.sBody[s], p = T.pool, a = T.sOff[s], n = T.sCnt[s]; let c = k === 1 ? D.convexHull(p.slice(a, a + n * 3)) : k === 2 ? D.ball(f[o]) : null;
    if (k === 3) { const I = Array.from({ length: n }, (_, i) => a + i * 10); c = D.compound(I.map(i => new this.R.Cuboid(p[i + 7], p[i + 8], p[i + 9])), I.map(i => ({ x: p[i], y: p[i + 1], z: p[i + 2] })), I.map(i => ({ x: p[i + 3], y: p[i + 4], z: p[i + 5], w: p[i + 6] }))); } c ??= D.cuboid(f[o], f[o + 1], f[o + 2]);
    c.setTranslation(f[o + 3], f[o + 4], f[o + 5]).setRotation({ x: f[o + 6], y: f[o + 7], z: f[o + 8], w: f[o + 9] }).setFriction(f[o + F.FRICTION]).setRestitution(f[o + F.REST]).setCollisionGroups(T.sGroups[s]); const m = f[o + F.MASS]; if (m > 0) c.setMassProperties(m, O, { x: f[o + 11], y: f[o + 12], z: f[o + 13] }, ID); const r = T.sR[s]; if (r < Infinity) c.setActiveEvents(this.R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(r);
    const h = b < 0 ? this.w.createCollider(c) : this.w.createCollider(c, this.rb[b]!); this.co[s] = h; this.of.set(h.handle, s);
  }
  private drop(b: number) { const r = this.rb[b]; if (!r) return; for (let i = r.numColliders() - 1; i >= 0; i--) { const h = r.collider(i).handle, s = this.of.get(h); if (s !== undefined) { this.co[s] = null; this.of.delete(h); } } this.w.removeRigidBody(r); this.rb[b] = null; this.mode[b] = 0; this.leave(b); }
  private dropShape(s: number) { const c = this.co[s]; if (!c) return; this.of.delete(c.handle); this.w.removeCollider(c, false); this.co[s] = null; }
  private place(b: number, buf: number) { const P = this.T.pose, i = (buf * NB + b) * 7, r = this.rb[b]!; X.x = P[i]; X.y = P[i + 1]; X.z = P[i + 2]; r.setTranslation(X, false); Q.x = P[i + 3]; Q.y = P[i + 4]; Q.z = P[i + 5]; Q.w = P[i + 6]; r.setRotation(Q, false); }
  private push(b: number, buf: number) { const V = this.T.vel, i = (buf * NB + b) * 6, r = this.rb[b]!; X.x = V[i]; X.y = V[i + 1]; X.z = V[i + 2]; r.setLinvel(X, true); X.x = V[i + 3]; X.y = V[i + 4]; X.z = V[i + 5]; r.setAngvel(X, true); }
  // ---------- 一步 ----------
  /** 把日志追平。always：地面、大盒子这些到处都要的当场建 */
  catchUp(buf: number) {
    const T = this.T, end = T.ctl[C.LOG], L = T.log; for (; this.cursor !== end; this.cursor = (this.cursor + 2) & (LOG - 1)) { const e = L[this.cursor], i = L[this.cursor + 1];
      switch (e) {
        case E.DROPB: this.drop(i); break;
        case E.DROPS: this.dropShape(i); break;
        case E.NEWB: case E.TYPE: if (T.bType[i] === 2) { if (this.rb[i]) { this.rb[i]!.setBodyType(this.kind(FIX), false); this.mode[i] = FIX; this.seenB[i] = T.ctl[C.STEP]; if (this.o.clean === 2) { this.drop(i); this.newB.push(i); this.cleaned++; } else if (this.o.clean && !this.inR[i]) { this.inR[i] = 1; this.rest.push(i); } } else this.newB.push(i); if (!this.inB[i]) { this.inB[i] = 1; this.fb.push(i); } } break;
        case E.POSE: if (this.rb[i]) this.place(i, buf); if (T.bType[i] === 2 && !this.rb[i]) this.newB.push(i); break;
        case E.DAMP: if (this.rb[i]) { this.rb[i]!.setLinearDamping(T.bDamp[i * 2]); this.rb[i]!.setAngularDamping(T.bDamp[i * 2 + 1]); } break;
        case E.VEL: if (this.rb[i] && this.mode[i] === OWN) this.push(i, buf); break;
        case E.NEWS: { const b = T.sBody[i]; if (b === -1) { if (T.sKind[i] === 3 || T.sF[i * 16] > 50) this.shape(i); else { if (!this.inS[i]) { this.inS[i] = 1; this.fs.push(i); } this.newS.push(i); } } else if (b >= 0) { if (this.rb[b]) this.shape(i); else if (T.bType[b] === 2) this.newB.push(b); } break; }
        case E.GROUP: if (this.co[i]) this.co[i]!.setCollisionGroups(T.sGroups[i]); break;
      } }
  }
  /** 收工：没分到活了，动的和附近的都清掉，只留地面 */
  idle(buf: number) { this.catchUp(buf); while (this.nh) this.drop(this.here[0]); for (const s of this.fs) this.dropShape(s); this.no = 0; this.k0 = -1; }
  step(h: number) {
    const T = this.T, c = T.ctl, t0 = now(), buf = c[C.BUF], nxt = buf ^ 1, st = c[C.STEP]; this.made = 0; this.catchUp(buf); const t1 = now(); this.members(buf, st, c[C.ND]); const t2 = now(); this.statics(buf, st); if (st % 4 === 1) this.tidy(buf); const t3 = now();
    // 不是一直归我算的，全按作者上一步的结果重放
    let n1 = 0, n2 = 0, nf = 0; for (let k = 0; k < this.nh; k++) { const b = this.here[k], m = this.mode[b]; if (m === FIX) { nf++; continue; } if (m === OWN) { if (this.mine[b] !== st - 1) { this.place(b, buf); this.push(b, buf); } this.mine[b] = st; continue; } if (m === DYN) n1++; else n2++; this.place(b, buf); this.push(b, buf); }
    const t4 = now(), w = this.w; w.timestep = h; if (this.n++ % 24 === 0) w.step(this.q); else w.physicsPipeline.step(w.gravity as RAPIER.Vector3, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver, this.q); const t5 = now();
    this.write(nxt, h, st, c[C.WANT], c[C.WEIGH] === 1); const t6 = now(), S = T.stat, z = this.id * NST; S[z] = t1 - t0; S[z + 1] = t2 - t1; S[z + 2] = t3 - t2; S[z + 3] = t4 - t3; S[z + 4] = t5 - t4; S[z + 5] = t6 - t5; S[z + 6] = this.no; S[z + 7] = n1; S[z + 8] = n2; S[z + 9] = nf; S[z + 10] = this.made; S[z + 11] = t6 - t0; if (this.o.timers) { const r = w.physicsPipeline.raw; S[z + 12] = r.timing_user_changes(); S[z + 13] = r.timing_broad_phase(); S[z + 14] = r.timing_narrow_phase(); S[z + 15] = r.timing_solver(); S[z + 16] = r.timing_step(); } S[z + 17] = this.cleaned; S[z + 18] = this.rest.length; if (this.o.timers > 1 && st % 60 === 0 && this.no > 60) this.census(w.physicsPipeline.raw.timing_step()); S[z + 19] = this.passes; this.passes = 0;
  }
  /** 调试：这个世界里记着的接触对，按两头是什么分类：对数、真碰的、接触点 */
  private census(ms: number) { const T: Record<string, number[]> = {}, N = ['世', '主', '一', '二', '定'], m = (s: number) => { const b = this.T.sBody[s]; return b < 0 ? 0 : this.mode[b]; }; let shapes = 0; for (const [h, s] of this.of) { const c = this.w.getCollider(h); shapes++; this.w.contactPairsWith(c, o => { const t = this.of.get(o.handle)!; if (t < s) return; const a = m(s), b = m(t), k = N[Math.min(a, b)] + N[Math.max(a, b)], e = T[k] ??= [0, 0, 0]; e[0]++; let n = 0; this.w.contactPair(c, o, q => { n += q.numContacts(); }); if (n) e[1]++; e[2] += n; }); } console.log(`世界 ${this.id} 自己 ${this.no} 形状 ${shapes} 步 ${ms.toFixed(1)} 毫秒`, Object.entries(T).map(([k, v]) => k + ':' + v.join('/')).join(' ')); }
  private members(buf: number, st: number, nd: number) {
    const T = this.T, o = buf * NS, L = T.dl, me = this.id, g1 = this.g1, g2 = this.g2, B = T.box; g1.clear(); this.no = 0; const all = T.ctl[C.K] === 1;
    for (let i = 0; i < nd; i++) { const b = L[i]; if (T.bOwner[b] !== me) continue; this.own[this.no++] = b; this.stamp[b] = st; if (!all) for (let s = T.bFirst[b]; s >= 0; s = T.sNext[s]) g1.add(B, (o + s) * 6, s); if (this.mode[b] !== OWN) this.turn(b, OWN, buf); }
    if (!all && this.no && this.o.ring > 0) {
      g2.clear(); let n1 = 0; for (let i = 0; i < nd; i++) { const b = L[i]; if (this.stamp[b] === st) continue; for (let s = T.bFirst[b]; s >= 0; s = T.sNext[s]) if (g1.hit(T, o, s)) { this.r1[n1++] = b; this.stamp[b] = st; this.l1[b] = this.l2[b] = st; break; } }
      for (let i = 0; i < n1; i++) { const b = this.r1[i]; for (let s = T.bFirst[b]; s >= 0; s = T.sNext[s]) g2.add(B, (o + s) * 6, s); if (this.mode[b] !== DYN) this.turn(b, DYN, buf); }
      // ring 大于 2：第一圈往外再多当真算几层（试验用，越厚越准也越贵）
      let from = 0; for (let r = 2; r < this.o.ring && n1 > from; r++) { const to = n1; for (let i = 0; i < nd; i++) { const b = L[i]; if (this.stamp[b] === st) continue; for (let s = T.bFirst[b]; s >= 0; s = T.sNext[s]) if (g2.hit(T, o, s)) { this.r1[n1++] = b; this.stamp[b] = st; this.l1[b] = this.l2[b] = st; break; } } from = to; for (let i = from; i < n1; i++) { const b = this.r1[i]; for (let s = T.bFirst[b]; s >= 0; s = T.sNext[s]) g2.add(B, (o + s) * 6, s); if (this.mode[b] !== DYN) this.turn(b, DYN, buf); } }
      if (n1 && this.o.ring > 1) for (let i = 0; i < nd; i++) { const b = L[i]; if (this.stamp[b] === st) continue; for (let s = T.bFirst[b]; s >= 0; s = T.sNext[s]) if (g2.hit(T, o, s)) { this.l2[b] = st; if (this.mode[b] !== DYN || st - this.l1[b] > KEEP) if (this.mode[b] !== KIN) this.turn(b, KIN, buf); break; } }
    }
    for (let k = this.nh - 1; k >= 0; k--) { const b = this.here[k]; if (this.stamp[b] === st || (this.mode[b] === FIX && T.bType[b] === 2)) continue; if (T.bType[b] !== 1 || this.mode[b] === FIX || st - this.l2[b] > KEEP) this.drop(b); else if (this.mode[b] === OWN) this.mode[b] = DYN; }
  }
  private turn(b: number, m: number, buf: number) { const r = this.rb[b]; if (!r) { this.make(b, m, buf); if (m === OWN) this.mine[b] = this.T.ctl[C.STEP] - 1; return; } const k = this.kind(m); if (this.kind(this.mode[b]) !== k) { r.setBodyType(k, m !== FIX); this.push(b, buf); } this.mode[b] = m; }
  /** 停稳的块之间本来不用算，可 Rapier 把它们停下来以前的接触对一直留着，每步都要翻一遍，几万对就是好几毫秒。
   *  等它四周再没有动的东西了，原地重建一次就清掉；还挨着动体的先不碰，免得丢了热启动 */
  private tidy(buf: number) {
    const L = this.rest; let made = 0; for (let k = L.length - 1; k >= 0 && made < 80; k--) { const b = L[k]; if (this.mode[b] !== FIX) { this.inR[b] = 0; L[k] = L[L.length - 1]; L.pop(); continue; } if ((k + this.slice) % 4 !== 0) continue; const r = this.rb[b]!; let live = false, n = 0; for (let i = r.numColliders() - 1; i >= 0 && !live; i--) this.w.contactPairsWith(r.collider(i), o => { n++; const s = this.of.get(o.handle), q = s === undefined ? -1 : this.T.sBody[s]; if (q >= 0 && this.mode[q] !== FIX) live = true; }); if (live) continue; this.inR[b] = 0; L[k] = L[L.length - 1]; L.pop(); if (n) { const e = this.seenB[b]; this.drop(b); this.make(b, FIX, buf); this.seenB[b] = e; made++; this.cleaned++; } }
  }
  /** 不动的东西：自己和第一圈附近的放进来，一秒没人靠近就拿出去。
   *  上一遍按大余量（半米加四分之一秒的路）记下照看着哪些格子、多高；谁这一步要出这个范围才重看一遍，平时半秒一遍 */
  private statics(buf: number, st: number) {
    const T = this.T, o = buf * NS, B = T.box, lo = this.lo, hi = this.hi, all = T.ctl[C.K] === 1, fs = this.fs, fb = this.fb; let full = this.k0 !== T.ctl[C.K] || (!all && st - this.sAt > 30); this.k0 = T.ctl[C.K];
    if (!all && !full) for (let k = 0; k < this.nh && !full; k++) { const b = this.here[k], m = this.mode[b]; if (m !== OWN && m !== DYN) continue; for (let s = T.bFirst[b]; s >= 0 && !full; s = T.sNext[s]) { const q = (o + s) * 6, x0 = Math.floor(B[q] * 0.5), x1 = Math.min(x0 + M - 1, Math.floor(B[q + 3] * 0.5)), z0 = Math.floor(B[q + 2] * 0.5), z1 = Math.min(z0 + M - 1, Math.floor(B[q + 5] * 0.5)), a = B[q + 1], c = B[q + 4]; for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const i = (z & (M - 1)) * M + (x & (M - 1)); if (a < lo[i] || c > hi[i]) full = true; } } }
    if (full && !all) { lo.fill(1e9); hi.fill(-1e9); for (let k = 0; k < this.nh; k++) { const b = this.here[k], m = this.mode[b]; if (m !== OWN && m !== DYN) continue; const j = (buf * NB + b) * 6, V = T.vel, g = 0.5 + 0.25 * (Math.abs(V[j]) + Math.abs(V[j + 1]) + Math.abs(V[j + 2])); for (let s = T.bFirst[b]; s >= 0; s = T.sNext[s]) { const q = (o + s) * 6, x0 = Math.floor((B[q] - g) * 0.5), x1 = Math.min(x0 + M - 1, Math.floor((B[q + 3] + g) * 0.5)), z0 = Math.floor((B[q + 2] - g) * 0.5), z1 = Math.min(z0 + M - 1, Math.floor((B[q + 5] + g) * 0.5)), a = B[q + 1] - g, c = B[q + 4] + g; for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const i = (z & (M - 1)) * M + (x & (M - 1)); if (a < lo[i]) lo[i] = a; if (c > hi[i]) hi[i] = c; } } } }
    const near = (s: number) => { if (all) return true; const q = (o + s) * 6, x0 = Math.floor(B[q] * 0.5), x1 = Math.min(x0 + M - 1, Math.floor(B[q + 3] * 0.5)), z0 = Math.floor(B[q + 2] * 0.5), z1 = Math.min(z0 + M - 1, Math.floor(B[q + 5] * 0.5)), a = B[q + 1], c = B[q + 4]; for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const i = (z & (M - 1)) * M + (x & (M - 1)); if (lo[i] <= c && hi[i] >= a) return true; } return false; };
    const seeS = (s: number) => { if (near(s)) { this.seen[s] = st; if (!this.co[s]) { this.shape(s); this.made++; } } else if (this.co[s] && st - this.seen[s] > HOLD) this.dropShape(s); }, seeB = (b: number) => { let hit = false; for (let s = T.bFirst[b]; s >= 0 && !hit; s = T.sNext[s]) hit = near(s); if (hit) { this.seenB[b] = st; if (!this.rb[b]) this.make(b, FIX, buf); } else if (this.rb[b] && st - this.seenB[b] > HOLD) this.drop(b); };
    if (full) { this.sAt = st; this.passes++; for (let i = fs.length - 1; i >= 0; i--) { const s = fs[i]; if (T.sBody[s] !== -1) { this.inS[s] = 0; fs[i] = fs[fs.length - 1]; fs.pop(); } else seeS(s); } for (let i = fb.length - 1; i >= 0; i--) { const b = fb[i]; if (T.bType[b] !== 2) { this.inB[b] = 0; fb[i] = fb[fb.length - 1]; fb.pop(); } else seeB(b); } }
    else { for (const s of this.newS) if (T.sBody[s] === -1) seeS(s); for (const b of this.newB) if (T.bType[b] === 2) seeB(b); } this.newS.length = this.newB.length = 0;
  } private k0 = -1; private sAt = 0; passes = 0;
  private ticks = 0; private tick = () => { this.ticks++; };
  /** 自己的动体写回总表；撞击报告两边都会有，归编号小的那个的作者报 */
  private write(nxt: number, h: number, st: number, nw: number, weigh: boolean) {
    const T = this.T, P = T.pose, V = T.vel; for (let k = 0; k < this.no; k++) { const b = this.own[k], r = this.rb[b]!, i = (nxt * NB + b) * 7, j = (nxt * NB + b) * 6; r.translation(X); P[i] = X.x; P[i + 1] = X.y; P[i + 2] = X.z; r.rotation(Q); P[i + 3] = Q.x; P[i + 4] = Q.y; P[i + 5] = Q.z; P[i + 6] = Q.w; r.linvel(X); V[j] = X.x; V[j + 1] = X.y; V[j + 2] = X.z; r.angvel(X); V[j + 3] = X.x; V[j + 4] = X.y; V[j + 5] = X.z; const g = slack(T, b, nxt, h); let l = 1; for (let s = T.bFirst[b]; s >= 0; s = T.sNext[s]) { boxOf(T, s, nxt, g); if (weigh && T.ctl[C.K] > 1) { l += 0.5; const c = this.co[s]; if (c) this.w.contactPairsWith(c, this.tick); } } l += this.ticks * 0.2; this.ticks = 0; if (weigh) T.bLoad[b] = l; }
    const me = this.id, own = T.bOwner, A = T.rep; let n = 0; const base = me * REP * 6; this.q.drainContactForceEvents(e => { const a = this.of.get(e.collider1()), b = this.of.get(e.collider2()); if (a === undefined || b === undefined || n >= REP) return; const p = T.sBody[a], q = T.sBody[b], dp = p >= 0 && T.bType[p] === 1, dq = q >= 0 && T.bType[q] === 1, by = dp && dq ? Math.min(p, q) : dp ? p : q; if (by < 0 || own[by] !== me) return; e.totalForce(X); const i = base + n++ * 6; A[i] = a; A[i + 1] = b; A[i + 2] = e.totalForceMagnitude(); A[i + 3] = X.x; A[i + 4] = X.y; A[i + 5] = X.z; }); T.ctl[C.NREP + me] = n;
    // 主控点名要问“挨着谁”的那些，趁现在一起答好
    let u = me * TOUCH; const top = u + TOUCH; for (let k = 0; k < nw; k++) { const b = T.want[k]; if (own[b] !== me || !this.rb[b]) continue; const j = (nxt * NB + b) * 6; if (V[j] * V[j] + V[j + 1] * V[j + 1] + V[j + 2] * V[j + 2] > 0.41) continue; for (let s = T.bFirst[b]; s >= 0; s = T.sNext[s]) { const c = this.co[s]; if (!c) continue; const u0 = u; this.w.contactPairsWith(c, o => { let n = 0; this.w.contactPair(c, o, m => { n += m.numContacts(); }); if (n && u < top) { const i = this.of.get(o.handle); if (i !== undefined) T.touch[u++] = i; } }); T.tAt[s] = u0; T.tN[s] = u - u0; T.tStep[s] = st; } }
  }
}
