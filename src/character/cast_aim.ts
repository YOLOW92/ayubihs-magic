// 施法时身体怎么对着准星：头先到、胸跟上（最多领先胯五十度）、胯和脚最后到，都有起步和最快能转多快；眼睛一直钉着目标；离墙太近、脚下是空的就往后让。
import { BI, type Body, type Out, type Sense } from './act';
import type { Pose, Rig } from './rig';
import { clamp, damp, qaxis, qmul, qmulInv, qnlerp, wrap, type F32 } from './qmath';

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
  /** 甩出去以后顺势转一整圈：转过的角度，加在胯的朝向上 */ spin = 0; private sv = 0;
  reset() { this.tw = this.chest.v = this.hips.v = this.spin = this.sv = 0; this.own = false; this.tt = 9; }
  /** 转到 a 弧度了。没转完就被别的动作接走：从此刻的朝向、带着此刻的转速接着转回来 */
  whirl(a: number, dt: number) { this.sv = dt > 0 ? (a - this.spin) / dt : 0; this.spin = a; if (Math.abs(a) > 6.283) this.spin = 0; }
  land() { if (!this.spin) return; this.hd = wrap(this.hd + this.spin); this.hips.v = clamp(this.sv, -13, 13); this.spin = 0; }
  /** 起手：离准星还差得远就安排脚步 */
  begin(e: number) { if (Math.abs(e) > .75) { this.tt = 0; this.ts = Math.sign(e); } }
  /** stand：站着，胯也跟过去；reach：手此刻要不要真的够到准星（没到时候双臂跟着胸走，不先甩过去） */
  step(dt: number, s: Sense, b: Body, o: Out, on: boolean, stand: boolean, reach: number, rise: number) {
    const ha = s.yaw + Math.PI; this.tt += dt;
    if (stand) { if (!this.own) { this.own = true; this.hd = b.heading; this.hips.v = 0; } this.hd = wrap(this.hd + this.hips.step(wrap(ha - this.hd), dt, 13, 170, 11)); b.heading = wrap(this.hd + this.spin); } else { this.own = false; this.spin = 0; }
    const h = stand ? this.hd : b.heading;
    if (on) { const lim = stand ? .87 : 1.25, w0 = wrap(this.cx - h); if (Math.abs(this.tw) < 1e-4 || Math.abs(wrap(w0 - this.tw)) > .5) this.cx = h + this.tw; const goal = h + clamp(wrap(ha - h), -lim, lim); this.cx += this.chest.step(wrap(goal - this.cx), dt, 14.5, 260, 16); let tw = wrap(this.cx - h); if (Math.abs(tw) > lim) { tw = Math.sign(tw) * lim; this.cx = h + tw; } this.tw = tw; o.handYaw = wrap(this.cx - ha) * (1 - reach); }
    else { this.tw *= Math.exp(-7 * dt); this.chest.v *= Math.exp(-12 * dt); this.cx = h + this.tw; o.handYaw = 0; }
    o.twist += this.tw * rise; // 躺着、滚着时不拧腰
  }
  /** 转大弯的两步：外侧脚先迈，内侧脚以前脚掌为轴拧，再收上来 */
  feet(o: Out) { if (this.spin) { const a = Math.abs(this.spin); o.foot = 2; o.plant[0] = a > 2.3 && a < 4.0 ? 0 : 1; o.plant[1] = a > .25 && a < 2.0 || a > 4.2 && a < 5.9 ? 0 : 1; return; } /* 转圈三步：右、左、右 */ if (this.tt > .34) return; const out = this.ts > 0 ? 1 : 0, t = this.tt; if (o.foot !== 2) { o.foot = 2; o.plant[0] = o.plant[1] = 1; } if (t < .17) o.plant[out] = 0; else if (t < .33) o.plant[1 - out] = 0; }
}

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
    qaxis(t, 16, 0, 1, 0, y); qaxis(t, 20, 1, 0, 0, -p); qmul(t, 24, t, 16, t, 20); qmulInv(t, 28, t, 0, t, 24); /* 头相对胸 */ t[32] = t[33] = t[34] = 0; t[35] = 1; qnlerp(t, 32, t, 32, t, 28, .45); qmulInv(t, 36, t, 32, t, 28); const w = this.w * .94; qnlerp(L, N, L, N, t, 32, w); qnlerp(L, H, L, H, t, 36, w);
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
const SB = [BI.spine1, BI.spine2, BI.chest, BI.uparmL, BI.loarmL, BI.uparmR, BI.loarmR], SK = [.45, .45, .45, .25, .15, .25, .15];
