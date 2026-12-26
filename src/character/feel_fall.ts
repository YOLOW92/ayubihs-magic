// 掀翻：真弹道飞出去，片段给姿势，身体最低点碰到地才算落地；落地后滑、滚、按胸口朝向选起身动作。随时能打断。
import type * as THREE from 'three';
import { BI, Inert, planted, take, wayAt, type Body, type Kit, type Out, type Sense, type Take } from './act';
import type { Mini } from './feel_rig';
import type { Ground } from './legs';
import { Wall } from './feel_wall';
import { clamp, damp, hash, noise1, smooth, wrap, type F32 } from './qmath';
export const CLIPS = ['f_airB', 'f_airF', 'f_rollB', 'f_rollF', 'f_upB', 'f_upF', 'f_upS'];
/** on：0 没事 1 在天上 2 着地（滑、躺） 3 滚 4 起身。clip 是 CLIPS 的下标；t 段内秒；H 胯的世界高度；hd 片段坐标系的朝向，he 画面朝向比它多转的角（换片段时补上，再慢慢还掉，身体在世界里不动）；v0 着地时的水平速度 */
const F = ['t', 'H', 'vH', 'hd', 'he', 'age', 'v0', 'rate', 'sx', 'sz', 'lift'] as const; // 加上打包的 on、clip、mir 正好 12 个
const GR = 14;
/** 前扑的人想接着滚：半空里收成鱼跃的样子，手先撑地。这是 f_rollF 里双手刚按到地的那一刻（胯高 0.83 米，头朝下 50 度） */
const DIVE = .29;
/** 新主角摔出去时每条腿往里收多少弧度 */
const LEGS_IN = .30;
export class Fall {
  on = 0; clip = 0; t = 0; H = 0; vH = 0; hd = 0; he = 0; age = 0; v0 = 0; mir = 0; rate = 1; low = 9;
  private g: Ground = { y: 0, sx: 0, sz: 0 }; private g2: Ground = { y: 0, sx: 0, sz: 0 }; private w: F32 = new Float32Array(6); private d: THREE.Vector3; /** 躺多久才起，随落点变 */ seed = 0; private B!: Body; private keep = true; lift = 0; /** 躺下时还剩的滑行速度 */ sx = 0; sz = 0; /** 自己换片段用自己的过渡：过渡完了再压到地面上，不然滚的时候头和手会陷进地里 */ private inert = new Inert(); private wall: Wall; /** 贴着肚皮滑的时候慢慢打横的转速 */ private get spin() { return (this.seed * 7.3 % 1 - .5) * 2.4; }
  constructor(private kit: Kit, private m: Mini, V: new () => THREE.Vector3) { this.d = new V(); this.wall = new Wall(m); }
  get c() { return this.kit.rig.clips[CLIPS[this.clip]] as Take; }
  save(o: F32, i: number) { o[i] = this.on * 100 + this.clip * 10 + this.mir; F.forEach((k, n) => { o[i + 1 + n] = this[k]; }); }
  load(o: F32, i: number) { const c = o[i]; this.on = Math.floor(c / 100); this.clip = Math.floor(c / 10) % 10; this.mir = c % 10; F.forEach((k, n) => { this[k] = o[i + 1 + n]; }); this.keep = true; this.inert.reset(); this.wall.reset(); }
  reset() { this.on = 0; this.low = 9; this.inert.reset(); this.wall.reset(); }
  /** (x,z) 单位方向，dv 速度变化（米/秒） */
  start(b: Body, x: number, z: number, dv: number) {
    const my = Math.atan2(x, z), back = Math.abs(wrap(my - b.heading)) > 1.571, v = Math.min(dv * .8, 6.4); this.hd = back ? wrap(my + Math.PI) : my; this.he = wrap(b.heading - this.hd); this.on = 1; this.clip = back ? 0 : 1; this.t = 0; this.age = 0; this.mir = hash(b.pos.x * 7.3 + b.pos.z * 3.1) > .5 ? 1 : 0; this.rate = 1; this.seed = hash(b.pos.x * 1.7 + b.pos.z * 5.3);
    this.H = b.pos.y + .93; this.vH = clamp(1.6 + .28 * dv, 2.4, 4.4) + Math.max(0, b.vel.y) * .4; b.vel.x = b.vel.x * .3 + x * v; b.vel.z = b.vel.z * .3 + z * v; b.vel.y = 0; b.grounded = false; b.hovering = false; b.launch = -1; this.low = 9; this.lift = 0; this.inert.reset(); this.wall.reset(); this.sx = this.sz = this.bx = this.bz = 0; this.kit.cut(back ? .09 : .12);
  }
  private go(on: number, clip: number, t: number, cut: number) { this.on = on; this.clip = clip; this.t = t; this.age = 0; this.rate = 1; this.keep = on !== 4; this.inert.cut(cut); }
  private release(b: Body, cut: number, ground: boolean) { this.on = 0; b.grounded = ground; b.vel.y = 0; b.airT = 0; b.landT = 9; b.landV = 0; this.kit.cut(cut); }
  /** 水平走 (dx,dz)，竖直走 dy，撞墙就丢掉那部分速度 */
  private slide(b: Body, dx: number, dy: number, dz: number, dt: number) { const { pos, vel } = b, x = pos.x, z = pos.z; this.d.set(dx, dy, dz); const r = this.kit.ctx.destruction.moveCapsule(pos, this.d, .30, 1.2); if (dt > 0) { const ax = (pos.x - x) / dt, az = (pos.z - z) / dt, a = Math.hypot(ax, az), v = Math.hypot(vel.x, vel.z); if (v > .4 && a < v * .7) { vel.x = damp(vel.x, ax, 14, dt); vel.z = damp(vel.z, az, 14, dt); } } return r.grounded; }
  /** 每小步一次；返回 true = 身体还归这里 */
  drive(dt: number, s: Sense, b: Body): boolean {
    if (!this.on) return false; this.B = b; const c = this.c, key = s.wx !== 0 || s.wz !== 0, act = key || s.jump, v = Math.hypot(b.vel.x, b.vel.z); this.age += dt; s.ground(b.pos.x, b.pos.z, this.g);
    if (this.on === 1) {
      if (s.hoverKey && this.age > .1) { this.release(b, .14, false); b.vel.y = Math.max(this.vH, 0); return false; } // 悬停直接救起
      this.side(dt, 4); const gr = key || s.jump ? GR * 1.3 : GR; /* 想起来的人会缩身早点着地 */ this.vH = Math.max(this.vH - gr * dt, -22); this.H += this.vH * dt; const h = s.ray(b.pos.x, b.pos.y + .4, b.pos.z, 0, -1, 0, 12), gy = h < 0 ? b.pos.y - 6 : b.pos.y + .4 - h, dv = this.clip === 3, T = (this.vH + Math.sqrt(Math.max(0, this.vH * this.vH + 2 * gr * (this.H - gy - (dv ? .83 : .24))))) / gr, hit = dv ? DIVE : c.at.hit; this.t = Math.min(this.t + dt * clamp((hit - this.t) / Math.max(T, .03), .12, 1.5), hit);
      if (this.clip === 1 && this.age > .07 && (key || (this.seed > .55 && !this.kit.rig.gal)) && v > 2.6) { const u = this.vH * this.vH + 2 * gr * (this.H - gy - .83), Q = u > 0 ? (this.vH + Math.sqrt(u)) / gr : 0; if (Q > .09 && Q < .33) this.dive(b); } // 来得及就收成鱼跃
      const y = b.pos.y; this.slide(b, b.vel.x * dt, this.H - .93 - b.pos.y, b.vel.z * dt, dt); b.vel.y = (b.pos.y - y) / Math.max(dt, 1e-4); b.airT += dt; b.grounded = false; if (b.pos.y < -30) this.reset(); return true;
    }
    this.side(dt, v);
    if (s.hoverKey && this.age > .08 && b.energy > .3) { this.release(b, .16, false); b.vel.y = 6.5; s.splash(.7); return false; } // 躺着、滚着按 E：直接把自己托起来
    b.vel.y = 0;
    if (this.on === 2) { // 落地：先滑，姿势顺着片段收住
      const dec = 6.5 * dt, k = v > dec ? 1 - dec / v : 0; b.vel.x *= k; b.vel.z *= k; this.t = Math.min(this.t + dt, c.dur); this.vH = Math.max(this.vH - GR * dt, -9); this.H += this.vH * dt; this.slide(b, b.vel.x * dt, -3 * dt, b.vel.z * dt, dt);
      if (this.clip === 0) { if (this.age > .05 && (act || this.v0 > 4.9) && !this.kit.rig.gal) this.roll(b); else if (this.kit.rig.gal ? (act && this.age > .05) || (v < 2.2 && this.age > .26) : this.age > .26) this.rise(act); return true; } // 腿落下来躺平，缓一口气再起
      this.hd = wrap(this.hd + this.spin * Math.min(1, v / 4) * dt); if ((act && this.age > .05) || (v < 1.5 && this.age > .22)) this.rise(act); return true; // 趴着着地：贴着湿地往前滑，滑慢了再撑起来；没有东西能把趴着的人弹成倒立
    }
    if (this.on === 3) { // 滚：速度跟片段的行进走，方向可以用方向键带
      const at = act || s.busy > .3 ? (this.clip === 2 ? 1.04 : 1.24) : c.at.up /* 有人催就不等站直，半蹲着直接蹬出去 */, w = this.w; if (key) { const e = wrap(Math.atan2(s.wx, s.wz) + (this.clip === 2 ? Math.PI : 0) - this.hd); this.hd = wrap(this.hd + clamp(e, -4.5 * dt, 4.5 * dt)); }
      wayAt(c, this.t, w, 0); this.t = Math.min(this.t + dt * this.rate, c.dur); wayAt(c, this.t, w, 3); const h = this.hd, x = this.mir ? w[0] - w[3] : w[3] - w[0], z = w[5 - 1] - w[1], q = Math.hypot(this.sx, this.sz), k = q > 8 * dt ? 1 - 8 * dt / q : 0; this.sx *= k; this.sz *= k; /* 落地时比滚得快，多出来的那点速度贴着地滑掉 */ const dx = x * Math.cos(h) + z * Math.sin(h) + this.sx * dt, dz = -x * Math.sin(h) + z * Math.cos(h) + this.sz * dt; if (dt > 0) { b.vel.x = dx / dt; b.vel.z = dz / dt; } this.slide(b, dx, -3 * dt, dz, dt); this.rate = damp(this.rate, act ? 2.35 : 1.05, 14, dt);
      if (this.t >= at) { b.grounded = true; if (act || s.busy > .3) { if (key) { const u = clamp(b.vel.x * s.wx + b.vel.z * s.wz + .9, 1.2, 3.4); b.vel.x = s.wx * u; b.vel.z = s.wz * u; } this.turnOut(b); this.release(b, .13, true); return false; } if (this.t >= c.dur - .02) { this.turnOut(b); this.release(b, .16, true); return false; } } return true;
    }
    // 起身：先躺着缓一口气（还在滑就接着滑），没人催就慢慢来，按着键就快
    const push = act || s.busy > .3; this.rate = damp(this.rate, push ? (this.clip === 5 ? 2.9 : 2.35) : this.age < .25 + .4 * this.seed ? .22 : 1.15, push ? 14 : 5, dt); { const dec = 6.5 * dt, k = v > dec ? 1 - dec / v : 0, w = this.w; this.sx *= k; this.sz *= k; wayAt(c, this.t, w, 0); this.t = Math.min(this.t + dt * this.rate, c.dur); wayAt(c, this.t, w, 3); const h = this.hd, x = this.mir ? w[0] - w[3] : w[3] - w[0], z = w[4] - w[1], dx = x * Math.cos(h) + z * Math.sin(h) + this.sx * dt, dz = -x * Math.sin(h) + z * Math.cos(h) + this.sz * dt; if (dt > 0) { b.vel.x = dx / dt; b.vel.z = dz / dt; } this.slide(b, dx, -3 * dt, dz, dt); }
    if (this.clip !== 3 && this.kit.rig.gal && this.t >= (this.clip === 4 ? 1.42 : 1.1)) { this.knee(); return true; }
    if (this.t > c.at.up * .55) b.grounded = true; if (this.t >= c.dur - .02 || (act && this.t >= c.at.up * .92)) { this.turnOut(b); this.release(b, act ? .10 : .18, true); return false; } return true;
  }
  /** 新主角往前扑出去时在空中、贴地滑的时候打横：落地是侧着身子，不会脚正冲着镜头趴在那儿 */
  private side(dt: number, v: number) { if (this.kit.rig.gal && this.clip === 1 && this.on < 3) this.hd = wrap(this.hd + (this.seed > .5 ? 1 : -1) * 1.7 * Math.min(1, v / 3) * dt); }
  private turnOut(b: Body) { void b; } // pose 里已经是真朝向
  /** 新主角穿裙子，不用头朝下的后滚和臀部先撅起来的撑地：仰面的先坐起来，趴着、侧着的先撑成侧坐，再收膝成单膝跪（f_rollF 的后半段），上身先立起来再站，胯一路比肩低。up 是正从哪段换过来：在两段里胯高、上身角度最接近的时刻换，后面的数是两段朝向差多少 */
  private knee() { const sit = this.clip === 4, m = this.mir ? -1 : 1; this.go(4, 3, .97, sit ? .32 : .26); this.hd = wrap(this.hd + (sit ? 2.91 : -1.59 * m)); if (sit) this.mir = 1; this.age = 9; this.sx = this.sz = 0; }
  private roll(b: Body) { const c = this.kit.rig.clips.f_rollB as Take, y = this.H - b.pos.y; let t = .16; while (t < .34 && c.root[Math.round(t / c.dur * (c.n - 1)) * 3 + 1] < y + .02) t += .033; this.go(3, 2, t, .08); /* 从胯现在的高度接进去，不会凭空往上弹 */ this.rate = 1.12; this.path(b, Math.PI); }
  /** 开始滚：滚的行进方向对着现在的速度，多出来的速度留给 sx sz */
  private path(b: Body, flip: number) { const w = this.w, c = this.c, s = this.mir ? -1 : 1, v = Math.hypot(b.vel.x, b.vel.z); if (flip) { this.sx = this.sz = 0; } wayAt(c, this.t, w, 0); wayAt(c, this.t + .05, w, 3); const x = (w[3] - w[0]) * s, z = w[4] - w[1], u = Math.hypot(x, z) / .05 * this.rate; if (v > .5) { const k = Math.max(0, 1 - u / v); this.sx = b.vel.x * k; this.sz = b.vel.z * k; } }
  /** 滚的那条线整体偏出去多少（斜着滚过一侧肩膀） */
  private bend(from: number) { const w = this.w, c = this.kit.rig.clips.f_rollF as Take; wayAt(c, from, w, 0); wayAt(c, 1.0, w, 3); return Math.atan2((w[3] - w[0]) * (this.mir ? -1 : 1), w[4] - w[1]); }
  /** 半空里从“被掀出去”收成鱼跃：低头、伸手去够地，斜着一侧肩膀进 */
  private dive(b: Body) { const d = Math.atan2(b.vel.x, b.vel.z); this.clip = 3; this.t = .18; this.age = 0; this.hd = wrap(d - this.bend(DIVE)); this.he = wrap(b.heading - this.hd); this.inert.cut(.075); }
  /** 按胸口朝向选起身：仰面、趴着、侧躺，身子的朝向接上 */
  private rise(act = false) { const b = this.B; const m = this.m, up = m.chestUp(), ax = m.axis(), r = m.rightUp(); const g = this.kit.rig.gal, k = g ? (up > .2 ? 4 : 6) : up < -.35 ? 5 : up > .2 ? 4 : 6; this.mir = k === 6 ? (r > 0 ? 0 : 1) : 0; this.go(4, k, 0, g && up < -.2 ? .26 : g && act ? .18 : .13); this.hd = ax; this.keep = false; this.rate = act ? 1.6 : .06; if (act && k === 5) this.t = .16; if (g && act) this.t = k === 4 ? .55 : .62; this.sx = b.vel.x; this.sz = b.vel.z; }
  /** 写出整个姿势（连高度），顺便判落地 */
  pose(dt: number, s: Sense, b: Body, o: Out) {
    const { m } = this, c = this.c, p = o.p, w = this.w, g = this.g; take(this.kit.rig, c, this.t, p); if (this.mir) m.mirror(p); wayAt(c, this.t, w); const yaw = this.mir ? -w[2] : w[2], air = this.on === 1; if (air) b.heading = wrap(this.hd + yaw + this.he * (1 - smooth(0, .26, this.age))); // 腾空时真的在转身
    else { if (!this.keep) this.he = wrap(b.heading - this.hd - yaw); else this.he = damp(this.he, 0, 5, dt); this.keep = true; b.heading = wrap(this.hd + yaw + this.he); m.spin(p, -this.he); } // 着地后身体在世界里不许转：朝向和胯互相抵消
    s.ground(b.pos.x, b.pos.z, g); if (!air) this.bridge(s, b, dt); const g0 = clamp(g.y - b.pos.y, -.5, .5), sh = Math.sin(b.heading), ch = Math.cos(b.heading), lie = this.on < 3 ? 1 : this.on === 3 ? 1 - smooth(c.at.up - .3, c.at.up, this.t) : 1 - smooth(c.at.up * .5, c.at.up * .85, this.t);
    if (!air) { m.turn(p, 0, 1, 0, 0, -(g.sx * sh + g.sz * ch) * .9 * lie); m.turn(p, 0, 0, 0, 1, -(g.sz * sh - g.sx * ch) * .9 * lie); }
    if (this.on === 2 && this.clip === 1) { const v = Math.hypot(b.vel.x, b.vel.z), q = smooth(0, .15, this.age) * smooth(.3, 3.5, v), a = s.clock, n = noise1(a * 5.1, 91), n2 = noise1(a * 3.7, 92); m.turn(p, BI.spine2, 0, 1, 0, q * .05 * n); m.turn(p, BI.chest, 0, 0, 1, q * .06 * n2); m.turn(p, BI.neck, 1, 0, 0, -q * .14); m.turn(p, BI.head, 1, 0, 0, -q * (.16 + .05 * noise1(a * 8.3, 93))); m.turn(p, BI.thighL, 0, 0, 1, q * (.10 + .07 * n2)); m.turn(p, BI.thighR, 0, 0, 1, -q * (.05 + .07 * n)); m.turn(p, BI.calfL, 1, 0, 0, q * .12 * noise1(a * 6.4, 94)); m.turn(p, BI.calfR, 1, 0, 0, q * .10 * noise1(a * 5.7, 95)); } // 贴地滑的时候身子一颠一颠，头抬着不蹭地
    if (this.kit.rig.gal && this.on < 4) { const q = this.on === 1 ? smooth(.05, .35, this.age) : this.on === 2 ? 1 : 1 - smooth(.5, .9, this.t); if (q > .01) { m.turn(p, BI.thighL, 0, 0, 1, -LEGS_IN * q); m.turn(p, BI.thighR, 0, 0, 1, LEGS_IN * q); } } // 飞着、趴着时两条腿并拢些
    if (this.on < 3) p[1] = this.H - b.pos.y; else p[1] += g0; this.inert.apply(p, dt); if (this.on < 3) p[1] = this.H - b.pos.y; m.fk(p, b.heading); this.wall.keep(s, b, p, air, dt); const low = this.low = m.low(g0, g.sx, g.sz);
    if (this.on < 3) { if (low < 0) { const up = Math.min(-low, .5); p[1] += up; this.H += up; for (let i = 1; i < 66; i += 3) m.P[i] += up; if (air) this.land(s, b); else if (this.vH < 0) this.vH = this.vH < -2.4 ? -this.vH * .16 : 0; } } else { this.lift = Math.max(-low, damp(this.lift, this.clip === 2 ? -clamp(low - .02, 0, .25) : 0, this.clip === 2 ? 14 : 9, dt)); p[1] += this.lift * lie; /* 低了立刻抬起来，后滚翻高了也放下去：那段动捕的头和手离地十几厘米，人会悬着 */ }
    const foot = this.on === 4 ? this.t > c.at.up * .5 : this.on === 3 && this.t > c.at.up - .12; o.foot = foot && b.grounded ? 2 : 3; if (this.mir) { o.plant[0] = planted(c, 1, this.t); o.plant[1] = planted(c, 0, this.t); } else { o.plant[0] = planted(c, 0, this.t); o.plant[1] = planted(c, 1, this.t); } o.resid = 0; o.warp = 1; o.lookYaw = b.heading; o.lookPitch = 0; o.lookW = Math.max(lie, this.on === 4 ? 1 - smooth(c.at.up, c.dur, this.t) : 0); void dt;
  }
  /** 台阶、路沿、碎石上脚底点那一处是平的，人却横着搭在好几级上：在头和脚的位置各查一次地面，按连线的坡度躺 */
  private bx = 0; private bz = 0;
  private bridge(s: Sense, b: Body, dt: number) {
    const { m, g, g2 } = this, P = m.P, h = BI.head * 3, f = P[BI.footL * 3 + 1] < P[BI.footR * 3 + 1] ? BI.footL * 3 : BI.footR * 3, x = P[h] - P[f], z = P[h + 2] - P[f + 2], l = Math.sqrt(x * x + z * z); let k = 0;
    if (l > .7) { s.ground(b.pos.x + P[h], b.pos.z + P[h + 2], g2); const a = g2.y; s.ground(b.pos.x + P[f], b.pos.z + P[f + 2], g2); k = clamp((a - g2.y) / l, -.75, .75); if (Math.abs(k) < .06) k = 0; }
    this.bx = damp(this.bx, l > .7 ? k * x / l : 0, 12, dt); this.bz = damp(this.bz, l > .7 ? k * z / l : 0, 12, dt); if (Math.abs(g.sx) + Math.abs(g.sz) < .04) { g.sx = this.bx; g.sz = this.bz; }
  }
  /** 躺着、滚着施法：手臂是施法层摆的，它不知道地有多近。手低于地面就抬到地面上，反解的目标（o.x）也一起抬 */
  hands(b: Body, o: Out) {
    const { m, g } = this, p = o.p, x = o.x, y0 = g.y - b.pos.y + .07; m.fk(p, b.heading); const P = m.P, sh = (P[BI.uparmL * 3 + 1] + P[BI.uparmR * 3 + 1]) / 2 + .015;
    for (let h = 0; h < 2; h++) { const a = h ? BI.uparmR : BI.uparmL, i = (a + 2) * 3, e = h ? 0 : 10; if (P[i + 1] < y0) m.reach(p, a, P[i], y0, P[i + 2], 0, 1, 0, .1); if (x[e + 9] > .01 && x[e + 1] < y0 + .03 - sh) x[e + 1] = y0 + .03 - sh; }
  }
  private land(s: Sense, b: Body) { this.v0 = Math.hypot(b.vel.x, b.vel.z); this.hd = wrap(this.hd + this.he * (1 - smooth(0, .26, this.age))); this.on = 2; this.age = 0; this.he = 0; this.keep = true; const v = -this.vH; this.vH = v > 2.4 ? v * .14 : 0; if (this.clip === 3) { this.on = 3; this.rate = 1.25; this.path(b, 0); this.inert.cut(.05); this.lift = 0; } s.step(b.pos.x, b.pos.z, 1.3); s.splash(.45 + Math.min(.5, v * .05)); s.punch(-Math.min(.8, .25 + v * .06)); }
}
