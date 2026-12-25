// 花坛
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { mulberry } from '../core/bus';
import { groundY } from './ground';
/** 花坛：花岗岩围边 + 土。返回绿篱的位置 */
export function buildIslands(ctx: Ctx, rings: [number, number][][], trees: [number, number, number][]) {
  const out: { pos: V3; s: number }[] = [], pos: number[] = [], nor: number[] = [], uv: number[] = [], uv1: number[] = [], col: number[] = [], ix: number[] = [], r = mulberry(9);
  const quad = (q: V3[], n: V3, lay: number, u: [number, number][], ao: number[], open = 1) => { const o = pos.length / 3, e = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], f = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]]; if ((e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2] < 0) { q.reverse(); u.reverse(); ao.reverse(); } q.forEach((p, i) => { pos.push(...p); nor.push(...n); uv.push(...u[i]); uv1.push(lay, 0.3); col.push(ao[i], 0.45, 0, open); }); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  for (const ring of rings) {
    const pts = ring.slice(0, -1), cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length, y0 = 0.1, y1 = 0.55; let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; } const P = area > 0 ? pts.reverse() : pts; let u = 0;
    const inn = (p: [number, number], k: number): [number, number] => { const l = Math.hypot(p[0] - cx, p[1] - cz); return [cx + (p[0] - cx) * (1 - k / l), cz + (p[1] - cz) * (1 - k / l)]; };
    for (let i = 0; i < P.length; i++) {
      const b = P[i], a = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n: V3 = [-(b[1] - a[1]) / L, 0, (b[0] - a[0]) / L], flip = n[0] * ((a[0] + b[0]) / 2 - cx) + n[2] * ((a[1] + b[1]) / 2 - cz) < 0 && (n[0] *= -1, n[2] *= -1, true), ai = inn(a, 0.42), bi = inn(b, 0.42);
      // 立面是一截截预制混凝土块，块与块之间一道缝；压顶才是花岗岩
      const m = Math.max(1, Math.round(L / 0.9)), S = (t: number, y: number, o: number): V3 => [a[0] + (b[0] - a[0]) * t + n[0] * o, y, a[1] + (b[1] - a[1]) * t + n[2] * o]; quad([S(0, y0, 0), S(1, y0, 0), S(1, y1, 0), S(0, y1, 0)], n, 0, [[u, 0], [u + L, 0], [u + L, -0.45], [u, -0.45]], [0.5, 0.5, 1, 1]);
      for (let k = 0; k < m; k++) { const t = k / m, w = 0.006 / L; quad([S(Math.max(0, t - w), y0, 0.003), S(t + w, y0, 0.003), S(t + w, y1 - 0.002, 0.003), S(Math.max(0, t - w), y1 - 0.002, 0.003)], n, 0, [[0, 0], [0.012, 0], [0.012, -0.45], [0, -0.45]], [0.12, 0.12, 0.2, 0.2]); }
      quad([[a[0], y1, a[1]], [b[0], y1, b[1]], [bi[0], y1, bi[1]], [ai[0], y1, ai[1]]], [0, 1, 0], 16, [[u, 0], [u + L, 0], [u + L, 0.4], [u, 0.4]], [1, 1, 1, 1]);
      quad([[bi[0], y1 - 0.12, bi[1]], [ai[0], y1 - 0.12, ai[1]], [ai[0], y1, ai[1]], [bi[0], y1, bi[1]]], [-n[0], 0, -n[2]], 16, [[u, 0], [u + L, 0], [u + L, 0.1], [u, 0.1]], [0.6, 0.6, 0.9, 0.9]);
      quad([[ai[0], y1 - 0.1, ai[1]], [bi[0], y1 - 0.1, bi[1]], [cx, y1 - 0.02, cz], [cx, y1 - 0.02, cz]], [0, 1, 0], 30, [[ai[0], ai[1]], [bi[0], bi[1]], [cx, cz], [cx, cz]], [0.55, 0.55, 0.75, 0.75], 0.25); void flip; u += L;
      for (let t = 0; t < L; t += 0.55) for (const k of [0.85, 1.4]) { const q = inn([b[0] + (a[0] - b[0]) * t / L, b[1] + (a[1] - b[1]) * t / L], k + r() * 0.2); if (r() < 0.9 && !trees.some(T => Math.hypot(T[0] - q[0], T[1] - q[1]) < 0.7)) out.push({ pos: [q[0], y1 - 0.12, q[1]], s: 0.75 + r() * 0.4 }); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(ix); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, ctx.render.cityMaterial('opaque')); m.name = 'islands'; m.receiveShadow = m.castShadow = true; m.matrixAutoUpdate = false; ctx.render.scene.add(m); return out;
}
