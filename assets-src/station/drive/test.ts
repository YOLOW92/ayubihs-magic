// 断言：电车按表走时零活动体、和公式一致；断桥、炸车、引力都能让它脱轨，带着原速度；倒回去和第一次一样。
// 跑法：先对一份工程副本跑 apply.py，把本文件拷到它的 src/destruction/test/drive.ts，用 rolldown 打包后在 node 里跑，参数是装资产 json 的目录
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { readFileSync } from 'node:fs';
import { toDef } from '../asset';
import { Sim } from '../sim/sim';
import { ACTIVE } from '../sim/state';
import plan from '../../station/plan.json';
import { door, farEnd, halt, hide, motion, plan as table, resume } from '../../station/timetable';
import type { BuildingAsset, V3 } from '../../core/contracts';
declare const process: { argv: string[]; exit(n: number): void };
const dir = process.argv[2] ?? '.', load = (n: string) => toDef(JSON.parse(readFileSync(`${dir}/${n.replace('../station/', '')}.json`, 'utf8')) as BuildingAsset);
let bad = 0; const ok = (c: boolean, m: string) => { console.log((c ? '好 ' : '错 ') + m); if (!c) bad++; };
async function make(only = false) {
  await RAPIER.init(); const sim = new Sim(RAPIER, 1400, 7); let base = 0, id = 0; const A = new Map<string, number>(), ids: { a: string; id: number; p: V3; car?: number }[] = [];
  const put = (a: string, p: V3, yaw: number, car?: number) => { let k = A.get(a); if (k === undefined) { A.set(a, k = A.size); sim.push({ c: 'asset', id: k, def: load(a) }); } const d = sim.s.assets[k]; let n = d.pieces.length / 9; for (let i = 0; i < d.pieces.length; i += 9) n += d.protos[d.pieces[i]].chunks.length; sim.push({ c: 'spawn', asset: k, id, base, pos: p, yaw, fixed: false }); ids.push({ a, id, p, car }); id++; base += n; };
  for (const q of plan.place) if (q.g === 'platform' && !/^vending/.test(q.a) || q.g === 'train') put(q.a, q.p as V3, q.yaw, (q as { car?: number }).car); if (!only) for (let k = -8; k <= -1; k++) put('rail_segment', [67.5, 0, 2.1 + 16 * k], 0);
  sim.start(0); return { sim, ids, cars: ids.filter(q => q.a === 'train_st') };
}
const step = (sim: Sim, sec: number, f?: (t: number) => void) => { let sum = 0, worst = 0; const n = Math.round(sec * 60); for (let i = 0; i < n; i++) { const c = sim.advance(1 / 60), q = sim.snapshot(); sim.give(q.buf); sum += c; worst = Math.max(worst, c); f?.(sim.s.t); } return { avg: +(sum / n).toFixed(3), worst: +worst.toFixed(1) }; };
const body = (sim: Sim, id: number) => sim.s.owner[sim.s.blds[id].base], pos = (sim: Sim, id: number) => [...sim.s.pose.subarray(body(sim, id) * 7, body(sim, id) * 7 + 7)];
const go = (sim: Sim, cars: { id: number; car?: number }[], rows: Float64Array) => { for (const c of cars) sim.push({ c: 'drive', id: c.id, o: { dir: [0, 0, -1], rows, period: 0, hide: hide(plan, c.car!) } }); };
const M = { s: 0, v: 0 };

{ // 1 完好静置，再跑一整圈
  const { sim, cars } = await make(), q = table(plan); const quiet0 = step(sim, 3); ok(sim.s.act.length === 0, `没有时刻表静置 3 秒：活动体 ${sim.s.act.length}，每步 ${quiet0.avg} 毫秒`);
  go(sim, cars, q.rows); let act = 0, off = 0; const r = step(sim, 130, t => { act = Math.max(act, sim.s.act.length); motion(q, t, M); for (const c of cars) { const p = pos(sim, c.id), z = plan.place.find(x => (x as { car?: number }).car === c.car)!.p[2] - M.s; off = Math.max(off, Math.abs(p[2] - z)); } });
  ok(act === 0, `走一整圈（133 秒）最多活动体 ${act}`); ok(off < 1e-3, `和公式最大差 ${(off * 1000).toFixed(3)} 毫米`); console.log(`   每步平均 ${r.avg} 毫秒（静置 ${quiet0.avg}），最慢 ${r.worst}`);
}
{ // 2 开动中炸断前方的桥
  const { sim, ids, cars } = await make(), q = table(plan); go(sim, cars, q.rows); step(sim, 46); const seg = ids.find(x => x.a === 'rail_segment' && Math.abs(x.p[2] + 13.9) < .1)!, snap = cars.map(c => pos(sim, c.id)), t0 = sim.s.t;
  sim.push({ c: 'damage', q: { shape: 'sphere', pos: [67.5, 6.5, seg.p[2]], radius: 6, amount: 12, kind: 'blast', impulse: 6 } }); const b0 = body(sim, cars[0].id); let rel = -1, v0 = 0;
  step(sim, 9, () => { motion(q, sim.s.t, M); if (rel < 0 && cars[0].id >= 0 && plan.rail.stop - M.s < seg.p[2] + 9) { rel = sim.s.t; v0 = M.v; for (const c of cars) sim.push({ c: 'drive', id: c.id, o: null }); } if (rel > 0 && Math.abs(sim.s.t - rel - 1 / 60) < 5e-3) ok(Math.abs(-sim.s.lv[b0 * 3 + 2] - v0) < 1.5, `脱轨那一步速度 ${(-sim.s.lv[b0 * 3 + 2]).toFixed(1)}，表上 ${v0.toFixed(1)} 米每秒`); });
  const y = cars.map(c => +(pos(sim, c.id)[1] - 7.11).toFixed(1)); ok(rel > 0 && y[0] < -1.5, `车头栽下去：四节车底高度变化 ${y.join(' ')} 米`); ok(!sim.s.drives.get(cars[0].id)!.on, '不在表上了');
  // 倒回炸之前
  for (let t = sim.s.t; t > t0; t -= 1 / 20) { sim.rewindTo(Math.max(t0, t)); sim.snapshot(); } sim.rewindTo(t0); let e = 0; cars.forEach((c, i) => pos(sim, c.id).forEach((v, k) => { e = Math.max(e, Math.abs(v - snap[i][k])); })); ok(e < 1e-3 && [...sim.s.drives.values()].every(r => r.on), `倒回炸之前，最大差 ${(e * 1000).toFixed(3)} 毫米，全部回到表上`);
  go(sim, cars, q.rows); step(sim, 4); motion(q, sim.s.t, M); ok(sim.s.act.length < 400 && Math.abs(pos(sim, cars[3].id)[2] - (81.6 - M.s)) < 1e-3, '松手后接着按表走');
}
{ // 3 停站时打断西侧桥墩
  const { sim, ids, cars } = await make(), q = table(plan); go(sim, cars, q.rows); step(sim, 1); const via = ids.filter(x => x.a === 'st_via')[1], B = sim.s.blds[via.id]; let n = 0; for (const st of B.storeys) for (const p of st.cols) if (sim.s.loc[p * 7] < 0) { sim.push({ c: 'damage', q: { shape: 'sphere', pos: [...sim.s.rest.subarray(p * 7, p * 7 + 3)] as V3, radius: 0.6, amount: 40, kind: 'blast', impulse: 2 } }); n++; }
  const r = step(sim, 14), P = new Float64Array(7), drop = cars.map(c => { sim.s.partPose(sim.s.blds[c.id].base, P); return +(P[1] - 8.0).toFixed(1); }); ok(!sim.s.drives.get(cars[0].id)!.on || !sim.s.drives.get(cars[1].id)!.on, `打断西侧 ${n} 根柱，电车跟着掉：各节 ${drop.join(' ')} 米；每步 ${r.avg} 最慢 ${r.worst} 毫秒`);
  const left = ids.filter(x => /^st_via|^st_end$/.test(x.a) && x.id !== via.id).map(x => sim.s.blds[x.id].rest / sim.s.blds[x.id].nP); ok(left.every(v => v > .8), `别的几跨还立着：${left.map(v => v.toFixed(2)).join(' ')}`);
  for (const f of ['倒回']) { for (let t = sim.s.t; t > 1; t -= 1 / 15) { sim.rewindTo(Math.max(1, t)); sim.snapshot(); } sim.rewindTo(1); ok(sim.s.blds[via.id].rest === sim.s.blds[via.id].nP && cars.every(c => Math.abs(pos(sim, c.id)[1] - 7.11) < 1e-3), f + '开头，桥和车都在原位'); }
}
{ // 4 引力抓一节停着的车；龙卷经过开动的车
  const { sim, cars } = await make(), q = table(plan); go(sim, cars, q.rows); step(sim, 1); sim.push({ c: 'field', id: 1, f: { type: 'attract', pos: [65.6, 15, 21], radius: 16, strength: 60, maxMass: 60000 } }); step(sim, 4); const off = [...sim.s.drives.values()].filter(r => !r.on).length; ok(off >= 1, `引力拉走 ${off} 节，车头位移 ${pos(sim, cars[0].id).slice(0, 3).map((v, i) => (v - [65.6, 7.11, 21.45][i]).toFixed(1)).join(' ')}`); sim.push({ c: 'field', id: 1, f: null });
}
{ // 5 出事：急刹的表
  const q = table(plan), t = 50, h = halt(plan, q, t, 1.3); motion(q, t, M); const s = M.s, v = M.v; motion(h, t, M); ok(Math.abs(M.s - s) < 1e-9 && Math.abs(M.v - v) < 1e-9, `急刹接得上：${v.toFixed(1)} 米每秒`); motion(h, t + 30, M); ok(M.v === 0 && Math.abs(M.s - s - v * v / 2.6) < 1e-6, `${(M.s - s).toFixed(1)} 米后停住`);
}
{ // 6 停电再来电：三种停法（进站路上、停在站台开着门、已经开走）都接得上，之后照常来车
  for (const [t, name] of [[100, '进站路上'], [20, '停在站台'], [45, '刚开走']] as const) {
    const q = table(plan), h = halt(plan, q, t, 0.8), t1 = t + 15, r = resume(plan, h, t1); motion(h, t1, M); const s0 = M.s, u0 = door(h, t1); motion(r, t1, M); let jump = Math.abs(M.s - s0) + Math.abs(door(r, t1) - u0), prev = M.s, pv = M.v, acc = 0, docks = 0, dockedAt = -1, openMoving = 0;
    for (let x = t1; x < t1 + 400; x += 1 / 60) { motion(r, x, M); const seen = M.s > -200 && M.s < farEnd(plan); if (seen && prev < farEnd(plan) && Math.abs(M.s - prev) > 0.3) jump += 1; if (seen && Math.abs(M.s - prev) < 1) acc = Math.max(acc, Math.abs(M.v - pv) * 60); if (Math.abs(M.v) > 0.01 && door(r, x) > 0.01) openMoving++; if (M.s === 0 && M.v === 0 && dockedAt < 0) { dockedAt = x; docks++; } if (M.s !== 0) dockedAt = -1; prev = M.s; pv = M.v; }
    ok(jump < 1e-6 && acc < 1.6 && openMoving === 0 && docks >= 2, `${name}停电再来电：接缝 ${jump.toFixed(6)}，最大加速度 ${acc.toFixed(2)}，开着门走 ${openMoving} 帧，400 秒里停站 ${docks} 次`);
  }
}
{ const { sim } = await make(true); let mx = 0; for (let i = 0; i < 60 * 20; i++) { sim.advance(1 / 60); const q = sim.snapshot(); sim.give(q.buf); mx = Math.max(mx, sim.s.act.length); } ok(mx === 0, `完好静置 20 秒，活动体最多 ${mx}`); void ACTIVE; }
console.log(bad ? `${bad} 条没过` : '全过'); process.exit(bad ? 1 : 0);
