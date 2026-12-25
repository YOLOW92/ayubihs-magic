"""dusk 的检查：听不到声音，用数看。响度、峰值、频段占比、首尾接缝、和声对不对、节拍对不对、旋律撞不撞和弦、单声道折叠、各乐器抢不抢频段。
用法：OUT=…/out python3 dusk_check.py   写 OUT/check.json、check.txt 和三张图"""
import os, re, json, subprocess, numpy as np
import dusk as D
from scipy import signal as sg
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
OUT, FS, N, BAR = D.OUT, D.FS, D.N, D.BAR; R = {}; lines = []
def say(*a): s = ' '.join(str(x) for x in a); lines.append(s); print(s)
def load(f): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{OUT}/{f}', '-f', 'f32le', '-ac', '2', '-ar', '48000', '-'], capture_output=True, check=True).stdout, '<f4').reshape(-1, 2).T.astype(float)
def r128(f):
    t = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', f'{OUT}/{f}', '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr; t = t[t.rindex('Summary'):]
    return {k: float(re.search(p + r'\s*(-?[\d.]+)', t)[1]) for k, p in dict(I='I:', LRA='LRA:', TP='Peak:').items()}
F = {k: load(k + '.wav') for k in ('calm', 'battle', 'battle_full', 'hit', 'stems/bed', 'stems/ease')}; demo = load('demo.mp3'); P = np.load(OUT + '/parts.npz')
say('— 响度 ffmpeg ebur128：综合 LUFS / 起伏 LU / 真峰 dBTP')
for f in ('calm.wav', 'battle.wav', 'battle_full.wav', 'hit.wav', 'demo.mp3'): R[f] = r128(f); say(f, R[f], '时长', round((F.get(f[:-4]) if f[:-4] in F else demo).shape[1] / FS, 3))
def psd(x): f, p = sg.welch(x, FS, nperseg=16384); return f, p.sum(0)
B = [(20, 40), (40, 80), (80, 160), (160, 320), (320, 640), (640, 1250), (1250, 2500), (2500, 5000), (5000, 10000), (10000, 20000)]
say('— 频段能量占比（%）：', ' '.join(f'{a}-{b}' for a, b in B)); 
for k in ('calm', 'battle_full', 'hit'):
    f, p = psd(F[k]); R[k + '_bands'] = v = [round(100 * p[(f >= a) & (f < b)].sum() / p.sum(), 2) for a, b in B]; say(k, v)
say('— 首尾接缝：接缝处的样本跳变和高频瞬态，跟全曲别处比（百分位，越低越平）')
for k in ('calm', 'battle', 'battle_full'):
    x = F[k]; d = np.abs(np.diff(np.concatenate([x, x[:, :1]], 1))).max(0); y = np.abs(np.diff(np.concatenate([x[:, -4800:], x[:, :4800]], 1), 3)).max(0)[4790:4800].max(); ref = np.abs(np.diff(x, 3)).max(0)[:N // 10 * 10 - 10].reshape(-1, 10).max(1)
    R[k + '_seam'] = s = dict(step=float(d[-1]), pct=float((d < d[-1]).mean() * 100), hf_pct=float((ref < y).mean() * 100)); say(k, {a: round(b, 5) for a, b in s.items()}, '样本数对', x.shape[1] == N)
r = F['stems/bed'] + F['stems/ease'] - F['calm']; r2 = F['stems/bed'] * D.db(json.load(open(OUT + '/meta.json'))['battleBedGainDb']) + F['battle'] - F['battle_full']; say('— 分轨相加还原误差 dBFS', round(20 * np.log10(np.abs(r).max()), 1), round(20 * np.log10(np.abs(r2).max()), 1))
say('— 单声道折叠损失 dB / 左右相关')
for k in ('calm', 'battle_full'): x = F[k]; say(k, round(D.kw(D.st(x.mean(0))) - D.kw(x), 2), round(float(np.corrcoef(x)[0, 1]), 2), '左右差 dB', round(D.kw(D.st(x[0])) - D.kw(D.st(x[1])), 2))
# 和声：每段的音级能量落在写好的和弦与音阶里多少；贝斯实测音高
def chroma(x, lo=70, hi=2200):
    n = 1 << 17; w = np.hanning(len(x)); X = np.abs(np.fft.rfft(x * w, n)) ** 2; f = np.fft.rfftfreq(n, 1 / FS); i = (f > lo) & (f < hi); m = 69 + 12 * np.log2(f[i] / 440); c = np.zeros(12); np.add.at(c, np.round(m).astype(int) % 12, X[i] / f[i]); return c / c.sum()
def segx(x, b, s, L): a = b * BAR + s * D.S16; return x[a:a + L * D.S16]
PC = 'C C# D D# E F F# G G# A A# B'.split(); mono = F['calm'].mean(0); cs = []; bad = []
for b, s, L, c in D.SEG:
    v = D.CH[c]; t = {x % 12 for x in (v[0], v[1], *v[3], *v[4])}; k = chroma(segx(mono, b, s, L)); q = sum(k[i] for i in t); cs.append(q)
    if q < .85: bad.append((b, s, c, round(q, 2), {PC[i]: round(float(k[i]), 2) for i in np.argsort(-k) if i not in t and k[i] > .02}))
R['harmony'] = float(np.mean(cs)); say('— 和声：能量落在写好的和弦音上的比例，平均', round(np.mean(cs), 3), '最低', round(min(cs), 3)); [say('  偏低', *x) for x in bad]
def f0(x, lo=70, hi=180):
    n = 1 << 18; X = np.abs(np.fft.rfft(x * np.hanning(len(x)), n)); f = np.fft.rfftfreq(n, 1 / FS); h = f[(f > lo) & (f < hi)]; sc = [sum(X[int(round(q * j * n / FS))] for j in (1, 2, 3)) for q in h]; return h[int(np.argmax(sc))]
e = []; 
for b, s, L, c in D.SEG: q = f0(segx(P['bass'].mean(0), b, s, 5)[2000:]); e.append(1200 * np.log2(q / D.hz(D.CH[c][0])))
e = np.array(e); say('— 平时贝斯根音偏差（音分）中位', round(float(np.median(e)), 1), '超过 30 的段数', int((np.abs(e) > 30).sum())); R['bass_cents'] = [round(float(x), 1) for x in e]
say('— 单音音准（音分）：', {k: round(1200 * np.log2(f0(y, D.hz(m) * .8, D.hz(m) * 1.25) / D.hz(m)), 1) for k, m, y in [('贝斯E2', 40, D.string(40, .8, 1.5, 3.2, .42, .31, .12, 5)), ('战斗贝斯A2', 45, D.string(45, .8, 1.5, 2, .3, .16, .07, 14)), ('击弦琴B4', 71, D.string(71, .8, 1, 1.4, .16, .09, .15, 26)), ('电钢琴E5', 76, D.ep(76, .7, 1.5)), ('圆号F#4', 66, D.horn(66, .8, 1.5))]})
say('— 旋律长音（≥4 个十六分）跟和弦配置里的音只差半音的：')
nb = 0
for ln, nm in ((D.MEL_A, 'A'), (D.MEL_A2, 'A2'), (D.MEL_B, 'B'), (D.MEL_A3, 'A3'), (D.BELL, '钟')):
    for b, s, m, d, v in ln:
        for q in range(s, s + d, 4):
            c = D.chord_at(b + q // 16, q % 16); x = [n for n in D.CH[c][3] + D.CH[c][4] if (m - n) % 12 == 1 or ((m - n) % 12 == 11 and abs(m - n) < 11)]
            if d >= 4 and x: nb += 1; say('  ', nm, f'第{b + q // 16}小节 位置{q % 16}', PC[m % 12], '对', c, sorted({PC[n % 12] for n in x}))
R['melody_rubs'] = nb
# 节拍
def flux(x):
    f, t, X = sg.stft(x, FS, nperseg=1024, noverlap=1024 - 240); M = np.log1p(200 * np.abs(X)); return np.maximum(0, np.diff(M, axis=1)).sum(0)
for k, key in (('平时', 'calm'), ('战斗', 'battle_full')):
    o = flux(F[key].mean(0)); o = o - o.mean(); a = np.correlate(o, o[:len(o) // 2], 'valid')[:1200]; L = [(60 / (i * .005), a[i] / a[0]) for i in range(60, 400) if a[i] == a[max(0, i - 8):i + 9].max()]; L = sorted(L, key=lambda x: -x[1])[:4]; say('— 节拍', k, '自相关最强的速度', [(round(u, 1), round(w, 2)) for u, w in L])
o = flux(P['b_kit'].mean(0)); pk = sg.find_peaks(o, height=np.percentile(o, 93), distance=8)[0] * .005; ph = (pk / (D.S16 / FS)); odd = np.round(ph - .06) % 2 == 1; dv = (ph - np.round(ph - .06) - odd * D.SWING) * D.S16 / FS * 1000; say('— 战斗鼓起音偏离网格（毫秒）中位', round(float(np.median(dv)), 1), '标准差', round(float(np.std(dv)), 1), '个数', len(pk))
say('— 各乐器有声段响度（LUFS）和重心（赫兹）')
for k in P.files: f, p = psd(P[k]); say('  ', k, round(D.gated(P[k].astype(float)), 1), int((f * p).sum() / p.sum()), '峰值', round(20 * np.log10(np.abs(P[k]).max()), 1))
bl = {k: [round(D.kw(F[k][:, b * BAR:(b + 1) * BAR]), 1) for b in range(32)] for k in ('calm', 'battle_full')}; R['bar_lufs'] = bl; [say('— 每小节响度', k, v) for k, v in bl.items()]
json.dump(R, open(OUT + '/check.json', 'w'), ensure_ascii=False, indent=1); open(OUT + '/check.txt', 'w').write('\n'.join(lines))
# 图（无中文字体，标签用英文）
def spec(ax, x, t):
    f, tt, X = sg.stft(x.mean(0), FS, nperseg=8192, noverlap=4096); ax.pcolormesh(tt, f[2:], 20 * np.log10(np.abs(X[2:]) + 1e-7), vmin=-105, vmax=-25, cmap='magma', shading='auto', rasterized=True); ax.set_yscale('log'); ax.set_ylim(30, 20000); ax.set_title(t, fontsize=10); ax.axhspan(40, 80, color='w', alpha=.08); ax.set_ylabel('Hz')
fig, ax = plt.subplots(3, 1, figsize=(16, 12), constrained_layout=True)
for a, k in zip(ax, ('calm', 'battle_full')): spec(a, F[k], k); a.set_xticks(np.arange(0, 33, 4) * BAR / FS, [f'bar {i}' for i in range(0, 33, 4)])
spec(ax[2], demo, 'demo: calm 0-40, battle 40-77.3, hit, rewind 80-86, calm'); [ax[2].axvline(v, color='c', lw=.8) for v in (40, 77.33, 80, 86)]; ax[2].set_xlabel('s'); fig.savefig(OUT + '/spectrogram.png', dpi=80)
fig, ax = plt.subplots(1, 2, figsize=(16, 5), constrained_layout=True)
for k, c in (('calm', 'tab:blue'), ('battle_full', 'tab:red')):
    f, p = psd(F[k]); g = 2 ** np.arange(4.4, 14.2, 1 / 6); ax[0].semilogx(g, [10 * np.log10(p[(f >= a / 1.06) & (f < a * 1.06 + 3)].sum() + 1e-12) for a in g], c, label=k)
ax[0].axvspan(40, 80, color='k', alpha=.1); ax[0].legend(); ax[0].set_xlabel('Hz'); ax[0].set_ylabel('dB per 1/6 oct'); ax[0].grid(alpha=.3)
def st_l(x): n = int(.1 * FS); y = D.cf(np.pad(x, ((0, 0), (0, (-x.shape[1]) % n))), np.array([[1, -2, 1, 1, -1.99004745483398, .99007225036621]])); e = (y ** 2).reshape(2, -1, n).mean(2).sum(0); e = np.convolve(e, np.ones(4) / 4, 'same'); return np.arange(len(e)) * .1, -.691 + 10 * np.log10(e + 1e-9)
ax[1].plot(*st_l(demo), lw=.9); ax[1].set_ylim(-50, -8); ax[1].grid(alpha=.3); ax[1].set_xlabel('demo, s'); ax[1].set_ylabel('momentary loudness'); fig.savefig(OUT + '/balance.png', dpi=80)
fig, ax = plt.subplots(2, 1, figsize=(16, 7), constrained_layout=True)
for a, k, ps in ((ax[0], 'calm', ('ep_comp', 'ep_mel', 'horn', 'bell', 'pad', 'bass', 'brush', 'softkit')), (ax[1], 'battle', ('b_kit', 'b_bass', 'b_clav', 'b_brass', 'b_lead'))):
    M = [[max(-60, D.kw(P[q][:, b * BAR:(b + 1) * BAR].astype(float))) for b in range(32)] for q in ps]; im = a.imshow(M, aspect='auto', cmap='viridis', vmin=-50, vmax=-18); a.set_yticks(range(len(ps)), ps); a.set_xticks(range(0, 32, 4)); a.set_title(k + ': loudness per bar'); fig.colorbar(im, ax=a)
fig.savefig(OUT + '/arrangement.png', dpi=80)
