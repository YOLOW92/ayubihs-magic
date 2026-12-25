// 碎石堆：塌落时成了细料的那部分材料，在地上堆出连续起伏的一片，把大碎块之间的缝填上。
// 高度由"几时、几方、落在哪"的账本累加出来，倒流时逐笔退掉。网格按 16 米一块，池子固定，用到哪块填哪块。
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { Heap } from './sim/heap';
import { pileMaterial } from './skin';

const N = 32, C = 0.5, POOL = 44, SIDE = N * C;
/** 世界坐标上的固定噪声：同一处每次都长一样 */
const h2 = (i: number, j: number) => { const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return x - Math.floor(x); };
const noise = (x: number, z: number) => { const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b); return (h2(i, j) * (1 - s) + h2(i + 1, j) * s) * (1 - t) + (h2(i, j + 1) * (1 - s) + h2(i + 1, j + 1) * s) * t; };
interface Tile { mesh: THREE.Mesh; i: number; j: number; y: Float32Array; n: Int8Array; c: Uint8Array; lump: Float32Array }
interface Row { /** 落地 */ t: number; /** 记账 */ t0: number; x: number; z: number; f: number; r: number }
export type Rubble = ReturnType<typeof createRubble>;
export function createRubble(ctx: Ctx, ground: (x: number, z: number) => number) {
  const heap = new Heap(C), tiles = new Map<number, Tile>(), free: Tile[] = [], dirty = new Set<number>(), rows: Row[] = []; let head = 0; const mat = pileMaterial(ctx.render.cityMaterial('opaque')), M = (N + 1) * (N + 1);
  const idx = new Uint16Array(N * N * 6); for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.set((i + j) & 1 ? [a, c, b, b, c, d] : [a, c, d, a, d, b], k); k += 6; } const ix = new THREE.BufferAttribute(idx, 1);
  for (let k = 0; k < POOL; k++) { const g = new THREE.BufferGeometry(), pos = new Float32Array(M * 3), nor = new Int8Array(M * 4), uv = new Float32Array(M * 2), uv1 = new Float32Array(M * 2), col = new Uint8Array(M * 4); for (let v = 0; v < M; v++) { uv1[v * 2] = 2; uv1[v * 2 + 1] = 0.9375; nor[v * 4 + 1] = 127; pos[v * 3 + 1] = -1; }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); g.setIndex(ix); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 14);
    const m = new THREE.Mesh(g, mat); m.name = 'rubble'; m.visible = false; m.receiveShadow = true; m.castShadow = false; m.userData.reflect = true; ctx.render.scene.add(m); free.push({ mesh: m, i: 0, j: 0, y: new Float32Array(M), n: nor, c: col, lump: new Float32Array(M) }); }
  heap.onCell = (i, j) => { const a = Math.floor(i / N), b = Math.floor(j / N); dirty.add(b * 64 + a); if (i % N === 0 && a) dirty.add(b * 64 + a - 1); if (j % N === 0 && b) dirty.add((b - 1) * 64 + a); if (i % N === 0 && j % N === 0 && a && b) dirty.add((b - 1) * 64 + a - 1); };
  function place(t: Tile, i: number, j: number) { t.i = i; t.j = j; const x0 = i * SIDE - 128, z0 = j * SIDE - 128, g = t.mesh.geometry, p = g.attributes.position.array as Float32Array, u = g.attributes.uv.array as Float32Array; for (let b = 0, v = 0; b <= N; b++) for (let a = 0; a <= N; a++, v++) { const x = x0 + a * C, z = z0 + b * C, jx = (h2(x * 2 + 7, z * 2) - 0.5) * 0.3, jz = (h2(x * 2, z * 2 + 5) - 0.5) * 0.3; p[v * 3] = x + jx; p[v * 3 + 2] = z + jz; u[v * 2] = p[v * 3]; u[v * 2 + 1] = p[v * 3 + 2]; t.y[v] = ground(x + jx, z + jz); t.lump[v] = noise(x * 1.7, z * 1.7) * 0.6 + noise(x * 0.6 + 9, z * 0.6) * 0.4 + (h2(x * 2, z * 2) - 0.5) * 0.35; }
    g.attributes.uv.needsUpdate = true; g.boundingSphere!.center.set(x0 + SIDE / 2, 1, z0 + SIDE / 2); }
  /** 要第 k 片：没有就从池子里拿，池子空了收回一片看不见的 */
  function take(k: number) { let t = tiles.get(k); if (t) return t; t = free.pop(); if (!t) for (const [q, o] of tiles) if (!o.mesh.visible) { tiles.delete(q); t = o; break; } if (!t) return null; tiles.set(k, t); place(t, k % 64, Math.floor(k / 64)); return t; }
  function fill(t: Tile) {
    const g = t.mesh.geometry, p = g.attributes.position.array as Float32Array, i0 = t.i * N, j0 = t.j * N; let any = false;
    for (let b = 0, v = 0; b <= N; b++) for (let a = 0; a <= N; a++, v++) { const h = heap.fineAt(Math.min(heap.n - 1, i0 + a), Math.min(heap.n - 1, j0 + b)), L = t.lump[v]; if (h > 0.03) any = true; p[v * 3 + 1] = t.y[v] + (h < 0.004 ? -0.4 : h * (0.7 + 0.6 * L) + Math.min(h, 0.3) * (L - 0.45) * 0.9 - 0.05); const l = Math.min(1, Math.max(0, L)); t.c[v * 4] = 95 + 150 * l; t.c[v * 4 + 1] = 235 - 150 * l; t.c[v * 4 + 3] = 150 - 70 * l; } // 洼处暗、脏、返潮，凸处干
    if (any) for (let b = 0, v = 0; b <= N; b++) for (let a = 0; a <= N; a++, v++) { const l = v - (a ? 1 : 0), r = v + (a < N ? 1 : 0), u = v - (b ? N + 1 : 0), d = v + (b < N ? N + 1 : 0), nx = (p[l * 3 + 1] - p[r * 3 + 1]) / ((r - l) * C || 1), nz = (p[u * 3 + 1] - p[d * 3 + 1]) / ((d - u) / (N + 1) * C || 1), q = 127 / Math.hypot(nx, 1, nz); t.n[v * 4] = nx * q; t.n[v * 4 + 1] = q; t.n[v * 4 + 2] = nz * q; }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.color.needsUpdate = true; t.mesh.visible = any; return any;
  }
  return {
    heap, /** 高度还在变：上面的碎石要跟着抬 */ get busy() { return dirty.size > 0; }, /** 新落地的几笔（给碎石头撒点用） */ fresh: [] as Row[],
    add(dep: number[], t0: number) { for (let k = 0; k < dep.length; k += 5) { const r: Row = { t: Math.max(dep[k], t0), t0, x: dep[k + 1], z: dep[k + 2], f: dep[k + 3], r: dep[k + 4] }; let i = rows.length; while (i > head && rows[i - 1].t > r.t) i--; rows.splice(i, 0, r); } },
    at(now: number) {
      this.fresh.length = 0; while (head > 0 && rows[head - 1].t > now) { const r = rows[--head]; heap.move(r.x, r.z, -r.f, r.r); } if (ctx.time.rewinding) { while (rows.length > head && rows[rows.length - 1].t0 > now) rows.pop(); for (let i = rows.length - 1; i >= head; i--) if (rows[i].t0 > now) rows.splice(i, 1); if (!head && heap.top) { heap.clear(); } }
      else while (head < rows.length && rows[head].t <= now) { const r = rows[head++]; heap.move(r.x, r.z, r.f, r.r); this.fresh.push(r); }
      if (head > 3000 && rows[1500].t < now - 110) { rows.splice(0, 1500); head -= 1500; } let n = 0;
      const most = ctx.time.realDt > 0.02 && !ctx.time.rewinding ? 1 : 2; for (const k of dirty) { dirty.delete(k); const t = take(k); if (!t) continue; fill(t); if (++n >= most) break; }
    },
    /** 楼摆好的时候就把周围的网格片备好，免得塌的那一刻才算地形和噪声 */
    ready(x: number, z: number, r: number) { for (let j = Math.floor((z - r + 128) / SIDE); j <= Math.floor((z + r + 128) / SIDE); j++) for (let i = Math.floor((x - r + 128) / SIDE); i <= Math.floor((x + r + 128) / SIDE); i++) if (i >= 0 && j >= 0 && i < 16 && j < 16) take(j * 64 + i); },
    /** 加载时空跑，让脚本引擎先编译好 */
    warm(x: number, z: number) { for (let k = 0; k < 60; k++) { for (let q = 0; q < 24; q++) heap.move(x + Math.cos(q + k) * 9, z + Math.sin(q * 1.7 + k) * 9, 0.4, 1.2 + (q % 3)); for (const q of [...dirty].slice(0, 2)) { dirty.delete(q); const t = take(q); if (t) fill(t); } } heap.clear(); for (const q of [...dirty]) { dirty.delete(q); const t = take(q); if (t) fill(t); } },
    /** 当帧就看不见：高度全归零，等下次有料落下来再重填 */
    clear() { rows.length = head = 0; heap.clear(); dirty.clear(); for (const t of tiles.values()) t.mesh.visible = false; }, count: () => { let n = 0; for (const t of tiles.values()) if (t.mesh.visible) n++; return n; },
  };
}
