// 摔碎第二次用的小块（0.2 到 0.6 米）：一个埋在地底下的“资产”，几个看不见的壳子各带几十块碎块。平时没有归属、不占物理；ruin/sim.ts 需要时借去当真刚体，倒流时自己还回来。
// 形状在 public/assets/ruin/bits.bin（assets-src/ruin/bits.py），读不到就没有二次破碎，别的照常。
import * as THREE from 'three';
import type { BuildingAsset } from '../../core/contracts';
import { fetchBin, parse } from './load';
import { POOL } from './sim';

let bin: Promise<Map<string, THREE.BufferGeometry>> | null = null; const got = new Map<string, THREE.BufferGeometry>();
/** 先把包读进来：碎石子的形状（grit）要在造碎渣池子之前就有 */
export const preload = () => (bin ??= fetchBin('bits').then(b => { const m = b ? parse(b) : new Map<string, THREE.BufferGeometry>(); for (const [n, g] of m) got.set(n, g); return m; }, () => new Map()));
/** 第 i 种碎石子；没有就给 null，用原来那种 */
export const pebble = (i: number) => got.get('grit' + i) ?? null;
const SHELLS = 6, EACH = 60;
export const isBits = (name: string) => name === POOL;
export async function bitsAsset(): Promise<{ asset: BuildingAsset; meshes: Map<string, THREE.BufferGeometry> }> {
  const meshes = new Map(await preload()), names = [...meshes.keys()].filter(n => /^bit\d+$/.test(n)); const box = new THREE.BoxGeometry(0.1, 0.1, 0.1); meshes.set('shell', box);
  const size = names.map(n => { const g = meshes.get(n)!; g.computeBoundingBox(); const s = g.boundingBox!.getSize(new THREE.Vector3()); return [s.x / 2 * 0.86, s.y / 2 * 0.86, s.z / 2 * 0.86] as [number, number, number]; });
  const protos: BuildingAsset['protos'] = {}, pieces: BuildingAsset['pieces'] = []; for (let k = 0; k < SHELLS; k++) { protos['shell' + k] = { mesh: 'shell', kind: 'wall', mat: 'concrete', half: [0.05, 0.05, 0.05], mass: 5, toughness: 1e6, collider: 'none', chunks: names.length ? Array.from({ length: EACH }, (_, i) => { const j = (i + k * 7) % names.length, h = size[j]; return { mesh: names[j], pos: [0, 0, 0] as [number, number, number], half: h, mass: Math.max(3, 8 * h[0] * h[1] * h[2] * 0.62 / 0.636 * 2350) }; }) : [] }; pieces.push({ p: 'shell' + k, t: [k * 0.3, -60, 0], floor: 0, anchored: true }); }
  return { asset: { name: POOL, glb: '', size: [2, 1, 1], protos, pieces, links: [] }, meshes };
}
