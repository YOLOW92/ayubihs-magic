// 施法时身体怎么对着准星：头先到、胸跟上（最多领先胯五十度）、胯和脚最后到，都有起步和最快能转多快；眼睛一直钉着目标；离墙太近、脚下是空的就往后让。
import { BI, type Body, type Out, type Sense } from './act';
import type { Pose, Rig } from './rig';
import { clamp, damp, qaxis, qmul, qmulInv, qnlerp, qrot, smooth, wrap, type F32 } from './qmath';

/** 带加速度和速度上限的转动：起步有力、中途匀速、到点刹住 */
export class Turn {
  v = 0;
  /** 还差 e 弧度，走一步，返回这一步转多少 */
  step(e: number, dt: number, vmax: number, amax: number, k = 13) {
    if (Math.abs(e) > 2.7 && this.v * e < 0 && Math.abs(this.v) > 1) e -= Math.sign(e) * 6.28319; // 目标在正背后：认准一边转到底
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n; let d = 0;
    for (let i = 0; i < n; i++) { const r = e - d, a = Math.abs(r), want = Math.sign(r) * Math.min(vmax, a * k, Math.sqrt(1.5 * amax * a)); this.v += clamp(want - this.v, -amax * h, amax * h); d += this.v * h; }
    return d;
  }
}

export class Facing {
  /** 胸比胯多转了多少 */ tw = 0; /** 胸的世界朝向 */ private cx = 0; private chest = new Turn(); private hips = new Turn(); private hd = 0; private own = false;
  /** 转大弯时脚步的计时和方向 */ private tt = 9; private ts = 0;
  /** 甩出去以后胯顺势多转的角度，加在胯的朝向上 */ spin = 0; private sv = 0;
  reset() { this.tw = this.chest.v = this.hips.v = this.spin = this.sv = 0; this.own = false; this.tt = 9; }
  /** 转到 a 弧度了。没转完就被别的动作接走：从此刻的朝向、带着此刻的转速接着转回来 */
  whirl(a: number, dt: number) { this.sv = dt > 0 ? (a - this.spin) / dt : 0; this.spin = a; if (Math.abs(a) > 6.283) this.spin = 0; }
  land() { if (!this.spin) return; this.hd = wrap(this.hd + this.spin); this.hips.v = clamp(this.sv, -13, 13); this.spin = 0; }
  /** 起手：离准星还差得远就安排脚步 */
  begin(e: number) { if (Math.abs(e) > .75) { this.tt = 0; this.ts = Math.sign(e); } }
  /** stand：站着，胯也跟过去；reach：手此刻要不要真的够到准星（没到时候双臂跟着胸走，不先甩过去）；keep：边走边放收势时从 1 退到 0，胸慢慢转回跑的方向 */
  step(dt: number, s: Sense, b: Body, o: Out, on: boolean, stand: boolean, reach: number, rise: number, keep = 1) {
    const ha = s.yaw + Math.PI; this.tt += dt;
    if (stand) { if (!this.own) { this.own = true; this.hd = b.heading; this.hips.v = 0; } this.hd = wrap(this.hd + this.hips.step(wrap(ha - this.hd), dt, 13, 170, 11)); b.heading = wrap(this.hd + this.spin); } else { this.own = false; this.spin = 0; }
    const h = stand ? this.hd : b.heading;
    if (on) { const lim = stand ? .87 : 1.25, w0 = wrap(this.cx - h); if (Math.abs(this.tw) < 1e-4 || Math.abs(wrap(w0 - this.tw)) > .5) this.cx = h + this.tw; const goal = h + clamp(wrap(ha - h), -lim, lim) * keep; this.cx += this.chest.step(wrap(goal - this.cx), dt, 14.5, 260, 16); let tw = wrap(this.cx - h); if (Math.abs(tw) > lim) { tw = Math.sign(tw) * lim; this.cx = h + tw; } this.tw = tw; o.handYaw = wrap(this.cx - ha) * (1 - reach * keep); }
    else { this.tw *= Math.exp(-7 * dt); this.chest.v *= Math.exp(-12 * dt); this.cx = h + this.tw; o.handYaw = 0; }
    o.twist += this.tw * rise; // 躺着、滚着时不拧腰
  }
  /** 转大弯的两步：外侧脚先迈，内侧脚以前脚掌为轴拧，再收上来 */
  feet(o: Out) { if (this.tt > .34) return; const out = this.ts > 0 ? 1 : 0, t = this.tt; if (o.foot !== 2) { o.foot = 2; o.plant[0] = o.plant[1] = 1; } if (t < .17) o.plant[out] = 0; else if (t < .33) o.plant[1 - out] = 0; }
}

/** 边走边放时躯干的分寸。片段的扭和倾是照站着编的，直接叠到跑步的腰上会拧到背后、斜成一根棍；这里照骨架算出总共拧了多少、歪了多少，多出来的退回去。退的量是慢慢变的，不会一顿 */
export class Trunk {
  private w = 0; private cy = 0; private cf = 0; private cl = 0; private t: F32 = new Float32Array(16);
  reset() { this.w = this.cy = this.cf = this.cl = 0; }
  /** aim：正在对着准星放（收势时渐渐归零）。写进 o 的扭、前倾、侧倾 */
  step(rig: Rig, dt: number, on: boolean, going: boolean, aim: number, s: Sense, b: Body, o: Out) {
    const w = this.w = damp(this.w, on ? 1 : 0, on ? 16 : going ? 2.6 : 12, dt); if (w < .02) { this.cy = this.cf = this.cl = 0; return; } if (!going) { this.put(o, w); return; }
    const { t } = this, p = o.p, O = rig.off; let x = 0, y = 0, z = 0; for (let k = 0; k < 4; k++) t[k] = p[3 + k]; const yh = yawOf(t, 0);
    for (let i = 1; i < 5; i++) { const j = rig.core[i] * 3; qrot(t, 8, t, 0, O[j], O[j + 1], O[j + 2]); x += t[8]; y += t[9]; z += t[10]; if (i < 4) { qmul(t, 4, t, 0, p, 3 + i * 4); for (let k = 0; k < 4; k++) t[k] = t[4 + k]; } }
    // 胸：过了准星还往外拧的那一头收在三十度上下；和胯最多差五十度
    const A = wrap(s.yaw + Math.PI - b.heading), c = yawOf(t, 0) + o.twist; let g = c; { const d = wrap(c - A); if (d * wrap(A - yh) > 0 || Math.abs(wrap(A - yh)) < .2) g = c + (knee(d, .42, .62) - d) * aim; const e = wrap(g - yh); g += knee(e, .58, .78) - e; } this.cy = damp(this.cy, g - c, 26, dt);
    // 倾：朝跑向最多二十一度（正对准星跑、要往前劈时放宽到三十度），朝镜头左右最多十四度
    const F = Math.atan2(z, y) + GL * o.lean + o.tf, L = Math.atan2(x, y) - GL * o.side - o.ts, sp = Math.hypot(b.vel.x, b.vel.z), r = sp > .5 ? wrap(Math.atan2(b.vel.x, b.vel.z) - b.heading) : 0, sr = Math.sin(r), cr = Math.cos(r), n = Math.sin(wrap(A - r)) ** 2, a = F * cr + L * sr, q = L * cr - F * sr, da = knee(a, .22 + .18 * (1 - n), .30 + .22 * (1 - n)) - a, dq = knee(q, .18 + .16 * n, .25 + .2 * n) - q;
    this.cf = damp(this.cf, da * cr - dq * sr, 26, dt); this.cl = damp(this.cl, da * sr + dq * cr, 26, dt); this.put(o, w);
    // 重新提速那几步胯会往下沉十厘米，两腿劈成一字：不低过跑步循环的最低点
    if (sp > 2.5 && p[1] < .85) p[1] += (.85 - p[1]) * .85 * w * smooth(2.5, 4, sp);
    if (sp > 2.5) for (const h of LEG2) this.kick(rig, p, h, sr, cr, w * smooth(2.5, 4, sp));
  }
  /** 胯拧着跑，后腿容易甩到水平：整条腿往后抬过六十度就越来越抬不动 */
  private kick(rig: Rig, p: Pose, h: number, sr: number, cr: number, w: number) {
    const { t } = this, q = 3 + h * 4, a = rig.core[h + 1] * 3, c = rig.core[h + 2] * 3, O = rig.off; qmul(t, 0, p, 3, p, q); qmul(t, 4, t, 0, p, q + 4); qrot(t, 8, t, 0, O[a], O[a + 1], O[a + 2]); qrot(t, 12, t, 4, O[c], O[c + 1], O[c + 2]);
    const f = Math.atan2(-((t[8] + t[12]) * sr + (t[10] + t[14]) * cr), -(t[9] + t[13])); if (f < .82) return; const d = (knee(f, .82, 1.05) - f) * w; qaxis(t, 4, cr, 0, -sr, d); qmul(t, 8, t, 4, t, 0); qmulInv(t, 12, p, 3, t, 8); for (let k = 0; k < 4; k++) p[q + k] = t[12 + k];
  }
  private put(o: Out, w: number) { o.twist += this.cy * w; o.tf += this.cf * .25 * w; o.lean += this.cf * .75 / GL * w; o.ts -= this.cl * .25 * w; o.side -= this.cl * .75 / GL * w; }
}
const LEG2 = [BI.thighL, BI.thighR];
/** 腰背三节分摊的倾，算到脖子大约剩这么多 */
const GL = .62;
/** 到 a 为止照旧，过了以后越来越硬，最多到 b */
const knee = (x: number, a: number, b: number) => { const m = Math.abs(x); return m <= a ? x : Math.sign(x) * (a + (b - a) * (1 - Math.exp(-(m - a) / (b - a)))); };

/** 眼睛钉住目标：颈和头在世界里对准，不管胸怎么拧。所有叠加都写进骨架以后、正向运动学之前调 */
export class Gaze {
  w = 0; private y = 0; private p = 0; private ty = new Turn(); private tp = new Turn(); private t: F32 = new Float32Array(40); /** 脖子转到头还差多少，由上胸补 */ fix = 0; private on = false; /** 头比胸多转多少：目标从一侧肩后换到另一侧时，头要甩过去，不是一帧换边 */ private r = 0;
  reset() { this.w = this.fix = 0; this.on = false; }
  /** want 0..1；yaw pitch 是要看的世界方向（pitch 正 = 往上） */
  step(rig: Rig, dt: number, want: number, yaw: number, pitch: number) {
    this.w = damp(this.w, want, want > this.w ? 26 : 9, dt); if (this.w < .004) { this.on = false; this.fix = damp(this.fix, 0, 9, dt); return; }
    const { t } = this, { G, L, id } = rig, N = id.neck * 4, H = id.head * 4; for (let k = 0; k < 4; k++) t[k] = G[k]; let c = 0; for (const b of CH) { qmul(t, 4 - c, t, c, L, id[b] * 4); c = 4 - c; } /* t[c] 是胸的世界转动 */ if (c) { for (let k = 0; k < 4; k++) t[k] = t[4 + k]; }
    qmul(t, 8, t, 0, L, N); qmul(t, 12, t, 8, L, H); if (!this.on) { this.on = true; this.y = yawOf(t, 12); this.p = pitchOf(t, 12); this.ty.v = this.tp.v = 0; this.r = clamp(wrap(this.y - yawOf(t, 0)), -1.5, 1.5); }
    this.y = wrap(this.y + this.ty.step(wrap(yaw - this.y), dt, 14.5, 420, 19)); this.p += this.tp.step(pitch - this.p, dt, 12, 420, 19);
    const cy = yawOf(t, 0), cp = pitchOf(t, 0), d = wrap(this.y - cy), to = clamp(d, -1.4, 1.4) - this.r, m = (Math.abs(to) > 1.2 ? 13 : 28) * dt; this.r = this.r + clamp(to, -m, m); const y = cy + this.r, p = clamp(this.p, cp - .85, cp + .85), over = Math.abs(d) > 1.36 ? Math.sign(d) * Math.min(.26, Math.abs(d) - 1.36) : 0; this.fix = damp(this.fix, over * this.w, 18, dt);
    qaxis(t, 16, 0, 1, 0, y); qaxis(t, 20, 1, 0, 0, -p); qmul(t, 24, t, 16, t, 20); qmulInv(t, 28, t, 0, t, 24); /* 头相对胸 */ t[32] = t[33] = t[34] = 0; t[35] = 1; qnlerp(t, 32, t, 32, t, 28, .45); qmulInv(t, 36, t, 32, t, 28); const w = this.w * .975; qnlerp(L, N, L, N, t, 32, w); qnlerp(L, H, L, H, t, 36, w);
  }
}
const CH = ['spine1', 'spine2', 'chest'] as const;
/** 朝前的方向在水平面上朝哪；弯腰、仰头到底时借"头顶朝向"修正，不会忽然翻过去 */
const yawOf = (q: F32, i: number) => { const x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3], fx = 2 * (x * z + w * y), fy = 2 * (y * z - w * x), fz = 1 - 2 * (x * x + y * y), ux = 2 * (x * y - w * z), uy = 1 - 2 * (x * x + z * z), uz = 2 * (y * z + w * x); return Math.atan2(fx * uy - ux * fy, fz * uy - uz * fy); };
const pitchOf = (q: F32, i: number) => Math.asin(clamp(2 * (q[i + 1] * q[i + 2] - q[i + 3] * q[i]), -1, 1));

/** 身前的余地：朝准星水平打一条线看离墙多远，再往前下方打两条看脚下是不是空的。四步查一次 */
export class Room {
  /** 离墙几米（最多 1.3）、前面多远处踩空 */ wall = 1.3; edge = 1.3; /** 平滑过的后让距离 */ push = 0; private n = 0; private w1 = 1.3; private e1 = 1.3;
  reset() { this.wall = this.edge = this.w1 = this.e1 = 1.3; this.push = 0; this.n = 0; }
  look(dt: number, s: Sense, b: Body, now: boolean) {
    if (now || this.n++ % 4 === 0) { const ha = s.yaw + Math.PI, x = Math.sin(ha), z = Math.cos(ha), y = b.visY, side = this.n & 4 ? .16 : -.16, d = s.ray(b.pos.x + z * side, y + 1.2, b.pos.z - x * side, x, 0, z, 1.3), k = s.ray(b.pos.x, y + .55, b.pos.z, x, 0, z, 1.3); const q = Math.min(d < 0 ? 1.3 : d, k < 0 ? 1.3 : k + .1); this.w1 = now ? q : Math.min(q, this.wall + .3); this.e1 = 1.3; if (b.grounded && q > .5) for (const f of FAR) if (s.ray(b.pos.x + x * f, y + .5, b.pos.z + z * f, 0, -1, 0, 1.15) < 0) { this.e1 = f; break; } }
    this.wall = now ? this.w1 : damp(this.wall, this.w1, 18, dt); this.edge = now ? this.e1 : damp(this.edge, this.e1, 18, dt);
  }
  /** 头和前脚这一招要伸到 head、foot 米（hand：要按在地上的手），得往后让多少 */
  need(head: number, foot: number, hand: number) { const m = Math.min(this.wall, this.edge); return clamp(Math.max(this.wall < 1.29 ? head + .15 - this.wall : 0, m < 1.29 ? Math.max(foot + (this.edge < this.wall ? .15 : .05), hand + .10) - m : 0), 0, .7); }
}
const FAR = [.3, .55, .8, 1.05];

/** 走着按住时上身不许像石膏：记下走跑本来的摆动（相对各自的平均），混完施法再加回去几成 */
export class Sway {
  private m: F32 = new Float32Array(SB.length * 4); private d: F32 = new Float32Array(SB.length * 4); private t: F32 = new Float32Array(8); private on = false; w = 0;
  reset() { this.on = false; this.w = 0; }
  read(dt: number, p: Pose, going: boolean) { const { m, d, t } = this, k = this.on ? 1 - Math.exp(-1.8 * dt) : 1; this.on = true; this.w = damp(this.w, going ? 1 : 0, 6, dt); for (let i = 0; i < SB.length; i++) { const j = i * 4, q = 3 + SB[i] * 4; qnlerp(m, j, m, j, p, q, k); t[0] = -m[j]; t[1] = -m[j + 1]; t[2] = -m[j + 2]; t[3] = m[j + 3]; qmul(d, j, p, q, t, 0); } }
  /** torso 0..1、arm 0..1 是各自再打几折 */
  add(p: Pose, torso: number, arm: number) { const { d, t } = this; for (let i = 0; i < SB.length; i++) { const k = SK[i] * (i < 3 ? torso : arm) * this.w, q = 3 + SB[i] * 4; if (k < .004) continue; t[0] = t[1] = t[2] = 0; t[3] = 1; qnlerp(t, 0, t, 0, d, i * 4, k); qmul(t, 4, t, 0, p, q); for (let z = 0; z < 4; z++) p[q + z] = t[4 + z]; } }
}
const SB = [BI.spine1, BI.spine2, BI.chest, BI.uparmL, BI.loarmL, BI.uparmR, BI.loarmR], SK = [.75, .75, .7, .4, .3, .4, .3];
