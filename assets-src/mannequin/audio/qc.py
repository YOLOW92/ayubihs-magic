"""没有人听，用数看：python qc.py <wav目录> [参照录音目录]
起音 = 从响到峰值 5% 到峰值 70% 的毫秒；重心、低频占比、衰减 30 分贝用时；共鸣 = 最强几个窄峰比周围高多少分贝（空心壳应有，纯噪声接近 6 到 8）；
重样 = 同名变体两两之间对数频谱包络的最大相关（1 就是一样）。"""
import sys, os, glob, numpy as np; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../audio'))
from scipy.io import wavfile; from dsp import lufs, SR
def feat(x):
    a = np.abs(x); pk = a.max(); s = np.argmax(a > .05 * pk); u = s + np.argmax(a[s:] > .7 * pk); w = 240; e = np.sqrt(np.mean(x[s:s + (len(x) - s) // w * w].reshape(-1, w) ** 2, 1)) + 1e-9; E = np.cumsum(e[::-1] ** 2)[::-1]; d = np.argmax(10 * np.log10(E / E[0]) < -30) * w / SR if len(e) > 3 else 0
    P = np.abs(np.fft.rfft(x)) ** 2; f = np.fft.rfftfreq(len(x), 1 / SR); c = (P * f).sum() / P.sum(); lowp = P[f < 200].sum() / P.sum(); g = np.geomspace(60, 9000, 330); B = 10 * np.log10(np.array([P[(f >= g[i]) & (f < g[i + 1])].mean() if ((f >= g[i]) & (f < g[i + 1])).any() else np.interp(g[i], f, P) for i in range(329)]) + 1e-12); sm = np.array([np.median(B[max(0, i - 15):i + 16]) for i in range(329)]); r = np.sort(B - sm)[-6:].mean()
    n = 24; F = [np.abs(np.fft.rfft(x[int(q * SR):int(q * SR) + 2048] * 1., 2048)) for q in (0, .02, .06, .12, .2)]; env = np.concatenate([[np.log(v[int(a):max(int(a) + 1, int(b))].mean() + 1e-3) for a, b in zip(np.geomspace(3, 900, n)[:-1], np.geomspace(3, 900, n)[1:])] for v in F])
    return [round(v, 3) for v in ((u - s) / SR * 1000, c, lowp, d, r)] + [lufs(x)[0], (a >= .999).sum(), abs(x.mean()), a[:24].max() / pk], env
G = {}
for p in sorted(glob.glob(sys.argv[1] + '/*.wav')): b = os.path.basename(p)[:-4]; G.setdefault(b.rsplit('_', 1)[0], []).append(feat(wavfile.read(p)[1] / 32768.))
print('名        个 起音ms(最慢) 重心Hz     <200Hz     -30dB秒     共鸣dB     响度LUFS      满幅 直流   开头 重样')
for n, L in G.items():
    A = np.array([v[0] for v in L], float); r = lambda k, q='{:.0f}': q.format(A[:, k].min()) + '~' + q.format(A[:, k].max()); Z = np.array([v[1] - np.mean([u[1] for u in L], 0) * 0 for v in L]); cc = np.corrcoef(Z) - np.eye(len(L)) if len(L) > 1 else np.zeros((1, 1))
    print(f"{n:11}{len(L):2} {r(0, '{:.1f}'):>10} {r(1):>11} {r(2, '{:.2f}'):>10} {r(3, '{:.2f}'):>10} {r(4, '{:.1f}'):>10} {r(5, '{:.1f}'):>12} {int(A[:, 6].sum()):4} {A[:, 7].max():.4f} {A[:, 8].max():.2f} {cc.max():.2f}")
if len(sys.argv) > 2:
    print('参照（真录音）')
    for i, a, b in (('91040', .3, .7), ('427390', .17, .7), ('217390', .12, .45), ('13955', 0, .38), ('197472', .16, .7)):
        sr, x = wavfile.read(f'{sys.argv[2]}/{i}.wav'); x = x / 32768.; x = x.mean(1) if x.ndim > 1 else x; from scipy.signal import resample_poly; x = resample_poly(x, SR, sr); v = feat(x[int(a * SR):int(b * SR)])[0]; print(f'{i:11}', [float(round(q, 2)) for q in v[:6]])
