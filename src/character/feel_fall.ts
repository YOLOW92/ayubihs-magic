// 掀翻：真弹道飞出去，片段给姿势，身体最低点碰到地才算落地；落地后滑、滚、按胸口朝向选起身动作。随时能打断。
import type * as THREE from 'three';
import { planted, take, wayAt, type Body, type Kit, type Out, type Sense, type Take } from './act';
import type { Mini } from './feel_rig';
import type { Ground } from './legs';
import { clamp, damp, hash, smooth, wrap, type F32 } from './qmath';
export const CLIPS = ['f_airB', 'f_airF', 'f_rollB', 'f_rollF', 'f_upB', 'f_upF', 'f_upS'];
/** on：0 没事 1 在天上 2 着地（滑、躺） 3 滚 4 起身。clip 是 CLIPS 的下标；t 段内秒；H 胯的世界高度；hd 片段坐标系的朝向，he 开头和原朝向的差；v0 着地时的水平速度 */
const F = ['on', 'clip', 't', 'H', 'vH', 'hd', 'he', 'age', 'v0', 'mir', 'rate', 'low'] as const;
const GR = 13;
export class Fall {
  on = 0; clip = 0; t = 0; H = 0; vH = 0; hd = 0; he = 0; age = 0; v0 = 0; mir = 0; rate = 1; low = 9;
  private g: Ground = { y: 0, sx: 0, sz: 0 }; private w: F32 = new Float32Array(6); private d: THREE.Vector3; private seed = 0;
  constructor(private kit: Kit, private m: Mini, V: new () => THREE.Vector3) { this.d = new V(); }
  get c() { return this.kit.rig.clips[CLIPS[this.clip]] as Take; }
  save(o: F32, i: number) { F.forEach((k, n) => { o[i + n] = this[k]; }); }
  load(o: F32, i: number) { F.forEach((k, n) => { this[k] = o[i + n]; }); }
  reset() { this.on = 0; this.low = 9; }
  /** (x,z) 单位方向，dv 速度变化（米/秒） */
  start(b: Body, x: number, z: number, dv: number) {
    const my = Math.atan2(x, z), back = Math.abs(wrap(my - b.heading)) > 1.571, v = Math.min(dv * .8, 6.4); this.hd = back ? wrap(my + Math.PI) : my; this.he = wrap(b.heading - this.hd); this.on = 1; this.clip = back ? 0 : 1; this.t = 0; this.age = 0; this.mir = hash(b.pos.x * 7.3 + b.pos.z * 3.1) > .5 ? 1 : 0; this.rate = 1; this.seed = hash(b.pos.x * 1.7 + b.pos.z * 5.3);
    this.H = b.pos.y + .93; this.vH = clamp(1.7 + .30 * dv, 2.4, 4.8) + Math.max(0, b.vel.y) * .4; b.vel.x = b.vel.x * .3 + x * v; b.vel.z = b.vel.z * .3 + z * v; b.vel.y = 0; b.grounded = false; b.hovering = false; b.launch = -1; this.low = 9; this.kit.cut(back ? .09 : .12);
  }
  private go(on: number, clip: number, t: number, cut: number) { this.on = on; this.clip = clip; this.t = t; this.age = 0; this.rate = 1; this.kit.cut(cut); }
  private release(b: Body, cut: number, ground: boolean) { this.on = 0; b.grounded = ground; b.vel.y = 0; b.airT = 0; b.landT = 9; b.landV = 0; this.kit.cut(cut); }
  /** 水平走 (dx,dz)，竖直走 dy，撞墙就丢掉那部分速度 */
  private slide(b: Body, dx: number, dy: number, dz: number, dt: number) { const { pos, vel } = b, x = pos.x, z = pos.z; this.d.set(dx, dy, dz); const r = this.kit.ctx.destruction.moveCapsule(pos, this.d, .30, 1.2); if (dt > 0) { const ax = (pos.x - x) / dt, az = (pos.z - z) / dt, a = Math.hypot(ax, az), v = Math.hypot(vel.x, vel.z); if (v > .4 && a < v * .7) { vel.x = damp(vel.x, ax, 14, dt); vel.z = damp(vel.z, az, 14, dt); } } return r.grounded; }
  /** 每小步一次；返回 true = 身体还归这里 */
  drive(dt: number, s: Sense, b: Body): boolean {
    if (!this.on) return false; const c = this.c, key = s.wx !== 0 || s.wz !== 0, act = key || s.jump, v = Math.hypot(b.vel.x, b.vel.z); this.age += dt; s.ground(b.pos.x, b.pos.z, this.g);
    if (this.on === 1) {
      if (s.hoverKey && this.age > .1) { this.release(b, .14, false); b.vel.y = Math.max(this.vH, 0); return false; } // 悬停直接救起
      this.vH = Math.max(this.vH - GR * dt, -22); this.H += this.vH * dt; const h = s.ray(b.pos.x, b.pos.y + .4, b.pos.z, 0, -1, 0, 12), gy = h < 0 ? b.pos.y - 6 : b.pos.y + .4 - h, T = (this.vH + Math.sqrt(Math.max(0, this.vH * this.vH + 2 * GR * (this.H - gy - .24)))) / GR, hit = c.at.hit; this.t = Math.min(this.t + dt * clamp((hit - this.t) / Math.max(T, .03), .12, 1.5), hit);
      const y = b.pos.y; this.slide(b, b.vel.x * dt, this.H - .93 - b.pos.y, b.vel.z * dt, dt); b.vel.y = (b.pos.y - y) / Math.max(dt, 1e-4); b.airT += dt; b.grounded = false; if (b.pos.y < -30) this.reset(); return true;
    }
    b.vel.y = 0;
    if (this.on === 2) { // 落地：先滑，姿势顺着片段收住
      const dec = 6.5 * dt, k = v > dec ? 1 - dec / v : 0; b.vel.x *= k; b.vel.z *= k; this.t = Math.min(this.t + dt, c.dur); this.vH = Math.max(this.vH - GR * dt, -9); this.H += this.vH * dt; this.slide(b, b.vel.x * dt, -3 * dt, b.vel.z * dt, dt);
      const back = this.clip === 0; if ((act && this.age > .05) || (this.v0 > 4.9 && this.age > .06)) { this.roll(b, back); return true; }
      if (v < .5 && this.age > .5 + .5 * this.seed) this.rise(b); return true;
    }
    if (this.on === 3) { // 滚：速度跟片段的行进走，方向可以用方向键带
      const at = c.at.up, w = this.w; if (key) { const e = wrap(Math.atan2(s.wx, s.wz) + (this.clip === 2 ? Math.PI : 0) - this.hd); this.hd = wrap(this.hd + clamp(e, -4.5 * dt, 4.5 * dt)); }
      wayAt(c, this.t, w, 0); this.t = Math.min(this.t + dt * this.rate, c.dur); wayAt(c, this.t, w, 3); const h = this.hd, x = this.mir ? w[0] - w[3] : w[3] - w[0], z = w[5 - 1] - w[1], dx = x * Math.cos(h) + z * Math.sin(h), dz = -x * Math.sin(h) + z * Math.cos(h); if (dt > 0) { b.vel.x = dx / dt; b.vel.z = dz / dt; } this.slide(b, dx, -3 * dt, dz, dt); this.rate = damp(this.rate, act ? 1.45 : 1.05, 6, dt);
      if (this.t >= at) { b.grounded = true; if (act || s.busy > .3) { if (key) { const u = this.clip === 2 ? 1.6 : 3.2; b.vel.x = s.wx * u; b.vel.z = s.wz * u; } this.turnOut(b); this.release(b, .10, true); return false; } if (this.t >= c.dur - .02) { this.turnOut(b); this.release(b, .16, true); return false; } } return true;
    }
    // 起身：没人催就慢慢来，按着键就快
    this.rate = damp(this.rate, act || s.busy > .3 ? 2.35 : 1.12, 9, dt); const w = this.w; wayAt(c, this.t, w, 0); this.t = Math.min(this.t + dt * this.rate, c.dur); wayAt(c, this.t, w, 3); { const h = this.hd, x = this.mir ? w[0] - w[3] : w[3] - w[0], z = w[4] - w[1], dx = x * Math.cos(h) + z * Math.sin(h), dz = -x * Math.sin(h) + z * Math.cos(h); if (dt > 0) { b.vel.x = dx / dt; b.vel.z = dz / dt; } this.slide(b, dx, -3 * dt, dz, dt); }
    if (this.t > c.at.up * .55) b.grounded = true; if (this.t >= c.dur - .02 || (act && this.t >= c.at.up * .92)) { this.turnOut(b); this.release(b, act ? .10 : .18, true); return false; } return true;
  }
  private turnOut(b: Body) { wayAt(this.c, this.t, this.w); b.heading = wrap(this.hd + (this.mir ? -this.w[2] : this.w[2])); }
  private roll(b: Body, back: boolean) { if (back) { this.go(3, 2, .30, .10); } else { this.go(3, 3, .30, .11); } this.rate = 1.25; void b; }
  /** 按胸口朝向选起身：仰面、趴着、侧躺，身子的朝向接上 */
  private rise(b: Body) { const m = this.m, up = m.chestUp(), ax = m.axis(), r = m.rightUp(); const k = up < -.35 ? 5 : up > .2 ? 4 : 6; this.mir = k === 6 ? (r > 0 ? 0 : 1) : 0; this.go(4, k, 0, .20); this.hd = ax; this.he = 0; this.rate = .6; void b; }
  /** 写出整个姿势（连高度），顺便判落地 */
  pose(dt: number, s: Sense, b: Body, o: Out) {
    const { m } = this, c = this.c, p = o.p, w = this.w, g = this.g; take(this.kit.rig, c, this.t, p); if (this.mir) m.mirror(p); wayAt(c, this.t, w); const yaw = this.mir ? -w[2] : w[2], air = this.on === 1; b.heading = wrap(this.hd + yaw + (air || this.on === 2 ? this.he * (1 - smooth(0, .26, air ? this.age : 9)) : 0)); s.ground(b.pos.x, b.pos.z, g); const g0 = clamp(g.y - b.pos.y, -.5, .5), sh = Math.sin(b.heading), ch = Math.cos(b.heading), lie = this.on < 3 ? 1 : this.on === 3 ? 1 - smooth(c.at.up - .3, c.at.up, this.t) : 1 - smooth(c.at.up * .5, c.at.up * .85, this.t);
    if (!air) { m.turn(p, 0, 1, 0, 0, -(g.sx * sh + g.sz * ch) * .9 * lie); m.turn(p, 0, 0, 0, 1, -(g.sz * sh - g.sx * ch) * .9 * lie); }
    if (this.on < 3) p[1] = this.H - b.pos.y; else p[1] += g0; m.fk(p, b.heading); const low = this.low = m.low(g0, g.sx, g.sz);
    if (this.on < 3) { if (low < 0) { const up = Math.min(-low, .5); p[1] += up; this.H += up; for (let i = 1; i < 66; i += 3) m.P[i] += up; if (air) this.land(s, b); else if (this.vH < 0) this.vH = this.vH < -2.4 ? -this.vH * .16 : 0; } } else if (low < 0) p[1] -= low * lie;
    const foot = this.on === 4 ? this.t > c.at.up * .5 : this.on === 3 && this.t > c.at.up - .12; o.foot = foot && b.grounded ? 2 : 3; if (this.mir) { o.plant[0] = planted(c, 1, this.t); o.plant[1] = planted(c, 0, this.t); } else { o.plant[0] = planted(c, 0, this.t); o.plant[1] = planted(c, 1, this.t); } o.resid = 0; o.warp = 1; o.lookYaw = b.heading; o.lookPitch = 0; o.lookW = Math.max(lie, this.on === 4 ? 1 - smooth(c.at.up, c.dur, this.t) : 0); void dt;
  }
  private land(s: Sense, b: Body) { this.v0 = Math.hypot(b.vel.x, b.vel.z); this.on = 2; this.age = 0; this.he = 0; const v = -this.vH; this.vH = v > 2.4 ? v * .14 : 0; s.step(b.pos.x, b.pos.z, 1.3); s.splash(.45 + Math.min(.5, v * .05)); s.punch(-Math.min(.8, .25 + v * .06)); }
}
