// 挡雨片和帽子怎么摆。接口：拼装的人在 index.ts 的 cloth() 里用 capeAngles() 代替直接用 Y.o / Y.s，用 hoodSag() 加在帽子的摆角上。
import { clamp, qrot, smooth, type F32 } from './qmath';
import type { Rig } from './rig';
const t = new Float32Array(12);
/** 挡雨片的掀角 o 和侧摆 s，照重力修一遍：人站着时不变；躯干前倾 45 度以上，重力把它压回背上，不再掀成平板；头朝下时往头那边翻下去。
 *  o、s 是弹簧算出来的角（弧度），结果写进 out[0..1]。out[2] 是背面朝上的程度，out[3] 倒立程度 */
export function capeAngles(rig: Rig, o: number, s: number, arm: number, out: F32) {
  const c = rig.id.chest * 4; qrot(t, 0, rig.G, c, 0, 1, 0); qrot(t, 3, rig.G, c, 0, 0, -1); // 胸口的“上”和“背后”
  const up = t[1], back = t[4], flat = smooth(.25, .85, back), inv = smooth(.05, -.75, up);
  out[0] = ((o + arm * .16) * (1 - .86 * flat) * (1 - inv) + inv * clamp(1.1 * -up, 0, .8) * (1 - flat * .5)) * (1 - smooth(.35, .85, -back)) + .02; /* 仰面躺着时压在背下面，掀不起来 */ out[1] = s * (1 - .6 * flat); out[2] = flat; out[3] = inv; return out;
}
/** 倒立、侧躺时帽子往重力方向晃一点（加在 hoodS.x/z 上的偏移，世界方向） */
export function hoodSag(rig: Rig, out: F32) { qrot(t, 0, rig.G, rig.id.head * 4, 0, 1, 0); const k = 1 - smooth(-.2, .75, t[1]); out[0] = -t[0] * .16 * k; out[1] = -t[2] * .16 * k; return out; }
