// 施法手势：在走跑动作之上叠加双手目标、躯干扭转、下蹲、手指。坐标是"右、上、前"，原点在两肩中间，朝瞄准方向。
// 关键帧之间平滑插值，再过一层弹簧，手会有一点过冲和余韵。
import { clamp, smooth } from './qmath';
/** 0-2 右手位置 3-5 右手指向 6-8 右掌朝向 9 权重；10-19 左手同样；20 扭转(弧度，正=右肩向前) 21 前倾 22 下蹲(米) 23 低头 24-26 右手指(拇指、四指、张开) 27-29 左手指 30 俯仰跟随 31 手贴地 32 掌离地高度基准 */
export const GN = 33;
type K = Partial<{ rh: number[]; rf: number[]; rp: number[]; rw: number; lh: number[]; lf: number[]; lp: number[]; lw: number; twist: number; lean: number; crouch: number; nod: number; rc: number[]; lc: number[]; aim: number; floor: number }>;
const base: Required<K> = { rh: [.24, -.42, .12], rf: [.05, -1, .25], rp: [-1, 0, .1], rw: 0, lh: [-.24, -.42, .12], lf: [-.05, -1, .25], lp: [1, 0, .1], lw: 0, twist: 0, lean: 0, crouch: 0, nod: 0, rc: [.15, .28, .1], lc: [.15, .28, .1], aim: 0, floor: 0 };
const pack = (k: K) => { const b = { ...base, ...k }; return new Float32Array([...b.rh, ...b.rf, ...b.rp, b.rw, ...b.lh, ...b.lf, ...b.lp, b.lw, b.twist, b.lean, b.crouch, b.nod, ...b.rc, ...b.lc, b.aim, b.floor, 0]); };
export type PoseName = 'idle' | 'cast' | 'hold' | 'slam' | 'raise' | 'rewind' | 'hover';
interface Def { keys: [number, Float32Array][]; loop?: boolean; end: number }
const REST = pack({});
// 右掌前推：先收到胸侧，再顶出去，停一下，松下来
const back = pack({ rh: [.27, -.16, .13], rf: [-.1, .75, .65], rp: [.0, -.35, 1], rw: .85, lh: [-.30, -.34, .06], lf: [-.2, -.9, .4], lp: [.8, -.5, .1], lw: .35, twist: -.30, lean: -.03, crouch: .035, rc: [.3, .45, .1], aim: .5 });
const push = pack({ rh: [.13, .015, .52], rf: [-.12, .97, .22], rp: [.02, .08, 1], rw: 1, lh: [-.33, -.36, -.13], lf: [-.35, -.9, -.1], lp: [.6, -.3, -.7], lw: .7, twist: .40, lean: .12, crouch: .055, rc: [.02, .03, .9], lc: [.2, .45, .2], aim: 1 });
const push2 = pack({ rh: [.155, .035, .455], rf: [-.15, .98, .1], rp: [.02, .18, 1], rw: 1, lh: [-.31, -.38, -.08], lf: [-.3, -.95, 0], lp: [.7, -.2, -.6], lw: .55, twist: .28, lean: .06, crouch: .035, rc: [.08, .12, .7], lc: [.2, .4, .2], aim: 1 });
// 单手抬起保持；weight 越大五指收得越紧（握拳收拢）
const hold = pack({ rh: [.17, .035, .44], rf: [-.18, .85, .5], rp: [-.05, .1, 1], rw: 1, lh: [-.30, -.30, .10], lf: [-.1, -.75, .65], lp: [.55, -.8, .2], lw: .6, twist: .16, lean: .03, crouch: .02, rc: [.12, .16, .8], lc: [.15, .3, .4], aim: 1 });
const fist = pack({ rh: [.17, .02, .37], rf: [-.35, .35, .87], rp: [-.25, -.95, .1], rw: 1, lh: [-.29, -.27, .13], lf: [0, -.6, .8], lp: [.5, -.85, .1], lw: .7, twist: .06, lean: .06, crouch: .05, rc: [.95, 1, 0], lc: [.4, .6, .1], aim: 1 });
// 双手上举
const raise0 = pack({ rh: [.30, -.38, .22], rf: [.15, -.35, .93], rp: [-.1, .95, .25], rw: 1, lh: [-.30, -.38, .22], lf: [-.15, -.35, .93], lp: [.1, .95, .25], lw: 1, lean: .10, crouch: .10, nod: .12, rc: [.2, .3, .3], lc: [.2, .3, .3], aim: .1 });
const raise1 = pack({ rh: [.35, .30, .30], rf: [.10, .92, .30], rp: [-.18, .25, .95], rw: 1, lh: [-.35, .31, .28], lf: [-.10, .92, .30], lp: [.18, .25, .95], lw: 1, lean: -.10, crouch: 0, nod: -.22, rc: [.06, .10, .9], lc: [.08, .12, .8], aim: .25 });
// 蹲下拍地：右掌落在身前
const slam0 = pack({ rh: [.27, .30, .16], rf: [-.05, .9, .1], rp: [.05, -.2, 1], rw: 1, lh: [-.32, -.10, .22], lf: [-.2, .2, .95], lp: [.3, -.9, .1], lw: .8, twist: -.22, lean: -.08, crouch: -.01, nod: -.05, rc: [.1, .15, .6], lc: [.2, .3, .3] });
const slam1 = pack({ rh: [.12, -1, .40], rf: [-.15, -.12, 1], rp: [0, -1, -.05], rw: 1, lh: [-.24, -.46, .30], lf: [.1, -.5, .85], lp: [.1, -1, -.1], lw: .9, twist: .42, lean: 1.04, crouch: .60, nod: -.50, rc: [.05, .05, 1], lc: [.2, .35, .3], floor: 1 });
// 倒流：反手，掌心朝自己，从左前往右后慢慢牵引
const rew0 = pack({ rh: [-.06, -.02, .47], rf: [-.62, .72, .25], rp: [.25, .1, -1], rw: 1, lh: [-.27, -.33, .16], lf: [.1, -.5, .85], lp: [.4, .9, -.1], lw: .75, twist: .30, lean: .05, crouch: .03, rc: [.10, .22, .5], lc: [.15, .35, .4], aim: .7 });
const rew1 = pack({ rh: [.40, -.06, .36], rf: [-.12, .80, .58], rp: [-.35, .05, -1], rw: 1, lh: [-.29, -.30, .20], lf: [.15, -.35, .92], lp: [.3, .95, -.1], lw: .75, twist: -.14, lean: -.03, crouch: .05, rc: [.22, .48, .3], lc: [.15, .3, .5], aim: .7 });
// 浮空：两臂略张，掌心压着地面
const hov = pack({ rh: [.42, -.33, .06], rf: [.45, -.35, .75], rp: [.05, -1, -.1], rw: .95, lh: [-.43, -.30, .02], lf: [-.5, -.35, .7], lp: [-.05, -1, -.1], lw: .95, lean: .02, rc: [.12, .14, .8], lc: [.12, .14, .8], aim: 0 });
const DEF: Record<PoseName, Def> = {
  idle: { keys: [[0, REST]], end: Infinity }, cast: { keys: [[0, back], [.035, back], [.11, push], [.26, push], [.5, push2], [.85, push2]], end: .85 }, hold: { keys: [[0, hold]], end: Infinity }, slam: { keys: [[0, slam0], [.14, slam0], [.30, slam1], [.95, slam1]], end: .95 },
  raise: { keys: [[0, raise0], [.10, raise0], [.75, raise1]], end: Infinity }, rewind: { keys: [[0, rew0], [1.8, rew1], [3.6, rew0]], loop: true, end: Infinity }, hover: { keys: [[0, hov]], end: Infinity },
};
/** 弹簧：位置跟得快一点，躯干慢一点 */
const FQ = new Float32Array(GN).fill(3.6), ZT = new Float32Array(GN).fill(.72); for (const i of [9, 19]) { FQ[i] = 3.2; ZT[i] = 1; } for (const i of [20, 21, 22, 23]) { FQ[i] = 2.5; ZT[i] = .85; } for (let i = 24; i < 30; i++) { FQ[i] = 4.2; ZT[i] = .9; } FQ[30] = FQ[31] = 3; ZT[30] = ZT[31] = 1;
export class Gestures {
  name: PoseName = 'idle'; age = 0; weight = 1; readonly x = new Float32Array(REST); private v = new Float32Array(GN); private tg = new Float32Array(GN); private lastSet = 0; private clock = 0;
  /** 一次性动作（cast、slam）重复调用会重新起手；持续动作重复调用只更新 weight */
  set(n: PoseName, w = 1) { const once = n === 'cast' || n === 'slam'; if (n !== this.name || (once && this.age > .22)) { this.name = n; this.age = 0; if (n === 'cast' || n === 'slam') { const k = DEF[n].keys[0][1]; for (let i = 0; i < 20; i++) if (this.x[9] < .3 || i === 9) this.v[i] += (k[i] - this.x[i]) * 9; } } this.weight = w; this.lastSet = this.clock; }
  /** 正在占用上半身的程度 */
  get active() { return Math.max(this.x[9], this.x[19] * .6); }
  /** 脚下是否该停住 */
  get plant() { return this.name === 'slam' && this.age < .95; }
  update(dt: number) {
    this.clock += dt; this.age += dt; let d = DEF[this.name]; if (this.age > d.end) { this.name = 'idle'; this.age = 0; d = DEF.idle; } const T = this.tg, ks = d.keys; let t = this.age; if (d.loop) t %= ks[ks.length - 1][0];
    let i = 0; while (i < ks.length - 2 && ks[i + 1][0] <= t) i++; const a = ks[i], b = ks[Math.min(i + 1, ks.length - 1)], u = b[0] > a[0] ? smooth(a[0], b[0], t) : 0; for (let k = 0; k < GN; k++) T[k] = a[1][k] + (b[1][k] - a[1][k]) * u;
    if (this.name === 'hold') { const w = clamp(this.weight, 0, 1), e = w * w * (3 - 2 * w), c = this.clock; for (let k = 0; k < GN; k++) T[k] += (fist[k] - T[k]) * e; T[0] += Math.sin(c * 2.1) * .012; T[1] += Math.sin(c * 1.7 + 1) * .014; T[2] += e * Math.sin(c * 31) * .0022; T[24] += Math.sin(c * 2.6) * .05 * (1 - e); T[25] += Math.sin(c * 2.2 + 2) * .06 * (1 - e); }
    if (this.name === 'raise') { const c = this.clock; T[1] += Math.sin(c * 1.9) * .02; T[11] += Math.sin(c * 1.9 + .6) * .02; }
    // 权重低时手的目标直接贴上去，免得从别处飞过来
    const sub = Math.max(1, Math.ceil(dt * 120)), h = dt / sub; for (let s = 0; s < sub; s++) for (let k = 0; k < GN; k++) { const w = 6.2832 * FQ[k] * (k < 20 && (this.name === 'cast' || this.name === 'slam') ? 1.55 : 1); this.v[k] += ((T[k] - this.x[k]) * w * w - 2 * ZT[k] * w * this.v[k]) * h; this.x[k] += this.v[k] * h; }
    if (this.x[9] < 0) this.x[9] = 0; if (this.x[19] < 0) this.x[19] = 0; if (this.x[9] > 1) this.x[9] = 1; if (this.x[19] > 1) this.x[19] = 1;
  }
}
