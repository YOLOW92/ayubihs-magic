// 施法手势：在走跑动作之上叠加双手目标、躯干扭转、下蹲、手指。坐标是"右、上、前"，原点在两肩中间，朝瞄准方向。
// 关键帧之间平滑插值，再过一层弹簧，手会有一点过冲和余韵。
import { clamp, smooth } from './qmath';
/** 0-2 右手位置 3-5 右手指向 6-8 右掌朝向 9 权重；10-19 左手同样；20 扭转(弧度，正=右肩向前) 21 前倾 22 下蹲(米) 23 低头 24-26 右手指(拇指、四指、张开) 27-29 左手指 30 俯仰跟随 31 手贴地 32 单膝跪地 33 胯前倾 34 向右侧倾 */
export const GN = 35;
type K = Partial<{ rh: number[]; rf: number[]; rp: number[]; rw: number; lh: number[]; lf: number[]; lp: number[]; lw: number; twist: number; lean: number; crouch: number; nod: number; rc: number[]; lc: number[]; aim: number; floor: number; kneel: number; tilt: number; roll: number }>;
const base: Required<K> = { rh: [.24, -.42, .12], rf: [.05, -1, .25], rp: [-1, 0, .1], rw: 0, lh: [-.24, -.42, .12], lf: [-.05, -1, .25], lp: [1, 0, .1], lw: 0, twist: 0, lean: 0, crouch: 0, nod: 0, rc: [.15, .28, .1], lc: [.15, .28, .1], aim: 0, floor: 0, kneel: 0, tilt: 0, roll: 0 };
const pack = (k: K) => { const b = { ...base, ...k }; return new Float32Array([...b.rh, ...b.rf, ...b.rp, b.rw, ...b.lh, ...b.lf, ...b.lp, b.lw, b.twist, b.lean, b.crouch, b.nod, ...b.rc, ...b.lc, b.aim, b.floor, b.kneel, b.tilt, b.roll]); };
export type PoseName = 'idle' | 'cast' | 'hold' | 'slam' | 'raise' | 'rewind' | 'hover' | 'guard';
interface Def { keys: [number, Float32Array][]; loop?: boolean; end: number }
const REST = pack({});
// 右掌前推：先收到胸侧，再顶出去，停一下，松下来。手稍偏右，从背后也看得见
const back = pack({ rh: [.31, -.13, .10], rf: [-.1, .75, .65], rp: [.0, -.35, 1], rw: .9, lh: [-.30, -.34, .06], lf: [-.2, -.9, .4], lp: [.8, -.5, .1], lw: .35, twist: -.34, lean: -.04, crouch: .035, rc: [.3, .45, .1], aim: .5 });
const push = pack({ rh: [.25, .05, .50], rf: [-.06, .97, .22], rp: [.02, .08, 1], rw: 1, lh: [-.29, -.41, -.14], lf: [-.25, -.95, -.05], lp: [.6, -.3, -.7], lw: .7, twist: .42, lean: .12, crouch: .055, rc: [.02, .03, .9], lc: [.2, .45, .2], aim: 1 });
const push2 = pack({ rh: [.27, .06, .45], rf: [-.10, .98, .1], rp: [.02, .18, 1], rw: 1, lh: [-.28, -.42, -.09], lf: [-.2, -.97, 0], lp: [.7, -.2, -.6], lw: .55, twist: .28, lean: .06, crouch: .035, rc: [.08, .12, .7], lc: [.2, .4, .2], aim: 1 });
// 单手抬起保持；weight 越大五指收得越紧（握拳收拢）。手举在右肩外侧，背后看剪影清楚
const hold = pack({ rh: [.42, .11, .39], rf: [.06, .92, .38], rp: [-.08, .1, 1], rw: 1, lh: [-.31, -.31, .06], lf: [-.15, -.8, .55], lp: [.55, -.8, .2], lw: .6, twist: .12, lean: .02, crouch: .02, nod: -.04, rc: [.10, .14, .9], lc: [.15, .3, .4], aim: 1 });
const fist = pack({ rh: [.41, .14, .27], rf: [-.10, .86, .48], rp: [-.72, .10, -.55], rw: 1, lh: [-.31, -.27, .08], lf: [0, -.7, .7], lp: [.6, -.75, .1], lw: .7, twist: .02, lean: .05, crouch: .05, nod: .02, rc: [1, 1, 0], lc: [.7, .8, 0], aim: .8 });
// 双手上举：先沉一下把东西兜住，再一口气托过头顶，掌心朝天
const raise0 = pack({ rh: [.34, -.40, .24], rf: [.25, -.25, .93], rp: [-.1, .95, .25], rw: 1, lh: [-.34, -.40, .24], lf: [-.25, -.25, .93], lp: [.1, .95, .25], lw: 1, lean: .14, crouch: .14, nod: .16, tilt: .06, rc: [.2, .3, .3], lc: [.2, .3, .3], aim: .1 });
const raise1 = pack({ rh: [.37, .52, .13], rf: [.42, .62, -.50], rp: [-.10, .72, .55], rw: 1, lh: [-.37, .52, .11], lf: [-.42, .62, -.50], lp: [.10, .72, .55], lw: 1, lean: -.16, crouch: -.012, nod: -.34, rc: [.05, .10, 1], lc: [.05, .10, 1], aim: .1 });
// 单膝跪地拍地：右手高举过头，整个人砸下去，右掌贴地，左肘撑在膝上
const slam0 = pack({ rh: [.30, .47, .10], rf: [-.05, .9, .1], rp: [.05, -.2, 1], rw: 1, lh: [-.36, -.06, .26], lf: [-.2, .2, .95], lp: [.3, -.9, .1], lw: .8, twist: -.30, lean: -.12, crouch: -.015, nod: -.08, rc: [.1, .12, .8], lc: [.2, .3, .3] });
const slam1 = pack({ rh: [.10, -1, .30], rf: [-.12, -.10, 1], rp: [0, -1, -.05], rw: 1, lh: [-.34, -.22, .22], lf: [.45, -.45, .75], lp: [.1, -1, -.1], lw: .9, twist: .50, lean: .74, crouch: .53, nod: -.72, rc: [.05, .04, 1], lc: [.3, .5, .2], floor: 1, kneel: 1, tilt: .46, roll: .30 });
const slam2 = pack({ rh: [.18, -.36, .26], rf: [.05, -.8, .6], rp: [-.6, -.8, 0], rw: .8, lh: [-.30, -.34, .22], lf: [.1, -.7, .7], lp: [.5, -.8, -.1], lw: .7, twist: .16, lean: .30, crouch: .24, nod: -.10, rc: [.2, .3, .4], lc: [.25, .4, .2], kneel: .18, tilt: .16 });
// 倒流：抬左手到脸前，掌心朝自己，像拧一个很沉的旋钮；右手在胯侧往下按住。拧到头松开指头，回来再抓一把
const RR = { rh: [.31, -.38, .10], rf: [.35, -.15, .9], rp: [-.1, -1, .1], rw: .75, rc: [.2, .3, .7] };
const rew0 = pack({ lh: [-.04, .05, .40], lf: [.52, .80, .20], lp: [.10, .15, -1], lw: 1, ...RR, twist: .20, lean: .05, crouch: .03, nod: .04, lc: [.30, .34, .7], aim: .5 });
const rew1 = pack({ lh: [-.10, .08, .42], lf: [-.10, 1, .12], lp: [.05, .1, -1], lw: 1, ...RR, twist: .06, lean: .04, crouch: .05, nod: .03, lc: [.42, .52, .5], aim: .5 });
const rew2 = pack({ lh: [-.24, .04, .38], lf: [-.86, .46, .22], lp: [-.05, .25, -1], lw: 1, ...RR, rh: [.33, -.36, .02], twist: -.26, lean: -.02, crouch: .07, nod: 0, roll: -.05, lc: [.50, .60, .4], aim: .5 });
// 浮空：上升时两手在胯侧往下压；缓降时两臂张开兜着风。中间按 mix 过渡
const hovUp = pack({ rh: [.33, -.40, -.05], rf: [.45, -.42, .75], rp: [.10, -1, -.25], rw: 1, lh: [-.34, -.38, -.08], lf: [-.48, -.42, .72], lp: [-.10, -1, -.25], lw: 1, lean: .06, nod: -.10, rc: [.06, .10, .9], lc: [.06, .10, .9] });
const hovDn = pack({ rh: [.46, -.20, .10], rf: [.62, .12, .75], rp: [.15, -1, .15], rw: 1, lh: [-.47, -.17, .05], lf: [-.68, .12, .70], lp: [-.15, -1, .15], lw: 1, lean: -.05, nod: .10, rc: [.10, .16, .8], lc: [.10, .16, .8] });
// 护脸：两只小臂交叉挡在脸前，含胸，重心压低。朝向由外面按来的方向定
const guard = pack({ rh: [.05, .15, .27], rf: [-.55, .80, .05], rp: [.35, .05, .9], rw: 1, lh: [-.10, .09, .30], lf: [.50, .85, .05], lp: [-.30, .05, .95], lw: 1, lean: .10, crouch: .10, nod: .42, rc: [.35, .5, .2], lc: [.35, .5, .2] });
const DEF: Record<PoseName, Def> = {
  idle: { keys: [[0, REST]], end: Infinity }, cast: { keys: [[0, back], [.035, back], [.11, push], [.26, push], [.5, push2], [.85, push2]], end: .85 }, hold: { keys: [[0, hold]], end: Infinity }, slam: { keys: [[0, slam0], [.15, slam0], [.29, slam1], [1.0, slam1], [1.35, slam2]], end: 1.40 },
  raise: { keys: [[0, raise0], [.14, raise0], [.62, raise1]], end: Infinity }, rewind: { keys: [[0, rew0], [.65, rew1], [1.30, rew2], [1.42, rew2], [1.8, rew0]], loop: true, end: Infinity }, hover: { keys: [[0, hovUp]], end: Infinity }, guard: { keys: [[0, guard], [.42, guard]], end: .46 },
};
/** 弹簧：位置跟得快一点，躯干慢一点 */
const FQ = new Float32Array(GN).fill(3.6), ZT = new Float32Array(GN).fill(.72); for (const i of [9, 19]) { FQ[i] = 3.2; ZT[i] = 1; } for (const i of [20, 21, 22, 23, 32, 33, 34]) { FQ[i] = 2.5; ZT[i] = .85; } for (let i = 24; i < 30; i++) { FQ[i] = 4.2; ZT[i] = .9; } FQ[30] = FQ[31] = 3; ZT[30] = ZT[31] = ZT[32] = 1;
const FAST: Partial<Record<PoseName, number>> = { cast: 1.55, slam: 1.75, guard: 1.9 };
export class Gestures {
  name: PoseName = 'idle'; age = 0; weight = 1; /** 浮空：0 上升 1 下降 */ mix = 0; /** 空中拍地：停在举手那一刻等落地 */ wait = false; /** 每次重新起手加一 */ serial = 0; /** 地裂、碎城贴地 0.45 秒后就放开双脚（新施法层开着时由它打开） */ early = false; /** 每步算完后叫一声：倒带时身体不走施法层，双手和手指靠它更新 */ after: ((dt: number) => void) | null = null; readonly x = new Float32Array(REST); private v = new Float32Array(GN); private tg = new Float32Array(GN); private clock = 0;
  /** 一次性动作（cast、slam）重复调用会重新起手；持续动作重复调用只更新 weight */
  set(n: PoseName, w = 1) { const once = n === 'cast' || n === 'slam' || n === 'guard'; if (n !== this.name || (once && this.age > .22)) { this.name = n; this.age = 0; this.serial++; if (n === 'cast' || n === 'slam') { const k = DEF[n].keys[0][1]; for (let i = 0; i < 20; i++) if (this.x[9] < .3 || i === 9) this.v[i] += (k[i] - this.x[i]) * 9; } } this.weight = w; }
  /** 正在占用上半身的程度 */
  get active() { return Math.max(this.x[9], this.x[19] * .6); }
  /** 脚下是否该停住 */
  get plant() { return this.name === 'slam' && this.age < (this.early ? .74 : 1.3); }
  update(dt: number) {
    this.clock += dt; this.age += dt; if (this.wait) this.age = Math.min(this.age, .14); let d = DEF[this.name]; if (this.age > d.end) { this.name = 'idle'; this.age = 0; d = DEF.idle; } const T = this.tg, ks = d.keys, c = this.clock; let t = this.age; if (d.loop) t %= ks[ks.length - 1][0];
    let i = 0; while (i < ks.length - 2 && ks[i + 1][0] <= t) i++; const a = ks[i], b = ks[Math.min(i + 1, ks.length - 1)], u = b[0] > a[0] ? smooth(a[0], b[0], t) : 0; for (let k = 0; k < GN; k++) T[k] = a[1][k] + (b[1][k] - a[1][k]) * u;
    if (this.name === 'hold') { const w = clamp(this.weight, 0, 1), e = w * w * (3 - 2 * w); for (let k = 0; k < GN; k++) T[k] += (fist[k] - T[k]) * e; T[0] += Math.sin(c * 2.1) * .012; T[1] += Math.sin(c * 1.7 + 1) * .014; T[2] += e * Math.sin(c * 31) * .0022; T[24] += Math.sin(c * 2.6) * .05 * (1 - e); T[25] += Math.sin(c * 2.2 + 2) * .06 * (1 - e); }
    if (this.name === 'raise') { T[1] += Math.sin(c * 1.9) * .012; T[11] += Math.sin(c * 1.9 + .6) * .012; T[0] += Math.sin(c * 1.3) * .015; T[10] += Math.sin(c * 1.4 + 2) * .015; }
    if (this.name === 'hover') { for (let k = 0; k < GN; k++) T[k] += (hovDn[k] - T[k]) * this.mix; T[1] += Math.sin(c * 1.7) * .018; T[11] += Math.sin(c * 1.55 + 1) * .018; T[0] += Math.sin(c * 1.1) * .012; T[10] += Math.sin(c * 1.2 + 2) * .012; }
    if (this.name === 'guard') for (let k = 0; k < GN; k++) if (k > 19 && k < 24) T[k] *= this.weight; else if (k === 9 || k === 19) T[k] *= Math.min(1, this.weight * 1.4);
    // 权重低时手的目标直接贴上去，免得从别处飞过来
    const sub = Math.max(1, Math.ceil(dt * 120)), h = dt / sub, fast = FAST[this.name] ?? 1; for (let s = 0; s < sub; s++) for (let k = 0; k < GN; k++) { const w = 6.2832 * FQ[k] * (k < 20 || k > 30 ? fast : fast > 1.6 ? fast * .95 : 1); this.v[k] += ((T[k] - this.x[k]) * w * w - 2 * ZT[k] * w * this.v[k]) * h; this.x[k] += this.v[k] * h; }
    if (this.x[9] < 0) this.x[9] = 0; if (this.x[19] < 0) this.x[19] = 0; if (this.x[9] > 1) this.x[9] = 1; if (this.x[19] > 1) this.x[19] = 1; this.after?.(dt);
  }
}
