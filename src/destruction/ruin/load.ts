// 断口网格的读取：public/assets/ruin/<楼名>.bin（assets-src/ruin/ruin.py 生成，格式写在那儿）。网格名和 public/assets/city 里的碎块一样，只换看的，碰撞盒、质量、块数不动。
import * as THREE from 'three';

import type { BuildingAsset } from '../../core/contracts';
import { on as flag } from '../../core/flags';

/** 新断口缺省开，网址写 ruin=0 关掉 */
export const on = flag('ruin');

/** 每栋楼的断茬表（assets-src/ruin/fringe.py 的 rows）：mesh 是 [网格名, 朝外的轴, 沿边的轴]，rows 每行 9 个数 */
export const edges = new Map<string, { mesh: [string, number, number][]; rows: number[] }>();
/** 构件校验值：JSON 里所有构件的原型名按顺序用逗号连起来的 crc32，和 assets-src/ruin/ruin.py 写进包头的 k 同一个算法。
 *  断茬表按构件序号取件，碎块又同名不同形，模型一动整包就不能用 */
export function keyOf(json: BuildingAsset): number {
  let c = -1; for (const b of new TextEncoder().encode(json.pieces.map(p => p.p).join(','))) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0;
}
/** 没有校验值的旧包：三栋大楼换过模型，当作不合格；别的（小楼、车站段）照旧放行 */
const stale = (name: string, k: number | undefined, json: BuildingAsset) => (k === undefined ? /^tower_[abc]$/.test(name) : k !== keyOf(json));
/** 解出来的几何和 asset.ts 的 normalize() 同一种格式，可以直接进 BatchedMesh。给了 json 就先核对校验值，对不上就抛错，什么都不登记 */
export function parse(b: ArrayBuffer, pack = '', json?: BuildingAsset): Map<string, THREE.BufferGeometry> {
  const hl = new DataView(b).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, hl))) as { v: number; m: [string, number, number][]; e?: [string, number, number][]; r?: number[]; k?: number }, out = new Map<string, THREE.BufferGeometry>(); if (H.v !== 2) throw new Error('版本不对'); if (json && stale(pack, H.k, json)) throw new Error(`断口是照旧模型做的（包里 ${H.k ?? '没有校验值'}，现在 ${keyOf(json)}），整包不用，要重跑 assets-src/ruin/build.sh`);
  let nv = 0, ni = 0; for (const m of H.m) { nv += m[1]; ni += m[2]; } let o = 4 + hl; const cut = (bytes: number) => { const at = o; o += (bytes + 3) & ~3; return at; };
  const P = new Int16Array(b, cut(nv * 6), nv * 3), N = new Int8Array(b, cut(nv * 3), nv * 3), U = new Int16Array(b, cut(nv * 4), nv * 2), L = new Uint8Array(b, cut(nv), nv), S = new Uint16Array(b, cut(nv * 2), nv), C = new Uint8Array(b, cut(nv * 4), nv * 4), I = new Uint16Array(b, cut(ni * 2), ni);
  let v = 0, i = 0; for (const [name, n, k] of H.m) {
    const p = new Float32Array(n * 3), q = new Int16Array(n * 4), u = new Float32Array(n * 2), l = new Float32Array(n * 2), c = new Uint8Array(n * 4), x = new Uint32Array(k), v3 = v * 3, v2 = v * 2, v4 = v * 4; let px = 0, py = 0, pz = 0, uu = 0, uv = 0, hi = 0;
    for (let a = 0, a3 = 0, a4 = 0; a < n; a++, a3 += 3, a4 += 4) {
      px += P[v3 + a]; py += P[v3 + n + a]; pz += P[v3 + 2 * n + a]; const X = px / 4096, Y = py / 4096, Z = pz / 4096; p[a3] = X; p[a3 + 1] = Y; p[a3 + 2] = Z; uu += U[v2 + a]; uv += U[v2 + n + a];
      const nx = N[v3 + a], ny = N[v3 + n + a], nz = N[v3 + 2 * n + a], s = 32767 / Math.sqrt(nx * nx + ny * ny + nz * nz || 1); q[a4] = nx * s; q[a4 + 1] = ny * s; q[a4 + 2] = nz * s;
      const w = L[v + a], lay = w & 63, ax = w >> 6; if (ax) { u[a * 2] = ax === 1 ? Z : X; u[a * 2 + 1] = ax === 2 ? Z : Y; } else { const r = lay >= 27 && lay <= 29 ? 1 / 32000 : 1 / 2000; u[a * 2] = uu * r; u[a * 2 + 1] = uv * r; }
      l[a * 2] = lay; l[a * 2 + 1] = S[v + a] / 65535; c[a4] = C[v4 + a]; c[a4 + 1] = C[v4 + n + a]; c[a4 + 2] = C[v4 + 2 * n + a]; c[a4 + 3] = C[v4 + 3 * n + a];
    }
    for (let a = 0; a < k; a++) { const w = hi - I[i + a]; x[a] = w; if (w === hi) hi++; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(q, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(l, 2)); g.setAttribute('color', new THREE.BufferAttribute(c, 4, true)); g.setIndex(new THREE.BufferAttribute(x, 1));
    out.set(name, g); v += n; i += k;
  }
  if (H.e && H.r) edges.set(pack, { mesh: H.e, rows: H.r }); /* 全解完了才登记：包截断的话上面就抛错，整包都不用 */ return out;
}

/** 取一个包，解开 gzip；没有就给 null */
export async function fetchBin(name: string): Promise<ArrayBuffer | null> {
  const r = await fetch(`${import.meta.env.BASE_URL}assets/ruin/${name}.bin`); if (!r.ok || (r.headers.get('content-type') ?? '').includes('html')) return null;
  // 托管的服务器有的会自己解一层压缩，看头两个字节再决定
  const b = await r.arrayBuffer(), h = new Uint8Array(b, 0, Math.min(2, b.byteLength)); return h[0] === 0x1f && h[1] === 0x8b ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b;
}
/** 换掉 geo 里同名的碎块，多出来的远处版（名字加 _l）和断茬（edge.ts 用）一起放进去。没有这栋楼的文件就什么都不做，照旧用原来的 */
export async function swap(name: string, geo: Map<string, THREE.BufferGeometry>, json: BuildingAsset) {
  if (!on || !cut(name)) return; try { const b = await fetchBin(name); if (b) for (const [n, g] of parse(b, name, json)) geo.set(n, g); } catch (e) { console.warn(`断口网格 ${name} 读不了，用原来的：${String(e)}`); }
}
/** 做过断口的楼。别的资产（车、招牌、街道物件）不去问，省得控制台一排 404 */ export const cut = (name: string) => /^(zakkyo|tower)_[abc]$|^rail_segment$/.test(name);
/** 有远处版就给出名字 */
export const low = (geo: Map<string, unknown>, mesh: string) => (on && geo.has(mesh + '_l') ? mesh + '_l' : undefined);
