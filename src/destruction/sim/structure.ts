// 楼为什么站着、什么时候倒。
// 1 连通：沿 links 走不到地基的，立刻脱落。
// 2 悬挑：离最近的有效支撑太远的（板靠邻板能悬一跨，两跨不行），等一小会儿脱落。
// 3 每层柱群：上部重量按"刚性承台"分到各柱（重心偏了，靠近的一侧多分）；超载的柱子按超载倍数在零点几秒到两秒内断掉，
//   断了重新分摊，于是一排接一排地断；重心出了剩余柱子的范围，上部整体脱落，自然朝那边歪倒。
import { K, M, REST } from '../defs';
import { ACTIVE, FROZEN, GONE, INTACT, MAX_PIECES, PARTIAL, tall, type Bld, type State } from './state';
import { dust, collapseEvent, fracture, impact } from './events';
import { startFall, type Hinge } from './fall';
import { breakPiece, gone } from './damage';
import { pmul, qrot } from './math';

/** 承载余量：设计荷载的几倍才断。大楼的柱、剪力墙要是也用 1.6，断一排临街柱就整栋塌；再高（2.4、3.2）地裂又放不倒 */
const SAFETY = 1.6, TALL_COL = 2, TALL_CORE = 2.6, CANTILEVER = 7.2;
const bearing = (k: number) => k === K.column || k === K.core;

export function initStructure(s: State, b: Bld) {
  const F = new Map<number, number[]>(); for (let i = 0; i < b.nP; i++) { const p = b.base + i; if (bearing(s.kind[p])) { const f = s.floor[p]; if (!F.has(f)) F.set(f, []); F.get(f)!.push(p); } }
  let anchored = false; for (let i = 0; i < b.nP; i++) if (s.anchored[b.base + i]) anchored = true;
  b.car = !anchored; { let h = -1; for (let i = 0; i < b.nP; i++) { const p = b.base + i; if (s.mat[p] === M.car) { b.mat = M.car; break; } if (s.mass[p] > h) { h = s.mass[p]; b.mat = s.mat[p]; } } }
  if (b.mass > 30000) for (const f of [...F.keys()].sort((x, y) => x - y)) { // 灯杆、信号灯这类不按楼层算，只看连没连着
    const cols = F.get(f)!, n = cols.length; if (n < 3) continue; let y = 0, a = 0; for (const p of cols) { y += s.loc[p * 7 + 1] + 0.6 * s.half[p * 3 + 1]; a += s.half[p * 3] * s.half[p * 3 + 2]; }
    b.storeys.push({ cols, y: y / n, k: new Float32Array(cols.map(p => s.half[p * 3] * s.half[p * 3 + 2] / (a / n))), cap: new Float32Array(n), lean: 0 });
  }
  b.storeyMass = b.mass / Math.max(1, b.storeys.length || (b.mass > 1e6 ? 8 : 1)); // 有核心的大楼不分柱群，按八层折算，不然撞击、压载的门槛高得离谱
  if (!anchored) { // 汽车、贩卖机：整件一个动体，先睡着
    s.undoing = true; for (const L of components(s, b, REST)) { const n = toBody(s, b, L, null, FROZEN); if (n >= 0) s.born[n] = -1e3; } s.undoing = false; s.disturbed.length = 0; return;
  }
  const T = tall(b); for (const st of b.storeys) { const N = loads(s, b, st); st.lean = N.lean; let avg = 0; for (const v of N.n) avg += v / N.n.length; st.cap.forEach((_, i) => { st.cap[i] = (!T ? SAFETY : s.kind[st.cols[i]] === K.core ? TALL_CORE : TALL_COL) * Math.max(N.n[i], avg * 0.7); }); }
}

const OUT = { n: new Float64Array(0) as Float64Array, w: 0, lean: 0, lx: 0, lz: 0 };
/** 某层每根柱子现在分到多少吨；lean 是柱群兜不住的偏心距（米） */
function loads(s: State, b: Bld, st: Bld['storeys'][number]) {
  let w = 0, cx = 0, cz = 0; for (let i = 0; i < b.nP; i++) { const p = b.base + i; if (s.owner[p] !== REST || s.st[p] === GONE || s.loc[p * 7 + 1] < st.y) continue; const m = s.mass[p]; w += m; cx += m * s.loc[p * 7]; cz += m * s.loc[p * 7 + 2]; }
  if (b.push.n > 1e4 && b.push.y > st.y - 0.5) { const m = b.push.n / 9.81; w += m; cx += m * b.push.x; cz += m * b.push.z; }
  const n = st.cols.length; if (OUT.n.length !== n) OUT.n = new Float64Array(n); OUT.n.fill(0); OUT.w = w; OUT.lean = 0; if (!w) return OUT; cx /= w; cz /= w;
  let sk = 0, x0 = 0, z0 = 0; st.cols.forEach((p, i) => { const k = up(s, p) ? st.k[i] : 0; sk += k; x0 += k * s.loc[p * 7]; z0 += k * s.loc[p * 7 + 2]; });
  if (sk < 0.01) { OUT.lean = 99; return OUT; } x0 /= sk; z0 /= sk;
  let a = sk * 0.35, c = sk * 0.35, d = 0; st.cols.forEach((p, i) => { const k = up(s, p) ? st.k[i] : 0, x = s.loc[p * 7] - x0, z = s.loc[p * 7 + 2] - z0; a += k * x * x; c += k * z * z; d += k * x * z; });
  const ex = cx - x0, ez = cz - z0, det = a * c - d * d, gx = (ex * c - ez * d) / det, gz = (ez * a - ex * d) / det; let mx = ex, mz = ez;
  st.cols.forEach((p, i) => { if (!up(s, p)) return; const x = s.loc[p * 7] - x0, z = s.loc[p * 7 + 2] - z0, r = st.k[i] * (1 / sk + gx * x + gz * z); OUT.n[i] = w * r; mx -= r * x; mz -= r * z; });
  OUT.lean = Math.hypot(mx, mz); OUT.lx = ex; OUT.lz = ez; return OUT;
}
/** 轻的挂件：原来的连接断了一半以上就掉，不会只靠一个角挂在空中 */
function halfLoose(s: State, b: Bld, i: number) { let all = 0, now = 0; for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) { const q = b.base + b.adjTo[a], k = s.linkKN[b.adjLink[a]]; all += k; if (s.linkOk[b.adjLink[a]] && s.owner[q] === REST && s.st[q] !== GONE) now += k; } return now < all * 0.5; }
const up = (s: State, p: number) => s.owner[p] === REST && s.st[p] === 0;

/** 归 owner 的构件按 links 分成几片 */
export function components(s: State, b: Bld, owner: number, only?: Set<number>): number[][] {
  const seen = SEEN(b.nP), out: number[][] = [];
  for (let i = 0; i < b.nP; i++) {
    const p = b.base + i; if (seen[i] || s.owner[p] !== owner || s.st[p] === GONE || (only && !only.has(p))) continue;
    const L = [p]; seen[i] = 1;
    for (let h = 0; h < L.length; h++) { const x = L[h] - b.base; for (let a = b.adj0[x]; a < b.adj0[x + 1]; a++) { const y = b.adjTo[a], q = b.base + y; if (seen[y] || !s.linkOk[b.adjLink[a]] || s.owner[q] !== owner || s.st[q] === GONE || (only && !only.has(q))) continue; seen[y] = 1; L.push(q); } }
    out.push(L);
  }
  return out;
}
let seenBuf = new Uint8Array(0); const SEEN = (n: number) => { if (seenBuf.length < n) seenBuf = new Uint8Array(n * 2); else seenBuf.fill(0, 0, n); return seenBuf; };

/** 把一片构件（现在同属一个 owner）变成一个新动体，速度接着原来的 */
export function toBody(s: State, b: Bld, L: number[], from: number | null, state = ACTIVE, kick?: (c: Float64Array, v: Float64Array) => void) {
  const single = L.length === 1 && s.st[L[0]] === 0 && !hasStub(s, b, L[0]), p0 = L[0]; let m = 0; const c = C; c[0] = c[1] = c[2] = 0;
  for (const p of L) { const w = s.mass[p]; m += w; for (let k = 0; k < 3; k++) c[k] += w * s.loc[p * 7 + k]; } for (let k = 0; k < 3; k++) c[k] /= m;
  const fr = from === null ? b.pose : s.pose, fi = from === null ? 0 : from * 7; qrot(c, 0, fr, fi + 3, c[0], c[1], c[2]); for (let k = 0; k < 3; k++) c[k] += fr[fi + k];
  if (L.every(p => s.shape[p] === 2 && s.mat[p] === M.glass)) { for (const p of L) breakPiece(s, p, {}); return -1; } // 只剩玻璃，没有碰撞体也没有质量：直接碎
  VEL.fill(0); if (from !== null) { s.velAt(from, c[0], c[1], c[2], VEL); for (let k = 0; k < 3; k++) VEL[3 + k] = s.av[from * 3 + k]; } kick?.(c, VEL);
  if (single) s.partPose(p0, PP); const n = s.newBody(b.id, single, single ? PP : fr, single ? 0 : fi, VEL); if (n < 0) { /* 没有空号：先留在原处，下一步再试，绝不藏掉 */ if (from === null) { b.dirty = true; b.hot = Math.max(b.hot, s.t + 0.5); } else s.later.push(from); return -1; }
  if (from === null && L.length > 60) s.wakeIn(n, L); else if (from === null) for (const p of L) s.disturbPart(p); else { s.cool[n] = s.cool[from]; s.lively[n] = s.lively[from]; }
  for (const p of L) s.setNode(p, n); if (state !== ACTIVE) { s.recalc(n); s.setBst(n, state); } return n;
}
const NOV = [0, -0.5, 0], C = new Float64Array(3), VEL = new Float64Array(6), PP = new Float64Array(7);
function hasStub(s: State, b: Bld, p: number) { const i = p - b.base; for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) { const q = b.base + b.adjTo[a]; if (s.st[q] !== INTACT) for (let c = s.chunk0[q]; c < s.chunk0[q] + s.chunkN[q]; c++) if (s.attach[c] === p) return true; } return false; }

/** 动体掉了构件以后：断开的各成一体，最大的一片留在原体。keep：每片给什么速度 */
export function splitBody(s: State, body: number, vel?: (L: number[], c: Float64Array, v: Float64Array) => void) {
  s.splitQueue.delete(body); if (!s.alive[body] || s.single[body]) return; const b = s.blds[s.bbld[body]], cs = components(s, b, body); if (!cs.length) { if (!s.parts[body].length) s.kill(body); return; }
  cs.sort((x, y) => y.length - x.length); if (s.massDirty[body]) s.recalc(body);
  if (cs.length > 1 && s.bst[body] === FROZEN) s.disturb(body); for (let i = 1; i < cs.length; i++) toBody(s, b, cs[i], body, ACTIVE, vel && ((c, v) => vel(cs[i], c, v)));
  if (cs.length > 1 && s.bst[body] === FROZEN) s.setBst(body, ACTIVE);
}

const dist = new Float64Array(MAX_PIECES), heap: number[] = [];
/** 每个构件离可靠支撑多远（米当量）。用简单的标签修正，构件几百个，够快 */
function supportDistance(s: State, b: Bld) {
  const n = b.nP; dist.fill(1e9, 0, n); heap.length = 0; for (let i = 0; i < n; i++) { const p = b.base + i; if (s.owner[p] === REST && s.st[p] !== GONE && s.anchored[p]) { dist[i] = 0; heap.push(i); } }
  for (let h = 0; h < heap.length && h < n * 12; h++) {
    const x = heap[h], p = b.base + x, d = dist[x], pc = p * 7;
    for (let a = b.adj0[x]; a < b.adj0[x + 1]; a++) {
      const y = b.adjTo[a], q = b.base + y; if (!s.linkOk[b.adjLink[a]] || s.owner[q] !== REST || s.st[q] === GONE) continue;
      const qc = q * 7, dy = s.loc[qc + 1] - s.loc[pc + 1], kq = s.kind[q], kp = s.kind[p], light = kq === K.glass || kq === K.prop || kq === K.sign || kq === K.wall || kq === K.stair; let w: number;
      if (light) w = 0.3; else if (kp === K.wall || kp === K.glass || kp === K.prop || kp === K.sign) w = 3.5; // 墙不承重，只能临时托一把
      else if (dy > 0.15 && (bearing(kp) || s.half[p * 3 + 1] > 0.6)) w = 0; else if (bearing(kq) && dy > 0.15) w = 0; else if (kq === K.beam && s.half[q * 3 + 1] > 1) w = dy > 0.15 ? 0 : 6.5; /* 大楼的柱子写成 beam：底下没了就掉，不吊在上层板上 */ else if (bearing(kq)) w = 4.5; // 柱子吊在上层板上
      else w = 0.55 * Math.hypot(s.loc[qc] - s.loc[pc], s.loc[qc + 2] - s.loc[pc + 2]) + (dy < -0.3 ? 0.5 : 0);
      if (d + w < dist[y] - 1e-3) { dist[y] = d + w; heap.push(y); }
    }
  }
}

/** 测试用：完好时离支撑最远的几件，超过 CANTILEVER 的一受惊就会掉 */
export function supportReport(s: State, b: Bld) { supportDistance(s, b); const L: string[] = []; for (let i = 0; i < b.nP; i++) if (dist[i] > CANTILEVER * 0.8) L.push(`${i}:k${s.kind[b.base + i]}:${dist[i] > 1e8 ? '断' : dist[i].toFixed(1)}`); return L.length ? `${L.length} 件偏远 ${L.slice(0, 5).join(' ')}` : '都近'; }
/** 每步走一次；只有受损的楼才进来 */
export function stepStructure(s: State) {
  for (const b of s.blds) {
    if (!b || b.car || b.fixed || (!b.dirty && b.hot <= s.t)) continue;
    if (b.dirty) {
      b.dirty = false; b.hot = Math.max(b.hot, s.t + 0.5); supportDistance(s, b); const cut = new Set<number>(), late: number[] = []; let hung = false;
      for (let i = 0; i < b.nP; i++) { const p = b.base + i; if (s.owner[p] !== REST || s.st[p] === GONE) continue; if (dist[i] >= 1e9) cut.add(p); else if ((s.kind[p] === K.prop || s.kind[p] === K.sign) && halfLoose(s, b, i)) { cut.add(p); hung = true; } else if (dist[i] > CANTILEVER) late.push(p); }
      if (cut.size) release(s, b, cut, cut.size > 80); /* 支撑同一步全断：没有铰链，也照塌落走 */ if (hung) b.dirty = true; /* 只挂在这几件上的别的件（电话亭的顶牌），下一步再查一遍 */
      if (late.length) { if (!b.pending) { b.pending = s.t + 0.15 + s.rand() * 0.3; b.hot = b.pending + 0.1; for (const p of late) if (s.rand() < 0.15) crack(s, p); } else if (s.t >= b.pending) { b.pending = 0; release(s, b, new Set(late), late.length > 12); b.dirty = true; } } else b.pending = 0;
    }
    if (b.pending && s.t >= b.pending) b.dirty = true; let tre = 0;
    for (let f = 0; f < b.storeys.length; f++) {
      const st = b.storeys[f], N = loads(s, b, st); if (N.w < b.storeyMass * 0.05) continue; let worst = 0, alive = 0; const fail: number[] = [];
      if (N.lean < 90) for (let i = 0; i < st.cols.length; i++) {
        const p = st.cols[i]; if (!up(s, p)) continue; alive++; const w = Math.min(1, s.wear[p]), cap = st.cap[i] * Math.max(w < 0.8 ? 0.66 : 0, (1 - 0.5 * w) * (0.65 + 0.35 * s.brittle[p])) /* 轻伤加霜也还撑得住，伤重了才算数 */, r = Math.max(N.n[i] / cap, -N.n[i] / (st.cap[i] * 0.45));
        worst = Math.max(worst, r); if (r <= 1) continue; const o0 = s.over[p]; if (r < 1.15 && o0 >= 0.45) continue; /* 超一点点：掉灰、嘎吱响，但撑得住 */ const o = o0 + s.h * Math.min(9, Math.max(0.6, (r - 1) * 4.5)); s.setOver(p, o); b.hot = s.t + 0.5;
        s.ruin?.warn(p, Math.min(1, o)); tre = Math.max(tre, 0.25 + 0.75 * Math.min(1, o)); if (s.rand() < s.h * 7) crack(s, p); if (o >= 1) fail.push(p);
      }
      // 明显偏心：第一根要断的时候整层就算完了，剩下的一排当铰链。不偏心：断几根算几根，断光为止
      const tip = N.lean > st.lean + 1.1 || alive === 0 || (fail.length > 0 && (worst > 6 || Math.hypot(N.lx, N.lz) > 0.5)); if (!tip) for (const p of fail) { breakPiece(s, p, { crush: true }); b.dirty = true; }
      if (tip && s.ruin && !s.ruin.brink(b, st.cols, f, alive)) tre = Math.max(tre, 0.9); else if (tip) { topple(s, b, st, N.lean < 90 ? N.lx : 0, N.lean < 90 ? N.lz : 0); b.dirty = true; b.hot = s.t + 0.5; tre = 0; break; }
    }
    s.setTrem(b, tre); if (tre > 0.3 && s.rand() < s.h * 4) s.ev.push({ k: 'shake', e: { pos: [(b.min[0] + b.max[0]) / 2, b.min[1] + 2, (b.min[2] + b.max[2]) / 2], amount: 0.06 + 0.1 * tre, duration: 0.35 } });
  }
}
function above(s: State, b: Bld, y: number) { const S = new Set<number>(); for (let i = 0; i < b.nP; i++) { const p = b.base + i; if (s.owner[p] === REST && s.st[p] !== GONE && s.loc[p * 7 + 1] >= y) S.add(p); } return S; }
/** 楼要断之前：先裂。掉灰、崩碎屑、咯吱响，附近玻璃开始炸 */
function crack(s: State, p: number) {
  s.partPose(p, PP); impact(s, PP[0], PP[1], PP[2], 0, 1, 0, 1500 + 6000 * s.rand(), s.mat[p]); if (s.rand() < 0.35) fracture(s, PP[0] + (s.rand() - 0.5) * 0.6, PP[1] + (s.rand() - 0.3) * s.half[p * 3 + 1], PP[2] + (s.rand() - 0.5) * 0.6, 0.18, s.mat[p], NOV, 2);
  if (s.rand() < 0.25) { const b = s.blds[s.bldOf[p]]; for (let t = 0; t < 30; t++) { const q = b.base + Math.floor(s.rand() * b.nP); if (s.kind[q] === K.glass && s.owner[q] === REST && s.st[q] === 0 && s.floor[q] === s.floor[p]) { breakPiece(s, q, { crush: true }); break; } } }
  dust(s, PP[0], PP[1] + s.half[p * 3 + 1] * 0.8, PP[2], 0.5, 0.35, 0, -1, 0); }

/** 这一层撑不住了。偏心的：离缺口最远的一排柱子先不断，当铰链，上部绕着它朝缺口歪过去；正中的：直着往下坐 */
function topple(s: State, b: Bld, st: Bld['storeys'][number], lx: number, lz: number) {
  const e = Math.hypot(lx, lz), left = st.cols.filter(p => up(s, p)), f = s.floor[st.cols[0]]; let hinge: Hinge | null = null;
  if (left.length && e > 0.3) {
    const dx = lx / e, dz = lz / e, at = (p: number) => s.loc[p * 7] * dx + s.loc[p * 7 + 2] * dz, lo = Math.min(...left.map(at)), cols = left.filter(p => at(p) < lo + 1.2); let x = 0, z = 0; for (const p of cols) { x += s.loc[p * 7] / cols.length; z += s.loc[p * 7 + 2] / cols.length; }
    qrot(C, 0, b.pose, 3, x, st.y, z); const px = C[0] + b.pose[0], py = C[1] + b.pose[1], pz = C[2] + b.pose[2]; qrot(C, 0, b.pose, 3, dx, 0, dz); hinge = { x: px, y: py, z: pz, dx: C[0], dz: C[2], cols, max: tall(b) ? 0.16 : 0.2 + 0.07 * s.rand() };
    for (const p of left) if (!cols.includes(p)) breakPiece(s, p, { crush: true, grind: 0.35 }); weaken(s, b, f, dx, dz, lo + 1.6);
  } else { for (const p of left) breakPiece(s, p, { crush: true, grind: 0.35 }); weaken(s, b, f, 0, 0, 0); }
  release(s, b, above(s, b, st.y), true, lx, lz, hinge);
}
/** 柱子没了，这层的墙和玻璃扛不住上面。有缺口方向的：缺口一侧全崩掉，不许托住前沿 */
function weaken(s: State, b: Bld, f: number, dx: number, dz: number, from: number) {
  for (let i = 0; i < b.nP; i++) { const p = b.base + i, k = s.kind[p]; if (s.floor[p] !== f || s.owner[p] !== REST || s.st[p] === GONE || bearing(k) || k === K.slab || k === K.beam) continue; const near = dx || dz ? s.loc[p * 7] * dx + s.loc[p * 7 + 2] * dz > from : s.rand() < 0.5; if (k === K.glass || (k === K.wall && near)) { if (s.st[p] === PARTIAL) gone(s, p, true); else breakPiece(s, p, { crush: true, grind: 0.35 }); } else s.setWear(p, Math.max(s.wear[p], 0.95)); }
}
function release(s: State, b: Bld, set: Set<number>, big: boolean, lx = 0, lz = 0, hinge: Hinge | null = null) {
  if (!set.size) return; for (const L of components(s, b, REST, set)) {
    let m = 0; for (const p of L) m += s.mass[p]; const n = toBody(s, b, L, null); if (n < 0) continue;
    if (big && m > b.storeyMass * 0.25) { b.releasedAt = s.t; collapseEvent(s, b, L, m); s.recalc(n); if (L.length > 80 && b.nP > 200) { startFall(s, b, n, hinge); if (!hinge) for (let k = 0; k < 3; k += 2) s.av[n * 3 + k] += (s.rand() - 0.5) * 0.07; continue; } // 给一点朝偏心方向的初始倾斜，不然正好压着平衡点会僵住
      const e = Math.hypot(lx, lz); if (e > 0.2 && lx * lx < 1e4) { qrot(C, 0, b.pose, 3, lz / e, 0, -lx / e); for (let k = 0; k < 3; k++) s.av[n * 3 + k] += C[k] * 0.02; } }
  }
}
/** 有东西没了：所在的楼要重算 */
export function touch(s: State, p: number) { const b = s.blds[s.bldOf[p]]; if (s.owner[p] === REST) { b.sore = b.dirty = true; b.hot = Math.max(b.hot, s.t + 0.5); } else if (s.owner[p] >= 0) s.splitQueue.add(s.owner[p]); }
export { PARTIAL, pmul };
