// 有标准答案的小实验，两个引擎并排。node .run/physcustom/tests.mjs [线程]
import type { Engine, Flat } from '../core/flat';
import { rapierFlat } from '../engines/rapier';
import { custom } from './engine';
const G = 9.81, H = 1 / 60, ID = [0, 0, 0, 0, 0, 0, 1], threads = +(process.argv[2] ?? 4);
type V3 = [number, number, number];
class T {
  P = new Float64Array(16384 * 7); V = new Float32Array(16384 * 6); L = new Int32Array(4096); n = 0; constructor(public f: Flat) {}
  box(half: V3, pose: number[], m: number, o: { vel?: number[]; mu?: number; e?: number; ball?: boolean; free?: boolean } = {}) { const b = this.f.body({ dynamic: true, pose, vel: o.vel ?? [0, 0, 0, 0, 0, 0], linDamp: 0, angDamp: 0, ccd: !!o.ball }), [x, y, z] = half, k = m / 3; this.f.shape({ body: b, kind: o.ball ? 2 : 0, half, local: ID, mass: m, inertia: o.ball ? [0.4 * m * x * x, 0.4 * m * x * x, 0.4 * m * x * x] : [k * (y * y + z * z), k * (x * x + z * z), k * (x * x + y * y)], friction: o.mu ?? 0.6, restitution: o.e ?? 0, groups: -1, report: 0 }); this.L[this.n++] = b; return b; }
  fix(half: V3, pose: number[], mu = 0.6, e = 0) { this.f.shape({ body: -1, kind: 0, half, local: pose, mass: 0, inertia: [0, 0, 0], friction: mu, restitution: e, groups: -1, report: Infinity }); }
  run(s: number, each?: () => void) { for (let i = 0; i < Math.round(s / H); i++) { this.f.step(H); each?.(); } this.f.read(this.L, this.n, this.P, this.V); return this; }
  read() { this.f.read(this.L, this.n, this.P, this.V); } y(b: number) { return this.P[b * 7 + 1]; } p(b: number) { return this.P.subarray(b * 7, b * 7 + 3); } v(b: number) { return this.V.subarray(b * 6, b * 6 + 6); }
}
const tilt = (a: number) => [0, 0, Math.sin(a / 2), Math.cos(a / 2)], f = (v: number, n = 4) => (+v.toPrecision(n)).toString();
const tests: [string, string, (t: T) => string][] = [
  ['自由落体 1 秒', `落 ${f(G / 2)} 米（一步一步加速的算法会多出一点）`, t => { const b = t.box([.2, .2, .2], [0, 100, 0, 0, 0, 0, 1], 5); t.run(1); return f(100 - t.y(b)); }],
  ['斜面 25 度，摩擦 0.5（该停住）', '3 秒滑 0 米', t => { const a = 25 * Math.PI / 180, q = tilt(a); t.fix([20, .5, 5], [0, 0, 0, ...q], .5); const b = t.box([.5, .25, .5], [-Math.sin(a) * .75, Math.cos(a) * .75, 0, ...q], 100, { mu: .5 }); t.run(.5); const x = t.p(b).slice(); t.run(3); return f(Math.hypot(t.p(b)[0] - x[0], t.p(b)[1] - x[1])); }],
  ['斜面 30 度，摩擦 0.5（该滑）', `加速度 ${f(G * (Math.sin(Math.PI / 6) - .5 * Math.cos(Math.PI / 6)))}`, t => { const a = Math.PI / 6, q = tilt(a); t.fix([40, .5, 5], [0, 0, 0, ...q], .5); const b = t.box([.5, .25, .5], [-Math.sin(a) * .75, Math.cos(a) * .75, 0, ...q], 100, { mu: .5 }); t.run(1); const v0 = Math.hypot(t.v(b)[0], t.v(b)[1]); t.run(1); return f(Math.hypot(t.v(b)[0], t.v(b)[1]) - v0); }],
  ['十个一米方块摞着，10 秒', '顶上不歪、不沉', t => { t.fix([50, 5, 50], [0, -5, 0, 0, 0, 0, 1]); let b = 0; for (let i = 0; i < 10; i++) b = t.box([.5, .5, .5], [0, .5 + i, 0, 0, 0, 0, 1], 1000); t.run(10); return `歪 ${f(Math.hypot(t.p(b)[0], t.p(b)[2]) * 1000)} 毫米，沉 ${f((9.5 - t.y(b)) * 1000)} 毫米，速度 ${f(Math.hypot(...t.v(b).subarray(0, 3)) * 1000)} 毫米每秒`; }],
  ['两吨压十公斤', '小块不被压进地里', t => { t.fix([50, 5, 50], [0, -5, 0, 0, 0, 0, 1]); const a = t.box([.3, .1, .3], [0, .1, 0, 0, 0, 0, 1], 10), b = t.box([1, .5, 1], [0, .7, 0, 0, 0, 0, 1], 2000); t.run(4); return `小块沉 ${f((.1 - t.y(a)) * 1000)} 毫米，大块沉 ${f((.7 - t.y(b)) * 1000)} 毫米`; }],
  ['空中斜着对撞', '水平动量变化 0，动能不增', t => { const a = t.box([.5, .3, .4], [-1.5, 50, 0, .1, .2, 0, .97], 300, { vel: [12, 0, 0, 1, 2, 0] }), b = t.box([.4, .6, .3], [1.5, 50.3, .1, 0, 0, .3, .95], 100, { vel: [-20, 0, 1, 0, 0, 3] }), M = (k: number) => 300 * t.v(a)[k] + 100 * t.v(b)[k]; t.read(); const x = M(0), z = M(2); t.run(.4); return `x ${f(M(0) - x, 3)}，z ${f(M(2) - z, 3)}（原来 ${f(x)}、${f(z)}），撞后 a.vx ${f(t.v(a)[0])}、b.vx ${f(t.v(b)[0])}`; }],
  ['铁球 150 米每秒打 10 厘米墙', '不穿过去（x < 5）', t => { t.fix([.05, 5, 5], [5, 5, 0, 0, 0, 0, 1]); const b = t.box([.2, .2, .2], [0, 5, 0, 0, 0, 0, 1], 200, { vel: [150, 0, 0, 0, 0, 0], ball: true }); t.run(.3); return `x ${f(t.p(b)[0])}`; }],
  ['小砖 60 米每秒打 6 厘米墙', '不穿过去（x < 5）', t => { t.fix([.03, 5, 5], [5, 5, 0, 0, 0, 0, 1]); const b = t.box([.05, .05, .1], [0, 5, 0, .3, .2, .1, .927], 3, { vel: [60, 0, 0, 5, 3, 8] }); t.run(.3); return `x ${f(t.p(b)[0])}`; }],
  ['转着的长梁落地 6 秒', '最后平躺，不陷、不转', t => { t.fix([50, 5, 50], [0, -5, 0, 0, 0, 0, 1]); const b = t.box([3, .15, .15], [0, 4, 0, .2, 0, .4, .894], 800, { vel: [2, 0, 1, 1, 2, 3] }); t.run(6); return `高 ${f(t.y(b))}（该是 0.15），角速度 ${f(Math.hypot(...t.v(b).subarray(3)), 3)}`; }],
  ['压在地上的力', `${f(500 * G)} 牛`, t => { t.fix([50, 5, 50], [0, -5, 0, 0, 0, 0, 1]); t.box([.5, .5, .5], [0, .5, 0, 0, 0, 0, 1], 500); t.run(2); let m = 0; t.f.reports((_a, _b, mag) => { m += mag; }); return f(m); }],
];
const E: Engine[] = [custom, rapierFlat]; for (const [name, want, go] of tests) { console.log(`${name}  应该：${want}`); for (const e of E) { const make = await e.make({ threads, sleep: false, extra: {} }), F = make(); console.log(`   ${e.name.padEnd(12)} ${go(new T(F))}`); F.free(); } } process.exit(0);
