"""dusk · 黄昏城市：原创配乐，全部数值合成，不用任何采样。90 BPM，32 小节 = 4,096,000 个样本（85.333 秒），48k 立体声。
平时：半速感，电钢琴、圆润贝斯、刷子鼓、远处合成垫，B 段一支远远的圆号式合成音把主题拉长一倍唱。
战斗：同一套和声、同一条时间线，换成十六分放克鼓组、切分贝斯、哇音击弦琴、合成铜管，主题由领奏（小号加合成主音）接过去，铜管和击弦琴在空当里答。主题动机是"短短长落"：两个短音往上跳，落到长音，再退一步。
首尾无缝的做法：所有音按环形写进缓冲（尾巴绕回开头），混响、滤波、压缩也都按环形算。
用法（云机器上）：OUT=/root/music_dusk/out nice -n 10 python3 dusk.py          产物见文件末尾 main()；检查用 dusk_check.py。"""
import os, json, subprocess, sys
import numpy as np
from numba import njit
from scipy import signal as sg
from scipy.io import wavfile
FS = 48000; BPM = 90; BEAT = 32000; S16 = 8000; BAR = 128000; BARS = 32; N = BAR * BARS
SWING = 0.13          # 偶数个十六分往后拖的比例（占一个十六分）
OUT = os.environ.get('OUT', 'out'); rng = np.random.default_rng(20261225)
hz = lambda m: 440.0 * 2 ** ((m - 69) / 12)
db = lambda x: 10 ** (x / 20)

# ───────────────────────── 谱子 ─────────────────────────
# 名字: (贝斯根音, 五度, 七度或替代音, 电钢琴配置, 合成垫配置)。根音压在 E2 到 D3（82 到 147 赫兹），40 到 80 赫兹留给爆炸
CH = {
 'Em9':    (40, 47, 50, [55, 59, 62, 66], [59, 64, 67, 74]),
 'A13':    (45, 52, 55, [55, 59, 61, 66], [57, 61, 67, 73]),
 'Cmaj9':  (48, 43, 47, [52, 55, 59, 62], [55, 64, 67, 74]),
 'C9#11':  (48, 43, 47, [52, 55, 59, 66], [55, 64, 66, 71]),
 'Bm7':    (47, 42, 45, [57, 62, 64, 66], [54, 62, 66, 69]),
 'Am9':    (45, 40, 43, [55, 59, 60, 64], [55, 60, 64, 71]),
 'D13sus': (50, 45, 48, [55, 59, 60, 64], [57, 60, 67, 71]),
 'D13':    (50, 45, 48, [54, 59, 60, 64], [57, 60, 66, 71]),
 'D7b9':   (50, 45, 48, [54, 57, 60, 63], [54, 60, 66, 69]),
 'Gmaj9':  (43, 50, 42, [54, 57, 59, 62], [57, 62, 66, 71]),
 'F#m7b5': (42, 48, 40, [52, 57, 60, 64], [57, 60, 64, 69]),
 'B7b13':  (47, 51, 45, [51, 57, 62, 67], [57, 63, 67, 69]),
 'B7b9':   (47, 42, 45, [51, 57, 60, 66], [57, 63, 66, 72]),
 'B7sus':  (47, 42, 45, [57, 59, 64, 66], [54, 57, 64, 71]),
 'C#m7b5': (49, 43, 47, [55, 59, 61, 64], [55, 61, 64, 71]),
 'E9sus':  (40, 47, 50, [57, 59, 62, 66], [57, 62, 66, 71]),
 'E7b9':   (40, 47, 50, [56, 59, 62, 65], [56, 62, 65, 71]),
 'D/C':    (48, 42, 45, [54, 57, 62, 66], [57, 62, 66, 69]),
 'Bm9':    (47, 42, 45, [57, 61, 62, 66], [54, 61, 66, 69]),
 'Amaj9':  (45, 52, 44, [56, 59, 61, 64], [57, 61, 64, 71]),
 'F#m9':   (42, 49, 52, [57, 61, 64, 66], [57, 61, 66, 73]),
 'Fmaj9':  (41, 48, 52, [57, 59, 64, 67], [57, 60, 67, 71]),
 'G/B':    (47, 50, 43, [55, 57, 62, 66], [55, 62, 66, 71]),
}
FORM = [ # 每小节一个或两个和弦
 ['Em9'], ['Em9', 'A13'], ['Cmaj9'], ['Bm7'], ['Am9'], ['D13sus', 'D13'], ['Gmaj9', 'F#m7b5'], ['B7b13'],
 ['Em9'], ['C#m7b5'], ['Cmaj9'], ['Bm7', 'E7b9'], ['Am9'], ['D13sus', 'D7b9'], ['Gmaj9', 'C9#11'], ['F#m7b5', 'B7b9'],
 ['Cmaj9'], ['D/C'], ['Bm9'], ['E9sus', 'E7b9'], ['Amaj9'], ['F#m9'], ['Fmaj9'], ['B7sus', 'B7b13'],
 ['Em9'], ['A13'], ['Cmaj9'], ['G/B'], ['Am9', 'Bm7'], ['Cmaj9', 'D13sus'], ['Em9', 'C#m7b5'], ['F#m7b5', 'B7b13']]
def segs():
    for b, cs in enumerate(FORM):
        L = 16 // len(cs)
        for i, c in enumerate(cs): yield b, i * L, L, c
def chord_at(b, s):
    cs = FORM[b % BARS]; return cs[min(len(cs) - 1, int(s) * len(cs) // 16)]
# 主旋律 (小节, 十六分位置, 音高, 十六分时值, 力度)
MEL_A = [
 (0,2,71,2,.55),(0,4,74,2,.6),(0,7,78,5,.78),(0,12,76,5,.6), (1,6,73,2,.5),(1,8,76,3,.6),(1,12,71,5,.52),
 (2,2,67,2,.5),(2,4,71,2,.56),(2,7,74,5,.72),(2,12,71,4,.55), (3,6,69,2,.48),(3,8,66,7,.56),
 (4,2,72,2,.55),(4,4,76,2,.62),(4,7,79,5,.8),(4,12,76,5,.62), (5,6,74,2,.52),(5,8,71,3,.58),(5,11,72,1,.42),(5,12,69,4,.55),
 (6,2,71,2,.55),(6,4,74,2,.6),(6,7,78,4,.76),(6,12,76,2,.6),(6,14,72,3,.52), (7,1,74,3,.62),(7,4,71,3,.52),(7,8,67,7,.6)]
MEL_A2 = [ # 变奏：动机推迟一拍、加倚音，后半句让给钟琴答
 (8,4,71,2,.55),(8,6,74,2,.6),(8,9,78,3,.78),(8,12,79,1,.5),(8,13,78,2,.6),(8,15,76,5,.6),
 (10,4,67,2,.52),(10,6,71,2,.58),(10,9,74,4,.74),(10,13,78,2,.6),(10,15,74,4,.56), (11,8,71,2,.55),(11,10,74,2,.55),(11,12,77,4,.66),
 (12,0,76,4,.7),(12,6,72,2,.5),(12,8,71,6,.6), (13,4,67,2,.5),(13,6,69,2,.55),(13,8,72,4,.68),(13,12,75,4,.62),
 (14,0,74,5,.7),(14,8,71,2,.55),(14,10,78,5,.72), (15,2,76,3,.6),(15,6,72,2,.52),(15,8,69,3,.55),(15,12,72,2,.5),(15,14,75,2,.58)]
MEL_B = [ # 拉长一倍的主题，圆号唱
 (16,0,71,4,.74),(16,4,74,4,.65),(16,8,78,14,.85),(17,8,76,4,.65),(17,12,74,4,.6), (18,0,73,8,.7),(18,8,69,4,.55),(18,12,71,4,.6),
 (19,0,78,8,.75),(19,8,77,8,.84), (20,0,76,4,.8),(20,4,80,4,.75),(20,8,83,14,.95),(21,8,81,4,.75),(21,12,80,4,.7),
 (22,0,79,6,.75),(22,6,76,2,.6),(22,8,71,8,.65), (23,0,69,8,.6),(23,8,67,8,.62)]
MEL_A3 = [ # 再现，八度加厚，尾句收拢
 (24,2,71,2,.6),(24,4,74,2,.65),(24,7,78,5,.85),(24,12,76,5,.66), (25,6,73,2,.55),(25,8,76,2,.62),(25,10,78,2,.62),(25,12,73,4,.56),
 (26,2,67,2,.55),(26,4,71,2,.6),(26,7,74,5,.78),(26,12,71,4,.58), (27,4,74,2,.55),(27,6,78,2,.62),(27,8,81,7,.78),
 (28,2,79,2,.7),(28,4,76,2,.62),(28,7,74,4,.66),(28,12,69,3,.55), (29,2,71,2,.58),(29,4,74,2,.6),(29,7,76,3,.68),(29,12,74,4,.56),
 (30,2,71,2,.56),(30,4,74,2,.6),(30,7,76,6,.72), (31,4,69,2,.5),(31,6,72,2,.52),(31,10,69,3,.48)]
BELL = [ # 钟琴：远处的应答
 (3,12,78,2,.4),(3,14,81,4,.45), (7,14,83,2,.35), (9,2,79,2,.45),(9,4,76,2,.4),(9,7,73,5,.5),(9,12,71,4,.4), (11,2,78,2,.4),(11,4,74,4,.45),
 (17,2,81,2,.35),(17,4,78,4,.4), (19,4,83,3,.35), (21,2,85,2,.4),(21,4,80,4,.42), (23,4,76,2,.38),(23,6,78,4,.42), (27,0,83,2,.35),(27,2,81,2,.35), (29,14,83,2,.35),(30,14,79,2,.35),(31,0,76,4,.4)]

# ───────────────────────── 时间、缓冲、环形处理 ─────────────────────────
def at(b, s, late=0.0, hum=0.0):
    """小节、十六分位置 → 样本。带摇摆、整体拖后（秒）和随机偏差（秒）"""
    x = (b * 16 + s) * S16 + (SWING * S16 if int(s) % 2 else 0)
    return int(round(x + (late + float(np.clip(rng.normal(0, hum), -2 * hum, 2 * hum) if hum else 0)) * FS))
def buf(): return np.zeros((2, N))
def put(b, x, p, g=1.0, pan=0.0):
    """环形写入。x 单声道（等功率声像）或 2×n"""
    if x.ndim == 1: a = (pan + 1) * np.pi / 4; x = np.stack([x * np.cos(a), x * np.sin(a)]) * 1.0
    n = x.shape[1]; p %= N; k = min(n, N - p); b[:, p:p + k] += g * x[:, :k]
    if k < n: b[:, :n - k] += g * x[:, k:]
def circ(x, H): return np.fft.irfft(np.fft.rfft(x) * H, x.shape[-1])
def cf(x, *sos):
    """环形滤波：直接乘频响，没有起振暂态"""
    H = 1
    for s in sos: H = H * sg.sosfreqz(s, np.arange(x.shape[-1] // 2 + 1) * 2 * np.pi / x.shape[-1])[1]
    return circ(x, H)
hp = lambda f, o=2: sg.butter(o, f, 'hp', fs=FS, output='sos'); lp = lambda f, o=2: sg.butter(o, f, 'lp', fs=FS, output='sos')
def peak(f, g, q=1.0):
    A = 10 ** (g / 40); w = 2 * np.pi * f / FS; al = np.sin(w) / 2 / q; a0 = 1 + al / A
    return np.array([[(1 + al * A) / a0, -2 * np.cos(w) / a0, (1 - al * A) / a0, 1, -2 * np.cos(w) / a0, (1 - al / A) / a0]])
def lfo(cycles, ph=0.0): return np.sin(2 * np.pi * (np.arange(N) * (round(cycles) / N)) + ph)
def kw(x):
    """K 计权均方（不设门限的 LUFS）"""
    s = np.array([[1.53512485958697, -2.69169618940638, 1.19839281085285, 1, -1.69065929318241, .73248077421585], [1, -2, 1, 1, -1.99004745483398, .99007225036621]])
    y = cf(np.atleast_2d(x), s); return -0.691 + 10 * np.log10(np.sum(np.mean(y ** 2, 1)) + 1e-20)
def gated(x, w=0.4):
    """只算有声的 0.4 秒窗，给稀疏的乐器定音量用"""
    s = np.array([[1.53512485958697, -2.69169618940638, 1.19839281085285, 1, -1.69065929318241, .73248077421585], [1, -2, 1, 1, -1.99004745483398, .99007225036621]])
    y = cf(x, s); n = int(w * FS); m = np.sum((y[:, :N // n * n] ** 2).reshape(2, -1, n).mean(2), 0); L = -0.691 + 10 * np.log10(m + 1e-20)
    a = m[L > -70]; a = a[-0.691 + 10 * np.log10(a) > -0.691 + 10 * np.log10(a.mean()) - 10]; return -0.691 + 10 * np.log10(a.mean())
def lev(x, target): return x * db(target - gated(x))

@njit(cache=True)
def _env(x, atk, rel):
    e = np.zeros(len(x)); v = 0.0
    for i in range(len(x)):
        a = x[i]; v += (a - v) * (atk if a > v else rel); e[i] = v
    return e
def env(x, atk, rel): y = _env(np.tile(np.abs(x).max(0) if x.ndim > 1 else np.abs(x), 2), 1 - np.exp(-1 / atk / FS), 1 - np.exp(-1 / rel / FS)); return y[len(y) // 2:]
def comp(x, over_db, ratio, atk=.008, rel=.16, knee=6.0):
    """门限 = 自身均方根以上 over_db；软拐点；环形"""
    e = 20 * np.log10(env(x, atk, rel) + 1e-9); T = 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12) + over_db; o = e - T
    g = np.where(o < -knee / 2, 0, np.where(o > knee / 2, o, (o + knee / 2) ** 2 / 2 / knee)); return x * db(-g * (1 - 1 / ratio))
@njit(cache=True)
def _svf(x, f, q, mode):
    y = np.zeros(len(x)); a = 0.0; b = 0.0
    for i in range(len(x)):
        g = np.tan(np.pi * min(f[i], 21000.0) / 48000.0); k = 1.0 / q; a1 = 1 / (1 + g * (g + k)); v3 = x[i] - b
        v1 = a1 * a + g * a1 * v3; v2 = b + g * v1; a = 2 * v1 - a; b = 2 * v2 - b; y[i] = v2 if mode == 0 else k * v1
    return y
def svf(x, f, q=.7, mode=0): return _svf(x, np.broadcast_to(np.asarray(f, float), x.shape).copy(), q, mode)
def sat(x, d): return np.tanh(x * d) / d
def fade(x, a=.002, r=.01):
    n = len(x); i = min(n // 2, int(a * FS)); o = min(n // 2, int(r * FS)); x = x.copy()
    if i: x[:i] *= np.sin(np.linspace(0, np.pi / 2, i)) ** 2
    if o: x[-o:] *= np.cos(np.linspace(0, np.pi / 2, o)) ** 2
    return x

def reverb_ir(t60, pre, dark, size, seed, wide=1.0):
    """早期反射加随频率变短的尾巴：按倍频带各自衰减的噪声合起来"""
    r = np.random.default_rng(seed); n = int((t60 * 1.25 + pre) * FS); t = np.arange(n) / FS; o = np.zeros((2, n))
    for lo, hi, k in [(120, 300, .95), (300, 700, 1.05), (700, 1500, 1.0), (1500, 3000, .8), (3000, 6000, .55), (6000, 12000, .32)]:
        bp = sg.butter(2, [lo, hi], 'bp', fs=FS, output='sos'); m = r.normal(size=n); T = t60 * k
        for c in range(2):
            z = sg.sosfilt(bp, wide * r.normal(size=n) + (1 - wide) * m) * np.exp(-6.91 * t / T) * (1 - np.exp(-t / (size * .6))); z *= (dark if hi > 3000 else 1) / np.sqrt((hi - lo)); o[c] += z * np.sqrt(600)
    o = np.roll(o, int(pre * FS), 1); o[:, :int(pre * FS)] = 0; o /= np.sqrt((o ** 2).sum(1)).mean()
    for c in range(2):
        for _ in range(9): o[c, int((pre * .4 + size * r.random()) * FS)] += r.choice([-1, 1]) * r.uniform(.05, .16)
    return o
def rev(x, ir, lo=180, hi=9000):
    n = ir.shape[1]; h = np.zeros((2, N)); h[:, :n] = ir; return cf(np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(h), N), hp(lo), lp(hi, 1))
def delay(x, sec, fb, lo=300, hi=3500, n=5):
    """来回跳的回声"""
    y = np.zeros_like(x); z = x
    for i in range(1, n + 1): z = cf(z[::-1] if i > 1 else z, hp(lo, 1), lp(hi, 1)) * fb; y += np.roll(z, int(round(i * sec * FS)), 1)
    return y

# ───────────────────────── 乐器 ─────────────────────────
def ep(m, v, dur):
    """电钢琴：音叉的基频位移加音叉泛音，送进拾音器的非线性磁场再求导。力度越大位移越大，音色越"叫" """
    f = hz(m); fs = 2 * FS; tau = np.clip(2.6 * (220 / f) ** .6, .5, 4); rel = .09 * (220 / f) ** .3; T = min(dur + rel * 6, tau * 5); t = np.arange(int(T * fs)) / fs
    det = 1 + rng.normal(0, .0004); a = np.exp(-t / tau) * .8 + np.exp(-t / tau / .22) * .2
    x = a * (np.sin(2 * np.pi * f * det * t) + .06 * np.sin(2 * np.pi * f * 1.0022 * t))
    for r, k, d in [(6.27, .11, .22), (17.6, .022, .07), (2.0, .05, .9)]:
        if f * r < 18000: x += k * v ** .8 * np.exp(-t / d) * np.sin(2 * np.pi * f * r * (1 + rng.normal(0, .002)) * t)
    x *= np.minimum(1, t / .0012); g = np.exp(-np.maximum(0, t - dur) / rel); x *= g
    d = (.17 + .86 * v ** 1.6) * (262 / f) ** .28 * min(1, f / 262) ** .75; flux = 1 / (1 + (1.95 * d * x + .5 + rng.normal(0, .02)) ** 2)
    y = np.diff(flux, prepend=flux[0]) * fs / (2 * np.pi * f)
    y = sg.resample_poly(y, 1, 2); n = len(y); k = int(.03 * FS); th = sg.sosfilt(sg.butter(2, [180, 900], 'bp', fs=FS, output='sos'), rng.normal(size=k)) * np.exp(-np.arange(k) / FS / .006) * .02 * v
    y[:min(k, n)] += th[:min(k, n)]; return fade(y, .0005, .02)
@njit(cache=True)
def _string(n, exc, L, s, rho, ap):
    d = np.zeros(L); d[:] = exc[:L]; y = np.zeros(n); p = 0; z = 0.0; ax = 0.0; ay = 0.0
    for i in range(n):
        x = d[p]; q = (1 - s) * x + s * z; z = x; q *= rho; o = ap * q + ax - ap * ay; ax = q; ay = o; d[p] = o; y[i] = x; p = p + 1 if p + 1 < L else 0
    return y
def string(m, v, dur, T60, s, pluck, pick, bright, rel=.03, noise=.1):
    """拨弦：三角形初位移进延迟线，两点拾音，松手时止弦"""
    f = hz(m); D = FS / f; L = int(D - s - .3); fr = D - s - L; ap = (1 - fr) / (1 + fr); n = int((dur + rel * 6) * FS)
    x = np.arange(L) / L; e = np.where(x < pluck, x / pluck, (1 - x) / (1 - pluck)); e = e - e.mean(); e += noise * rng.normal(size=L) * v
    E = np.fft.rfft(e); k = np.arange(len(E)); E *= 1 / (1 + (k * f / bright) ** 2) ** 1.0; e = np.fft.irfft(E, L); e = np.diff(e, prepend=e[-1]); e /= np.sqrt(np.mean(e ** 2)) + 1e-12
    y = _string(n, e, L, s, 10 ** (-3 / (f * T60)), ap); c = int(D * pick); y = y - .85 * np.concatenate([np.zeros(c), y[:-c]]) if c else y
    t = np.arange(n) / FS; y *= np.exp(-np.maximum(0, t - dur) / rel); return fade(y, .0008, .01) * v
def saw(f, n, ph=None):
    """带限锯齿。f 可以是数组"""
    dt = np.broadcast_to(np.asarray(f, float) / FS, (n,)); p = (np.cumsum(dt) + (rng.random() if ph is None else ph)) % 1.0; y = 2 * p - 1
    a = p < dt; t = p[a] / dt[a]; y[a] -= t + t - t * t - 1; b = p > 1 - dt; t = (p[b] - 1) / dt[b]; y[b] -= t * t + t + t + 1; return y
def adsr(n, a, d, s, r):
    t = np.arange(n) / FS; T = n / FS; e = np.minimum(1, t / a) ** 1.3 * (s + (1 - s) * np.exp(-np.maximum(0, t - a) / d)); return e * np.clip((T - t) / r, 0, 1) ** 1.5
def bell(m, v, dur=2.2):
    """钟琴：金属条的 1、4、10 倍模态，马达慢转"""
    f = hz(m); t = np.arange(int(dur * FS)) / FS; y = np.exp(-t / .75) * np.sin(2 * np.pi * f * t) * (1 + .28 * np.sin(2 * np.pi * 4.6 * t + rng.random() * 6))
    y += .22 * v * np.exp(-t / .16) * np.sin(2 * np.pi * 3.984 * f * t) + (.07 * v * np.exp(-t / .04) * np.sin(2 * np.pi * 9.7 * f * t) if 9.7 * f < 19000 else 0); return fade(y * v, .0015, .3)
def horn(m, v, dur):
    """圆号式合成音：暗锯齿，起音往上滑一点，颤音晚来"""
    n = int((dur + .25) * FS); t = np.arange(n) / FS; c = -45 * np.exp(-t / .045) + 9 * np.clip((t - .35) / .5, 0, 1) * np.sin(2 * np.pi * 5.1 * t + rng.random() * 6) + rng.normal(0, 3); f = hz(m) * 2 ** (c / 1200)
    x = .5 * saw(f * .9987, n) + .5 * saw(f * 1.0013, n) + .35 * np.sin(2 * np.pi * np.cumsum(f) / FS); e = adsr(n, .07, .5, .8, .24)
    air = sg.sosfilt(sg.butter(1, [1.6 * hz(m), min(6 * hz(m), 9000)], 'bp', fs=FS, output='sos'), rng.normal(size=n)) * (e * .035 + .1 * np.exp(-t / .03) * np.minimum(1, t / .004))
    return (svf(x * e, 1.15 * hz(m) + (900 + 900 * v) * e * (.6 + .25 * np.exp(-t / .3) + .15 * np.clip(t / (dur + .01), 0, 1)), .75) + air) * v
def brass(m, v, dur, bite=1.0):
    """铜管组的一个声部：三只人，各自音准和进点有差"""
    n = int((dur + .09) * FS); t = np.arange(n) / FS; y = np.zeros(n)
    for _ in range(3):
        o = int(abs(rng.normal(0, .006)) * FS); c = rng.normal(0, 6) - 70 * np.exp(-t / .022) + 7 * np.clip((t - .2) / .3, 0, 1) * np.sin(2 * np.pi * rng.uniform(4.8, 5.6) * t + rng.random() * 6)
        e = adsr(n, .018, .11, .72, .07); z = saw(hz(m) * 2 ** (c / 1200), n) * e; y += np.concatenate([np.zeros(o), svf(z, 500 + 5200 * v * bite * e ** 1.6, .75)[:n - o]])
    return y * v / 3
def lead(m, v, dur):
    """战斗领奏：两支小号加一条失谐合成主音，带音头的气声；长音后半才起颤音"""
    n = int((dur + .1) * FS); t = np.arange(n) / FS; f = hz(m); vib = 11 * np.clip((t - .22) / .25, 0, 1) * np.sin(2 * np.pi * 5.4 * t + rng.random() * 6); y = np.zeros(n); e = adsr(n, .012, .16, .78, .08)
    for dt, g, sc in [(-6, .5, 90), (5, .5, 60), (0, .45, 25)]: y += g * saw(f * 2 ** ((dt + rng.normal(0, 2) - sc * np.exp(-t / .02) + vib) / 1200), n)
    y = svf(y * e, 1.4 * f + (900 + 4600 * v) * e ** 1.5 * (.62 + .38 * np.exp(-t / .09)), .9); y = np.tanh(1.5 * y) / 1.5
    return fade((y + bpn(n, 1800, 7000, 1) * .13 * np.exp(-t / .012) * np.minimum(1, t / .001)) * v, .001, .02)
# ── 鼓 ── 鼓皮音高都调到 E 小调里（G、B、D、F#）：第一版刷子鼓在 212 赫兹，等于每小节垫一个 G#，跟和弦打架
def bpn(n, lo, hi, o=2): return sg.sosfilt(sg.butter(o, [lo, hi], 'bp', fs=FS, output='sos'), rng.normal(size=n))
def tt(d): return np.arange(int(d * FS)) / FS
def modes(fs_, ds, gs, d, ph=True):
    t = tt(d); y = np.zeros(len(t))
    for f, k, g in zip(fs_, ds, gs): y += g * np.exp(-t / k) * np.sin(2 * np.pi * f * t + (rng.random() * 6.28 if ph else 0))
    return y
_cym = np.random.default_rng(7)
def cymbal(k, lo, hi, tau, seed):
    r = np.random.default_rng(seed); f = lo * (hi / lo) ** r.random(k); return f, tau * (lo / f) ** .55 * r.uniform(.5, 1.5, k), r.uniform(.3, 1, k) * (f / lo) ** -.12
HAT = cymbal(110, 3200, 16500, 1.0, 11); RIDE = cymbal(150, 420, 15000, 5.0, 12); CRASH = cymbal(260, 380, 16000, 4.2, 13)
def kick(v, hard):
    t = tt(.34); f0, f1 = (225, 81) if hard else (150, 84); f = f1 + (f0 - f1) * np.exp(-t / (.013 if hard else .018)) - 5 * np.clip(t / .2, 0, 1); y = np.sin(2 * np.pi * np.cumsum(f) / FS) * np.exp(-t / (.085 if hard else .1)) * np.minimum(1, t / .0015)
    y += (.07 if hard else .05) * modes([176, 262], [.05, .03], [1, .7], .34); n = int(.012 * FS); y[:n] += (.55 if hard else .08) * v * bpn(n, 1800, 5200) * np.exp(-np.arange(n) / FS / .0028)
    return fade(np.tanh(y * (1.6 if hard else .9)) * v, .0004, .03)
def snare(v, hard=True):
    """鼓皮模态加响弦噪声。轻的（鬼音）响弦短、鼓皮多"""
    d = .26; t = tt(d); b = rng.normal(0, .006) + 1; p = 1 + .05 * v * np.exp(-t / .012); y = np.zeros(len(t))
    for f, k, g in [(196, .055, 1), (311, .038, .55), (437, .028, .4), (565, .022, .28), (742, .016, .2)]: y += g * np.exp(-t / k) * np.sin(2 * np.pi * np.cumsum(f * b * p) / FS)
    w = bpn(len(t), 1400, 9500, 1) * (np.exp(-t / (.035 + .055 * v)) * (.35 + .75 * v)) * np.minimum(1, t / .0012); w += .5 * bpn(len(t), 3800, 13000, 1) * np.exp(-t / .012) * v
    return fade((.55 * y + 1.0 * w) * v ** 1.25, .0003, .03)
def rim(v): return fade(modes([520, 1180, 1710, 2630], [.018, .012, .009, .006], [1, .8, .7, .4], .1) * v, .0002, .02)
def hat(v, op=0.0, d=None):
    d = d or (.09 + .5 * op); f, k, g = HAT; t = tt(d + .05); y = modes(f, np.clip(k * (.02 + .3 * op), .006, .5), g * rng.uniform(.6, 1.4, len(f)), d + .05) / 9
    y += .55 * sg.sosfilt(sg.butter(2, 6800, 'hp', fs=FS, output='sos'), rng.normal(size=len(t))) * np.exp(-t / (.014 + .13 * op)); y *= np.exp(-np.maximum(0, t - d) / .008); y[:60] *= np.linspace(0, 1, 60); return y * v
def ride(v, d=1.6):
    f, k, g = RIDE; t = tt(d); y = modes(f, k * .32, g * rng.uniform(.6, 1.4, len(f)), d) / 11 * np.minimum(1, .25 + t / .02); y += .5 * modes([3120, 4710, 6930], [.03, .022, .015], [1, .7, .5], d); return fade(y * v, .0006, .4)
def crash(v, d=3.4):
    f, k, g = CRASH; t = tt(d); y = modes(f, k * .3, g * rng.uniform(.5, 1.5, len(f)), d) / 13 * (1 - .75 * np.exp(-t / .03)); y += .5 * bpn(len(t), 2500, 14000, 1) * np.exp(-t / .3) * (1 - .6 * np.exp(-t / .015)); return fade(y * v, .0008, .8)
def tap(v):
    """刷子点鼓面：十几根钢丝前后脚落下"""
    t = tt(.2); y = np.zeros(len(t))
    for _ in range(14): o = int(abs(rng.normal(0, .006)) * FS); n = int(.03 * FS); y[o:o + n] += bpn(n, 1300, 7500, 1) * np.exp(-np.arange(n) / FS / .007) * rng.uniform(.4, 1)
    y += 1.1 * modes([246.9, 370], [.04, .028], [1, .5], .2) + .8 * bpn(len(t), 1800, 7000, 1) * np.exp(-t / .05); return fade(y * v, .0008, .03)
def shaker(v):
    t = tt(.11); e = np.where(t < .022, (t / .022) ** 2, np.exp(-(t - .022) / .022)); return fade(bpn(len(t), 5200, 12500, 1) * e * v, .001, .02)
def conga(f, v, slap=0.0):
    t = tt(.35); y = np.sin(2 * np.pi * np.cumsum(f * (1 + .07 * np.exp(-t / .01))) / FS) * np.exp(-t / (.1 - .06 * slap)) + .35 * modes([f * 1.84, f * 2.7], [.035, .02], [1, .6], .35); n = int(.02 * FS); y[:n] += (.3 + 1.1 * slap) * bpn(n, 1200, 5500, 1) * np.exp(-np.arange(n) / FS / .004); return fade(y * v, .0004, .04)
def tom(f, v):
    t = tt(.5); y = np.sin(2 * np.pi * np.cumsum(f * (1 + .45 * np.exp(-t / .02))) / FS) * np.exp(-t / .15) + .3 * modes([f * 1.6, f * 2.2], [.06, .04], [1, .6], .5); n = int(.02 * FS); y[:n] += .5 * bpn(n, 1500, 6000, 1) * np.exp(-np.arange(n) / FS / .004); return fade(np.tanh(1.3 * y) * v, .0004, .06)

# ───────────────────────── 编曲：平时 ─────────────────────────
SEG = list(segs()); nxt = lambda i: CH[SEG[(i + 1) % len(SEG)][3]][0]
def near(r, to): return min((r - 12, r, r + 12), key=lambda x: abs(x - to))
def play_ep(b, notes, bar, s, dur, v, late=.012, roll=.011, g=1.0):
    p = at(bar, s, late, .005)
    for i, m in enumerate(sorted(notes)): put(b, ep(m, float(np.clip(v * rng.uniform(.88, 1.1), .1, 1)), dur * S16 / FS), p + int((i * roll * rng.uniform(.6, 1.4)) * FS), g, (m - 66) / 60)
def comp_ep():
    b = buf(); P = [[(0, 9, .5, 'a'), (10, 5, .34, 't')], [(0, 5, .48, 'a'), (6, 2, .26, 't'), (9, 6, .4, 'a')], [(0, 7, .5, 'a'), (7, 2, .28, 't'), (11, 4, .36, 't')], [(0, 12, .52, 'a'), (14, 2, .26, 't')], [(0, 3, .46, 'a'), (5, 8, .4, 'a')], [(0, 2, .3, 'l'), (2, 6, .48, 'a'), (10, 5, .33, 't')]]; PB = [[(0, 14, .5, 's')], [(0, 7, .48, 's'), (10, 5, .36, 's')], [(2, 12, .46, 's')]]; ORD = [0, 0, 1, 3, 4, 0, 0, 2, 5, 1, 3, 0, 4, 0, 0, 0, 0, 1, 2, 0, 0, 1, 2, 0, 0, 5, 4, 3, 0, 0, 0, 0]; H = [[(0, 7, .47, 'a')], [(0, 3, .45, 'a'), (3, 5, .36, 't')], [(0, 5, .47, 'a'), (6, 1.6, .26, 't')]]
    for i, (bar, s, L, c) in enumerate(SEG):
        hi = ([.9, .94, .98, 1.0, .96, 1.0, 1.04, .94] + [.98, 1.0, 1.02, 1.04, 1.0, 1.04, 1.08, 1.0] + [.84, .88, .92, .9, 1.0, 1.04, .96, .9] + [1.06, 1.08, 1.08, 1.12, 1.06, 1.02, .92, .84])[bar]; v3 = {'a': CH[c][3], 't': CH[c][3][-3:-1], 'l': CH[c][3][:2], 's': [m for m in CH[c][3] if m < 63][:3]}; B = bar // 8 == 2
        for ds, d, v, w in ((PB[ORD[bar]] if B else P[ORD[bar]]) if L == 16 else H[(bar + s // 8 + bar // 8) % 3]): play_ep(b, v3['s' if B else w], bar, s + ds, d, v * hi)
    return b
def mel_ep():
    b = buf()
    for bar, s, m, d, v in MEL_A + MEL_A2 + MEL_A3:
        p = at(bar, s, .016 + (.01 if v > .7 else 0), .007); put(b, ep(m, min(1, v * rng.uniform(.93, 1.06)), d * S16 / FS * 1.02), p, 1, .12)
        if bar >= 24: put(b, ep(m - 12, v * .62, d * S16 / FS * .95), p + int(.006 * FS), .8, -.05)
    return b
def horn_line():
    b = buf()
    for bar, s, m, d, v in MEL_B: p = at(bar, s, .015, .006); put(b, horn(m, v, d * S16 / FS), p, 1, -.12); put(b, horn(m - 12, v * .8, d * S16 / FS), p + int(.009 * FS), .4, .3)
    return b
def bells():
    b = buf()
    for bar, s, m, d, v in BELL: put(b, bell(m, v), at(bar, s, .01, .008), 1, .35 if m % 2 else -.3)
    return b
def pad():
    b = buf(); lv = {0: .55, 1: .85, 2: .8, 3: 1.0}; mv = 1 + .3 * lfo(5) + .18 * lfo(13, 1.1)
    for bar, s, L, c in SEG:
        g = lv[bar // 8] * (.6 if bar < 4 or bar == 31 else .8 if bar == 30 else 1); p = at(bar, 0) + s * S16 - int(.12 * FS); n = L * S16 + int(.62 * FS); idx = (p + np.arange(n)) % N
        for i, m in enumerate([m - 12 if bar // 8 == 2 and m > 68 else m for m in CH[c][4]]):
            e = adsr(n, .42, 1, 1, .5)
            for c2, pan in [(-7, -.75), (-3, .4), (0, 0), (4, -.45), (8, .75)]: put(b, svf(saw(hz(m) * 2 ** ((c2 + rng.normal(0, 1)) / 1200), n), (520 + 420 * g) * mv[idx], .6) * e, p, g * (.8 if i == 0 else 1) / 5, pan)
    return b
def bass_calm():
    b = buf()
    def n(m, bar, s, d, v): put(b, string(m, v * rng.uniform(.95, 1.05), d * S16 / FS, 3.2, .42, .31, .12, 5, rel=.045, noise=.02), at(bar, s, .02, .005))
    for i, (bar, s, L, c) in enumerate(SEG):
        r, f, q = CH[c][:3]; t = nxt(i); ap = t - 1 if (bar + s) % 3 else t + 1; ap = ap if ap >= 40 else t + 7
        if L == 16:
            if bar % 2 == 0: n(r, bar, 0, 8.5, .8); n(f, bar, 10, 3.5, .6); n(ap, bar, 14, 1.8, .55)
            else: n(r, bar, 0, 6, .78); n(r + 12 if r < 44 else f, bar, 7, 2, .5); n(q, bar, 10, 3, .58); n(ap, bar, 14, 1.9, .52)
        else:
            n(r, bar, s, 5.5, .76)
            if (bar + s // 8) % 2: n(ap, bar, s + 6, 1.8, .52)
    return b
def brushes():
    b = buf(); sw = np.zeros((2, N)); ph = np.arange(N) / BEAT; nz = rng.normal(size=N); jt = np.interp(np.arange(N) / BEAT, np.arange(129), np.append(z0 := rng.normal(0, 1, 128), z0[0])); ph = ph + .035 * jt   # 刷子画圈：每拍一圈，二四拍收紧
    gb = np.interp((np.arange(N) / BEAT) % 128, np.arange(129) , np.append(z1 := rng.uniform(.6, 1.15, 128), z1[0])); e = (.26 + .74 * np.abs(np.sin(np.pi * ph)) ** 1.6 * (.75 + .25 * np.sin(np.pi * ph / 2 + .4))) * gb; pn = .45 * np.sin(np.pi * ph); a = (pn + 1) * np.pi / 4; z = cf(nz, hp(1500, 1), lp(5200, 1)) * e; z = z * .6 + cf(nz, hp(4200, 1), lp(9000, 1)) * e ** 2.5 * .5; sw[0] = z * np.cos(a); sw[1] = z * np.sin(a)
    for bar in range(BARS):
        if bar in (16, 17): continue   # B 段开头鼓让开，只剩画圈
        put(b, tap(.8 * rng.uniform(.9, 1.08)), at(bar, 8, .022, .005), 1, -.08)
        for s, v, pr in [(3, .2, .5), (7, .26, .7), (11, .22, .55), (14, .3, .6), (15, .18, .35)]:
            if rng.random() < pr: put(b, tap(v * rng.uniform(.8, 1.2)), at(bar, s, .015, .007), 1, .12)
        if bar % 8 == 7:
            for k, s in enumerate([12, 13, 14, 15]): put(b, tap(.3 + .09 * k), at(bar, s, .012, .005), 1, .25 - .15 * k)
    return b, sw
def soft_kit():
    k, c = buf(), buf()
    for bar in range(BARS):
        if bar in (16, 17): continue
        for s, v in [(0, .7), (10, .5)] + ([(7, .32)] if bar % 4 == 3 else []): put(k, kick(v * rng.uniform(.93, 1.05), False), at(bar, s, .008, .004))
        if bar >= 8 and bar not in (15, 24, 25, 30, 31):
            for s, v in [(0, .5), (4, .38), (7, .22), (8, .46), (12, .4), (15, .24)]:
                if bar >= 16 or s in (0, 4, 8, 12): put(c, ride(v * rng.uniform(.8, 1.15)), at(bar, s, .008, .006), 1, .4)
        for s in (4, 12): put(c, hat(.45 * rng.uniform(.85, 1.1), .02, .05), at(bar, s, .004, .004), .9, -.3)
    return k, c

# ───────────────────────── 编曲：战斗 ─────────────────────────
# 底鼓和贝斯成对写。贝斯音: (位置, 级数, 时值, 力度)；R 根 O 高八度 F 五 S 七 A 走向下一和弦 x 闷音
GROOVE = [
 ([(0, 1), (3, .6), (10, .95)], [(0, 'R', 2.2, 1), (3, 'O', .8, .75), (5, 'x', .4, .4), (6, 'S', 1.2, .72), (9, 'x', .4, .4), (10, 'R', 1.7, .92), (13, 'F', .8, .7), (14, 'A', 1.5, .82)], [(7, .22), (9, .3), (15, .26)]),
 ([(0, 1), (7, .8), (11, .85)], [(0, 'R', 1.4, 1), (2, 'x', .4, .45), (3, 'R', .8, .7), (7, 'O', 1.6, .85), (10, 'S', .8, .7), (11, 'R', 1.6, .88), (14, 'O', .7, .7), (15, 'A', .8, .78)], [(2, .2), (6, .28), (9, .32), (14, .24)]),
 ([(0, 1), (6, .85), (10, .9), (13, .5)], [(0, 'R', 2.6, 1), (4, 'x', .4, .4), (6, 'R', 1.0, .85), (7, 'O', .8, .7), (10, 'F', 1.1, .85), (11, 'S', 1.1, .75), (13, 'O', 1.0, .8), (15, 'A', .8, .75)], [(3, .24), (7, .3), (9, .26), (15, .34)]),
 ([(0, 1), (2, .62), (9, .92), (14, .6)], [(0, 'R', 1.2, 1), (2, 'R', .8, .72), (4, 'x', .4, .4), (5, 'O', .8, .78), (7, 'S', 1.2, .7), (9, 'R', 1.7, .95), (12, 'x', .4, .42), (13, 'O', .7, .72), (14, 'A', 1.6, .86)], [(5, .2), (7, .32), (10, .36), (15, .2)]),
 ([(0, 1), (3, .78), (8, .5), (11, .92)], [(0, 'R', 2.4, 1), (3, 'R', 1.0, .82), (6, 'F', .8, .72), (7, 'S', .8, .76), (8, 'O', 1.4, .86), (11, 'R', 1.8, .92), (14, 'x', .4, .42), (15, 'A', .9, .82)], [(2, .24), (6, .18), (9, .36)]),
 ([(0, 1), (7, .9), (13, .55)], [(0, 'R', 3.4, 1), (5, 'x', .4, .42), (7, 'O', 2.8, .92), (11, 'x', .4, .4), (13, 'S', .8, .76), (14, 'F', .7, .72), (15, 'A', .9, .82)], [(10, .34), (11, .24), (15, .32)])]
GSEQ = [0, 0, 1, 3, 5, 0, 0, 0,  2, 4, 0, 0, 3, 0, 0, 0,  5, 2, 4, 0, 3, 2, 4, 0,  0, 3, 1, 5, 0, 0, 0, 0]
HALF = [([(0, 1), (3, .7)], [(0, 'R', 1.8, 1), (2, 'x', .4, .4), (3, 'O', 1.1, .78), (5, 'F', .7, .65), (6, 'A', 1.5, .82)], [(1, .2), (7, .28)]),
        ([(0, .95), (6, .75)], [(0, 'R', 2.4, .98), (3, 'x', .4, .42), (5, 'O', .7, .72), (6, 'A', 1.6, .85)], [(3, .26), (5, .2)]),
        ([(0, 1), (2, .6), (7, .7)], [(0, 'R', 1.2, 1), (2, 'O', .8, .8), (3, 'x', .4, .4), (5, 'S', .8, .72), (7, 'A', .9, .84)], [(3, .3), (6, .22)]),
        ([(0, .95), (5, .8)], [(0, 'R', 1.6, .98), (2, 'R', .7, .7), (5, 'O', 1.4, .86), (7, 'A', .9, .8)], [(2, .22), (6, .34)])]
def groove(bar, s0, L): return GROOVE[GSEQ[bar]] if L == 16 else HALF[(bar * 2 + s0 // 8 + bar // 8) % 4]
SECG = [.92, 1.0, 1.0, 1.08]   # 鼓组四段的力度
RIFF = { # 每段末小节全队齐奏，节奏取自主题动机
 7: [(0, 47, 1.4), (2, 47, 1.4), (4, 50, 1.8), (7, 55, 4), (12, 52, 1.6), (14, 51, 1.6)], 15: [(0, 42, 1.4), (2, 45, 1.4), (4, 48, 1.8), (7, 52, .9), (8, 47, 3), (12, 51, 1.6), (14, 54, 1.6)],
 23: [(0, 47, 1.4), (2, 52, 1.4), (4, 54, 1.8), (7, 57, 4), (12, 55, 1.6), (14, 51, 1.6)], 31: [(0, 42, 1.4), (2, 45, 1.4), (4, 48, 1.8), (7, 52, .9), (8, 47, 1.6), (10, 50, 1.6), (12, 51, 1.6), (14, 54, 1.6)]}
def battle_kit():
    K, S, H, P, T, X = [buf() for _ in range(6)]; hits = []; ls = .006
    for i, (bar, s0, L, c) in enumerate(SEG):
        g = groove(bar, s0, L)
        ks = [(q, 1) for q, *_ in RIFF[bar] if s0 <= q < s0 + L and q < 12] if bar in RIFF else [(s0 + q, v) for q, v in g[0]]
        for q, v in ks: p = at(bar, q, 0, .002); put(K, kick(v * rng.uniform(.95, 1.03), True), p); hits.append(p)
        for q, v in g[2]: put(S, snare(v * rng.uniform(.85, 1.15)), at(bar, s0 + q, ls, .004), 1, -.05)
    for bar in range(BARS):
        put(T, tom(98, .5 if bar % 4 else .62), at(bar, 0, .001), .8, 0)   # 小节头垫一声低嗵，任何一小节切进来都有落脚点
        fill = bar % 8 == 7; sec = bar // 8; sg_ = SECG[sec]
        for q in ((4, 11, 14) if bar % 8 == 3 else (4, 12)): put(S, snare(rng.uniform(.93, 1.0) * (.8 if q == 11 else 1) * min(1, sg_)), at(bar, q, ls + .002, .002), 1, -.05)   # 每段第四小节后一个重拍错开
        if sec == 3 and not fill: put(S, rim(.5), at(bar, 4, ls), .8, .1); put(S, rim(.5), at(bar, 12, ls), .8, .1)
        if bar % 8 == 6: put(S, snare(.42), at(bar, 13, ls, .003), 1, -.05); put(S, snare(.6), at(bar, 15, ls, .003), 1, -.05)
        for q in range(16):
            if fill and q >= 12: continue
            v = (.85 if q % 4 == 0 else .62 if q % 2 == 0 else .36) * rng.uniform(.85, 1.12) * (1 + .22 * (bar % 4 == 3) * q / 16); op = 0
            if sec == 0 and q % 2 and (q + bar) % 4 != 3: continue            # 第一段八分为主，只点几个十六分
            if sec == 2 and q % 4 != 2: continue                              # B 段踩镲只踩反拍，节奏交给叮叮镲
            if (bar % 2 == 0 and q == 14) or (bar % 4 == 1 and q == 6) or (sec == 3 and q % 8 == 2): op, v = .45, .8
            if q % 2 and rng.random() < .16: continue
            put(H, hat(v, op, S16 * 1.7 / FS if op else None), at(bar, q, -.002, .003), 1, -.32)
        for q in (() if sec in (0, 2) else range(16)): put(P, shaker((.7 if q % 4 == 2 else .4) * rng.uniform(.8, 1.15)), at(bar, q, .002, .004), .8, .45)
        if sec in (1, 3) and not fill:
            for q, f, v, sl in [[(3, 246.9, .5, .9), (6, 246.9, .6, 0), (7, 246.9, .5, 0), (11, 329.6, .7, .8), (14, 246.9, .7, 0)], [(3, 246.9, .6, 0), (6, 246.9, .5, .8), (7, 329.6, .7, 0), (10, 329.6, .62, .9), (11, 246.9, .6, 0), (14, 329.6, .7, 0), (15, 329.6, .5, .3)]][bar % 2]:
                if rng.random() < .85: put(P, conga(f, v * rng.uniform(.85, 1.1), sl), at(bar, q, .004, .004), .9, .3)
        if fill:
            for q, f, v, pn in [(12.0, 246.9, .7, .35), (13.0, 246.9, .62, .35), (13.5, 185, .6, .1), (14.0, 185, .85, .1), (15.0, 146.8, .95, -.3)]: put(T, tom(f, v), at(bar, 0, 0, .002) + int(q * S16), 1, pn)
            put(S, snare(.7), at(bar, 15, 0, .002), 1, -.05)
        if bar in (0, 16, 24): put(X, crash(.95), at(bar, 0), 1, .3)
        if bar in (4, 8, 12, 20, 28): put(X, crash(.6, 2.2), at(bar, 0), 1, -.4)
        if bar // 8 == 2:
            for q, v in [(0, .8), (3, .4), (4, .62), (6, .45), (8, .75), (11, .42), (12, .62), (14, .5)] if bar % 2 else [(0, .8), (4, .62), (7, .42), (8, .75), (10, .45), (12, .62), (15, .4)]: put(X, ride(v * rng.uniform(.9, 1.1), .9), at(bar, q, 0, .003), .9, .4)
    return K, S, H, P, T, X, hits
def battle_bass():
    b = buf()
    def n(m, bar, s, d, v, mute=False):
        y = string(m, v, d * S16 / FS, .12 if mute else 2.0, .3, .16, .07, 14, rel=.018, noise=.12); k = int(.005 * FS); y[:k] += .7 * v * bpn(k, 1500, 5500, 1) * np.linspace(1, 0, k) ** 2; put(b, y, at(bar, s, .003, .003))
    for i, (bar, s0, L, c) in enumerate(SEG):
        if bar in RIFF: continue
        r, f, q7 = CH[c][:3]; t = nxt(i); g = groove(bar, s0, L)
        for q, k, d, v in g[1]:
            m = {'R': r, 'O': r + 12, 'F': f, 'S': q7, 'x': r, 'A': t - 1 if t - 1 >= 40 and abs(t - 1 - r) > 0 else t + 2 if t + 2 != r else t + 7}[k]; n(m, bar, s0 + q, d, v * rng.uniform(.94, 1.05), k == 'x')
    for bar, R in RIFF.items():
        for q, m, d in R: n(m, bar, q, d, .97)
    return b
def clav():
    b = buf(); PT = [[(0, 1), (3, 0), (5, 1), (6, 0), (9, 0), (10, 1), (13, 0), (14, 1)], [(2, 1), (3, 0), (6, 1), (7, 0), (8, 0), (11, 1), (13, 0), (15, 1)], [(0, 1), (2, 0), (3, 1), (7, 1), (8, 0), (10, 0), (11, 0), (14, 1)],
        [(1, 0), (2, 1), (5, 0), (6, 0), (7, 1), (10, 1), (12, 0), (13, 1)], [(3, 1), (4, 0), (6, 1), (9, 1), (11, 0), (12, 0), (15, 1)], [(0, 0), (1, 0), (3, 1), (5, 0), (8, 1), (9, 0), (14, 1), (15, 0)]]; CS = [0, 3, 2, 1, 4, 5, 0, 0, 2, 1, 5, 3, 0, 4, 2, 0, 4, 2, 3, 0, 5, 1, 4, 0, 1, 0, 3, 5, 2, 4, 1, 0]
    for bar in range(BARS):
        if bar in RIFF: continue
        for q, on in PT[CS[bar]]:
            busy = any(0 <= bar * 16 + q - B0 * 16 - s < d - .5 or bar * 16 + q == B0 * 16 + s for B0, s, m, d, v in LEAD); on = on and not busy   # 领奏占着的位置只弹闷音
            nt = [m + 12 if m < 60 else m for m in CH[chord_at(bar, q)][3]]; nt = sorted(set(nt))[-3:]; p = at(bar, q, .002, .003); v = (.85 if on else .42) * rng.uniform(.88, 1.1)
            for j, m in enumerate(nt if on else nt[:1]): put(b, string(m, v, (1.1 if on else .3) * S16 / FS, 1.4 if on else .1, .16, .09, .15, 26, rel=.009, noise=.08), p + int(j * .003 * FS))
    return b
LEAD = [n for n in MEL_A + MEL_A2 + MEL_A3 if n[0] in (0, 2, 4, 6, 8, 10, 14, *range(24, 31))]   # 前两段领奏唱一小节、铜管答一小节；再现段唱满
STAB = [(10, 0, 1.5, .95), (22, 11, 1, .8), (1, 6, 1, .75), (1, 7, 3, .95), (3, 10, 1, .8), (3, 13, 2.5, .95), (5, 6, 1, .8), (5, 7, 1, .7), (5, 14, 2, .95),
        (9, 6, 1, .8), (9, 7, 4, .95), (11, 7, 1, .8), (11, 14, 2, .95), (13, 3, 1, .8), (13, 6, 1.5, .9), (13, 11, 4, 1), (12, 0, 1.5, .9), (12, 6, 3, .95),
        (24, 0, 1.5, .95), (25, 0, 1.5, .85), (25, 3, 1, .8), (26, 0, 1.5, .9), (27, 0, 1, .85), (27, 2, 1, .8), (27, 11, 1, .85), (27, 13, 2.5, 1), (28, 0, 1.5, .95), (28, 10, 1, .8), (29, 0, 1.5, .9), (29, 10, 1, .85), (30, 0, 1.5, .95), (30, 14, 2, 1)]
def lead_line():
    b = buf()
    for bar, s, m, d, v in LEAD:
        p = at(bar, s, .003, .002); L = (min(d, 16 - s) if bar + 1 in RIFF else d) * S16 / FS * (.62 if d <= 2 else .93); v = min(1, .3 + v * .85) * rng.uniform(.96, 1.03); put(b, lead(m, v, L), p, 1, .06)
        put(b, brass(m - 12, v, L, .9), p + int(.004 * FS), .55 if bar >= 24 else .3, -.22)
    return b
def horns():
    b = buf()
    for bar, s, d, v in STAB:   # 踩在下一个和弦前面的切分，用下一个和弦的音
        look = bar * 16 + s + (2 if s % 8 >= 6 and d > 1 else 0); c = CH[chord_at(look // 16, look % 16)][4]; nt = sorted(m + 12 if m < 60 else m for m in c)
        p = at(bar, s, .004, .002)
        for j, m in enumerate(nt): put(b, brass(m, v, d * S16 / FS * .92), p, .8 if j < len(nt) - 1 else 1.1, [-.5, .3, -.2, .5][j % 4])
    for bar, R in RIFF.items():
        for q, m, d in R:
            for o, pn, g in [(12, -.35, 1), (24, .35, .8)]: put(b, brass(m + o, .98, d * S16 / FS * .9, 1.1), at(bar, q, .003, .002), 1.5 * g, pn)
    for bar, s, m, d, v in MEL_B:   # B 段铜管低八度齐唱主题
        if bar == 23: continue
        for o, pn, g in [(-12, -.3, 1), (0, .3, .6)]: put(b, brass(m + o, min(1, v + .1), d * S16 / FS * .97, .85), at(bar, s, .004, .003), 1.35 * g, pn)
    return b

def hit():
    """收尾一击：E 和 B 两个音叠八度，不带三音，落在哪个小节都合得上"""
    n = int(5.2 * FS); b = np.zeros((2, n))
    def a(x, p, g=1.0, pan=0.0):
        th = (pan + 1) * np.pi / 4; p = int(p); k = min(len(x), n - p); b[:, p:p + k] += g * np.outer([np.cos(th), np.sin(th)], x[:k])
    a(kick(1, True), 0, .95); a(snare(1), 40, .55, -.05); a(tom(142, .9), 20, .4, .1); a(crash(1, 4.6), 0, .5, .3); a(crash(.7, 3.6), 300, .4, -.45)
    for m, pn, g in [(52, -.4, 1), (59, .35, .9), (64, -.2, .9), (71, .45, .7), (76, -.5, .45)]: a(brass(m, 1, .42, 1.15), 60, .42 * g, pn)
    y = string(40, 1, 2.6, 3.2, .3, .16, .07, 14, rel=.25, noise=.1); a(y, 30, .16); a(string(52, .8, 2.2, 2.6, .3, .16, .07, 14, rel=.25), 30, .08)
    for j, (m, pn) in enumerate([(52, -.3), (59, .1), (64, -.1), (71, .25), (76, .4)]): a(ep(m, .72, 3.4), 200 + j * 420, .4, pn)
    a(bell(83, .5, 3), 900, .12, .5); a(bell(88, .35, 3), 9000, .08, -.5)
    ir = reverb_ir(2.6, .018, .8, .05, 5); d = np.stack([sg.sosfilt(hp(160), b[c]) for c in range(2)]); w = np.stack([sg.fftconvolve(d[c], ir[c])[:n] for c in range(2)]); o = b + .3 * w; o = np.stack([sg.sosfilt(hp(62), o[c]) for c in range(2)])
    o = sat(o, 1.1); o[:, -int(1.6 * FS):] *= np.cos(np.linspace(0, np.pi / 2, int(1.6 * FS))) ** 2; return o

# ───────────────────────── 混音 ─────────────────────────
def st(x): return np.stack([x, x]) if x.ndim == 1 else x
def tp(x): return 20 * np.log10(max(np.abs(sg.resample_poly(x[c], 4, 1)).max() for c in range(x.shape[0])) + 1e-12)
def write(name, x):
    f = f'{OUT}/{name}.wav'; q = x.T * 8388607 + rng.uniform(-.5, .5, x.T.shape) + rng.uniform(-.5, .5, x.T.shape); subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's32le', '-ar', '48000', '-ac', '2', '-i', '-', '-c:a', 'pcm_s24le', f], input=(np.clip(np.round(q), -8388608, 8388607).astype('<i4') << 8).tobytes(), check=True)
def main():
    os.makedirs(OUT + '/stems', exist_ok=True); room = reverb_ir(.55, .004, .9, .018, 1, .8); plate = reverb_ir(1.7, .02, .85, .03, 2); hall = reverb_ir(3.4, .035, .6, .07, 3)
    # 平时
    trem = .16 * lfo(384); tr = np.stack([1 + trem, 1 - trem]); cab = [hp(95), peak(300, -5, .7), peak(2500, 5.5, .6), lp(10000, 1)]
    ec = lev(cf(sat(lev(comp_ep(), -16), .6), *cab) * tr, -25.5); em = lev(cf(sat(lev(mel_ep(), -15), 1.0), *cab) * tr, -23.5); hn = lev(cf(horn_line(), hp(200), peak(1500, 2.5, .7), lp(6500, 1)), -22.8); be = lev(bells(), -32); pd = lev(cf(pad(), hp(230), peak(330, -4, .8), peak(1800, 5, .6), lp(7000, 1)), -32)
    bed = ec + em + hn + be + pd + .16 * rev(ec, plate) + .26 * rev(em, plate) + .42 * rev(hn, hall) + 1.1 * rev(be, hall) + .7 * rev(pd, hall) + delay(em, .75 * BEAT / FS, .22) * .7 + delay(be, .75 * BEAT / FS, .45)
    bs = lev(cf(comp(st(bass_calm()[0]), 2, 3), hp(72), peak(110, 1.5, .8), peak(750, 2.5, .8), lp(2600, 1)), -25.5); br, sw = brushes(); br = lev(cf(br, hp(150), lp(12000, 1)), -30); br = sat(br, 1 / (4 * np.sqrt(np.mean(br ** 2)) * 2)); br = lev(br, -28); sw = lev(sw, -33.5); kk, cy = soft_kit(); kk = lev(cf(kk, hp(66)), -31); cy = lev(cf(cy, hp(500), lp(13000, 1)), -31.5)
    dr = br + sw + kk + cy; ease = bs + dr + .3 * rev(br + cy, room) + .1 * rev(br + cy, plate)
    # 战斗
    K, S, H, P, T, X, hits = battle_kit(); K = lev(cf(K, hp(54), peak(110, 2.5, 1), peak(215, -4, 1), peak(3500, 3, .8)), -23.5); S = lev(cf(S, hp(150), peak(205, -3, 1.2), peak(2800, 3, .7), peak(6000, 2, .7)), -23); H = lev(cf(H, hp(3000)), -31); P = lev(cf(P, hp(200), peak(310, -5, 1)), -33); T = lev(cf(T, hp(80), peak(215, -5, 1)), -25); X = lev(cf(X, hp(320)), -31)
    from scipy.ndimage import minimum_filter1d, uniform_filter1d
    arc = uniform_filter1d(np.repeat([.93, 1.0, .98, 1.08], 8 * BAR), 2400, mode='wrap')
    kit = (K + S + H + P + T + X) * arc; wet = rev(S * 1.0 + T + .5 * H + .8 * P + .25 * K, room, 160, 9500); par = comp(kit, -6, 6, .004, .12); kit = sat(kit + .42 * wet + .35 * lev(par, gated(kit)), 1.6) + .08 * rev(S + T, plate) + .1 * rev(X, hall)
    raw = battle_bass()[0]; raw = raw / np.sqrt(np.mean(raw ** 2)) * .12; duck = np.ones(N); w = np.concatenate([np.linspace(1, .55, 200), .55 + .45 * np.linspace(0, 1, int(.085 * FS)) ** 1.3])
    for p in hits: i = (p + np.arange(len(w))) % N; duck[i] = np.minimum(duck[i], w)
    clean = lev(cf(comp(st(raw), 0, 4, .004, .1), hp(62), peak(115, 2, .9), peak(280, -3, .9), peak(850, 3, .8), lp(5200, 1)), -22); grit = lev(cf(st(np.tanh(9 * cf(raw, hp(150, 1), lp(1400, 1)))), hp(260), peak(900, 2, .8), lp(3000)), -29); bb = (clean + grit) * duck; bk = 4.2 * np.sqrt(np.mean(bb ** 2)); bb = np.tanh(bb / bk) * bk   # 拨弦的尖头软削掉，不去顶总限幅
    q = clav()[0]; q /= np.abs(q).max(); e = env(q, .004, .11); e /= np.percentile(e, 98); wah = svf(np.tile(q, 2), np.tile(480 + 1900 * np.clip(e, 0, 1.2) * (1 + .35 * lfo(16)), 2), 2.6, 1)[N:] + .18 * q; cl = st(cf(sat(wah * 3, 1.4), hp(260), peak(2400, 3, .7), lp(8500, 1))); cl = np.stack([cl[0], np.roll(cl[1], int(.011 * FS)) * .62]); cl = lev(cl, -27)
    ho = lev(cf(sat(lev(horns(), -14), 1.4), hp(190), peak(1150, 2, .8), peak(2900, 1.5, .8), lp(9500, 1)), -23)
    ld = lev(cf(sat(lev(lead_line(), -14), 1.0), hp(260), peak(500, -2, .8), peak(2200, 3, .7), lp(9000, 1)), -22); ld = ld + .13 * rev(ld, plate) + .3 * delay(ld, .75 * BEAT / FS, .2, 500, 3500, 3)
    battle = kit + bb + cl + ho + ld + .14 * rev(ho, plate) + .1 * rev(ho, room) + .08 * rev(cl, room); battle = comp(battle, 4, 2, .02, .2)
    # 总音量：分轨只乘系数，加起来还是原混音
    g0 = db(-21.0 - gated(bed + ease)); bed, ease = bed * g0, ease * g0; duck_db = -5.0; b2 = bed * db(duck_db); TB = -16.0; g1 = db(TB - gated(battle))
    for _ in range(6): g1 *= db(TB - gated(battle * g1 + b2))
    # 环形前瞻限幅，只动战斗轨：合起来不过 -2 dBFS，每次压 4 毫秒窗
    battle = battle * g1; need = np.minimum(1, np.maximum(0, db(-2.2) - np.abs(b2).max(0)) / (np.abs(battle).max(0) + 1e-9)); gr = uniform_filter1d(minimum_filter1d(need, 385, mode='wrap'), 193, mode='wrap'); print('限幅最多', round(20 * np.log10(gr.min()), 1), 'dB，动到的时间', round(float((gr < .99).mean() * 100), 1), '%'); battle = battle * gr
    full = b2 + battle; calm = bed + ease; h = hit(); h *= db(-3.8 - tp(h))
    for n_, x in dict(calm=calm, battle=battle, battle_full=full, hit=h).items(): write(n_, x)
    for n_, x in dict(bed=bed, ease=ease, 平时_贝斯=bs * g0, 平时_刷子鼓=(ease - bs * g0)).items(): write('stems/' + n_, x)
    gb = g1; np.savez_compressed(OUT + '/parts.npz', **{k: v.astype('f4')[:, ::1] for k, v in dict(ep_comp=ec * g0, ep_mel=em * g0, horn=hn * g0, bell=be * g0, pad=pd * g0, bass=bs * g0, brush=(br + sw) * g0, softkit=(kk + cy) * g0, b_kit=kit * gb, b_bass=bb * gb, b_clav=cl * gb, b_brass=ho * gb, b_lead=ld * gb).items()})
    # 试听：平时 15 小节（40 秒）→ 战斗 → 77.33 秒收尾一击 → 80 秒起把刚听到的倒着放 6 秒 → 从 74 秒处接着平时，走过一次循环接缝
    s = lambda t: int(round(t * FS)); L = s(99.0); i = np.arange(L) % N; m = np.zeros(L); u = 15 * BAR; x = BEAT // 4; m[u - x:u] = np.linspace(0, 1, x); m[u:29 * BAR] = 1; v = s(.05); m[29 * BAR:29 * BAR + v] = np.linspace(1, 0, v)
    d = calm[:, i] * (1 - m) + full[:, i] * m; hp_ = 29 * BAR; d[:, hp_:hp_ + h.shape[1]] += h[:, :L - hp_]; r0, r1 = s(80), s(86); xf = s(.03)
    rv = d[:, r0 - s(6) - xf:r0 + xf][:, ::-1].copy(); rv = np.stack([sg.sosfiltfilt(sg.butter(1, 5200, 'lp', fs=FS, output='sos'), rv[c]) for c in range(2)]); w = np.ones(rv.shape[1]); w[:2 * xf] = np.sin(np.linspace(0, np.pi / 2, 2 * xf)); w[-2 * xf:] = np.cos(np.linspace(0, np.pi / 2, 2 * xf)); o = np.zeros_like(d); o[:, :r0 + xf] = d[:, :r0 + xf]; o[:, r0 - xf:r0 + xf] *= np.cos(np.linspace(0, np.pi / 2, 2 * xf))
    o[:, r0 - xf:r1 + xf] += rv * w; j = (s(74) + np.arange(-xf, L - r1)) % N; tail = calm[:, j]; tail[:, :2 * xf] *= np.sin(np.linspace(0, np.pi / 2, 2 * xf)); o[:, r1 - xf:] += tail; k = s(2.6); o[:, -k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2; o[:, :s(.01)] *= np.linspace(0, 1, s(.01)); write('demo', o)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', OUT + '/demo.wav', '-c:a', 'libmp3lame', '-b:a', '224k', '-metadata', 'title=dusk', OUT + '/demo.mp3'], check=True); os.remove(OUT + '/demo.wav')
    json.dump(dict(name='dusk', bpm=BPM, bars=BARS, beatsPerBar=4, sampleRate=FS, samples=N, seconds=N / FS, samplesPerBar=BAR, swing=SWING, sections=[['A', 0], ['A2', 8], ['B', 16], ['A3', 24]], chords=FORM, battleBedGainDb=duck_db,
        layers={'calm': '平时整轨 = stems/bed + stems/ease', 'battle': '只有战斗的鼓、贝斯、击弦琴、铜管、领奏，叠在 stems/bed（降 5 分贝）上用', 'battle_full': '战斗整轨 = bed×-5dB + battle。最省事的接法：calm 和 battle_full 同时起播、同一位置，线性交叉淡化', 'hit': '收尾一击，在拍点上触发，同时把 battle_full 在 50 毫秒内淡回 calm'}), open(OUT + '/meta.json', 'w'), ensure_ascii=False, indent=1)
if __name__ == '__main__': main()
