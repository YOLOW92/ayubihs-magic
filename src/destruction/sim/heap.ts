// 碎料账：压成粉、压成渣的那部分材料不凭空消失，按体积落成石堆。
// 两张高度图：total 是全部碎料（大块压到这个高度就开始碎），fine 只有细料（画面上的碎石堆、角色脚下）。
// 每一笔都记账，倒流时按相反顺序减回去。物理线程用 1 米格，主线程用 0.5 米格，同一份代码。
/** 公斤 → 松散堆起来的立方米。细料有一半填在大块之间的空隙里，看得见的堆没那么高 */
export const bulk = (kg: number) => (kg / 2400) * 1.5, FILL = 0.62;
export class Heap {
  readonly n: number; total: Float32Array; private fines: Float32Array; private o = 128; top = 0;
  private t: number[] = []; private r: number[] = []; private a = 0;
  /** 有格子变了就调（主线程据此只更新动过的那几片网格） */ onCell: ((i: number, j: number) => void) | null = null;
  constructor(readonly cell: number) { this.n = Math.round(256 / cell) + 1; this.total = new Float32Array(this.n * this.n); this.fines = new Float32Array(this.n * this.n); }
  /** 落点往低处挪几步：石堆自己会塌坡，不会堆成尖塔 */
  slide(x: number, z: number, seed: number): [number, number] {
    for (let k = 0; k < 7; k++) { const h = this.high(x, z), a = seed * 6.283 + k * 2.4, st = 1.5; let bx = 0, bz = 0, bh = h - 0.32; for (let q = 0; q < 4; q++) { const u = Math.cos(a + q * 1.571) * st, v = Math.sin(a + q * 1.571) * st, g = this.high(x + u, z + v); if (g < bh) { bh = g; bx = u; bz = v; } } if (!bx && !bz) break; x += bx; z += bz; } return [x, z];
  }
  add(t: number, x: number, z: number, vol: number, fine: number, R: number) { this.t.push(t); this.r.push(x, z, vol, fine, R); this.put(x, z, vol, fine, R); }
  /** 只改高度不记账（主线程自己管账） */
  move(x: number, z: number, fine: number, R: number) { this.put(x, z, fine, fine, R); }
  private put(x: number, z: number, vol: number, fine: number, R: number) {
    const c = this.cell, n = this.n, u = (x + this.o) / c, w = (z + this.o) / c, k = R / c, i0 = Math.max(0, Math.ceil(u - k)), i1 = Math.min(n - 1, Math.floor(u + k)), j0 = Math.max(0, Math.ceil(w - k)), j1 = Math.min(n - 1, Math.floor(w + k)); let s = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = ((i - u) ** 2 + (j - w) ** 2) / (k * k); if (d < 1) s += (1 - d) ** 2; } if (s < 1e-6) return; const q = 1 / (s * c * c);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = ((i - u) ** 2 + (j - w) ** 2) / (k * k); if (d >= 1) continue; const f = (1 - d) ** 2 * q, m = j * n + i, h = this.total[m] += vol * f; this.fines[m] += fine * f; if (h > this.top) this.top = h; this.onCell?.(i, j); }
  }
  /** 退掉晚于 t 的 */
  undo(t: number) { while (this.t.length > this.a && this.t[this.t.length - 1] > t + 1e-9) { this.t.pop(); const k = this.r.length - 5, r = this.r; this.put(r[k], r[k + 1], -r[k + 2], -r[k + 3], r[k + 4]); r.length = k; } if (!this.t.length && this.top) this.clear(); }
  /** 太老的倒不回去了，只留高度不留账 */
  evict(t: number) { let k = this.a; while (k < this.t.length && this.t[k] < t) k++; this.a = k; if (k > 4096) { this.t.splice(0, k); this.r.splice(0, k * 5); this.a = 0; } }
  get count() { return this.t.length; }
  private at(A: Float32Array, x: number, z: number) { const n = this.n, u = Math.max(0, Math.min(n - 1.001, (x + this.o) / this.cell)), w = Math.max(0, Math.min(n - 1.001, (z + this.o) / this.cell)), i = u | 0, j = w | 0, a = u - i, b = w - j, k = j * n + i; return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + n] * (1 - a) + A[k + n + 1] * a) * b; }
  high(x: number, z: number) { return this.top ? this.at(this.total, x, z) : 0; }
  fine(x: number, z: number) { return this.top ? this.at(this.fines, x, z) : 0; }
  fineAt(i: number, j: number) { return this.fines[j * this.n + i]; }
  clear() { this.total.fill(0); if (this.onCell) for (let k = 0; k < this.fines.length; k++) if (this.fines[k]) this.onCell(k % this.n, (k / this.n) | 0); this.fines.fill(0); this.t.length = this.r.length = this.a = this.top = 0; }
}
