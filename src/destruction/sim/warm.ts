import type RAPIER from '@dimforge/rapier3d-simd-compat';
import type { AssetDef } from '../defs';
import { Sim } from './sim';
/** 第一次倒楼会撞上脚本和 wasm 的即时编译，单步要几百毫秒。加载时拿第一栋楼在另一个世界里先塌一遍再倒回去，把代码跑热。必须在正式的世界开动之前跑（事件队列是共用的） */
export function warmUp(R: typeof RAPIER, def: AssetDef) {
  const w = new Sim(R, 900, 3), t0 = performance.now(); w.push({ c: 'asset', id: 0, def }); w.push({ c: 'spawn', asset: 0, id: 0, base: 0, pos: [0, 0, 0], yaw: 0, fixed: false }); w.start(0);
  const b = w.s.blds[0], y = b.storeys.length ? b.storeys[0].y * 0.6 : 2, hit = (z: number) => w.push({ c: 'damage', q: { shape: 'capsule', pos: [b.min[0], y, z], to: [b.max[0], y, z], radius: 1.6, amount: 12, kind: 'blast', impulse: 6 } });
  const go = (n: number) => { for (let i = 0; i < n && performance.now() - t0 < 4000; i++) { w.advance(1 / 60); w.give(w.snapshot().buf); } };
  hit(b.max[2]); go(4); hit((b.min[2] + b.max[2]) / 2); hit(b.min[2]); go(130); w.push({ c: 'field', id: 1, f: { type: 'attract', pos: [0, 8, b.max[2] + 6], radius: 16, strength: 30 } }); go(20); for (let t = w.s.t; t > 0.05; t -= 0.1) { w.rewindTo(t); w.give(w.snapshot().buf); } go(3); w.free();
}
