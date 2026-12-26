// 双脚。支撑相用动作片段里标好的落地、离地相位；支撑期脚掌锁在地上，靴底最低点正好压到地面（坡面也贴）。
// 停步和原地转身迈小步收脚；跪地时两脚摆到给定位置；够不着地就把胯放低一点。
import { clamp, damp, qaxis, qarc, qmul, qnlerp, qrot, smooth, wrap, type F32 } from './qmath';
import type { Rig } from './rig';

export interface Foot { k: 1 | -1; a: number; b: number; c: number; toe: number; /** 锁住的脚掌位置和朝向 */ x: number; z: number; yaw: number; on: boolean; w: number; skip: boolean; /** 小步进度 */ st: number; fx: number; fz: number; fyaw: number; /** 脚下地面相对角色脚底、坡度、靴底离地 */ g: number; sx: number; sz: number; h: number; cw: number; air: boolean; /** 脚掌世界位置（上一帧结果） */ ox: number; oz: number; oy: number; lag: number; /** 脚下地面的世界高度（平滑过） */ gw: number; gok: boolean; /** 锁不住了补一小步：1 → 0 */ hop: number; /** 踩实时整只靴子底下最高的那一点，和当时脚掌下的高度 */ sup: number; sy: number; /** 拉开多远才松开 */ give: number; /** 挪动落脚点时留下的差，几帧内收掉 */ ex: number; ez: number; /** 上一步这条腿差多少够不着 */ dn: number; /** 贴地把脚踝挪了多少（相对动作原样）：离地那一刻慢慢还回去，腿不弹 */ rx: number; ry: number; rz: number; /** 急转时另一只脚已经够不着地了：就地先踩下来撑住，剩几秒 */ aid: number }
export interface Ground { y: number; sx: number; sz: number }
export interface LegEnv {
  px: number; py: number; pz: number; vx: number; vz: number; sp: number; grounded: boolean; heading: number;
  /** 胯因动作降低的量；脚朝向和身体朝向的差；步幅缩放；步态相位；左右支撑 [中点, 半宽]×2 */
  drop: number; resid: number; warp: number; phase: number; con: F32;
  /** 0..1 单膝跪地 */ kneel: number; /** 脚的处理方式，见 act.ts 的 FootMode；不给就按老规矩（慢了站住，否则循环步态） */ mode?: number; /** mode 2：左右脚此刻踩实的程度 */ plant?: F32;
  ground(x: number, z: number, o: Ground): void; step(x: number, z: number, g: number): void;
}
export class Legs {
  readonly feet: Foot[] = []; pelvis = 0; private sole: F32[] = []; private t = new Float32Array(48); private gr: Ground = { y: 0, sx: 0, sz: 0 };
  constructor(private rig: Rig, pos: ArrayLike<number>, idx: ArrayLike<number>, wt: ArrayLike<number>, n: number) {
    for (const s of ['L', 'R']) { const f = rig.id['foot' + s], t = rig.id['toe' + s]; this.feet.push({ k: s === 'L' ? 1 : -1, a: rig.id['thigh' + s], b: rig.id['calf' + s], c: f, toe: t, x: 0, z: 0, yaw: 0, on: false, w: 0, skip: false, st: 1, fx: 0, fz: 0, fyaw: 0, g: 0, sx: 0, sz: 0, h: 0, cw: 0, air: false, ox: 0, oz: 0, oy: 0, lag: 0, gw: 0, gok: false, hop: 0, sup: -99, sy: 0, give: .24, ex: 0, ez: 0, dn: 0, rx: 0, ry: 0, rz: 0, aid: 0 }); this.sole.push(this.pick(f, t, pos, idx, wt, n)); }
  }
  /** 靴底挑 22 个点：脚骨局部坐标 3、趾骨局部坐标 3、趾骨权重 1 */
  private pick(f: number, toe: number, pos: ArrayLike<number>, idx: ArrayLike<number>, wt: ArrayLike<number>, n: number): F32 {
    const v: [number, number, number, number][] = []; let lo = 9; for (let i = 0; i < n; i++) { let a = 0, b = 0; for (let k = 0; k < 4; k++) { const j = idx[i * 4 + k], w = wt[i * 4 + k] / 255; if (j === f) a += w; if (j === toe) b += w; } if (a + b < .8) continue; lo = Math.min(lo, pos[i * 3 + 1]); v.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], b / (a + b)]); }
    // 最远点采样，鞋尖、鞋跟、脚掌两侧和中间都有
    const s = v.filter(p => p[1] < lo + .008), o: number[] = [], { bp, br } = this.rig, q = this.t, dist = new Float32Array(s.length).fill(9); let cur = 0; s.forEach((p, i) => { if (p[2] > s[cur][2]) cur = i; });
    for (let i = 0; i < 22; i++) { const b = s[cur]; for (const j of [f, toe]) { for (let k = 0; k < 4; k++) q[k] = k < 3 ? -br[j * 4 + k] : br[j * 4 + k]; qrot(q, 4, q, 0, b[0] - bp[j * 3], b[1] - bp[j * 3 + 1], b[2] - bp[j * 3 + 2]); o.push(q[4], q[5], q[6]); } o.push(b[3]); let far = 0; s.forEach((p, k) => { dist[k] = Math.min(dist[k], (p[0] - b[0]) ** 2 + (p[2] - b[2]) ** 2); if (dist[k] > dist[far]) far = k; }); cur = far; }
    return new Float32Array(o);
  }
  /** 靴底最低点相对脚踝的高度（扣掉坡面）；o 收脚掌关节相对脚踝的位置 */
  private low(f: Foot, sx: number, sz: number, o: F32) {
    const { rig, t } = this, G = rig.G, s = this.sole[f.k > 0 ? 0 : 1]; qrot(o, 0, G, f.c * 4, rig.off[f.toe * 3], rig.off[f.toe * 3 + 1], rig.off[f.toe * 3 + 2]); let m = 9;
    for (let i = 0; i < s.length; i += 7) { qrot(t, 40, G, f.c * 4, s[i], s[i + 1], s[i + 2]); qrot(t, 43, G, f.toe * 4, s[i + 3], s[i + 4], s[i + 5]); const w = s[i + 6], x = t[40] + (t[43] + o[0] - t[40]) * w, y = t[41] + (t[44] + o[1] - t[41]) * w, z = t[42] + (t[45] + o[2] - t[42]) * w, d = y - sx * (x - o[0]) - sz * (z - o[2]); if (d < m) m = d; }
    return m;
  }
  reset() { for (const f of this.feet) { f.on = false; f.st = 1; f.w = f.h = f.cw = 0; f.skip = f.gok = false; f.hop = f.aid = f.rx = f.ry = f.rz = 0; } this.pelvis = 0; }
  /** 倒流松手：双脚就在画面上的位置接着踩，不从动作原样重新摆 */
  adopt(px: number, py: number, pz: number) { const { rig } = this; this.reset(); for (const f of this.feet) { const c = f.c * 3, b = f.toe * 3; f.x = rig.P[b] + px; f.z = rig.P[b + 2] + pz; qrot(this.t, 0, rig.G, f.c * 4, 0, 0, 1); f.yaw = Math.atan2(this.t[0], this.t[2]); f.oy = f.yaw; f.on = f.gok = rig.P[c + 1] - rig.ankle < .05; f.w = f.on ? 1 : 0; f.gw = py; } }
  step(dt: number, e: LegEnv) {
    const { rig, t } = this, { P, G, L } = rig, M = e.mode ?? 0, gr = e.grounded && M !== 3, still = gr && (M === 1 || (M === 0 && e.sp < .3)), cs = Math.cos(e.resid), sn = Math.sin(e.resid), ux = e.sp > .1 ? e.vx / e.sp : 0, uz = e.sp > .1 ? e.vz / e.sp : 0, sh = Math.sin(e.heading), ch = Math.cos(e.heading), K = clamp(e.kneel, 0, 1), Ks = K * K * (3 - 2 * K); let low = 0, need = -9; const ball = this.bl;
    for (const f of this.feet) { // 膝盖不许反着折：换动作时惯性会把小腿甩过头，反解又照着原来那边弯，一错就错好几帧
      const q = f.b * 4, a = 2 * Math.atan2(L[q] * (L[q + 3] < 0 ? -1 : 1), Math.abs(L[q + 3])); if (a > .03) continue; qaxis(t, 0, 1, 0, 0, .03 - a); for (let k = 0; k < 4; k++) t[4 + k] = L[q + k]; qmul(L, q, t, 4, t, 0); rig.fkOne(f.b); rig.fkOne(f.c); rig.fkOne(f.toe); }
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i], o = this.feet[1 - i], c = f.c * 3, e3 = f.toe * 3; let x = P[e3] - P[0], z = P[e3 + 2] - P[2]; const yc = P[c + 1] - this.pelvis + e.drop, q0 = P[c], q1 = P[c + 1], q2 = P[c + 2];
      if (e.resid) { const a = x * cs + z * sn; z = -x * sn + z * cs; x = a; } if (e.warp !== 1 && gr) { const d = x * ux + z * uz; x += ux * d * (e.warp - 1); z += uz * d * (e.warp - 1); }
      const wx = x + P[0] + e.px, wz = z + P[2] + e.pz; qrot(t, 0, G, f.c * 4, 0, 0, 1); qrot(t, 3, G, f.c * 4, 0, 1, 0); /* 脚尖朝下、后踢时脚的水平朝向也稳，不会忽然翻 180 度 */ const fy0 = Math.atan2(t[0] * t[4] - t[3] * t[1], t[2] * t[4] - t[5] * t[1]), fy = fy0 + e.resid * .6, hc = yc + this.low(f, 0, 0, ball);
      if (!gr) { f.on = false; f.st = 1; f.w = damp(f.w, 0, 20, dt); f.h = Math.max(0, hc); f.cw = 0; f.air = true; } else {
        if (f.air && dt > 0) { f.air = false; f.on = false; f.w = 0; f.skip = false; }
        if (still) {
          if (!f.on) { f.x = wx + (f.x - wx) * f.w; f.z = wz + (f.z - wz) * f.w; f.on = true; f.yaw = fy; f.st = 1; f.w = 1; f.skip = false; }
          if (f.st >= 1 && K < .05) { const er = Math.hypot(wx - f.x, wz - f.z), ey = Math.abs(wrap(fy - f.yaw)); const oe = o.on ? this.apart(o, e, cs, sn) : o.lag, hx = P[0] + e.px, hz = P[2] + e.pz, late = o.on && oe > .05 && Math.hypot(o.x - hx, o.z - hz) > Math.hypot(f.x - hx, f.z - hz) + .12; if (!late && (er > .09 || ey > .42) && (o.st >= 1 || (M === 0 && o.st > .55)) /* 收脚：前一只快落地时后一只就跟上，不半蹲着等 */ && er + ey * .3 >= oe * .7) { f.st = 0; f.fx = f.x; f.fz = f.z; f.fyaw = f.yaw; } f.lag = er; }
          let arc = 0; if (f.st < 1) { f.st = Math.min(1, f.st + dt / (M ? .30 - .08 * smooth(.25, .5, Math.hypot(wx - f.fx, wz - f.fz)) : .30 - .09 * smooth(.08, .22, Math.hypot(wx - f.fx, wz - f.fz)))); /* 落得远的那只先迈、迈得快 */ const u = smooth(0, 1, f.st); f.x = f.fx + (wx - f.fx) * u; f.z = f.fz + (wz - f.fz) * u; f.yaw = f.fyaw + wrap(fy - f.fyaw) * u; arc = Math.sin(f.st * Math.PI) * .055; if (f.st >= 1) e.step(f.x, f.z, .32); }
          f.h = Math.max(arc, damp(f.h, 0, 24, dt)); if (f.h < 1e-4) f.h = 0; f.cw = 1;
        } else {
          if (f.aid > 0) f.aid -= dt; if (M === 2 && e.plant && e.plant[1 - i] > 1.05 && o.on && o.dn > .025 && !f.on && hc < .16) { f.aid = .32; f.skip = false; f.hop = 0; } const d = e.phase - e.con[i * 2], ph = d - Math.round(d), con = M === 2 && f.aid > 0 ? true : M === 2 && e.plant ? e.plant[i] > .5 : Math.abs(ph) <= e.con[i * 2 + 1]; f.st = 1; if (!con) f.skip = false;
          if (con && !f.on && !f.skip && (hc < .14 || f.cw > .5)) { /* 换片时脚还抬得老高，先放下来再锁 */ f.x = wx + (f.x - wx) * f.w; f.z = wz + (f.z - wz) * f.w; this.settle(f, e, fy, ux, uz); if (f.w < .3) e.step(f.x, f.z, clamp(.45 + e.sp * .13, .4, 1.15)); f.on = true; f.yaw = fy; f.w = 1; f.hop = 0; } else if (!con) { f.on = false; f.sup = -99; }
          if (f.on) { const y = wrap(fy - f.yaw), m = .62; if (Math.abs(y) > m) f.yaw = wrap(f.yaw + y - Math.sign(y) * m); } // 身子转过去了，踩着的脚以前脚掌为轴跟着拧，脚腕不会拧成麻花
          const gap = f.on ? Math.hypot(wx - f.x, wz - f.z) : 0; if (f.on && ((gap > f.give && (M !== 2 || (o.on && o.cw > .6 && (!e.plant || (e.plant[i] > 1.05 ? e.plant[1 - i] > 1.15 : e.plant[1 - i] > .95))) || gap > (e.plant && e.plant[i] > 1.05 ? .68 - .32 * smooth(2, 3, e.sp) : .32) /* 慢下来换向时，另一只脚没踩稳就不许放：两只脚不能一起腾空 */)) || Math.abs(wrap(fy - f.yaw)) > (o.on ? 1.0 : 1.6) || (M === 2 && o.aid > 0 && o.on && o.cw > .5 && f.dn > .025) || (e.sp > .5 && o.on && f.dn > .16 && f.gw < o.gw - .1))) { f.on = false; f.skip = true; f.hop = 1; f.sup = -99; } // 急转急停拉得太远就松开，抬起来补一小步
          f.w = f.on ? 1 : damp(f.w, 0, M === 2 ? 17 * (1 - f.cw) * (1 - f.cw) : 13 + 3 * clamp(e.sp - 2, 0, 4), dt); /* 按片段迈的步：先离地再挪，不贴着地拖出去 */ if (!f.on) f.yaw = fy + clamp(wrap(f.yaw - fy), -1.1, 1.1); f.cw = con && f.hop <= 0 ? damp(f.cw, 1, hc > .1 ? M === 2 ? 22 : 14 : 60, dt) : damp(f.cw, 0, hc > .08 ? 30 : 70, dt); f.h = Math.max(0, hc) * (1 - f.cw); if (con && f.cw > .97) f.h = 0; if (!con && (e.sp > .4 || (f.w > .1 && Math.hypot(wx - f.x, wz - f.z) > .05))) f.h = Math.max(f.h, (M === 2 ? .03 : .018) * (1 - f.cw)); /* 慢的时候换脚也得抬起来，不贴着地拖过去 */ if (f.hop > 0) { f.hop = Math.max(0, f.hop - dt / (M === 2 ? .13 : .22)); if (f.hop < .2) f.skip = false; f.h = Math.max(f.h, Math.sin(f.hop * Math.PI) * .05); }
        }
      }
      f.ex = damp(f.ex, 0, 22, dt); f.ez = damp(f.ez, 0, 22, dt); let tx = wx + (f.x - wx) * f.w + f.ex, tz = wz + (f.z - wz) * f.w + f.ez, yaw = fy + wrap(f.yaw - fy) * f.w, pitch = 0, h = f.h; if (gr && f.gok && dt > 0) yaw = f.oy + clamp(wrap(yaw - f.oy), -22 * dt, 22 * dt); /* 换动作那一帧脚尖不许一下甩过去 */
      if (Ks > .001) { const s = f.k > 0 ? .17 : -.11, d = f.k > 0 ? .43 : -.40, kx = e.px + ch * s + sh * d, kz = e.pz - sh * s + ch * d; tx += (kx - tx) * Ks; tz += (kz - tz) * Ks; yaw += wrap(e.heading + (f.k > 0 ? .22 : -.12) - yaw) * Ks; h += Math.sin(Ks * Math.PI) * .07; if (f.k < 0) pitch = .98 * Ks; }
      f.ox = tx; f.oz = tz; f.oy = yaw;
      // 地面高度按世界坐标平滑：上坡上台阶时角色在升，锁住的脚不能跟着浮。摆动的脚看前面 0.15 秒的落点，抬得快、落得慢，不擦台阶沿
      if (gr) { const sw = !still && !f.on ? .15 : 0; e.ground(tx + e.vx * sw, tz + e.vz * sw, this.gr); let y = clamp(this.gr.y, e.py - .42, e.py + .42); if (sw && e.sp > .5) { /* 迈上台阶：鞋尖前面那一格也看，免得踢进去 */ const a = this.gr.sx, b = this.gr.sz; e.ground(tx + ux * .16, tz + uz * .16, this.gr); y = Math.max(y, clamp(this.gr.y, e.py - .42, e.py + .42)); if (y < f.gw - .02) { /* 下台阶：鞋跟过了台阶沿再往下放 */ e.ground(tx - ux * .22, tz - uz * .22, this.gr); y = Math.max(y, clamp(this.gr.y, e.py - .42, e.py + .42)); } this.gr.sx = a; this.gr.sz = b; } if (f.on && f.sup > -9) { if (Math.abs(this.gr.y - f.sy) > .12 && Math.abs(f.ex) + Math.abs(f.ez) < .01) f.sup = -99; else y = clamp(f.sup, e.py - .42, e.py + .42); } if (f.gok && Math.abs(f.ex) + Math.abs(f.ez) > .03) y = Math.max(y, f.gw); if (!f.gok) { f.gw = y; f.gok = true; } f.gw = Math.min(damp(f.gw, y, y > f.gw ? sw ? 55 : 34 : sw ? 9 : 30, dt), f.gw + (2.4 + e.sp * .5) * dt); f.g = f.gw - e.py; f.sx = damp(f.sx, clamp(this.gr.sx, -.5, .5), 14, dt); f.sz = damp(f.sz, clamp(this.gr.sz, -.5, .5), 14, dt); low = Math.min(low, still ? f.g : f.g * .5 * f.cw); } else { f.gok = false; f.g = damp(f.g, 0, 8, dt); f.sx = damp(f.sx, 0, 8, dt); f.sz = damp(f.sz, 0, 8, dt); }
      // 朝向：保留动捕的俯仰，校正水平朝向，贴地时再按坡面倾斜
      for (let q = 0; q < 4; q++) t[8 + q] = G[f.toe * 4 + q]; qaxis(t, 12, 0, 1, 0, yaw - fy0); qmul(t, 16, t, 12, G, f.c * 4); qmul(t, 20, t, 12, t, 8); if (pitch) { qaxis(t, 24, Math.cos(yaw), 0, -Math.sin(yaw), pitch); qmul(t, 28, t, 24, t, 16); for (let q = 0; q < 4; q++) t[16 + q] = t[28 + q]; }
      const tilt = gr ? Math.max(f.cw, Ks) : 0; if (tilt > .01 && Math.abs(f.sx) + Math.abs(f.sz) > .004) { const sx = f.sx * tilt, sz = f.sz * tilt, l = 1 / Math.hypot(sx, 1, sz); qarc(t, 24, 0, 1, 0, -sx * l, l, -sz * l); qmul(t, 28, t, 24, t, 16); for (let q = 0; q < 4; q++) t[16 + q] = t[28 + q]; qmul(t, 28, t, 24, t, 20); for (let q = 0; q < 4; q++) t[20 + q] = t[28 + q]; }
      for (let q = 0; q < 4; q++) G[f.c * 4 + q] = t[16 + q]; qmul(G, f.toe * 4, t, 16, L, f.toe * 4); if (pitch) { for (let q = 0; q < 4; q++) t[28 + q] = G[f.toe * 4 + q]; qnlerp(G, f.toe * 4, t, 28, t, 20, Ks); }
      if (!gr && K < .05) { const k = e.plant && e.plant[i] > 1.5 ? 0 : Math.exp(-16 * dt); /* 起跳蹬地时脚已经由移动层钉好 */ f.rx *= k; f.ry *= k; f.rz *= k; if (Math.abs(f.rx) + Math.abs(f.ry) + Math.abs(f.rz) > .008) { for (let q = 0; q < 4; q++) t[32 + q] = G[f.toe * 4 + q]; rig.leg(f.a, f.b, f.c, q0 + f.rx, q1 + f.ry, q2 + f.rz, Math.sin(yaw), Math.cos(yaw)); rig.setG(f.c, t, 16); rig.setG(f.toe, t, 32); rig.fkP(f.toe); } else { rig.fkOne(f.c); rig.fkOne(f.toe); } continue; }
      for (let q = 0; q < 4; q++) t[32 + q] = G[f.toe * 4 + q]; const m = this.low(f, f.sx * tilt, f.sz * tilt, ball), ty = (f.g > 0 && f.cw < 1 ? Math.max(h, f.g + Math.min(h, .04)) : f.g + h) - m + .002, /* 脚下比身体高（台阶、跨过的东西）：抬到刚好过去就行，不把抬脚高度再叠上去 */ ax = tx - e.px - ball[0], az = tz - e.pz - ball[2];
      const A = f.a * 3, mx = (rig.len[f.b] + rig.len[f.c]) * .997, hx = ax - P[A], hz = az - P[A + 2], hh = mx * mx - hx * hx - hz * hz, dn = P[A + 1] - ty - Math.sqrt(Math.max(.02, hh)); f.dn = f.cw > .5 ? dn : 0; if (f.cw > .5 && dn > need) need = dn;
      rig.leg(f.a, f.b, f.c, ax, ty, az, Math.sin(yaw), Math.cos(yaw)); rig.setG(f.c, t, 16); rig.setG(f.toe, t, 32); rig.fkP(f.toe); f.rx = P[c] - q0; f.ry = P[c + 1] - q1; f.rz = P[c + 2] - q2;
    }
    const goal = gr ? Math.min(clamp(low, -.34, 0), need > -9 ? Math.max(this.pelvis - need, K < .05 ? still ? M ? -.13 : -.06 : M === 2 ? -.05 : -9 : -9) : 0) : 0; /* 站着收脚时，另一只脚还落在老远：等它迈过来，不许整个人坐下去够 */ const q0 = this.pelvis; this.pelvis = damp(this.pelvis, Math.max(goal, -.40), goal < this.pelvis ? 30 : gr ? still && M === 0 ? 8 : 2.5 : 9, dt); /* 跑着提速时一只脚够不着，不许两帧里把胯拽下去十厘米：宁可那只脚早离地 */ if (M === 0 && e.sp > 2.5 && this.pelvis < q0) this.pelvis = Math.max(this.pelvis, q0 - .9 * dt);
  }
  /** 锁着的脚离动作里该在的地方多远 */
  private apart(f: Foot, e: LegEnv, cs: number, sn: number) { const P = this.rig.P, i = f.toe * 3, x = P[i] - P[0], z = P[i + 2] - P[2]; return Math.hypot(x * cs + z * sn + P[0] + e.px - f.x, -x * sn + z * cs + P[2] + e.pz - f.z); }
  /** 落脚：靴子压在鞋尖、脚掌、鞋跟里最高的那一点上；骑在台阶沿上就往前挪一点踩实，别插进踢面 */
  private settle(f: Foot, e: LegEnv, yaw: number, ux: number, uz: number) {
    const sx = Math.sin(yaw), sz = Math.cos(yaw), g = this.gr; f.give = .24; const at = (k: number, w = 0) => { e.ground(f.x + sx * k + sz * w, f.z + sz * k - sx * w, g); return Math.abs(g.sx) + Math.abs(g.sz) < .1 ? g.y : -99; };
    for (let n = 0; ; n++) { const y = at(0); if (y < -9) { f.sup = -99; return; } const a = at(.13), b = at(-.25), hi = Math.max(a, b); if (n < 5 && e.sp > .5 && hi > y + .07 && hi < y + .4) { f.x += ux * .06; f.z += uz * .06; f.ex -= ux * .06; f.ez -= uz * .06; f.give += .06; continue; } const side = Math.max(at(.07, .05), at(.07, -.05), at(-.17, .04), at(-.17, -.04)); /* 靴子侧边骑在石头棱上也算 */ f.sup = Math.max(y, Math.min(Math.max(hi, side), y + .25)); f.sy = y; return; }
  }
  private bl = new Float32Array(3);
}
