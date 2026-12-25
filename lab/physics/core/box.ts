// 一个文件装几段数组：u32 魔数 'PHB1'、u32 表头字节数、表头 JSON（补空格到 8 的倍数）、各段数据按表头次序紧挨着放，每段补零到 8 字节。
// 表头：{ meta, arrays: [{ name, type: 'f32'|'f64'|'i32'|'u32'|'u8', n }] }。小端。场景文件（.scene）和录像文件（.rec）都用它，C++、Rust 也好读。
type A = Float32Array | Float64Array | Int32Array | Uint32Array | Uint8Array;
const T = { f32: Float32Array, f64: Float64Array, i32: Int32Array, u32: Uint32Array, u8: Uint8Array } as const, up = (n: number) => (n + 7) & ~7;
export function encode(meta: unknown, arrays: Record<string, A>): Uint8Array {
  const name = (a: A) => (Object.keys(T) as (keyof typeof T)[]).find(k => a instanceof T[k])!, L = Object.entries(arrays); let h = JSON.stringify({ meta, arrays: L.map(([k, a]) => ({ name: k, type: name(a), n: a.length })) }), H = new TextEncoder().encode(h); const n = up(H.length); if (n !== H.length) H = new TextEncoder().encode(h + ' '.repeat(n - H.length));
  let size = 8 + H.length; for (const [, a] of L) size += up(a.byteLength); const out = new Uint8Array(size), v = new DataView(out.buffer); v.setUint32(0, 0x31424850, true); v.setUint32(4, H.length, true); out.set(H, 8); let o = 8 + H.length; for (const [, a] of L) { out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o); o += up(a.byteLength); } return out;
}
export function decode<M = any>(b: Uint8Array): { meta: M; a: Record<string, any> } {
  if (b.byteOffset % 8) b = b.slice(); const v = new DataView(b.buffer, b.byteOffset); if (v.getUint32(0, true) !== 0x31424850) throw new Error('不是 PHB1 文件'); const n = v.getUint32(4, true), h = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n))), a: Record<string, A> = {}; let o = 8 + n;
  for (const q of h.arrays) { const C = T[q.type as keyof typeof T]; a[q.name] = new C(b.buffer as ArrayBuffer, b.byteOffset + o, q.n); o += up(q.n * C.BYTES_PER_ELEMENT); } return { meta: h.meta, a };
}
/** 会自己变长的数组 */
export class Grow<X extends Float32Array | Float64Array | Int32Array | Uint32Array> { n = 0; constructor(public a: X) {} push(...v: number[]) { this.room(v.length); for (const x of v) this.a[this.n++] = x; } room(k: number) { if (this.n + k > this.a.length) { const b = new (this.a.constructor as new (n: number) => X)(Math.max(this.a.length * 2, this.n + k)); b.set(this.a as never); this.a = b; } } get out() { return this.a.slice(0, this.n) as X; } }
