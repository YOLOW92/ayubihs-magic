// 新主角：垂着的手臂别陷进撑开的裙子里。动捕是照穿雨衣、肩更宽的人做的，手贴着胯边过；这里按裙子静止时的椭圆量，陷进去多少就把整条手臂往外张多少。不在那一带就什么也不做。
import { FLARE } from './dress';
import { clamp, qaxis, qmul, qrot, smooth, type F32 } from './qmath';
import type { ModelJson, Rig } from './rig';

/** 量哪几处：小臂中段、手腕、指根、指尖，各自多粗（再加一点空隙） */
const THICK = [.048, .042, .034, .026];
export class Clear {
  private y: number[]; private rx: number[]; private zf: number[]; private zb: number[]; private t: F32 = new Float32Array(20); private w = 0; private arm: number[]; private mid: number[]; private tip: number[];
  constructor(m: ModelJson, private rig: Rig) { const N = m.skirt.nodes[0], C = N.length, h = rig.bp.subarray(rig.id.hips * 3); this.y = [0, 1, 2].map(j => N[4][j][1] - h[1]); this.rx = [0, 1, 2].map(j => Math.max(...N.map(c => c[j][0])) * FLARE[j] + .012); this.zf = [0, 1, 2].map(j => N[C - 1][j][2] - h[2] + .012); this.zb = [0, 1, 2].map(j => h[2] - N[0][j][2] + .012); this.arm = [rig.id.uparmL, rig.id.uparmR]; this.mid = [rig.id.middle1L, rig.id.middle1R]; this.tip = [rig.id.middle3L, rig.id.middle3R]; }
  /** 手臂定好以后叫。on 这一刻管不管（翻滚、躺着不管） */
  step(dt: number, on: number, still = 0) {
    this.w += (on - this.w) * (1 - Math.exp(-12 * dt)); if (this.w < .01) return; const { rig, t, y: Y, rx, zf, zb } = this, { P, G } = rig, h = rig.id.hips; t[0] = -G[h * 4]; t[1] = -G[h * 4 + 1]; t[2] = -G[h * 4 + 2]; t[3] = G[h * 4 + 3];
    for (let s = 0; s < 2; s++) {
      const ua = this.arm[s], sg = s ? -1 : 1; let a = 0;
      for (let k = 0; k < 4; k++) {
        const i = (k > 2 ? this.tip[s] : k === 2 ? this.mid[s] : ua + 2) * 3, e = (ua + 1) * 3, f = k ? 0 : .5; qrot(t, 4, t, 0, P[i] * (1 - f) + P[e] * f - P[h * 3], P[i + 1] * (1 - f) + P[e + 1] * f - P[h * 3 + 1], P[i + 2] * (1 - f) + P[e + 2] * f - P[h * 3 + 2]);
        const x = t[4] * sg, y = t[5], z = t[6], in_ = smooth(Y[2] - .07, Y[2], y) * smooth(Y[0] + .16, Y[0] + .04, y); if (in_ <= 0) continue; const j = y > Y[1] ? 0 : 1, u = clamp((Y[j] - y) / (Y[j] - Y[j + 1]), 0, 1), R = rx[j] + (rx[j + 1] - rx[j]) * u + THICK[k], Z = (z > 0 ? zf[j] + (zf[j + 1] - zf[j]) * u : zb[j] + (zb[j + 1] - zb[j]) * u) + THICK[k], q = 1 - (z / Z) ** 2; if (q <= 0) continue;
        const need = R * Math.sqrt(q) - x; if (need > 0 && x > -.05) { const l = Math.hypot(P[i] - P[ua * 3], P[i + 1] - P[ua * 3 + 1], P[i + 2] - P[ua * 3 + 2]); a = Math.max(a, need * in_ * smooth(-.05, .05, x) / l); }
      }
      if (still > .01) this.palm(ua, sg, still); if (a < 1e-3) continue; a = Math.min(a, .5) * this.w * sg; qrot(t, 4, G, h * 4, 0, 0, 1); qaxis(t, 8, t[4], t[5], t[6], a); qmul(t, 12, t, 8, G, ua * 4); rig.setG(ua, t, 12); for (let i = ua + 1; i <= ua + 17; i++) rig.fkOne(i);
    }
  }
  /** 站着不动时掌心朝大腿：动捕里手掌朝后外翻着，像展示假人。小臂转一半，手腕转另一半 */
  private palm(ua: number, sg: number, k: number) {
    const { rig, t } = this, { P, G } = rig, e = (ua + 1) * 3, w = (ua + 2) * 3; let x = P[w] - P[e], y = P[w + 1] - P[e + 1], z = P[w + 2] - P[e + 2]; const l = 1 / (Math.hypot(x, y, z) || 1); x *= l; y *= l; z *= l; qrot(t, 4, G, (ua + 2) * 4, 0, -1, 0); qrot(t, 16, G, rig.id.hips * 4, -sg, 0, -.35);
    const u = t[4] * x + t[5] * y + t[6] * z, v = t[16] * x + t[17] * y + t[18] * z, ax = t[4] - x * u, ay = t[5] - y * u, az = t[6] - z * u, bx = t[16] - x * v, by = t[17] - y * v, bz = t[18] - z * v, a = clamp(Math.atan2(x * (ay * bz - az * by) + y * (az * bx - ax * bz) + z * (ax * by - ay * bx), ax * bx + ay * by + az * bz), -1.3, 1.3) * .5 * k;
    for (let j = 1; j < 3; j++) { qaxis(t, 8, x, y, z, a); qmul(t, 12, t, 8, G, (ua + j) * 4); rig.setG(ua + j, t, 12); for (let i = ua + j + 1; i <= ua + 17; i++) rig.fkOne(i); }
  }
}
