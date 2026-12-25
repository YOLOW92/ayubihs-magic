// 断口网格的读取：public/assets/ruin/<楼名>.bin（assets-src/ruin/ruin.py 生成，格式写在那儿）。网格名和 public/assets/city 里的碎块一样，只换看的，碰撞盒、质量、块数不动。
import * as THREE from 'three';

/** 网址带 fx2=1 才用新断口（没验收前默认关） */
export const on = typeof location !== 'undefined' && new URLSearchParams(location.search).get('fx2') === '1';

/** 解出来的几何和 asset.ts 的 normalize() 同一种格式，可以直接进 BatchedMesh */
export function parse(b: ArrayBuffer): Map<string, THREE.BufferGeometry> {
  const hl = new DataView(b).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, hl))) as { v: number; m: [string, number, number, number][] }, out = new Map<string, THREE.BufferGeometry>();
  let nv = 0, ni = 0; for (const m of H.m) { nv += m[1]; ni += m[2]; } let o = 4 + hl; const cut = (bytes: number) => { const at = o; o += (bytes + 3) & ~3; return at; };
  const P = new Int16Array(b, cut(nv * 6), nv * 3), N = new Int8Array(b, cut(nv * 3), nv * 3), U = new Int16Array(b, cut(nv * 4), nv * 2), L = new Uint8Array(b, cut(nv), nv), S = new Uint16Array(b, cut(nv * 2), nv), C = new Uint8Array(b, cut(nv * 4), nv * 4), I = new Uint16Array(b, cut(ni * 2), ni);
  let v = 0, i = 0; for (const [name, n, k, s] of H.m) {
    const p = new Float32Array(n * 3), q = new Int16Array(n * 4), u = new Float32Array(n * 2), l = new Float32Array(n * 2), x = new Uint32Array(k);
    for (let a = 0, j = v * 3; a < n * 3; a++, j++) p[a] = P[j] * s;
    for (let a = 0; a < n; a++) { const j = v + a, r = L[j] >= 27 && L[j] <= 29 ? 1 / 32000 : 1 / 2000; q[a * 4] = N[j * 3] * 258; q[a * 4 + 1] = N[j * 3 + 1] * 258; q[a * 4 + 2] = N[j * 3 + 2] * 258; u[a * 2] = U[j * 2] * r; u[a * 2 + 1] = U[j * 2 + 1] * r; l[a * 2] = L[j]; l[a * 2 + 1] = S[j] / 65535; }
    for (let a = 0; a < k; a++) x[a] = I[i + a];
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(q, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(l, 2)); g.setAttribute('color', new THREE.BufferAttribute(C.slice(v * 4, (v + n) * 4), 4, true)); g.setIndex(new THREE.BufferAttribute(x, 1));
    out.set(name, g); v += n; i += k;
  }
  return out;
}

/** 换掉 geo 里同名的碎块，多出来的远处版（名字加 _l）和断茬（edge.ts 用）一起放进去。没有这栋楼的文件就什么都不做，照旧用原来的 */
export async function swap(name: string, geo: Map<string, THREE.BufferGeometry>) {
  if (!on) return; try {
    const r = await fetch(`${import.meta.env.BASE_URL}assets/ruin/${name}.bin`); if (!r.ok || !r.body || (r.headers.get('content-type') ?? '').includes('html')) return;
    // 托管的服务器有的会自己解一层压缩，看头两个字节再决定
    let b = await r.arrayBuffer(); const h = new Uint8Array(b, 0, 2); if (h[0] === 0x1f && h[1] === 0x8b) b = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); for (const [n, g] of parse(b)) geo.set(n, g);
  } catch (e) { console.warn(`断口网格 ${name} 读不了，用原来的：${String(e)}`); }
}
/** 有远处版就给出名字 */
export const low = (geo: Map<string, unknown>, mesh: string) => (on && geo.has(mesh + '_l') ? mesh + '_l' : undefined);
