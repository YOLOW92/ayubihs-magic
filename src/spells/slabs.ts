// 地裂翘起来的路面板有多高：直接读画面用的那份实例数据（rift.ts 的 d0–d3），按同一套式子算板面，人踩得上去。
// 斜得不厉害的当坡，边上半米放缓；快立起来的当一块挡人的石头。倒流时按 now 自动倒回去。
import type { Rise } from './pit';
const CELL = 2, EDGE = .45, STEEP = .75;
export class Slabs implements Rise {
  /** 摆新板子时关掉：量的是没翘起来的地面 */ off = false;
  private cells = new Map<number, number[]>(); private mine: number[][]; private got: { p: Float64Array; h: Float32Array }[] = []; private near: { p: Float64Array; h: Float32Array }[] = [];
  constructor(private a: Float32Array, n: number, private now: () => number) { this.mine = Array.from({ length: n }, () => []); }
  private key(x: number, z: number) { return (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512; }
  /** 第 i 个位子换了一块 */
  set(i: number, v: ArrayLike<number>) {
    for (const k of this.mine[i]) { const L = this.cells.get(k)!, j = L.indexOf(i); if (j >= 0) L.splice(j, 1); if (!L.length) this.cells.delete(k); } const K = this.mine[i]; K.length = 0; if (v[9] < .42) return; // 碎石子不管
    const r = Math.max(v[8], v[9]) + EDGE; for (let x = Math.floor((v[0] - r) / CELL); x <= Math.floor((v[0] + r) / CELL); x++) for (let z = Math.floor((v[2] - r) / CELL); z <= Math.floor((v[2] + r) / CELL); z++) { const k = this.key(x * CELL + .1, z * CELL + .1); K.push(k); const L = this.cells.get(k); if (L) L.push(i); else this.cells.set(k, [i]); }
  }
  /** 现在翘了多少：[倾角, 抬高]，还没出来给 null */
  private pose(o: number, out: [number, number]) { const a = this.a, t = this.now() - a[o + 3]; if (!(t >= 0)) return false; const k = 1 - Math.exp(-t * 7) * Math.cos(t * 12), hump = a[o + 12] * Math.sin(Math.min(t * 7.5, 3.1416)) * Math.exp(-t * 1.2); out[0] = a[o + 6] * (k + hump * .35); out[1] = a[o + 7] * k + hump * .55; return true; }
  private q: [number, number] = [0, 0];
  rise(x: number, z: number, g: number) {
    if (this.off || !this.cells.size) return 0; const L = this.cells.get(this.key(x, z)); if (!L) return 0; const a = this.a, q = this.q; let up = 0;
    for (const i of L) {
      const o = i * 16; if (!this.pose(o, q) || Math.abs(a[o + 6]) > STEEP) continue; const dx = x - a[o], dz = z - a[o + 2], ex = Math.cos(a[o + 5]), ez = Math.sin(a[o + 5]), w = dx * ex + dz * ez, th = Math.min(q[0], 1), ct = Math.cos(th), u = w / ct;
      const X = dx + ex * (u - w), Z = dz + ez * (u - w), cy = Math.cos(a[o + 4]), sy = Math.sin(a[o + 4]), lx = (X * cy + Z * sy) / a[o + 8], lz = (-X * sy + Z * cy) / a[o + 9], r = Math.hypot(lx, lz), over = r > .9 ? (r - .9) * Math.min(a[o + 8], a[o + 9]) : 0; if (over >= EDGE) continue;
      const s = r > .9 ? .9 / r : 1; up = Math.max(up, (a[o + 1] + u * s * Math.sin(th) + q[1] - g) * (1 - over / EDGE)); }
    return up;
  }
  rocks(x: number, z: number, r: number) {
    const N = this.near; N.length = 0; if (this.off || !this.cells.size) return N; const L = this.cells.get(this.key(x, z)); if (!L) return N; const a = this.a, q = this.q; void r;
    for (const i of L) { const o = i * 16; if (Math.abs(a[o + 6]) <= STEEP || !this.pose(o, q)) continue; const S = this.got[N.length] ??= { p: new Float64Array(7), h: new Float32Array(3) }, th = Math.min(q[0], 1.57), ct = Math.cos(th), st = Math.sin(th), h = a[o + 10], e = a[o + 5];
      S.p[0] = a[o] + Math.cos(e) * h / 2 * st; S.p[1] = a[o + 1] + q[1] - h / 2 * ct; S.p[2] = a[o + 2] + Math.sin(e) * h / 2 * st; S.p[3] = 0; S.p[4] = Math.sin(-e / 2); S.p[5] = 0; S.p[6] = Math.cos(-e / 2); S.h[0] = a[o + 9] * .85 * ct + h / 2 * st; S.h[1] = a[o + 9] * .85 * st + h / 2 * ct; S.h[2] = a[o + 8] * .8; N.push(S); }
    return N;
  }
}
