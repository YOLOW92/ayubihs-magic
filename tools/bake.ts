// 打包时跑一次：读 public/assets/city 的 JSON 和 GLB，写 heads.json 和 <名>.geo。用的就是游戏里 asset.ts 那套读法，结果逐字节一样
//   node 产物.mjs <public/assets/city> <输出目录>    做过断口的楼（public/assets/ruin/<名>.bin）多写一份，名字加 ~r，网址 ruin=0 时用不带的那份。断口和现在的模型对不上就告警、不写那一份
//   原来那三栋大楼（tower_?0，网址 towers=0 才用）不进包，运行时读 GLB
import { gunzipSync } from 'node:zlib';
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BuildingAsset } from '../src/core/contracts';
import { collect, normalize, toDef, merge } from '../src/destruction/asset';
import { edges, parse } from '../src/destruction/ruin/load';
import { blob, blobBytes, bounds } from '../src/load/geo';
import { cellsOf } from '../src/load/cells';
import { sumOf, type Heads, type Shape } from '../src/load/heads';
const [IN, OUT] = process.argv.slice(2), t0 = Date.now(), H: Heads = { v: 1, files: {}, assets: {} }; mkdirSync(OUT, { recursive: true }); const f32 = (x: number) => +Math.fround(x).toPrecision(9);
const G = new Map<string, Map<string, THREE.BufferGeometry>>(), want = new Map<string, Map<string, THREE.BufferGeometry>>(); let raw = 0, made = 0, bad = 0;
async function glb(f: string) { let m = G.get(f); if (!m) { const b = readFileSync(`${IN}/${f}`); raw += b.length; G.set(f, m = collect(await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, ''))); } return m; }
for (const f of readdirSync(IN).filter(f => f.endsWith('.json') && f !== 'heads.json' && !/^tower_[abc]0\.json$/.test(f)).sort()) {
  const json = JSON.parse(readFileSync(`${IN}/${f}`, 'utf8')) as BuildingAsset, name = f.slice(0, -5); if (!json.protos || !json.pieces) continue; const file = (json.glb || `${name}.glb`).split('/').pop()!; if (!existsSync(`${IN}/${file}`)) { console.warn(name + ' 没有 ' + file + '，不进包'); continue; }
  const M = await glb(file), cut = `${IN}/../ruin/${name}.bin`; for (const ruin of existsSync(cut) ? [false, true] : [false]) {
  let R: Map<string, THREE.BufferGeometry> | null = null; if (ruin) try { const b = readFileSync(cut), z = b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b; R = parse(new Uint8Array(z).buffer, name, json); } catch (e) { console.warn(`！${name}: 断口不进包，用普通碎块。${e instanceof Error ? e.message : String(e)}`); bad++; continue; }
  const key = ruin ? `${name}-r.glb` : file, W = want.get(key) ?? want.set(key, new Map()).get(key)!, get = (n: string) => M.get(n) ?? M.get(THREE.PropertyBinding.sanitizeNodeName(n)), geo = new Map<string, THREE.BufferGeometry>(); let miss = '';
  for (const p of Object.values(json.protos)) for (const n of [p.mesh, ...(p.lod && get(p.lod) ? [p.lod] : []), ...p.chunks.map(c => c.mesh)]) { if (geo.has(n)) continue; const g = get(n); if (!g) { miss = n; continue; } if (!W.has(n)) W.set(n, normalize(g)); geo.set(n, W.get(n)!); }
  if (miss) { console.warn(`${name}: GLB 里没有网格 ${miss}，不进包，运行时照旧读 GLB`); bad++; continue; }
  if (R) for (const [n, g] of R) { geo.set(n, g); W.set(n, g); }
  const def = toDef(json, geo), C = cellsOf(json, def), hull: Record<string, number[]> = {}, cells: Record<string, number[]> = {}; def.protos.forEach((p, i) => { if (p.hull) hull[C.names[i]] = Array.from(p.hull, f32); });
  const ball = (g: THREE.BufferGeometry) => bounds(g.attributes.position.array as Float32Array).ball, far = (p: BuildingAsset['protos'][string]) => (p.lod && geo.has(p.lod) ? p.lod : p.mesh);
  for (const [k, l] of C.floors) { if (l.length < 2) continue; const join = (q: (p: BuildingAsset['protos'][string]) => string) => merge(l.map(i => ({ g: geo.get(q(json.protos[json.pieces[i].p]))!, t: def.pieces.subarray(i * 9 + 1, i * 9 + 8) }))); cells[k] = [...ball(join(p => p.mesh)), ...(l.some(i => far(json.protos[json.pieces[i].p]) !== json.protos[json.pieces[i].p].mesh) ? ball(join(far)) : [])]; }
  H.assets[ruin ? name + '~r' : name] = { json, geo: key.replace(/\.glb$/, '.geo'), hull, cells, sum: sumOf(C.floors), ...(ruin ? { edge: edges.get(name) ?? { mesh: [], rows: [] } } : {}) }; }
}
for (const [file, W] of want) {
  let nv = 0, ni = 0; const shapes: Record<string, Shape> = {}; for (const [n, g] of W) { const a = g.attributes.position.count, b = g.index!.count; if (a > 65536) throw new Error(`${file} ${n} 顶点太多，16 位索引放不下`); shapes[n] = [nv, a, ni, b, ...(bounds(g.attributes.position.array as Float32Array).ball as [number, number, number, number])]; nv += a; ni += b; }
  const buf = new ArrayBuffer(blobBytes(nv, ni)), B = blob(buf, nv, ni); for (const [n, g] of W) { const [v, a, i] = shapes[n], A = g.attributes, N = A.normal.array; B.pos.set(A.position.array, v * 3); B.uv.set(A.uv.array, v * 2); B.uv1.set(A.uv1.array, v * 2); B.col.set(A.color.array, v * 4); for (let k = 0; k < a; k++) { if (N[k * 4 + 3]) throw new Error('法线第四个数不是 0'); for (let c = 0; c < 3; c++) B.nor[(v + k) * 3 + c] = N[k * 4 + c]; } B.idx.set(g.index!.array, i); }
  const out = file.replace(/\.glb$/, '.geo'); writeFileSync(`${OUT}/${out}`, new Uint8Array(buf)); made += buf.byteLength; H.files[out] = { nv, ni, shapes };
}
const s = JSON.stringify(H); writeFileSync(`${OUT}/heads.json`, s); made += s.length; console.log(`${Object.keys(H.assets).length} 件资产，${want.size} 份形状，GLB ${(raw / 1e6).toFixed(1)} MB → ${(made / 1e6).toFixed(1)} MB（目录 ${(s.length / 1e6).toFixed(2)} MB），没进包 ${bad} 件，带断口 ${Object.keys(H.assets).filter(n => n.endsWith('~r')).join(' ')}，${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
