// 近圈不可拆的楼：四边形流 → 城市统一材质
import * as THREE from 'three';
import type { Ctx, V3 } from '../core/contracts';
import { BASE } from './load';
import type { Clear } from './ground';
import { pool } from '../load/pool';
import { windowMaterial } from './window';
interface Chunk { key: string; kind: 'opaque' | 'glass'; n: number; off: number; /** 坐标量化：一米几格 */ k: number; min: V3 }
/** 紧挨着可拆楼的侧墙：楼的地块名、贴着那一段的中点 x z、朝外的法线 x z、贴了多长、墙高 */
export type PartyWall = [string, number, number, number, number, number, number];
export interface Near { group: THREE.Group; slots: Map<string, THREE.Mesh[]>; tris: number; walls: PartyWall[]; /** 地块名 → 楼塌时在侧墙上蹭出来的伤，四边形从上往下排 */ scars: Map<string, THREE.Mesh> }
/** 一开始就把活发给载入线程 */
let early: ReturnType<typeof askNear> | null = null; const askNear = () => pool().run<'near'>({ k: 'near', url: BASE + 'near.bin.gz', meta: BASE + 'near.json' }); export const hintNear = () => { early = askNear(); early.catch(() => 0); };
export async function buildNear(ctx: Ctx, C: Clear = null): Promise<Near> {
  const { meta: m0, chunks: made } = await (early ?? askNear()), meta = m0 as { chunks: Chunk[]; walls: PartyWall[] }; early = null; const group = new THREE.Group(), slots = new Map<string, THREE.Mesh[]>(), scars = new Map<string, THREE.Mesh>(), win = windowMaterial(ctx); let tris = 0; group.name = 'near';
  for (const [i, c] of meta.chunks.entries()) {
    const o = made[i], g = new THREE.BufferGeometry(); if (C) { /* 让位的地方不画：四边形按中心判断 */ let j = 0; const P = o.pos, X = o.idx; for (let q = 0; q < c.n; q += 4) if (!C.skip((P[q * 3] + P[q * 3 + 6]) / 2, (P[q * 3 + 2] + P[q * 3 + 8]) / 2)) { X.copyWithin(j, q / 4 * 6, q / 4 * 6 + 6); j += 6; } o.idx = X.slice(0, j); } g.setAttribute('position', new THREE.BufferAttribute(o.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(o.nor, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(o.uv, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(o.uv1, 2)); g.setAttribute('color', new THREE.BufferAttribute(o.col, 4, true)); g.setIndex(new THREE.BufferAttribute(o.idx, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...o.ball.slice(0, 3)), o.ball[3]); g.boundingBox = new THREE.Box3(new THREE.Vector3(...o.box.slice(0, 3)), new THREE.Vector3(...o.box.slice(3))); const n = c.n;
    const m = new THREE.Mesh(g, c.kind === 'glass' ? win : ctx.render.cityMaterial('opaque')); m.name = c.key + '/' + c.kind; m.renderOrder = 1; m.matrixAutoUpdate = false; m.castShadow = c.kind === 'opaque'; m.receiveShadow = true; if (c.key.startsWith('scar_')) { m.name = c.key; m.castShadow = m.visible = false; m.userData.reflect = false; scars.set(c.key.slice(5), m); ctx.render.scene.add(m); continue; } group.add(m); tris += n / 2;
    if (/^(slot|rest)_/.test(c.key)) { const k = c.key.slice(5); (slots.get(k) ?? slots.set(k, []).get(k)!).push(m); }
  }
  ctx.render.scene.add(group); return { group, slots, tris, walls: meta.walls, scars };
}
