// 站久了的小动作，和冷了搓手、挡灰、压低护头。动捕段见 assets-src/character/feel.py；拉帽檐、抖雨水、看掌心没有动捕，手臂反解加在动捕的躯干上。
import { ARML, ARMR, BI, HEAD, LEGS, TORSO, blendParts, take, type Body, type Kit, type Out, type Sense, type Take } from './act';
import type { Mini } from './feel_rig';
import { newPose, type Pose } from './rig';
import { clamp, hash, noise1, qrot, smooth, wrap, type F32 } from './qmath';
/** clip 底下垫的动捕，a 从哪一秒开始，len 多长；hand 手写的手臂 */
interface Act { clip: string; a?: number; len?: number; hand?: 'brim' | 'shake' | 'palm'; mir?: boolean }
export const ACTS: Act[] = [{ clip: '' }, { clip: 'f_shift', mir: true }, { clip: 'f_look', mir: true }, { clip: 'f_swing', mir: true }, { clip: 'f_fix', mir: true }, { clip: 'f_cuff', mir: true }, { clip: 'f_shift', a: .6, len: 2.1, hand: 'brim' }, { clip: 'f_shift', a: 1.6, len: 1.9, hand: 'shake' }, { clip: 'f_look', a: 1.2, len: 3.6, hand: 'palm' }, { clip: 'f_cold' }, { clip: 'f_block' }, { clip: 'f_duck' }];
export const COLD = 9, BLOCK = 10, DUCK = 11; const BAG = 8;
export class Idle {
  id = 0; t = 0; mir = 0; /** 这一次的快慢 */ sp = 1; /** 已经做过几个 */ n = 0; /** 站了多久、下一个什么时候 */ wait = 0; next = 5; /** 挡灰、护头要撑多久 */ hold = 1; private P: Pose = newPose(); private w = new Float32Array(5); private q = new Float32Array(8); private bag = new Uint8Array(BAG); private bagN = -1; /** 抽到过的，自检用 */ log: string[] | null = null;
  constructor(private kit: Kit, private m: Mini) { }
  save(o: F32, i: number) { o[i] = this.id; o[i + 1] = this.t; o[i + 2] = this.mir; o[i + 3] = this.sp; o[i + 4] = this.n; o[i + 5] = this.wait; o[i + 6] = this.next; o[i + 7] = this.hold; }
  load(o: F32, i: number) { this.id = o[i]; this.t = o[i + 1]; this.mir = o[i + 2]; this.sp = o[i + 3]; this.n = o[i + 4]; this.wait = o[i + 5]; this.next = o[i + 6]; this.hold = o[i + 7]; }
  reset() { this.id = 0; this.wait = 0; this.next = 5; }
  private play(id: number, mir: number, sp: number) { this.id = id; this.t = 0; this.mir = mir; this.sp = sp; }
  stop(cut = .13) { if (this.id) { this.id = 0; this.kit.cut(cut); } this.wait = 0; }
  /** 洗牌袋：一袋八个各出一次，两袋相接也不重样。只由第几个（n）决定，倒流回去再走一遍还是同一串 */
  private draw() { const n = this.n++, r = Math.floor(n / BAG), b = this.bag; if (r !== this.bagN) { this.bagN = r; const fill = (k: number) => { for (let i = 0; i < BAG; i++) b[i] = i + 1; for (let i = BAG - 1; i > 0; i--) { const j = Math.floor(hash(k * 31.7 + i * 7.1) * (i + 1)), x = b[i]; b[i] = b[j]; b[j] = x; } }; let prev = 0; if (r > 0) { fill(r - 1); prev = b[BAG - 1]; } fill(r); if (b[0] === prev) { b[0] = b[3]; b[3] = prev; } } return b[n % BAG]; }
  guard(id: number, mir: number, hold: number) { if (this.id === id) { this.hold = Math.max(this.hold, this.t + hold * .6); return; } this.play(id, mir, 1); this.hold = hold; this.wait = 0; this.kit.cut(.08); }
  /** still 站着没事；cold 冷不冷 0..1 */
  tick(dt: number, still: boolean, cold: number) {
    if (this.id) { const c = this.kit.rig.clips[ACTS[this.id].clip], g = this.id >= BLOCK; this.t += dt * this.sp; if (!g && !still) this.stop(); else if (this.t >= (g ? this.hold + .5 : ACTS[this.id].len ?? c.dur)) { const cut = g ? .1 : .06; this.id = 0; this.kit.cut(cut); this.wait = 0; } return; }
    if (!still) { this.wait = 0; return; } this.wait += dt; const n = this.n; if (this.wait < (cold > .3 ? Math.min(1.4, this.next) : this.next)) return; const u = hash(n * 3.7 + .5), id = cold > .3 ? COLD : this.draw(); if (cold > .3) this.n = n + BAG * 40; this.play(id, ACTS[id].mir && u > .5 ? 1 : 0, .87 + .28 * hash(n * 5.3 + 2)); this.next = 4 + 7 * hash(n * 9.1 + 4); this.log?.push(`${id === COLD ? 'cold' : ACTS[id].hand ?? ACTS[id].clip.slice(2)}${this.mir ? '~' : ''}×${this.sp.toFixed(2)}`); if (id === COLD) this.next = 5 + 5 * u; }
  /** walk 0..1 正在走：只动上身 */
  pose(s: Sense, b: Body, o: Out, k: number) {
    if (!this.id || k <= .01) return; const A = ACTS[this.id], P = this.P, w = this.w, m = this.m, t = this.t, c = this.kit.rig.clips[A.clip] as Take, g = this.id >= BLOCK;
    if (g) { const d = this.hold, on = smooth(0, .20, t) * (1 - smooth(d, d + .5, t)), u = Math.min(1, t / .32), at = this.id === BLOCK ? .22 + .33 * u + .08 * Math.sin(t * 2.3) : .25 + .55 * u + .05 * Math.sin(t * 3.1); take(this.kit.rig, c, at, P); if (this.mir) m.mirror(P); const a = on * k; w[LEGS] = 0; w[TORSO] = a * (this.id === DUCK ? .75 : .35); w[HEAD] = a * .75; w[ARML] = w[ARMR] = a; if (this.id === BLOCK) w[this.mir ? ARML : ARMR] = a * .3; blendParts(o.p, P, w); o.drop += a * (this.id === DUCK ? .20 : .05); o.lookW *= 1 - a * .7; return; }
    take(this.kit.rig, c, (A.a ?? 0) + t, P); if (this.mir) m.mirror(P); const len = A.len ?? c.dur, e = A.hand ? smooth(0, .3, t) * (1 - smooth(len - .35, len, t)) : 1; w.fill(e * k); blendParts(o.p, P, w); o.lookW *= .35; if (!A.hand) return;
    const p = o.p, r = this.mir ? BI.uparmL : BI.uparmR, sg = this.mir ? 1 : -1, H = r + 2, q = this.q; m.fk(p, b.heading); const sh = Math.sin(b.heading), ch = Math.cos(b.heading), L = (x: number, y: number, z: number, i: number) => { q[i] = x * ch + z * sh; q[i + 1] = y; q[i + 2] = -x * sh + z * ch; };
    if (A.hand === 'brim') { // 手伸到帽檐，捏住往下一拽，头跟着点一下
      const on = smooth(.05, .55, t) * (1 - smooth(1.25, 1.85, t)), tug = smooth(.62, .80, t) * (1 - smooth(.98, 1.3, t)); m.turn(p, BI.neck, 1, 0, 0, tug * .10); m.turn(p, BI.head, 1, 0, 0, tug * .16 + on * .05); m.fk(p, b.heading); const h = BI.head * 3; qrot(q, 0, m.G, BI.head * 4, sg * .055, .150 - tug * .022, .150); const X = m.P[h] + q[0], Y = m.P[h + 1] + q[1], Z = m.P[h + 2] + q[2]; L(sg * .55, -.8, .2, 3); m.reach(p, r, X + sg * .07 * ch + .03 * sh, Y - .115, Z - sg * .07 * sh + .03 * ch, q[3], q[4], q[5], .30 * on, on); L(-sg * .45, .86, -.12, 0); L(-sg * .3, -.1, -1, 3); m.palm(p, H, -sg > 0 ? -1 : 1, q[0], q[1], q[2], q[3], q[4], q[5], on); this.hand(o, sg, .35 + .3 * tug, .42 + .2 * tug, .15, on); return; }
    if (A.hand === 'shake') { // 两手往外一甩、再抖两下，肩膀跟着抖
      const on = smooth(0, .28, t) * (1 - smooth(1.25, 1.75, t)), sk = Math.sin((t - .3) * 27) * smooth(.28, .4, t) * Math.exp(-Math.max(0, t - .4) * 2.4); m.turn(p, BI.spine2, 0, 1, 0, sk * .05); m.turn(p, BI.chest, 0, 1, 0, sk * .06); m.turn(p, BI.neck, 1, 0, 0, on * .12); m.fk(p, b.heading); for (let i = 0; i < 2; i++) { const a = i ? BI.uparmR : BI.uparmL, z = i ? -1 : 1, S = a * 3, f = i ? sk : -sk * .9, lag = i ? 1 : .8; L(z * (.13 + .05 * on), -.40 + .035 * f, .24 + .05 * lag, 0); L(z * .5, -.6, -.5, 3); m.reach(p, a, m.P[S] + q[0], m.P[S + 1] + q[1], m.P[S + 2] + q[2], q[3], q[4], q[5], .25 * on, on * lag); L(z * .12, -.55 - f * .55, .85, 0); L(-z * .35, -1, -.2, 3); m.palm(p, a + 2, z, q[0], q[1], q[2], q[3], q[4], q[5], on * lag); this.hand(o, z, .25, .22 + .15 * f, .35, on); } return; }
    // 看掌心：右手翻过来端在胸前，手指慢慢收一下再张开
    const on = smooth(.05, .75, t) * (1 - smooth(2.7, 3.45, t)), cl = smooth(1.2, 1.9, t) * (1 - smooth(2.1, 2.6, t)); m.turn(p, BI.neck, 1, 0, 0, on * .22); m.turn(p, BI.head, 1, 0, 0, on * .24); m.turn(p, BI.head, 0, 1, 0, sg * on * .14); m.fk(p, b.heading); const S = r * 3, n = noise1(t * 1.7, 61) * .008; L(-sg * .05, -.255 + n, .315, 0); L(sg * .35, -1, -.1, 3); m.reach(p, r, m.P[S] + q[0], m.P[S + 1] + q[1], m.P[S + 2] + q[2], q[3], q[4], q[5], .2 * on, on); L(-sg * .55, .18, .82, 0); L(-sg * .1, .93, -.36, 3); m.palm(p, H, sg, q[0], q[1], q[2], q[3], q[4], q[5], on); this.hand(o, sg, .15 + .5 * cl, .16 + .55 * cl, .35 * (1 - cl), on); void s; void clamp; void wrap;
  }
  /** 手指：sg 1 左 -1 右；拇指、四指、张开 */
  private hand(o: Out, sg: number, th: number, cu: number, sp: number, w: number) { const i = sg < 0 ? 24 : 27, x = o.x; x[i] += (th - x[i]) * w; x[i + 1] += (cu - x[i + 1]) * w; x[i + 2] += (sp - x[i + 2]) * w; }
}
