// 不等真资产也能测的楼和车：程序生成，和 public/assets/city 走同一套格式（JSON 结构 + 按名字取的几何）
import * as THREE from 'three';
import type { BuildingAsset, MatKind, V3 } from '../core/contracts';
import { mulberry } from './sim/math';

export type Face = { v: V3[]; n: V3; cut: boolean };
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function boxFaces(h: V3): Face[] {
  const F: Face[] = []; for (let a = 0; a < 3; a++) for (const s of [-1, 1]) { const b = (a + 1) % 3, c = (a + 2) % 3, q: V3[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => { const p: V3 = [0, 0, 0]; p[a] = s * h[a]; p[b] = x * h[b]; p[c] = y * h[c]; return p; }); if (s < 0) q.reverse(); const n: V3 = [0, 0, 0]; n[a] = s; F.push({ v: q, n, cut: false }); } return F;
}
/** 保留 dot(n,x) <= d 的一侧，切口补成新面 */
export function clip(F: Face[], n: V3, d: number): Face[] {
  const out: Face[] = [], cap: V3[] = [];
  for (const f of F) {
    const v: V3[] = []; for (let i = 0; i < f.v.length; i++) { const a = f.v[i], b = f.v[(i + 1) % f.v.length], da = dot(n, a) - d, db = dot(n, b) - d; if (da <= 1e-7) v.push(a); if ((da < -1e-7 && db > 1e-7) || (da > 1e-7 && db < -1e-7)) { const t = da / (da - db), p: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; v.push(p); cap.push(p); } }
    if (v.length >= 3) out.push({ v, n: f.n, cut: f.cut });
  }
  if (cap.length >= 3) {
    const u: V3[] = []; for (const p of cap) if (!u.some(q => Math.hypot(...sub(p, q)) < 1e-5)) u.push(p);
    if (u.length >= 3) { const c: V3 = [0, 1, 2].map(k => u.reduce((s, p) => s + p[k], 0) / u.length) as V3, x = sub(u[0], c), y = cross(n, x); u.sort((p, q) => Math.atan2(dot(sub(p, c), y), dot(sub(p, c), x)) - Math.atan2(dot(sub(q, c), y), dot(sub(q, c), x))); out.push({ v: u, n, cut: true }); }
  } return out;
}
function geom(F: Face[], off: V3, layer: number, cutLayer: number, seed: number, emit = 0): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], uv1: number[] = [], col: number[] = [], idx: number[] = [];
  for (const f of F) { const a = Math.abs(f.n[0]) > 0.7 ? [2, 1] : Math.abs(f.n[1]) > 0.7 ? [0, 2] : [0, 1], b = pos.length / 3; for (const p of f.v) { pos.push(p[0] - off[0], p[1] - off[1], p[2] - off[2]); nor.push(...f.n); uv.push(p[a[0]], p[a[1]]); uv1.push(f.cut ? cutLayer : layer, seed); col.push(f.cut ? 0.75 : 1, f.cut ? 0.1 : 0.3, f.cut ? 0 : emit, f.cut ? 0 : 0.7); } for (let i = 2; i < f.v.length; i++) idx.push(b, b + i - 1, b + i); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); return g;
}
type Built = { asset: BuildingAsset; meshes: Map<string, THREE.BufferGeometry> };
function kit(name: string, size: V3, seed: number) {
  const rnd = mulberry(seed), meshes = new Map<string, THREE.BufferGeometry>(), asset: BuildingAsset = { name, glb: '', size, protos: {}, pieces: [], links: [] };
  const proto = (id: string, kind: BuildingAsset['protos'][string]['kind'], mat: MatKind, half: V3, density: number, toughness: number, chunks: number, layer: number, cut = 2, emit = 0) => {
    const box = boxFaces(half), vol = 8 * half[0] * half[1] * half[2], s = rnd(); meshes.set(id, geom(box, [0, 0, 0], layer, cut, s, emit)); const list: BuildingAsset['protos'][string]['chunks'] = [];
    if (chunks) {
      const pts: V3[] = []; for (let i = 0; i < chunks; i++) { let best: V3 = [0, 0, 0], bd = -1; for (let t = 0; t < 14; t++) { const p = half.map(h => (rnd() * 2 - 1) * h * 0.92) as V3; let d = 1e9; for (const q of pts) d = Math.min(d, Math.hypot(...sub(p, q))); if (d > bd) { bd = d; best = p; } } pts.push(best); }
      pts.forEach((p, i) => {
        let F = box; pts.forEach((q, j) => { if (i === j) return; const n = sub(q, p), l = Math.hypot(...n); n[0] /= l; n[1] /= l; n[2] /= l; const m: V3 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]; F = clip(F, n, dot(n, m)); });
        if (F.length < 4) return; const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9]; for (const f of F) for (const v of f.v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
        const c = lo.map((v, k) => (v + hi[k]) / 2) as V3; let V = 0; for (const f of F) for (let k = 2; k < f.v.length; k++) V += dot(sub(f.v[0], c), cross(sub(f.v[k - 1], c), sub(f.v[k], c))) / 6; const m = `${id}.${i}`; meshes.set(m, geom(F, c, layer, cut, s, emit)); list.push({ mesh: m, pos: c, half: lo.map((v, k) => (hi[k] - v) / 2) as V3, mass: Math.abs(V) * density });
      });
    }
    asset.protos[id] = { mesh: id, kind, mat, half, mass: vol * density, toughness, collider: 'box', chunks: list };
  };
  const add = (p: string, t: V3, floor: number, anchored = false) => { asset.pieces.push(anchored ? { p, t, floor, anchored } : { p, t, floor }); return asset.pieces.length - 1; }, link = (a: number, b: number, k: number) => { if (a >= 0 && b >= 0) asset.links.push([a, b, k]); };
  return { proto, add, link, out: { asset, meshes } as Built };
}

/** 六层、三跨乘两跨的框架楼，三百多个构件 */
export function testBuilding(floors = 6, nx = 2, nz = 3): Built {
  const bx = 4.5, bz = 4.3, T = 0.2, C = 0.275, Bh = 0.22, W = nx * bx, D = nz * bz, k = kit('testbuilding', [W + 1, 3.8 + 3.2 * (floors - 1) + 3, D + 1], 11), H = (f: number) => (f ? 3.2 : 3.8), Y = (f: number) => (f ? 3.8 + 3.2 * (f - 1) : 0);
  for (const g of [0, 1]) {
    const h = H(g) - T, wh = h - 2 * Bh; k.proto('col' + g, 'column', 'concrete', [C, h / 2, C], 2400, 3, 5, 0); k.proto('wx' + g, 'wall', 'tile', [bx / 2 - C, wh / 2, 0.08], 2100, 1, 7, 4); k.proto('wz' + g, 'wall', 'concrete', [0.08, wh / 2, bz / 2 - C], 2100, 1, 7, 1); k.proto('sill' + g, 'wall', 'tile', [bx / 2 - C, 0.45, 0.08], 2100, 0.9, 4, 5); k.proto('gx' + g, 'glass', 'glass', [bx / 2 - C, (wh - 0.9) / 2, 0.012], 2500, 0.1, 0, 29);
  }
  k.proto('slab', 'slab', 'concrete', [bx / 2, T / 2, bz / 2], 2400, 1.7, 8, 23); k.proto('beamx', 'beam', 'concrete', [bx / 2 - C, Bh, 0.16], 2400, 2.2, 4, 0); k.proto('beamz', 'beam', 'concrete', [0.16, Bh, bz / 2 - C], 2400, 2.2, 4, 0);
  k.proto('ac', 'prop', 'steel', [0.4, 0.35, 0.18], 380, 0.3, 0, 8); k.proto('tank', 'prop', 'steel', [1, 1, 1], 260, 0.8, 5, 9, 9); k.proto('sign', 'sign', 'steel', [0.08, 1.4, 0.5], 330, 0.4, 0, 27, 9, 0.9); k.proto('parapet', 'wall', 'concrete', [bx / 2, 0.5, 0.08], 2100, 0.9, 4, 0);
  const cols: number[][] = [], x = (i: number) => -W / 2 + i * bx, z = (j: number) => -D / 2 + j * bz; let below: number[] = [];
  for (let f = 0; f < floors; f++) {
    const g = f ? 1 : 0, h = H(g) - T, y0 = Y(f), yc = y0 + h / 2, yt = y0 + h, c: number[] = []; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const p = k.add('col' + g, [x(i), yc, z(j)], f, f === 0); c.push(p); for (let a = -1; a <= 0; a++) for (let b = -1; b <= 0; b++) if (f && i + a >= 0 && i + a < nx && j + b >= 0 && j + b < nz) k.link(p, below[(j + b) * nx + i + a], 1200); } cols.push(c);
    const at = (i: number, j: number) => c[j * (nx + 1) + i], slab: number[] = []; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const s = k.add('slab', [x(i) + bx / 2, yt + T / 2, z(j) + bz / 2], f + 1); slab.push(s); for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) k.link(at(i + a, j + b), s, 1500); if (i) k.link(s, slab[j * nx + i - 1], 700); if (j) k.link(s, slab[(j - 1) * nx + i], 700); }
    const wallTo = (w: number, s1: number, s0: number) => { k.link(w, s1, 100); if (f) k.link(w, s0, 100); };
    for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) { const b = k.add('beamx', [x(i) + bx / 2, yt - Bh, z(j)], f); k.link(b, at(i, j), 900); k.link(b, at(i + 1, j), 900); if (j < nz) k.link(b, slab[j * nx + i], 500); if (j) k.link(b, slab[(j - 1) * nx + i], 500);
      if (j === 0 || j === nz) { const jj = j ? nz - 1 : 0, wh = h - 2 * Bh; if (j === 0 && i === 0) { const w = k.add('wx' + g, [x(i) + bx / 2, y0 + wh / 2, z(j)], f, !f); wallTo(w, b, below[jj * nx + i] ?? -1); } else { const w = k.add('sill' + g, [x(i) + bx / 2, y0 + 0.45, z(j)], f, !f); if (f) k.link(w, below[jj * nx + i], 100); k.link(w, at(i, j), 60); k.link(w, at(i + 1, j), 60); const q = k.add('gx' + g, [x(i) + bx / 2, y0 + 0.9 + (wh - 0.9) / 2, z(j)], f); k.link(q, w, 8); k.link(q, b, 8); } } }
    for (let j = 0; j < nz; j++) for (let i = 0; i <= nx; i++) { const b = k.add('beamz', [x(i), yt - Bh, z(j) + bz / 2], f); k.link(b, at(i, j), 900); k.link(b, at(i, j + 1), 900); if (i < nx) k.link(b, slab[j * nx + i], 500); if (i) k.link(b, slab[j * nx + i - 1], 500); if (i === 0 || i === nx) { const wh = h - 2 * Bh, w = k.add('wz' + g, [x(i), y0 + wh / 2, z(j) + bz / 2], f, !f); wallTo(w, b, below[j * nx + (i ? nx - 1 : 0)] ?? -1); if (f && i === nx) { const a = k.add('ac', [x(i) + 0.08 + 0.4, y0 + 0.9, z(j) + bz / 2], f); k.link(a, w, 6); } } }
    if (f > 0 && f < 4) { const s = k.add('sign', [x(nx) - 0.2, y0 + 1.5, z(nz) + 0.6], f); k.link(s, at(nx, nz), 12); }
    below = slab;
    if (f === floors - 1) { for (const j of [0, nz]) for (let i = 0; i < nx; i++) { const p = k.add('parapet', [x(i) + bx / 2, yt + T + 0.5, z(j) + (j ? -0.08 : 0.08)], f + 1); k.link(p, slab[(j ? nz - 1 : 0) * nx + i], 90); } const t = k.add('tank', [x(0) + 1.6, yt + T + 1, z(1)], f + 1); k.link(t, slab[0], 20); }
  }
  return k.out;
}
/** 盒子车，约 1.3 吨 */
export function testCar(): Built {
  const k = kit('testcar', [1.8, 1.5, 4.3], 5); k.proto('body', 'prop', 'car', [0.86, 0.3, 2.1], 230, 2.6, 0, 21); k.proto('cab', 'prop', 'car', [0.72, 0.27, 1.05], 90, 1.4, 0, 21); k.proto('wheel', 'prop', 'plastic', [0.11, 0.31, 0.31], 260, 0.9, 0, 20); k.proto('win', 'glass', 'glass', [0.66, 0.2, 0.012], 2500, 0.1, 0, 29);
  const b = k.add('body', [0, 0.62, 0], 0), c = k.add('cab', [0, 1.19, -0.15], 0); k.link(b, c, 40); for (const x of [-0.8, 0.8]) for (const z of [-1.35, 1.35]) k.link(b, k.add('wheel', [x, 0.31, z], 0), 15); for (const z of [-1.215, 0.915]) k.link(c, k.add('win', [0, 1.2, z], 0), 2); return k.out;
}
