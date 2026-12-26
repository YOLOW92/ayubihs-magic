// 体号够不够用：九个法术轮着拆整个街区约 60 秒，再从晚到早倒回去逐张比。不过就退出码 1。
//   ON=bld T=600 src/destruction/test/run.sh nine [随机种子…]   不写就是 3 和 14；每个种子一个进程更快
//   ENVS：WORLD=游戏里导出的整街摆放（不写就照 layout.json 摆楼和街道物件） BURN=先占掉多少个体号，逼它走到号不够的那条路 N=放几个法术（缺省 18） THREADS MAX
// 看四样：因为没有空号而凭空没了的件必须是 0；没淡出就被当成掉到地底下删掉的好件必须是 0；体号最多用到多少；倒回去归属、状态、伤全等，位姿差不到两厘米
import { readFileSync } from 'node:fs';
import layout from '../../city/layout.json';
import { toDef } from '../asset';
import { HIDDEN, MAX_BODIES, REST } from '../defs';
import { RuinSim } from '../ruin/sim';
import { mulberry } from '../sim/math';
import { Sim } from '../sim/sim';
import { GONE, type Bld } from '../sim/state';
import { components } from '../sim/structure';
import type { BuildingAsset } from '../../core/contracts';
import { KEEP } from '../../core/history';
import { fresh, popped } from './host';
declare const process: { env: Record<string, string | undefined>; argv: string[]; exit(n: number): never };

type V3 = [number, number, number];
interface Put { n: string; b: number; p: number[]; f: boolean }
const E = process.env, MAX = +(E.MAX ?? 4200), N = +(E.N ?? 18), BURN = +(E.BURN ?? 0), P7 = new Float64Array(7); let bad = 0, rnd = mulberry(1), fid = 0;
const fail = (k: string, v: unknown) => { bad++; console.log('  不过', k, JSON.stringify(v)); }, text = readFileSync as unknown as (p: string, e: string) => string, raw = readFileSync as unknown as (p: string) => { buffer: ArrayBuffer; byteOffset: number; length: number };

function street(): { insts: (Put | null)[]; J: Record<string, BuildingAsset> } {
  if (E.WORLD) return JSON.parse(text(E.WORLD, 'utf8')); const J: Record<string, BuildingAsset> = {}, insts: Put[] = []; let base = 0;
  const put = (n: string, at: (d: number) => V3, yaw: number) => { try { J[n] ??= JSON.parse(text(n + '.json', 'utf8')); } catch { return; } const def = toDef(J[n]), p = at(def.size[2] / 2); insts.push({ n, b: base, p: [...p, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], f: false }); base += def.pieces.length / 9; for (let i = 0; i < def.pieces.length; i += 9) base += def.protos[def.pieces[i]].chunks.length; };
  for (const b of layout.buildings) put(b.a, d => [b.front[0] - Math.sin(b.yaw) * d, 0, b.front[1] - Math.cos(b.yaw) * d], b.yaw); for (const i of layout.items) put(i.a, () => i.p as V3, i.yaw); return { insts, J };
}
/** 没有空号时谁没了：newBody 要不到号，之后又被藏起来的 */ const lost = { asked: 0, first: -1, parts: 0, tons: 0 };
async function world() {
  const sim = new Sim(await fresh(+(E.THREADS ?? 3)) as never, MAX, 7), s = sim.s, W = street(), ids = new Map<string, number>(); s.ruin = new RuinSim(s);
  for (const k in W.J) { ids.set(k, ids.size); sim.push({ c: 'asset', id: ids.get(k)!, def: toDef(W.J[k]) }); }
  W.insts.forEach((i, id) => { if (i) sim.push({ c: 'spawn', asset: ids.get(i.n)!, id, base: i.b, pos: [i.p[0], i.p[1], i.p[2]], yaw: 2 * Math.atan2(i.p[4], i.p[6]), fixed: i.f }); });
  const b = raw('height.bin'), C = JSON.parse(text('colliders.json', 'utf8')) as { boxes: number[][]; rest: Record<string, number[][]> };
  sim.push({ c: 'ground', x0: -119.875, z0: -119.875, step: 0.25, nx: 960, nz: 960, y: new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), scale: 0.001 });
  sim.push({ c: 'static', boxes: [...C.boxes, ...Object.values(C.rest).flat()].map(q => ({ pos: [q[0], q[1], q[2]] as V3, half: [q[3], q[4], q[5]] as V3, yaw: q[6] })) }); sim.start(0);
  for (let i = 0; i < BURN; i++) { s.parts[s.nb] = []; s.rb[s.nb++] = null; }
  let dry = false; const nb = s.newBody, so = s.setOwner; s.newBody = function (...a) { const n = nb.apply(this, a); dry = n < 0; if (dry) { lost.asked++; if (lost.first < 0) lost.first = s.t; } return n; };
  s.setOwner = function (p, o) { if (dry && o === HIDDEN && this.owner[p] !== HIDDEN && this.st[p] === 0 && !this.undoing && /toBody|loose|hold/.test(new Error().stack!)) { lost.parts++; lost.tons += this.mass[p] / 1000; } so.call(this, p, o); }; return sim;
}
const snap = (sim: Sim) => { const s = sim.s, pose = new Float64Array(s.nParts * 7); for (let p = 0; p < s.nParts; p++) if (s.owner[p] !== HIDDEN) { s.partPose(p, P7); pose.set(P7, p * 7); } return { t: s.t, own: s.owner.slice(0, s.nParts), st: s.st.slice(0, s.nParts), attach: s.attach.slice(0, s.nParts), wear: s.wear.slice(0, s.nParts), over: s.over.slice(0, s.nParts), brittle: s.brittle.slice(0, s.nParts), link: s.linkOk.slice(0, s.nLinks), alive: s.nAlive, pose }; };
type Shot = ReturnType<typeof snap>;
/** a 当时记的，b 倒回来的。记坏了的数（NaN）两边一样就算一样 */
function differ(a: Shot, b: Shot) { const o: Record<string, number> = {}, add = (k: string) => { o[k] = (o[k] ?? 0) + 1; }; for (const k of ['own', 'st', 'attach', 'wear', 'over', 'brittle', 'link'] as const) for (let i = 0; i < a[k].length; i++) if (!Object.is(a[k][i], b[k][i])) add(k); for (let q = 0; q < a.pose.length; q += 7) if (a.own[q / 7] === b.own[q / 7] && Math.hypot(a.pose[q] - b.pose[q], a.pose[q + 1] - b.pose[q + 1], a.pose[q + 2] - b.pose[q + 2]) > 0.02) add('pose'); if (a.alive !== b.alive) o.alive = b.alive - a.alive; return o; }

// ---------- 九个法术，数照 src/spells 抄的 ----------
const at = (b: Bld, x: number, y: number, z: number): V3 => { const w = 2 * Math.atan2(b.pose[4], b.pose[6]), c = Math.cos(w), s = Math.sin(w); return [b.pose[0] + x * c + z * s, b.pose[1] + y, b.pose[2] - x * s + z * c]; };
const dir = (b: Bld, x: number, y: number, z: number): V3 => { const a = at(b, x, y, z), o = at(b, 0, 0, 0); return [a[0] - o[0], a[1] - o[1], a[2] - o[2]]; }, hz = (b: Bld) => b.def.size[2] / 2, hx = (b: Bld) => b.def.size[0] / 2;
class Run {
  ms: number[] = []; act = 0; alive = 0; ids = 0; nan = 0; constructor(readonly sim: Sim) {}
  go(sec: number) { const { sim } = this, s = sim.s; for (const end = s.t + sec - 1e-6; s.t < end;) { this.ms.push(sim.advance(1 / 60)); sim.give(sim.snapshot().buf); this.act = Math.max(this.act, s.act.length); this.alive = Math.max(this.alive, s.nAlive); this.ids = Math.max(this.ids, MAX_BODIES - s.ids()); for (const b of s.act) if (!(s.pose[b * 7] === s.pose[b * 7])) this.nan++; } }
  hit(q: object) { this.sim.push({ c: 'damage', q: { shape: 'sphere', amount: 2, kind: 'blast', impulse: 12, ...q } } as never); } field(id: number, f: object | null) { this.sim.push({ c: 'field', id, f } as never); }
  /** 走到双数步再记：关键帧两步一张，倒回单数步的位姿是插出来的 */ mark() { if (this.sim.step % 2) this.go(1 / 60); return snap(this.sim); }
}
const SP: Record<string, (r: Run, b: Bld, x: number, y: number) => void> = {
  blast(r, b, x, y) { const pos = at(b, x, y, hz(b)); r.hit({ pos, radius: 4.8, amount: 3.3, impulse: 15, upBias: 0.2 }); r.hit({ pos, radius: 11, amount: 0.32, kind: 'crush', impulse: 7, upBias: 0.3 }); r.go(1.2); },
  quake(r, b) { for (let q = -hz(b) - 14; q < hz(b) + 1; q += 2.6) { r.hit({ pos: at(b, 0, -3, -q), radius: 7, amount: 8, kind: 'quake', impulse: 3.2 }); r.go(0.06); } r.go(1); },
  gravity(r, b, x, y) {
    const id = ++fid, p = at(b, x, y, hz(b) + 0.5), n = dir(b, 0, 0, 1); for (let i = 0; i < 180; i++) { const a = i / 60; if (i % 18 === 0) r.hit({ pos: [p[0] + (rnd() - 0.5) * 6, p[1] + (rnd() - 0.5) * 4, p[2] + (rnd() - 0.5) * 6], radius: 2.4, amount: 2.4, kind: 'crush', impulse: 6.5, dir: n }); r.field(id, { type: 'attract', pos: p, radius: 9 * Math.min(1, 0.6 + a * 0.2), strength: 60 * Math.min(1.9, 0.45 + a * 0.5), maxMass: 9500, hold: 1.1, pack: 0.75, spin: 0.35 + a * 0.5 }); r.go(1 / 60); }
    r.field(id, null); const c = ++fid; for (let i = 0; i < 40; i++) { const u = i / 60 * 26; r.field(c, { type: 'zeroG', pos: [p[0] + n[0] * u, p[1] + u * 0.1, p[2] + n[2] * u], radius: 8, strength: 1, damping: 26, vel: [n[0] * 26, 2, n[2] * 26], maxMass: 1e6 }); r.go(1 / 60); } r.field(c, null); r.go(0.8);
  },
  lightning(r, b, x, y) { for (let i = 0; i < 5; i++) { const pos = at(b, x + (rnd() - 0.5) * 8, y + (rnd() - 0.5) * 6, hz(b)); r.hit({ pos, radius: 3.6, amount: 3.4, impulse: 11, upBias: 0.45 }); r.hit({ pos, radius: 14, amount: 0.22, impulse: 1.6, upBias: 0.1 }); r.go(0.25); } },
  wind(r, b, x) {
    const id = ++fid, R = 2.6; for (let i = 0; i < 420; i++) { const u = i / 420, p = at(b, x + (u - 0.5) * 14, 0, hz(b) + 8 - 16 * u); if (i % 15 === 0) { r.hit({ shape: 'capsule', pos: [p[0], 1, p[2]], to: [p[0], R * 5.5, p[2]], radius: R * 2.7, amount: 0.46, kind: 'wind', impulse: 3, dir: [0, 1, 0] }); r.hit({ pos: at(b, x + (rnd() - 0.5) * 8, rnd() * 14, hz(b)), radius: 2.4, amount: 1.15, kind: 'crush', impulse: 6 }); }
      r.field(id, { type: 'vortex', pos: p, radius: R * 5.6, height: R * 7, strength: i < 330 ? 34 : 12, hold: R * 0.9, maxMass: 5200, ...(i < 330 ? { band: [5.5, 13] } : {}) }); r.go(1 / 60); } r.field(id, null); r.go(0.5);
  },
  frost(r, b, x, y) { r.hit({ pos: at(b, x, y, hz(b)), radius: 9, amount: 1.4, kind: 'frost', impulse: 0 }); r.go(0.8); },
  firestorm(r, b, x) {
    const id = ++fid; for (let i = 0; i < 360; i++) { const p = at(b, x, 0, hz(b) + 6 - i / 60), to = [p[0], 30, p[2]], pos = [p[0], 1, p[2]]; r.field(id, { type: 'vortex', pos: p, radius: 14, height: 38, strength: 12 + 27 * Math.min(1, i / 90), maxMass: 3600 }); if (i % 24 === 0) { r.hit({ shape: 'capsule', pos, to, radius: 12, amount: i % 96 ? 0.58 : 1.05, kind: 'heat', impulse: 0 }); r.hit({ shape: 'capsule', pos, to, radius: 10, amount: 0.62, kind: 'wind', impulse: 2.2, upBias: 0.7 }); r.hit({ pos: at(b, x, 2 + (i * 0.11) % 9, hz(b)), radius: 3.6, amount: 2.1, kind: 'wind', impulse: 5 }); } r.go(1 / 60); }
    r.field(id, null); r.hit({ pos: at(b, x, 5, hz(b)), radius: 20, amount: 0.24, kind: 'wind', impulse: 27, upBias: 0.22 }); r.go(0.6);
  },
  shatter(r, b) { const pos = at(b, 0, 2, hz(b) + 4); r.hit({ pos, radius: 25, amount: 1.4, kind: 'frost', impulse: 0 }); r.go(0.5); for (const y of [4, 12, 20]) { r.hit({ shape: 'capsule', pos: at(b, -hx(b), y, hz(b)), to: at(b, hx(b), y, hz(b)), radius: 7, amount: 1.72, kind: 'frost', impulse: 0 }); r.go(0.15); } r.hit({ shape: 'capsule', pos: at(b, 0.5 - hx(b), 2, hz(b) - 3.4), to: at(b, hx(b) - 0.5, 2, hz(b) - 3.4), radius: 6.5, amount: 7, kind: 'quake', impulse: 6, dir: dir(b, 0, 0.2, 1) }); r.hit({ pos, radius: 13, amount: 1.8, kind: 'quake', impulse: 9, upBias: 0.9 }); r.go(1.2); },
  meteor(r, b, x) { const T = at(b, x, 1, hz(b) + 5), d = dir(b, 0.2, -0.9, -0.4); r.hit({ shape: 'capsule', pos: [T[0] - d[0] * 24, T[1] - d[1] * 24, T[2] - d[2] * 24], to: T, radius: 6.2, amount: 10, impulse: 20, dir: d, upBias: 0.1 }); r.go(0.03); r.hit({ pos: T, radius: 12.5, amount: 8.5, impulse: 24, upBias: 0.45 }); for (let i = 0; i < 4; i++) { r.go(0.1); r.hit({ pos: T, radius: 16 + i * 9, amount: 1.15 - 0.13 * i, kind: 'quake', impulse: 9 - i, upBias: 0.3 }); } r.hit({ pos: T, radius: 95, amount: 0.6, kind: 'wind', impulse: 0 }); r.go(1.5); },
};
const SIX = ['tower_a', 'tower_b', 'tower_c', 'zakkyo_a', 'zakkyo_b', 'zakkyo_c'], kept = (sim: Sim, b: Bld) => { let n = 0; for (let p = b.base; p < b.base + b.nP; p++) if (sim.s.owner[p] === REST && sim.s.st[p] !== GONE) n++; return n; };

async function one(seed: number) {
  rnd = mulberry(1000 + seed); fid = 0; Object.assign(lost, { asked: 0, first: -1, parts: 0, tons: 0 }); const sim = await world(), s = sim.s, r = new Run(sim); r.go(1); const shots = [r.mark()], order: string[] = []; r.ms.length = 0; let next = 5;
  for (let i = 0; i < N; i++) { if (i % 9 === 0) order.push(...Object.keys(SP).map(v => [rnd(), v] as const).sort((x, y) => x[0] - y[0]).map(q => q[1])); const who = SIX[Math.floor(rnd() * 6)], b = s.blds.find(q => q && q.name === who)!; SP[order[i]](r, b, (rnd() - 0.5) * hx(b), 2 + rnd() * 10); if (s.t > next) { shots.push(r.mark()); next = s.t + 5; } } r.go(3);
  const loose = s.blds.reduce((n, b) => n + (!b || b.car ? 0 : components(s, b, REST).filter(L => !L.some(p => s.anchored[p])).reduce((m, L) => m + L.length, 0)), 0), q = r.ms.slice().sort((a, b) => a - b), ms = (f: number) => q[Math.min(q.length - 1, Math.floor(q.length * f))].toFixed(1);
  console.log(`种子 ${seed}${BURN ? ` 先占 ${BURN}` : ''} 到 ${s.t.toFixed(1)} 秒`, SIX.map(n => n + ' 剩' + kept(sim, s.blds.find(b => b && b.name === n)!)).join(' '), `\n   体号用到 ${r.ids}/${MAX_BODIES} 要不到号 ${lost.asked} 次${lost.asked ? `（头一次 ${lost.first.toFixed(1)} 秒）` : ''} 因此没了 ${lost.parts} 件 ${lost.tons.toFixed(1)} 吨 最早可回 ${sim.oldest.toFixed(1)} 秒 动${r.act} 活${r.alive} 步 中${ms(0.5)} p95 ${ms(0.95)} 最大${ms(1)}`);
  if (lost.parts) fail('因建不出体凭空没了', lost.parts); if (r.nan) fail('坏数', r.nan); if (loose) fail('留在原位的没连着地基', loose); if (r.alive > 6600) fail('活着的体超上限', r.alive); if (!BURN && sim.oldest > Math.max(0, s.t - KEEP) + 0.6) fail('历史被提前忘掉', sim.oldest); // 同时在动的只打印：停稳的被一起震醒时会超过上限几百个，和体号无关
  let n = 0; for (const a of shots.reverse()) { if (a.t < sim.oldest + 0.05) break; while (s.t > a.t + 1e-9) { sim.rewindTo(Math.max(a.t, s.t - 0.05)); sim.give(sim.snapshot().buf); } const d = differ(a, snap(sim)); n++; if (Object.keys(d).length) fail(`倒回 ${a.t.toFixed(2)} 秒`, d); } console.log(`   倒回 ${n}/${shots.length} 张，最后停在 ${s.t.toFixed(2)} 秒`); if (!n) fail('一张也倒不回去', sim.oldest);
  const b = s.blds.find(v => v && v.name === 'tower_c')!, k0 = kept(sim, b); r.go(2); sim.push({ c: 'damage', q: { shape: 'sphere', pos: at(b, 0, 3, hz(b) - 2), radius: 12.5, amount: 8.5, kind: 'blast', impulse: 26 } }); r.go(6); console.log(`   松手再打 tower_c：原位 ${k0} 剩 ${kept(sim, b)}，因此没了 ${lost.parts} 件`); if (lost.parts) fail('松手以后凭空没了', lost.parts); if (r.nan) fail('坏数', r.nan); sim.free();
}
const seeds = process.argv.slice(2).map(Number).filter(v => v > 0); for (const v of seeds.length ? seeds : [3, 14]) await one(v);
if (popped.parts) fail('在地面以上被直接删掉', popped); console.log(bad ? `有 ${bad} 项不过` : '全部通过'); process.exit(bad ? 1 : 0);
