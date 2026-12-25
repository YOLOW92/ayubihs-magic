// 踉跄：人被推得站不住，脚往“快要倒过去的地方”跨。步数、步幅、快慢全由剩余速度算；上身用动捕的护头。
import type * as THREE from 'three';
import { BI, type Body, type Kit, type Out, type Sense } from './act';
import type { Mini } from './feel_rig';
import { clamp, damp, smooth, type F32 } from './qmath';
const S = ['on', 't', 'hd', 'dx', 'dz', 'k', 'x0', 'z0', 'x1', 'z1', 'go', 'st'] as const;
export class Stagger {
  /** on：1 正面来（往后退） 2 右侧来 3 左侧来 4 背后来（往前抢）。dx dz 被推的方向；k 强度 0..1；x0.. 双脚（脚踝）世界位置，st 正在迈的那一步的进度，go 迈哪只（0 左 1 右，-1 都踩着） */
  on = 0; t = 0; hd = 0; dx = 0; dz = 0; k = 0; x0 = 0; z0 = 0; x1 = 0; z1 = 0; go = -1; st = 0; private fx = 0; private fz = 0; private last = -1; private d: THREE.Vector3; private T = .24;
  constructor(private kit: Kit, private m: Mini, V: new () => THREE.Vector3) { this.d = new V(); }
  save(o: F32, i: number) { S.forEach((k, n) => { o[i + n] = this[k]; }); }
  load(o: F32, i: number) { S.forEach((k, n) => { this[k] = o[i + n]; }); this.go = -1; }
  reset() { this.on = 0; }
  start(b: Body, x: number, z: number, dv: number, rel: number) {
    const R = this.kit.rig, l = R.id.footL * 3, r = R.id.footR * 3, again = this.on > 0; this.on = Math.abs(rel) < .8 ? 1 : Math.abs(rel) > 2.35 ? 4 : rel < 0 ? 2 : 3; this.k = clamp(dv / 5.5, .25, 1); this.t = again ? Math.min(this.t, .12) : 0; this.dx = x; this.dz = z; if (!again) { this.hd = b.heading; this.x0 = b.pos.x + R.P[l]; this.z0 = b.pos.z + R.P[l + 2]; this.x1 = b.pos.x + R.P[r]; this.z1 = b.pos.z + R.P[r + 2]; this.go = -1; this.last = -1; }
    const v = Math.min(.9 + dv * .52, 3.5); b.vel.x = b.vel.x * .4 + x * v; b.vel.z = b.vel.z * .4 + z * v; this.kit.cut(.06);
  }
  private want(i: number, b: Body, o: F32) { const s = i ? -1 : 1, c = Math.cos(this.hd), n = Math.sin(this.hd), v = Math.hypot(b.vel.x, b.vel.z), L = Math.min(.21, .46 / Math.max(v, .01)) * Math.min(1, v / .6), w = .115 + .05 * this.k; o[0] = b.pos.x + c * s * w + b.vel.x * L; o[1] = b.pos.z - n * s * w + b.vel.z * L; } // 落点 = 胯的正下方 + 速度 × 倒立摆的时间常数
  private q = new Float32Array(4);
  drive(dt: number, s: Sense, b: Body): boolean {
    if (!this.on) return false; const key = s.wx !== 0 || s.wz !== 0; this.t += dt; if (s.jump || s.hoverKey || s.plant || (key && this.t > .25)) { this.on = 0; this.kit.cut(.08); return false; }
    const v = Math.hypot(b.vel.x, b.vel.z), ex = s.wx * 1.4 - b.vel.x, ez = s.wz * 1.4 - b.vel.z, e = Math.hypot(ex, ez) || 1, dv = Math.min(e, (key ? 9 : this.go >= 0 ? 4.6 : 7.5) * dt); b.vel.x += ex / e * dv; b.vel.z += ez / e * dv; // 脚踩着时刹得住，迈在半空时刹得慢
    const { pos, vel } = b, x = pos.x, y = pos.y, z = pos.z; this.d.set(vel.x * dt, -2.5 * dt, vel.z * dt); const r = this.kit.ctx.destruction.moveCapsule(pos, this.d, .30, 1.70); if (dt > 0) { const ax = (pos.x - x) / dt, az = (pos.z - z) / dt; if (v > .3 && Math.hypot(ax, az) < v * .6) { vel.x = damp(vel.x, ax, 12, dt); vel.z = damp(vel.z, az, 12, dt); } } void y;
    if (!r.grounded) { const h = s.ray(pos.x, pos.y + .3, pos.z, 0, -1, 0, .75); if (h >= 0 && s.rayN[1] > .5) pos.y += .3 - h; else { this.on = 0; b.grounded = false; b.airT = 0; b.vel.y = 0; this.kit.cut(.1); return false; } } b.grounded = true; vel.y = 0; b.airT = 0;
    // 脚
    const q = this.q; if (this.go >= 0) { const i = this.go; this.st = Math.min(1, this.st + dt / this.T); this.want(i, b, q); const u = smooth(.06, .94, this.st), X = this.fx + (q[0] - this.fx) * u, Z = this.fz + (q[1] - this.fz) * u; if (i) { this.x1 = X; this.z1 = Z; } else { this.x0 = X; this.z0 = Z; } if (this.st >= 1) { this.last = i; this.go = -1; s.step(X, Z, .45 + .5 * this.k); } }
    if (this.go < 0) { this.want(0, b, q); const e0 = Math.hypot(q[0] - this.x0, q[1] - this.z0) * (this.last === 0 ? .55 : 1); this.want(1, b, q); const e1 = Math.hypot(q[0] - this.x1, q[1] - this.z1) * (this.last === 1 ? .55 : 1), i = e0 > e1 ? 0 : 1, m = Math.max(e0, e1); if (m > (v > .5 ? .13 : .10)) { this.go = i; this.st = 0; this.fx = i ? this.x1 : this.x0; this.fz = i ? this.z1 : this.z0; this.T = clamp(.29 - .04 * v, .15, .29); } else if (v < .22 && this.t > .5 + .45 * this.k) { this.on = 0; this.kit.cut(.17); return false; } }
    return true;
  }
  /** 腿和胯：垫在施法下面 */
  under(o: Out, b: Body) {
    const p = o.p, m = this.m, e = this.env(), v = Math.hypot(b.vel.x, b.vel.z), h = b.heading = this.hd, sh = Math.sin(h), ch = Math.cos(h), fw = this.dx * sh + this.dz * ch, rt = -this.dx * ch + this.dz * sh, load = this.go < 0 ? 0 : this.go ? 1 : -1; /* 重心移到踩着的那只脚上 */
    p[0] = load * .035 * Math.sin(this.st * Math.PI); p[2] = 0; p[1] -= .035 + .095 * this.k * e + .02 * v; const kick = this.k * Math.exp(-this.t * 5) * Math.min(1, this.t * 18); m.turn(p, 0, 1, 0, 0, fw * (.10 * kick + .035 * v)); m.turn(p, 0, 0, 0, 1, rt * (.10 * kick + .035 * v)); m.fk(p, h); const st = Math.sin(this.st * Math.PI) * (.05 + .035 * v);
    for (let i = 0; i < 2; i++) { const f = i ? BI.footR : BI.footL, a = i ? BI.thighR : BI.thighL, up = this.go === i ? st : 0; if (up > .01) m.turn(p, f, 1, 0, 0, up * 2.2); m.reach(p, a, (i ? this.x1 : this.x0) - b.pos.x, .0966 + up, (i ? this.z1 : this.z0) - b.pos.z, sh, 0, ch); o.plant[i] = this.go === i ? 0 : 1; }
    o.foot = 2; o.resid = 0; o.warp = 1; o.lean += fw * .42 * kick; o.side += rt * .36 * kick; o.twist += (this.on === 2 ? -1 : this.on === 3 ? 1 : 0) * .3 * e * this.k;
  }
  /** 0..1：护头还剩多少（起手的快慢交给惯性过渡） */
  env() { return this.t < 1e-4 ? 0 : (1 - smooth(.55 + .35 * this.k, 1.0 + .5 * this.k, this.t)); }
}
