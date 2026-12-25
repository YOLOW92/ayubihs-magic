// 第二组断言：倒的方向、细料守恒、不留整层、招贴不悬空、远历史、陨石重放、霜、多栋废墟不互相挤掉。不过就退出码 1
declare const process: { argv: string[]; exit(n: number): never };
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { toDef } from '../asset';
import { HIDDEN, K, M, REST } from '../defs';
import { Sim } from '../sim/sim';
import { FROZEN, GONE, INTACT, PARTIAL, type State } from '../sim/state';
import { components } from '../sim/structure';
import { floating } from './check-util';
import { blast, cut, make, real, report, run } from './harness';
import { testBuilding } from '../testAsset';

let bad = 0; const only = process.argv[2]; const ok = (n: string, pass: boolean, i: unknown = '') => { console.log(pass ? '通过' : '不过', n, typeof i === 'string' ? i : JSON.stringify(i)); if (!pass) bad++; };
const away = (s: State, id = 0) => { const b = s.blds[id]; let n = 0; for (let p = b.base; p < b.base + b.nP; p++) if (s.owner[p] !== REST || s.st[p] !== INTACT) n++; return n; };
const back = (sim: Sim, to: number, speed = 5) => { while (sim.s.t > to + 1e-9) { const t = sim.s.t; sim.rewindTo(Math.max(to, t - speed / 60)); sim.give(sim.snapshot().buf); if (sim.s.t === t) break; } };
const test = async (n: string, f: () => Promise<void>) => { if (!only || n === only) await f(); };

await test('dir', async () => {
  for (const [n, dx, dz] of [['前', 0, 1], ['后', 0, -1], ['左', -1, 0], ['右', 1, 0]] as const) {
    const sim = await make(), s = sim.s, b = s.blds[0]; run(sim, 0.2); const hx = b.def.size[0] / 2, hz = b.def.size[2] / 2; cut(sim, (x, z, f) => f === 0 && (dx ? x * dx > hx * 0.15 : z * dz > hz * 0.15)); let lean = -9, mass = 0;
    run(sim, 3, i => { if (i !== 95) return; let big = -1; for (let q = 0; q < s.nb; q++) if (s.alive[q] && (big < 0 || s.bmass[q] > s.bmass[big])) big = q; const i7 = big * 7, x = s.pose[i7 + 3], y = s.pose[i7 + 4], z = s.pose[i7 + 5], w = s.pose[i7 + 6]; lean = 2 * (x * y - z * w) * dx + 2 * (y * z + x * w) * dz; mass = s.bmass[big]; });
    let cx = 0, cz = 0, m = 0; const P = new Float64Array(7); for (let p = b.base; p < b.base + b.nParts; p++) if (s.owner[p] !== HIDDEN && s.st[p] === INTACT) { s.partPose(p, P); m += s.mass[p]; cx += s.mass[p] * P[0]; cz += s.mass[p] * P[2]; } ok(`断${n}侧往${n}倒`, lean > 0.1 && (cx * dx + cz * dz) / m > 0.5, { 倾斜: +lean.toFixed(2), 当时最大一块吨: Math.round(mass / 1000), 重心挪了米: +((cx * dx + cz * dz) / m).toFixed(1) });
  }
});
await test('all', async () => {
  const sim = await make(), s = sim.s, b = s.blds[0]; run(sim, 0.2); let stone0 = 0; for (let p = b.base; p < b.base + b.nP; p++) if (s.mat[p] <= M.brick) stone0 += s.mass[p]; cut(sim, (_x, _z, f) => f === 0); let peak = 0; run(sim, 12, () => { peak = Math.max(peak, s.act.length); });
  let big = 0, stone = 0; const L: number[] = []; for (let q = 0; q < s.nb; q++) if (s.alive[q]) big = Math.max(big, s.parts[q].filter(p => s.parent[p] < 0).length); for (const c of components(s, b, REST)) big = Math.max(big, c.length);
  for (let p = b.base; p < b.base + b.nParts; p++) if (s.owner[p] !== HIDDEN && s.st[p] === INTACT && s.mat[p] <= M.brick) { stone += s.mass[p]; L.push(2 * Math.max(s.half[p * 3], s.half[p * 3 + 1], s.half[p * 3 + 2])); } L.sort((x, y) => x - y); const kg = s.fineKg;
  ok('断全部底柱：最大连片不过四分之一', big <= b.nP * 0.25, { big, of: b.nP }); ok('碎块加细料的质量守恒', Math.abs((stone + kg) / stone0 - 1) < 0.05, { 原来吨: Math.round(stone0 / 1000), 碎块吨: Math.round(stone / 1000), 细料吨: Math.round(kg / 1000) }); ok('倒完的高度', report(sim).top < b.def.size[1] * 0.4, { ...report(sim), 同时在动最多: peak, 碎块长边中位: L[L.length >> 1].toFixed(2), 细料堆最高: Math.max(...Array.from({ length: s.heap.n }, (_, i) => Math.max(...Array.from({ length: s.heap.n }, (_, j) => s.heap.fineAt(i, j))))).toFixed(2) });
});
await test('hang', async () => {
  const sim = await make(), s = sim.s, b = s.blds[0], hz = b.def.size[2] / 2, hx = b.def.size[0] / 2; let worst = 0, film = 0; run(sim, 0.2); const was = new Set(floating(s));
  for (const [x, y, z, r, a] of [[0, 7, hz, 4.5, 2.2], [hx * 0.6, 13, hz, 3.5, 1.4], [-hx, 10, 0, 4, 2.5], [0, 16, hz, 5, 1.2]] as const) { sim.push(blast({ pos: [x, y, z], radius: r, amount: a })); run(sim, 2.5); const L = floating(s).filter(v => v < 0 && !was.has(v)); worst = Math.max(worst, L.length); }
  for (let i = 0; i < b.nP; i++) { const p = b.base + i; if (s.kind[p] !== K.prop || s.owner[p] !== REST || s.st[p] !== INTACT || s.mass[p] > 6) continue; for (let a = b.adj0[i]; a < b.adj0[i + 1]; a++) { const q = b.base + b.adjTo[a]; if (s.kind[q] === K.glass && s.st[q] === GONE) film++; } } ok('炸四下以后没有悬在空中的件', worst === 0, worst); ok('玻璃碎了招贴不留', film === 0, film); void PARTIAL;
});
await test('old', async () => {
  const sim = await make(), s = sim.s; run(sim, 5); cut(sim, (_x, _z, f) => f === 0); run(sim, 25); sim.push(blast({ pos: [0, 2, 10], radius: 7, amount: 1, impulse: 14 })); run(sim, 85); const lo = sim.oldest, a0 = away(s); back(sim, 0); ok('倒到底停在历史尽头，不谎报', Math.abs(s.t - lo) < 0.02 && s.t > 15 && away(s) === a0, { 停在: +s.t.toFixed(2), 历史从: +lo.toFixed(2), 离位: away(s) }); ok('还能倒 60 秒以上', 115 - lo > 60, +(115 - lo).toFixed(1)); run(sim, 1); ok('松手后照常', !Number.isNaN(s.pose[0]) && s.t > lo + 0.9);
});
await test('later', async () => {
  const sim = await make(), s = sim.s, b = s.blds[0], hz = b.def.size[2] / 2; run(sim, 0.2); const was = new Set(floating(s)); for (const [x, y] of [[0, 8], [-3, 14], [3, 18]] as const) { sim.push(blast({ pos: [x, y, hz], radius: 5, amount: 2.4 })); run(sim, 5); } run(sim, 6); ok('炸完停稳', s.act.length < 4, s.act.length); cut(sim, (_x, _z, f) => f === 0); run(sim, 14); const F = floating(s).filter(v => !was.has(v)); ok('先炸后塌：先前掉在楼板上的东西不会留在半空', F.length === 0, F.length);
});
// 倒到正在歪、正在压碎、刚裂开的时候松手：都要接着塌完，不能僵在半空
await test('mid', async () => {
  for (const at of [0.9, 1.7, 2.6]) { const sim = await make(), s = sim.s, b = s.blds[0]; run(sim, 0.2); cut(sim, (_x, z, f) => f === 0 && z > 0); run(sim, 5); back(sim, 0.2 + at, 3); const n = s.falls.length; run(sim, 9); const r = report(sim); let stone0 = 0, stone = 0; for (let p = b.base; p < b.base + b.nParts; p++) { if (s.mat[p] > M.brick) continue; if (s.parent[p] < 0) stone0 += s.mass[p]; if (s.owner[p] !== HIDDEN && s.st[p] === INTACT) stone += s.mass[p]; } ok(`塌到 ${at} 秒倒回来松手，接着塌完`, r.top < b.def.size[1] * 0.45 && Math.abs((stone + s.fineKg) / stone0 - 1) < 0.05, { 当时在塌: n, top: r.top, 还动: r.act, 质量比: +((stone + s.fineKg) / stone0).toFixed(3) }); }
});
await test('meteor', async () => {
  const sim = await make(), s = sim.s, b = s.blds[0], hz = b.def.size[2] / 2; run(sim, 0.3); sim.push({ c: 'launch', ext: 1000001, pos: [2, 40, hz + 26], vel: [0, -26, -26], radius: 2.2, density: 2600, hit: { amount: 6, radius: 9, impulse: 20 } }); let at = 0; run(sim, 5, () => { if (!at) for (const o of s.shot.values()) if (o.doneAt < Infinity) at = o.doneAt; }); const n1 = away(s); back(sim, at - 0.4, 2); const n0 = away(s); run(sim, 5.4 - (at - s.t) - (at - 0.4 - s.t)); const n2 = away(s); ok('陨石倒回再砸，一样重', n1 > 20 && n0 === 0 && n2 > n1 * 0.75, { 第一次: n1, 倒回: n0, 第二次: n2 });
  const B = await make(); run(B, 0.2); B.push({ c: 'launch', ext: 1000002, pos: [0, 9, hz + 14], vel: [0, 0, -34], radius: 1.1, density: 2600 }); run(B, 2); ok('不带伤害的投射物靠自己也砸得穿', away(B.s) > 3, away(B.s));
});
await test('frost', async () => {
  const glass = (sim: Sim) => { const s = sim.s, b = s.blds[0]; for (let p = b.base; p < b.base + b.nP; p++) if (s.kind[p] === K.glass && s.floor[p] === 4) { sim.push(blast({ pos: [s.rest[p * 7], s.rest[p * 7 + 1], s.rest[p * 7 + 2]], radius: 0.4, amount: 0.3, impulse: 1 })); return; } };
  for (const a of [0.02, 1, 3]) { const sim = await make(), s = sim.s, b = s.blds[0]; run(sim, 0.2); sim.push({ c: 'damage', q: { shape: 'capsule', pos: [b.min[0] - 2, 2, 0], to: [b.max[0] + 2, 2, 0], radius: 14, amount: a, kind: 'frost', impulse: 0 } }); run(sim, 0.5); glass(sim); run(sim, 8); ok(`整层冻住（强度 ${a}）再碎一块玻璃，楼不倒`, report(sim).rest > b.nP * 0.75 && report(sim).top > b.def.size[1] * 0.8, { rest: report(sim).rest, of: b.nP }); }
  { const sim = await make(), s = sim.s, b = s.blds[0], hz = b.def.size[2] / 2; run(sim, 0.2); sim.push({ c: 'damage', q: { shape: 'capsule', pos: [b.min[0] - 2, 2, 0], to: [b.max[0] + 2, 2, 0], radius: 14, amount: 1, kind: 'frost', impulse: 0 } }); run(sim, 0.3); sim.push(blast({ pos: [2, 2, hz], radius: 3, amount: 0.5, impulse: 6 })); run(sim, 8); ok('冻住再挨一记小爆炸（0.5），墙碎楼不倒', report(sim).top > b.def.size[1] * 0.8 && report(sim).rest < b.nP, { rest: report(sim).rest, of: b.nP }); }
  const T: number[] = []; for (const cold of [0, 1]) { const sim = await make(), s = sim.s, b = s.blds[0], hz = b.def.size[2] / 2; run(sim, 0.2); if (cold) sim.push({ c: 'damage', q: { shape: 'capsule', pos: [b.min[0] - 2, 2, 0], to: [b.max[0] + 2, 2, 0], radius: 14, amount: 1, kind: 'frost', impulse: 0 } }); run(sim, 0.3); const t = s.t; const f = b.storeys[0].cols.filter(p => s.loc[p * 7 + 2] > hz * 0.5); for (const p of f) sim.push(blast({ pos: [s.rest[p * 7], s.rest[p * 7 + 1], s.rest[p * 7 + 2]], radius: 0.5, amount: 40, impulse: 2 })); let when = 99; run(sim, 12, () => { if (when > 98 && s.falls.length) when = s.t - t; }); T.push(when); } ok('冻住后断一排柱子，塌得更快', T[1] < T[0], T.map(v => +v.toFixed(2)));
});
await test('three', async () => {
  await RAPIER.init(); const sim = new Sim(RAPIER, 1400, 7), def = toDef(real() ?? testBuilding().asset), s = sim.s; let base = 0, n = def.pieces.length / 9; for (let i = 0; i < def.pieces.length; i += 9) n += def.protos[def.pieces[i]].chunks.length; sim.push({ c: 'asset', id: 0, def }); for (let i = 0; i < 3; i++) { sim.push({ c: 'spawn', asset: 0, id: i, base, pos: [-60 + i * 60, 0, 0], yaw: 0, fixed: false }); base += n; } sim.start(0);
  const down = (id: number) => { const b = s.blds[id]; for (const p of b.storeys[0].cols) sim.push(blast({ pos: [s.rest[p * 7], s.rest[p * 7 + 1], s.rest[p * 7 + 2]], radius: 0.5, amount: 40, impulse: 2 })); }, seen = () => { let k = 0; const b = s.blds[0]; for (let p = b.base; p < b.base + b.nParts; p++) if (s.owner[p] !== HIDDEN && s.st[p] === INTACT && !(s.owner[p] >= 0 && s.fade[s.owner[p]] < Infinity)) k++; return k; };
  const N: number[] = []; let worst = 0; for (let i = 0; i < 3; i++) { down(i); run(sim, 14, () => { worst = Math.max(worst, s.act.length); }); N.push(seen()); } let frozen = 0; for (let q = 0; q < s.nb; q++) if (s.alive[q] && s.bst[q] === FROZEN) frozen++; ok('再塌两栋，第一栋的废墟不少', N[2] >= N[0] * 0.98, N); ok('在动的不超上限', worst <= s.maxBodies, { worst, 停稳的: frozen, 物理世界里的体: s.world.bodies.len() });
});
await test('ice', async () => { // 冰封碎城那一串：先冻透，再两圈震伤加底柱一刀。放完六秒，离支撑面半米以上又不动的一件都不许有
  const sim = await make(), s = sim.s, b = s.blds[0], hz = b.def.size[2] / 2, q = (o: Record<string, unknown>) => sim.push({ c: 'damage', q: { shape: 'sphere', kind: 'quake', impulse: 0, ...o } as never }); run(sim, 0.2);
  q({ pos: [0, 5, hz], radius: 27, amount: 1.7, kind: 'frost' }); run(sim, 1.8); q({ pos: [0, 2, hz], radius: 14, amount: 1.8, impulse: 9, upBias: 0.9 }); run(sim, 0.09); q({ pos: [0, 3, hz], radius: 25, amount: 0.34, impulse: 4, upBias: 0.8 }); run(sim, 0.05); q({ shape: 'capsule', pos: [-7, 2, hz - 1.5], to: [7, 2, hz - 1.5], radius: 5, amount: 4.5, impulse: 6, dir: [0, 0.2, 1] });
  const at: number[] = [], t0 = s.t; const burst = () => { let n = 0; for (let p = b.base; p < b.base + b.nP; p++) if (s.st[p] !== INTACT) n++; return n; }; let was = burst(); run(sim, 6, () => { if (s.t - t0 < 1.2) { const n = burst(); at.push(n - was); was = n; } }); const total = at.reduce((a, v) => a + v, 0), peak = Math.max(...at); let hang = 0; for (const o of s.act) { const v = Math.hypot(s.lv[o * 3], s.lv[o * 3 + 1], s.lv[o * 3 + 2]); s.bodyAabb(o); if (v < 0.02 && s.t - s.born[o] > 1 && s.aabb[o * 6 + 1] > 0.5 + s.heap.high(s.pose[o * 7], s.pose[o * 7 + 2]) && s.still[o] > 0.2 && !s.ready[o]) hang++; }
  ok('冻碎以后没有定在半空的', floating(s).filter(f => f >= 0).length === 0, { 停稳的: s.nAlive - s.act.length, 还动: s.act.length, 慢得可疑: hang }); ok('碎裂是一路传开的，不在同一刻', peak < total * 0.35, { 碎了: total, 最多一步: peak, 一步步: at.slice(0, 40).join(' ') });
});
await test('reset', async () => { // 原地重来：和刚摆好时一件不差，再塌一遍也正常
  const sim = await make(), s = sim.s, sig = () => { let h = 0, r = 0; for (let b = 0; b < s.nb; b++) if (s.alive[b]) for (let k = 0; k < 7; k++) h += s.pose[b * 7 + k] * (k + 1.37); for (let p = 0; p < s.nParts; p++) r += s.owner[p] === REST ? 1 : s.owner[p] >= 0 ? 1000 : s.owner[p] === HIDDEN ? 0 : 7; let w = 0; for (let p = 0; p < s.nParts; p++) w += s.wear[p] + s.brittle[p] + s.st[p] + s.over[p]; let l = 0; for (let k = 0; k < s.nLinks; k++) l += s.linkOk[k]; return [h.toFixed(6), r, w, l, s.nAlive, s.act.length, s.falls.length, s.heap.count].join(); };
  run(sim, 0.2); const s0 = sig(), first: number[] = []; for (let i = 0; i < 3; i++) { cut(sim, f0 => f0 > -99); run(sim, 6); first.push(s.nAlive); if (i === 1) back(sim, s.t - 2); sim.push({ c: 'reset' }); const g = sim.snapshot(); sim.give(g.buf); run(sim, 0.1); ok(`第 ${i + 1} 次重来，全部复原`, sig() === s0 && g.reset, sig() === s0 ? '' : { 应该: s0, 现在: sig() }); } ok('重来以后照样能塌', Math.min(...first) > 200, first);
});
console.log(bad ? `有 ${bad} 项不过` : '全部通过'); process.exit(bad ? 1 : 0);
