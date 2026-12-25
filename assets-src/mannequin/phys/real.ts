// 真替身、真摆放、真路口（楼、车、街具、路面高度都在）上放九个法术，用现有物理核心，node 里跑。用法见 real.sh
// 每个法术跑两遍：有人偶、没人偶，差的就是人偶多花的。放完倒回去，核对位姿和缺件
declare const process: { argv: string[]; env: Record<string, string | undefined> };
import RAPIER from '@dimforge/rapier3d-simd-compat';
// @ts-expect-error node 自带
import * as fs from 'node:fs';
import type { BuildingAsset, DamageQuery, ForceField, V3 } from '../../../src/core/contracts';
import { toDef } from '../../../src/destruction/asset';
import { HIDDEN } from '../../../src/destruction/defs';
import { Sim } from '../../../src/destruction/sim/sim';
await RAPIER.init();
const D = process.env.DATA ?? '/content/mq/data', J = (f: string) => JSON.parse(fs.readFileSync(`${D}/${f}`, 'utf8')), NUM = +(process.env.N ?? 70);
interface Spot { r: string; pose: string; p: V3; yaw: number; seed: number; on: string }
const L = J('layout.json'), spots = (J('place.json').spots as Spot[]).slice(0, NUM), pack = J('dummies.json').recipes as { id: string; pose: string; proxy: string; clear?: unknown }[], hb = fs.readFileSync(`${D}/height.bin`), hy = new Int16Array(hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.length));
const gy = (x: number, z: number) => hy[Math.floor((z + 120) * 4) * 960 + Math.floor((x + 120) * 4)] / 1000;
const defs = new Map<string, { id: number; def: ReturnType<typeof toDef>; n: number }>(); let nd = 0;
const load = (f: string) => { let q = defs.get(f); if (!q) { const a = J(f) as BuildingAsset; defs.set(f, q = { id: nd++, def: toDef(a), n: a.pieces.length + a.pieces.reduce((s, p) => s + a.protos[p.p].chunks.length, 0) }); } return q; };
const pickR = (s: Spot) => pack.find(r => r.id === s.r) ?? (() => { const c = pack.filter(r => r.pose[0] === s.pose[0]); return c[Math.floor(s.seed * 9973) % c.length]; })();
interface W { sim: Sim; who: { base: number; json: BuildingAsset; at: V3 }[] }
function world(dum: boolean): W {
  const sim = new Sim(RAPIER, 1400, 7); sim.push({ c: 'ground', x0: -119.875, z0: -119.875, step: 0.25, nx: 960, nz: 960, y: hy, scale: 0.001 }); let id = 0, base = 0; const sent = new Set<number>(), who: W['who'] = [];
  const put = (f: string, pos: V3, yaw: number) => { if (!fs.existsSync(`${D}/${f}`)) return -1; const q = load(f); if (!sent.has(q.id)) { sent.add(q.id); sim.push({ c: 'asset', id: q.id, def: q.def }); } sim.push({ c: 'spawn', asset: q.id, id: id++, base, pos, yaw, fixed: false }); base += q.n; return base - q.n; };
  for (const b of L.buildings) { const s = J(`city/${b.a}.json`).size; put(`city/${b.a}.json`, [b.front[0] - Math.sin(b.yaw) * s[2] / 2, 0, b.front[1] - Math.cos(b.yaw) * s[2] / 2], b.yaw); }
  for (const i of L.items) put(`city/${i.a}.json`, [i.p[0], i.p[1] <= 0.15 ? gy(i.p[0], i.p[2]) : i.p[1], i.p[2]], i.yaw);
  if (dum) for (const s of spots) { const r = pickR(s), y = s.on === 'ground' ? gy(s.p[0], s.p[2]) : s.p[1], at: V3 = [s.p[0], y, s.p[2]], b = put(`${r.proxy}.json`, at, s.yaw); who.push({ base: b, json: J(`${r.proxy}.json`), at }); }
  sim.start(0); return { sim, who };
}
interface Out { avg: number; p99: number; max: number; act: number; sleep: number }
function run(sim: Sim, sec: number, each?: (t: number) => void): Out { const ms: number[] = []; let act = 0, sleep = -1; const n = Math.round(sec * 60); for (let i = 0; i < n; i++) { each?.(i / 60); ms.push(sim.advance(1 / 60)); sim.give(sim.snapshot().buf); act = Math.max(act, sim.s.act.length); if (sim.s.act.length) sleep = -1; else if (sleep < 0) sleep = i / 60; } const o = [...ms].sort((a, b) => a - b); return { avg: +(ms.reduce((a, b) => a + b, 0) / n).toFixed(2), p99: +o[Math.floor(n * 0.99)].toFixed(2), max: +o[n - 1].toFixed(2), act, sleep: +sleep.toFixed(1) }; }
/** 0 立 1 倒 2 只掉包伞 3 散 4 碎 */
const now = (w: W, i: number) => { const s = w.sim.s, d = w.who[i], P = d.json.pieces, at = (n: string) => P.findIndex(p => p.p === n), h = at('hips'), t = at('torso'), oh = s.owner[d.base + h], ot = s.owner[d.base + t]; if (oh === HIDDEN || ot === HIDDEN) return 4; let body = 0, prop = 0; P.forEach((p, k) => { if (s.owner[d.base + k] !== oh) { if (p.p.startsWith('prop')) prop++; else body++; } }); if (body) return 3; if (prop) return 2; const k = oh * 7; return oh >= 0 && 1 - 2 * (s.pose[k + 3] ** 2 + s.pose[k + 5] ** 2) < 0.7 ? 1 : 0; };
const dmg = (s: Sim, d: DamageQuery) => s.push({ c: 'damage', q: d }); let nf = 0; const field = (s: Sim, f: ForceField | null, id = ++nf) => { s.push({ c: 'field', id, f }); return id; }; let wid = 0;
/** 人最密的地方 */
const O: V3 = (() => { let b = spots[0], n = 0; for (const s of spots) { const k = spots.filter(o => Math.hypot(o.p[0] - s.p[0], o.p[2] - s.p[2]) < 9).length; if (k > n) { n = k; b = s; } } return [b.p[0] + 0.6, gy(b.p[0], b.p[2]), b.p[2] + 0.4]; })(), at = (x: number, y: number, z: number): V3 => [O[0] + x, O[1] + y, O[2] + z], hit = (t: number, a: number) => Math.abs(t - a) < 1e-6;
const spells: Record<string, (s: Sim, t: number) => void> = {
  blast: (s, t) => { if (t === 0) { dmg(s, { shape: 'sphere', pos: at(0, 0.6, 0), radius: 4.8, amount: 3.3, kind: 'blast', impulse: 15, upBias: 0.5 }); dmg(s, { shape: 'sphere', pos: at(0, 0.6, 0), radius: 11, amount: 0.32, kind: 'crush', impulse: 7, upBias: 0.3 }); } },
  quake: (s, t) => { const k = Math.round(t * 60); if (k % 5 === 0 && k / 5 < 14) { const x = -16 + k / 5 * 2.4; dmg(s, { shape: 'capsule', pos: at(x - 1.2, 0, 0), to: at(x + 1.2, 0, 0), radius: 2.6, amount: 0.55, kind: 'quake', impulse: 5.2, upBias: 2 }); } },
  gravity: (s, t) => { if (t === 0) wid = field(s, { type: 'attract', pos: at(0, 5, 0), radius: 12, strength: 32, maxMass: 9500, hold: 1.6 }); if (hit(t, 3)) { field(s, null, wid); dmg(s, { shape: 'sphere', pos: at(-5, 5, 0), radius: 12, amount: 0.12, kind: 'wind', impulse: 30, dir: [1, 0.1, 0] }); } },
  lightning: (s, t) => { if (t === 0) { dmg(s, { shape: 'sphere', pos: at(0, 0.3, 0), radius: 3.6, amount: 3.4, kind: 'blast', impulse: 11, upBias: 0.45 }); dmg(s, { shape: 'sphere', pos: at(0, 0.3, 0), radius: 14, amount: 0.22, kind: 'blast', impulse: 1.6, upBias: 0.1 }); } },
  wind: (s, t) => { if (t === 0) wid = field(s, { type: 'vortex', pos: at(0, 0, 0), radius: 19, height: 26.6, strength: 34, hold: 3.4, maxMass: 5200 }); if (hit(t, 4)) { field(s, null, wid); dmg(s, { shape: 'sphere', pos: at(0, 6, 0), radius: 22.8, amount: 0.2, kind: 'wind', impulse: 38, upBias: 0.28 }); } },
  frost: (s, t) => { if (t === 0) dmg(s, { shape: 'sphere', pos: at(0, 0, 0), radius: 12, amount: 1.7, kind: 'frost', impulse: 0 }); if (hit(t, 2)) dmg(s, { shape: 'sphere', pos: at(6, 0.6, 0), radius: 4.8, amount: 3.3, kind: 'blast', impulse: 15, upBias: 0.5 }); if (hit(t, 2)) dmg(s, { shape: 'sphere', pos: at(6, 0.6, 0), radius: 11, amount: 0.32, kind: 'crush', impulse: 7, upBias: 0.3 }); },
  // 冻透以后照走路的力气各推一下：只该倒，碎不碎由落地那一下定
  tip: (s, t) => { if (t === 0) dmg(s, { shape: 'sphere', pos: at(0, 0, 0), radius: 14, amount: 1.7, kind: 'frost', impulse: 0 }); if (hit(t, 2)) for (const q of spots) if (Math.hypot(q.p[0] - O[0], q.p[2] - O[2]) < 11) dmg(s, { shape: 'sphere', pos: [q.p[0] - 0.35, gy(q.p[0], q.p[2]) + 0.95, q.p[2]], radius: 0.8, amount: 0, kind: 'wind', impulse: 5.4, dir: [1, 0, 0] }); },
  firestorm: (s, t) => { const k = Math.round(t * 60); if (k === 0) wid = field(s, { type: 'vortex', pos: at(0, 0, 0), radius: 16, height: 38, strength: 24, maxMass: 4200 }); if (k > 18 && k < 360 && k % 15 === 0) dmg(s, { shape: 'capsule', pos: at(0, 1, 0), to: at(0, 20, 0), radius: 6, amount: 0.95, kind: 'heat', impulse: 0 }); if (k === 420) field(s, null, wid); },
  shatter: (s, t) => { if (t === 0) dmg(s, { shape: 'sphere', pos: at(0, 5, 0), radius: 27, amount: 1.7, kind: 'frost', impulse: 0 }); if (hit(t, 1)) dmg(s, { shape: 'sphere', pos: at(0, 2, 0), radius: 14, amount: 1.8, kind: 'quake', impulse: 9, upBias: 0.9 }); if (hit(t, 1.1)) dmg(s, { shape: 'sphere', pos: at(0, 3, 0), radius: 25, amount: 0.34, kind: 'quake', impulse: 4, upBias: 0.8 }); },
  meteor: (s, t) => { if (t === 0) dmg(s, { shape: 'sphere', pos: at(0, 1, 0), radius: 13, amount: 9, kind: 'blast', impulse: 24, upBias: 0.45 }); if (hit(t, 2 / 60)) dmg(s, { shape: 'sphere', pos: at(0, 2, 0), radius: 25, amount: 1.2, kind: 'quake', impulse: 9, upBias: 0.3 }); if (hit(t, 7 / 60)) dmg(s, { shape: 'sphere', pos: at(0, 6, 0), radius: 95, amount: 0.6, kind: 'wind', impulse: 0 }); },
};
const only = process.argv[2]?.split(','), S = (o: Out) => `平均 ${o.avg} 99分 ${o.p99} 最长 ${o.max} 在动 ${o.act} 停稳 ${o.sleep}`;
{ const a = world(true); run(a.sim, 3); const o = run(a.sim, 2); let k = 0; for (let i = 0; i < a.who.length; i++) if (now(a, i)) k++; console.log(`静止 ${a.who.length} 个，${pack.length} 个配方，中心 ${O.map(v => v.toFixed(1))}：${S(o)}，自己倒的 ${k}`);
  // 全部叫醒：站得住吗
  for (const d of a.who) dmg(a.sim, { shape: 'sphere', pos: [d.at[0], d.at[1] + 0.9, d.at[2]], radius: 0.5, amount: 0, kind: 'wind', impulse: 0.02, dir: [1, 0, 0] }); const w = run(a.sim, 5); const c = [0, 0, 0, 0, 0], bad: string[] = []; for (let i = 0; i < a.who.length; i++) { const q = now(a, i); c[q]++; if (q) bad.push(a.who[i].json.name); } const P7 = new Float64Array(7); let sit = ''; a.who.forEach((d, i) => { if (spots[i].on !== 'bench') return; const h = d.base; a.sim.s.partPose(h, P7); const t = d.json.pieces[0].t; const up = 1 - 2 * (P7[3] ** 2 + P7[5] ** 2); sit += ` ${d.json.name} 胯升降 ${((P7[1] - d.at[1] - t[1]) * 1000).toFixed(0)} 毫米，挪了 ${(Math.hypot(P7[0] - d.at[0] - t[0] * Math.cos(spots[i].yaw) - t[2] * Math.sin(spots[i].yaw), P7[2] - d.at[2] + t[0] * Math.sin(spots[i].yaw) - t[2] * Math.cos(spots[i].yaw)) * 1000).toFixed(0)} 毫米，歪 ${(Math.acos(Math.min(1, up)) * 57.3).toFixed(1)} 度`; }); if (sit) console.log('坐着的：' + sit);
  console.log(`轻轻叫醒全部，5 秒后：立 ${c[0]} 倒 ${c[1]} 掉包 ${c[2]} 散 ${c[3]} 碎 ${c[4]}；${S(w)}`, [...new Set(bad)].join(' ')); }
for (const [n, f] of Object.entries(spells)) {
  if (only && !only.includes(n)) continue; const z = world(false); run(z.sim, 1); const o0 = run(z.sim, 12, t => f(z.sim, t)); const a = world(true); run(a.sim, 1); const t0 = a.sim.s.t, p0 = a.who.map(d => { const b = a.sim.s.owner[d.base]; return [b, ...a.sim.s.pose.subarray(b * 7, b * 7 + 7)]; }), um = a.who.flatMap((d, i) => { const k = d.json.pieces.findIndex(p => p.p.startsWith('prop') && p.t[1] > 1.2); return k < 0 ? [] : [{ i, k, h: d.json.pieces.findIndex(p => p.p === 'hips'), said: '' }]; }), pu = new Float64Array(7), o = run(a.sim, 12, t => { f(a.sim, t); for (const u of um) { const b = a.who[u.i].base, S = a.sim.s; if (u.said || S.owner[b + u.k] === S.owner[b + u.h]) continue; S.partPose(b + u.k, pu); const y = pu[1]; S.partPose(b + u.h, pu); const q = a.who[u.i].at; u.said = `${Math.hypot(q[0] - O[0], q[2] - O[2]).toFixed(0)}米 ${t.toFixed(2)}秒脱手，伞高 ${y.toFixed(1)} 胯高 ${pu[1].toFixed(1)}`; } });
  if (um.some(u => u.said)) console.log(`${n} 伞：${um.filter(u => u.said).map(u => u.said).join('；')}（共 ${um.length} 把）`);
  const R = [2.5, 4, 6, 8, 11, 16, 30, 99]; let lo = 0; const T: string[] = []; for (const hi of R) { const c = [0, 0, 0, 0, 0]; let m = 0; a.who.forEach((d, i) => { const q = n === 'quake' ? Math.hypot(d.at[2] - O[2], Math.max(0, Math.abs(d.at[0] - O[0]) - 16)) : Math.hypot(d.at[0] - O[0], d.at[2] - O[2]); if (q >= lo && q < hi) { c[now(a, i)]++; m++; } }); if (m) T.push(`${lo}-${hi}米 立${c[0]} 倒${c[1]} 掉包${c[2]} 散${c[3]} 碎${c[4]}`); lo = hi; }
  while (a.sim.s.t > t0 + 1e-4) a.sim.rewindTo(Math.max(t0, a.sim.s.t - 0.05)); let mm = 0, miss = 0; a.who.forEach((d, i) => { if (now(a, i)) miss++; for (let c = 0; c < 3; c++) mm = Math.max(mm, 1000 * Math.abs(a.sim.s.pose[p0[i][0] * 7 + c] - p0[i][c + 1])); });
  console.log(`${n}\n  没人偶 ${S(o0)}\n  有人偶 ${S(o)}\n  ${T.join(' | ')}\n  倒回：最大偏差 ${mm.toFixed(4)} 毫米，没复原 ${miss}，还醒着 ${a.sim.s.act.length}`);
}
