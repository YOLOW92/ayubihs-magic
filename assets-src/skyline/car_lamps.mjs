// 车灯自带电瓶，停电不灭：把车类 GLB 里发光镜片（31 层、COLOR_0.b > 0.3）的种子写成 (桶号 + 0.25) / 8，渲染材质按这个小数认。
// 顺带把车窗玻璃的 COLOR_0.b 写成透过率 0.64，渲染材质据此做抖动透明，看得见车厢里面。
// 原地改写，可重复跑。重新生成过汽车、公交之后要再跑一次：node assets-src/skyline/car_lamps.mjs
import fs from 'fs';
const D = new URL('../../public/assets/city/', import.meta.url).pathname, T = { 5126: Float32Array, 5123: Uint16Array, 5121: Uint8Array };
for (const f of fs.readdirSync(D).filter(f => /^(car_|bus\.).*glb$/.test(f))) {
  const r = fs.readFileSync(D + f), jl = r.readUInt32LE(12), J = JSON.parse(r.subarray(20, 20 + jl)), base = 28 + jl; let n = 0;
  const acc = i => { const x = J.accessors[i], v = J.bufferViews[x.bufferView], A = T[x.componentType], k = { VEC2: 2, VEC3: 3, VEC4: 4 }[x.type], step = v.byteStride ?? k * A.BYTES_PER_ELEMENT, o = base + (v.byteOffset ?? 0) + (x.byteOffset ?? 0), max = A === Float32Array ? 1 : A === Uint16Array ? 65535 : 255; return { count: x.count, max, at: (i, c) => o + i * step + c * A.BYTES_PER_ELEMENT, get(i, c) { const p = this.at(i, c); return A === Float32Array ? r.readFloatLE(p) : A === Uint16Array ? r.readUInt16LE(p) : r[p]; }, set(i, c, q) { const p = this.at(i, c); if (A === Float32Array) r.writeFloatLE(q, p); else if (A === Uint16Array) r.writeUInt16LE(Math.round(q * max), p); else r[p] = Math.round(q * max); } }; };
  const A = JSON.parse(fs.readFileSync(D + f.replace('.glb', '.json'))), pane = new Set(Object.values(A.protos).filter(p => p.kind === 'glass' && f.startsWith('car_')).map(p => p.mesh)); let w = 0;
  for (const m of J.meshes) for (const p of m.primitives) { const L = acc(p.attributes.TEXCOORD_1), C = acc(p.attributes.COLOR_0); if (pane.has(m.name)) { for (let i = 0; i < L.count; i++) if (Math.round(L.get(i, 0)) === 31 && Math.abs(C.get(i, 2) / C.max - 0.64) > 0.01) { C.set(i, 2, 0.64); w++; } continue; } for (let i = 0; i < L.count; i++) if (Math.round(L.get(i, 0)) === 31 && C.get(i, 2) / C.max > 0.3) { const s = L.get(i, 1), q = (Math.floor(s * 8 + 1e-4) + 0.25) / 8; if (Math.abs(q - s) > 1e-5) { L.set(i, 1, q); n++; } } }
  if (n + w) fs.writeFileSync(D + f, r); console.log(f, '灯', n, '窗', w);
}
// 电车车身的低面数版把红色腰带减成了锯齿，站在街上四十米外就看得见破烂的边。车身四段不用低面数版（全车队多约 6 万三角形），转向架、空调、受电弓照旧。
{ const f = D + 'train_car.json', J = JSON.parse(fs.readFileSync(f)); let n = 0; for (const [k, p] of Object.entries(J.protos)) if (/^seg_/.test(k) && p.lod) { delete p.lod; n++; } if (n) fs.writeFileSync(f, JSON.stringify(J)); console.log('train_car.json', n, '段车身改用细模'); }
