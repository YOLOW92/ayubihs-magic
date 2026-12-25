// 近圈不可拆的楼：四边形流 → 城市统一材质
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { BASE, bin, json } from './load';
import type { Clear } from './ground';
import { windowMaterial } from './window';
interface Chunk { key: string; kind: 'opaque' | 'glass'; n: number; off: number; /** 坐标量化：一米几格 */ k: number; min: V3 }
/** 紧挨着可拆楼的侧墙：楼的地块名、贴着那一段的中点 x z、朝外的法线 x z、贴了多长、墙高 */
export type PartyWall = [string, number, number, number, number, number, number];
export interface Near { group: THREE.Group; slots: Map<string, THREE.Mesh[]>; tris: number; walls: PartyWall[]; /** 地块名 → 楼塌时在侧墙上蹭出来的伤，四边形从上往下排 */ scars: Map<string, THREE.Mesh> }
export async function buildNear(ctx: Ctx, C: Clear = null): Promise<Near> {
  const [buf, meta] = await Promise.all([bin('near.bin.gz'), json<{ chunks: Chunk[]; walls: PartyWall[] }>(BASE + 'near.json')]); const group = new THREE.Group(), slots = new Map<string, THREE.Mesh[]>(), scars = new Map<string, THREE.Mesh>(), win = windowMaterial(ctx); let tris = 0; group.name = 'near';
  for (const c of meta.chunks) {
    const n = c.n, q = new Uint16Array(buf, c.off, n * 3), f = new Float32Array(buf.slice(c.off + n * 6, c.off + n * 14)), b = new Uint8Array(buf, c.off + n * 14, n * 6);
    const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), uv = new Float32Array(n * 2), uv1 = new Float32Array(n * 2), col = new Uint8Array(n * 4), full = new Uint32Array(n / 4 * 6); let idx = full, made = 0;
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) pos[i * 3 + k] = q[k * n + i] / c.k + c.min[k]; uv[i * 2] = f[i]; uv[i * 2 + 1] = f[n + i]; uv1[i * 2] = b[i]; uv1[i * 2 + 1] = b[n + i] / 255; for (let k = 0; k < 4; k++) col[i * 4 + k] = b[(2 + k) * n + i]; }
    for (let i = 0, j = 0; i < n; i += 4) {
      if (C?.skip((pos[i * 3] + pos[i * 3 + 6]) / 2, (pos[i * 3 + 2] + pos[i * 3 + 8]) / 2)) continue;
      // 对角线叉乘，三角形退化成的四边形也算得出
      const a = i * 3, ax = pos[a + 6] - pos[a], ay = pos[a + 7] - pos[a + 1], az = pos[a + 8] - pos[a + 2], bx = pos[a + 9] - pos[a + 3], by = pos[a + 10] - pos[a + 4], bz = pos[a + 11] - pos[a + 5];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = 127 / (Math.hypot(x, y, z) || 1); for (let k = 0; k < 4; k++) { nor[(i + k) * 4] = x * l; nor[(i + k) * 4 + 1] = y * l; nor[(i + k) * 4 + 2] = z * l; }
      idx[j++] = i; idx[j++] = i + 1; idx[j++] = i + 2; idx[j++] = i + 3; idx[j++] = i; idx[j++] = i + 2; /* 两个三角形最后一点相同：停电这类按末点取的值才整块一致，不会斜着半亮半灭 */ made = j;
    } if (C) idx = full.slice(0, made);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new THREE.Mesh(g, c.kind === 'glass' ? win : ctx.render.cityMaterial('opaque')); m.name = c.key + '/' + c.kind; m.renderOrder = 1; m.matrixAutoUpdate = false; m.castShadow = c.kind === 'opaque'; m.receiveShadow = true; if (c.key.startsWith('scar_')) { m.name = c.key; m.castShadow = m.visible = false; m.userData.reflect = false; scars.set(c.key.slice(5), m); ctx.render.scene.add(m); continue; } group.add(m); tris += n / 2;
    if (/^(slot|rest)_/.test(c.key)) { const k = c.key.slice(5); (slots.get(k) ?? slots.set(k, []).get(k)!).push(m); }
  }
  ctx.render.scene.add(group); return { group, slots, tris, walls: meta.walls, scars };
}
