#!/usr/bin/env python3
"""配乐 glass：几个音的钢琴动机、玻璃、弦乐长音；战斗层是低弦拨奏和心跳鼓一层层推上去。

全部音色在这个文件里合成，没有采样，曲子是自己写的。
  python3 glass.py render <输出目录>    出分轨、试听用的整混数据、glass.json
  python3 glass.py demo   <输出目录>    平时 43 秒 → 战斗逐级进来 53 秒 → 收尾一击 → 倒放 6 秒 → 平时
  python3 glass.py check  <输出目录>    响度、频段、接缝、节拍、和声、单声道，写 analysis.json/txt 和图

动机：升C 升G 升F B 升C，音程 +7 -2 -7 +2，走一圈回到原处；中段用它的逆行（倒着念）。
90 拍/分，32 小节，85.333 秒，正好 4096000 个采样。所有东西都写进一个环形缓冲，混响和滤波也按环算，所以首尾天然接得上。
"""
import json, os, subprocess, sys
import numpy as np
from numba import njit
from scipy import signal
from scipy.io import wavfile

SR, BPM, BARS = 48000, 90, 32
STEP = SR * 60 // BPM // 4            # 十六分音符 8000 采样
BAR = STEP * 16
N = BAR * BARS
NAMES = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)
PC = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']


def M(s):
    return NAMES[s[0]] + s.count('#') + 12 * (int(s[-1]) + 1)


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def L(s):
    return [M(x) for x in s.split()]


# ---------------------------------------------------------------- 乐谱
# 起始小节、长度、名字、和弦音、低音、弦乐四声部、玻璃、钢琴左手、战斗层分解和弦（低中高）
CH = [
    (0, 2, 'F#m9', 'F# A C# E G# B', 'F#2', 'C#3 A3 E4 G#4', 'C#5 F#5 G#5', 'F#2 C#3 A3', 'F#3 A3 C#4'),
    (2, 2, 'C#m7/G#', 'C# E G# B F#', 'G#2', 'C#3 B3 E4 G#4', 'B4 E5 G#5', 'G#2 E3', 'G#3 B3 E4'),
    (4, 2, 'Amaj9', 'A C# E G# B F#', 'A2', 'E3 C#4 G#4 B4', 'C#5 E5 G#5', 'A2 E3 C#4', 'A3 C#4 E4'),
    (6, 2, 'Bm11', 'B D F# A C# E', 'B2', 'F#3 D4 A4 C#5', 'A4 E5 F#5', 'B2 D4', 'B3 D4 F#4'),
    (8, 2, 'Dmaj7#11', 'D F# A C# E G# B', 'D3', 'A3 E4 C#5 F#5', 'A4 E5 G#5', 'D3 A3 E4', 'A3 D4 F#4'),
    (10, 2, 'C#m11', 'C# E G# B D# F#', 'C#3', 'G#3 D#4 B4 D#5', 'G#4 D#5 F#5', 'C#3 G#3', 'G#3 C#4 E4'),
    (12, 2, 'Bm9', 'B D F# A C# E', 'B2', 'F#3 C#4 A4 D5', 'A4 E5 F#5', 'B2 F#3 C#4', 'F#3 B3 D4'),
    (14, 2, 'E9sus', 'E A B D F#', 'E2', 'E3 B3 F#4 B4', 'A4 D5 F#5', 'E2 D4', 'E3 A3 D4'),
    (16, 2, 'Gmaj7#11', 'G B D F# A C# E', 'G2', 'D3 B3 F#4 B4', 'A4 C#5 F#5', 'G2 D3 B3', 'G3 B3 D4'),
    (18, 2, 'D/F#', 'D F# A C# E B', 'F#2', 'D3 A3 F#4 A4', 'A4 C#5 E5', 'F#2 A3', 'F#3 A3 D4'),
    (20, 2, 'Em9', 'E G B D F# C#', 'E2', 'B2 G3 D4 F#4', 'B4 D5 F#5', 'E2 B2 G3', 'E3 G3 B3'),
    (22, 1, 'C#7sus', 'C# F# G# B', 'C#3', 'G#3 B3 F#4 C#5', 'B4 C#5 F#5', 'C#3 G#3', 'F#3 G#3 C#4'),
    (23, 1, 'C#7', 'C# F G# B', 'C#3', 'G#3 B3 F4 C#5', 'B4 C#5 F5', '', 'F3 G#3 C#4'),
    (24, 2, 'F#m9', 'F# A C# E G# B', 'F#2', 'C#3 A3 E4 C#5', 'A4 C#5 G#5', 'F#2 C#3 G#3', 'F#3 A3 C#4'),
    (26, 2, 'A/E', 'A C# E G# B F#', 'E2', 'C#3 A3 E4 B4', 'B4 E5 G#5', 'E2 C#3', 'E3 A3 C#4'),
    (28, 2, 'Dmaj7#11', 'D F# A C# E G# B', 'D3', 'A3 C#4 F#4 A4', 'A4 C#5 G#5', 'D3 A3 F#4', 'F#3 A3 D4'),
    (30, 1, 'Bm9', 'B D F# A C# E', 'B2', 'F#3 D4 F#4 A4', 'A4 D5 F#5', 'B2 D4', 'F#3 B3 D4'),
    (31, .5, 'C#7sus', 'C# F# G# B', 'C#3', 'G#3 B3 F#4 G#4', 'B4 C#5 F#5', 'C#3', 'F#3 G#3 C#4'),
    (31.5, .5, 'C#7', 'C# F G# B', 'C#3', 'G#3 B3 F4 G#4', 'B4 C#5 F5', '', 'F3 G#3 C#4'),
]
KEYS = ('bar', 'len', 'name', 'pcs', 'bass', 'str', 'glass', 'lh', 'ost')
CH = [dict(zip(KEYS, c)) for c in CH]
for c in CH:
    c['pcs'] = sorted({NAMES[x[0]] + x.count('#') for x in c['pcs'].split()})
    c['bass'] = M(c['bass'])
    for k in ('str', 'glass', 'lh', 'ost'):
        c[k] = L(c[k])

# 平时层钢琴右手：(和弦起始小节, 拍, 音, 力度)；一个动机占两小节
CALM_RH = [
    (0, 0, 'C#5', .50), (0, 1.5, 'G#5', .60), (0, 2.5, 'F#5', .52), (0, 5, 'B4', .42), (0, 6, 'C#5', .46),
    (2, 6, 'G#5', .30), (2, 7, 'E5', .27),
    (4, 0, 'C#5', .48), (4, 1.5, 'G#5', .60), (4, 2.5, 'F#5', .50), (4, 5, 'E5', .44), (4, 6, 'B4', .40),
    (6, 2.5, 'D5', .40), (6, 4, 'C#5', .36), (6, 7, 'F#4', .32),
    (8, 0, 'C#5', .55), (8, 1.5, 'G#5', .66), (8, 2.5, 'F#5', .57), (8, 5, 'B4', .46), (8, 6, 'C#5', .50),
    (10, 0, 'G#4', .46), (10, 1.5, 'D#5', .54), (10, 2.5, 'C#5', .47), (10, 5, 'F#4', .38), (10, 6, 'G#4', .41),
    (12, 1, 'C#5', .40), (12, 2.5, 'D5', .45), (12, 4, 'F#5', .52),
    (14, 1, 'F#5', .46), (14, 2.5, 'E5', .40), (14, 5, 'B4', .34),
    (16, 0, 'F#5', .54), (16, 2, 'E5', .48), (16, 3, 'B4', .42), (16, 5.5, 'C#5', .46), (16, 6.5, 'F#5', .55),
    (18, 0, 'F#5', .50), (18, 2, 'E5', .44), (18, 3, 'B4', .39), (18, 5.5, 'C#5', .42), (18, 6.5, 'A4', .37),
    (20, 0, 'B4', .40), (20, 2, 'F#4', .34), (20, 5.5, 'D5', .42),
    (22, 0, 'F#5', .48), (22, 4, 'F5', .44), (22, 5.5, 'G#4', .34), (22, 6.5, 'B4', .38),
    (24, 0, 'C#5', .60), (24, 0.02, 'C#6', .34), (24, 1.5, 'G#5', .70), (24, 2.5, 'F#5', .60), (24, 5, 'B4', .48), (24, 6, 'C#5', .52),
    (26, 1.5, 'G#5', .44), (26, 2.5, 'F#5', .38), (26, 6, 'E5', .34),
    (28, 0, 'C#5', .44), (28, 3, 'G#5', .48), (28, 5, 'F#5', .40),
    (30, 1, 'B4', .34), (30, 5, 'G#4', .28),
]
# 平时层的敲玻璃：动机的回声，高八度
CALM_BELL = [
    (1, 3.5, 'G#6', .5), (3, 1, 'E6', .4), (3, 3.5, 'B5', .35), (5, 3.5, 'E6', .4), (7, 1.5, 'A5', .35), (7, 3.5, 'D6', .4),
    (9, 2.5, 'C#6', .45), (9, 3.5, 'G#6', .55), (11, 3, 'D#6', .4), (13, 1.5, 'C#6', .4), (13, 2.5, 'F#6', .45), (15, 2.5, 'D6', .4), (15, 3.25, 'A5', .3),
    (17, 3.5, 'F#6', .5), (19, 3, 'E6', .4), (19, 3.75, 'C#6', .35), (21, 1, 'B5', .4), (21, 3.5, 'D6', .4), (23, 2, 'F6', .4),
    (25, 2.5, 'C#6', .5), (25, 3.5, 'G#6', .6), (27, 1, 'B5', .4), (27, 3.5, 'E6', .4), (29, 3, 'G#6', .45), (30, 3, 'D6', .3),
]


def motif(root, retro=False):
    """动机从 root 起；五个音、八拍。retro 是逆行，时值也倒过来。"""
    iv = [0, 7, 5, -2, 0]
    at, du = ([0, 2, 3, 5.5, 6.5], [2, 1, 2.5, 1, 1.5]) if retro else ([0, 1.5, 2.5, 5, 6], [1.5, 1, 2.5, 1, 2])
    return [(a, d, M(root) + i) for a, d, i in zip(at, du, iv[::-1] if retro else iv)]


def retro_from(top):
    """逆行：第一个音是 top，之后 -2 -7 +2 +7。"""
    t = M(top)
    return [(a, d, t + i) for a, d, i in zip([0, 2, 3, 5.5, 6.5], [2, 1, 2.5, 1, 1.5], [0, -2, -7, -5, 0])]


def head(*tops):
    """动机开头三个音（0 +7 +5）压紧一倍，一句比一句高：每四拍一次。"""
    return [(4 * i + a, d, M(t) + q) for i, t in enumerate(tops) for a, d, q in ((0, .75, 0), (.75, .5, 7), (1.25, 2.4, 5))]


def tail(*tops):
    """逆行的头三个音（0 -2 -7），同样每四拍一次。"""
    return [(4 * i + a, d, M(t) + q) for i, t in enumerate(tops) for a, d, q in ((0, 1, 0), (1, .5, -2), (1.5, 2.2, -7))]


# 战斗层旋律：(小节, [(拍, 长, 音)], 力度)。第一段原样说一遍，第二段拆开头三个音往上推，第三段倒着念，第四段全奏
MEL = [(0, motif('C#5'), .82), (4, [(a, d, M('C#5') if a == 5 else m) for a, d, m in motif('E5')], .86),
       (8, motif('C#5'), .74), (10, motif('G#4'), .74), (12, head('F#4', 'A4'), .8), (14, head('B4', 'E5'), .9),
       (16, retro_from('F#5'), .74), (18, retro_from('F#5'), .78), (20, tail('B4', 'F#5'), .86),
       (22, [(0, 4, M('F#5')), (4, 3.4, M('F5'))], .85),
       (24, motif('C#5'), .88), (26, [(a, d, M('C#5') if a == 5 else m) for a, d, m in motif('E5')], .9), (28, motif('F#5'), .95),
       (30, [(0, .75, M('D5')), (.75, .5, M('A5')), (1.25, 2.6, M('F#5')), (4, 2, M('F#5')), (6, 2, M('F5'))], .9)]


def chord_at(bar):
    for c in CH:
        if c['bar'] <= bar < c['bar'] + c['len']:
            return c


def section(bar):
    return int(bar) // 8


# ---------------------------------------------------------------- 环形缓冲和发声核
def put(buf, sig, start):
    """把一段（2,n）声音加进环形缓冲，超出的绕回开头。"""
    n = buf.shape[1]
    start = int(round(start))
    i = 0
    while i < sig.shape[1]:
        p = (start + i) % n
        k = min(n - p, sig.shape[1] - i)
        buf[:, p:p + k] += sig[:, i:i + k]
        i += k


def pan(x, p):
    a = (p + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)]) * 1.0


@njit(cache=True, fastmath=True)
def modal(n, f, a, d, ph, sr):
    """一堆衰减的正弦，d 是每秒衰减（奈培）。"""
    out = np.zeros(n)
    for j in range(f.size):
        if f[j] > 0.45 * sr:
            continue
        w = 2 * np.pi * f[j] / sr
        g = np.exp(-d[j] / sr)
        cr, ci = g * np.cos(w), g * np.sin(w)
        x, y = a[j] * np.cos(ph[j]), a[j] * np.sin(ph[j])
        m = n if d[j] <= 0 else min(n, int(sr * 13.8 / d[j]) + 1)
        for i in range(m):
            out[i] += y
            x, y = x * cr - y * ci, x * ci + y * cr
    return out


@njit(cache=True, fastmath=True)
def bowed(f, env, p0, p1, tab, l0, dl, sr, phase, fmax):
    """一把弓弦：谐波振幅按瞬时频率查琴体响应，所以揉弦会带出音色的起伏。env 大时更亮（滚降从 p0 到 p1）。"""
    n = f.size
    out = np.zeros(n)
    amp = np.zeros(64)
    K = 1
    ph = phase
    for i in range(n):
        if i % 48 == 0:
            K = min(63, int(fmax / f[i]))
            e = min(1.0, env[i])
            p = p0 + (p1 - p0) * e
            for k in range(1, K + 1):
                x = (np.log2(f[i] * k) - l0) / dl
                j = int(x)
                j = 0 if j < 0 else (tab.size - 2 if j > tab.size - 2 else j)
                r = x - j
                r = 0.0 if r < 0 else (1.0 if r > 1 else r)
                # 靠近上限的谐波渐隐，免得揉弦时一根谐波跳进跳出
                edge = min(1.0, (fmax - f[i] * k) / (0.15 * fmax))
                amp[k] = k ** (-p) * (tab[j] * (1 - r) + tab[j + 1] * r) * edge
        ph += 2 * np.pi * f[i] / sr
        if ph > 2 * np.pi:
            ph -= 2 * np.pi
        c2 = 2 * np.cos(ph)
        s0, s1, acc = 0.0, np.sin(ph), 0.0
        for k in range(1, K + 1):
            acc += amp[k] * s1
            s0, s1 = s1, c2 * s1 - s0
        out[i] = acc * env[i]
    return out


def body(kind, seed):
    """琴体响应表：几个主要共振加一片随机的小峰，按 log2 频率排。"""
    r = np.random.default_rng(seed)
    l0, l1, n = np.log2(50), np.log2(16000), 900
    f = 2 ** np.linspace(l0, l1, n)
    if kind == 'violin':
        main = [(280, .9, 16), (460, 1.2, 18), (545, 1.3, 18), (760, .7, 14), (1050, .8, 9), (2500, 1.1, 2.2), (3600, .5, 3)]
        lo, hi = 190, 5200
    else:
        main = [(98, .9, 9), (178, 1.2, 12), (230, 1.0, 12), (310, .7, 10), (520, .7, 7), (880, .55, 5), (1700, .6, 2.2)]
        lo, hi = 70, 3300
    g = np.full(n, .28)
    for fc, a, q in main:
        g += a / np.sqrt(1 + (q * (f / fc - fc / f)) ** 2)
    for fc in 2 ** r.uniform(np.log2(lo * 1.3), np.log2(7000), 46):
        g += r.uniform(-.12, .30) / np.sqrt(1 + (22 * (f / fc - fc / f)) ** 2)
    g = np.maximum(g, .05) / np.sqrt(1 + (lo / f) ** 4) / np.sqrt(1 + (f / hi) ** 3)
    return g, l0, (l1 - l0) / (n - 1)


def slow(r, n, rate, amt):
    """慢漂移：每秒 rate 个随机点，平滑连起来。"""
    k = int(n / SR * rate) + 4
    x = r.standard_normal(k)
    t = np.arange(0, n + 64, 64) / SR * rate
    y = np.interp(t, np.arange(k), x)
    return np.interp(np.arange(n), np.arange(t.size) * 64, y) * amt


def fft_shape(x, gain):
    """环形滤波：对整段做 FFT，乘增益曲线。相位取最小相位，否则鼓点前面会冒出一截预振铃。"""
    n = x.shape[-1]
    f = np.fft.rfftfreq(n, 1 / SR)
    c = np.fft.irfft(np.log(np.maximum(gain(f) * np.ones_like(f), 1e-6)), n)
    c[1:n // 2] *= 2
    c[n // 2 + 1:] = 0
    return np.fft.irfft(np.fft.rfft(x, axis=-1) * np.exp(np.fft.rfft(c)), n, axis=-1)


def hp(fc, o=4):
    return lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-3)) ** (2 * o))


def lp(fc, o=2):
    return lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * o))


def bell(fc, db, q=1.0):
    return lambda f: 1 + (10 ** (db / 20) - 1) / (1 + (q * (np.maximum(f, 1e-3) / fc - fc / np.maximum(f, 1e-3))) ** 2)


def chain(*gs):
    def g(f):
        y = 1.0
        for h in gs:
            y = y * h(f)
        return y
    return g


def conv(x, ir):
    """环形卷积，ir 是（2,m）。"""
    n = x.shape[1]
    h = np.zeros((2, n))
    h[:, :ir.shape[1]] = ir
    return np.fft.irfft(np.fft.rfft(x, axis=1) * np.fft.rfft(h, axis=1), n, axis=1)


def make_ir(seed, t_lo, t_mid, t_hi, pre, early):
    """混响：几十个早期反射，接上各频段衰减不同的噪声尾巴，左右不相关。"""
    r = np.random.default_rng(seed)
    n = int(SR * (max(t_lo, t_mid, t_hi) * 1.15 + pre))
    out = np.zeros((2, n))
    t = np.arange(n) / SR
    for c in range(2):
        w = r.standard_normal(n)
        W = np.fft.rfft(w)
        f = np.fft.rfftfreq(n, 1 / SR)
        a = 1 / (1 + (f / 260) ** 4)
        z = 1 / (1 + (4200 / np.maximum(f, 1)) ** 3)
        for g, T in ((a, t_lo), (np.clip(1 - a - z, 0, 1), t_mid), (z * lp(9000, 1)(f), t_hi)):
            out[c] += np.fft.irfft(W * g, n) * np.exp(-6.91 * t / T)
        build = 1 - np.exp(-np.maximum(t - pre, 0) / .035)      # 扩散慢慢长起来
        out[c] *= build * (t > pre)
        e = np.zeros(n)
        for k in range(26):
            at = pre * .4 + early * r.uniform(.05, 1) ** 1.3
            e[int(at * SR)] += r.choice([-1, 1]) * .9 / (1 + at * 34)
        out[c] = out[c] / np.sqrt((out[c] ** 2).sum()) + .55 * signal.lfilter([.45, .3], [1, -.25], e) / np.sqrt((e ** 2).sum())
    return out


# ---------------------------------------------------------------- 乐器
def piano(m, vel, dur, r):
    """毛毡钢琴：不谐和的泛音，三根弦略微失谐，先快后慢的两段衰减，琴槌的闷响。"""
    f0 = hz(m)
    B = 10 ** max(-4.1, -3.46 + .033 * (m - 60))
    k = np.arange(1, 41)
    f = k * f0 * np.sqrt(1 + B * k * k)
    k, f = k[f < 11000], f[f < 11000]
    fc = 560 + 3300 * vel ** 1.5 + f0 * .8
    a = (np.abs(np.sin(np.pi * k / 7.6)) + .12) / k ** .55 * np.exp(-f / fc)
    a *= np.exp(r.normal(0, .16, k.size))
    T = 15.0 * 2 ** (-(m - 48) / 18)
    d = 6.91 / T * (1 + .10 * (k - 1) + (f / 5200) ** 2 * 3)
    n = int(SR * min(dur + .9, T * 1.1 + .3))
    F, A, D, P = [], [], [], []
    for s in range(3 if m > 50 else 2):
        det = 2 ** (r.normal(0, .55) / 1200)
        ph = r.uniform(-.25, .25, k.size)
        for g, mul in ((.58, 1.7), (.42, .55)):
            F.append(f * det); A.append(a * g * r.uniform(.8, 1.2)); D.append(d * mul); P.append(ph)
    y = modal(n, *(np.concatenate(z) for z in (F, A, D, P)), SR)
    at = int(SR * (.0055 - .0035 * vel))
    y[:at] *= .5 - .5 * np.cos(np.pi * np.arange(at) / at)
    q = int(SR * .09)                                        # 琴槌和键床
    kn = signal.lfilter(*signal.butter(2, [170 / 24000, 1100 / 24000], 'band'), r.standard_normal(q)) * np.exp(-np.arange(q) / SR / .014)
    y[:q] += kn * .05 * (0.4 + vel)
    e = int(dur * SR)
    if e < n:                                                # 止音器落下
        y[e:] *= np.exp(-np.arange(n - e) / SR / .16)
    y[-480:] *= np.linspace(1, 0, 480)
    return y * vel ** 1.35 / np.sqrt((a * a).sum()) * .32


def soundboard(seed):
    r = np.random.default_rng(seed)
    n = int(.4 * SR)
    out = np.zeros((2, n))
    f = np.sort(75 * 2 ** (r.uniform(0, 6.1, 260)))
    for c in range(2):
        out[c] = modal(n, f, r.normal(0, 1, f.size) / (1 + (f / 1400) ** 1.1), 6.91 / (.30 / (1 + f / 900) + .03), r.uniform(0, 6.28, f.size), SR)
        out[c] *= .5 / np.sqrt((out[c] ** 2).sum())
        out[c, 0] += 1
    return out


def glass_strike(m, vel, r, short=1.0):
    """敲玻璃杯：酒杯的几个模态，每个模态裂成一对，慢慢拍。"""
    f0 = hz(m)
    rat = np.array([1, 2.32, 4.25, 6.63, 9.38]) * np.exp(r.normal(0, .006, 5))
    rat[0] = 1
    amp = np.array([1, .22, .16, .10, .05]) * np.array([1, .6 + vel, .3 + 1.2 * vel, 1.3 * vel, 1.2 * vel])
    T = np.array([5.2, 1.3, .6, .3, .18]) * short * (1500 / (f0 + 700)) ** .4
    F = np.concatenate([f0 * rat, f0 * rat + r.uniform(.25, .9, 5)])
    n = int(SR * T[0] * 1.15)
    y = modal(n, F, np.concatenate([amp, amp * .45]), 6.91 / np.concatenate([T, T]), r.uniform(0, .3, 10), SR)
    a = int(SR * .0015)
    y[:a] *= np.linspace(0, 1, a)
    y[-480:] *= np.linspace(1, 0, 480)
    return y * vel * .3


def glass_bow(m, dur, att, rel, r):
    """湿手指擦杯口：每个音自己涨落，越响泛音越多；杯子转一圈轻重一次，手指的摩擦声跟着共振走。左右各走各的。"""
    n = int((dur + rel) * SR)
    t = np.arange(n) / SR
    env = np.sin(np.clip(t / att, 0, 1) * np.pi / 2) ** 2 * np.where(t > dur, np.cos(np.clip((t - dur) / rel, 0, 1) * np.pi / 2) ** 2, 1)
    env = env * np.interp(t / dur, [0, .2, r.uniform(.4, .65), 1, 2], [.45, .7, 1, .5, .4])
    f0 = hz(m)
    spin, ph0 = r.uniform(1.4, 2.3), r.uniform(0, 6.28)
    turn = 1 + .16 * np.sin(2 * np.pi * spin * t + ph0 + slow(r, n, 1, .6))
    out = np.zeros((2, n))
    for c in range(2):
        drift = np.cumsum(slow(r, n, .7, 1)) / SR * .0009
        for h, a, e in ((1, 1, 1), (2.003, .34, 1.4), (3.01, .20, 1.8), (4.04, .11, 2.3), (5.43, .05, 2.8), (7.1, .025, 3.2)):
            wob = 1 + slow(r, n, 1.3, .20) + slow(r, n, 7, .12)
            out[c] += a * wob * (env * turn) ** e * np.sin(2 * np.pi * h * f0 * (t + drift) + slow(r, n, 7, .16) + r.uniform(0, 6.28))
        w = r.standard_normal(n)                              # 摩擦声：在基频和二倍频上各有一个窄峰
        for h, a, q in ((1, .9, 22), (2.003, .55, 26), (4.04, .5, 14)):
            if h * f0 < 11000:
                b, a_ = signal.iirpeak(h * f0 / 24000, q)
                out[c] += signal.lfilter(b, a_, w) * a * (env * turn) ** 1.3
    return out * .22


BV = [body('violin', s) for s in range(1, 9)]
BC = [body('cello', s) for s in range(21, 29)]


def bow_note(m, dur, r, players=6, kind='violin', vel=.6, att=.7, rel=1.1, shape=None, vib=13, width=.5, center=0., bright=(1.7, 1.15), scatter=.03, noise=.05):
    """一个声部的几位演奏者齐奏一个长音，返回立体声。"""
    n = int((dur + rel + .1) * SR)
    t = np.arange(n) / SR
    out = np.zeros((2, n))
    tabs = BV if kind == 'violin' else BC
    for p in range(players):
        o = abs(r.normal(0, scatter))
        a = att * r.uniform(.8, 1.25)
        u = np.maximum(t - o, 0)
        env = np.sin(np.clip(u / a, 0, 1) * np.pi / 2) ** 2
        env *= np.where(t > dur, np.exp(-np.maximum(t - dur, 0) / (rel / 4.2)), 1)
        if shape is not None:
            env = env * np.interp(t / max(dur, .01), np.linspace(0, 1, len(shape)), shape)
        env = env * (1 + slow(r, n, 3, .07))
        rate = r.uniform(5.0, 6.1) if kind == 'violin' else r.uniform(4.5, 5.5)
        v = vib * r.uniform(.7, 1.2) * np.clip((u - .25) / .7, 0, 1) * np.sin(2 * np.pi * rate * t + r.uniform(0, 6.28) + slow(r, n, 1.5, .5))
        cents = r.normal(0, 3.5) + slow(r, n, 2.5, 2.2) + v - 14 * np.exp(-u / .03)
        f = hz(m) * 2 ** (cents / 1200)
        tab, l0, dl = tabs[(p + r.integers(8)) % 8]
        y = bowed(f, env, bright[0], bright[1], tab, l0, dl, SR, r.uniform(0, 6.28), 13500.)
        if noise:
            w = signal.lfilter([1, -.85], [1, -.55], r.standard_normal(n)) * env * noise * (1 + 2.2 * np.exp(-u / .05))
            y += signal.lfilter(*signal.butter(1, [350 / 24000, 4200 / 24000], 'band'), w)
        out += pan(y, np.clip(center + width * (p / max(1, players - 1) - .5) * 2, -.95, .95))
    out[:, -240:] *= np.linspace(1, 0, 240)
    return out * vel / np.sqrt(players) * .5


def spicc(m, vel, r, kind='cello', center=0., length=.09, players=4):
    """跳弓：短促的弓弦，起音带弓毛的擦声。"""
    return bow_note(m, length, r, players, kind, vel ** 1.3, att=.012, rel=.16, vib=0, width=.25, center=center,
                    bright=(1.7, 1.55 - .75 * vel), scatter=.006, noise=.16)


def pizz(m, vel, r, center=0., players=3, snap=0.):
    """低弦拨奏：拨弦点在五分之一处，泛音掉得比基频快，手指的闷声；snap 是弦打在指板上。"""
    n = int(SR * 1.6)
    out = np.zeros((2, n))
    f0 = hz(m)
    for p in range(players):
        k = np.arange(1, 34)
        f = k * f0 * 2 ** (r.normal(0, 4) / 1200) * np.sqrt(1 + 6e-5 * k * k)
        a = np.abs(np.sin(np.pi * k * r.uniform(.17, .23))) / k ** .85 * np.exp(-f / (900 + 3200 * vel))
        T = 1.25 * (110 / f0) ** .45 / (1 + .30 * (k - 1) + (f / 2600) ** 2)
        y = modal(n, f, a, 6.91 / T, r.uniform(0, .4, k.size), SR)
        q = int(.05 * SR)
        nz = r.standard_normal(q) * np.exp(-np.arange(q) / SR / .006)
        y[:q] += signal.lfilter(*signal.butter(1, [250 / 24000, 1500 / 24000], 'band'), nz) * .10 * vel
        if snap:
            y[:q] += signal.lfilter(*signal.butter(1, [1200 / 24000, 5200 / 24000], 'band'), nz) * .5 * snap
        s = int(abs(r.normal(0, .005)) * SR)
        g = np.zeros(n); g[s:] = y[:n - s]
        out += pan(g, np.clip(center + (p - 1) * .22, -1, 1))
    out[:, -480:] *= np.linspace(1, 0, 480)
    return out * vel ** 1.2 / np.sqrt(players)


MEMB = np.array([1, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156, 3.50, 3.60, 4.06])


def drum(f0, vel, r, T=.6, glide=.35, tau=.03, click=.2, cband=(900, 4200), upper=.6, p=0.):
    """鼓皮：圆膜的模态，敲得重时起头音高往下滑；再加槌头的噪声。"""
    n = int(SR * T * 1.4)
    t = np.arange(n) / SR
    wp = t + glide * vel * tau * (1 - np.exp(-t / tau))
    y = np.zeros(n)
    for j, x in enumerate(MEMB):
        a = (1 if j == 0 else upper * r.uniform(.5, 1) / (1 + .32 * j)) * (1 if j == 0 else (.35 + .65 * vel))
        y += a * np.sin(2 * np.pi * f0 * x * wp + (0 if j == 0 else r.uniform(0, 1.5))) * np.exp(-6.91 * t / (T / (1 + .55 * j)))
    c = r.standard_normal(n) * np.exp(-t / .007)
    y += signal.lfilter(*signal.butter(1, [cband[0] / 24000, cband[1] / 24000], 'band'), c) * click * (.3 + vel)
    y[:48] *= np.linspace(0, 1, 48)
    y[-480:] *= np.linspace(1, 0, 480)
    return pan(y * vel ** 1.3, p)


def big_drum(vel, r):
    """几面大鼓一起敲，各自略早略晚。基频 62 到 73 赫兹，两百毫秒内就收干净：有分量，但不长期占着爆炸的低频。"""
    n = int(SR * 1.5)
    out = np.zeros((2, n + 2000))
    for p, f, T, g in ((-.35, 118., .6, .8), (.3, 73., .42, 1), (0, 66., .40, 1), (.05, 62., .38, 1)):
        d = drum(f * r.uniform(.985, 1.015), vel * r.uniform(.85, 1.05), r, T=T, glide=.55, tau=.024, click=.30, cband=(500, 3600), upper=1.0, p=p) * g
        s = int(abs(r.normal(0, .003)) * SR)
        out[:, s:s + d.shape[1]] += d
    return out * .55


def crack(vel, r):
    """第三拍上的重击：木框加一把碎玻璃。"""
    n = int(SR * .7)
    t = np.arange(n) / SR
    out = np.zeros((2, n))
    for c in range(2):
        nz = signal.lfilter(*signal.butter(2, [700 / 24000, 7000 / 24000], 'band'), r.standard_normal(n))
        out[c] = nz * (np.exp(-t / .035) + .25 * np.exp(-t / .12)) * .9
    y = modal(n, np.array([188., 296, 427, 611, 905]), np.array([.9, .6, .4, .3, .2]), 6.91 / np.array([.26, .2, .16, .1, .08]), np.zeros(5), SR)
    out += pan(y, 0)
    for _ in range(7):
        s = int(r.uniform(0, .05) * SR)
        g = glass_strike(r.uniform(98, 112), .35, r, .09)[:n - s]
        out[:, s:s + g.size] += pan(g, r.uniform(-.8, .8)) * .8
    out[:, -480:] *= np.linspace(1, 0, 480)
    return out * vel * .6


def tick(vel, r, p):
    y = glass_strike((102 if r.random() < .7 else 109) + r.normal(0, .12), .5, r, .035)      # 定在升F、升C 上，不再满地乱飘
    q = min(y.size, int(.03 * SR))
    y[:q] += signal.lfilter(*signal.butter(1, 6500 / 24000, 'high'), r.standard_normal(q)) * np.exp(-np.arange(q) / SR / .006) * .12
    return pan(y * vel, p)


def shatter(vel, r, notes):
    """一整块玻璃碎开：段落头上用，收尾一击也用。先炸一下，再一粒粒掉。"""
    n = int(SR * 3.2)
    t = np.arange(n) / SR
    out = np.zeros((2, n))
    for c in range(2):
        w = signal.lfilter(*signal.butter(2, [1800 / 24000, 11000 / 24000], 'band'), r.standard_normal(n))
        out[c] = w * (np.exp(-t / .05) + .22 * np.exp(-t / .45)) * np.minimum(t / .001, 1) * .55
    for _ in range(38):
        s = int(min(r.exponential(.28), 1.8) * SR)
        g = glass_strike(notes[r.integers(len(notes))] + 12 * r.integers(1, 3) + r.normal(0, .08), r.uniform(.2, .6), r, r.uniform(.08, .35))[:n - s]
        out[:, s:s + g.size] += pan(g, r.uniform(-.95, .95)) * np.exp(-s / SR / .7) * .8
    out[:, -4800:] *= np.linspace(1, 0, 4800)
    return out * vel


# ---------------------------------------------------------------- 各条轨
def new():
    return np.zeros((2, N))


def at(bar, step=0.):
    return bar * BAR + step * STEP


def tied(key):
    """某一组声部按和弦走，同音连着的并成一个长音（最多四小节，然后换弓）。"""
    notes = []
    for v in range(min(len(c[key]) for c in CH)):
        cur = None
        for c in CH:
            m = c[key][v]
            if cur and cur[2] == m and cur[1] + c['len'] <= 4:
                cur[1] += c['len']
            else:
                if cur:
                    notes.append((v, *cur))
                cur = [c['bar'], c['len'], m]
        notes.append((v, *cur))
    return notes


SEC_DYN = [.80, 1.0, .86, 1.0]


def t_piano():
    r = np.random.default_rng(101)
    dry = new()
    lean = lambda x: .012 * np.sin(2 * np.pi * x / 8 - 1) + .007 * np.sin(2 * np.pi * x / 3.1)      # 句子里的松紧，秒
    for bar, beat, nt, v in CALM_RH:
        c = [c for c in CH if c['bar'] <= bar + beat / 4][-1]
        end = c['bar'] + c['len']
        m = M(nt)
        x = bar + beat / 4
        late = lean(x) + r.normal(0, .009) + (.022 if beat >= 6 else 0)
        dur = (end - x) * BAR / SR + .35
        y = piano(m, np.clip(v * r.uniform(.94, 1.06), .15, 1), dur, r)
        put(dry, pan(y, np.clip((m - 66) / 40, -.45, .45)), at(x) + late * SR)
    for i, c in enumerate(CH):
        for j, m in enumerate(c['lh']):
            v = (.35 if c['bar'] % 8 == 0 else .30) * (1 - .10 * j)
            when = at(c['bar']) + (lean(c['bar']) + .012 + .045 * j + r.normal(0, .006)) * SR
            if j == len(c['lh']) - 1 and len(c['lh']) == 2:
                when = at(c['bar'], 16 if c['len'] > 1 else 8) + r.normal(.01, .008) * SR            # 两个音的，第二个晚一小节才来
            y = piano(m, v * r.uniform(.94, 1.06), c['len'] * BAR / SR + .3 - (when - at(c['bar'])) / SR, r)
            put(dry, pan(y, np.clip((m - 66) / 40, -.45, .45)), when)
    # 段落前倒着涨上来的一个音
    for bar, m in ((16, 'F#5'), (24, 'C#5')):
        y = piano(M(m), .5, 2.4, r)[:int(2.4 * SR)][::-1].copy()
        y *= np.linspace(0, 1, y.size) ** 1.5
        y[-300:] *= np.linspace(1, 0, 300)
        put(dry, pan(y, .2) * .35, at(bar) - y.size)
    dry = conv(dry, soundboard(5))
    # 三拍一次的回声，左右来回
    e = fft_shape(dry, chain(hp(350, 2), lp(2600)))
    d = STEP * 6
    echo = .30 * np.roll(e[::-1], d, 1) + .17 * np.roll(e, 2 * d, 1) + .09 * np.roll(e[::-1], 3 * d, 1)
    return fft_shape(dry, chain(hp(72), bell(260, -2, .9))) + echo, .42


def t_glass():
    r = np.random.default_rng(102)
    b = new()
    for v, bar, ln, m in tied('glass'):
        d = ln * BAR / SR
        y = glass_bow(m, d, min(1.5, d * .45), min(2.4, .8 + d * .4), r)
        p = [-.45, .1, .5][v]
        g = [1, .85, .62][v] * SEC_DYN[section(bar)]
        put(b, np.stack([y[0] * (1 - max(p, 0)), y[1] * (1 + min(p, 0))]) * g, at(bar) - .25 * SR)
    return fft_shape(b, hp(300, 2)), .6


def t_bells():
    r = np.random.default_rng(103)
    b = new()
    for bar, beat, nt, v in CALM_BELL:
        put(b, pan(glass_strike(M(nt), v * r.uniform(.9, 1.1), r), r.uniform(-.7, .7)), at(bar, beat * 4) + r.normal(.004, .012) * SR)
    d = STEP * 3
    b = b + .35 * np.roll(b[::-1], d, 1) + .16 * np.roll(b, 2 * d, 1)
    return fft_shape(b, chain(hp(500, 2), lp(7500, 1))), .8


def t_strings():
    r = np.random.default_rng(104)
    b = new()
    for v, bar, ln, m in tied('str'):
        d = ln * BAR / SR
        sh = [.55, .9, 1, .85, .6] if ln >= 2 else [.75, 1, .8]
        kw = [dict(kind='cello', center=.45, players=4, vib=9), dict(kind='cello', center=.2, players=4, vib=10),
              dict(kind='violin', center=-.15, players=5, vib=11), dict(kind='violin', center=-.45, players=6, vib=12)][v]
        y = bow_note(m, d, r, vel=[.7, .62, .55, .6][v] * SEC_DYN[section(bar)], att=min(1.3, d * .4), rel=1.6, shape=sh, width=.3, bright=(2.0, 1.45), noise=.035, **kw)
        put(b, y, at(bar) - .18 * SR)
    for v, bar, ln, m in [(0, c['bar'], c['len'], c['bass']) for c in CH]:
        d = ln * BAR / SR
        put(b, bow_note(m, d, r, 3, 'cello', .55, att=min(1.2, d * .4), rel=1.2, shape=[.6, 1, .7], vib=6, width=.15, center=.25, bright=(2.0, 1.6), noise=.02), at(bar) - .15 * SR)
    return fft_shape(b, chain(hp(78), bell(300, -2, .8), lp(6500, 1))), .5


def sat(b, amt):
    """先把峰值定到 1 再软饱和，amt 约等于最响处推进去多少。"""
    b = b / np.abs(b).max()
    return np.tanh(b * amt) / amt


def tune(bar):
    """心跳鼓跟着和弦定音：低音落在 82 到 124 赫兹就用低音，再高的用下面的五度音。"""
    c = chord_at(bar)
    m = c['bass'] if c['bass'] <= 47 else c['bass'] - 5
    return hz(m)


GRID = ([0, 3, 6, 8, 11, 14], [0, 3, 6, 10, 12, 14], [0, 2, 5, 8, 10, 13], [0, 3, 6, 9, 12, 14])
PLAN = [0, 0, 1, 3, 0, 1, 0, 3,  0, 1, 0, 3, 2, 1, 2, 3,  2, 2, 2, 1, 2, 3, 2, 3,  0, 3, 1, 2, 0, 3, 1, 3]


def drive(bar):
    """战斗层每小节的重音位置：四种走法按句子排，不是一个小节抄到底。"""
    return GRID[PLAN[bar]]


def lull(bar):
    """第三段前四小节抽空，只剩心跳、拨奏和主题，后面才推得起来。"""
    return 16 <= bar < 20


def under_theme(db_):
    """主题在唱的时候，伴奏弦乐往下让一点。"""
    g = np.zeros(N)
    for bar, notes, _ in MEL:
        for a, d, m in notes:
            g[int(at(bar, a * 4)):int(at(bar, a * 4 + d * 4))] = 1
    w = np.hanning(int(.16 * SR))
    g = np.fft.irfft(np.fft.rfft(g) * np.fft.rfft(np.roll(np.pad(w / w.sum(), (0, N - w.size)), -w.size // 2)), N)
    return 10 ** (-db_ * g / 20)


BEATS = {0: ((0, 8), (0, 8), (0, 8), (0, 6, 12)), 1: ((0, 8), (0, 6, 12), (0, 4, 8), (0, 6, 12)), 3: ((0, 4, 8, 12), (0, 6, 12), (0, 4, 8, 12), (0, 4, 10))}


def heart_at(bar):
    if section(bar) == 2:
        return {16: (0,), 17: (0,), 18: (0,), 19: (0, 8), 20: (0, 8), 21: (0, 8, 12), 22: (0, 4, 8, 12), 23: (0, 4, 8)}[bar]
    return (0, 4, 8) if bar == 31 else BEATS[section(bar)][bar % 4]


def t_heart():
    r = np.random.default_rng(201)
    b = new()
    for bar in range(BARS):
        for s in heart_at(bar):
            up = 1 if s == 0 else (.86 if s == 8 else .74)
            for off, g, f in ((0, 1, tune(bar)), (2, .62, tune(bar) * 1.004)):
                v = np.clip(.82 * up * g * r.uniform(.88, 1.1), 0, 1)
                put(b, drum(f, v, r, T=.5, glide=.6, tau=.022, click=.34, cband=(300, 2200), upper=.65), at(bar, s + off) + (r.normal(0, .003) + (.006 if off else 0)) * SR)
    b = sat(b, 1.7)
    return fft_shape(b, chain(hp(62), bell(190, 3, 1.2), lp(4200, 1))), .16


def t_pizz():
    r = np.random.default_rng(202)
    b = new()
    for bar in range(BARS):
        c = chord_at(bar)
        nx = chord_at((bar + 1) % BARS)
        R = c['bass']
        for i, s in enumerate(drive(bar)):
            cc = chord_at(bar + s / 16)
            fifth = R + 7
            if (fifth % 12) not in cc['pcs']:
                fifth = R + 5 if (R + 5) % 12 in cc['pcs'] else R + 12
            if lull(bar) and i in (1, 4):
                continue
            up = R + 12 if R < 50 else R
            m = ([R, R, fifth, up, fifth, fifth], [R, fifth, up, R, R, fifth], [R, up, R, fifth, up, fifth])[(bar % 4 == 1) + 2 * (bar % 4 == 3)][i]
            if i == 5 and nx['bass'] != R:                    # 走向下一个低音的邻音
                m = next(nx['bass'] + q for q in (2, 1, -1, -2) if (nx['bass'] + q) % 12 in cc['pcs'] and nx['bass'] + q >= 40) if any((nx['bass'] + q) % 12 in cc['pcs'] and nx['bass'] + q >= 40 for q in (2, 1, -1, -2)) else fifth
            v = [1, .66, .74, .9, .64, .72][i] * (.86 + .14 * (section(bar) in (1, 3))) * r.uniform(.92, 1.08)
            put(b, pizz(m, min(1, v), r, .18, snap=.35 if (i == 0 and bar % 4 == 0) else 0), at(bar, s) + r.normal(.002, .005) * SR)
            if i in (0, 3) and section(bar) in (1, 3):
                put(b, pizz(m + 12, v * .55, r, -.35, 2), at(bar, s) + r.normal(.005, .005) * SR)
        if section(bar) in (0, 1) and bar % 2:                # 中提琴拨两下作答
            for s, k in (((7, 2), (15, 1)), ((5, 1), (7, 2)), ((13, 2), (15, 0)))[bar // 2 % 3]:
                put(b, pizz(c['ost'][k] + 12 if bar + s / 16 < 31.5 else c['ost'][0], .45 * r.uniform(.9, 1.1), r, -.45, 2), at(bar, s) + r.normal(0, .006) * SR)
    ir = soundboard(77)
    return fft_shape(conv(b, ir), chain(hp(84), bell(100, -4, 1.2), bell(1700, 6, .7))), .22


TURN = ((0, 1, 2, 1), (0, 2, 1, 2), (2, 1, 0, 1), (1, 0, 2, 0), (0, 0, 1, 2))


def t_spicc():
    r = np.random.default_rng(301)
    b = new()
    for bar in range(BARS):
        st, sec = drive(bar), section(bar)
        if bar in (16, 17):
            continue
        a, z = TURN[(bar * 2 + bar // 4) % 5], TURN[(bar * 3 + 1 + bar // 8) % 5]
        for s in range(16):
            if (bar % 4 == 3 and s == 15) or (bar in (15, 23, 31) and s >= 14):
                continue
            c = chord_at(bar + s / 16)
            k = s - max(x for x in st if x <= s)
            if k >= 2 and (sec == 0 and bar % 8 < 4 or lull(bar)) or k and bar == 18:      # 开头留缝，后面才填满
                continue
            m = c['ost'][(a if s < 8 else z)[min(k, 3)]]
            if k == 0 and sec in (1, 3) and s in st[3:5] and bar % 2:
                m = c['ost'][0] + 12
            ac = 1. if k == 0 else (.44 if k == 1 else .54)
            grow = {0: .82, 1: .95, 2: .45 + .08 * (bar - 16), 3: 1.0}[sec] * (1 + .12 * np.sin(np.pi * (bar % 4 + s / 16) / 4))
            v = min(1., ac * grow * r.uniform(.85, 1.12))
            when = at(bar, s) + (r.normal(0, .004) - (.002 if k == 0 else 0)) * SR
            put(b, spicc(m, v, r, 'cello', .4, .10 if k == 0 else .07), when)
            if bar >= 20 or sec in (1, 3) and (k == 0 or bar % 4 != 0) or bar % 8 >= 6:
                put(b, spicc(m + 12, v * .72, r, 'violin', -.4, .07, 4), when + r.normal(.003, .003) * SR)
    b *= under_theme(2.5)
    return fft_shape(b, chain(hp(130), bell(350, -2, 1), bell(900, -2, .9), bell(3000, 2, .8), lp(9000, 1))), .26


FILL = {7: ((8, 247), (9, 247), (10, 185), (11, 185), (12, 138.6), (13, 123.5)),
        15: ((8, 247), (9.333, 185), (10.667, 247), (12, 185), (13.333, 138.6), (14.667, 123.5)),
        23: tuple((s, (123.5, 138.6, 185, 247)[(s - 4) // 3]) for s in range(4, 14)),
        31: ((6, 185), (7, 185), (9, 247), (10, 138.6), (12, 247), (12.5, 185), (13, 138.6), (13.5, 123.5))}
TOM = (138.6, 185, 123.5, 247)


def t_perc():
    r = np.random.default_rng(302)
    b = new()
    for bar in range(BARS):
        sec, st = section(bar), drive(bar)
        f0 = FILL[bar][0][0] if bar in FILL else 16
        for i, s in enumerate(st):
            if s >= f0 or i == 0 or lull(bar) and i != 3 or (bar + i) % 5 == 0:
                continue
            put(b, drum(TOM[(i * 3 + bar) % 4], [0, .55, .66, .45, .5, .62][i] * r.uniform(.85, 1.12), r, T=.32, glide=.25, click=.35, cband=(1200, 5000), p=[0, -.4, .35, -.1, -.4, .45][i]), at(bar, s) + r.normal(.001, .004) * SR)
        for s in range(min(16, int(f0))):                     # 鬼音：每小节随手落几下，位置不固定
            if s not in st and not lull(bar) and r.random() < (.22, .32, .3, .42)[sec]:
                put(b, drum(185, .18 * r.uniform(.6, 1.4), r, T=.18, glide=.1, click=.5, p=.2), at(bar, s) + r.normal(.003, .005) * SR)
        for j, (s, f) in enumerate(FILL.get(bar, ())):
            k = len(FILL[bar])
            put(b, drum(f, (.40 + .55 * j / (k - 1)) * r.uniform(.93, 1.05), r, T=.34, click=.35, p=.5 - 1. * j / (k - 1)), at(bar, s) + r.normal(0, .003) * SR)
        for s in range(16):                                   # 小玻璃片：重音跟着这一小节的走法
            if lull(bar) or sec == 0 and s % 2 or sec == 1 and s % 4 == 3 or bar == 20 and s % 4 or r.random() < .08:
                continue
            v = .9 if s % 8 == 4 else (.62 if s in st else (.36 if s % 2 == 0 else .22))
            put(b, tick(v * r.uniform(.75, 1.2), r, .55 * np.sin(s * 1.3 + bar)) * .5, at(bar, s) + r.normal(.004, .004) * SR)
    b = sat(b, 1.0)
    return fft_shape(b, chain(hp(105), bell(320, -2, 1))), .28


def t_swell():
    """低弦长弓，每个和弦从弱推到强。"""
    r = np.random.default_rng(303)
    b = new()
    for c in CH:
        d = c['len'] * BAR / SR
        sec = section(c['bar'])
        sh = [.35, .55, .8, 1.] if sec == 2 else [.8, .55, .65, 1.]
        put(b, bow_note(c['bass'], d, r, 4, 'cello', .8, att=.12, rel=.25, shape=sh, vib=5, width=.2, center=.3, bright=(1.7, 1.05), noise=.06), at(c['bar']))
        put(b, bow_note(c['ost'][1], d, r, 4, 'cello', .5, att=.2, rel=.3, shape=sh, vib=8, width=.25, center=-.3, bright=(1.7, 1.1), noise=.06), at(c['bar']))
    return fft_shape(b * under_theme(2), chain(hp(96), bell(300, -2, 1), lp(4500, 1))), .3


BIG = {0: ({0: 1, 10: .62}, {0: .8, 6: .5}, {0: .95, 10: .66}, {0: .85, 6: .55, 9: .6, 12: .72}),
       1: ({0: 1, 3: .58, 10: .72}, {0: .85, 6: .58, 12: .6}, {0: 1, 3: .58, 8: .6}, {0: .9, 6: .6, 9: .66, 12: .78}),
       3: ({0: 1, 3: .62, 6: .55, 11: .8, 14: .5}, {0: .95, 3: .6, 9: .8, 12: .6}, {0: 1, 6: .7, 10: .8, 12: .55}, {0: .95, 2: .5, 5: .7, 10: .8, 13: .75})}
BREAK = {16: {0: 1}, 17: {}, 18: {0: .8}, 19: {0: .7, 12: .5}, 20: {0: .9, 8: .7}, 21: {0: .9, 5: .5, 8: .75, 13: .6}, 22: {0: .85, 4: .6, 8: .75, 12: .7},
         23: {0: .7, 2: .5, 4: .72, 6: .56, 8: .8, 9: .5, 10: .84, 11: .6, 12: .92, 13: .7},      # 一路加密，最后两格留空，等下一小节砸下来
         31: {0: 1, 3: .6, 6: .6, 8: .75, 10: .8, 12: .9}}
CRACK = {0: ((), ((8, .75),), ((8, .6),), ((8, .8),)), 1: (((8, .85),), ((8, .85),), ((8, .85),), ((8, .85), (14, .5))),
         3: (((8, .95),), ((4, .6), (12, .95)), ((8, .95),), ((8, .95), (13, .45), (15, .55)))}


def big_hits():
    return [(bar, s, v) for bar in range(BARS) for s, v in (BREAK[bar] if bar in BREAK else BIG[section(bar)][bar % 4]).items()]


def t_big():
    r = np.random.default_rng(401)
    b = new()
    for bar, s, v in big_hits():
        put(b, big_drum(v * r.uniform(.95, 1.05), r), at(bar, s) + r.normal(0, .002) * SR)
    for bar in range(BARS):
        for s, v in {20: (), 21: ((8, .5),), 22: ((8, .7),), 31: ((8, .8),)}.get(bar, () if section(bar) == 2 else CRACK[section(bar)][bar % 4]):
            put(b, crack(v, r), at(bar, s) + r.normal(.003, .003) * SR)
    b = sat(b, 2.2)
    for bar, v in ((0, .75), (8, .85), (16, .6), (24, 1.)):   # 段落头上碎一块玻璃
        put(b, shatter(v * .26, r, chord_at(bar)['glass']), at(bar))
    return fft_shape(b, chain(hp(44), bell(130, -2, 1.3), bell(420, -3, 1), bell(3000, 1, .8))), .30


def t_chug():
    """低弦重弓，过一点失真，跟着 3+3+2 走。"""
    r = np.random.default_rng(402)
    b = new()
    for bar in range(BARS):
        sec = section(bar)
        st = drive(bar) + [16]
        skip = {0: ((3, 4, 5), (1, 4, 5), (3, 4), ()), 1: ((4,), (2,), (4,), ()), 3: ((), (3,), (4,), ())}
        pat = [(0, 14)] if sec == 2 and bar < 20 else [(0, 6.5), (8, 6.5)] if sec == 2 else \
            [(a, min(z - a - .6, 4.6)) for i, (a, z) in enumerate(zip(st, st[1:])) if i not in skip[sec][bar % 4]]
        if bar == 23:
            pat = [(0, 1.6), (2, 1.6), (4, 1.6), (6, 1.6), (8, 1.6), (10, 1.6), (12, 1.6)]
        for s, ln in pat:
            c = chord_at(bar + s / 16)
            v = (.95 if s in (0, 8) else .75) * r.uniform(.9, 1.08) * (.6 if lull(bar) else 1) * (.8 if sec in (0, 2) else 1)
            for m, g in ((c['bass'], 1.), (c['bass'] + 12, .7)):
                put(b, bow_note(m, ln * STEP / SR, r, 4, 'cello', v * g, att=.018, rel=.12, shape=[1, .7, .85] if ln > 4 else None, vib=0, width=.3, center=.1, bright=(1.35, .8), scatter=.006, noise=.12), at(bar, s) + r.normal(0, .003) * SR)
    lo = fft_shape(b, lp(3500))
    k = 2.2 / np.percentile(np.abs(lo), 99.5)
    b = np.tanh(lo * k) / k * under_theme(2.5)
    return fft_shape(b, chain(hp(98), bell(260, -1, 1), bell(1100, -1.5, .9), bell(2300, 2, 1), lp(4200, 1))), .2


def t_mel():
    """动机：高弦八度齐奏，最后一段加玻璃和钢琴重敲。"""
    r = np.random.default_rng(403)
    b, g = new(), new()
    for bar, notes, v in MEL:
        for a, d, m in notes:
            x = at(bar, a * 4)
            vv = v * (1.06 if a in (1.5, 2.5) else .95) * r.uniform(.95, 1.05)
            dur = d * 4 * STEP / SR * .96
            kw = dict(att=.05, rel=.35, shape=[1, .86, .9], bright=(1.6, 1.0), noise=.07, scatter=.012)
            sec = section(bar)
            put(b, bow_note(m, dur, r, 6, 'violin', vv, width=.4, center=-.3, vib=14, **kw), x + r.normal(0, .005) * SR)
            put(b, bow_note(m - 12, dur, r, 5, 'cello', vv * (.35, .7, .3, .8)[sec], width=.35, center=.3, vib=11, **kw), x + r.normal(.003, .005) * SR)
            if sec == 3 or bar in (12, 14):                    # 往高八度再叠一层，薄薄的
                put(b, bow_note(m + 12, dur, r, 5, 'violin', vv * .4, width=.6, center=0, vib=12, **kw), x + r.normal(.002, .005) * SR)
            if section(bar) == 3:
                put(g, pan(glass_strike(m + 12, .75 * v, r, .7), .35) * .7, x)
                put(g, pan(piano(m, .8, dur + .1, r), .05), x)
                put(g, pan(piano(m + 12, .62, dur + .1, r), .15), x + .004 * SR)
    # 最后一段的玻璃八分音符，像雨点
    for bar in range(24, 31):
        c = chord_at(bar)
        for i, s in enumerate(range(2, 16, 2)):
            put(g, pan(glass_strike(c['glass'][[2, 1, 0][i % 3]] + 12, .34 * r.uniform(.8, 1.2), r, .3), .7 * (-1) ** i), at(bar, s) + r.normal(.002, .004) * SR)
    # 倒着涨起来的玻璃，落在段落头上
    for bar in (0, 8, 16, 24):
        for nt in chord_at(bar)['glass']:
            y = glass_strike(nt + 12, .7, r, .6)[:int(1.9 * SR)][::-1].copy()
            y[-200:] *= np.linspace(1, 0, 200)
            put(g, pan(y, r.uniform(-.7, .7)) * .5, at(bar) - y.size)
    return fft_shape(b, chain(hp(130), bell(420, -1.5, 1), bell(1900, 2, .8), lp(9000, 1))) + fft_shape(g, hp(150)) * .8, .38


# ---------------------------------------------------------------- 响度和混音
def kweight(x):
    b1, a1 = [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, .73248077421585]
    b2, a2 = [1, -2, 1], [1, -1.99004745483398, .99007225036621]
    return signal.lfilter(b2, a2, signal.lfilter(b1, a1, x, axis=-1), axis=-1)


def blocks(x, win=.4, hop=.1):
    y = (kweight(x) ** 2).sum(0)
    c = np.concatenate([[0], np.cumsum(y)])
    w, h = int(win * SR), int(hop * SR)
    i = np.arange(0, max(1, y.size - w + 1), h)
    return (c[np.minimum(i + w, y.size)] - c[i]) / w


def lufs(x):
    p = blocks(x)
    db = lambda q: -.691 + 10 * np.log10(np.maximum(q, 1e-12))
    p = p[db(p) > -70]
    if not p.size:
        return -99.
    p = p[db(p) > db(p.mean()) - 10]
    return float(db(p.mean()))


def true_peak(x):
    return float(20 * np.log10(max(np.abs(signal.resample_poly(c, 4, 1)).max() for c in x) + 1e-12))


def duck(depth_db):
    """大鼓落下时别的低音让一让：鼓点位置是已知的，直接画增益曲线。"""
    g = np.zeros(N)
    n = int(.26 * SR)
    t = np.arange(n) / SR
    e = np.minimum(1, t / .004) * np.exp(-np.maximum(t - .02, 0) / .075)
    for bar, s, v in big_hits():
        i = (int(at(bar, s)) - 200 + np.arange(n)) % N
        g[i] = np.maximum(g[i], e * v)
    return 10 ** (-depth_db * g / 20)


# 轨: (函数, 目标响度)；先各自定响度，再合，免得靠猜
TRACKS = dict(
    piano=(t_piano, -26.0), glass=(t_glass, -29.5), bells=(t_bells, -33.0), strings=(t_strings, -27.5),
    heart=(t_heart, -24.0), pizz=(t_pizz, -22.5),
    spicc=(t_spicc, -24.5), perc=(t_perc, -26.0), swell=(t_swell, -30.0),
    big=(t_big, -24.0), chug=(t_chug, -28.5), mel=(t_mel, -24.5))
LOW = dict(big=42, heart=56)
STEMS = dict(calm=['piano', 'glass', 'bells', 'strings'], combat_1=['heart', 'pizz'], combat_2=['spicc', 'perc', 'swell'], combat_3=['big', 'chug', 'mel'])
CALM_LUFS, FULL_LUFS, HIT_LUFS = -25.5, -18.0, -11.5            # 收尾一击按最响的 0.4 秒算，要压过战斗层最响处


def one(name):
    x, wet = TRACKS[name][0]()
    calm = name in STEMS['calm']
    ir = make_ir(11, 2.4, 3.9, 2.0, .028, .09) if calm else make_ir(12, 1.1, 1.9, 1.1, .018, .07)
    y = x + conv(fft_shape(x, chain(hp(210, 2), lp(7000, 1))), ir) * wet
    y = fft_shape(y, hp(LOW.get(name, 74), 6))                # 40 到 80 赫兹只有鼓能进，长音一律不进
    mid, side = (y[0] + y[1]) / 2, fft_shape((y[0] - y[1]) / 2, hp(180, 2)) * (.8 if calm else 1)      # 低频放正中
    y = np.stack([mid + side, mid - side])
    if name in ('chug', 'swell', 'pizz'):
        y *= duck(3.0 if name != 'pizz' else 1.5)
    y *= 10 ** ((TRACKS[name][1] - lufs(np.concatenate([y, y[:, :SR * 3]], 1))) / 20)
    return name, y.astype(np.float32)


def write24(path, x):
    """24 位 wav，走 ffmpeg，省得自己拼字节。"""
    p = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f64le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'pcm_s24le', path], input=x.T.astype('<f8').tobytes())
    assert p.returncode == 0


def read(path):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f64le', '-ar', str(SR), '-ac', '2', '-'], capture_output=True)
    return np.frombuffer(p.stdout, '<f8').reshape(-1, 2).T.copy()


def tame(calm, cb, top=-2.0):
    """峰值控制：只压战斗层，三条分轨共用同一条增益曲线，所以相加还是等于整层。曲线也按环算。"""
    from scipy.ndimage import maximum_filter1d, uniform_filter1d
    need = np.maximum(np.abs(cb).max(0) / np.maximum(10 ** (top / 20) - np.abs(calm).max(0), .1), 1)
    db = 20 * np.log10(need)
    w = int(.004 * SR)
    hold = maximum_filter1d(db, 2 * w + 1, mode='wrap')
    rel = int(.05 * SR)                                       # 放开时按指数退
    k = db.size // 480
    c = hold[:k * 480 + 0].reshape(k, 480).max(1)             # 每 10 毫秒一格够用
    m = np.stack([np.roll(c, i) * np.exp(-i * 480 / rel) for i in range(20)]).max(0)
    slow_ = np.interp(np.arange(db.size), np.arange(k) * 480 + 240, m, period=db.size)
    g = uniform_filter1d(uniform_filter1d(np.maximum(hold, slow_), w, mode='wrap'), w, mode='wrap')
    return 10 ** (-g / 20), float(g.max()), float((g > .5).mean())


def make_hit():
    """收尾一击：只用升F、升C、B，压在哪个和弦上都不打架；有音高的最低到升F3，重量全靠鼓。第一个采样就是落点。"""
    r = np.random.default_rng(900)
    n = 9 * SR
    d, dr = np.zeros((2, n)), np.zeros((2, n))                # 有音高的和鼓分开过饱和，免得鼓把和弦搅出杂音
    def add(y, t=0., g=1., d=d):
        s = int(t * SR)
        k = min(n - s, y.shape[1])
        d[:, s:s + k] += y[:, :k] * g
    add(big_drum(1, r), 0, 2.6, dr); add(crack(1, r), .002, 1.2, dr); add(big_drum(.9, r), .012, 1.7, dr)
    add(drum(58, 1, r, T=1.1, glide=.9, tau=.05, click=.1, cband=(300, 1500), upper=.25), .004, 1.5, dr)      # 往下沉的一声
    add(shatter(1, r, L('C#5 F#5 B5')), 0, .55)
    for i, nt in enumerate('F#3 C#4 F#4 B4 C#5 F#5'.split()):
        add(pan(piano(M(nt), .85, 6.5, r), (i - 3) * .12), .002 + .003 * i, .75)
    for nt, c in (('F#3', .3), ('C#4', -.3)):
        add(pizz(M(nt), 1, r, c, 4, snap=.7), .001, .55)
        add(bow_note(M(nt), .5, r, 6, 'cello', 1, att=.015, rel=1.6, vib=5, width=.5, bright=(1.4, .85), scatter=.005, noise=.15), 0, .42)
    add(bow_note(M('C#5'), .5, r, 6, 'violin', .8, att=.015, rel=1.6, vib=9, width=.6, bright=(1.4, .9), scatter=.005, noise=.12), 0, .45)
    for i, nt in enumerate('C#6 F#6 B5 C#7 F#5'.split()):
        add(pan(glass_strike(M(nt), .7, r), (-1) ** i * (.2 + .13 * i)), .004 + .021 * i, .55)
    for nt in ('C#5', 'F#5'):
        add(glass_bow(M(nt), 2.6, .5, 4.5, r), .05, .30)
    for bar_off, v in ((1.333, .5), (1.667, .3), (2.667, .28), (3.0, .16)):    # 最后两下心跳
        add(drum(92.5, v, r, T=.55, glide=.5, tau=.022, click=.08, cband=(300, 1500), upper=.35), bar_off, .9, dr)
    d = sat(dr, 3.) * 1.25 + sat(d, 1.2)
    pad = np.concatenate([d, np.zeros((2, 4 * SR))], 1)
    ir = make_ir(13, 2.0, 3.4, 1.8, .02, .08)
    y = pad + conv(fft_shape(pad, chain(hp(200, 2), lp(7000, 1))), ir) * .38
    y = signal.sosfilt(signal.butter(4, 42 / 24000, 'high', output='sos'), y, axis=1)[:, :n]
    y = sat(y, 1.3)
    y[:, -2 * SR:] *= np.cos(np.linspace(0, np.pi / 2, 2 * SR)) ** 2
    m = blocks(y).max()
    return y * 10 ** ((HIT_LUFS - (-.691 + 10 * np.log10(m))) / 20)


def render(out):
    from multiprocessing import get_context
    os.makedirs(out, exist_ok=True)
    with get_context('fork').Pool(4) as pool:
        tr = dict(pool.imap_unordered(one, TRACKS))
    st = {k: sum(tr[t].astype(np.float64) for t in v) for k, v in STEMS.items()}
    st['calm'] *= 10 ** ((CALM_LUFS - lufs(st['calm'])) / 20)
    cb = st['combat_1'] + st['combat_2'] + st['combat_3']
    lo, hi = .1, 5.
    for _ in range(11):                                       # 战斗层的增益：和平时层叠起来正好到目标响度
        g = (lo * hi) ** .5
        c, most, often = tame(st['calm'], cb * g)
        lo, hi = (g, hi) if lufs(st['calm'] + cb * g * c) < FULL_LUFS else (lo, g)
    for k in ('combat_1', 'combat_2', 'combat_3'):
        st[k] *= g * c
    st['combat'] = st['combat_1'] + st['combat_2'] + st['combat_3']
    print(f'峰值控制：最多压 {most:.1f} dB，压过半分贝的时间占 {often * 100:.1f}%')
    st['hit'] = make_hit()
    for k, x in st.items():
        assert np.isfinite(x).all() and np.abs(x).max() < 1, (k, np.abs(x).max())
        write24(f'{out}/{k}.wav', x)
    os.makedirs(f'{out}/tracks', exist_ok=True)
    for k, x in tr.items():
        np.save(f'{out}/tracks/{k}.npy', x)
    meta = dict(name='glass', bpm=BPM, bars=BARS, beatsPerBar=4, sampleRate=SR, loopSamples=N, barSamples=BAR, stepSamples=STEP,
                layers=dict(calm='calm.wav', combat='combat.wav', combatParts=['combat_1.wav', 'combat_2.wav', 'combat_3.wav'], hit='hit.wav'),
                enterBars=[0, 4, 8, 12, 20, 24, 28],              # 战斗层从这些小节头上推进来最有劲；16 到 19 是抽空的一段
                chords=[dict(bar=c['bar'], bars=c['len'], name=c['name']) for c in CH])
    json.dump(meta, open(f'{out}/glass.json', 'w'), ensure_ascii=False, indent=1)
    print('战斗层增益', round(g, 3), {k: round(lufs(x), 1) for k, x in st.items()})


# ---------------------------------------------------------------- 试听
def demo(out):
    from scipy.ndimage import map_coordinates
    s = {k: read(f'{out}/{k}.wav') for k in ('calm', 'combat_1', 'combat_2', 'combat_3', 'hit')}
    T = 37 * BAR + BAR // 2
    A, Z = 24, 28 + BARS                                      # 从 24 小节放到第二圈的 28 小节
    roll = lambda x: np.take(x, np.arange(A * BAR, A * BAR + T + 20 * SR) % N, axis=1)
    calm = roll(s['calm'])
    C = calm[:, :T].copy()
    B = np.zeros((2, T))
    def ramp(bar, beats=1.):
        g = np.clip((np.arange(T) - ((bar - A) * BAR - beats * STEP * 4)) / (beats * STEP * 4), 0, 1)
        return np.sin(g * np.pi / 2) ** 2
    stop = (Z - A) * BAR
    off = np.clip(1 - (np.arange(T) - stop + 100) / (.03 * SR), 0, 1)
    for k, bar, bt in (('combat_1', BARS + 8, 1), ('combat_2', BARS + 10, 1), ('combat_3', BARS + 12, 1)):
        B += roll(s[k])[:, :T] * ramp(bar, bt) * off
    B[:, stop:] += s['hit'][:, :T - stop]
    # 按住 R：像磁带一样先停再倒转，松手再转回来
    n = 6 * SR
    k = int(.35 * SR)
    v = np.concatenate([np.cos(np.linspace(0, np.pi, k)), -np.ones(n - 2 * k), -np.cos(np.linspace(0, np.pi, k))])
    p = T - 1 + np.cumsum(v)
    p = np.minimum(p, T - 1 + k)
    Cl = calm
    Bl = np.concatenate([B, s['hit'][:, T - stop:T - stop + SR]], 1)
    get = lambda x: np.stack([map_coordinates(c, [p], order=3, mode='nearest') for c in x])
    g = np.cos(np.clip((np.arange(n) - (n - 2.2 * SR)) / (2.0 * SR), 0, 1) * np.pi / 2) ** 2
    rew = get(Cl) + get(Bl) * g
    e = int(round(p[-1])) + 1
    tail = Cl[:, e:e + 8 * SR].copy()
    tail[:, -4 * SR:] *= np.cos(np.linspace(0, np.pi / 2, 4 * SR)) ** 2
    x = np.concatenate([C + B, rew, tail], 1)
    x[:, :SR] *= np.sin(np.linspace(0, np.pi / 2, SR)) ** 2
    write24(f'{out}/demo.wav', x)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'{out}/demo.wav', '-c:a', 'libmp3lame', '-b:a', '256k', '-metadata', 'title=glass', f'{out}/demo.mp3'], check=True)
    os.remove(f'{out}/demo.wav')
    spec(x, 1600, 420).save(f'{out}/demo_spectrum.png')
    print('试听', round(x.shape[1] / SR, 1), '秒，', round(lufs(x), 1), 'LUFS，真峰值', round(true_peak(x), 1))


# ---------------------------------------------------------------- 检查
def band(x, a, b):
    X = (np.abs(np.fft.rfft(x, axis=1)) ** 2).sum(0)
    f = np.fft.rfftfreq(x.shape[1], 1 / SR)
    return 10 * np.log10(X[(f >= a) & (f < b)].sum() / X.sum() + 1e-12)


def flux(x, hop=240, win=1024):
    f, t, S = signal.stft(x.mean(0), SR, nperseg=win, noverlap=win - hop, boundary=None, padded=False)
    P = np.log1p(np.abs(S) * 3000)
    return np.maximum(np.diff(P, axis=1), 0).sum(0), hop


def chroma(x):
    """长窗找峰，折到十二个音。"""
    n = x.shape[1]
    X = (np.abs(np.fft.rfft(x * np.hanning(n), 4 * n, axis=1)) ** 2).sum(0)
    f = np.fft.rfftfreq(4 * n, 1 / SR)
    c = np.zeros(12)
    for m in range(40, 90):
        w = (f > hz(m - .3)) & (f < hz(m + .3))
        c[m % 12] += X[w].sum() / f[w].mean()
    return c / c.sum()


def check(out):
    names = ['calm', 'combat', 'combat_1', 'combat_2', 'combat_3', 'hit']
    s = {k: read(f'{out}/{k}.wav') for k in names}
    s['calm+combat'] = s['calm'] + s['combat']
    pit = sum(np.load(f'{out}/tracks/{k}.npy').astype(np.float64) for k in ('pizz', 'spicc', 'swell', 'chug', 'mel'))
    R, T = {}, []
    say = lambda *a: T.append(' '.join(str(q) for q in a))
    say('glass 分析（全部由程序量，没有人听过）\n')
    say('响度、峰值、频段（频段是占本轨总能量的分贝）')
    for k, x in s.items():
        st = -.691 + 10 * np.log10(np.maximum(blocks(x, 3, 1), 1e-12)) if x.shape[1] > 3 * SR else np.array([0.])
        w = x[0], x[1]
        r = dict(seconds=round(x.shape[1] / SR, 3), lufs=round(lufs(x), 2), tp=round(true_peak(x), 2), shortMin=round(float(st.min()), 1), shortMax=round(float(st.max()), 1),
                 dc=float(np.abs(x.mean(1)).max()), corr=round(float(np.corrcoef(*w)[0, 1]), 2),
                 monoLoss=round(float(10 * np.log10(((x[0] + x[1]) ** 2 / 2).sum() / (x ** 2).sum())), 2),
                 bands={f'{a}-{b}': round(float(band(x, a, b)), 1) for a, b in ((20, 40), (40, 80), (80, 160), (160, 400), (400, 1000), (1000, 3000), (3000, 8000), (8000, 20000))})
        R[k] = r
        say(f"  {k:12s} {r['seconds']:7.3f}s  {r['lufs']:6.1f} LUFS  短时 {r['shortMin']}~{r['shortMax']}  真峰值 {r['tp']}  左右相关 {r['corr']}  并成单声道 {r['monoLoss']} dB\n               {r['bands']}")
    say('\n各条轨（混音前后都在 tracks/ 里）')
    for k in TRACKS:
        x = np.load(f'{out}/tracks/{k}.npy').astype(np.float64)
        X = (np.abs(np.fft.rfft(x, axis=1)) ** 2).sum(0)
        f = np.fft.rfftfreq(N, 1 / SR)
        r = {f'{a}-{b}': round(float(band(x, a, b)), 1) for a, b in ((40, 80), (80, 160), (160, 400), (400, 1000), (1000, 3000), (3000, 8000))}
        say(f'  {k:8s} {lufs(x):6.1f} LUFS  真峰值 {true_peak(x):6.1f}  频谱重心 {(X * f).sum() / X.sum():5.0f} Hz  {r}')
    say('\n平时层、叠起来，每两小节的响度')
    for k in ('calm', 'combat', 'calm+combat'):
        say(f'  {k:12s}', ' '.join(f"{-.691 + 10 * np.log10((kweight(s[k][:, i * BAR:(i + 2) * BAR]) ** 2).sum(0).mean()):.0f}" for i in range(0, BARS, 2)))
    say('\n首尾接缝：接缝那几个采样有没有跳变，频谱突变和别的小节线比')
    for k in names[:-1]:
        x = np.concatenate([s[k][:, -2 * SR:], s[k][:, :2 * SR]], 1)
        j = np.abs(np.diff(x[:, 2 * SR - 3:2 * SR + 3], n=2, axis=1)).max()
        near = np.sort(np.abs(np.diff(x[:, 2 * SR - 150:2 * SR + 150], n=2, axis=1)).max(0))
        q = float((near < j).mean() * 100)
        # 频谱突变只和同样落在小节线上的位置比
        fl, hop = flux(np.concatenate([s[k], s[k][:, :SR]], 1))
        fa = lambda i: fl[max(0, int(i / hop) - 5):int(i / hop) + 4].max()
        lines = np.array([fa(b * BAR) for b in range(1, BARS)])
        R[k]['seam'] = dict(jumpPct=round(q, 1), fluxAtSeam=round(float(fa(N)), 1), fluxAtBars=[round(float(lines.min()), 1), round(float(np.median(lines)), 1), round(float(lines.max()), 1)])
        say(f"  {k:12s} 二阶差分 {j:.1e}（前后 3 毫秒内最大 {near[-1]:.1e}，排在 {q:.0f}%）；频谱突变 {fa(N):.0f}，其余 31 条小节线 最小/中位/最大 {lines.min():.0f}/{np.median(lines):.0f}/{lines.max():.0f}；长度 {s[k].shape[1]} 采样（应为 {N}）")
        assert s[k].shape[1] == N
    say('\n节拍：找起音，看离最近的十六分格多远')
    for k in ('calm', 'combat', 'combat_1', 'combat_2', 'combat_3'):
        fl, hop = flux(s[k])
        pk, _ = signal.find_peaks(fl, height=np.percentile(fl, 92), distance=int(.09 * SR / hop), prominence=np.std(fl) * .6)
        t = (pk + 1) * hop + 512                                # 突变算到后一帧的窗中央
        off = ((t + STEP / 2) % STEP - STEP / 2) / SR * 1000
        med = np.median(off)
        # 自相关估拍速
        z = fl - fl.mean()
        ac = np.fft.irfft(np.abs(np.fft.rfft(z, 2 * z.size)) ** 2)[:z.size]
        lag = np.arange(int(.30 * SR / hop), int(1.2 * SR / hop))
        best = lag[np.argmax(ac[lag])] * hop / SR
        R[k]['beat'] = dict(onsets=int(pk.size), medianMs=round(float(med), 1), spreadMs=round(float(np.median(np.abs(off - med)) * 1.48), 1), within25=round(float((np.abs(off - med) < 25).mean()), 3), acPeriodSteps=round(best * SR / STEP, 2))
        say(f"  {k:12s} 起音 {pk.size} 个，偏移中位 {med:.1f} 毫秒（含算法自带的固定偏差），散布 {R[k]['beat']['spreadMs']} 毫秒，25 毫秒内 {R[k]['beat']['within25'] * 100:.0f}%；自相关最强周期 {R[k]['beat']['acPeriodSteps']} 个十六分")
    say('\n和声：每个和弦实际声音里，和弦内音占多少、最强的三个音（战斗层只算有音高的轨，鼓不算）')
    H = []
    for c in CH:
        row = dict(bar=c['bar'], name=c['name'])
        a, b = int(c['bar'] * BAR), int((c['bar'] + c['len']) * BAR)
        for k, z in (('calm', s['calm']), ('combat', pit)):
            ch = chroma(z[:, a:b])
            row[k] = round(float(ch[c['pcs']].sum()), 3)
            row[k + '3'] = [PC[i] for i in np.argsort(-ch)[:3]]
        H.append(row)
        say(f"  第 {c['bar'] + 1:<4} 小节 {c['name']:9s} 平时 {row['calm'] * 100:3.0f}% {row['calm3']}  战斗 {row['combat'] * 100:3.0f}% {row['combat3']}")
    R['harmony'] = H
    # ---- 制作人那一遍盯的几件事
    tr = {k: np.load(f'{out}/tracks/{k}.npy').astype(np.float64) for k in TRACKS}
    for st, ks in STEMS.items():
        a = sum(tr[k] for k in ks)
        g = float((a * s[st]).sum() / (a * a).sum())
        for k in ks:
            tr[k] *= g
    full, db = s['calm+combat'], lambda q: 10 * np.log10(np.maximum(q, 1e-14))
    def clear(notes, a, b):
        """每个旋律音起头 0.35 秒里，它自己前四个谐波的位置上，旋律比别的声音高多少分贝。"""
        o = []
        for x0, m in notes:
            i = (np.arange(int(.35 * SR)) + int(x0)) % N
            A, B = ((np.abs(np.fft.rfft(z[:, i] * np.hanning(i.size), SR * 2, axis=1)) ** 2).sum(0) for z in (a, b))
            q = np.abs(1200 * np.log2(np.maximum(np.arange(A.size) / 2, 1)[None] / (np.arange(1, 5)[:, None] * hz(m)))).min(0) < 45
            o.append(db(A[q].sum() / B[q].sum()))
        return np.array(o)
    say('\n旋律听不听得出来（旋律音自己的谐波上，比别的声音高多少分贝）')
    pn = [(at(b, t * 4), M(q)) for b, t, q, _ in CALM_RH]
    mn = [(at(b, a * 4), m) for b, ns, _ in MEL for a, d, m in ns]
    cp, cm = clear(pn, tr['piano'], s['calm'] - tr['piano']), clear(mn, tr['mel'], s['combat'] - tr['mel'])
    say(f'  平时钢琴 中位 {np.median(cp):.1f}，被盖住的音 {(cp < 0).mean() * 100:.0f}%；战斗主题对其他战斗声部 中位 {np.median(cm):.1f}，被盖住 {(cm < 0).mean() * 100:.0f}%，四段中位', [round(float(np.median([v for v, (x, _) in zip(cm, mn) if x // BAR // 8 == i])), 1) for i in range(4)])
    def grid(x):
        o = []
        for a, b in ((60, 200), (200, 800), (800, 3000), (3000, 12000)):
            y = signal.sosfiltfilt(signal.butter(3, [a / 24000, b / 24000], 'band', output='sos'), x.mean(0))
            e = np.log(np.sqrt((y.reshape(-1, STEP // 2) ** 2).mean(1)) + 1e-4)
            o.append(np.maximum(np.diff(e, prepend=e[-1]), 0).reshape(BARS, -1))
        return np.corrcoef(np.concatenate(o, 1))
    say('\n机械不机械：小节之间起音图案的相关（1 是照抄）')
    R['repeat'] = {}
    for k in ('combat_1', 'combat_2', 'combat_3', 'calm+combat'):
        c = grid(s[k])
        R['repeat'][k] = q = [round(float(np.median([c[i, i - 1] for i in range(1, BARS)])), 2), round(float(np.median([c[i, :i].max() for i in range(1, BARS)])), 2)]
        say(f'  {k:12s} 和上一小节 {q[0]}，和前面最像的那小节 {q[1]}')
    say('\n进来有没有劲：每加一级，整体响度抬多少（取 enterBars 各小节）')
    ld = lambda x, b: -.691 + db((kweight(x)[:, b * BAR:(b + 1) * BAR] ** 2).sum(0).mean())
    acc, prev = s['calm'].copy(), [ld(s['calm'], b) for b in (0, 4, 8, 12, 20, 24, 28)]
    R['enterStep'] = {}
    for k in ('combat_1', 'combat_2', 'combat_3'):
        acc += s[k]
        now = [ld(acc, b) for b in (0, 4, 8, 12, 20, 24, 28)]
        R['enterStep'][k] = round(float(np.mean(np.subtract(now, prev))), 1)
        say(f'  加 {k}: 平均 +{np.mean(np.subtract(now, prev)):.1f} dB，各处', np.round(np.subtract(now, prev), 1).tolist())
        prev = now
    mx = lambda x: float(-.691 + db(blocks(x)).max())
    say(f"  最响的 0.4 秒：平时加战斗 {mx(full):.1f}，收尾一击 {mx(s['hit']):.1f}，一击叠着平时层最坏 {20 * np.log10(np.abs(s['hit']).max() + np.abs(s['calm']).max()):.1f} dBFS")
    lo = signal.sosfiltfilt(signal.butter(4, [40 / 24000, 80 / 24000], 'band', output='sos'), full.mean(0))
    e = db((lo[:N // 960 * 960].reshape(-1, 960) ** 2).mean(1))
    R['subBusy'] = round(float((e > np.percentile(e, 99) - 12).mean()), 3)
    say(f'\n40 到 80 赫兹：占总能量 {band(full, 40, 80):.1f} dB；离它自己最响处 12 dB 以内的时间占 {R["subBusy"] * 100:.0f}%，其余时间空着给爆炸')
    say('  各轨在每个频段里占的百分比')
    bs = ((40, 80), (80, 130), (130, 200), (200, 400), (400, 800), (800, 1600), (1600, 3500), (3500, 8000))
    P = np.array([[10 ** (band(x, a, b) / 10) * (x ** 2).sum() for a, b in bs] for x in tr.values()])
    say('           ', ' '.join(f'{a:>5}' for a, _ in bs))
    for k, row in zip(tr, P / P.sum(0) * 100):
        say(f'    {k:8s}', ' '.join(f'{v:5.0f}' for v in row))
    say('  弦乐和玻璃同时拖长的小二度:', [(c['bar'] + 1, c['name']) for c in CH if any(abs(a - b) == 1 for a in c['str'] for b in c['glass'])] or '没有')
    say('\n乐谱自查：旋律里的非和弦音、收尾一击和每个低音的小二度')
    bad = []
    for bar, beat, nt, _ in CALM_RH:
        c = chord_at(bar + beat / 4)
        if M(nt) % 12 not in c['pcs']:
            bad.append(('平时', bar, beat, nt, c['name']))
    for bar, notes, _ in MEL:
        for a, d, m in notes:
            if m % 12 not in chord_at(bar + a / 4)['pcs']:
                bad.append(('战斗', bar, a, PC[m % 12], chord_at(bar + a / 4)['name']))
    for bar, beat, nt, _ in CALM_BELL:
        if M(nt) % 12 not in chord_at(bar + beat / 4)['pcs']:
            bad.append(('玻璃', bar, beat, nt, chord_at(bar + beat / 4)['name']))
    say('  非和弦音:', bad or '没有')
    hitn = L('F#3 C#4 B4')
    say('  一击里的最低音离各低音的半音数:', sorted({(PC[c['bass'] % 12], hitn[0] - c['bass']) for c in CH}, key=lambda q: q[1]))
    R['nonChord'] = bad
    json.dump(R, open(f'{out}/analysis.json', 'w'), ensure_ascii=False, indent=1)
    open(f'{out}/analysis.txt', 'w').write('\n'.join(T) + '\n')
    print('\n'.join(T))
    pics(out, s)


def spec(x, w, h, lo=30, hi=16000):
    from PIL import Image
    n = 8192
    hop = max(1, (x.shape[1] - n) // w)
    f, t, S = signal.stft(x.mean(0), SR, nperseg=n, noverlap=max(0, n - hop), boundary=None, padded=False)
    P = 20 * np.log10(np.abs(S) + 1e-7)
    ff = np.geomspace(lo, hi, h)[::-1]
    ti = np.clip((np.arange(w) / w * P.shape[1]).astype(int), 0, P.shape[1] - 1)
    P = np.stack([np.interp(ff, f, P[:, i]) for i in ti], 1)
    P = P + 4.5 * np.log2(np.maximum(ff, 50) / 1000)[:, None] * .5
    v = np.clip((P + 95) / 65, 0, 1)[..., None]
    a, b, c = np.array([12, 14, 30.]), np.array([40, 120, 160.]), np.array([255, 240, 200.])
    return Image.fromarray(np.where(v < .5, a + (b - a) * v * 2, b + (c - b) * (v * 2 - 1)).astype(np.uint8))


def pics(out, s):
    """分轨频谱图（对数频率，标小节线）和接缝特写。"""
    from PIL import Image, ImageDraw
    W, Hh = 1600, 300
    rows = ['calm', 'combat_1', 'combat_2', 'combat_3', 'calm+combat', 'hit']
    im = Image.new('RGB', (W, (Hh + 18) * len(rows)), 'white')
    d = ImageDraw.Draw(im)
    for i, k in enumerate(rows):
        y = i * (Hh + 18)
        im.paste(spec(s[k], W, Hh), (0, y + 18))
        d.text((4, y + 3), f'{k}   30 Hz - 16 kHz log; lines: 40 / 80 Hz' + ('; ticks: 8 bars' if k != 'hit' else ''), fill='black')
        for fr in (40, 80):
            yy = y + 18 + int((1 - np.log(fr / 30) / np.log(16000 / 30)) * Hh)
            d.line((0, yy, W, yy), fill=(255, 90, 90))
        if k != 'hit':
            for b in range(8, 32, 8):
                d.line((b * W // 32, y + 18, b * W // 32, y + 40), fill='white', width=2)
    im.save(f'{out}/spectrum.png')
    im = Image.new('RGB', (W, 2 * (Hh + 18)), 'white')
    d = ImageDraw.Draw(im)
    for i, k in enumerate(('calm', 'calm+combat')):
        x = np.concatenate([s[k][:, -6 * SR:], s[k][:, :6 * SR]], 1)
        im.paste(spec(x, W, Hh), (0, i * (Hh + 18) + 18))
        d.text((4, i * (Hh + 18) + 3), f'{k}: last 6 s + first 6 s, seam at centre', fill='black')
        d.line((W // 2, i * (Hh + 18) + 18, W // 2, i * (Hh + 18) + 30), fill='white', width=2)
    im.save(f'{out}/seam.png')


if __name__ == '__main__':
    dict(render=render, demo=demo, check=check)[sys.argv[1]](sys.argv[2])
