// 合成脉冲响应：街谷（两侧楼面来回反射 + 短尾）和远场（城市里滚动的长尾）。
import { mulberry } from '../core/bus';
export function makeIR(ctx: BaseAudioContext, kind: 'street' | 'far'): AudioBuffer {
  const sr = ctx.sampleRate, far = kind === 'far', len = far ? 3.6 : 1.8, n = Math.floor(sr * len), b = ctx.createBuffer(2, n, sr), t60 = far ? 4.2 : 1.7;
  for (let c = 0; c < 2; c++) {
    const r = mulberry((far ? 91 : 17) + c * 1013), d = b.getChannelData(c); let lp = 0, lp2 = 0;
    for (let i = 0; i < n; i++) { // 尾音：高频先没，低频后没
      const t = i / sr, a = far ? Math.min(0.5, 0.075 * Math.exp(-t / 2) + 0.012) : 0.03 + 0.5 * Math.exp(-t / 0.35);
      lp += a * (r() * 2 - 1 - lp); lp2 += a * (lp - lp2);
      const build = far ? Math.min(1, Math.max(0, t - 0.09) / 0.35) * (0.7 + 0.3 * Math.sin(t * 7.3 + c * 2 + Math.sin(t * 3.1) * 2)) : Math.min(1, t / 0.05);
      d[i] = (lp2 / Math.sqrt(a)) * Math.pow(10, (-3 * t) / t60) * build * (far ? 0.9 : 0.35);
    }
    { const m = Math.floor(sr * 0.25); for (let i = 0; i < m; i++) d[n - 1 - i] *= i / m; }
    if (far) { for (let k = 0; k < 5; k++) tap(d, 0.18 + k * 0.31 + r() * 0.2, 0.9 * Math.pow(0.62, k), 0.02, 0.06, r); continue; }
    // 街宽约 22 米，听者偏一侧：左右墙的反射交替到达，每次损失约 4 分贝，立面凹凸把每次反射抹开几毫秒
    for (let k = 0; k < 9; k++) tap(d, (22 * (k + (c === k % 2 ? 0.42 : 0.63))) / 340, 1.5 * Math.pow(0.63, k), 0.0025 + k * 0.0022, 0.5 / (1 + k * 0.7), r);
    tap(d, 0.0085 + c * 0.0011, 0.9, 0.0012, 0.6, r); // 地面
  }
  return b;
  function tap(d: Float32Array, t: number, g: number, spread: number, bright: number, r: () => number) {
    const s = Math.floor(t * sr), m = Math.max(8, Math.floor(spread * sr * 3)); let l = 0;
    for (let i = 0; i < m && s + i < d.length; i++) { l += bright * (r() * 2 - 1 - l); d[s + i] += (l / Math.sqrt(bright)) * g * Math.exp(-i / (spread * sr)); }
  }
}
