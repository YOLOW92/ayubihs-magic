// 断茬：整件还在、隔壁那件没了的地方，接缝露出一小段参差的混凝土和钢筋，不是一刀切的直边。贴面，不参与碰撞；跟着宿主走，倒流时隔壁回来就收掉。
// 露不露只看各件现在归谁（view.owner），不存历史，所以倒流、重置、松手都自动对。
import type { Inst, View } from '../view';
import { HIDDEN, REST, SINGLE } from '../defs';
import { pmul, qrot, qrotInv } from '../sim/math';
import { edges, low } from './load';

/** 同时最多露几处；碎块上的断茬排在整件后面，满了先不给 */ const MOST = 900, CHUNK_MOST = 380;
interface Row { /** 宿主件、盖着这段的碎块、隔壁件、隔壁盖着这段的碎块（全局块号，-1 没有） */ p: number; cp: number; n: number; cn: number; geo: number; /** 件坐标里的位姿 */ L: Float64Array; slot: number; host: number; last: number }
export class Edges {
  private rows: Row[] = []; private of = new Map<number, number[]>(); private dirty = new Set<number>(); private live = new Set<number>(); private geo = new Map<string, number[]>(); private nChunk = 0;
  /** 新露出一处断茬：块号、件坐标里的位置（宿主是碎块时按碎块算）、朝外的方向（世界）、种类 */ onShow: ((p: number, at: [number, number, number], out: [number, number, number], kind: number) => void) | null = null;
  constructor(private view: View) {}
  /** 摆好一栋就登记（view.add 之后调）。几何在加载时一次放进大批次 */
  add(i: Inst) {
    const E = edges.get(i.name); if (!E) return; const B = this.view.batch.opaque, G = i.L.geo; let ids = this.geo.get(i.name); if (!ids) this.geo.set(i.name, ids = E.mesh.map(m => B.put(G.get(m[0])!, G.get(low(G, m[0]) ?? '') ?? null)));
    const V = this.view, at = (part: number, r: number) => { if (part < 0) return; let l = this.of.get(part); if (!l) this.of.set(part, l = []); l.push(r); };
    for (let k = 0, R = E.rows; k < R.length; k += 9) {
      const p = i.base + R[k], n = i.base + R[k + 2], cp = R[k + 1] < 0 ? -1 : V.chunk0[p] + R[k + 1], cn = R[k + 3] < 0 ? -1 : V.chunk0[n] + R[k + 3], m = E.mesh[R[k + 4]], t = 3 - m[1] - m[2], L = new Float64Array(7); L[0] = R[k + 5]; L[1] = R[k + 6]; L[2] = R[k + 7]; if (R[k + 8]) L[3 + t] = 1; else L[6] = 1;
      const r = this.rows.length; this.rows.push({ p, cp, n, cn, geo: ids[R[k + 4]], L, slot: -1, host: -1, last: 0 }); at(p, r); at(cp, r); at(n, r); at(cn, r);
    }
  }
  /** 归属变了的块（快照里的 ops，成对） */
  feed(ops: ArrayLike<number>) { if (this.rows.length) for (let i = 0; i < ops.length; i += 2) { const l = this.of.get(ops[i]); if (l) for (const r of l) this.dirty.add(r); } }
  reset() { for (const r of [...this.live]) this.hide(r); this.dirty.clear(); }
  private hide(r: number) { const R = this.rows[r]; if (R.slot < 0) return; this.view.batch.opaque.drop(R.slot); R.slot = -1; if (R.host !== R.p) this.nChunk--; this.live.delete(r); }
  private judge(r: number) {
    const R = this.rows[r], O = this.view.owner, who = (p: number, c: number) => (O[p] !== HIDDEN ? p : c >= 0 && O[c] !== HIDDEN ? c : -1), h = who(R.p, R.cp), n = who(R.n, R.cn), raw = (p: number) => (O[p] >= 0 ? O[p] & ~SINGLE : O[p]);
    // 隔壁还和它是一体（都在原位，或在同一个动体里）就没有断口
    if (h < 0 || (n >= 0 && raw(n) === raw(h))) { this.hide(r); return; }
    if (R.slot >= 0 && R.host !== h) this.hide(r); if (R.slot < 0) { const ch = h !== R.p; if (this.live.size >= MOST || (ch && this.nChunk >= CHUNK_MOST)) return; R.slot = this.view.batch.opaque.take(R.geo); if (R.slot < 0) return; R.host = h; if (ch) this.nChunk++; this.live.add(r); this.stamp(R); this.place(R); if (O[h] === REST && this.onShow) { const l = this.view.loc, i = R.p * 7; this.rel(R); const n = [l[R.n * 7] - l[i], 0, l[R.n * 7 + 2] - l[i + 2]], y = this.view.insts[this.view.instOf[R.p]].pose; qrot(D, 0, y, 3, n[0], 0, n[2]); const d = Math.hypot(D[0], D[2]) || 1; this.onShow(h, [T2[0], T2[1], T2[2]], [D[0] / d, 0, D[2] / d], this.view.kind[R.p]); } return; }
    this.stamp(R); this.place(R);
  }
  /** 断茬相对宿主的位姿：宿主是碎块时减去碎块在件里的位置（两者同向） */
  private rel(R: Row) { const l = this.view.loc, i = R.host * 7, j = R.p * 7; T2.set(R.L); if (R.host !== R.p) { qrotInv(D, 0, l, j + 3, l[i] - l[j], l[i + 1] - l[j + 1], l[i + 2] - l[j + 2]); T2[0] -= D[0]; T2[1] -= D[1]; T2[2] -= D[2]; } }
  /** 原位位姿、断电时刻（着色器按它算落灰）、伤痕，都随宿主 */
  private stamp(R: Row) { const V = this.view, h = R.host, S = V.scar; this.rel(R); pmul(T, 0, V.rest, h * 7, T2, 0); V.batch.opaque.origin(R.slot, T, 0, V['off'][h], V.hits, h * 4); V.batch.opaque.scar(R.slot, S[h * 4], S[h * 4 + 1], S[h * 4 + 2], S[h * 4 + 3]); }
  private place(R: Row) { const V = this.view, o = V.owner[R.host]; this.rel(R); V.partPose(R.host, P); pmul(T, 0, P, 0, T2, 0); const k = o === REST ? 1 : V.now[(o & ~SINGLE) * 8 + 7]; V.batch.opaque.placeAt(R.slot, T, 0, k); R.last = P[0] * 3 + P[1] * 5 + P[2] * 7 + P[3] * 11 + P[4] * 13 + P[5] * 17 + k; }
  /** 每帧，在 view.pose 之后、上传之前 */
  at() {
    if (this.dirty.size) { for (const r of this.dirty) this.judge(r); this.dirty.clear(); }
    const V = this.view; for (const r of this.live) { const R = this.rows[r], o = V.owner[R.host]; if (o === REST) continue; V.partPose(R.host, P); if (o === HIDDEN) { this.hide(r); continue; } const k = V.now[(o & ~SINGLE) * 8 + 7], u = P[0] * 3 + P[1] * 5 + P[2] * 7 + P[3] * 11 + P[4] * 13 + P[5] * 17 + k; if (Math.abs(u - R.last) > 1e-3) this.place(R); }
  }
  count() { return this.live.size; }
}
const P = new Float64Array(7), T = new Float64Array(8), T2 = new Float64Array(7), D = new Float64Array(3);
