// 先问一句：自然的“岛”（互相挨着的动体连成的一团）有多大？要是一团就占了大半，按岛或按楼分世界就分不开。
import { readFileSync } from 'node:fs';
import { unpack } from '../core/pack';
import { prepare } from '../core/full';
import { scene } from '../core/scenes';
import { rapier } from '../engines/rapier';
const P = unpack(readFileSync((process.env.PHYSLAB ?? 'lab/physics') + '/data/city.pack')), [name, max] = [process.argv[2], +(process.argv[3] ?? 1400)], rows: number[][] = [];
const go = await prepare(P, rapier, { threads: 1, sleep: false, extra: {}, seed: 7, maxBodies: max, budget: max > 2000 ? 1e9 : max * .43, mix: 35, h: 1 / 60, onStep(r, i) {
  if (i % 20 || i * (1 / 60) < scene(name).from) return; const s = r.sim.s, w = s.world as any, up = new Map<number, number>(), find = (a: number): number => { let r = a; while (up.get(r) !== r) r = up.get(r)!; up.set(a, r); return r; };
  for (const b of s.act) if (s.rb[b]) up.set(b, b); for (const b of up.keys()) { const r = s.rb[b] as any; for (let k = 0; k < r.numColliders(); k++) { const c = r.collider(k); w.contactPairsWith(c, (o: any) => { const p = s.colPart.get(o.handle), q = p === undefined ? -1 : s.owner[p]; if (q < 0 || q === b || !up.has(q)) return; let n = 0; w.contactPair(c, o, (m: any) => { n += m.numContacts(); }); if (n) { const x = find(b), y = find(q); if (x !== y) up.set(x, y); } }); } }
  const n = new Map<number, number>(); for (const b of up.keys()) { const f = find(b); n.set(f, (n.get(f) ?? 0) + 1); } const L = [...n.values()].sort((a, b) => b - a); rows.push([i / 60, up.size, L.length, L[0] ?? 0, L[1] ?? 0, L.filter(v => v === 1).length]); } });
go(scene(name)); console.log(`${name} max=${max}：秒 动体 岛数 最大岛 第二大 单个的`); for (const r of rows) if (r[1] > 100) console.log(r.map(v => +v.toFixed(1)).join(' '));
const big = rows.filter(r => r[1] >= 300); console.log(`动体三百以上的 ${big.length} 个时刻：最大岛占 中位 ${(big.map(r => r[3] / r[1]).sort((a, b) => a - b)[big.length >> 1] * 100).toFixed(0)}%`);
