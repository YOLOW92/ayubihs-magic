// Rapier 0.21 的 JS 外壳删一个刚体时，要把全世界的碰撞体挨个问一遍还在不在（unmapRemovedColliders）：几千个碰撞体时删一个就是零点几毫秒。
// 换成只摘掉这个刚体自己的那几个，物理结果一位不变。
import type R from '@dimforge/rapier3d-simd-compat';
import type { Engine } from '../core/flat';
import { RAPIER, ready } from '../engines/rapier';
export function quick(w: R.World) {
  const c = w.colliders as unknown as { unmapRemovedColliders(): void; unmap(h: number): void }, all = c.unmapRemovedColliders.bind(c), H: number[] = [], old = w.removeRigidBody.bind(w), step = w.step.bind(w); let mute = false;
  c.unmapRemovedColliders = () => { if (!mute) all(); }; w.removeRigidBody = b => { H.length = 0; for (let i = b.numColliders() - 1; i >= 0; i--) H.push(b.collider(i).handle); mute = true; try { old(b); } finally { mute = false; } for (const h of H) c.unmap(h); };
  w.step = (q, k) => { mute = true; try { step(q, k); } finally { mute = false; } }; return w;
}
class World extends RAPIER.World { constructor(g: R.Vector3) { super(g); quick(this); } }
export const rapierUnmap: Engine = { name: 'rapier-unmap', note: '原样的 Rapier，只把删刚体时的全表扫描去掉。结果应和 rapier 逐位相同', async make() { throw new Error('只能跑整局'); }, async native() { await ready(); return { ...RAPIER, World }; } };
