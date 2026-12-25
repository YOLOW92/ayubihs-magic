import type { Pack } from './city';
/** data/city.pack → 内存。node 和浏览器都用它 */
export function unpack(b: Uint8Array): Pack {
  const v = new DataView(b.buffer, b.byteOffset, 8), n = v.getUint32(0, true), h = v.getUint32(4, true), P = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n))); P.height = new Int16Array(new Uint8Array(b.subarray(8 + n, 8 + n + h)).buffer);
  for (const d of Object.values(P.defs) as any[]) { d.pieces = new Float32Array(d.pieces); d.anchored = new Uint8Array(d.anchored); d.links = new Float32Array(d.links); for (const p of d.protos) if (p.hull) p.hull = new Float32Array(p.hull); } return P;
}
