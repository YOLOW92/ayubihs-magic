// 无界面测试：在 node 里直接跑物理核心。用法见 test/run.sh
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { HIDDEN, REST } from '../defs';
import { toDef } from '../asset';
import { Sim } from '../sim/sim';
import { ACTIVE, FROZEN, GONE } from '../sim/state';
import { components } from '../sim/structure';
import { testBuilding, testCar } from '../testAsset';
import { fresh } from './host';
import type { DamageQuery } from '../../core/contracts';
import type { BuildingAsset } from '../../core/contracts';

import { readFileSync } from 'node:fs';
declare const process: { env: Record<string, string | undefined> };
/** A=zakkyo_a 用真资产（JSON 由 run.sh 一起传上去），不设就用程序生成的楼 */
export const real = (): BuildingAsset | undefined => (process.env.A ? JSON.parse(readFileSync(process.env.A + '.json', 'utf8')) : undefined);
/** GROUND=1：用真街区的地面高度和静态盒子（height.bin、colliders.json 也要传上去），楼摆在 zakkyo_a 真正的位置 */
export const city = (sim: Sim) => {
  const b = (readFileSync as unknown as (p: string) => { buffer: ArrayBuffer; byteOffset: number; length: number })('height.bin'), y = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); sim.push({ c: 'ground', x0: -119.875, z0: -119.875, step: 0.25, nx: 960, nz: 960, y, scale: 0.001 });
  sim.push({ c: 'static', boxes: ((JSON.parse(readFileSync('colliders.json', 'utf8')) as { boxes: number[][] }).boxes).map(q => ({ pos: [q[0], q[1], q[2]], half: [q[3], q[4], q[5]], yaw: q[6] })) });
};
/** PHYS=new 用自写解算器（THREADS 条线程，不写就四条），不写是 Rapier */
export const phys = async () => { if (process.env.PHYS === 'new') return await fresh(+(process.env.THREADS ?? 4)) as unknown as typeof RAPIER; await RAPIER.init(); return RAPIER; };
export async function make(asset = real(), max = 1400) {
  const sim = new Sim(await phys(), max, 7), a = asset ?? testBuilding().asset, def = toDef(a), car = toDef(testCar().asset); let base = 0; const G = !!process.env.GROUND;
  const count = (d: typeof def) => { let n = d.pieces.length / 9; for (let i = 0; i < d.pieces.length; i += 9) n += d.protos[d.pieces[i]].chunks.length; return n; };
  sim.push({ c: 'asset', id: 0, def }); sim.push({ c: 'asset', id: 1, def: car }); sim.push({ c: 'spawn', asset: 0, id: 0, base, pos: G ? [-41.7, 0, -32.33] : [0, 0, 0], yaw: G ? 0.785 : 0, fixed: false }); base += count(def); if (G) city(sim);
  for (let i = 0; i < 5; i++) { sim.push({ c: 'spawn', asset: 1, id: 1 + i, base, pos: [-9 + i * 4.5, 0, def.size[2] / 2 + 5], yaw: 0.3 * i, fixed: false }); base += count(car); }
  sim.start(0); return sim;
}
export function run(sim: Sim, sec: number, each?: (i: number) => void) { let worst = 0, sum = 0; const n = Math.round(sec * 60); for (let i = 0; i < n; i++) { const c = sim.advance(1 / 60); const q = sim.snapshot(); sim.give(q.buf); evs.push(...q.ev); worst = Math.max(worst, c); sum += c; each?.(i); } return { worst: +worst.toFixed(1), avg: +(sum / n).toFixed(2) }; }
export const evs: { k: string; e: Record<string, unknown> }[] = [];
export const blast = (q: Partial<DamageQuery> & { pos: [number, number, number] }) => ({ c: 'damage', q: { shape: 'sphere', radius: 3, amount: 2, kind: 'blast', impulse: 12, ...q } }) as const;
/** 打断几根柱子（按本地坐标挑） */
export function cut(sim: Sim, pick: (x: number, z: number, floor: number) => boolean) { const s = sim.s, b = s.blds[0]; let n = 0; for (const st of b.storeys) for (const p of st.cols) if (pick(s.loc[p * 7], s.loc[p * 7 + 2], s.floor[p])) { sim.push(blast({ pos: [s.rest[p * 7], s.rest[p * 7 + 1], s.rest[p * 7 + 2]], radius: 0.5, amount: 40, impulse: 2 })); n++; } return n; }
export function report(sim: Sim) {
  const s = sim.s, b = s.blds[0]; let rest = 0, clumps = 0, act = 0, frozen = 0, top = 0, float = 0; for (let p = b.base; p < b.base + b.nP; p++) if (s.owner[p] === REST && s.st[p] !== GONE) rest++;
  for (let i = 0; i < s.nb; i++) if (s.alive[i]) { if (s.parts[i].length > 1) clumps++; if (s.bst[i] === ACTIVE) act++; else frozen++; }
  const P = new Float64Array(7); for (let p = b.base; p < b.base + b.nParts; p++) if (s.owner[p] !== HIDDEN && s.st[p] !== GONE) { s.partPose(p, P); top = Math.max(top, P[1]); }
  // 悬空：留在原位的必须连得到地基
  const bad = components(s, b, REST).filter(L => !L.some(p => s.anchored[p])); for (const L of bad) float += L.length;
  return { t: +s.t.toFixed(1), rest, clumps, act, frozen, top: +top.toFixed(1), float, bodies: s.nAlive, max: sim.s.maxBodies };
}
export { ACTIVE, FROZEN, GONE, REST, HIDDEN };
