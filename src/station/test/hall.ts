// 站房的物理核对，不开浏览器：在 node 里跑真的物理线程代码。用法 src/station/test/run.sh
// 每件站得住；断西排柱屋面朝广场塌；断一根雨棚柱不连累屋面；检票机能被掀；倒回去一件不差
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { readFileSync } from 'node:fs';
import { toDef } from '../../destruction/asset';
import { REST } from '../../destruction/defs';
import { Sim } from '../../destruction/sim/sim';
import { GONE } from '../../destruction/sim/state';
import { supportReport } from '../../destruction/sim/structure';
import type { BuildingAsset, V3 } from '../../core/contracts';
await RAPIER.init();
const plan = JSON.parse(readFileSync('plan.json', 'utf8')) as { place: { a: string; p: V3; yaw: number; g: string }[] }, J = (a: string) => JSON.parse(readFileSync(`station/${a}.json`, 'utf8')) as BuildingAsset;
interface World { sim: Sim; at: Map<string, number[]>; json: Map<string, BuildingAsset> }
function world(want: (q: { a: string; g: string }) => boolean): World {
  const sim = new Sim(RAPIER, 1400, 7), at = new Map<string, number[]>(), json = new Map<string, BuildingAsset>(), ids = new Map<string, number>(); let base = 0, id = 0;
  for (const q of plan.place) {
    if (!/^st_/.test(q.a) || !want(q)) continue; if (!json.has(q.a)) { const j = J(q.a); json.set(q.a, j); ids.set(q.a, ids.size); sim.push({ c: 'asset', id: ids.get(q.a)!, def: toDef(j) }); }
    const j = json.get(q.a)!; sim.push({ c: 'spawn', asset: ids.get(q.a)!, id, base, pos: q.p, yaw: q.yaw, fixed: false }); for (const p of j.pieces) base += 1 + j.protos[p.p].chunks.length; (at.get(q.a) ?? at.set(q.a, []).get(q.a)!).push(id++);
  }
  sim.start(0); return { sim, at, json };
}
const go = (w: World, s: number) => { for (let i = 0; i < s * 60; i++) { w.sim.advance(1 / 60); w.sim.give(w.sim.snapshot().buf); } };
const Q = new Float64Array(7), moved = (s: World['sim']['s'], p: number) => { s.partPose(p, Q); return Math.hypot(Q[0] - s.rest[p * 7], Q[1] - s.rest[p * 7 + 1], Q[2] - s.rest[p * 7 + 2]); };
/** 某个资产离了原位的件（没有地基的按挪了两厘米算），按原型名数 */
function off(w: World, a: string, k = 0) { const s = w.sim.s, b = s.blds[w.at.get(a)![k]], j = w.json.get(a)!, o: Record<string, number> = {}; let n = 0; for (let i = 0; i < b.nP; i++) { const p = b.base + i; if (b.car ? s.st[p] === GONE || s.owner[p] < 0 || moved(s, p) > 0.02 : s.owner[p] !== REST || s.st[p] === GONE) { n++; const t = j.pieces[i].p.replace(/\d+$/, ''); o[t] = (o[t] ?? 0) + 1; } } return { n, of: b.nP, o }; }
function hit(w: World, a: string, proto: string, pick: (x: number, y: number, z: number) => boolean, amount = 40, radius = 0.6) { const s = w.sim.s, b = s.blds[w.at.get(a)![0]], j = w.json.get(a)!; let n = 0; j.pieces.forEach((q, i) => { const p = (b.base + i) * 7; if (q.p !== proto || !pick(s.rest[p], s.rest[p + 1], s.rest[p + 2])) return; n++; w.sim.push({ c: 'damage', q: { shape: 'sphere', pos: [s.rest[p], s.rest[p + 1], s.rest[p + 2]], radius, amount, kind: 'blast', impulse: 3 } }); }); return n; }
function back(w: World) { const s = w.sim.s; while (s.t > 0.4) w.sim.rewindTo(s.t - 0.05); go(w, 0.2); }
const say = (t: string, v: unknown) => console.log(t.padEnd(26), typeof v === 'string' ? v : JSON.stringify(v));
const hall = (q: { g: string }) => q.g === 'hall';
{ const w = world(hall); go(w, 1); const s = w.sim.s; for (const [a, L] of w.at) { const b = s.blds[L[0]]; b.dirty = true; say(a, `楼层柱 ${b.storeys.map(q => q.cols.length).join('/') || '无'} ${supportReport(s, b)}`); } let t = 0, m = 0; for (let i = 0; i < 600; i++) { const c = w.sim.advance(1 / 60); t += c; m = Math.max(m, c); w.sim.give(w.sim.snapshot().buf); } for (const [a] of w.at) { const o = off(w, a); if (o.n) say('自己掉了 ' + a, o); } say('静置十秒', `活动体 ${s.act.length} 每步 ${(t / 600).toFixed(3)} 毫秒，最长 ${m.toFixed(2)}`); }
for (const a of ['st_hall_n', 'st_hall_s']) {
  { const w = world(hall); go(w, 0.5); const n = hit(w, a, 'col', x => x < 50); go(w, 0.6); const e = off(w, a); go(w, 5); const s = w.sim.s, b = s.blds[w.at.get(a)![0]], j = w.json.get(a)!, P = new Float64Array(7); let dx = 0, dy = 0, k = 0; j.pieces.forEach((q, i) => { const p = b.base + i; if (q.p !== 'roof' || s.owner[p] < 0 || s.st[p] === GONE) return; s.partPose(p, P); dx += P[0] - s.rest[p * 7]; dy += P[1] - s.rest[p * 7 + 1]; k++; }); say(a + ' 断西排' + n, `0.6 秒 ${e.n} 件，5 秒 ${JSON.stringify(off(w, a))}，屋面平均挪 x ${(dx / k || 0).toFixed(2)} y ${(dy / k || 0).toFixed(2)}（整块的 ${k}）`); for (const [q, L] of w.at) if (q !== a) L.forEach((_, i) => { const o = off(w, q, i); if (o.n) say('  连带 ' + q + (i || ''), o); }); back(w); let left = 0; for (const [q, L] of w.at) L.forEach((_, i) => left += off(w, q, i).n); say('  倒回以后还差', left + ' 件'); }
  { const w = world(hall); go(w, 0.5); hit(w, a, 'col', (x, _, z) => x < 50 && Math.abs(z - (a === 'st_hall_n' ? 26.5 : 48.6)) < 1); go(w, 5); say(a + ' 只断一根西柱', off(w, a)); }
  { const w = world(hall); go(w, 0.5); hit(w, a, 'cpost', (_, __, z) => Math.abs(z - (a === 'st_hall_n' ? 26.5 : 48.6)) < 1); go(w, 4); say(a + ' 只断一根雨棚柱', off(w, a)); }
}
{ const w = world(hall); go(w, 0.5); w.sim.push({ c: 'damage', q: { shape: 'sphere', pos: [51.5, 1, 31.5], radius: 4.8, amount: 3.3, kind: 'blast', impulse: 15, upBias: 0.5 } }); go(w, 3); const s = w.sim.s, P = new Float64Array(7), r = w.at.get('st_gate')!.map(id => { const p = s.blds[id].base; if (s.owner[p] === REST) return '在'; if (s.st[p] === GONE || s.owner[p] < 0) return '碎'; s.partPose(p, P); return Math.hypot(P[0] - s.rest[p * 7], P[1] - s.rest[p * 7 + 1], P[2] - s.rest[p * 7 + 2]).toFixed(1) + '米'; }); say('检票口前一枚爆炎', r.join(' ')); say('  站房', off(w, 'st_hall_n')); }
{ const w = world(hall); go(w, 0.5); const n = hit(w, 'st_stair', 'fb', (_, y) => y > 2.6 && y < 6); go(w, 4); say('楼梯中间断一截 ' + n, off(w, 'st_stair')); hit(w, 'st_shed', 'ji0', () => true, 0.9, 0.5); go(w, 3); say('打站名第一个字', off(w, 'st_shed')); }
{ const w = world(hall); go(w, 0.5); hit(w, 'st_escal', 'leg', () => true); go(w, 4); say('断扶梯的腿', off(w, 'st_escal')); }
{ const w = world(hall); go(w, 0.5); hit(w, 'st_shed', 'col', x => x < 58); go(w, 5); say('楼梯间断西排', off(w, 'st_shed')); }
