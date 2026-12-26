// 读资产：JSON + GLB → 几何（给画面）和 AssetDef（给物理线程）。读不到就用程序生成的顶上，别让整个游戏起不来
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BuildingAsset } from '../core/contracts';
import { KINDS, MATS, type AssetDef } from './defs';
import { testBuilding, testCar } from './testAsset';
import { oldTowers } from '../core/flags';
import { cut, edges, on as ruinOn, swap } from './ruin/load';
import { bitsAsset, isBits } from './ruin/bits';
import { CITY, heads, sumOf, type Shape } from '../load/heads';
import { cellsOf, type Cells } from '../load/cells';

/** pack：打包时算好的（形状目录、包围球、分层），有它就不读 GLB，geo 是空的 */
export interface Pack { url: string; nv: number; ni: number; shapes: Record<string, Shape>; balls: Record<string, number[]>; cells: Cells }
export interface Loaded { json: BuildingAsset; def: AssetDef; geo: Map<string, THREE.BufferGeometry>; pack?: Pack }
const cache = new Map<string, Promise<Loaded>>();
/** packed：几何由载入线程填（整个街区用）；调试场景照旧读 GLB */
export function loadAsset(name: string, packed = false): Promise<Loaded> { const k = packed ? name + '#' : name; let p = cache.get(k); if (!p) cache.set(k, p = read(name, packed)); return p; }

async function read(name: string, packed: boolean): Promise<Loaded> {
  if (oldTowers && /^tower_[abc]$/.test(name)) name += '0'; // 原来那三栋不进载入包，下面自动去读 GLB
  // 做过断口的楼另有一份包（名字加 ~r），断口、断茬、鼓柱子的形状都在里面；geo 里只放名字，view 按名字分位置
  const H = packed ? await heads() : null, h = H && ((ruinOn && H.assets[name + '~r']) || H.assets[name]);
  if (H && h && ruinOn && !h.edge && cut(name)) console.warn(`${name}: 载入包里没有它的断口（打包时对不上或没做），用普通碎块`);
  if (H && h) { const def = toDef(h.json, undefined, h.hull), cells = cellsOf(h.json, def), f = H.files[h.geo]; if (sumOf(cells.floors) === h.sum) { if (h.edge) edges.set(name, h.edge); return { json: h.json, def, geo: new Map(h.edge ? Object.keys(f.shapes).map(n => [n, { packed: n } as unknown as THREE.BufferGeometry]) : []), pack: { url: CITY + h.geo, nv: f.nv, ni: f.ni, shapes: f.shapes, balls: h.cells, cells } }; } console.warn(`${name}: 分层办法和打包时不一样了，照旧读 GLB。重新跑一次打包`); }
  let made: { asset: BuildingAsset; meshes: Map<string, THREE.BufferGeometry> } | null = name === 'testbuilding' ? testBuilding() : name === 'testcar' ? testCar() : isBits(name) ? await bitsAsset() : null;
  if (!made) {
    try {
      const base = `${import.meta.env.BASE_URL}assets/city/`, r = await fetch(`${base}${name}.json`); if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error('没有这个资产'); const asset = await r.json() as BuildingAsset;
      const g = await new GLTFLoader().loadAsync(base + (asset.glb || `${name}.glb`).split('/').pop()!);
      made = { asset, meshes: collect(g) };
    } catch (e) { console.warn(`资产 ${name} 读不到，先用测试件顶上：${String(e)}`); made = /car|taxi|bus|truck|van|vend|rail|sign|light|pole|bag|bin/.test(name) ? testCar() : testBuilding(); }
  }
  const { asset, meshes } = made, geo = new Map<string, THREE.BufferGeometry>(), get = (n: string) => meshes.get(n) ?? meshes.get(THREE.PropertyBinding.sanitizeNodeName(n));
  for (const p of Object.values(asset.protos)) for (const n of [p.mesh, ...(p.lod && get(p.lod) ? [p.lod] : []), ...p.chunks.map(c => c.mesh)]) { if (geo.has(n)) continue; const g = get(n); if (!g) { console.warn(`${asset.name}: GLB 里没有网格 ${n}`); geo.set(n, normalize(new THREE.BoxGeometry(...(p.half.map(h => h * 2) as [number, number, number])))); } else geo.set(n, normalize(g)); }
  await swap(asset.name, geo, asset); return { json: asset, def: toDef(asset, geo), geo };
}

/** GLB 里按名字取的几何 */
export function collect(g: { scene: THREE.Group }) {
  const meshes = new Map<string, THREE.BufferGeometry>(); g.scene.updateMatrixWorld(true);
  g.scene.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; const q = m.matrixWorld.elements.every((v, i) => Math.abs(v - (i % 5 ? 0 : 1)) < 1e-6) ? m.geometry : m.geometry.clone().applyMatrix4(m.matrixWorld); meshes.set(m.name, q); if (m.parent && m.parent !== g.scene && !meshes.has(m.parent.name)) meshes.set(m.parent.name, q); }); return meshes;
}
/** 统一顶点格式：同一个 BatchedMesh 里属性必须一样 */
export function normalize(g: THREE.BufferGeometry) {
  const n = g.attributes.position.count, o = new THREE.BufferGeometry(), f = (name: string, w: number, d: number[]) => { const a = g.attributes[name] as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined; if (a && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.itemSize === w && a.array instanceof Float32Array && a.array.length === n * w) return a.array; /* 格式本来就对，直接用，不抄 */ const r = new Float32Array(n * w); if (!a) { for (let i = 0; i < n; i++) for (let k = 0; k < w; k++) r[i * w + k] = d[k]; return r; }
    // 直接搬数组，不逐个调 getComponent：几百万个顶点差一秒多
    const il = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : null, A = (il ? il.array : a.array) as Float32Array, st = il ? il.stride : a.itemSize, off = il ? (a as THREE.InterleavedBufferAttribute).offset : 0, m = Math.min(w, a.itemSize), q = !a.normalized ? 1 : (A as unknown) instanceof Float32Array ? 1 : 1 / (2 ** (Object(A).BYTES_PER_ELEMENT * 8 - (/^Int/.test(Object(A).constructor.name) ? 1 : 0)) - 1);
    for (let i = 0; i < n; i++) { const o = i * st + off; for (let k = 0; k < m; k++) r[i * w + k] = A[o + k] * q; for (let k = m; k < w; k++) r[i * w + k] = d[k]; } return r; };
  if (!g.attributes.normal) g.computeVertexNormals(); const nn = f('normal', 3, [0, 1, 0]), i16 = new Int16Array(n * 4), ca = g.attributes.color as THREE.BufferAttribute | undefined, same = ca && ca.array instanceof Uint8Array && ca.normalized && ca.itemSize === 4 && ca.array.length === n * 4, u8 = same ? ca.array as Uint8Array : new Uint8Array(n * 4); for (let i = 0, j = 0, o = 0; i < n; i++, j += 3, o += 4) { i16[o] = nn[j] * 32767; i16[o + 1] = nn[j + 1] * 32767; i16[o + 2] = nn[j + 2] * 32767; } if (!same) { const c = f('color', 4, [1, 0.2, 0, 0.5]); for (let i = 0; i < n * 4; i++) u8[i] = Math.round(Math.max(0, Math.min(1, c[i])) * 255); }
  o.setAttribute('position', new THREE.BufferAttribute(f('position', 3, [0, 0, 0]), 3)); o.setAttribute('normal', new THREE.BufferAttribute(i16, 4, true)); o.setAttribute('uv', new THREE.BufferAttribute(f('uv', 2, [0, 0]), 2)); o.setAttribute('uv1', new THREE.BufferAttribute(f('uv1', 2, [0, 0.5]), 2)); o.setAttribute('color', new THREE.BufferAttribute(u8, 4, true));
  const ix = new Uint32Array(g.index ? g.index.count : n); if (g.index) ix.set(g.index.array as Uint32Array); else for (let i = 0; i < ix.length; i++) ix[i] = i; o.setIndex(new THREE.BufferAttribute(ix, 1)); return o;
}
/** 把一层里所有构件按各自位姿并成一个网格：楼还完整时一层只画一次 */
export function merge(L: { g: THREE.BufferGeometry; t: ArrayLike<number> }[]) {
  let nv = 0, ni = 0; for (const { g } of L) { nv += g.attributes.position.count; ni += g.index!.count; } const pos = new Float32Array(nv * 3), nor = new Int16Array(nv * 4), uv = new Float32Array(nv * 2), uv1 = new Float32Array(nv * 2), col = new Uint8Array(nv * 4), idx = new Uint32Array(ni); let v = 0, i = 0; const q = new THREE.Quaternion(), p = new THREE.Vector3();
  for (const { g, t } of L) {
    const P = g.attributes.position.array, N = g.attributes.normal.array, n = g.attributes.position.count; q.set(t[3], t[4], t[5], t[6]);
    for (let k = 0; k < n; k++) { p.set(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]).applyQuaternion(q); pos[(v + k) * 3] = p.x + t[0]; pos[(v + k) * 3 + 1] = p.y + t[1]; pos[(v + k) * 3 + 2] = p.z + t[2]; p.set(N[k * 4], N[k * 4 + 1], N[k * 4 + 2]).applyQuaternion(q); nor[(v + k) * 4] = p.x; nor[(v + k) * 4 + 1] = p.y; nor[(v + k) * 4 + 2] = p.z; }
    uv.set(g.attributes.uv.array as Float32Array, v * 2); uv1.set(g.attributes.uv1.array as Float32Array, v * 2); col.set(g.attributes.color.array as Uint8Array, v * 4); const X = g.index!.array; for (let k = 0; k < X.length; k++) idx[i + k] = X[k] + v; v += n; i += X.length;
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); o.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); o.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2)); o.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); o.setIndex(new THREE.BufferAttribute(idx, 1)); return o;
}

export function toDef(a: BuildingAsset, meshes?: Map<string, THREE.BufferGeometry>, hulls?: Record<string, number[]>): AssetDef {
  const names = Object.keys(a.protos), id = new Map(names.map((n, i) => [n, i])), pieces = new Float32Array(a.pieces.length * 9), anchored = new Uint8Array(a.pieces.length), links = new Float32Array(a.links.length * 3);
  a.pieces.forEach((p, i) => { const k = id.get(p.p); if (k === undefined) throw new Error(`${a.name}: 没有原型 ${p.p}`); pieces.set([k, ...p.t, ...(p.q ?? [0, 0, 0, 1]), p.floor], i * 9); anchored[i] = p.anchored ? 1 : 0; }); a.links.forEach((l, i) => links.set(l, i * 3));
  return { name: a.name, size: a.size, pieces, anchored, links, protos: names.map(n => { const p = a.protos[n]; return { kind: KINDS.indexOf(p.kind as never), mat: MATS.indexOf(p.mat), half: p.half, mass: p.mass, toughness: p.toughness, collider: p.collider === 'box' ? 0 : p.collider === 'hull' ? 1 : 2, hull: hulls?.[n] ? new Float32Array(hulls[n]) : p.collider === 'hull' && meshes?.get(p.mesh) ? hullPoints(meshes.get(p.mesh)!) : undefined, chunks: p.chunks.map(c => ({ pos: c.pos, half: c.half, mass: c.mass })) }; }) };
}
/** 凸包用的点：各方向最远的若干个就够了 */
function hullPoints(g: THREE.BufferGeometry): Float32Array {
  const p = g.attributes.position, out = new Map<number, number[]>(), n = 48; for (let k = 0; k < n; k++) { const y = 1 - (2 * k + 1) / n, r = Math.sqrt(1 - y * y), a = k * 2.399963, dx = Math.cos(a) * r, dz = Math.sin(a) * r; let best = -1e9, bi = 0; for (let i = 0; i < p.count; i++) { const d = p.getX(i) * dx + p.getY(i) * y + p.getZ(i) * dz; if (d > best) { best = d; bi = i; } } out.set(bi, [p.getX(bi), p.getY(bi), p.getZ(bi)]); } return new Float32Array([...out.values()].flat());
}
