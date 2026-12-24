// 主线程那一半的耗时：把物理核心的快照喂给 View，量 consume + pose
import * as THREE from 'three';
import { SINGLE } from '../defs';
import { toDef, normalize, type Loaded } from '../asset';
import { View } from '../view';
import { cut, make, real, run } from './harness';
import { testBuilding } from '../testAsset';
const a = real() ?? testBuilding().asset, def = toDef(a), geo = new Map<string, THREE.BufferGeometry>(); for (const p of Object.values(a.protos)) { geo.set(p.mesh, normalize(new THREE.BoxGeometry(...(p.half.map(h => 2 * h) as [number, number, number])))); for (const c of p.chunks) geo.set(c.mesh, normalize(new THREE.BoxGeometry(...(c.half.map(h => 2 * h) as [number, number, number])))); }
const L = { json: a, def, geo } as Loaded, m = new THREE.MeshBasicMaterial();
for (let r = 0; r < 3; r++) {
  const v = new View(new THREE.Scene(), m, m, new THREE.PerspectiveCamera()), sim = await make(a), t0 = performance.now(); v.add(L, 0, [0, 0, 0], 0, false); const tAdd = performance.now() - t0; run(sim, 0.3, () => {}); cut(sim, (_x, _z, f) => f === 0); const T: number[] = [], U: number[] = []; const cam = new THREE.PerspectiveCamera(60, 1.77, 0.1, 500); cam.position.set(20, 8, 30); cam.lookAt(0, 8, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  for (let i = 0; i < 420; i++) { sim.advance(1 / 60); const s = sim.snapshot(); const ops: number[] = []; for (let k = 0; k < s.ops.length; k += 2) if (s.ops[k] < v.nParts) ops.push(s.ops[k], s.ops[k + 1]); s.ops = new Int32Array(ops); let t = performance.now(); v.consume(s); v.pose(0.5); T.push(performance.now() - t); t = performance.now(); v.batch.opaque._updateDrawParameters(cam, v.batch.opaque.geometry); U.push(performance.now() - t); sim.give(s.buf); }
  const q = (A: number[]) => { const s = [...A].sort((x, y) => x - y); return `均 ${(A.reduce((x, y) => x + y) / A.length).toFixed(3)} p99 ${s[Math.floor(A.length * 0.99)].toFixed(2)} 最大 ${s.at(-1)!.toFixed(2)} 在第 ${A.indexOf(s.at(-1)!)} 步`; }; console.log(`第${r}轮 add ${tAdd.toFixed(0)} | 收快照+插值`, q(T), '| 一次剔除', q(U), '显示', v.batch.opaque.shown);
}
void SINGLE;
