// 断茬：整件还在、隔壁那件没了的地方，接缝露出一小段参差的混凝土和钢筋，不是一刀切的直边。贴面，不参与碰撞；跟着宿主走，倒流时隔壁回来就收掉。
// 露不露只看各件现在归谁（view.owner），不存历史，所以倒流、重置、松手都自动对。
import type { Inst, View } from '../view';
import { HIDDEN, MAX_BODIES, REST, SINGLE } from '../defs';
import { pmul, qrot, qrotInv } from '../sim/math';
import { edges, low } from './load';

/** 同时最多露几处；碎块上的断茬排在整件后面，满了先不给 */ const MOST = 900, CHUNK_MOST = 300;
/** 一帧最多判几处、新露几处。整栋松开时有九千处要判，全挤在一帧会顿一下 */ const JUDGE = 1500, SHOW = 160;
interface Row { /** 宿主件、盖着这段的碎块、隔壁件、隔壁盖着这段的碎块（全局块号，-1 没有） */ p: number; cp: number; n: number; cn: number; geo: number; /** 件坐标里的位姿 */ L: Float64Array; /** 相对宿主的位姿，宿主定下来时算一次 */ rel: Float64Array; slot: number; host: number; /** 宿主归谁，-1 是在原位 */ body: number; /** 在 live 里排第几 */ at: number; /** 在 rows 里排第几 */ id: number }
export class Edges {
  private rows: Row[] = []; private of: (number[] | undefined)[] = []; /** 等判的：已经露着的当帧判，没露的排队 */ /** 每处的宿主件和隔壁件；0 没事 1 露着 2 排着队等判（整栋换归属时九千处都要翻一遍，摊平了放才快） */ private pn: number[] = []; private due: number[] = []; private now: Row[] = []; private owe: ArrayLike<number>[] = []; private dirty: Row[] = []; private next = 0; private shown = 0; private live: Row[] = []; private hot = new Uint8Array(MAX_BODIES); private geo = new Map<string, number[]>(); private nChunk = 0; private turn = 0;
  /** 新露出一处断茬：块号、件坐标里的位置（宿主是碎块时按碎块算）、朝外的方向（世界）、种类 */ onShow: ((p: number, at: [number, number, number], out: [number, number, number], kind: number) => void) | null = null;
  constructor(private view: View) {}
  /** 摆好一栋就登记（view.add 之后调）。几何在加载时一次放进大批次 */
  add(i: Inst) {
    const E = edges.get(i.name); if (!E) return; const B = this.view.batch.opaque, G = i.L.geo; let ids = this.geo.get(i.name); if (!ids) this.geo.set(i.name, ids = E.mesh.map(m => B.put(G.get(m[0])!, G.get(low(G, m[0]) ?? '') ?? null)));
    const V = this.view, at = (part: number, r: number) => { if (part < 0) return; (this.of[part] ??= []).push(r); };
    for (let k = 0, R = E.rows; k < R.length; k += 9) {
      const p = i.base + R[k], n = i.base + R[k + 2], cp = R[k + 1] < 0 ? -1 : V.chunk0[p] + R[k + 1], cn = R[k + 3] < 0 ? -1 : V.chunk0[n] + R[k + 3], m = E.mesh[R[k + 4]], t = 3 - m[1] - m[2], L = new Float64Array(7); L[0] = R[k + 5]; L[1] = R[k + 6]; L[2] = R[k + 7]; if (R[k + 8]) L[3 + t] = 1; else L[6] = 1;
      const r = this.rows.length; this.rows.push({ p, cp, n, cn, geo: ids[R[k + 4]], L, rel: new Float64Array(7), slot: -1, host: -1, body: -1, at: -1, id: r }); this.pn.push(p, n); this.due.push(0); at(p, r); at(cp, r); at(n, r); at(cn, r);
    }
  }
  /** 归属变了的块（快照里的 ops，成对），view.consume 之后调。整栋松开时先欠着，只管已经露着、宿主换了体的，别的等让完路再翻（只看现在归谁，晚翻结果一样） */
  feed(ops: ArrayLike<number>) {
    if (!this.rows.length) return; const O = this.view.owner; if (!this.view.busy || this.view.back) { this.sift(ops); return; }
    this.owe.push(ops); for (const R of this.live) { const o = O[R.host]; if (this.due[R.id] === 1 && (o === HIDDEN || (o >= 0 ? o & ~SINGLE : -1) !== R.body)) { this.due[R.id] = 2; this.now.push(R); } }
  }
  /** 挑出要判的。宿主和隔壁归了同一个动体的，没有断口，不排 */
  private sift(ops: ArrayLike<number>) {
    const O = this.view.owner, due = this.due, pn = this.pn;
    for (let i = 0; i < ops.length; i += 2) { const l = this.of[ops[i]]; if (l) for (const r of l) { const d = due[r]; if (d === 2) continue; if (d) { due[r] = 2; this.now.push(this.rows[r]); continue; } const a = O[pn[r * 2]], b = O[pn[r * 2 + 1]]; if (a !== HIDDEN && b !== HIDDEN && (a === b || (a >= 0 && b >= 0 && (a & ~SINGLE) === (b & ~SINGLE)))) continue; due[r] = 2; this.dirty.push(this.rows[r]); } }
  }
  reset() { while (this.live.length) this.hide(this.live[this.live.length - 1]); for (const R of this.now) this.due[R.id] = 0; for (const R of this.dirty) this.due[R.id] = 0; this.now.length = this.dirty.length = this.owe.length = this.next = 0; }
  private hide(R: Row) { if (R.slot < 0) return; this.view.batch.opaque.drop(R.slot); R.slot = -1; if (R.host !== R.p) this.nChunk--; const l = this.live.pop()!; if (l !== R) { this.live[R.at] = l; l.at = R.at; } }
  private judge(R: Row) { this.weigh(R); this.due[R.id] = R.slot >= 0 ? 1 : 0; }
  private weigh(R: Row) {
    const O = this.view.owner, who = (p: number, c: number) => (O[p] !== HIDDEN ? p : c >= 0 && O[c] !== HIDDEN ? c : -1), h = who(R.p, R.cp), n = who(R.n, R.cn), raw = (p: number) => (O[p] >= 0 ? O[p] & ~SINGLE : O[p]);
    // 隔壁还和它是一体（都在原位，或在同一个动体里）就没有断口
    if (h < 0 || (n >= 0 && raw(n) === raw(h))) { this.hide(R); return; }
    if (R.slot >= 0 && R.host !== h) this.hide(R); if (R.slot < 0) { const ch = h !== R.p; if (this.live.length >= MOST || (ch && this.nChunk >= CHUNK_MOST)) return; R.slot = this.view.batch.opaque.take(R.geo); if (R.slot < 0) return; R.host = h; this.shown++; if (ch) this.nChunk++; R.at = this.live.push(R) - 1; this.rel(R); this.stamp(R); this.place(R); if (O[h] === REST && this.onShow) { const l = this.view.loc, i = R.p * 7, T2 = R.rel, n = [l[R.n * 7] - l[i], 0, l[R.n * 7 + 2] - l[i + 2]], y = this.view.insts[this.view.instOf[R.p]].pose; qrot(D, 0, y, 3, n[0], 0, n[2]); const d = Math.hypot(D[0], D[2]) || 1; this.onShow(h, [T2[0], T2[1], T2[2]], [D[0] / d, 0, D[2] / d], this.view.kind[R.p]); } return; }
    this.stamp(R); this.place(R);
  }
  /** 断茬相对宿主的位姿：宿主是碎块时减去碎块在件里的位置（两者同向） */
  private rel(R: Row) { const l = this.view.loc, i = R.host * 7, j = R.p * 7, T2 = R.rel; T2.set(R.L); if (R.host !== R.p) { qrotInv(D, 0, l, j + 3, l[i] - l[j], l[i + 1] - l[j + 1], l[i + 2] - l[j + 2]); T2[0] -= D[0]; T2[1] -= D[1]; T2[2] -= D[2]; } }
  /** 原位位姿、断电时刻（着色器按它算落灰）、伤痕，都随宿主 */
  private stamp(R: Row) { const V = this.view, h = R.host, S = V.scar; pmul(T, 0, V.rest, h * 7, R.rel, 0); V.batch.opaque.origin(R.slot, T, 0, V['off'][h], V.hits, h * 4, undefined, 0, 0, V.sink[h] > 0); V.batch.opaque.scar(R.slot, S[h * 4], S[h * 4 + 1], S[h * 4 + 2], S[h * 4 + 3]); }
  private place(R: Row) { const V = this.view, o = V.owner[R.host]; V.partPose(R.host, P); pmul(T, 0, P, 0, R.rel, 0); R.body = o >= 0 ? o & ~SINGLE : -1; V.batch.opaque.placeAt(R.slot, T, 0, R.body < 0 ? 1 : V.now[R.body * 8 + 7]); }
  /** 每帧，在 view.pose 之后、上传之前。只重摆宿主这一帧动过的 */
  at() {
    if (this.owe.length && (this.view.back || !this.view.busy)) for (const o of this.owe.splice(0)) this.sift(o);
    if (this.now.length) { for (const R of this.now) this.judge(R); this.now.length = 0; }
    const Q = this.dirty; if (Q.length && (this.view.back || !this.view.busy)) { let i = this.next; const all = this.view.back, e = all ? Q.length : Math.min(Q.length, i + JUDGE); this.shown = 0; while (i < e && (all || this.shown < SHOW)) this.judge(Q[i++]); if (i >= Q.length) Q.length = i = 0; this.next = i; }
    const V = this.view, M = V.movers, H = this.hot, L = this.live; if (!L.length) return; /* 一帧里连收几个快照时，中途停下的体不在名单里：每帧顺带重摆十六分之一，差了也马上补上 */ for (let i = this.turn = (this.turn + 1) & 15; i < L.length; i += 16) if (L[i].body >= 0) this.place(L[i]); if (!M.length) return; for (let i = 0; i < M.length; i++) H[M[i]] = 1; for (let i = 0; i < L.length; i++) { const R = L[i]; if (R.body >= 0 && H[R.body]) this.place(R); } for (let i = 0; i < M.length; i++) H[M[i]] = 0;
  }
  count() { return this.live.length; }
}
const P = new Float64Array(7), T = new Float64Array(8), D = new Float64Array(3);
