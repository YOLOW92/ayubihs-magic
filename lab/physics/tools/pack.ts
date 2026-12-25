// 把 public/assets 里物理用得到的东西打成一个小文件（data/city.pack）：资产定义、凸包点、摆放表、地面高度、静态盒子。本机跑，几秒钟。
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { toDef } from '#src/destruction/asset';
import type { BuildingAsset } from '#src/core/contracts';
import layout from '#src/city/layout.json';
import * as THREE from 'three';
declare const __SRC_TAG__: string;
const dir = 'public/assets/city/', sky = 'public/assets/skyline/', J = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
/** GLB 里按节点名取位置（多个图元时游戏只拿第一个，这里也一样） */
function glb(file: string) {
  const b = readFileSync(file), n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n).toString()), bin = b.subarray(20 + n + 8), M: THREE.Matrix4[] = [], out = new Map<string, () => THREE.BufferGeometry>();
  const walk = (i: number, up: THREE.Matrix4) => { const q = g.nodes[i], m = new THREE.Matrix4(); if (q.matrix) m.fromArray(q.matrix); else m.compose(new THREE.Vector3(...(q.translation ?? [0, 0, 0])), new THREE.Quaternion(...(q.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(q.scale ?? [1, 1, 1]))); M[i] = m.premultiply(up);
    if (q.mesh !== undefined && !out.has(q.name)) out.set(q.name, () => { const a = g.accessors[g.meshes[q.mesh].primitives[0].attributes.POSITION], v = g.bufferViews[a.bufferView], st = v.byteStride ?? 12, o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), p = new Float32Array(a.count * 3); if (a.componentType !== 5126) throw new Error(file + ' 位置不是 float'); for (let k = 0; k < a.count; k++) for (let c = 0; c < 3; c++) p[k * 3 + c] = bin.readFloatLE(o + k * st + c * 4); return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)).applyMatrix4(M[i]); }); for (const c of q.children ?? []) walk(c, M[i]); };
  for (const i of g.scenes[g.scene ?? 0].nodes) walk(i, new THREE.Matrix4()); return out;
}
const defs: Record<string, unknown> = {}; let hulls = 0, rail = { top: 0, off: 0 };
for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) {
  const a = J(dir + f) as BuildingAsset & { railY?: number; trackX?: number }; if (!a.protos) continue; const need = Object.values(a.protos).filter(p => p.collider === 'hull').map(p => p.mesh), geo = new Map<string, THREE.BufferGeometry>();
  if (need.length) { const g = glb(dir + (a.glb || f.replace('.json', '.glb')).split('/').pop()); for (const n of need) { const m = g.get(n); if (m) geo.set(n, m()); else console.warn(f, '没有网格', n); } }
  const d = toDef(a, geo); hulls += d.protos.filter(p => p.hull).length; defs[f.slice(0, -5)] = { ...d, pieces: [...d.pieces], anchored: [...d.anchored], links: [...d.links], protos: d.protos.map(p => ({ ...p, hull: p.hull && [...p.hull] })) }; if (f === 'rail_segment.json') rail = { top: a.railY ?? a.size[1] - 1.1, off: a.trackX ?? 0 };
}
const m = J(sky + 'ground.json'), h = readFileSync(sky + 'height.bin'), head = Buffer.from(JSON.stringify({ tag: __SRC_TAG__, defs, layout, colliders: J(sky + 'colliders.json'), ground: { R: m.R, heightN: m.heightN, heightStep: m.heightStep }, train: rail })), len = Buffer.alloc(8); len.writeUInt32LE(head.length, 0); len.writeUInt32LE(h.length, 4);
mkdirSync('lab/physics/data', { recursive: true }); writeFileSync('lab/physics/data/city.pack', Buffer.concat([len, head, h])); console.log(`资产 ${Object.keys(defs).length} 种，凸包 ${hulls} 个，${((head.length + h.length) / 1048576).toFixed(1)}MB → lab/physics/data/city.pack`);
