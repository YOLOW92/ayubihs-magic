// 整局场景：真街区，真伤害。数值照 src/spells 抄（meteor.ts、gravity.ts、blast.ts），塌楼照 tools/perf.py 的 fell。
// from 之前是铺垫，不计时；所有时刻按 60 步一秒的物理时间。
import type { DamageQuery, ForceField } from '#src/core/contracts';
import type { Sim } from '#src/destruction/sim/sim';
import { ACTIVE } from '#src/destruction/sim/state';
import { type Pack, groundY } from './city';
type V3 = [number, number, number];
export class Ctl {
  constructor(public sim: Sim, public P: Pack) {} /** 场景自己记事用，每次重跑都是新的 */ mem: Record<string, any> = {};
  hit(q: Partial<DamageQuery> & { pos: V3; radius: number; amount: number }) { this.sim.push({ c: 'damage', q: { shape: 'sphere', kind: 'blast', impulse: 0, ...q } }); }
  field(id: number, f: ForceField | null) { this.sim.push({ c: 'field', id, f }); }
  g(x: number, z: number) { return groundY(this.P, x, z); }
  /** 强制断柱：0 是 zakkyo_a，1 是 zakkyo_b */ fell(n: number) { const a = n === 0 ? [-35.8, -28.2] : [-58.6, -22.9]; for (let k = 0; k < 3; k++) this.hit({ shape: 'capsule', pos: [a[0] - 9, 1.2, a[1] - 2 - k * 3], to: [a[0] + 9, 1.2, a[1] - 2 - k * 3], radius: 3.2, amount: 6, kind: 'quake', impulse: 2 }); }
  /** 离 p 多近的动体：[体号, 速率, 距离] */ near(p: V3, r: number) { const s = this.sim.s, out: number[][] = []; for (let b = 0; b < s.nb; b++) if (s.alive[b] && s.bst[b] === ACTIVE && s.fade[b] === Infinity) { s.worldCom(b, C); const d = Math.hypot(C[0] - p[0], C[1] - p[1], C[2] - p[2]); if (d < r) out.push([b, Math.hypot(s.lv[b * 3], s.lv[b * 3 + 1], s.lv[b * 3 + 2]), d]); } return out; }
}
const C = new Float64Array(3), ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export interface Scene { name: string; title: string; secs: number; from: number; /** 最后一次外力的时刻：之后只剩碰撞、摩擦、重力 */ last: number; cues: [number, (c: Ctl) => void][]; each?(c: Ctl, t: number): void }
/** 陨石落地。T 落点，near 最近那面墙上的点和朝外的法线 */
function meteor(t0: number, T: V3, wall: V3, n: V3): Scene['cues'] {
  const dir: V3 = [-0.33, -0.46, -0.82], tx = -n[2], tz = n[0], [x, , z] = wall, k = 1;
  return [[t0, c => { c.hit({ shape: 'capsule', pos: [T[0] - dir[0] * 26, T[1] - dir[1] * 26, T[2] - dir[2] * 26], to: T, radius: 6.5, amount: 10 * k, impulse: 20, dir, upBias: .1 }); c.hit({ pos: [T[0], T[1] + 1, T[2]], radius: 13, amount: 9 * k, impulse: 24 * k, upBias: .45 }); }],
    [t0 + .03, c => c.hit({ pos: [T[0], T[1] + 2, T[2]], radius: 25, amount: 1.2, kind: 'quake', impulse: 9, upBias: .3 })],
    [t0 + .06, c => c.hit({ shape: 'capsule', pos: [x - n[0] * 1.5 - tx * 6, T[1] + 3, z - n[2] * 1.5 - tz * 6], to: [x - n[0] * 1.5 + tx * 6, T[1] + 3, z - n[2] * 1.5 + tz * 6], radius: 5.5, amount: 9, impulse: 15, dir: [-n[0], .1, -n[2]] })],
    [t0 + .12, c => c.hit({ pos: [T[0], T[1] + 6, T[2]], radius: 95, amount: .6, kind: 'wind', impulse: 0 })]];
}
/** 爆炎一发，s 是蓄力倍数（1 到 2），打在地上 */
function blast(t0: number, x: number, z: number, s: number): Scene['cues'] {
  const at = (c: Ctl): V3 => [x, c.g(x, z) + .6, z]; return [[t0, c => { const p = at(c); c.hit({ pos: [p[0], p[1] - .5, p[2]], radius: 4.8 * s, amount: 3.3 * Math.pow(s, .25), impulse: 15 * Math.sqrt(s), upBias: .5 }); c.hit({ pos: [p[0], p[1] + .35, p[2]], radius: 11 * s, amount: .32, kind: 'crush', impulse: 7 * Math.sqrt(s), upBias: .3 }); }],
    ...[8, 13.5, 20.5, 30].map(q => { const R = q * Math.pow(s, .55); return [t0 + (R - 4) / 62, (c: Ctl) => { const p = at(c); c.hit({ pos: [p[0], p[1] + 1, p[2]], radius: R * 2, amount: .2, kind: 'crush' }); }] as Scene['cues'][number]; })];
}
const CORNER: V3 = [-25.4, 0.15, -21], NA: V3 = [.819, 0, .574], FACE: V3 = [-35.8, 3, -28.2];
/** 引力：抓住 hold 秒，再朝 to 砸出去 */
function grab(t0: number, hold: number, at: V3, to: V3): Pick<Scene, 'cues' | 'each'> {
  const t1 = t0 + hold;
  return { cues: [], each(c, t) {
    const age = t - t0, m = c.mem; if (age < 0) return;
    if (t < t1) { const up = ss(.5, 1.5, age), on = age < .5 ? (Math.sin(age * 58) + .6 * Math.sin(age * 91 + 1) > .1 ? 1 : 0) * ss(0, .3, age) * .8 : 1; m.on = true; c.field(1, { type: 'attract', pos: [...at], radius: on ? 13 * (.55 + .45 * up) : .1, strength: 33 * (age < .5 ? .42 : .38 + .62 * up), maxMass: 9500, hold: 1.6 }); return; }
    if (m.on) { // 松手：从团真正的重心发力（gravity.ts 的 fling）
      m.on = false; c.field(1, null); let w = 0; const q: V3 = [0, 0, 0]; for (const [b] of c.near(at, 13)) { c.sim.s.worldCom(b, C); if (C[1] < 1) continue; const k = Math.min(3, c.sim.s.rad[b]) ** 3; w += k; for (let i = 0; i < 3; i++) q[i] += C[i] * k; } m.c = w > .5 ? q.map(v => v / w) : [...at]; const d = [0, 1, 2].map(i => to[i] - m.c[i]), l = Math.hypot(...d); m.dir = d.map(v => v / l); m.T = l / 36.3; m.t = t;
      c.hit({ pos: [0, 1, 2].map(i => m.c[i] - m.dir[i] * 5) as V3, radius: 12, amount: .12, kind: 'wind', impulse: 66, dir: m.dir }); }
    const a = t - m.t; if (a <= m.T) c.field(2, { type: 'zeroG', pos: [0, 1, 2].map(i => m.c[i] + m.dir[i] * 36.3 * a) as V3, radius: 13, strength: 1, damping: 0, maxMass: 1e6 }); else if (!m.off) { m.off = true; c.field(2, null); }
    if (!m.slam && a > m.T * .5 && a < m.T * 2 + .5) { const L = c.near(to, 7); if (L.some(([b, v, r]) => v > 7 && r < c.sim.s.rad[b] + 1.3)) { m.slam = true; let k = 0; for (const [b, v] of L) if (v > 6) k += Math.min(3, c.sim.s.rad[b]) ** 3; const e = Math.max(.8, Math.min(3.4, Math.cbrt(k))); c.hit({ pos: to, radius: 1.8 + 1.1 * e, amount: 1.3 * e, kind: 'crush', impulse: 9, dir: m.dir }); } }
  } };
}
export const scenes: Scene[] = [
  { name: 'collapse', title: '连塌两栋楼', secs: 14, from: 0.5, last: 2, cues: [[0.5, c => c.fell(0)], [2, c => c.fell(1)]] },
  { name: 'meteor', title: '陨石砸在路口，旁边的楼跟着塌', secs: 14, from: 0.5, last: 0.62, cues: meteor(0.5, CORNER, FACE, NA) },
  { name: 'gravity', title: '废墟吸成一团，再砸向正北大楼', secs: 20, from: 9, last: 14, ...(g => ({ each: g.each, cues: [[0.2, c => c.fell(0)], [1.2, c => c.fell(1)]] as Scene['cues'] }))(grab(9, 3.5, [-33, 8, -23], [-9, 9, -29.9])) },
  { name: 'rubble', title: '两栋楼加陨石的废墟上连放八发爆炎', secs: 23, from: 13, last: 17, cues: [[0.2, (c: Ctl) => c.fell(0)], [1.2, (c: Ctl) => c.fell(1)], ...meteor(6, CORNER, FACE, NA), ...[[-34, -24], [-29, -20], [-39, -27], [-54, -20], [-47, -21], [-33, -29], [-27, -25], [-37, -21]].flatMap(([x, z], i) => blast(13 + i * .5, x, z, i % 3 === 0 ? 2 : 1.3))] as Scene['cues'] },
];
export const scene = (n: string) => { const s = scenes.find(q => q.name === n); if (!s) throw new Error(`没有场景 ${n}，有：${scenes.map(q => q.name).join(' ')}`); return s; };
