// 塌楼测试台：大楼用各种打法各打一遍，看塌不塌、歪不歪、叠不叠、快不快，再倒流归位。不过就退出码 1。
//   A=tower_c ON=bld ENVS="GROUND=1" T=600 src/destruction/test/run.sh fell [打法…]   不写打法就跑全部；A=proto_c 用 proto.py 拼的盒子替身
//   打法：corner front three（打不倒的）  all half two colsonly mid quake quakex frost2 meteor（要塌的）  city（三栋大楼加三栋小楼先后全塌，单独点名才跑）  sheets（小楼的整张吊顶一起掉，单独点名才跑）  swing（塌一半倒回去松手，来回十二次，单独点名才跑）
//   ENVS 里还有：THREADS 物理线程（缺省 3） MAX 动体上限（缺省 4200） SEED 随机种子（缺省 7） SEC 塌完看到第几秒（缺省 12） V=1 打印主片一路的样子 INFO=1 打印柱群 TIME=1 耗时超标也算不过
//   GROUND=1 摆到真街区的地面和邻楼中间（tower_c 旁边再摆上能拆的 zakkyo_c），不写就是一块平地
import { readFileSync } from 'node:fs';
import layout from '../../city/layout.json';
import { toDef } from '../asset';
import { HIDDEN, K, M, REST } from '../defs';
import { RuinSim } from '../ruin/sim';
import { loose as drop1 } from '../sim/damage';
import { Sim } from '../sim/sim';
import { GONE, INTACT, tall, type Bld } from '../sim/state';
import { components, supportReport } from '../sim/structure';
import type { BuildingAsset } from '../../core/contracts';
import { floating } from './check-util';
import { fresh, popped } from './host';
import { blast, report } from './harness';
declare const process: { env: Record<string, string | undefined>; argv: string[]; exit(n: number): never };

type V3 = [number, number, number];
const E = process.env, NAME = E.A ?? 'proto_c', REAL = !!E.GROUND, THREADS = +(E.THREADS ?? 3), MAX = +(E.MAX ?? 4200), SEC = +(E.SEC ?? 12), DEG = 180 / Math.PI;
const FALL = ['all', 'half', 'two', 'colsonly', 'mid', 'quake', 'quakex', 'frost2', 'meteor'], STAND = ['corner', 'front', 'three'];
let bad = 0, tag = ''; const ok = (name: string, pass: boolean, info: unknown = '') => { if (!pass) { bad++; console.log('不过', tag, name, JSON.stringify(info)); } };
const json = (n: string) => JSON.parse(readFileSync(n + '.json', 'utf8')) as BuildingAsset & Record<string, unknown>;

// ---------- 摆 ----------
/** 替身和旧资产都摆在同名真楼的位置上 */
const site = (n: string) => layout.buildings.find(b => b.a === n.replace(/^proto/, 'tower').replace(/0$/, ''))!;
async function world(names: string[], seed = +(E.SEED ?? 7)) {
  const sim = new Sim(await fresh(THREADS) as never, MAX, seed); sim.s.ruin = new RuinSim(sim.s); let base = 0;
  names.forEach((n, id) => {
    const def = toDef(json(n)), L = REAL ? site(n) : null, yaw = L?.yaw ?? 0, d = def.size[2] / 2, pos: V3 = L ? [L.front[0] - Math.sin(yaw) * d, 0, L.front[1] - Math.cos(yaw) * d] : [0, 0, 0];
    sim.push({ c: 'asset', id, def }); sim.push({ c: 'spawn', asset: id, id, base, pos, yaw, fixed: false }); base += def.pieces.length / 9; for (let i = 0; i < def.pieces.length; i += 9) base += def.protos[def.pieces[i]].chunks.length;
  });
  if (REAL) {
    const b = (readFileSync as unknown as (p: string) => { buffer: ArrayBuffer; byteOffset: number; length: number })('height.bin'), J = json('colliders') as unknown as { boxes: number[][]; rest: Record<string, number[][]> };
    sim.push({ c: 'ground', x0: -119.875, z0: -119.875, step: 0.25, nx: 960, nz: 960, y: new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), scale: 0.001 });
    sim.push({ c: 'static', boxes: [...J.boxes, ...Object.values(J.rest).flat()].map(q => ({ pos: [q[0], q[1], q[2]] as V3, half: [q[3], q[4], q[5]] as V3, yaw: q[6] })) });
  }
  sim.start(0); return sim;
}
/** 逐块记下归谁、什么状态、伤到哪、在哪；倒流以后要逐数相等 */
const snap = (sim: Sim) => { const s = sim.s, pose = new Float64Array(s.nParts * 7), P = new Float64Array(7); for (let p = 0; p < s.nParts; p++) if (s.owner[p] !== HIDDEN) { s.partPose(p, P); pose.set(P, p * 7); } return { own: s.owner.slice(0, s.nParts), st: s.st.slice(0, s.nParts), wear: s.wear.slice(0, s.nParts), brittle: s.brittle.slice(0, s.nParts), link: s.linkOk.slice(0, s.nLinks), pose }; };
type Shot = ReturnType<typeof snap>;
const differ = (a: Shot, b: Shot) => { let n = 0; for (let p = 0; p < a.own.length; p++) { let d = a.own[p] !== b.own[p] || a.st[p] !== b.st[p] || a.wear[p] !== b.wear[p] || a.brittle[p] !== b.brittle[p]; for (let k = 0; k < 7; k++) d ||= a.pose[p * 7 + k] !== b.pose[p * 7 + k]; if (d) n++; } for (let l = 0; l < a.link.length; l++) if (a.link[l] !== b.link[l]) n++; return n; };
const back = (sim: Sim, to: number) => { while (sim.s.t > to + 1e-9) { sim.rewindTo(Math.max(to, sim.s.t - 0.05)); sim.give(sim.snapshot().buf); } };
const rest = (sim: Sim, b: Bld, above = -Infinity) => { const s = sim.s; let n = 0; for (let p = b.base; p < b.base + b.nP; p++) if (s.owner[p] === REST && s.st[p] !== GONE && s.loc[p * 7 + 1] > above) n++; return n; };
/** check-util 会把悬着的逐个打印出来，这里要先减掉资产里本来就悬着的，自己报 */
const quiet = (s: Sim['s']) => { const log = console.log; console.log = () => {}; try { return floating(s); } finally { console.log = log; } };
/** 留在原位的必须连得到地基 */
const loose = (sim: Sim) => sim.s.blds.reduce((n, b) => n + (b.car ? 0 : components(sim.s, b, REST).filter(L => !L.some(p => sim.s.anchored[p])).reduce((m, L) => m + L.length, 0)), 0);

/** 磨损、超载、楼受的推里不许有坏数：柱子一旦记上就再也打不断。查一遍，报有几处 */
const rot = (sim: Sim) => { const s = sim.s; let n = 0; for (let p = 0; p < s.nParts; p++) if (!Number.isFinite(s.wear[p]) || !Number.isFinite(s.over[p])) n++; for (const b of s.blds) if (b && ![b.push.n, b.push.x, b.push.y, b.push.z].every(Number.isFinite)) n++; return n; };

/** 推着走，顺便记耗时和活着的体 */
class Clock {
  ms: number[] = []; act = 0; alive = 0; /** 压层的声响各在什么时候 */ beat: number[] = [];
  constructor(readonly sim: Sim) {}
  run(sec: number, each?: () => void) { const { sim } = this, s = sim.s; for (let i = Math.round(sec * 60); i > 0; i--) { this.ms.push(sim.advance(1 / 60)); const q = sim.snapshot(); for (const v of q.ev as unknown as { k: string; e: { size: number[] } }[]) if (v.k === 'collapse' && v.e.size[1] === 3) this.beat.push(s.t); sim.give(q.buf); this.act = Math.max(this.act, s.act.length); this.alive = Math.max(this.alive, s.nAlive); each?.(); } }
  zero() { this.ms.length = this.beat.length = 0; this.act = this.alive = 0; }
  stat() { const q = this.ms.slice().sort((a, b) => a - b), at = (f: number) => +q[Math.min(q.length - 1, Math.floor(q.length * f))].toFixed(1); return { mid: at(0.5), p95: at(0.95), max: at(1) }; }
}

// ---------- 打 ----------
function hit(c: Clock, b: Bld, m: string): number {
  const sim = c.sim, s = sim.s, hx = b.def.size[0] / 2, hz = b.def.size[2] / 2, yaw = 2 * Math.atan2(b.pose[4], b.pose[6]), co = Math.cos(yaw), si = Math.sin(yaw), at = (x: number, y: number, z: number): V3 => [b.pose[0] + x * co + z * si, b.pose[1] + y, b.pose[2] - x * si + z * co];
  const cut = (pick: (x: number, z: number, f: number, k: number) => boolean) => { let n = 0; for (const st of b.storeys) for (const p of st.cols) if (pick(s.loc[p * 7], s.loc[p * 7 + 2], s.floor[p], s.kind[p])) { sim.push(blast({ pos: [...s.rest.subarray(p * 7, p * 7 + 3)] as V3, radius: 0.5, amount: 40, impulse: 2 })); n++; } return n; };
  const crack = (dx: number, dz: number) => { for (let q = -hz - 1; q < hz + 1; q += 2.6) sim.push(blast({ pos: at(-dx * q, -3, dz ? -q : hz - 3), radius: 7, amount: 8, kind: 'quake', impulse: 3.2 })); return 0; }; // 和地裂法术打在柱脚上的一样
  switch (m) {
    case 'all': return cut((_x, _z, f) => f === 0);
    case 'half': return cut((_x, z, f) => f === 0 && z > 0);
    case 'corner': return cut((x, z, f) => f === 0 && z > hz - 1.2 && x < 1 - hx);
    case 'front': return cut((_x, z, f) => f === 0 && z > hz - 1.2);
    case 'two': return cut((_x, z, f) => f === 0 && z > hz - 6.2);
    case 'colsonly': return cut((_x, _z, f, k) => f === 0 && k === K.column);
    case 'mid': return cut((_x, _z, f) => f === 6);
    case 'quake': return crack(0, 1);
    case 'quakex': return crack(1, 0);
    case 'frost2': sim.push({ c: 'damage', q: { shape: 'capsule', pos: at(0.5 - hx, 2, hz - 3.4), to: at(hx - 0.5, 2, hz - 3.4), radius: 6.5, amount: 7, kind: 'quake', impulse: 6, dir: [0, 0.2, 1] } }); return 0;
    case 'meteor': sim.push(blast({ pos: at(0, 3, hz - 2), radius: 12.5, amount: 8.5, impulse: 26 })); return 0;
    case 'three': for (let k = -1; k < 2; k++) { sim.push(blast({ pos: at(k * hx * 0.6, 3, hz), radius: 5, amount: 3.3, impulse: 15 })); c.run(0.4); } return 0;
  }
  throw new Error('没有这种打法 ' + m);
}

// ---------- 一种打法从头到尾 ----------
/** 返回打法 three 的两样：没塌、八秒后停稳 */
async function one(m: string, seed = +(E.SEED ?? 7)) {
  tag = NAME + ' ' + m + (seed === 7 ? '' : ` 种子 ${seed}`); const sim = await world(REAL && /_c0?$/.test(NAME) ? [NAME, 'zakkyo_c'] : [NAME], seed), s = sim.s, b = s.blds[0], c = new Clock(sim), s0 = snap(sim), hung = new Set(REAL ? [] : quiet(s)); // 资产里本来就没挨着的灯、招牌不算
  ok('分得出柱群', tall(b), b.storeys.length); const lean = Math.max(...b.storeys.map(q => q.lean)); ok('完好时不偏心', lean < 0.3, lean);
  if (E.INFO) console.log(tag, '件', b.nP, '吨', Math.round(b.mass / 1e3), '层', b.storeys.length, '每层柱', b.storeys.map(q => q.cols.length).join(), '每层最大偏心', lean.toFixed(2), '格', b.cells.length, JSON.stringify(supportReport(s, b)));
  // 塌的时候只有外皮的柱、梁有碰撞盒，它们的质心不能离全楼的太远
  const com = (f: (p: number) => boolean) => { let w = 0, x = 0, z = 0; for (let p = b.base; p < b.base + b.nP; p++) if (f(p)) { w += s.mass[p]; x += s.mass[p] * s.loc[p * 7]; z += s.mass[p] * s.loc[p * 7 + 2]; } return [x / w, z / w]; }, A = com(() => true), B = com(p => !!s.skin[p] && s.kind[p] <= K.beam), off = Math.hypot(A[0] - B[0], A[1] - B[1]); ok('塌落质心不偏', off < 1, off);
  const r0 = rest(sim, b), n0 = s.blds[1] ? rest(sim, s.blds[1]) : 0; c.run(1); ok('自己站着不动', rest(sim, b) === r0 && !s.act.length, [r0, rest(sim, b), s.act.length]); c.zero();
  const t0 = s.t, n = hit(c, b, m), tr: string[] = []; let t1 = 0, t2 = 0, tilt = 0, k = 0, drop = 0, hang = 0; const still = new Map<object, number>(); // 每片各停了多久，取最久的
  // 重件掉下来以后又往上窜了多少：按每件自己到过的最低点算
  const loY = new Float32Array(b.nParts).fill(1e9), up = new Float32Array(b.nParts), PU = new Float64Array(7), rise = () => { for (let i = 0; i < b.nParts; i++) { const p = b.base + i, o = s.owner[p]; if (o < 0 || s.falling[o] || s.mass[p] < 100) continue; s.partPose(p, PU); if (PU[1] < loY[i]) loY[i] = PU[1]; else if (PU[1] - loY[i] > up[i]) up[i] = PU[1] - loY[i]; } };
  c.run(SEC, () => {
    k++; rise(); for (const f of s.falls) if (f.bld === 0 && f.end > s.t) { t1 ||= s.t; t2 = s.t; const i = f.b * 7, q = Math.acos(Math.min(1, 1 - 2 * (s.pose[i + 3] ** 2 + s.pose[i + 5] ** 2))) * DEG, N = s.parts[f.b].length; if (N > 200) tilt = Math.max(tilt, q); if (N > 120 && s.lv[f.b * 3 + 1] > -0.3 && s.t - t1 > 0.1) { still.set(f, (still.get(f) ?? 0) + 1 / 60); hang = Math.max(hang, still.get(f)!); } if (E.V && k % 24 === 0) tr.push(`${(s.t - t0).toFixed(1)}秒 ${N}件 歪${q.toFixed(0)} ${s.lv[f.b * 3 + 1].toFixed(1)}米/秒`); }
    if (k === 480) drop = s.act.filter(q => Math.hypot(s.lv[q * 3], s.lv[q * 3 + 1], s.lv[q * 3 + 2]) > 0.25).length; // 打完第 8 秒还看得出在动的有几个（卡在一起慢慢挤的不算）
  });
  const T = c.stat(), r1 = rest(sim, b), P = new Float64Array(7); let big = 0, flat = 0, x = 0, z = 0, w = 0, top = 0;
  for (let p = b.base; p < b.base + b.nP; p++) { if (s.owner[p] < 0) continue; s.partPose(p, P); x += s.mass[p] * P[0]; z += s.mass[p] * P[2]; w += s.mass[p]; top = Math.max(top, P[1]); if (s.kind[p] === K.slab && s.mass[p] > 3000) { big++; if (1 - 2 * (P[3] ** 2 + P[5] ** 2) > 0.85) flat++; } } const drift = w ? Math.hypot(x / w - b.pose[0], z / w - b.pose[2]) : 0;
  console.log(tag, `断${n} ${t1 ? `塌 ${(t1 - t0).toFixed(1)}到${(t2 - t0).toFixed(1)}秒` : '没塌'} 原位${r0}剩${r1} 歪${tilt.toFixed(0)}度 停${hang.toFixed(1)}秒 重心离楼心${drift.toFixed(1)}米 大板${big}平躺${flat} 最高${top.toFixed(0)}米 动${c.act} 活${c.alive} 每步 中${T.mid} p95 ${T.p95} 最大${T.max}${n0 ? ` 邻楼${n0}剩${rest(sim, s.blds[1])}` : ''}`); if (tr.length) console.log('   ' + tr.join(' | '));
  { let n2 = 0, n3 = 0, kg = 0, hi = 0, w = 0; for (let i = 0; i < b.nParts; i++) { if (up[i] > 2) { n2++; kg += s.mass[b.base + i]; } if (up[i] > 3) n3++; if (up[i] > hi) { hi = up[i]; w = i; } } console.log(`   往上窜 超过2米 ${n2} 件 ${(kg / 1e3).toFixed(0)} 吨，超过3米 ${n3} 件，最多 ${hi.toFixed(1)} 米（${Math.round(s.mass[b.base + w])} 公斤）`); if (['all', 'half', 'two', 'colsonly', 'mid'].includes(m)) ok('重件掉下来不往上窜', n3 <= 12, n3); }
  const beat = c.beat.slice(), gap = Math.min(9, ...beat.slice(1).map((v, i) => v - beat[i])); if (t1) console.log('   压层', beat.length, '下，最密隔', gap.toFixed(2), '秒：', beat.map(v => (v - t0).toFixed(1)).join(' '));
  if (STAND.includes(m) && m !== 'three') { ok('打不倒', !t1, t1 - t0); ok('八秒后停稳', drop < 10, drop); ok('掉得不多', r0 - r1 < 30, r0 - r1); }
  else if (m === 'three') { /* 见 three() */ }
  else {
    ok('会塌', t1 > 0); ok('九秒内塌完', t2 - t0 < 9, t2 - t0); const left = m === 'mid' ? rest(sim, b, b.storeys[6].y + 0.5) : r1; ok(m === 'mid' ? '上半截塌完' : '塌干净', left < 60, left); ok('不歪过 25 度', tilt <= 25, tilt); ok('不停在半空', hang < 1, hang);
    if (m === 'all') ok('往下坐，不往外倒', drift <= (REAL ? 6 : 4), drift); /* 真街区里背后贴着拆不掉的邻楼，碎料只能往街上淌 */ if (m === 'all' && MAX >= 4200) ok('楼板成叠', big >= 120 && flat > big / 2, [big, flat]); if (m === 'all' && b.storeys.length) ok('压层有节奏', beat.length >= (MAX < 4200 ? 5 : 6) /* 换种子时多在 9 到 13，偶尔 6、7 */ && beat.length <= 16 && gap > 0.27, [beat.length, gap]);
  }
  ok('没有坏数', !rot(sim), rot(sim)); ok('留在原位的都连着地基', loose(sim) === 0, loose(sim)); ok('刚体不超上限', c.act <= MAX * 1.08 && c.alive <= 6600, [c.act, c.alive]); // 上限管的是同时在动的；连停稳的一起另有总数 6500
  const slow = THREADS >= 3 ? T.p95 > 13 || T.max > 65 : T.p95 > 11; if (slow) { console.log('  慢', tag, JSON.stringify(T)); if (E.TIME) bad++; }
  if (!REAL) { for (let i = 0; i < 20 && s.act.length; i++) c.run(1); const f = quiet(s).filter(i => !hung.has(i)); ok('停稳的碎块没有悬空', !f.length, f.slice(0, 8).map(i => i < 0 ? { 原位: -1 - i } : { 体: i, 块: s.parts[i].slice(0, 3), 高: +s.pose[i * 7 + 1].toFixed(1) })); } // 真街区里地面不平、邻楼不在表里，只在平地上查
  // 倒到塌了一半的地方松手，接着能塌完；再倒回开头，逐数和没打过一样
  if (t1) { back(sim, (t1 + t2) / 2); c.run(8); const l = m === 'mid' ? rest(sim, b, b.storeys[6].y + 0.5) : rest(sim, b); ok('半路松手接着塌完', l < 60 && !s.falls.some(f => f.bld === 0 && f.end > s.t), l); }
  back(sim, 0); const d = differ(s0, snap(sim)); ok('倒流归位', d === 0, d); if (d) console.log('  ', JSON.stringify(report(sim)));
  return { 站住: !t1, 停稳: drop < 10 };
}

/** 三炮打一侧，掉一百多件，本来就在边上：同一份引擎换种子，tower_a 四五局里就有一局会塌（改接触参数之前也是 31 局塌 5 局）。只看一个种子等于抛硬币，所以头一个不过就再走四个，五个里多半站住、站住的里多半停稳才算过 */
async function three() {
  const R = [await one('three')]; if (!R[0].站住 || !R[0].停稳) for (let q = 8; q < 12; q++) R.push(await one('three', q));
  tag = NAME + ' three'; const n = R.length, up = R.filter(r => r.站住), calm = up.filter(r => r.停稳).length; ok('多半打不倒', up.length * 2 > n, [up.length, n]); ok('多半八秒后停稳', calm * 2 > up.length, [calm, up.length]);
}

/** 塌到一半倒回去再松手，来回十二次：最后一次塌完的快慢要和直接塌差不多 */
async function swing() {
  tag = NAME + ' swing'; const time = async (n: number) => { const sim = await world([NAME]), s = sim.s, b = s.blds[0], c = new Clock(sim); c.run(0.5); const t0 = s.t; hit(c, b, 'all'); for (let i = 0; i < n; i++) { c.run(t0 + 2.6 - s.t); back(sim, t0 + 0.9); } let t2 = 0, v = 0; c.run(14, () => { for (const f of s.falls) if (f.end > s.t) { t2 = s.t; v = Math.min(v, s.lv[f.b * 3 + 1]); } }); const k = Math.max(...s.falls.map(f => f.k)); sim.free(); return { t: +(t2 - t0).toFixed(1), v: +v.toFixed(1), k: +k.toFixed(1) }; };
  const a = await time(0), z = await time(12); console.log(tag, '直接塌', JSON.stringify(a), '来回十二次后', JSON.stringify(z)); ok('来回倒流不越塌越慢', z.t < a.t * 1.25 + 0.3, [a.t, z.t]);
}

/** 三栋大楼一起断光底层，十秒后三栋小楼再断光 */
async function city() {
  tag = 'city'; const pre = NAME.replace(/_.*/, ''), old = /0$/.test(NAME) ? '0' : '', sim = await world([...'abc'].map(q => pre + '_' + q + old).concat('zakkyo_a', 'zakkyo_b', 'zakkyo_c')), s = sim.s, c = new Clock(sim), s0 = snap(sim), left = () => s.blds.map(b => rest(sim, b)); c.run(0.5); const r0 = left(); c.zero();
  for (const b of s.blds.slice(0, 3)) { hit(c, b, 'all'); c.run(+(E.GAP ?? 0)); } c.run(10); for (const b of s.blds.slice(3)) hit(c, b, 'all'); c.run(8); const r1 = left(), T = c.stat();
  console.log(tag, '块', s.nParts, '原位', r0.join(), '剩', r1.join(), `动${c.act} 活${c.alive} 每步 中${T.mid} p95 ${T.p95} 最大${T.max}`); ok('全塌', r1.every(v => v < 60), r1); ok('活着的体不超 6600', c.alive <= 6600, c.alive); ok('没有坏数', !rot(sim), rot(sim)); back(sim, 0); const d = differ(s0, snap(sim)); ok('倒流归位', d === 0, d);
}

/** 三栋小楼的整张吊顶一起松开，接触里会有刚碎出来、还没称过质量的块。之后每根还站着的柱子都要打得断 */
async function sheets() {
  let all = 0; for (const n of ['zakkyo_a', 'zakkyo_b', 'zakkyo_c']) {
    tag = n + ' sheets'; const sim = await world([n]), s = sim.s, b = s.blds[0], c = new Clock(sim), s0 = snap(sim), q = s.q, drain = q.drainContactForceEvents.bind(q); let bare = 0, k = 0; c.run(0.5);
    q.drainContactForceEvents = f => drain(e => { for (const h of [e.collider1(), e.collider2()]) { const p = s.colPart.get(h), o = p === undefined ? REST : s.owner[p]; if (o >= 0 && !(s.bmass[o] > 0)) bare++; } f(e); });
    for (let p = b.base; p < b.base + b.nP; p++) if (s.kind[p] === K.prop && s.mat[p] === M.concrete && s.chunkN[p] > 1 && s.half[p * 3] * s.half[p * 3 + 2] > 1 && s.owner[p] === REST) { drop1(s, p, false, 0); k++; } c.run(0.2);
    const cols = b.storeys.flatMap(f => f.cols).filter(p => s.owner[p] === REST && s.st[p] === INTACT), bad = rot(sim); for (const p of cols) sim.push(blast({ pos: [...s.rest.subarray(p * 7, p * 7 + 3)] as V3, radius: 1.5, amount: 40, impulse: 5 })); c.run(0.1); const up = cols.filter(p => s.owner[p] === REST && s.st[p] === INTACT).length;
    console.log(tag, '吊顶', k, '没称过质量的接触', bare, '坏数', bad, '柱', cols.length, '轰完没断', up); all += bare; ok('没有坏数', !bad && !rot(sim), [bad, rot(sim)]); ok('柱子打得断', !up, up); back(sim, 0); const d = differ(s0, snap(sim)); ok('倒流归位', d === 0, d); sim.free();
  }
  ok('碰上了没称过质量的块（没碰上等于没测）', all > 0);
}

const pick = process.argv.slice(2).filter(Boolean); for (const m of pick.length ? pick : [...STAND, ...FALL]) await (m === 'city' ? city() : m === 'sheets' ? sheets() : m === 'swing' ? swing() : m === 'three' ? three() : one(m));
tag = ''; ok('没有好件在地面以上被直接删掉', !popped.parts, popped); console.log(bad ? `有 ${bad} 项不过` : '全部通过'); process.exit(bad ? 1 : 0);
