// 物理引擎的自动测试：测的就是游戏里用的那份（src/destruction/engine 的接法和两份 wasm），量的是有标准答案的东西。
//   lab/physics/custom/test.sh [词]     只跑名字里带这个词的；退出码 0 过、1 有不过的
// 每项有一个“该是多少”。现在还达不到的标成已知问题，记着当时的数：没变坏不算失败，比记的还差就算失败，修好了会提醒把标记摘掉。
import { exec, execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { open, type Pool } from '../../../src/destruction/engine/pool';
import { engine } from '../../../src/destruction/engine/world';
import { node } from '../../../src/destruction/test/host';

type V3 = [number, number, number];
type Q4 = [number, number, number, number];
type Mod = ReturnType<typeof engine>;
type World = InstanceType<Mod['World']>;
type Body = ReturnType<World['createRigidBody']>;
type Collider = ReturnType<World['createCollider']>;
/** ok 达标没有；bad 一个越大越糟的数，用来和记下的基线比 */
type Got = { ok: boolean; bad: number; text: string };
/** 已知问题：at 是当时的 bad，超过 max 就算变坏了 */
type Known = { at: string; max: number };
type Case = { name: string; want: string; run: () => Promise<Got> | Got };

const DT = 1 / 60, G = 9.81, ID: Q4 = [0, 0, 0, 1];
const THREADS = (process.env.THREADS ?? '1,2,4,8').split(',').map(Number), MOST = Math.max(...THREADS, 2);
const WASM = process.env.WASM ?? '.', only = process.argv[2] ?? '';
const xyz = (v: ArrayLike<number>) => ({ x: v[0], y: v[1], z: v[2] });
const quat = (q: ArrayLike<number>) => ({ x: q[0], y: q[1], z: q[2], w: q[3] });
const num = (v: number, n = 3) => (Number.isFinite(v) ? +v.toPrecision(n) : v).toString();

/** 固定种子的随机数 */
class Rnd {
  constructor(private s: number) {}
  n() { let t = (this.s = (this.s + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  in(a: number, b: number) { return a + (b - a) * this.n(); }
  int(n: number) { return Math.floor(this.n() * n); }
  dir(): V3 { const z = this.in(-1, 1), a = this.in(0, 2 * Math.PI), r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; }
  rot(): Q4 { const a = this.n(), b = this.in(0, 2 * Math.PI), c = this.in(0, 2 * Math.PI), s = Math.sqrt(1 - a), t = Math.sqrt(a); return [s * Math.sin(b), s * Math.cos(b), t * Math.sin(c), t * Math.cos(c)]; }
}

type Opt = { rot?: Q4; vel?: V3; spin?: V3; mu?: number; groups?: number; fixed?: boolean; report?: number };
const boxI = (h: V3, m: number): V3 => [m / 3 * (h[1] ** 2 + h[2] ** 2), m / 3 * (h[0] ** 2 + h[2] ** 2), m / 3 * (h[0] ** 2 + h[1] ** 2)];
/** 一个空世界，加上建东西和读数的短写法 */
class Lab {
  w: World; q: InstanceType<Mod['EventQueue']>; /** 记下开头的计数 */ private over0: number;
  constructor(public m: Mod, public pool: Pool) { this.w = new m.World({ x: 0, y: -G, z: 0 }); this.q = new m.EventQueue(true); this.over0 = pool.x.info(6); }
  private put(d: InstanceType<Mod['ColliderDesc']>, at: V3, mass: number, I: V3, o: Opt) {
    const R = this.m.RigidBodyDesc, b = (o.fixed ? R.fixed() : R.dynamic()).setTranslation(...at).setRotation(quat(o.rot ?? ID)).setLinvel(...(o.vel ?? [0, 0, 0] as V3)).setAngvel(xyz(o.spin ?? [0, 0, 0]));
    d.setMassProperties(mass, xyz([0, 0, 0]), xyz(I), quat(ID)).setFriction(o.mu ?? 0.6).setRestitution(0).setCollisionGroups(o.groups ?? -1);
    if (o.report !== undefined) d.setActiveEvents(2).setContactForceEventThreshold(o.report);
    const body = this.w.createRigidBody(b); this.w.createCollider(d, body); return body;
  }
  box(h: V3, at: V3, mass: number, o: Opt = {}) { return this.put(this.m.ColliderDesc.cuboid(...h), at, mass, boxI(h, mass), o); }
  ball(r: number, at: V3, mass: number, o: Opt = {}) { const i = 0.4 * mass * r * r; return this.put(this.m.ColliderDesc.ball(r), at, mass, [i, i, i], o); }
  hull(p: Float32Array, at: V3, mass: number, o: Opt = {}) { const d = this.m.ColliderDesc.convexHull(p); return this.put(d, at, mass, boxI([d.f[0], d.f[1], d.f[2]], mass * 0.7), o); }
  /** 不属于任何体的不动的盒子 */ wall(h: V3, at: V3, mu = 0.6, rot: Q4 = ID, groups = -1) { return this.w.createCollider(this.m.ColliderDesc.cuboid(...h).setTranslation(...at).setRotation(quat(rot)).setFriction(mu).setCollisionGroups(groups)); }
  floor(mu = 0.6) { return this.wall([400, 5, 400], [0, -5, 0], mu); }
  run(n: number, each?: (i: number) => void) { for (let i = 0; i < n; i++) { this.w.step(this.q); each?.(i); } }
  pos(b: Body): V3 { const o = b.translation({ x: 0, y: 0, z: 0 }); return [o.x, o.y, o.z]; }
  vel(b: Body): V3 { const o = b.linvel({ x: 0, y: 0, z: 0 }); return [o.x, o.y, o.z]; }
  touch(c: Collider) { const L: Collider[] = []; this.w.contactPairsWith(c, o => L.push(o)); return L; }
  /** 这个世界里装不下丢掉的次数 */ over() { return this.pool.x.info(6) - this.over0; }
}

// ———— 池子：不带线程的一份，带线程的一份，都一直留着重复用（游戏里重来一局也是这样） ————
let st: Pool, mt: Pool;
const single = () => new Lab(engine(st), st);
/** 换一个从没用过的池子：凸包表和几处缓存重来一局不清（凸包过了 512 种才清），要从头干净的才用 */ const clean = async () => { st.close(); st = await open(node, 1); return single(); };
/** 用不着那么多人时，多出来的帮手停在内存里的这个地方等叫。换人数时引擎会叫醒它们；测试拿这个地方数有没有还停着的 */
let park = -1;
const wake = (p: Pool) => Atomics.notify(new Int32Array(p.mem.buffer), park);
const setThreads = (n: number) => mt.x.threads(n);
/** 只留一条线程，把可能睡人的地方挨个叫一遍：叫醒的会挪到停人的那处，直到只剩那一处有人、人数也对 */
async function findPark() {
  mt.x.threads(1); const m = new Int32Array(mt.mem.buffer);
  for (let i = 0; i < 100; i++) { await new Promise(r => setTimeout(r, 20)); const at: number[] = []; let n = 0; for (let a = 0; a < m.length; a += 16) { const k = Atomics.notify(m, a); if (k) { at.push(a); n += k; } } if (at.length === 1 && n === MOST - 1 && park === at[0]) return; park = at.length === 1 ? at[0] : -1; }
  throw new Error('没找到帮手停在哪，换线程数的几项会量不准');
}
const multi = (n: number) => { setThreads(n); return new Lab(engine(mt), mt); };

// ———— 逐位比对 ————
/** 把一步的结果压成一个数：每个体的位姿和速度逐位进去，差一位都不一样 */
class Print {
  h = 2166136261; private f = new Float32Array(1); private u = new Uint32Array(this.f.buffer);
  add(v: number) { this.f[0] = v; this.h = Math.imul(this.h ^ this.u[0], 16777619) >>> 0; }
  bodies(L: Lab, ids: Iterable<number>) { const { f, pp, vp } = L.w; for (const i of ids) for (let k = 0; k < 8; k++) { this.add(f[pp + i * 8 + k]); this.add(f[vp + i * 8 + k]); } }
}
const blob = (r: Rnd, n: number, size: number) => { const p = new Float32Array(n * 3), s = [r.in(0.6, 1), r.in(0.6, 1), r.in(0.6, 1)]; for (let i = 0; i < n; i++) r.dir().forEach((v, k) => { p[i * 3 + k] = v * s[k] * size; }); return p; };
/** 一堆乱件往下倒，边走边增删、定住放开、推一把、挂绳子拆绳子；还有电车在里头开。返回每一步的指纹 */
function churn(L: Lab, steps: number, bodies: number, each?: (i: number) => void) {
  const r = new Rnd(7), live: Body[] = [], out: number[] = [], R = L.m, ropes: ReturnType<World['createImpulseJoint']>[] = [];
  const hulls = Array.from({ length: 40 }, () => blob(r, 6 + r.int(30), r.in(0.2, 0.6)));
  L.floor(0.85);
  const spots: V3[] = Array.from({ length: 30 }, () => [r.in(-14, 14), r.in(0.1, 0.8), r.in(-14, 14)]);
  L.w.createCollider(R.ColliderDesc.compound(spots.map(() => new R.Cuboid(r.in(0.3, 1.5), 0.4, r.in(0.3, 1.5))), spots.map(xyz), spots.map(() => quat(ID))).setFriction(0.8));
  const make = (high: number) => {
    const at: V3 = [r.in(-9, 9), r.in(1, high), r.in(-9, 9)], k = r.n(), o: Opt = { rot: r.rot(), vel: [r.in(-2, 2), r.in(-6, 0), r.in(-2, 2)], spin: [r.in(-6, 6), r.in(-6, 6), r.in(-6, 6)], mu: 0.75, report: 2000 };
    if (k < 0.6) { const h: V3 = [r.in(0.15, 0.9), r.in(0.08, 0.4), r.in(0.1, 0.5)]; return L.box(h, at, 8 * h[0] * h[1] * h[2] * 2400, o); }
    if (k < 0.93) return L.hull(hulls[r.int(hulls.length)], at, r.in(20, 400), o);
    return L.ball(r.in(0.1, 0.4), at, r.in(20, 200), o);
  };
  for (let i = 0; i < bodies; i++) live.push(make(16));
  const tram = L.w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(-20, 1.2, 0)); L.w.createCollider(R.ColliderDesc.cuboid(3, 1, 1.2).setFriction(0.5), tram);
  L.run(steps, i => {
    const p = new Print(); p.bodies(L, live.map(b => b.handle)); p.bodies(L, [tram.handle]);
    L.q.drainContactForceEvents(e => { p.add(e.collider1()); p.add(e.collider2()); p.add(e.totalForceMagnitude()); });
    for (let k = 0; k < 5; k++) for (const c of L.touch(live[r.int(live.length)].collider(0))) p.add(c.handle);
    out.push(p.h);
    if (i % 2 === 0) for (let k = 0; k < 3; k++) { const j = r.int(live.length); L.w.removeRigidBody(live[j]); live[j] = make(12); }
    if (i % 5 === 0) { const b = live[r.int(live.length)]; b.setBodyType(b.bodyType() ? 0 : 1, true); }
    if (i % 7 === 0) { const b = live[r.int(live.length)]; if (!b.bodyType()) { b.setLinvel(xyz([r.in(-15, 15), r.in(0, 12), r.in(-15, 15)]), true); b.setAngvel(xyz([r.in(-9, 9), r.in(-9, 9), r.in(-9, 9)]), true); } }
    if (i % 9 === 0) { const a = live[r.int(live.length)], b = live[r.int(live.length)]; if (a !== b) ropes.push(L.w.createImpulseJoint(R.JointData.rope(6, xyz([0, 0.1, 0]), xyz([0, 0, 0])), a, b, true)); if (ropes.length > 8) L.w.removeImpulseJoint(ropes.shift()!, true); }
    tram.setNextKinematicTranslation(xyz([-20 + i * 0.12, 1.2, 0])); each?.(i);
  });
  return out;
}
const CHURN = [220, 900] as const;
let truth: number[] | null = null, stepMs = 0;
const reference = () => { if (!truth) { const t = performance.now(); truth = churn(single(), ...CHURN); stepMs = (performance.now() - t) / CHURN[0]; } return truth; };
const firstDiff = (a: number[], b: number[]) => a.findIndex((v, i) => v !== b[i]);

// ———— 各项 ————
/** 斜坡从缓到陡排一溜，每个上面放一块；两秒滑不到两厘米的算停住。返回停得住的最陡角度 */
function slopeAngle(shape: 'box' | 'hull') {
  const L = single(), all: { a: number; b: Body; at: V3 }[] = []; let i = 0;
  for (let a = 34; a <= 40.001; a += 0.1, i++) {
    const t = a * Math.PI / 180, q: Q4 = [0, 0, Math.sin(t / 2), Math.cos(t / 2)], y = 60, z = (i - 30) * 3, up = 0.5 + 0.25; L.wall([15, 0.5, 1], [0, y, z], 0.75, q);
    const at: V3 = [-Math.sin(t) * up, y + Math.cos(t) * up, z], h: V3 = [0.5, 0.25, 0.5], o: Opt = { rot: q, mu: 0.75 };
    const p = new Float32Array(24).map((_, k) => h[k % 3] * ((k / 3 | 0) >> (k % 3) & 1 ? 1 : -1));
    all.push({ a, at, b: shape === 'box' ? L.box(h, at, 100, o) : L.hull(p, at, 100, o) });
  }
  L.run(30); for (const s of all) s.at = L.pos(s.b); L.run(120);
  const held = all.filter(s => Math.hypot(...L.pos(s.b).map((v, k) => v - s.at[k])) < 0.02); return held.length ? Math.max(...held.map(s => s.a)) : 0;
}
/** n 个一米方块一摞，站了多少秒（最多看 secs 秒） */
function stack(n: number, secs: number) {
  const L = single(); L.floor(0.6); let top!: Body; for (let i = 0; i < n; i++) top = L.box([0.5, 0.5, 0.5], [0, 0.5 + i, 0], 1000);
  for (let s = 0; s < secs * 60; s++) { L.run(1); const p = L.pos(top); if (Math.hypot(p[0], p[2]) > 0.5 || p[1] < n - 1) return s / 60; } return secs;
}
/** 一米方块上压一个重 ratio 倍的，压稳后两块的缝加上地面那条缝一共陷进去多少厘米 */
function sink(ratio: number, dt = DT) {
  const L = single(); L.w.timestep = dt; L.floor(); L.box([0.5, 0.5, 0.5], [0, 0.5, 0], 100); const b = L.box([0.5, 0.5, 0.5], [0, 1.5, 0], 100 * ratio); L.run(Math.round(4 / dt)); return (1.5 - L.pos(b)[1]) * 100;
}
/** 没人碰就该停住的几种摆法。摞、墙、金字塔、架在两墩上压重物的楼板 */
const still: Record<string, (L: Lab) => void> = (() => {
  const wall = (rows: number, h: V3) => (L: Lab) => { for (let y = 0; y < rows; y++) for (let x = 0; x < 10; x++) L.box(h, [x * h[0] * 2 + (y % 2) * h[0] / 2, h[1] + y * 2 * h[1], 0], 8 * h[0] * h[1] * h[2] * 2400); };
  return {
    '摞 8 个': L => { for (let i = 0; i < 8; i++) L.box([0.5, 0.5, 0.5], [0, 0.5 + i, 0], 1000); }, '摞 10 个': L => { for (let i = 0; i < 10; i++) L.box([0.5, 0.5, 0.5], [0, 0.5 + i, 0], 1000); }, '摞 12 个': L => { for (let i = 0; i < 12; i++) L.box([0.5, 0.5, 0.5], [0, 0.5 + i, 0], 1000); },
    '砖墙 12 层，砖 50×25×25': wall(12, [0.25, 0.125, 0.125]), '砖墙 12 层，砖 100×50×50': wall(12, [0.5, 0.25, 0.25]), '砖墙 12 层，砖 80×40×40': wall(12, [0.4, 0.2, 0.2]), '砖墙 12 层，砖 120×30×60': wall(12, [0.6, 0.15, 0.3]),
    '金字塔 10 层': L => { for (let y = 0; y < 10; y++) for (let x = 0; x < 10 - y; x++) L.box([0.5, 0.25, 0.5], [x * 1.05 + y * 0.525, 0.25 + y * 0.5, 0], 1200); },
    '5.8 吨楼板架两墩，压 10 倍重': L => { for (const k of [-1, 1]) L.box([0.4, 1, 1], [k * 2.7, 1, 0], 2000); L.box([3, 0.1, 1], [0, 2.1, 0], 5760); const h = Math.cbrt(57600 / 2400) / 2; L.box([h, h, h], [0, 2.2 + h, 0], 57600); },
  };
})();
/** 放着不碰走 30 秒：挪开 10 厘米以上的件数，最后 10 秒里最快的一件（米每秒） */
function rest(make: (L: Lab) => void, hz: number) {
  const L = single(); L.w.timestep = 1 / hz; L.floor(); const all: Body[] = [], put = L.box.bind(L); L.box = (...a) => { const b = put(...a); all.push(b); return b; }; make(L); const at = all.map(b => L.pos(b)); let fast = 0;
  L.run(30 * hz, i => { if (i >= 20 * hz) for (const b of all) fast = Math.max(fast, Math.hypot(...L.vel(b))); }); return { fast, moved: all.filter((b, i) => Math.hypot(...L.pos(b).map((v, k) => v - at[i][k])) > 0.1).length };
}
/** 各种形状在空中乱转十秒（离地远，不碰东西），转动动能最多变了百分之几，角动量方向最多偏几度 */
function spinning(S: number[]) {
  const L = single(), r = new Rnd(3), H: V3[] = [[0.8, 0.05, 0.5], [2, 0.1, 0.1], [1.2, 0.05, 0.3], [0.5, 0.3, 0.4], [0.2, 0.2, 0.2], [1.5, 0.4, 0.05]], all: { b: Body; I: V3; e0: number; l0: V3 }[] = [];
  /** 转动动能和世界坐标里的角动量 */
  const state = (b: Body, I: V3): [number, V3] => {
    const { x, y, z, w: s } = b.rotation({ x: 0, y: 0, z: 0, w: 0 }), w = b.angvel({ x: 0, y: 0, z: 0 });
    const R = [1 - 2 * (y * y + z * z), 2 * (x * y - z * s), 2 * (x * z + y * s), 2 * (x * y + z * s), 1 - 2 * (x * x + z * z), 2 * (y * z - x * s), 2 * (x * z - y * s), 2 * (y * z + x * s), 1 - 2 * (x * x + y * y)];
    const o = [0, 1, 2].map(j => R[j] * w.x + R[3 + j] * w.y + R[6 + j] * w.z), l = o.map((v, j) => v * I[j]);
    return [o.reduce((a, v, j) => a + v * l[j], 0) / 2, [0, 1, 2].map(j => R[j * 3] * l[0] + R[j * 3 + 1] * l[1] + R[j * 3 + 2] * l[2]) as V3];
  };
  for (const h of H) for (const s of S) for (let k = 0; k < 8; k++) { const w = r.dir().map(v => v * s) as V3, b = L.box(h, [(all.length % 11 - 5) * 8, 900, (Math.floor(all.length / 11) - 5) * 8], 50, { rot: r.rot(), spin: w }), I = boxI(h, 50), [e0, l0] = state(b, I); all.push({ b, I, e0, l0 }); }
  let up = 0, down = 0, off = 0; L.run(600, i => { if (i % 10) return; for (const s of all) { const [e, l] = state(s.b, s.I), c = l.reduce((a, v, j) => a + v * s.l0[j], 0) / Math.hypot(...l) / Math.hypot(...s.l0); up = Math.max(up, e / s.e0 - 1); down = Math.max(down, 1 - e / s.e0); off = Math.max(off, Math.acos(Math.min(1, c)) * 57.296); } });
  return { n: all.length, up: up * 100, down: down * 100, off };
}
type Shot = '球' | '小球' | '盒子' | '圆凸包' | '扁凸包';
/** 每秒 60 米打一面 10 厘米厚的墙，最斜偏 29 度，乱转着，数穿过去几个。彼此不碰，只碰墙。凸包先做好 60 种轮着用：每发都新做，做满 768 种以后全变成盒子，量的就不是凸包了 */
function pierce(kind: Shot, total: number) {
  const r = new Rnd(11), N = 45, per = N * N, speed = 60; let through = 0, shots = 0;
  /** 把点挪到重心在原点：随机撒的点常把原点（质心）甩在凸包外头，那种东西现实里没有，也拦不住 */ const mid = (p: Float32Array) => { for (let k = 0; k < 3; k++) { let m = 0; for (let i = k; i < p.length; i += 3) m += p[i] * 3 / p.length; for (let i = k; i < p.length; i += 3) p[i] -= m; } return p; };
  const flat = (n: number) => { const p = blob(r, n, 1), s = [r.in(0.15, 0.5), r.in(0.04, 0.15), r.in(0.1, 0.4)]; for (let i = 0; i < p.length; i++) p[i] *= s[i % 3]; return mid(p); };
  const hulls = kind === '圆凸包' ? Array.from({ length: 60 }, () => mid(blob(r, 8 + r.int(9), r.in(0.1, 0.4)))) : kind === '扁凸包' ? Array.from({ length: 60 }, () => flat(8 + r.int(9))) : [];
  while (shots < total) {
    const L = single(), all: Body[] = []; L.wall([60, 60, 0.05], [0, 62, 0], 0.6, ID, 0x0002_0001);
    for (let i = 0; i < per && shots < total; i++, shots++) {
      const tilt = r.in(0, 0.5), a = r.in(0, 2 * Math.PI), v: V3 = [Math.sin(tilt) * Math.cos(a) * speed, Math.sin(tilt) * Math.sin(a) * speed, Math.cos(tilt) * speed], at: V3 = [(i % N - 22) * 2.2, 62 + (Math.floor(i / N) - 22) * 2.2, -r.in(2, 3)];
      const o: Opt = { rot: r.rot(), vel: v, spin: r.dir().map(q => q * r.in(0, 40)) as V3, groups: 0x0001_0002 };
      all.push(kind === '球' ? L.ball(r.in(0.1, 0.3), at, 30, o) : kind === '小球' ? L.ball(r.in(0.05, 0.1), at, 30, o) : kind === '盒子' ? L.box([r.in(0.05, 0.4), r.in(0.05, 0.3), r.in(0.03, 0.3)], at, 30, o) : L.hull(hulls[i % 60], at, 30, o));
    }
    L.run(20); for (const b of all) if (L.pos(b)[2] > 0.05) through++;
  }
  return { through, shots };
}
/** 挤满：一万五千个小方块一格挨一格码着。片：码成五堵两层厚的墙，接触片超过三万二，候选对还装得下；对：码成一整块，候选对超过十三万 */
function crowd(L: Lab, steps: number, over: '片' | '对') {
  L.floor(); const ids: number[] = [], put = (x: number, y: number, z: number) => ids.push(L.box([0.25, 0.25, 0.25], [x, 0.25 + y * 0.5, z], 50).handle);
  if (over === '对') { for (let y = 0; y < 24; y++) for (let x = 0; x < 25; x++) for (let z = 0; z < 25; z++) put((x - 12) * 0.5, y, (z - 12) * 0.5); }
  else for (let w = 0; w < 5; w++) for (let y = 0; y < 30; y++) for (let x = 0; x < 50; x++) for (let z = 0; z < 2; z++) put((x - 25) * 0.5, y, w * 2 + z * 0.5);
  const out: number[] = []; L.run(steps, () => { const p = new Print(); p.bodies(L, ids); out.push(p.h); }); return { out, ids };
}
const finite = (L: Lab, ids: number[]) => ids.filter(i => { for (let k = 0; k < 8; k++) if (!Number.isFinite(L.w.f[L.w.pp + i * 8 + k]) || !Number.isFinite(L.w.f[L.w.vp + i * 8 + k])) return false; return true; }).length;
/** 往一个不动的凸包（点匀着撒在半径一米的球面上）从四面八方丢小球。漏了面，那一片的外皮就鼓出去，球离着老远就被挡住。返回最远在离球心多远处被挡住（该是 1.03 上下）和几个钻到里头去了 */
function leaky(points: number) {
  const p = new Float32Array(points * 3), gold = Math.PI * (1 + Math.sqrt(5)); for (let k = 0; k < points; k++) { const a = Math.acos(1 - 2 * (k + 0.5) / points), t = gold * (k + 0.5); p.set([Math.cos(t) * Math.sin(a), Math.cos(a), Math.sin(t) * Math.sin(a)], k * 3); }
  const L = single(), r = new Rnd(5), at: V3 = [0, 50, 0]; L.hull(p, at, 100, { fixed: true, groups: 0x0002_0001 }); const all = Array.from({ length: 1500 }, () => { const d = r.dir(); return L.ball(0.03, d.map((v, k) => at[k] + v * 1.5) as V3, 1, { vel: d.map(v => -v * 5) as V3, groups: 0x0001_0002 }); });
  const low = new Float64Array(all.length).fill(9); L.run(20, () => all.forEach((b, i) => { low[i] = Math.min(low[i], Math.hypot(...L.pos(b).map((v, k) => v - at[k]))); })); return { far: Math.max(...low), inside: low.filter(v => v < 0.8).length };
}

/** 比对仓库里的 wasm 和现编的。编译在后台和别的项目同时跑 */
const sh = (cmd: string) => new Promise<string>(ok => exec(cmd, (e, out) => ok(e ? '' : out)));
async function compiled(): Promise<Got | string> {
  let cc = ''; for (const c of [process.env.CLANG, 'clang-18', 'clang'].filter(Boolean)) if (/version 18\./.test(await sh(`${c} --version`))) { cc = c!; break; }
  if (!cc) return '没有 clang 18（带 wasm-ld），没比。装上再跑：apt install clang-18 lld-18';
  const dir = mkdtempSync(join(tmpdir(), 'physwasm-'));
  try {
    const err = await new Promise<string>(ok => execFile('lab/physics/custom/compile.sh', [dir], { env: { ...process.env, CLANG: cc, FLAGS: '' } }, (e, _o, s) => ok(e ? String(s).slice(-400) || String(e) : ''))); if (err) return { ok: false, bad: 9, text: `编不过：${err}` };
    const differ = ['mt', 'st'].filter(n => !readFileSync(join(dir, `${n}.wasm`)).equals(readFileSync(join(WASM, `${n}.wasm`)))); return { ok: !differ.length, bad: differ.length, text: differ.length ? `${differ.join('、')}.wasm 和源码对不上，跑一遍 compile.sh 一起提交` : '两份都逐字节相同' };
  } finally { rmSync(dir, { recursive: true }); }
}

/** 现在还不对的，和 12-26 记下的数。修好一条就从这里删掉一条，以后再坏就算失败 */
const KNOWN: Record<string, Known> = {
  '空中自转 10 秒：每秒 15 到 30 弧度': { at: '动能多 34%，方向偏 7.2 度', max: 37 },
};
const cases: Case[] = [
  { name: '线程：单线程版走两遍', want: '逐位相同', run: () => { const a = reference(), b = churn(single(), ...CHURN), k = firstDiff(a, b); return { ok: k < 0, bad: k < 0 ? 0 : 1, text: k < 0 ? `${a.length} 步，${CHURN[1]} 件边走边增删，单线程连测试自己的开销每步 ${num(stepMs)} 毫秒` : `第 ${k} 步开始不同` }; } },
  ...THREADS.map((n): Case => ({ name: `线程：带线程版 ${n} 条对单线程版`, want: '逐位相同', run: () => { const k = firstDiff(reference(), churn(multi(n), ...CHURN)); return { ok: k < 0, bad: k < 0 ? 0 : 1, text: k < 0 ? `${CHURN[0]} 步相同` : `第 ${k} 步开始不同` }; } })),
  { name: '线程：中途换线程数', want: '逐位相同', run: () => { const plan = [8, 1, 3, 8, 2, 5, 1, 4].map(n => Math.min(n, MOST)); const k = firstDiff(reference(), churn(multi(plan[0]), ...CHURN, i => { if (i % 13 === 12) setThreads(plan[(i / 13 | 0) % plan.length]); })); return { ok: k < 0, bad: k < 0 ? 0 : 1, text: k < 0 ? `每 13 步换一次（${plan.join('、')}）` : `第 ${k} 步开始不同` }; } },
  { name: '线程：新开的池子帮手马上来干活', want: '走过一步以后没有一条还停着', run: async () => { const p = await open(node, MOST); await new Promise(r => setTimeout(r, 60)); const L = new Lab(engine(p), p); churn(L, 2, 1500); await new Promise(r => setTimeout(r, 60)); const n = wake(p); p.close(); return { ok: !n, bad: n, text: `${MOST - 1} 条帮手里 ${n} 条还停着没来` }; } },
  ...(['box', 'hull'] as const).map((s): Case => ({ name: `斜坡：${s === 'box' ? '盒子' : '凸包'}，摩擦 0.75`, want: '36.9 度开始滑，差不过半度', run: () => { const a = slopeAngle(s), d = Math.abs(a - Math.atan(0.75) * 180 / Math.PI); return { ok: d < 0.5, bad: d, text: `停得住的最陡 ${a.toFixed(1)} 度` }; } })),
  ...[10, 12, 14, 16, 18, 20].map((n): Case => ({ name: `摞：${n} 个一米方块`, want: '站满 20 秒', run: () => { const t = stack(n, 20); return { ok: t >= 20, bad: 20 - t, text: t >= 20 ? '站住 20 秒' : `${t.toFixed(1)} 秒倒` }; } })),
  ...[60, 30].flatMap(hz => Object.entries(still).map(([name, make]): Case => ({ name: `静置：${name}，每秒 ${hz} 步`, want: '走 30 秒没有挪开 10 厘米的，最后 10 秒每秒不到 1 厘米', run: () => { const { fast, moved } = rest(make, hz); return { ok: !moved && fast < 0.01, bad: moved ? 10 + moved : fast, text: `${moved ? `挪开 ${moved} 件，` : ''}末 10 秒最快每秒 ${num(fast * 100, 2)} 厘米` }; } }))),
  ...([[10, 0.5], [100, 2], [300, 5]] as const).map(([k, max]): Case => ({ name: `重压轻：${k} 倍`, want: `陷不到 ${max} 厘米`, run: () => { const s = sink(k); return { ok: s < max && s > -0.1, bad: s, text: `陷 ${num(s)} 厘米（每秒 30 步时 ${num(sink(k, 1 / 30))}）` }; } })),
  ...([['每秒 2 到 8 弧度', [2, 5, 8]], ['每秒 15 到 30 弧度', [15, 20, 30]]] as const).map(([t, S]): Case => ({ name: `空中自转 10 秒：${t}`, want: '动能多不过 0.5%、少不过 1%，角动量方向偏不过 5 度', run: () => { const s = spinning([...S]); return { ok: s.up < 0.5 && s.down < 1 && s.off < 5, bad: Math.max(s.up, s.down), text: `${s.n} 件，动能最多多 ${num(s.up, 2)}%、少 ${num(s.down, 2)}%，方向最多偏 ${num(s.off, 2)} 度` }; } })),
  ...([['球', '半径 10 到 30 厘米', 12000], ['小球', '半径 5 到 10 厘米', 12000], ['盒子', '半边长 3 到 40 厘米', 24000], ['圆凸包', '半径 10 到 40 厘米', 12000], ['扁凸包', '半厚 4 到 15 厘米', 12000]] as const).map(([k, size, n]): Case => ({ name: `打墙：${k}，${size}`, want: '每秒 60 米打 10 厘米的墙，一个都不穿', run: () => { const s = pierce(k, n); return { ok: !s.through, bad: s.through, text: `${s.shots} 发穿 ${s.through}` }; } })),
  ...(['片', '对'] as const).map((o): Case => ({ name: `装满：${o === '片' ? '接触片超过 32768' : '候选对超过 131072'}`, want: '不崩、没有坏数、丢了要计数', run: () => { const L = single(), { ids } = crowd(L, 5, o), ok = finite(L, ids); return { ok: ok === ids.length && L.over() > 0, bad: ids.length - ok + (L.over() ? 0 : 1), text: `${ids.length} 件，对 ${L.pool.x.info(0)}、片 ${L.pool.x.info(1)}，坏数 ${ids.length - ok}，计了 ${L.over()} 次` }; } })),
  ...(['片', '对'] as const).map((o): Case => ({ name: `装满：丢哪几${o === '片' ? '片接触' : '个候选对'}和线程数无关`, want: '带线程版和单线程版逐位相同', run: () => { const a = crowd(single(), 3, o).out, T = [1, MOST, MOST], d = T.map(n => firstDiff(a, crowd(multi(n), 3, o).out)), bad = d.filter(v => v >= 0).length; return { ok: !bad, bad, text: `${T.join('、')} 线程各跑一遍，${bad ? `${bad} 遍不同，最早第 ${Math.min(...d.filter(v => v >= 0))} 步` : '都相同'}` }; } })),
  { name: '装满：world.ts 要报警', want: '丢了接触就往控制台说一声，只说一次，写明丢了多少', run: () => { const L = single(), warn = console.warn, error = console.error; let said = 0, text = ''; console.warn = console.error = (s: string) => { said++; text = s; }; try { crowd(L, 4, '片'); L.w.info({}); } finally { console.warn = warn; console.error = error; } return { ok: L.over() > 0 && said === 1 && /接触片 \d+ 片/.test(text), bad: said ? 0 : 1, text: `四步计了 ${L.over()} 次，报警 ${said} 次：${text}` }; } },
  { name: '装满：体超过 16383', want: '多的建不出来，不变成一块看不见的不动的东西，要计数', run: () => {
    const L = single(), a = L.box([0.3, 0.3, 0.3], [0, 3, 0], 10); for (let i = 1; i < 16383; i++) L.w.createRigidBody(L.m.RigidBodyDesc.fixed().setTranslation(500, 0, 0));
    let threw = ''; try { L.box([1, 0.2, 1], [0, 400, 0], 10); } catch (e) { threw = String(e); } L.run(90); const y = L.pos(a)[1], ghost = y > -5, counted = L.over() > 0; return { ok: !ghost && counted, bad: (ghost ? 1 : 0) + (counted ? 0 : 1), text: `${ghost ? `多出来的那件留在原点挡东西（落下的方块停在 ${num(y)} 米）` : '没有多出东西'}，${counted ? '记了数' : '没记数'}${threw && `，抛错 ${threw}`}` };
  } },
  { name: '装满：形状超过 49152', want: '不崩，已有的照走，要计数', run: () => {
    const L = single(), a = L.box([0.3, 0.3, 0.3], [0, 3, 0], 10); L.floor(); for (let i = 2; i < 49152; i++) L.wall([0.2, 0.2, 0.2], [(i % 220 - 110) * 2, -20, (Math.floor(i / 220) - 112) * 2]);
    const extra = [0, 1, 2].map(() => L.wall([0.2, 0.2, 0.2], [0, 1, 0])); L.run(60); for (const c of extra) L.w.removeCollider(c, true); L.run(60); const y = L.pos(a)[1], ok = Math.abs(y - 0.3) < 0.01, counted = L.over(); return { ok: ok && counted === 3, bad: (ok ? 0 : 1) + (counted === 3 ? 0 : 1), text: `方块停在 ${num(y)} 米（该 0.3），记了 ${counted} 次` };
  } },
  { name: '小坑：刚建好没走过一步就问谁挨着我', want: '一个都没有', run: async () => {
    const L = await clean(); L.floor(); const a = L.box([0.5, 0.5, 0.5], [0, 0.5, 0], 100); L.run(5); const was = L.touch(a.collider(0)).length, fresh = L.touch(L.box([0.5, 0.5, 0.5], [50, 40, 0], 100).collider(0)).length;
    L.w.removeRigidBody(a); const reuse = L.touch(L.box([0.5, 0.5, 0.5], [-50, 40, 0], 100).collider(0)).length; const down = L.box([0.5, 0.5, 0.5], [0, 0.5, 0], 100).collider(0); L.run(5); L.touch(down); st.x.reset(); const again = st.x.touching(down.handle);
    return { ok: was === 1 && !fresh && !reuse && !again, bad: (was === 1 ? 0 : 1) + (fresh ? 1 : 0) + (reuse ? 1 : 0) + (again ? 1 : 0), text: `没沾过东西的新件，新号的答 ${fresh} 个，沿用旧号的答 ${reuse} 个；整个清空后底层接口还答 ${again} 个（落了地的那块答 ${was} 个，该 1）` };
  } },
  { name: '小坑：一个坏数不传染', want: '别的件都好好的', run: () => {
    const hurt: [string, (b: Body) => void][] = [['速度是坏数', b => b.setLinvel(xyz([NaN, 0, 0]), true)], ['角速度是坏数', b => b.setAngvel(xyz([NaN, 0, 0]), true)], ['速度无穷大', b => b.setLinvel(xyz([0, -Infinity, 0]), true)], ['位置是坏数', b => b.setTranslation(xyz([NaN, 1, 0]), true)], ['朝向是坏数', b => b.setRotation(quat([NaN, 0, 0, 1]), true)]];
    const n = hurt.map(([, f]) => { const L = single(); L.floor(); const all = Array.from({ length: 10 }, (_, i) => L.box([0.5, 0.5, 0.5], [0, 0.5 + i, 0], 1000)), away = L.box([0.5, 0.5, 0.5], [30, 0.5, 0], 1000); L.run(30); f(all[5]); L.run(60); const rest = [...all.filter((_, i) => i !== 5), away].map(b => b.handle); return rest.length - finite(L, rest); }), bad = n.reduce((a, v) => a + v, 0);
    return { ok: !bad, bad, text: `十个一摞，弄坏第 6 个，一秒后另外 9 个和远处 1 个里坏了：${hurt.map(([t], i) => `${t} ${n[i]}`).join('、')}` };
  } },
  { name: '小坑：点多的凸包不漏面', want: '小球都在离面 1.5 厘米以内才被挡住，也不钻进去', run: async () => { await clean(); const n = [40, 48, 56, 60, 64].map(k => ({ k, ...leaky(k) })), bad = Math.max(...n.map(v => v.far)) - 1.03, ok = bad < 0.015 && n.every(v => !v.inside); return { ok, bad: ok ? 0 : bad * 100, text: `半径一米的圆凸包，球最远隔着几厘米就被挡住：${n.map(v => `${v.k} 点 ${num(Math.max(0, v.far - 1.03) * 100, 2)}${v.inside ? `（钻进去 ${v.inside} 个）` : ''}`).join('、')}` }; } },
  { name: '小坑：同一个体删两次', want: '后来两个新体不同号', run: () => { const L = single(), x = st.x; L.floor(); const a = L.box([0.5, 0.5, 0.5], [0, 5, 0], 100).handle; x.dropBody(a); x.dropBody(a); const p = x.body(1, 0, 0), q = x.body(1, 0, 0); return { ok: p !== q, bad: p === q ? 1 : 0, text: `直接调底层接口，两个新体的号：${p}、${q}（world.ts 那层自己会拦第二次）` }; } },
  { name: '装满：凸包超过 768 种', want: '变成盒子的要计数', run: async () => { const L = await clean(), r = new Rnd(9); for (let i = 0; i < 900; i++) L.hull(blob(r, 12, 0.3), [(i % 30) * 2, 5, Math.floor(i / 30) * 2], 20); const n = 900 - st.x.info(7), counted = L.over(); return { ok: n > 0 && counted >= n, bad: n - counted, text: `900 种里 ${n} 种变成了盒子，计了 ${counted} 次（表整局共用）` }; } },
];

// ———— 跑 ————
const t0 = performance.now(), secs = (t: number) => ((performance.now() - t) / 1000).toFixed(1);
const wasmTest = '仓库里的 wasm 和源码现编的一致', build = wasmTest.includes(only) ? compiled() : null;
st = await open(node, 1); mt = await open(node, MOST); if (mt.why) { console.log(`多线程起不来：${mt.why}`); process.exit(1); } await findPark();
let fail = 0, known = 0, skip = 0, passed = 0; const fixed: string[] = []; /* 装满的几项本来就会报警，不让它们刷屏；报没报另有一项查 */ console.warn = () => {};
function tell(name: string, want: string, got: Got, k?: Known, t = '') {
  const tag = got.ok ? '过  ' : k && got.bad <= k.max ? '已知' : '失败'; if (got.ok) passed++; else if (tag === '已知') known++; else fail++; if (got.ok && k) fixed.push(name);
  console.log(`${tag} ${name}：${got.text}${got.ok ? '' : `（该${want}${k ? `；记的是 ${k.at}${tag === '失败' ? '，比那时更差了' : ''}` : ''}）`}${t && ` ${t}s`}`);
}
for (const c of cases) if (c.name.includes(only)) { const t = performance.now(); let g: Got; try { g = await c.run(); } catch (e) { g = { ok: false, bad: Infinity, text: `抛错 ${String((e as Error)?.stack ?? e).slice(0, 300)}` }; } tell(c.name, c.want, g, KNOWN[c.name], secs(t)); }
for (const k of Object.keys(KNOWN)) if (!cases.some(c => c.name === k)) { fail++; console.log(`失败 已知问题里的“${k}”没有对应的项，名字改过？`); }
if (build) { const g = await build; if (typeof g === 'string' && !process.env.NEED_CLANG) { skip++; console.log(`跳过 ${wasmTest}：${g}`); } else tell(wasmTest, '逐字节相同', typeof g === 'string' ? { ok: false, bad: 1, text: g } : g); }
if (fixed.length) console.log(`修好了，从 KNOWN 里删掉：${fixed.join('、')}`);
console.log(`${passed} 过，${known} 已知问题，${fail} 失败，${skip} 跳过；${secs(t0)} 秒，${cpus().length} 核，线程 ${THREADS.join('、')}，node ${process.version}`);
process.exit(fail ? 1 : 0);
