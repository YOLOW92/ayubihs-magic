// 现有 Rapier 拆成几个世界，各在一个线程里算。主控就是游戏的物理线程，自己也算 0 号世界。
// 按平面位置切片（谁在哪片归谁），跨界靠重叠：做法见 local.ts 开头。人少（动体少、核少、没有 SharedArrayBuffer）就只用一个世界。
import type { BodyDef, Engine, Flat, Options, ShapeDef } from '../core/flat';
import { ready, RAPIER, RapierFlat } from '../engines/rapier';
import { C, CMD, E, LOG, NB, NS, NST, POOL, REP, ST, W, boxOf, slack, tables, type Tables } from './tables';
import { Local, type Opt } from './local';
interface Pool { T: Tables; n: number; me: Local; seq: number }
const pools = new Map<string, Promise<Pool>>(), node = typeof process !== 'undefined' && !!process.versions?.node;
async function spawn(n: number, o: Opt, spin: number): Promise<Pool> {
  await ready(); const T = tables(), url = new URL('./isl.mjs', import.meta.url), all: Promise<void>[] = [];
  for (let id = 1; id < n; id++) { const w: any = node ? new (await import('node:worker_threads')).Worker(url) : new Worker(url, { type: 'module' }); all.push(new Promise(ok => { if (node) { w.once('message', () => { w.unref(); ok(); }); } else w.onmessage = () => ok(); })); w.postMessage({ sab: T.sab, id, o, spin }); }
  await Promise.all(all); return { T, n, me: new Local(RAPIER, T, 0, o), seq: 0 };
}
/** 切片的树：满二叉，从 1 起编号，每个节点记切哪个轴、切在哪 */ const LEVELS = 4;
export class Islands implements Flat {
  private T: Tables; private log = 0; private pend: Int32Array; private fb: number[] = []; private fs: number[] = []; private bn = 0; private sn = 0; private relist = true; private st = 1; private buf = 0; private pool = 0; private pts = new WeakMap<object, number>(); private k = 1; private kWant = 1; private kFor = 0; private born: number[] = [];
  private ax = new Int8Array(1 << LEVELS).fill(-1); private cut = new Float64Array(1 << LEVELS); private px = new Float32Array(NB); private pz = new Float32Array(NB); private idx = new Int32Array(NB); private tmp = new Int32Array(NB); private miss = 0; private moved = 0; private tWait = 0; private tPart = 0; private load = new Float64Array(W); private out: Record<string, number> = {};
  constructor(public name: string, private P: Pool, private x: { per: number; max: number; band: number; fix: number; creep: number; stick: number }) { this.T = P.T; this.pend = P.T.ctl; this.all(CMD.RESET); P.me.reset(); const T = this.T; T.ctl.fill(0, C.CMD, 1024); T.bType.fill(0); T.sBody.fill(-2); T.bOwner.fill(-1); T.tStep.fill(0); T.ctl[C.K] = 1; T.ctl[C.WAKE] = 1; }
  // ---------- 说明和日志 ----------
  private put(e: number, i: number) { const T = this.T; T.log[this.log] = e; T.log[this.log + 1] = i; this.log = (this.log + 2) & (LOG - 1); this.lag += 2; if (this.lag > LOG * 0.7) { T.ctl[C.LOG] = this.log; T.ctl[C.BUF] = this.buf; this.all(CMD.CATCH); this.P.me.catchUp(this.buf); this.wait(); this.lag = 0; } } private lag = 0;
  body(d: BodyDef) { const T = this.T, b = this.fb.pop() ?? this.bn++; if (b >= NB) throw new Error('体太多'); T.bType[b] = d.dynamic ? 1 : 2; T.bCcd[b] = d.ccd ? 1 : 0; T.bDamp[b * 2] = d.linDamp; T.bDamp[b * 2 + 1] = d.angDamp; T.bFirst[b] = -1; T.bOwner[b] = -1; T.bLoad[b] = 1; for (let u = 0; u < 2; u++) { const i = (u * NB + b) * 7, j = (u * NB + b) * 6; for (let k = 0; k < 7; k++) T.pose[i + k] = d.pose[k]; for (let k = 0; k < 6; k++) T.vel[j + k] = d.dynamic && d.vel ? d.vel[k] : 0; } if (d.dynamic) { this.born.push(b); this.relist = true; } this.put(E.NEWB, b); return b; }
  dropBody(b: number) { const T = this.T; if (T.bType[b] === 1) this.relist = true; T.bType[b] = 0; T.bOwner[b] = -1; this.fb.push(b); this.put(E.DROPB, b); }
  setType(b: number, dyn: boolean) { const T = this.T; if ((T.bType[b] === 1) === dyn) return; T.bType[b] = dyn ? 1 : 2; this.relist = true; if (dyn) { T.bOwner[b] = -1; this.born.push(b); } else T.bOwner[b] = -1; const o = this.buf ^ 1; T.pose.copyWithin((o * NB + b) * 7, (this.buf * NB + b) * 7, (this.buf * NB + b) * 7 + 7); for (let u = 0; u < 2; u++) T.vel.fill(0, (u * NB + b) * 6, (u * NB + b) * 6 + 6); this.boxes(b); this.put(E.TYPE, b); }
  private boxes(b: number) { for (let s = this.T.bFirst[b]; s >= 0; s = this.T.sNext[s]) this.box(s, b); }
  private box(s: number, b: number) { const g = b >= 0 && this.T.bType[b] === 1 ? slack(this.T, b, this.buf, 1 / 60) : 0; boxOf(this.T, s, 0, g); boxOf(this.T, s, 1, g); }
  setPose(b: number, p: ArrayLike<number>) { const T = this.T; for (let u = 0; u < 2; u++) for (let k = 0; k < 7; k++) T.pose[(u * NB + b) * 7 + k] = p[k]; this.boxes(b); this.put(E.POSE, b); }
  setDamp(b: number, l: number, a: number) { this.T.bDamp[b * 2] = l; this.T.bDamp[b * 2 + 1] = a; this.put(E.DAMP, b); }
  mass(b: number) { let m = 0; for (let s = this.T.bFirst[b]; s >= 0; s = this.T.sNext[s]) m += this.T.sF[s * 16 + 10]; return m; }
  setVel(L: Int32Array, n: number, v: Float32Array) { const V = this.T.vel, o = this.buf * NB; for (let k = 0; k < n; k++) { const b = L[k], i = b * 6, j = (o + b) * 6; for (let c = 0; c < 6; c++) V[j + c] = v[i + c]; this.put(E.VEL, b); } }
  shape(d: ShapeDef) {
    const T = this.T, s = this.fs.pop() ?? this.sn++, o = s * 16, f = T.sF; if (s >= NS) throw new Error('形状太多'); f.set(d.half, o); for (let k = 0; k < 7; k++) f[o + 3 + k] = d.local[k]; f[o + 10] = d.mass; f.set(d.inertia, o + 11); f[o + 14] = d.friction; f[o + 15] = d.restitution; T.sKind[s] = d.kind; T.sGroups[s] = d.groups; T.sR[s] = d.report; T.sBody[s] = d.body; T.tStep[s] = 0;
    const a = d.kind === 1 ? d.pts! : d.kind === 3 ? d.boxes! : null; if (a) { let p = this.pts.get(a); if (p === undefined) { p = this.pool; if (p + a.length > POOL) throw new Error('形状池满了'); T.pool.set(a, p); this.pool += a.length; this.pts.set(a, p); } T.sOff[s] = p; T.sCnt[s] = a.length / (d.kind === 1 ? 3 : 10); } if (d.body >= 0) { T.sNext[s] = T.bFirst[d.body]; T.bFirst[d.body] = s; } else T.sNext[s] = -1; this.box(s, d.body); this.put(E.NEWS, s); return s;
  }
  dropShape(s: number) { const T = this.T, b = T.sBody[s]; if (b >= 0) { let p = T.bFirst[b]; if (p === s) T.bFirst[b] = T.sNext[s]; else { while (p >= 0 && T.sNext[p] !== s) p = T.sNext[p]; if (p >= 0) T.sNext[p] = T.sNext[s]; } } T.sBody[s] = -2; this.fs.push(s); this.put(E.DROPS, s); }
  setGroups(s: number, g: number) { this.T.sGroups[s] = g; this.put(E.GROUP, s); }
  // ---------- 切片 ----------
  private where(b: number) { const T = this.T, s = T.bFirst[b]; if (s < 0) { const i = (this.buf * NB + b) * 7; this.px[b] = T.pose[i]; this.pz[b] = T.pose[i + 2]; return; } let ax = 1e9, az = 1e9, bx = -1e9, bz = -1e9; for (let q = s; q >= 0; q = T.sNext[q]) { const i = (this.buf * NS + q) * 6, B = T.box; ax = Math.min(ax, B[i]); az = Math.min(az, B[i + 2]); bx = Math.max(bx, B[i + 3]); bz = Math.max(bz, B[i + 5]); } this.px[b] = (ax + bx) / 2; this.pz[b] = (az + bz) / 2; }
  /** 这一片归哪个世界：最后一层兄弟的编号差半数，片数减半时只有一半的体要搬家 */
  private leaf(x: number, z: number) { let i = 1, id = 0; for (let k = 1; k < this.k; k *= 2) { const r = (this.ax[i] === 0 ? x : z) >= this.cut[i] ? 1 : 0; id += r * k; i = i * 2 + r; } return id; }
  /** 重新切。按活的轻重对半分，切口左右一小条留给原来的作者，免得来回倒手 */
  private partition() {
    const T = this.T, L = T.dl, n = T.ctl[C.ND], I = this.idx; let w = 0; for (let k = 0; k < n; k++) { const b = L[k]; I[k] = b; this.where(b); w += T.bLoad[b]; }
    const want = this.x.fix || Math.min(this.x.max, Math.max(1, 2 ** Math.round(Math.log2(Math.max(1, n / this.x.per))))); if (want > this.k) { this.k = want; this.kFor = 0; } else if (want < this.k) { if (++this.kFor > 6) { this.k = Math.max(want, this.k / 2); this.kFor = 0; } } else this.kFor = 0; if (this.k > 1) this.split(1, 0, n, 1, 0); else for (let k = 0; k < n; k++) T.bOwner[L[k]] = 0;
  }
  private split(i: number, a: number, e: number, k: number, id: number) {
    const T = this.T, I = this.idx, X = this.px, Z = this.pz; if (k >= this.k) { for (let q = a; q < e; q++) { const b = I[q]; if (T.bOwner[b] !== id) { if (T.bOwner[b] >= 0) this.moved++; T.bOwner[b] = id; } } return; }
    let w = 0, mx = 0, mz = 0, xx = 0, zz = 0; for (let q = a; q < e; q++) { const b = I[q], l = T.bLoad[b]; w += l; mx += l * X[b]; mz += l * Z[b]; } mx /= w || 1; mz /= w || 1; for (let q = a; q < e; q++) { const b = I[q], l = T.bLoad[b], x = X[b] - mx, z = Z[b] - mz; xx += l * x * x; zz += l * z * z; }
    const old = this.ax[i]; let ax = xx >= zz ? 0 : 1; if (old >= 0 && (old === 0 ? xx * this.x.stick : zz * this.x.stick) > (old === 0 ? zz : xx)) ax = old; const V = ax === 0 ? X : Z; let left = 0; for (let q = a; q < e; q++) if (V[I[q]] < this.cut[i]) left += T.bLoad[I[q]];
    const off = Math.abs(left - w / 2) / (w || 1); if (ax !== old || off > 0.05) { const m = ax === 0 ? mx : mz, sd = Math.sqrt((ax === 0 ? xx : zz) / (w || 1)) + 0.1, H = HIST; H.fill(0); const lo = m - 2 * sd, sc = 256 / (4 * sd); for (let q = a; q < e; q++) { const v = (V[I[q]] - lo) * sc; H[v < 0 ? 0 : v > 255 ? 255 : v | 0] += T.bLoad[I[q]]; } let s = 0, c = 0; while (c < 255 && s + H[c] < w / 2) s += H[c++]; const cut = lo + (c + (H[c] ? (w / 2 - s) / H[c] : 0)) / sc; const m0 = this.x.creep * (1 + 4 * off), d = cut - this.cut[i]; this.cut[i] = ax !== old || off > 0.35 ? cut : this.cut[i] + Math.max(-m0, Math.min(m0, d)); } this.ax[i] = ax;
    const cut = this.cut[i], band = this.x.band, tmp = this.tmp; let l = a, r = 0; for (let q = a; q < e; q++) { const b = I[q], o = T.bOwner[b], d = V[b] - cut; let right = d >= 0; if (Math.abs(d) < band && o >= 0 && (o & (k - 1)) === id) right = (o & k) !== 0; if (right) tmp[r++] = b; else I[l++] = b; } for (let q = 0; q < r; q++) I[l + q] = tmp[q];
    this.split(i * 2, a, l, k * 2, id); this.split(i * 2 + 1, l, e, k * 2, id + k);
  }
  // ---------- 走一步 ----------
  private all(cmd: number) { const c = this.T.ctl; c[C.CMD] = cmd; Atomics.store(c, C.PENDING, this.P.n - 1); Atomics.add(c, C.SEQ, 1); if (this.P.n > 1) Atomics.notify(c, C.SEQ); if (cmd === CMD.RESET) this.wait(); }
  private wait() { const c = this.T.ctl; for (let i = 0; i < 2000; i++) if (Atomics.load(c, C.PENDING) === 0) break; for (let v; (v = Atomics.load(c, C.PENDING)) !== 0;) Atomics.wait(c, C.PENDING, v, 2000); if (c[C.FAIL]) { const f = c[C.FAIL] - 1; c[C.FAIL] = 0; throw new Error(`世界 ${f} 出错`); } }
  /** 走完这一步以后会问“挨着谁”的体（动体才算） */ want(L: ArrayLike<number>, n = L.length) { const T = this.T; T.ctl[C.WANT] = n; for (let i = 0; i < n; i++) T.want[i] = L[i]; }
  step(h: number) {
    const T = this.T, c = T.ctl, t0 = performance.now(); if (this.relist) { this.relist = false; let n = 0; for (let b = 0; b < this.bn; b++) if (T.bType[b] === 1) T.dl[n++] = b; c[C.ND] = n; } const n = c[C.ND], k0 = this.k; this.moved = 0; let cut = this.st % 8 === 0;
    if (this.born.length > 60 || this.st === 1) { this.boxesNew(); cut = true; } if (cut) { this.partition(); this.born.length = 0; } else { for (const b of this.born) if (T.bType[b] === 1 && T.bOwner[b] < 0) { this.where(b); T.bOwner[b] = this.leaf(this.px[b], this.pz[b]); } this.born.length = 0; }
    c[C.K] = this.k; c[C.WAKE] = k0; c[C.STEP] = this.st; c[C.BUF] = this.buf; c[C.LOG] = this.log; c[C.WEIGH] = (this.st + 1) % 8 === 0 ? 1 : 0; T.h[0] = h; const t1 = performance.now();
    /* 没分到活的线程也别落下太多：开场摆放、地面这些趁还闲着就建好，不然大招落地那一步才一起补 */ const many = this.k > 1 || k0 > 1 || this.lag > 3000; if (many) { this.all(CMD.STEP); this.lag = 0; } this.P.me.step(h); const t2 = performance.now(); if (many) this.wait(); const t3 = performance.now(); this.buf ^= 1; this.st++; this.tPart = t1 - t0; this.tWait = t3 - t2; c[C.WANT] = 0; void n;
  }
  private boxesNew() { /* 盒子在 shape() 里已经算好 */ }
  read(L: Int32Array, n: number, P: Float64Array, v: Float32Array) { const T = this.T, o = this.buf * NB; for (let k = 0; k < n; k++) { const b = L[k], i = b * 7, j = b * 6, p = (o + b) * 7, q = (o + b) * 6; for (let c = 0; c < 7; c++) P[i + c] = T.pose[p + c]; for (let c = 0; c < 6; c++) v[j + c] = T.vel[q + c]; } }
  reports(cb: Parameters<Flat['reports']>[0]) { const T = this.T, A = T.rep; for (let w = 0; w < this.k; w++) { const n = T.ctl[C.NREP + w], o = w * REP * 6; for (let i = o; i < o + n * 6; i += 6) cb(A[i], A[i + 1], A[i + 2], A[i + 3], A[i + 4], A[i + 5]); } }
  touching(s: number, cb: (o: number) => void) { const T = this.T; if (T.tStep[s] !== this.st - 1) { this.miss++; return; } const a = T.tAt[s]; for (let i = a; i < a + T.tN[s]; i++) cb(T.touch[i]); }
  owner(b: number) { return this.T.bOwner[b]; }
  /** 各世界各段毫秒：max 是最慢的那个世界，avg 是平均；个数是总和 */
  stats() { const T = this.T, o = this.out, k = this.k; o.worlds = k; o.part = this.tPart; o.wait = this.tWait; o.moved = this.moved; o.miss = this.miss; ST.forEach((n, j) => { let m = 0, s = 0; for (let w = 0; w < k; w++) { const v = T.stat[w * NST + j]; s += v; m = Math.max(m, v); } if (j < 6 || (j > 10 && j < 17)) { o[n + '_max'] = m; o[n + '_avg'] = s / k; } else o[n] = s; }); return { ...o }; }
  free() {}
}
const HIST = new Float64Array(256);
export const islands: Engine = { name: 'islands', note: '现有 Rapier 按平面切片拆成几个世界，各占一个线程，跨界处重叠两圈。选项 per 每个世界大约摊多少动体、k 固定几个世界、ring 重叠几圈、band 切口留多宽', async make(o: Options) {
  const x = o.extra, /* 八个世界比四个只快一成、多花一倍的核：16 线程以上才用八个，给画面和别的线程留地方 */ most = o.threads >= 16 ? 8 : Math.min(4, o.threads), n = Math.min(W, 2 ** Math.floor(Math.log2(Math.max(1, +(x.k ?? most))))), cfg = { per: +(x.per ?? 60), max: n, band: +(x.band ?? 0.3), fix: +(x.k ?? 0), creep: +(x.creep ?? 0.5), stick: +(x.stick ?? 5) };
  if (typeof SharedArrayBuffer === 'undefined') { await ready(); return () => new RapierFlat('islands（没有共享内存，退回单线程）', o); }
  const wo = { freq: +(x.freq ?? 22), iters: +(x.iters ?? 0), ring: +(x.ring ?? 2), timers: +(x.timers ?? 0), clean: +(x.clean ?? 0) }, spin = +(x.spin ?? 0), key = JSON.stringify([n, wo, spin]); if (!pools.has(key)) pools.set(key, spawn(n, wo, spin)); const P = await pools.get(key)!; return () => new Islands('islands', P, cfg);
} };
