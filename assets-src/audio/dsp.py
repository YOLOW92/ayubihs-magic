"""离线声音处理小工具。全部 48k 单声道 float，立体声用 (n,2)。"""
import numpy as np, os
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, sosfiltfilt, resample_poly, lfilter
SR = 48000
RAW = os.environ.get('RAW', '/root/audio/raw/')
used = set()
_c = {}
def src(i, a=0, b=None, r=1.0, hp=0, lp=0, fo=.03, t60=0, on=False):
    """取一段实录：a..b 秒，r 是变速比（<1 变低变慢），fo 尾部淡出秒数，t60 额外衰减，on 对齐到起音。峰值归一。"""
    used.add(str(i))
    if i not in _c:
        sr, x = wavfile.read(f'{RAW}{i}.wav'); x = x.astype(np.float64) / 32768
        if x.ndim > 1: x = x.mean(1)
        _c[i] = resample_poly(x - x.mean(), SR, sr) if sr != SR else x - x.mean()
    x = _c[i][int(a * SR):None if b is None else int(b * SR)].copy()
    if r != 1: x = pitch(x, r)
    if hp: x = hi(x, hp)
    if lp: x = lo(x, lp)
    if on: k = np.argmax(np.abs(x) > .35 * np.abs(x).max()); x = x[max(0, k - 96):]
    if t60: x = x * dec(len(x) / SR + .01, t60, 1e-6)[:len(x)]
    return fade(norm(x), .002, fo)
def punch(x, a=1.6, tau=.05): return x * (1 + a * np.exp(-np.arange(len(x)) / SR / tau))
def loopsrc(i, n, a=0, b=None, r=1.0, xf=.5, **k):
    """把一段实录交叉淡化首尾相接，铺满 n 秒"""
    x = src(i, a, b, r, **k); m = int(xf * SR); L = len(x) - m; y = x[:L].copy(); w = np.linspace(0, np.pi / 2, m); y[:m] = x[:m] * np.sin(w) + x[L:] * np.cos(w); return np.resize(y, int(n * SR))
def pitch(x, r):
    n = int(len(x) / r); t = np.arange(n) * r
    if r > 1: x = lo(x, min(21000, 21000 / r), 6)
    i = np.clip(t.astype(int), 1, len(x) - 3); f = t - i  # 三次插值
    a, b, c, d = x[i - 1], x[i], x[i + 1], x[i + 2]
    return b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
def norm(x, p=1.0): m = np.abs(x).max(); return x * (p / m) if m > 1e-9 else x
def lo(x, f, o=4): return sosfilt(butter(o, min(f, 23500), 'low', fs=SR, output='sos'), x, axis=0)
def hi(x, f, o=4): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x, axis=0)
def bp(x, a, b, o=2): return sosfilt(butter(o, [a, b], 'band', fs=SR, output='sos'), x, axis=0)
def fade(x, i=.002, o=.05):
    x = x.copy(); n = min(int(i * SR), len(x)); m = min(int(o * SR), len(x)); s = (slice(None), None) if x.ndim > 1 else slice(None)
    if n: x[:n] *= (np.sin(np.linspace(0, np.pi / 2, n)) ** 2)[s]
    if m: x[-m:] *= (np.cos(np.linspace(0, np.pi / 2, m)) ** 2)[s]
    return x
def db(d): return 10 ** (d / 20)
def sat(x, k=2.0): return np.tanh(x * k) / np.tanh(k)
def mix(n, *ls):
    """mix(秒, (波形, 起点秒, 分贝), …)"""
    n = int(n * SR); y = np.zeros(n)
    for x, t, g in ls:
        s = int(t * SR); m = min(len(x), n - s)
        if m > 0: y[s:s + m] += x[:m] * db(g)
    return y
def dec(n, t60, att=.001):
    t = np.arange(int(n * SR)) / SR; return np.exp(-6.91 * t / t60) * np.minimum(1, t / att)
def noise(n, seed): return np.random.default_rng(seed).standard_normal(int(n * SR))
def color(n, seed, slope=-1.0, f0=20, f1=20000):
    """频域整形噪声：slope=-1 粉，-2 棕"""
    m = int(n * SR); X = np.fft.rfft(np.random.default_rng(seed).standard_normal(m)); f = np.fft.rfftfreq(m, 1 / SR)
    g = np.where(f > 0, np.maximum(f, f0) ** (slope / 2), 0) / (1 + (f0 / np.maximum(f, 1)) ** 6) / (1 + (f / f1) ** 6)
    return norm(np.fft.irfft(X * g, m))
def wander(n, seed, rate=2.0, lohi=(0, 1)):
    """平滑随机曲线，做起伏"""
    m = int(n * SR); k = max(4, int(n * rate) + 4); p = np.random.default_rng(seed).random(k); t = np.linspace(0, k - 1.001, m); i = t.astype(int); f = t - i; f = f * f * (3 - 2 * f)
    return lohi[0] + (lohi[1] - lohi[0]) * (p[i] * (1 - f) + p[np.minimum(i + 1, k - 1)] * f)
def sweep(n, f0, f1, tau, t60, seed=0):
    t = np.arange(int(n * SR)) / SR; f = f1 + (f0 - f1) * np.exp(-t / tau); f *= 1 + .02 * wander(n, seed, 12, (-1, 1))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * dec(n, t60, .004)
def hits(i, thr=.18, gap=.18, tail=1.0, pre=.006, r=1.0):
    """把连续敲击的录音切成单个"""
    x = src(i); w = 240; e = np.sqrt(np.mean(x[:len(x) // w * w].reshape(-1, w) ** 2, 1)); e /= e.max(); out = []; last = -1e9
    st = [k for k in range(1, len(e)) if e[k] > thr and e[k] > 1.8 * e[max(0, k - 4):k].mean()]
    st = [k for k in st if (k - last) * w / SR > gap and not (last := k) is None]
    for j, k in enumerate(st):
        a = max(0, k * w - int(pre * SR)); b = min(len(x), a + int(tail * SR), (st[j + 1] * w - int(pre * SR)) if j + 1 < len(st) else len(x))
        if b - a > .03 * SR: s = fade(norm(x[a:b]), .001, min(.08, (b - a) / SR * .4)); out.append(pitch(s, r) if r != 1 else s)
    return out
def grains(n, pool, dens, seed, r=(.7, 1.3), g=(-18, 0), size=None):
    """颗粒云：dens(t) 每秒个数，从 pool 里随机抽真实碎声撒开。返回立体声不相关的两路时调两次换种子"""
    R = np.random.default_rng(seed); y = np.zeros(int(n * SR)); t = 0.0
    while t < n:
        d = max(.2, dens(t) if callable(dens) else dens); t += R.exponential(1 / d)
        x = pool[R.integers(len(pool))]
        if size: a = R.integers(0, max(1, len(x) - int(size * SR))); x = fade(x[a:a + int(size * SR)], .002, size * .6)
        x = pitch(x, R.uniform(*r)) * db(R.uniform(*g)); s = int(t * SR); m = min(len(x), len(y) - s)
        if m > 0: y[s:s + m] += x[:m]
    return y
def loopify(x, xf=1.0):
    """尾部等功率叠进头部，首尾无缝；再在两端各留 0.1 秒余量给编码器"""
    n = int(xf * SR); L = len(x) - n; s = (slice(None), None) if x.ndim > 1 else slice(None); w = np.linspace(0, np.pi / 2, n)[s]
    y = x[:L].copy(); y[:n] = x[:n] * np.sin(w) + x[L:] * np.cos(w); p = int(.1 * SR)
    return np.concatenate([y[-p:], y, y[:p]])
def st(l, r): m = min(len(l), len(r)); return np.stack([l[:m], r[:m]], 1)
def kw(x):
    x = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, .73248077421585], x, axis=0)
    return lfilter([1, -2, 1], [1, -1.99004745483398, .99007225036621], x, axis=0)
def lufs(x, win=.4, hop=.1):
    """返回 (瞬时最大, 门限积分)"""
    y = kw(x) ** 2; y = y if y.ndim == 1 else y.sum(1); w = int(win * SR); h = int(hop * SR)
    if len(y) < w: y = np.pad(y, (0, w - len(y)))
    c = np.concatenate([[0], np.cumsum(y)]); m = (c[w::h] - c[:-w:h][:len(c[w::h])]) / w; L = -.691 + 10 * np.log10(m + 1e-12)
    g = m[L > -70]; 
    if not len(g): return L.max(), -99
    t = -.691 + 10 * np.log10(g.mean()) - 10; g = m[L > max(t, -70)]; return L.max(), -.691 + 10 * np.log10(g.mean())
