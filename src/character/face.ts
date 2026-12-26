// 新主角的脸：眨眼、转眼珠、笑和眯眼。全在顶点着色器里动（look_gal.ts 的 GU），这里每帧只算几个数。模型里没有表情位移或眼球中心时照样算，着色器那头不用，不报错。
import type { Ctx } from '../core/contracts';
import { GU } from './look_gal';
import { clamp, damp, noise1, smooth, type F32 } from './qmath';
import type { Rig } from './rig';

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }, CELL = 4.4, SHUT = .15;
export class Face {
  private smile = 0; private squint = 0; private angry = 0; private open = 0; private jolt = 0; private yaw = 0; private pitch = 0; private t = new Float32Array(4); private q = new Float32Array(4); private want = { smile: -1, squint: 0, angry: -1, open: -1, yaw: 0, pitch: 0, w: 0 };
  /** calm：写实脸平时只带一点点笑，动漫脸多一些 */ constructor(ctx: Ctx, private rig: Rig, private calm = false) { ctx.bus.on('explosion', e => { if (ctx.time.rewinding) return; const p = ctx.player?.pos; if (!p) return; const d = Math.hypot(e.pos[0] - p.x, e.pos[1] - p.y - 1.5, e.pos[2] - p.z); this.jolt = Math.max(this.jolt, e.strength * smooth(38, 6, d)); }); }
  /** 指定表情，每样 0..1，笑、生气、张嘴写 -1 还给自动：平时带一点笑，施法时收住笑、眉眼认真起来，挨炸时咧嘴眯眼 */
  mood(smile: number, squint = 0, angry = -1, open = -1) { Object.assign(this.want, { smile, squint, angry, open }); }
  /** 指定看哪：相对头的偏角（弧度，正 = 她的左边、上面），w 几成；w = 0 还给自动 */
  look(yaw: number, pitch: number, w = 1) { this.want.yaw = yaw; this.want.pitch = pitch; this.want.w = w; }
  /** aimY aimP 准星方向；busy 正在施法几成；hairV 头发多快 */
  step(dt: number, clock: number, low: boolean, aimY: number, aimP: number, busy: number, hairV: number) {
    const F = GU.uFace.value, { want: W, t, q, rig } = this; GU.uHairV.value = low ? 0 : clamp(hairV / 5, 0, 1); if (low) { F.set(0, this.calm ? .10 : .25, 0, 0); GU.uGaze.value.set(0, 0); return; }
    this.jolt = Math.max(0, this.jolt - dt * 1.6); this.smile = damp(this.smile, W.smile >= 0 ? W.smile : (this.calm ? .10 : .30) * (1 - busy) + .04, 5, dt); this.squint = damp(this.squint, Math.max(W.squint, Math.min(1, this.jolt * 1.5) * .42), this.jolt > this.squint ? 30 : 6, dt);
    this.angry = damp(this.angry, W.angry >= 0 ? W.angry : Math.max(.45 * busy, .5 * Math.min(1, this.jolt)), 9, dt); this.open = damp(this.open, W.open >= 0 ? W.open : .45 * smooth(.35, 1, this.jolt), 12, dt);
    // 眨眼只由时间决定，不存状态：每 4.4 秒一格，格里挑一个时刻，五分之一的时候连眨两下
    const i = Math.floor(clock / CELL), at = clock - i * CELL - hash(i) * (CELL - .6), lid = (a: number) => (a < 0 || a > SHUT ? 0 : a < SHUT * .4 ? smooth(0, SHUT * .4, a) : 1 - smooth(SHUT * .4, SHUT, a)), blink = Math.max(lid(at), hash(i + .5) < .2 ? lid(at - .24) : 0); F.set(Math.max(blink, this.squint), this.smile * (1 - .8 * this.squint), this.angry, this.open);
    // 眼珠先于头转到准星那边；准星在脑后（镜头看着脸）就不管，自己小幅扫视
    rig.delta(rig.id.head, q, 0); const cp = Math.cos(aimP), x = -Math.sin(aimY) * cp, y = Math.sin(aimP), z = -Math.cos(aimY) * cp; inv(q, x, y, z, t); const w = smooth(.25, .7, t[2]), k = Math.floor(clock * 1.3 + noise1(clock * .7, 3) * .4), ry = (hash(k) - .5) * .22, rp = (hash(k + 9.7) - .5) * .10; let ty = Math.atan2(t[0], Math.max(.05, t[2])) * w + ry * (1 - w * .6), tp = Math.asin(clamp(t[1], -1, 1)) * w + rp * (1 - w * .6); ty += (W.yaw - ty) * W.w; tp += (W.pitch - tp) * W.w;
    this.yaw = damp(this.yaw, clamp(ty, -.30, .30), 26, dt); this.pitch = damp(this.pitch, clamp(tp, -.16, .14), 26, dt); GU.uGaze.value.set(this.yaw, this.pitch);
  }
}
/** 把世界方向转进 q 的局部 */
function inv(q: F32, x: number, y: number, z: number, o: F32) { const a = -q[0], b = -q[1], c = -q[2], w = q[3], u = 2 * (b * z - c * y), v = 2 * (c * x - a * z), k = 2 * (a * y - b * x); o[0] = x + w * u + b * k - c * v; o[1] = y + w * v + c * u - a * k; o[2] = z + w * k + a * v - b * u; }
