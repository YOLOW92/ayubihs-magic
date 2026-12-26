// 新主角的体态：动捕是照穿雨衣、缩着脖子的人做的，脖子前探二十度、肩往前扣，藏在帽子里看不出，换成衬衫就是驼背。这里把颈、胸、肩拨正；站定时再把重心放到左腿，胯和肩朝相反方向斜一点。
// 只是叠在动捕上的几个角，不碰脚：脚由 legs.ts 钉在地上，胯挪了膝盖自己会弯。
import { BI, type Body } from './act';
import { clamp, damp, noise1, smooth } from './qmath';
import type { Pose } from './rig';

/** 脖子相对胸口最多前倾这么多（弧度），再多的收掉九成 */
const NECK = .05;
export class Stance {
  /** 加给躯干的前倾、侧倾；胯侧着抬（左胯高为正）；胯往左、往后挪多少米 */ lean = 0; side = 0; roll = 0; left = 0; back = 0; /** 站定几成 */ still = 0; private good = 1;
  constructor(private add: (b: string, x: number, y: number, z: number, rad: number) => void) { }
  reset() { this.still = 0; }
  /** 刚把动捕穿上骨架、别的还没加的时候叫。up 人立着几成；busy 正在施法几成；speed 走多快；stand 脚是不是站住的；sink 蹲下去多少米 */
  step(dt: number, clock: number, C: Pose, B: Body, up: number, busy: number, speed: number, stand: boolean, sink: number) {
    const { add } = this, tw = (i: number) => 2 * Math.atan2(C[3 + i * 4], C[6 + i * 4]); this.good = damp(this.good, B.held ? 0 : up, 12, dt); const g = this.good, slow = 1 - smooth(2.2, 4.5, speed);
    const to = stand && B.grounded && !B.held && speed < .25 && busy < .02 ? (1 - smooth(.02, .10, sink)) * g : 0; this.still = damp(this.still, to, to > this.still ? 3 : 13, dt); const s = this.still * this.still * (3 - 2 * this.still);
    // 脖子收回来多少，脸就跟着抬多少，但不抬过平视：多出来的由头补回去
    const n = tw(BI.neck), h = tw(BI.head), body = tw(BI.hips) + tw(BI.spine1) + tw(BI.spine2) + tw(BI.chest), d = Math.max(0, n - NECK) * .9 * g, face = body + n + h, lift = clamp(face - .05, 0, d); add('neck', 1, 0, 0, -d); add('head', 1, 0, 0, d - lift);
    // 肩胛往后收、胸廓抬起
    const o = g * (.6 + .4 * slow) * (1 - busy * .6); add('clavL', 0, 1, 0, .13 * o); add('clavR', 0, 1, 0, -.13 * o); add('chest', 1, 0, 0, -.055 * o); add('neck', 1, 0, 0, .03 * o);
    const sway = noise1(clock * .23, 71) * .25 + noise1(clock * .11, 72) * .3; this.lean = -.035 * g * slow * (1 - busy); this.back = .022 * g * slow * (1 - busy) * (1 - smooth(.02, .12, sink)); this.roll = .095 * s * (1 + sway * .4); this.side = -.145 * s * (1 + sway * .3); this.left = .044 * s * (1 + sway * .5); add('neck', 0, 0, 1, .035 * s);
  }
}
