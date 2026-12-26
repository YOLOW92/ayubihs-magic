// 挡雨片（新主角是胸前的领结）和帽子（新主角是刘海）怎么摆，wear.ts 用。
import { clamp, qrot, smooth, type F32 } from './qmath';
import type { Rig } from './rig';
const t = new Float32Array(12);
/** 挡雨片的掀角 o 和侧摆 s，照重力修一遍：人站着时不变；躯干前倾 45 度以上，重力把它压回背上，不再掀成平板；头朝下时往头那边翻下去。
 *  side：-1 挂在背后，1 挂在胸前（朝前掀，倒立时少掀一点别糊住脸）。o、s 是弹簧算出来的角（弧度），结果写进 out[0..1]。out[2] 是挂着的那面朝上的程度，out[3] 倒立程度 */
export function capeAngles(rig: Rig, o: number, s: number, arm: number, out: F32, side = -1) {
  const c = rig.id.chest * 4; qrot(t, 0, rig.G, c, 0, 1, 0); qrot(t, 3, rig.G, c, 0, 0, side); // 胸口的“上”和挂着的那一面
  const up = t[1], back = t[4], flat = smooth(.25, .85, back), inv = smooth(.05, -.75, up);
  out[0] = ((o + arm * .16) * (1 - .86 * flat) * (1 - inv) + inv * clamp(1.1 * -up, 0, side < 0 ? .8 : .6) * (1 - flat * .5)) * (1 - smooth(.35, .85, -back)) + .02; /* 仰面躺着时压在背下面，掀不起来 */ out[1] = s * (1 - .6 * flat); out[2] = flat; out[3] = inv; return out;
}
/** 倒立、侧躺时帽子往重力方向晃一点（加在 hoodS.x/z 上的偏移，世界方向），much 是最多晃多少 */
export function hoodSag(rig: Rig, out: F32, much = .16) { qrot(t, 0, rig.G, rig.id.head * 4, 0, 1, 0); const k = 1 - smooth(-.2, .75, t[1]); out[0] = -t[0] * much * k; out[1] = -t[2] * much * k; return out; }
