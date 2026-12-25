import type RAPIER from '@dimforge/rapier3d-simd-compat';
import type { AssetDef } from '../defs';
import type { V3 } from '../../core/contracts';
import { Sim } from './sim';
/** 一小片带路缘的地面：正式的街区里地面和周围的楼是复合碰撞体，走的是另一套接触代码，也要跑热 */
const kerb = () => { const n = 160, y = new Int16Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) y[j * n + i] = (i + (j >> 3)) % 60 > 22 ? 150 : 0; return { c: 'ground' as const, x0: -20, z0: -20, step: 0.25, nx: n, nz: n, y, scale: 0.001 }; };
/** 第一次倒楼会撞上脚本和 wasm 的即时编译，单步要几百毫秒。加载时在另一个世界里把整栋楼真的塌完、抓一把、再倒回去，
 *  反复到单步时间不再变快为止（最多 limit 毫秒）。返回这台机器带一个活动块要几毫秒，据此定同时在动的上限。
 *  事件队列和正式世界共用，但两边都是一步一清，只要不夹在一步中间跑就没事 */
export interface Warmed { per: number; rounds: number; ms: number }
/** 一遍一遍地塌，每塌完一遍停一下：别的都载完了、只等它时，物理线程就不再塌下一遍 */
export function* warmRounds(R: typeof RAPIER, def: AssetDef, limit = 7000): Generator<Warmed, Warmed> {
  const t0 = performance.now(); let last = 1e9, per = 0, rounds = 0;
  while (rounds < 5 && performance.now() - t0 < limit * 0.7) {
    const w = new Sim(R, 1400, 3 + rounds); w.push({ c: 'asset', id: 0, def }); w.push({ c: 'spawn', asset: 0, id: 0, base: 0, pos: [0, 0, 0], yaw: 0, fixed: false }); w.push(kerb()); w.push({ c: 'static', boxes: [[-14, 0], [14, 0.3], [0, 0.7]].map(([x, yaw], i) => ({ pos: [x, 5, i === 2 ? -16 : 0] as V3, half: [3, 5, 3] as V3, yaw })) }); w.start(0);
    const b = w.s.blds[0], y = b.storeys.length ? b.storeys[0].y * 0.6 : 2, hit = (z: number) => w.push({ c: 'damage', q: { shape: 'capsule', pos: [b.min[0], y, z], to: [b.max[0], y, z], radius: 1.6, amount: 12, kind: 'blast', impulse: 6 } }); let sum = 0, act = 0, n = 0;
    const go = (k: number, count = false) => { for (let i = 0; i < k && performance.now() - t0 < limit; i++) { const c = w.advance(1 / 60); w.give(w.snapshot().buf); if (count && w.s.act.length > 150) { sum += c; act += w.s.act.length; n++; } } };
    hit(b.max[2]); go(4); if (rounds % 2 === 0) { hit((b.min[2] + b.max[2]) / 2); hit(b.min[2]); } go(170, true); w.push({ c: 'field', id: 1, f: { type: 'attract', pos: [0, 8, b.max[2] + 6], radius: 16, strength: 30 } }); go(16); for (let t = w.s.t; t > 0.05 && performance.now() - t0 < limit; t -= 0.1) { w.rewindTo(t); w.give(w.snapshot().buf); } go(3); w.free(); rounds++;
    if (n) { const p = sum / act; per = p; if (p > last * 0.9) break; last = p; }
    yield { per, rounds, ms: Math.round(performance.now() - t0) };
  }
  return { per, rounds, ms: Math.round(performance.now() - t0) };
}
export function warmUp(R: typeof RAPIER, def: AssetDef, limit = 7000): Warmed { const g = warmRounds(R, def, limit); for (;;) { const s = g.next(); if (s.done) return s.value; } }
