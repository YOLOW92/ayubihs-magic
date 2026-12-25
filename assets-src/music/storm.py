"""配乐 storm：暗色电子 + 太鼓 + 失真低音。原创曲，全部音色在这里合成，不用任何采样。

  nice -n 10 python3 storm.py <输出目录>        # 要 numpy scipy numba；在云服务器上跑
  python3 storm_check.py <输出目录>             # 响度、节拍、和声、接缝分析和频谱图

96 拍，32 小节，80 秒整（每小节正好 120000 个采样）。所有声音都写进首尾相接的环形缓冲，
混响、滤波、压限也按环形算，所以尾音会绕回开头，循环点没有接缝。

动机（短而狠）：十六分音符第 0、3、6、8、14 格，音是 根、三、二、升四、五；升四是重音，解决到五。
它在曲子里的变化：原形、倒影、放大一倍（高音旋律）、放大八倍（平时层的长音）、只剩后两个音的回声。
和声低音走向：E E F G A A bB B | E C #G G A bB C B。后半的 Em-Cm-#Gm-Em 是大三度循环，不走常见的预告片四和弦。
低音乐器的基频都在 E2（82 赫兹）以上，40 到 80 赫兹留给爆炸。
"""
import json, os, subprocess, sys
from multiprocessing import Pool
import numpy as np
from numba import njit
from scipy import signal
from scipy.ndimage import minimum_filter1d

SR, BPM, NB = 48000, 96, 32
BAR = SR * 240 // BPM
S16 = BAR // 16
N = NB * BAR
hz = lambda m: 440.0 * 2 ** ((m - 69) / 12)
db = lambda x: 10 ** (x / 20)

# 每个和弦两小节：低音、根音、三度、二度、升四、五度（后四个是离根音几个半音）、长音的四个声部
CH = [
    ("Em9", 40, 64, 3, 2, 6, 7, (52, 59, 66, 67)), ("C/E", 40, 60, 4, 2, 6, 7, (52, 60, 66, 67)),
    ("F#11", 41, 65, 4, 2, 6, 7, (53, 59, 64, 69)), ("Em/G", 43, 64, 3, 2, 6, 7, (55, 59, 64, 66)),
    ("Am9", 45, 69, 3, 2, 6, 7, (57, 60, 64, 71)), ("F/A", 45, 65, 4, 2, 6, 7, (57, 60, 65, 67)),
    ("Gm/Bb", 46, 67, 3, 2, 6, 7, (58, 62, 67, 69)), ("B7b9", 47, 71, 4, 1, 6, 7, (59, 63, 66, 72)),
    ("Em", 40, 64, 3, 2, 6, 7, (59, 64, 67, 71)), ("Cm9", 48, 72, 3, 2, 6, 7, (60, 63, 67, 74)),
    ("G#m9", 44, 68, 3, 2, 6, 7, (59, 63, 68, 70)), ("Em/G", 43, 76, 3, 2, 6, 7, (59, 64, 66, 71)),
    ("Am9", 45, 69, 3, 2, 6, 7, (57, 60, 64, 71)), ("Bb#11", 46, 70, 4, 2, 6, 7, (58, 62, 64, 69)),
    ("C#11", 48, 72, 4, 2, 6, 7, (60, 64, 66, 71)), ("B7b9", 47, 71, 4, 1, 6, 7, (59, 63, 66, 72)),
]
SECTION = {0: "起", 8: "推", 16: "主战", 24: "鼓独", 26: "顶点"}


def motif(c, kind="full"):
    """返回 [(格, 长, 离根音半音, 力度)]"""
    _, _, _, t, n, f, v, _ = CH[c]
    if kind == "full":
        return [(0, 2, 0, .9), (3, 2, t, .82), (6, 1.6, n, .78), (8, 5, f, 1.0), (14, 1.8, v, .86)]
    if kind == "inv":
        return [(0, 2, 0, .9), (3, 2, -4 if t == 3 else -5, .82), (6, 1.6, -2 if t == 3 else -1, .78), (8, 5, -6, 1.0), (14, 1.8, -5, .86)]
    if kind == "tail":
        return [(8, 4, f, .7), (14, 1.8, v, .6)]
    if kind == "aug":
        return [(0, 5.4, 0, .85), (6, 5.4, t, .85), (12, 3.6, n, .8), (16, 11, f, 1.0), (28, 3.8, v, .9)]
    raise KeyError(kind)


# ---------- 基本件 ----------
def rng_of(name):
    return np.random.default_rng(int.from_bytes(name.encode()[:7].ljust(7, b"s"), "little"))


def at(bar, step):
    return int(round((bar * 16 + step) * S16))


def put(buf, x, i, pan=0.0, g=1.0):
    """放进环形缓冲；x 单声道或双声道，pan 是 -1 到 1"""
    if x.ndim == 1:
        a = (pan + 1) * np.pi / 4
        x = np.stack([x * np.cos(a), x * np.sin(a)], 1) * 1.414
    i %= len(buf)
    k = 0
    while k < len(x):
        m = min(len(x) - k, len(buf) - i)
        buf[i:i + m] += (x[k:k + m] * g).astype(np.float32)
        k += m
        i = 0


def ring(x, hp=None, lp=None, order=2, shelf=None):
    """环形滤波：直接乘巴特沃斯频响"""
    X = np.fft.rfft(x, axis=0)
    w = 2j * np.pi * np.fft.rfftfreq(len(x), 1 / SR)
    H = np.ones(len(w), complex)
    for f, kind in ((hp, "high"), (lp, "low")):
        if f:
            b, a = signal.butter(order, 2 * np.pi * f, kind, analog=True)
            H *= np.polyval(b, w) / np.polyval(a, w)
    if shelf:
        f, gain = shelf  # 高架
        A, w0 = np.sqrt(db(gain)), 2 * np.pi * f
        H *= (w * A + w0) / (w / A + w0) if gain else 1
    return np.fft.irfft(X * H[:, None], len(x), axis=0).astype(np.float32)


def make_ir(t60, pre, seed, damp=3500, lo=160, build=.012):
    """房间：分频带衰减的噪声，低频和高频都比中频先死；左右不相关"""
    r = np.random.default_rng(seed)
    n = int(SR * t60 * 1.25)
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    edges = [lo, 320, 640, 1280, 2560, 5120, 10240, 16000]
    for lo_, hi_ in zip(edges[:-1], edges[1:]):
        c = (lo_ * hi_) ** .5
        t6 = t60 * (.8 if c < 300 else 1) / (1 + (c / damp) ** 1.3)
        s = signal.butter(2, [lo_, hi_], "band", fs=SR, output="sos")
        out += signal.sosfilt(s, r.standard_normal((n, 2)), axis=0) * (10 ** (-3 * t / t6))[:, None]
    out *= (1 - np.exp(-t / build))[:, None]
    for _ in range(14):  # 早期反射
        i = int(SR * r.uniform(.004, .06))
        out[i] += r.normal(0, 3, 2) * np.exp(-i / SR / .03)
    out /= np.sqrt((out ** 2).sum(0)).mean()
    return np.concatenate([np.zeros((int(SR * pre), 2)), out]).astype(np.float32)


def verb(x, ir):
    X = np.fft.rfft(x, axis=0)
    return np.fft.irfft(X * np.fft.rfft(ir, len(x), axis=0), len(x), axis=0).astype(np.float32)


@njit(cache=True, fastmath=True)
def saws(freq, det, ph, sr):
    """带限锯齿叠加；det 是各声部的频率倍数"""
    n = len(freq)
    out = np.zeros(n)
    for k in range(len(det)):
        p = ph[k]
        for i in range(n):
            d = freq[i] * det[k] / sr
            p += d
            if p >= 1: p -= 1
            v = 2 * p - 1
            if p < d:
                a = p / d; v -= a + a - a * a - 1
            elif p > 1 - d:
                a = (p - 1) / d; v -= a * a + a + a + 1
            out[i] += v
    return out / np.sqrt(len(det))


@njit(cache=True, fastmath=True)
def lp4(x, fc, q, sr):
    """两级状态变量低通，截止频率逐点变"""
    out = np.empty_like(x)
    a1 = a2 = b1 = b2 = 0.0
    for i in range(len(x)):
        g = np.tan(np.pi * min(fc[i], sr * .45) / sr)
        k = 1 / q
        h = 1 / (1 + g * (g + k))
        v1 = h * (a1 + g * (x[i] - a2)); v2 = a2 + g * v1
        a1 = 2 * v1 - a1; a2 = 2 * v2 - a2
        k = 1.6
        h = 1 / (1 + g * (g + k))
        u1 = h * (b1 + g * (v2 - b2)); u2 = b2 + g * u1
        b1 = 2 * u1 - b1; b2 = 2 * u2 - b2
        out[i] = u2
    return out


def spread(n, r):
    """起始相位：大致对齐，只留一点随机。全随机的话有的音对齐有的抵消，响度会差十分贝；均匀错开则会把基频抵消掉"""
    return .13 + r.uniform(0, .2, n)


def gate(n, a, r, sr=SR):
    """起音、收音都用余弦，n 之后再放 r 秒"""
    m = n + int(r * sr)
    e = np.ones(m)
    k = max(2, int(a * sr)); k = min(k, m)
    e[:k] = .5 - .5 * np.cos(np.pi * np.arange(k) / k)
    k = m - n
    if k > 1:
        e[n:] *= .5 + .5 * np.cos(np.pi * np.arange(k) / k)
    return e


def sos(x, f, kind="high", o=2):
    return signal.sosfilt(signal.butter(o, f, kind, fs=SR, output="sos"), x, axis=0)


# ---------- 音色 ----------
MODES = np.array([1, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156, 3.501, 3.6, 4.06, 4.15, 4.6])  # 圆膜


def taiko(f0, vel, r, t60=.55, slap=1.0, drive=1.4):
    n = int(SR * (t60 * 2.2 + .1))
    t = np.arange(n) / SR
    pos = r.uniform(.25, .6)  # 敲的位置，决定高次模态多少
    x = np.zeros(n)
    bend = 1 + .16 * vel * np.exp(-t / .028)  # 鼓皮绷紧，音高往下落
    ph = 2 * np.pi * np.cumsum(f0 * bend) / SR
    for k, m in enumerate(MODES):
        a = np.exp(-(m - 1) * (1.25 - .75 * vel)) * (abs(np.cos(k * pos * 2.2)) if k else 1)
        x += a * np.sin(ph * m * (1 + r.normal(0, .004)) + r.uniform(0, .5)) * np.exp(-6.9 * t / (t60 / (1 + .55 * (m - 1))))
    w = r.standard_normal(n)
    stick = sos(sos(w, 700), 4200, "low") * np.exp(-t / .0055) * vel ** 1.6 * 1.3
    skin = sos(sos(w, 160), 900, "low") * np.exp(-t / .03) * vel * .9
    x = x * .75 + slap * (stick + skin)
    x *= 1 - np.exp(-t / .0006)
    x = np.tanh(drive * x) / drive
    x[-2000:] *= np.linspace(1, 0, 2000)
    return x * vel


def group(buf, i, f0, vel, r, players=4, width=.7, **k):
    """一排鼓手：各有各的早晚、音高、力度和位置"""
    for p in range(players):
        put(buf, taiko(f0 * (1 + r.normal(0, .014)), np.clip(vel * r.normal(1, .07), .05, 1), r, **k),
            i + int(SR * abs(r.normal(0, .007))), np.linspace(-width, width, players)[p] if players > 1 else r.uniform(-.2, .2), 1 / players ** .5)


def rim(vel, r, f=1150):
    n = int(SR * .12); t = np.arange(n) / SR
    x = sum(a * np.sin(2 * np.pi * f * m * t + r.uniform(0, 6)) * np.exp(-t / d) for m, a, d in ((1, 1, .014), (1.47, .7, .01), (2.31, .5, .007), (3.7, .3, .004)))
    return vel * (x + sos(r.standard_normal(n), 2200) * np.exp(-t / .003) * .8)


def metal(vel, r, dur=1.1, lo=310, hi=6200, n_modes=26):
    """废铁：不成整数倍的一堆模态，带一点互相调制"""
    n = int(SR * dur * 1.5); t = np.arange(n) / SR
    f = np.sort(np.exp(r.uniform(np.log(lo), np.log(hi), n_modes)))
    x = np.zeros((n, 2))
    for q in f:
        d = dur * .32 * (lo / q) ** .45 * r.uniform(.5, 1.5)
        s = np.sin(2 * np.pi * q * t + .8 * np.sin(2 * np.pi * q * .271 * t) * np.exp(-t / .05) + r.uniform(0, 6)) * np.exp(-t / d) * (q / lo) ** -.35
        a = r.uniform(.15, 1.4)
        x += np.stack([s * np.cos(a), s * np.sin(a)], 1)
    x += (sos(r.standard_normal(n), 1800) * np.exp(-t / .008))[:, None] * 2
    x = np.tanh(x * .45 * (.5 + vel))
    x[-2400:] *= np.linspace(1, 0, 2400)[:, None]
    return x * vel


def snare(vel, r):
    """工业军鼓：鼓身两个音、噪声、突然掐断的房间声"""
    n = int(SR * .42); t = np.arange(n) / SR
    body = np.sin(2 * np.pi * np.cumsum(186 * (1 + .35 * np.exp(-t / .012))) / SR) * np.exp(-t / .075) + .5 * np.sin(2 * np.pi * 331 * t) * np.exp(-t / .045)
    nz = r.standard_normal((n, 2))
    crack = sos(sos(nz, 900), 8500, "low") * np.exp(-t / .055)[:, None]
    gated = sos(sos(nz[::-1], 350), 5000, "low") * (.34 * np.exp(-t / .3) * np.clip((.23 - t) / .025, 0, 1))[:, None]
    x = np.tanh(1.7 * (body[:, None] * .9 + crack + gated)) / 1.7
    x[:40] *= np.linspace(0, 1, 40)[:, None]
    return x * vel


OS = 4


def grit(m, n, vel, r, growl=0.0, fall=0.0, fifth=False, dark=1.0):
    """失真低音。返回 (单声道低段, 双声道脏的部分)；没有比 m 更低的次八度"""
    sr = SR * OS
    e = gate(n, .0018, .016)
    t = np.arange(len(e) * OS) / sr
    T = n / SR
    f = hz(m) * (1 + .05 * np.exp(-t / .011)) * 2 ** (-fall * np.clip((t - T * .55) / (T * .45 + 1e-3), 0, 1) ** 2 / 12)
    fc = dark * (240 + 2900 * vel ** 1.5 * np.exp(-t / .11) + 420 * vel) * (1 + growl * .75 * np.sin(2 * np.pi * (BPM / 60 * 3) * t + r.uniform(0, 1)))
    env = (.72 + .28 * np.exp(-t / .07))
    side = []
    for d in (.9962, 1.0041):
        o = saws(f, np.array([1, d]), spread(2, r), sr) * .8
        if fifth:
            o += .55 * saws(f * 1.4983, np.array([d]), r.uniform(0, 1, 1), sr)
        y = lp4(o, fc, 2.2, sr) * env
        y = np.tanh(5.5 * vel * y + .22)
        y = y + .35 * np.sin(2.6 * y)  # 折一下，偶次谐波和毛边
        side.append(signal.resample_poly(y, 1, OS)[:len(e)])
    side = np.stack(side, 1) * e[:, None]
    f1 = f[::OS][:len(e)]
    ph = 2 * np.pi * np.cumsum(f1) / SR
    low = (np.sin(ph) + .28 * np.sin(2 * ph + .4)) * e * env[::OS][:len(e)]
    return low * vel, side * vel


def horn(m, n, vel, r, bright=1.0, long=False):
    """主题的铜：七个锯齿、慢一点开的滤波、一点气声和失真"""
    sr = SR * 2
    e = gate(n, .012 if not long else .05, .09 if not long else .22)
    t = np.arange(len(e) * 2) / sr
    vib = 1 + (.0045 * np.clip((t - .28) / .3, 0, 1) * np.sin(2 * np.pi * 5.3 * t + r.uniform(0, 6)))
    f = hz(m) * vib * (1 - .012 * np.exp(-t / .03))
    a = 1 - np.exp(-t / (.022 if not long else .09))
    fc = bright * (hz(m) * 1.3 + (900 + 3300 * vel ** 1.6) * a * (.45 + .55 * np.exp(-t / (.25 if not long else .9))))
    out = []
    for c in range(2):
        det = 1 + np.array([-.0062, -.0029, .0004, .0033, .0058]) + r.normal(0, .0009, 5)
        y = lp4(saws(f, det, r.uniform(0, 1, 5), sr) + .10 * r.standard_normal(len(t)) * np.exp(-t / .06), fc, .9, sr)
        out.append(signal.resample_poly(np.tanh(2.1 * vel * y + .1), 1, 2)[:len(e)])
    x = np.stack(out, 1) * e[:, None]
    return x * vel


def pluck(m, vel, r, bright):
    n = int(SR * .26); t = np.arange(n * 2) / (SR * 2)
    y = lp4(saws(np.full(len(t), hz(m)), np.array([1, 1.006, .5]), spread(3, r), SR * 2), bright * (.35 + vel) * np.exp(-t / .055) + 180, 2.6, SR * 2)
    y = signal.resample_poly(np.tanh(1.8 * y), 1, 2)[:n] * np.exp(-np.arange(n) / SR / .075)
    y[:48] *= np.linspace(0, 1, 48); y[-960:] *= np.linspace(1, 0, 960)
    return y * vel


def glass(m, n, r, a=1.4, rel=2.4, air=.05, tilt=1.75, parts=9):
    """冷的长音：像弓拉玻璃，奇次谐波为主，每个谐波自己慢慢晃，带一缕同音高的气声"""
    e = gate(n, a, rel)
    L = len(e); t = np.arange(L) / SR
    x = np.zeros((L, 2))
    for c in range(2):
        for d in (-1.8, 2.3):
            f = hz(m) * 2 ** ((d + r.normal(0, .8) + (c - .5) * 1.5) / 1200)
            for k in range(1, parts + 1):
                if f * k > 9000: break
                w = r.uniform(.05, .23)
                amp = k ** -tilt * (1 if k % 2 else .35) * (.65 + .35 * np.sin(2 * np.pi * w * t + r.uniform(0, 6)))
                x[:, c] += amp * np.sin(2 * np.pi * f * k * (1 + .0002 * k * k) ** .5 * t + r.uniform(0, 6))
    nz = r.standard_normal((L, 2))
    bw = hz(m) * 2
    x += air * 13 * sos(nz, [bw * .985, bw * 1.015], "band", 1) * (.6 + .4 * np.sin(2 * np.pi * .13 * t + 1))[:, None]
    return x * e[:, None] * .25


# ---------- 编曲：每个函数写一条分轨 ----------
def hum(r, ms=4.0, late=0.0):
    return int(SR * (r.normal(late, ms) / 1000))


def p_pulse():
    """平时：心跳一样的八分脉冲，三三二重音，隔两小节换气，乒乓回声"""
    r = rng_of("pulse"); b = np.zeros((N, 2), np.float32)
    for bar in range(NB):
        _, bass, root, third, nine, _, fifth, _ = CH[bar // 2]
        lo = bass + 12
        breath = .88 + .12 * np.sin(2 * np.pi * (bar + .5) / 8 - 1.2)
        for s in range(0, 16, 2):
            acc = {0: 1, 6: .82, 12: .74}.get(s, .42)
            if bar % 2 == 1 and s in (8, 10): continue
            if bar % 8 == 7 and s > 6: continue
            m = lo + (12 if s == 6 and bar % 4 == 2 else 0)
            v = np.clip(acc * breath * r.normal(1, .07), .1, 1)
            n = int(SR * .34); t = np.arange(n * 2) / (SR * 2)
            y = lp4(saws(np.full(n * 2, hz(m)), np.array([1, 1.004, .9965]), spread(3, r), SR * 2), 170 + 950 * v ** 1.6 * np.exp(-t / .05), 1.5, SR * 2)
            y = signal.resample_poly(y, 1, 2)[:n] * np.exp(-np.arange(n) / SR / .085) * v
            y[:288] *= .5 - .5 * np.cos(np.linspace(0, np.pi, 288)); y[-960:] *= np.linspace(1, 0, 960)
            put(b, y, at(bar, s) + hum(r, 3), r.uniform(-.1, .1))
    b = ring(b, hp=105)
    mono = b.mean(1)
    for k in range(1, 5):  # 附点八分回声，左右来回，一次比一次暗
        e = np.roll(mono, k * 3 * S16) * .46 ** k
        g = np.zeros_like(b); g[:, k % 2] = e; g[:, 1 - k % 2] = e * .25
        b += ring(g, hp=180 + 60 * k, lp=2600 / k)
    return b + .20 * verb(b, make_ir(2.6, .03, 11, 2600, 220))


def p_cold():
    """平时：四个声部的长音，换和弦时只挪一两步；上面一条线是放大八倍的动机"""
    r = rng_of("cold"); b = np.zeros((N, 2), np.float32)
    for c, ch in enumerate(CH):
        for v, m in enumerate(ch[7]):
            put(b, glass(m, 2 * BAR - int(SR * .3), r, a=1.5 + .25 * v, tilt=1.6), at(c * 2, 0) - int(SR * (.75 - .13 * v)) + hum(r, 60), 0, (.9, .8, .75, .7)[v])
    # (小节, 长几小节, 音, 力度)：E G #F B | A C D C | B C #D #F | E D #F #D
    line = [(0, 1.5, 76, .7), (1.5, 1.5, 79, .75), (3, 1, 78, .7), (4, 3.2, 83, 1), (7.4, .6, 78, .5),
            (8, 1.5, 81, .8), (9.5, 2.4, 84, .8), (12, 2, 86, .9), (14, 1.8, 84, .8),
            (16, 1.8, 83, .8), (18, 1.8, 84, .8), (20, 1.8, 87, 1), (22, 1.8, 90, .8),
            (24, 1.8, 88, .75), (26, 1.8, 86, .75), (28, 1.8, 90, .9), (30, 1.7, 87, .8)]
    hi = np.zeros((N, 2), np.float32)
    for s, d, m, v in line:
        put(hi, glass(m, int(d * BAR), r, a=.9, rel=2.2, air=.09, tilt=2.3, parts=5), at(0, s * 16) - int(SR * .3) + hum(r, 40), 0, v)
    b = ring(b, hp=170, lp=5200) + .55 * ring(hi, hp=400, lp=7000)
    return b * .75 + 1.0 * verb(b, make_ir(4.6, .035, 12, 3200, 260, build=.05))


def bass_bar(bar):
    """低音的格子：(格, 长, 音, 力度, 低吼, 尾巴下滑, 加五度)"""
    c = bar // 2
    _, b, root, t, nine, f4, f5, _ = CH[c]
    pc = lambda iv: 40 + (root + iv - 40) % 12  # 折回 E2 到 bE3
    if bar % 16 == 15:  # 段尾齐奏三下，然后全停
        return [(0, 2, b, 1, 0, 0, 1), (3, 2, pc(1), .95, 0, 0, 1), (6, 3, pc(4), 1, .3, 4, 1)]
    if bar % 2 == 0:
        q = [(0, 2, b, 1, 0, 0, 1), (3, 1.6, pc(t), .84, 0, 0, 0), (6, 1.3, pc(nine), .8, 0, 0, 0), (8, 4.6, pc(f4), 1, .8, 0, 0), (14, 1.7, pc(f5), .88, 0, 0, 0)]
        return q
    v = [
        [(0, 1.2, b, .95, 0, 0, 0), (2, .8, b, .6, 0, 0, 0), (3, 1.6, b, .9, 0, 0, 0), (6, 1.6, b + 12, .8, 0, 0, 0), (11, .8, b, .7, 0, 0, 0), (12, 3, pc(t), .95, .5, 3, 0)],
        [(0, 3, b, 1, .6, 0, 1), (6, .8, b, .75, 0, 0, 0), (7, .8, b, .7, 0, 0, 0), (8, 1.4, b, .9, 0, 0, 0), (14, 1.8, pc(nine), .85, 0, 0, 0)],
        [(0, 1.2, b, .95, 0, 0, 0), (3, 1.2, b, .85, 0, 0, 0), (6, 1.2, b, .85, 0, 0, 0), (8, 1.2, pc(f5), .9, 0, 0, 0), (10, 1.2, pc(f4), .85, 0, 0, 0), (12, 3.4, b, 1, .9, 2, 1)],
    ]
    return v[(bar // 2) % 3]


def p_bass():
    r = rng_of("bass"); lo = np.zeros((N, 2), np.float32); hi = np.zeros((N, 2), np.float32)
    for bar in range(NB):
        for s, d, m, v, gr, fall, fif in bass_bar(bar):
            v = np.clip(v * r.normal(1, .04), .2, 1)
            a, g = grit(m, int(d * S16), v, r, gr, fall, bool(fif), dark=.8 if bar < 8 else 1.0 if bar < 24 else 1.15)
            i = at(bar, s) + hum(r, 2.5, 2)
            put(lo, a, i); put(hi, g, i)
    lo = ring(lo, hp=76, lp=260, order=4)
    hi = ring(ring(hi, hp=190, lp=6500), hp=120, shelf=(1800, 4))
    mid = hi.mean(1, keepdims=True)
    hi = mid + (hi - mid) * 1.5
    return lo * .85 + hi * .62 + .07 * verb(hi, make_ir(.9, .012, 21, 2500, 300))


def p_ost():
    """十六分的拨弦，三三二三三二分组，左右错开；滤波跟着段落开合"""
    r = rng_of("ost"); b = np.zeros((N, 2), np.float32)
    for bar in range(NB):
        if bar % 16 == 15 or bar in (0, 24, 25): continue
        _, bass, root, t, nine, f4, f5, _ = CH[bar // 2]
        base = 52 + (root - 52) % 12
        seq = [0, f5, 12 + nine, 0, f5, 12 + nine, 0, 12, 0, f5, 12 + t, 0, f5, 12 + t, nine + 12, f5]
        op = 700 + 2300 * ((bar % 8) / 7) ** 1.3 * (1.25 if bar >= 16 else .8)
        for s in range(16):
            if r.random() < .05 and s % 8: continue
            acc = 1 if s in (0, 3, 6, 8, 11, 14) else .5
            put(b, pluck(base + seq[s], np.clip(acc * r.normal(.9, .08), .1, 1), r, op), at(bar, s) + hum(r, 3), .62 if s % 2 else -.62)
    b = ring(b, hp=230, lp=7500)
    return b + .28 * verb(b, make_ir(1.5, .02, 31, 3500, 300))


def p_lead():
    """主题。短的那几下是原形和倒影，长的是放大一倍，低音同时还在走原速"""
    r = rng_of("lead"); b = np.zeros((N, 2), np.float32)

    def say(bar, kind, root, g=1.0, octs=((0, 1.0),), bright=1.0):
        for s, d, iv, v in motif(bar // 2, kind):
            for o, og in octs:
                long = d > 4.5
                put(b, horn(root + iv + o, int(d * S16), np.clip(v * r.normal(1, .03), .2, 1), r, bright, long), at(bar, s) + hum(r, 5, 3), 0, g * og)

    R = lambda bar: CH[bar // 2][2]
    low = ((0, 1), (-12, .8)); full = ((0, .9), (-12, .9), (12, .35))
    say(0, "full", R(0), 1, low); say(1, "tail", R(1) + 12, .4)
    say(2, "full", R(2), 1, low); say(3, "tail", R(3) + 12, .4)
    say(4, "full", R(4), 1, low); say(5, "inv", R(5), .8, low); say(6, "aug", R(6), .85, low)
    say(8, "aug", R(8), 1, low); say(10, "aug", R(10), 1, low); say(12, "aug", R(12), 1, full)
    say(14, "full", R(14), 1, full)
    say(16, "full", R(16), 1, full, 1.15); say(17, "inv", R(17), .9, low)
    say(18, "full", R(18), 1, ((0, 1), (-12, .9)), 1.15); say(19, "inv", R(19), .9, low)
    say(20, "full", R(20), 1, full, 1.2); say(21, "inv", R(21), .9, low)
    say(22, "full", R(22), 1, ((0, .85), (-12, 1)), 1.25); say(23, "tail", R(23) - 12, .8, low)
    say(26, "full", R(26), .95, low, 1.1); say(27, "inv", R(27), .85, low)
    say(28, "aug", R(28), 1.1, ((0, 1), (-12, 1)), 1.3); say(30, "full", R(30), 1.05, full, 1.3)
    for bar in (15, 31):  # 段尾三下齐奏
        for s, m, d in ((0, 71, 2), (3, 72, 2), (6, 75, 3)):
            for o in (0, -12, 7 if s == 0 else 12):
                put(b, horn(m + o, int(d * S16), .95, r, 1.2), at(bar, s) + hum(r, 4), 0, .8)
    b = ring(b, hp=150, lp=10000, shelf=(2200, 3))
    return b * .8 + .34 * verb(b, make_ir(2.4, .028, 41, 3400, 260))


def p_wall():
    """撑场面的厚墙：和弦长音，被十六分的门切着走"""
    r = rng_of("wall"); b = np.zeros((N, 2), np.float32)
    for c, ch in enumerate(CH):
        if c in (0, 12): continue
        g = {1: .5, 2: .6, 3: .75}.get(c, 1)
        for m in ch[7]:
            put(b, horn(m, 2 * BAR - S16 * (10 if c in (7, 15) else 1), .6 * g ** .3, r, .8 + .5 * g, True), at(c * 2, 0) + hum(r, 8), 0, g)
    pat = np.array([1, .35, .5, .95, .35, .5, .9, .4, 1, .35, .5, .95, .35, .5, .9, .55])
    t = np.arange(S16) / SR
    one = np.concatenate([p * (.35 + .65 * np.exp(-t / .07)) for p in pat])
    k = np.hanning(481); k /= k.sum()
    env = signal.fftconvolve(np.tile(one, 3), k, "same")[BAR:2 * BAR]
    b *= np.tile(env, NB)[:, None].astype(np.float32)
    b = ring(b, hp=220, lp=5200)
    mid = b.mean(1, keepdims=True); b = mid * .7 + (b - mid) * 1.6
    return b + .3 * verb(b, make_ir(2.0, .02, 51, 3000, 260))


def p_low():
    """大太鼓：和动机同一个节奏型，段落里换花样；鼓独奏那两小节全靠它"""
    r = rng_of("low"); b = np.zeros((N, 2), np.float32)
    A = [[(0, 1), (3, .8), (6, .85), (14, .7)], [(0, .95), (3, .75), (10, .8), (11, .6), (14, .85)],
         [(0, 1), (6, .85), (8, .6), (11, .75), (14, .7)], [(0, .95), (3, .8), (6, .8), (9, .7), (12, .9), (14, .6)]]
    for bar in range(NB):
        q = A[bar % 4]
        if bar < 4: q = q[::2] if bar < 2 else q
        if bar in (24, 25): q = [(0, 1), (3, .85), (6, .9), (8, 1), (11, .8), (13, .55), (14, .9)] if bar == 24 else [(0, 1), (2, .5), (3, .85), (6, .95), (9, .8), (10, .85), (12, 1), (13, .8), (14, .95), (15, .8)]
        if bar % 16 == 15: q = [(0, 1), (3, 1), (6, 1)]
        for s, v in q:
            group(b, at(bar, s) + hum(r, 4), 90, np.clip(v * r.normal(1, .04), .2, 1), r, 5, .65, t60=.5)
    b = ring(b, hp=72, order=3)
    return b + .24 * verb(b, make_ir(1.3, .014, 61, 2600, 150))


def p_high():
    """中鼓、小鼓和鼓边：幽灵音铺底，句尾滚奏，偶尔三连音跟四四拍打架"""
    r = rng_of("high"); b = np.zeros((N, 2), np.float32)
    for bar in range(NB):
        sec = 0 if bar < 8 else 1 if bar < 16 else 2 if bar < 24 else 3
        if bar % 16 != 15:
            for s in range(16):
                acc = {0: .5, 3: .8, 6: .75, 10: .7, 11: .6, 14: .85}.get(s, .28)
                if bar % 2: acc = {0: .5, 2: .6, 5: .75, 8: .6, 11: .8, 13: .65, 14: .55}.get(s, .28)
                if sec == 0 and acc < .5: continue
                if acc < .4 and r.random() < .22: continue
                v = np.clip(acc * r.normal(1, .1), .08, 1) * (.8 if sec < 2 else 1)
                f = 168 if acc >= .7 else 236
                group(b, at(bar, s) + hum(r, 5, 2 if s % 2 else -1), f, v, r, 3, .8, t60=.26, slap=1.2)
        if bar % 4 in (1, 3) and bar % 16 != 15:
            for s in ((4, 7, 12) if bar % 4 == 1 else (5, 9, 13, 15)):
                put(b, rim(r.uniform(.5, .9), r, r.choice([980, 1150, 1320])), at(bar, s) + hum(r, 4), r.choice([-.75, .75]), .16)
        if bar in (11, 13, 21, 25, 29):  # 四分三连音
            for k in range(6):
                group(b, at(bar, k * 16 / 6) + hum(r, 5), 128 if k % 3 == 0 else 150, .6 + .06 * k, r, 3, .5, t60=.34)
        if bar in (7, 23, 27, 30):  # 滚奏推过小节线
            for k in range(8 if bar != 30 else 12):
                n = 8 if bar != 30 else 12
                group(b, at(bar, 16 - n + k) + hum(r, 4), 210 - 80 * k / n, .35 + .6 * (k / n) ** 1.2, r, 3, .9 - .6 * k / n, t60=.3)
    b = ring(b, hp=110)
    return b + .24 * verb(b, make_ir(1.2, .012, 62, 3500, 220))


def p_iron():
    """军鼓压在第三拍，废铁砸在升四那一下；每段开头前有一口倒着吸进来的气"""
    r = rng_of("iron"); b = np.zeros((N, 2), np.float32); hats = np.zeros((N, 2), np.float32)
    for bar in range(NB):
        if bar % 16 != 15 and bar not in (0, 1, 24):
            put(b, snare(np.clip(r.normal(.95, .03), 0, 1), r), at(bar, 8) + hum(r, 2.5, 7))
            if bar % 4 == 3: put(b, snare(.45, r), at(bar, 15) + hum(r, 3, 4))
            if bar % 8 == 5: put(b, snare(.4, r), at(bar, 5) + hum(r, 3, 4))
        if bar % 2 == 0 and bar != 24:
            put(b, metal(r.uniform(.55, .8), r, .9), at(bar, 8) + hum(r, 3), 0, .6)
        if bar in (0, 8, 16, 26, 28):
            put(b, metal(1, r, 2.2, 240, 7500, 40), at(bar, 0) + hum(r, 2), 0, .9)
        if bar % 16 == 15:
            for s in (0, 3, 6):
                put(b, snare(1, r), at(bar, s) + hum(r, 2, 2)); put(b, metal(.8, r, .7), at(bar, s), 0, .6)
        if bar in (7, 15, 23, 25, 27, 31):  # 倒放的铁声，正好在小节线收住
            x = metal(1, r, 2.0, 280, 5200, 36)[:int(1.5 * 4 * S16)][::-1].copy()
            x[:4800] *= np.linspace(0, 1, 4800)[:, None]; x[-240:] *= np.linspace(1, 0, 240)[:, None]
            put(b, x, at(bar + 1, 0) - len(x), 0, .75)
        if bar >= 4 and bar % 16 != 15 and bar not in (24,):
            for s in range(16):
                v = (.9 if s % 4 == 2 else .55 if s % 2 == 0 else .33) * r.normal(1, .13)
                if r.random() < .08: continue
                n = int(SR * (.11 if s in (6, 14) else .045)); t = np.arange(n) / SR
                x = sos(r.standard_normal((n, 2)), 6500) * (np.exp(-t / (n / SR / 4)) * (1 - np.exp(-t / .0008)))[:, None]
                put(hats, x, at(bar, s) + hum(r, 4, 3 if s % 2 else 0), 0, v)
    b = ring(b, hp=160, lp=11000) + .16 * ring(hats, hp=5500, lp=13000)
    return b + .22 * verb(b, make_ir(1.6, .016, 71, 3800, 260))


def p_end():
    """收尾一击：一声，不是一段。E 和 B 没有三度，盖在大多数小节上都不打架"""
    r = rng_of("end"); L = 9 * SR; b = np.zeros((L * 2, 2), np.float32)
    for k in range(3):
        group(b, 480 + int(SR * .004 * k), (88, 90, 132)[k], 1, r, 5, .8, t60=(1.0, .7, .5)[k], drive=1.8)
    dr = ring(b, hp=66, order=3) * 2.4
    x = np.zeros_like(b)
    for m in (40, 47):
        a, g = grit(m, int(1.9 * SR), 1, r, .35, 0, True, 1.1)
        d = np.exp(-np.arange(len(a)) / SR / .75)
        put(x, a * d, 480, 0, .5); put(x, g * d[:, None], 480, 0, .5)
    for m, g in ((52, .9), (59, .9), (64, .8), (66, .35), (71, .5)):
        put(x, horn(m, int(.9 * SR), 1, r, 1.2, True) * np.exp(-np.arange(int(.9 * SR) + int(.22 * SR)) / SR / .5)[:, None], 480 + hum(r, 4), 0, g)
    put(x, metal(1, r, 3.2, 230, 6500, 48), 480, 0, 1.0); put(x, snare(1, r), 480, 0, .8)
    c = np.zeros_like(b)
    for m, g in ((64, .8), (71, .7), (76, .45), (83, .35)):
        put(c, glass(m, int(2.2 * SR), r, a=.25, rel=4.0, tilt=2.0), 480 + int(SR * .05), 0, g)
    x = ring(x, hp=80, lp=9000)
    y = dr + x + .5 * c + .38 * verb(dr * .5 + x + .8 * c, make_ir(3.6, .02, 81, 3000, 200))
    y = y[:L]
    y[:480] = 0  # 前 10 毫秒留白，敲的那一下在 0.010 秒
    y[-3 * SR:] *= (np.cos(np.linspace(0, np.pi / 2, 3 * SR)) ** 2)[:, None]
    return y.astype(np.float32)


# ---------- 响度和总线 ----------
def k_weight(x):
    b1, a1 = [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, .73248077421585]
    b2, a2 = [1, -2, 1], [1, -1.99004745483398, .99007225036621]
    return signal.lfilter(b2, a2, signal.lfilter(b1, a1, x, axis=0), axis=0)


def blocks(x, win=.4, hop=.1):
    p = np.concatenate([np.zeros((1, 2)), np.cumsum(k_weight(x.astype(np.float64)) ** 2, 0)])
    w, h = int(win * SR), int(hop * SR)
    i = np.arange(0, len(x) - w + 1, h)
    return ((p[i + w] - p[i]) / w).sum(1)


def lufs(x):
    z = blocks(x)
    L = lambda v: -.691 + 10 * np.log10(np.maximum(v, 1e-12))
    g = z[L(z) > -70]
    if not len(g): return -99.0
    g = g[L(g) > L(g.mean()) - 10]
    return float(L(g.mean()))


def true_peak(x):
    return 20 * np.log10(max(np.abs(signal.resample_poly(np.tile(x[:, c], 1), 4, 1)).max() for c in (0, 1)) + 1e-12)


def duck(trig, depth, rel=.11):
    """给鼓让路的增益曲线（环形）"""
    q = 48
    e = np.abs(trig).max(1).reshape(-1, q).max(1)
    e = np.minimum(e / np.percentile(e, 99.5), 1)
    s, out, k = 0.0, np.empty(len(e)), np.exp(-q / SR / rel)
    for _ in range(2):
        for i, v in enumerate(e):
            s = max(v, s * k); out[i] = s
    return curve(db(-depth * out), q)


def curve(g, q):
    n = len(g)
    return np.interp(np.arange(n * q), np.arange(n + 1) * q, np.append(g, g[0]))[:, None].astype(np.float32)


def glue(x, thr_over=2.0, ratio=2.0, att=.02, rel=.18):
    q = 48
    p = (x.astype(np.float64) ** 2).sum(1).reshape(-1, q).mean(1)
    thr = 10 * np.log10(p.mean()) + thr_over
    s, out = p.mean(), np.empty(len(p))
    ka, kr = np.exp(-q / SR / att), np.exp(-q / SR / rel)
    for _ in range(2):
        for i, v in enumerate(p):
            k = ka if v > s else kr
            s = k * s + (1 - k) * v; out[i] = s
    over = np.maximum(10 * np.log10(out + 1e-12) - thr, 0)
    return curve(db(-over * (1 - 1 / ratio)), q)


def limit(x, ceil=-1.5, mode="wrap"):
    """前瞻限幅的增益曲线：4 倍过采样找峰，先取窗口最小再平滑"""
    pk = np.zeros(len(x))
    for c in (0, 1):
        y = np.abs(signal.resample_poly(np.concatenate([x[-512:, c], x[:, c], x[:512, c]]) if mode == "wrap" else np.pad(x[:, c], 512), 4, 1))
        pk = np.maximum(pk, y.reshape(-1, 4).max(1)[512:-512])
    g = np.minimum(1, db(ceil) / np.maximum(pk, 1e-9))
    w = 337
    g = minimum_filter1d(g, w * 2 + 1, mode="wrap" if mode == "wrap" else "nearest")
    k = np.hanning(w * 2 + 1); k /= k.sum()
    pad = np.concatenate([g[-w:], g, g[:w]]) if mode == "wrap" else np.pad(g, w, mode="edge")
    return np.convolve(pad, k, "valid")[:, None].astype(np.float32)


def shape():
    """战斗层的大起伏（小节, 分贝）：起得收着，鼓独奏让出来，顶点再抬"""
    p = [(0, -1.5), (4, -1.8), (8, -.6), (13, .2), (15, .4), (16, .3), (22, .3), (23.9, .3), (24, -2), (25.9, -1.2), (26, .2), (28, 1.2), (31, 1.2), (31.9, 0)]
    q = 480
    b = np.arange(N // q) * q / BAR
    g = np.interp(b, [a for a, _ in p], [v for _, v in p], period=NB)
    k = np.hanning(13); k /= k.sum()
    return curve(db(np.convolve(np.concatenate([g[-6:], g, g[:6]]), k, "valid")), q)


PARTS = {"pulse": p_pulse, "cold": p_cold, "bass": p_bass, "ost": p_ost, "lead": p_lead, "wall": p_wall, "low": p_low, "high": p_high, "iron": p_iron, "end": p_end}
# 每条先各自归到这个响度再相加：听不见，只能靠数字配平
LEVEL = {"pulse": -25.0, "cold": -25.5, "bass": -20.5, "ost": -27.0, "lead": -21.0, "wall": -26.0, "low": -18.5, "high": -23.5, "iron": -22.5}
CALM_LUFS, FULL_LUFS, CEIL = -24.0, -18.0, -1.5


def run(name):
    x = PARTS[name]()
    print(name, x.shape, round(lufs(x), 1), flush=True)
    return name, x


def wav(path, x):
    """24 位，带一点抖动"""
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "pcm_s24le", path], stdin=subprocess.PIPE)
    p.communicate(x.astype("<f4").tobytes()); assert p.returncode == 0


def mp3(path, x):
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "libmp3lame", "-b:a", "256k", path], stdin=subprocess.PIPE)
    p.communicate(x.astype("<f4").tobytes()); assert p.returncode == 0


def demo(calm, battle, end):
    """平时 40 秒 → 战斗 40 秒 → 倒放 6 秒 → 收尾一击落在小节线上 → 平时"""
    T = 97
    n = T * SR
    v = np.ones(n)
    a, w, L = 80 * SR, int(.22 * SR), 6 * SR
    u = np.arange(L)
    shape = np.where(u < w, np.cos(np.pi * u / w), -1.0)
    tail = u > L - w
    shape[tail] = -np.cos(np.pi * (u[tail] - (L - w)) / w)
    ramp = np.where(shape < 0, 1 + .9 * (u / L) ** 1.5, 1.0)  # 越倒越快
    want = -7.5 * SR  # 正好倒回三小节，落在小节线上
    pos, neg = shape * (shape > 0), shape * (shape < 0) * ramp
    neg *= (want - pos.sum()) / neg.sum()
    v[a:a + L] = pos + neg
    head = np.concatenate([[0], np.cumsum(v)[:-1]])
    head[a + L:] = np.round(head[a + L]) + np.arange(n - a - L)
    i = np.floor(head).astype(np.int64); f = (head - i)[:, None]
    def read(x):
        p = [x[(i + k) % N] for k in (-1, 0, 1, 2)]  # 三次插值
        return p[1] + .5 * f * (p[2] - p[0] + f * (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3] + f * (3 * (p[1] - p[2]) + p[3] - p[0])))
    g = np.zeros(n)
    s = 40 * SR
    g[s:a + L] = 1; g[s - 240:s] = np.linspace(0, 1, 240)
    k = int(.5 * SR); g[a + L:a + L + k] = np.cos(np.linspace(0, np.pi / 2, k)) ** 2 * .5
    y = read(calm) + read(battle) * g[:, None]
    y = sos(y, 32)  # 倒带掉头那一下转速过零，会留下近乎直流的一坨，滤掉
    j = a + L - 480
    y[j:j + len(end)] += end
    y[:SR] *= np.linspace(0, 1, SR)[:, None]
    y[-3 * SR:] *= (np.cos(np.linspace(0, np.pi / 2, 3 * SR)) ** 2)[:, None]
    return y * limit(y, CEIL, "edge")


def main(out):
    os.makedirs(out + "/parts", exist_ok=True)
    with Pool(5) as p:
        S = dict(p.imap_unordered(run, PARTS))
    end = S.pop("end")
    for k in S:
        S[k] = S[k] * np.float32(db(LEVEL[k] - lufs(S[k])))
    d = duck(S["low"] + .8 * S["iron"], 6.5)
    S["bass"] *= d; S["wall"] *= d ** 1.2; S["ost"] *= d ** .7; S["lead"] *= d ** .35
    calm = S["pulse"] + S["cold"]
    g = np.float32(db(CALM_LUFS - lufs(calm)))
    for k in ("pulse", "cold"): S[k] *= g
    calm = calm * g
    bk = [k for k in S if k not in ("pulse", "cold")]
    for k in bk: S[k] = ring(S[k], shelf=(3200, 2.0))
    battle = sum(S[k] for k in bk)
    gl0 = glue(battle); gl = gl0 * shape()
    # 平时层不动，只调战斗层，让两层相加到目标响度、不过顶
    amp = np.float32(1.0)
    for _ in range(8):
        cur = battle * gl * amp
        lim = limit(calm + cur, CEIL - .3)
        amp *= np.float32(db((FULL_LUFS - lufs(calm + cur * lim))))
    m = gl * amp * lim
    for k in bk: S[k] = S[k] * m
    battle = sum(S[k] for k in bk)
    full = calm + battle
    mx = -.691 + 10 * np.log10(blocks(full).max())
    e = end * np.float32(db(mx + 1.0 - (-.691 + 10 * np.log10(blocks(end).max()))))  # 比战斗最响处再高 1 分贝
    e = e * limit(e, CEIL, "edge")
    wav(out + "/calm.wav", calm); wav(out + "/battle.wav", battle); wav(out + "/end.wav", e)
    for k, x in S.items(): wav(f"{out}/parts/{k}.wav", x)
    mp3(out + "/demo.mp3", demo(calm, battle, e))
    mp3(out + "/full.mp3", full * limit(full, CEIL, "wrap"))
    json.dump({
        "name": "storm", "bpm": BPM, "beats": 4, "bars": NB, "sampleRate": SR, "barSamples": BAR, "loopSamples": N, "seconds": N / SR,
        "layers": {"calm": "一直放", "battle": "叠在 calm 上，不是替换", "end": "一次性，敲击点在 0.010 秒"},
        "sections": [{"bar": k, "name": v} for k, v in SECTION.items()],
        "chords": [{"bar": i * 2, "name": c[0], "bass": c[1], "notes": list(c[7])} for i, c in enumerate(CH)],
        "endAvoidBars": [12, 13, 18, 19],
        "limiterDbMax": round(float(-20 * np.log10(lim.min())), 2), "glueDbMax": round(float(-20 * np.log10(gl0.min())), 2),
    }, open(out + "/meta.json", "w"), ensure_ascii=False, indent=1)
    print("完成", round(lufs(calm), 2), round(lufs(battle), 2), round(lufs(full), 2), "限幅最多", round(float(-20 * np.log10(lim.min())), 1), "胶水最多", round(float(-20 * np.log10(gl0.min())), 1))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "out")
