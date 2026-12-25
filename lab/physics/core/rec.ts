// 录像：逐帧位姿加上每个体由哪些碰撞形状组成。真实感打分只看它，所以任何方案（哪怕是原生程序）写出同样的文件就能比。
import { obbExt } from '#src/destruction/sim/math';
import type { Sim } from '#src/destruction/sim/sim';
import { ACTIVE, INTACT } from '#src/destruction/sim/state';
import { type Cmd, REST } from '#src/destruction/defs';
import { groundBoxes } from '#src/destruction/sim/ground';
import { carve, footOf, type SBox } from '#src/destruction/carve';
import { Grow, encode } from './box';
export const F_SHAPE = 11, I_SHAPE = 3, F_BODY = 6;
/** 通用部分：体、形状组、不动的盒子、逐帧 */
export class Rec {
  time = new Grow(new Float64Array(2048)); off = new Grow(new Int32Array(2048)); uid = new Grow(new Int32Array(1 << 17)); pose = new Grow(new Float32Array(1 << 20));
  /** 每体：生于第几帧、没于第几帧（-1 到最后都在）、真实质量、解算用的质量、是不是整辆车、半径 */ body = new Grow(new Float32Array(1 << 14)); /** 每次换形状：体、帧、从第几个形状起、几个 */ epoch = new Grow(new Int32Array(1 << 14));
  /** 种类（0 盒 1 凸包 2 球）、块号、碰撞组 */ shapeI = new Grow(new Int32Array(1 << 15)); /** 相对体的位姿 7、半边长 3、质量 */ shapeF = new Grow(new Float32Array(1 << 17));
  /** 不动的盒子：中心 3、四元数 4、半边长 3 */ fix = new Grow(new Float32Array(1 << 17)); /** 从第几帧到第几帧在（-1 一直在）、来历（0 地面 1 挡体 2 楼上没掉的件） */ fixOn = new Grow(new Int32Array(1 << 15)); stat = new Grow(new Float32Array(1 << 14)); f = 0;
  start(t: number) { this.time.push(t); this.off.push(this.uid.n); this.f = this.time.n - 1; }
  /** 动着的 active=true；停下、醒来那一刻也各记一次 */ put(uid: number, active: boolean, P: ArrayLike<number>, i: number) { this.uid.push(active ? uid : uid | 1 << 30); this.pose.push(P[i], P[i + 1], P[i + 2], P[i + 3], P[i + 4], P[i + 5], P[i + 6]); }
  file(meta: Record<string, unknown>) { this.off.push(this.uid.n); return encode({ kind: 'rec', statNames: STAT, ...meta }, { time: this.time.out, off: this.off.out, uid: this.uid.out, pose: this.pose.out, body: this.body.out, epoch: this.epoch.out, shapeI: this.shapeI.out, shapeF: this.shapeF.out, fix: this.fix.out, fixOn: this.fixOn.out, stat: this.stat.out }); }
}
/** 每帧另记：在动、还在（含停稳）、累计变成渣的公斤、淡出消失的体数、楼上没掉的件数 */ export const STAT = ['active', 'alive', 'fineKg', 'faded', 'standing'];
export class FullRec extends Rec {
  private id: Int32Array; private born: Float64Array; private sig: Float64Array; private was: Uint8Array; private on: Int32Array; private faded = 0; private last: Float64Array; events: Record<string, number> = {};
  constructor(private sim: Sim, cmds: Cmd[]) {
    super(); const s = sim.s, n = s.alive.length; this.id = new Int32Array(n).fill(-1); this.born = new Float64Array(n); this.sig = new Float64Array(n); this.was = new Uint8Array(n); this.on = new Int32Array(s.nParts).fill(-1); this.last = new Float64Array(n);
    const boxes: SBox[] = []; this.fix.push(0, -5, 0, 0, 0, 0, 1, 400, 5, 400); this.fixOn.push(0, -1, 0); for (const c of cmds) { if (c.c === 'ground') for (const g of groundBoxes(c)) { this.fix.push(g[0], g[4] - 0.5, g[1], 0, 0, 0, 1, g[2], 0.5, g[3]); this.fixOn.push(0, -1, 0); } if (c.c === 'static') boxes.push(...c.boxes as SBox[]); }
    for (const b of carve(boxes, s.blds.map(b => footOf(b.def, [b.pose[0], b.pose[1], b.pose[2]], 2 * Math.atan2(b.pose[4], b.pose[6]))).filter(f => f !== null))) { const y = (b.yaw ?? 0) / 2; this.fix.push(...b.pos, 0, Math.sin(y), 0, Math.cos(y), ...b.half); this.fixOn.push(0, -1, 1); }
  }
  frame(ev: { k: string }[]) {
    const s = this.sim.s; for (const e of ev) this.events[e.k] = (this.events[e.k] ?? 0) + 1; this.start(s.t); let stand = 0;
    for (let p = 0; p < s.nParts; p++) { const o = s.owner[p] === REST && s.st[p] === INTACT; if (o) stand++; if (o === this.on[p] >= 0) continue; if (o) { this.on[p] = this.fixOn.n / 3; this.fix.push(...s.rest.subarray(p * 7, p * 7 + 7), ...s.half.subarray(p * 3, p * 3 + 3)); this.fixOn.push(this.f, -1, 2); } else { this.fixOn.a[this.on[p] * 3 + 1] = this.f; this.on[p] = -1; } }
    for (let b = 0; b < s.nb; b++) {
      const live = s.alive[b] === 1 && s.fade[b] === Infinity; let u = this.id[b]; if (u >= 0 && (!live || this.born[b] !== s.born[b])) { this.body.a[u * F_BODY + 1] = this.f; this.id[b] = u = -1; if (s.alive[b] && s.fade[b] < Infinity) this.faded++; } if (!live) continue;
      const act = s.bst[b] === ACTIVE, fresh = u < 0; if (fresh) { this.id[b] = u = this.body.n / F_BODY; this.born[b] = s.born[b]; this.body.push(this.f, -1, s.bmass[b], s.pmass[b], s.blds[s.bbld[b]]?.car ? 1 : 0, s.rad[b]); this.sig[b] = NaN; this.last[b] = NaN; }
      let g = s.hollow[b] * 7 + s.single[b]; for (const p of s.parts[b]) g = g * 31 % 1e12 + p; if (g !== this.sig[b] && (act || fresh)) { this.sig[b] = g; this.shapes(b, u); }
      const i = b * 7; if (act || this.was[b] !== +act || s.pose[i + 1] !== this.last[b]) this.put(u, act, s.pose, i); this.was[b] = +act; this.last[b] = s.pose[i + 1];
    } this.stat.push(s.act.length, s.nAlive, s.fineKg, this.faded, stand);
  }
  /** 和 state.ts 的 makeCollider 同一套尺寸：碎块缩到真实体积，整件缩 12 毫米 */
  private shapes(b: number, u: number) {
    const s = this.sim.s, from = this.shapeI.n / I_SHAPE; let n = 0; const shot = s.shot.get(b); if (shot) { this.shapeI.push(2, -1, -1); this.shapeF.push(0, 0, 0, 0, 0, 0, 1, shot.radius, shot.radius, shot.radius, s.bmass[b]); n = 1; }
    for (const p of s.parts[b]) { if (!s.single[b] && s.bst[b] === ACTIVE && !s.col[p]) continue; const c = s.parent[p] >= 0, h = [0, 1, 2].map(k => { const v = s.half[p * 3 + k]; return Math.max(0.015, Math.min(v * (c ? s.shr[p] : 1), v - (c ? 0 : 0.012))); }); this.shapeI.push(s.shape[p] === 1 && s.hull[p] ? 1 : 0, p, this.group(p, b)); if (s.single[b]) this.shapeF.push(0, 0, 0, 0, 0, 0, 1); else this.shapeF.push(...s.loc.subarray(p * 7, p * 7 + 7)); this.shapeF.push(...h, s.mass[p]); n++; }
    this.epoch.push(u, this.f, from, n); this.body.a[u * F_BODY + 2] = s.bmass[b]; this.body.a[u * F_BODY + 3] = s.pmass[b]; this.body.a[u * F_BODY + 5] = s.rad[b];
  }
  private group(p: number, o: number): number { return (this.sim.s as unknown as { group(p: number, o: number): number }).group(p, o); }
}
/** 有向盒的世界包围半边长 */ export const ext = obbExt;
