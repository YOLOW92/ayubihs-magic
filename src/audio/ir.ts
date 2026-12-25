// 街谷的早期反射：两侧楼面来回弹的那几下加一层短尾，0.42 秒。再往后的长尾由 engine.ts 里的延迟线接着滚。
import { mulberry } from '../core/bus';
/** 卷积、长尾各自的音量，长尾衰减 60 分贝的秒数。照原来 1.6 秒加 2.8 秒两段卷积的能量曲线对出来的（见 assets-src/audio/lab 的 ir） */
export const WET = .8, TAIL = .37, T60 = 3.1;
const LEN = .42; const made = new Map<number, AudioBuffer>();
/** 不需要 AudioContext，加载时先算好；点击那一下只管接线 */
export function streetIR(sr: number): AudioBuffer {
  const old = made.get(sr); if (old) return old; const n = Math.floor(sr * LEN), b = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: sr }); let sum = 0;
  for (let c = 0; c < 2; c++) {
    const r = mulberry(17 + c * 1013), d = b.getChannelData(c); let lp = 0, lp2 = 0;
    for (let i = 0; i < n; i++) { const t = i / sr, a = 0.03 + 0.5 * Math.exp(-t / 0.35); lp += a * (r() * 2 - 1 - lp); lp2 += a * (lp - lp2); d[i] = (lp2 / Math.sqrt(a)) * Math.pow(10, (-3 * t) / 1.6) * Math.min(1, t / 0.05) * 0.35; }
    { const m = Math.floor(sr * 0.16); for (let i = 0; i < m; i++) d[n - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / m); }
    // 街宽约 22 米，听者偏一侧：左右墙的反射交替到达，每次损失约 4 分贝，立面凹凸把每次反射抹开几毫秒
    for (let k = 0; k < 6; k++) tap(d, (22 * (k + (c === k % 2 ? 0.42 : 0.63))) / 340, 1.5 * Math.pow(0.63, k), 0.0025 + k * 0.0022, 0.5 / (1 + k * 0.7), r);
    tap(d, 0.0085 + c * 0.0011, 0.9, 0.0012, 0.6, r); // 地面
    for (let i = 0; i < n; i++) sum += d[i] * d[i];
  }
  // 浏览器自带的归一按整段能量算，换了长度就变响变轻，所以自己定死
  const k = GAIN / Math.sqrt(sum / 2); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] *= k; }
  made.set(sr, b); return b;
  function tap(d: Float32Array, t: number, g: number, spread: number, bright: number, r: () => number) {
    const s = Math.floor(t * sr), m = Math.max(8, Math.floor(spread * sr * 3)); let l = 0;
    for (let i = 0; i < m && s + i < d.length; i++) { l += bright * (r() * 2 - 1 - l); d[s + i] += (l / Math.sqrt(bright)) * g * Math.exp(-i / (spread * sr)); }
  }
}
const GAIN = .305;
