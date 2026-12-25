"""空心玻璃钢壳的敲击模型：按真实尺寸算壳体的固有频率，用短促的接触力去激。
圆筒的椭圆化模态 f(n) = n(n²-1)/√(n²+1) · h/(√12·R²) · c/2π，c 是玻璃钢（短切毡聚酯）里的板波速。
尺寸取自 docs/MANNEQUIN.md 第 3、8 节；壳厚 3.5 毫米是那里标明的估计，阻尼也是估计。"""
import numpy as np, sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../audio'))
from dsp import SR, hi, lo, norm, noise, dec, fade, lfilter
C = np.sqrt(8e9 / 1500 / .91); AIR = 343.
def tube(R, L, h=.0035, ns=range(2, 9)):
    """筒形件：椭圆化模态，每个再带两个沿长度方向的；加上里面空气柱的几个"""
    f = []
    for n in ns:
        a = n * (n * n - 1) / np.sqrt(n * n + 1) * h / (np.sqrt(12) * R * R) * C / 2 / np.pi
        for m, k in ((0, 1.), (1, .7), (2, .45)): f.append((a * np.sqrt(1 + (m * np.pi * R / L / n) ** 2 * 3), k / n ** .5))
    return f, [(AIR / 4 / (L + .6 * R) * k, .22 / k) for k in (1, 3, 5)]
def disc(a=.18, h=.008, c=5450.):
    """钢底座：自由边圆板"""
    return [(q / (2 * np.pi * a * a) * h * c / np.sqrt(12), g) for q, g in ((5.36, 1), (9.0, .8), (12.4, .8), (20.5, .6), (21.8, .6), (33, .5), (35.3, .5), (38.4, .4), (52, .3), (59.8, .3))], []
# 壳体模态、空气模态、损耗因子（穿着衣服的更闷）、模态最短衰减
BODY = {'arm': (*tube(.042, .62), .022), 'leg': (*tube(.062, .85), .032), 'hips': (*tube(.10, .92), .04), 'torso': (*tube(.14, .5, ns=range(3, 13)), .034), 'head': (*tube(.078, .2, ns=range(2, 7)), .02), 'bag': (*tube(.12, .3, h=.0015), .15), 'base': (*disc(), .0045)}
def plate(R, a=.09, h=.0035):
    """一片碎壳：四边自由的薄板，尺寸大约 a 米"""
    return [(q * h / a ** 2 * C * .046 * R.uniform(.9, 1.1), g) for q, g in ((13.5, 1), (19.6, .9), (24.3, .8), (34.8, .7), (61, .5), (63, .5), (69, .4), (77, .3))], []
def ring(modes, eta, x, R, n, spread=.03, bright=0.):
    """激励 x 通过一组谐振器。每次敲的位置不同，所以各模态的强弱每次重抽"""
    y = np.zeros(int(n * SR)); x = np.concatenate([x, np.zeros(max(0, len(y) - len(x)))])[:len(y)]
    for k, L in enumerate(modes):
        for f, g in L:
            f *= 1 + R.uniform(-spread, spread)
            if not 45 < f < 15000: continue
            t60 = min(.55, max(.016, 2.2 / (f * (eta if k == 0 else .06)))); r = 10 ** (-3 / (t60 * SR)); w = 2 * np.pi * f / SR
            y += g * R.uniform(.25, 1) * (f / 600) ** bright * lfilter([(1 - r) * 2 * np.sin(w) ** .5], [1, -2 * r * np.cos(w), r * r], x)
    return y
def push(R, tc, grit=.35, n=.05):
    """接触力：半个正弦的一下，加几毫秒路面砂粒的毛刺。tc 毫秒，越短越硬越亮"""
    m = max(3, int(tc * SR / 1000)); x = np.zeros(int(n * SR)); x[:m] = np.sin(np.linspace(0, np.pi, m)); q = int(R.uniform(.003, .009) * SR)
    return x + grit * np.concatenate([R.standard_normal(q) * np.exp(-np.arange(q) / q * 3) * np.minimum(1, np.arange(q) / SR / (tc * .0009)), np.zeros(len(x) - q)])
def hit(kind, seed, tc=.7, grit=.35, n=.6, bright=0.):
    """一件壳体磕一下，峰值归一"""
    R = np.random.default_rng(seed); a, b, eta = BODY[kind]; p = push(R, tc, grit); y = ring((a, b), eta, p, R, n, bright=bright); d = np.zeros_like(y); d[:len(p)] = hi(p, 300, 2)
    return fade(norm(norm(y) + .22 * norm(d)), .0002, .05)
def chip(seed, a=.09, tc=.25, n=.25):
    R = np.random.default_rng(seed); return fade(norm(ring(plate(R, a), .02, push(R, tc, .5), R, n)), .0002, .04)
def crack(seed, n=.09, d0=2600, d1=120, tau=.016, f=(1300, 9000)):
    """玻璃钢开裂：树脂先崩，纤维一束束拉断，前面极密、几十毫秒内稀下来"""
    R = np.random.default_rng(seed); m = int(n * SR); x = np.zeros(m); t = 0.
    while t < n - .002:
        s = int(t * SR); w = R.integers(4, 26); w = min(w, m - s); x[s:s + w] += R.choice([-1, 1]) * np.linspace(1, 0, w) * R.uniform(.15, 1) * np.exp(-t / (tau * 2.2)); t += R.exponential(1 / (d1 + (d0 - d1) * np.exp(-t / tau)))
    return norm(lo(hi(x, f[0], 2), f[1], 2) + .25 * x)
