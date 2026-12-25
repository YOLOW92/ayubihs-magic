// 五指分开的手：每根手指自己的弯曲量，各追各的（弹簧快慢不同），所以张开、收拢时指尖有先后，不是一只僵手。
// 写的是 rig.L 里两只手 30 节手指，在 index.ts 的 rig.fk() 之前调用。
import { clamp, noise1, qaxis, qmul, qnlerp, smooth, type F32 } from './qmath';
import type { Rig } from './rig';
/** 一只手的样子：拇指、食、中、无名、小指的弯曲 0..1，张开 0..1 */
export type HandPose = readonly [number, number, number, number, number, number];
export const HANDS = {
  rest: [.15, .22, .28, .33, .38, .12], open: [.02, .0, .02, .03, .06, 1], flat: [.12, .02, .02, .04, .08, .75], push: [.05, .02, .05, .08, .12, .85], soft: [.12, .10, .17, .24, .30, .5], cup: [.25, .30, .34, .38, .42, .55], claw: [.38, .46, .50, .53, .56, .9], fist: [1, 1, 1, 1, 1, 0], sword: [.85, .0, .0, .95, 1, .0], knob: [.42, .34, .42, .50, .56, .7],
} satisfies Record<string, HandPose>;
export type HandName = keyof typeof HANDS;
const FN = ['thumb', 'index', 'middle', 'ring', 'pinky'], N = 12;
/** 握紧时拇指横压在食指中指外侧（由 check.ts 的 thumb 求出来） */
const TH = [-.0581, -.4693, .1779, .863, .268, 1.12];
export class Hands {
  /** 0–5 右手，6–11 左手，次序同 HandPose */
  readonly x = new Float32Array(N); private v = new Float32Array(N); private g = new Float32Array(N); private id = new Int16Array(30); private ax: F32 = new Float32Array(90); private t: F32 = new Float32Array(24);
  constructor(private rig: Rig) {
    ['L', 'R'].forEach((s, h) => FN.forEach((f, i) => { for (let j = 0; j < 3; j++) { const o = h * 15 + i * 3 + j, c = rig.id[f + Math.min(j + 2, 3) + s] * 3, x = rig.off[c], z = rig.off[c + 2], l = Math.hypot(x, z) || 1, g = x > 0 ? 1 : -1; this.id[o] = rig.id[f + (j + 1) + s]; this.ax[o * 3] = -z / l * g; this.ax[o * 3 + 2] = x / l * g; } }));
    this.set('rest', 'rest'); this.x.set(this.g);
  }
  set(r: HandName, l: HandName) { const a = HANDS[r], b = HANDS[l]; for (let i = 0; i < 6; i++) { this.g[i] = a[i]; this.g[i + 6] = b[i]; } }
  /** 闲置小动作盖上来的手指，格式见 act.ts 的 Out.fing */
  lay(f: F32) { for (let h = 0; h < 8; h += 4) { const w = f[h + 3]; if (w < .01) continue; const o = h ? 6 : 0; for (let i = 0; i < 6; i++) { const to = i === 0 ? f[h] : i === 5 ? f[h + 2] : clamp(f[h + 1] + (i - 2.5) * .05, 0, 1); this.g[o + i] += (to - this.g[o + i]) * w; } } }
  raw(r: ArrayLike<number>, l: ArrayLike<number>) { for (let i = 0; i < 6; i++) { this.g[i] = r[i]; this.g[i + 6] = l[i]; } }
  /** clench 跑起来手会攥一点；shake 蓄力时指尖发颤；fast 出手那一下弹开得快 */
  step(dt: number, clock: number, clench: number, shake: number, fast: number) {
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n; for (let i = 0; i < N; i++) { const f = i % 6; let to = this.g[i]; if (f < 5) to += clench * (1 - to) * .8 + noise1(clock * .55, 40 + i) * .035 + (shake ? Math.sin(clock * (27 + f * 2.3) + i) * .045 * shake : 0); const w = (15 + 17 * fast) * (f === 0 ? .9 : f === 5 ? 1 : 1.12 - .11 * f), z = fast > .5 ? .55 : .85; for (let s = 0; s < n; s++) { this.v[i] += ((to - this.x[i]) * w * w - 2 * z * w * this.v[i]) * h; this.x[i] += this.v[i] * h; } }
  }
  write() {
    const { t, x, ax, id } = this, L = this.rig.L; for (let h = 0; h < 2; h++) {
      const o = h ? 0 : 6, k = h ? -1 : 1, th = clamp(x[o], 0, 1), sp = clamp(x[o + 5], 0, 1.15), tk = smooth(.55, 1, th) * smooth(.6, .95, x[o + 1]);
      for (let f = 0; f < 5; f++) for (let j = 0; j < 3; j++) {
        const q = h * 15 + f * 3 + j;
        if (f === 0) { if (j === 0) { qaxis(t, 0, 0, 0, 1, -k * (.10 + th * .50)); qaxis(t, 4, 0, 1, 0, k * (.10 + th * .55 - sp * .15)); qmul(t, 8, t, 4, t, 0); if (tk > 0) { t[16] = TH[0]; t[17] = -k * TH[1]; t[18] = -k * TH[2]; t[19] = TH[3]; qnlerp(t, 8, t, 8, t, 16, tk); } } else { const a = .10 + th * (j === 1 ? .72 : .95); qaxis(t, 8, .25, .97, 0, k * (a + (TH[j + 3] - a) * tk)); } }
        else { const c = clamp(x[o + f], -.06, 1), g = j === 0 ? c * 1.42 : j === 1 ? c * 1.72 : c * .72, p = q * 3; qaxis(t, j ? 8 : 0, ax[p], 0, ax[p + 2], -k * g); if (j === 0) { qaxis(t, 4, 0, 1, 0, k * (2.5 - f) * .12 * sp * (1 - c)); qmul(t, 12, t, 4, t, 0); qaxis(t, 4, 1, 0, 0, c > 0 ? c * c * (f === 1 ? .20 : f === 2 ? .02 : f === 3 ? -.16 : -.34) : 0); qmul(t, 8, t, 4, t, 12); } }
        const i = id[q] * 4; L[i] = t[8]; L[i + 1] = t[9]; L[i + 2] = t[10]; L[i + 3] = t[11];
      }
    }
  }
}
