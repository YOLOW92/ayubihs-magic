#!/usr/bin/env python3
"""贴花遮罩（全部程序生成，自有）：512x512 五格横排，顺序 scorch frost crack dust wet。
r = 生长阈值场（中心 1 到边缘 0，着色器按年龄推阈值），g = 细节或高度，b = 灰圈 / 冰棱 / 裂缝线。输出 decals.avif"""
import sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.spatial import cKDTree
N = 512; y, x = (np.mgrid[0:N, 0:N] + .5) / N * 2 - 1; r = np.hypot(x, y); th = np.arctan2(y, x)
def fbm(seed, beta=2., lo=2):
    f = np.fft.fftfreq(N)[:, None] ** 2 + np.fft.rfftfreq(N)[None] ** 2; f[0, 0] = 1; a = np.where(f < (lo / N) ** 2, 0, f ** (-beta / 2)); g = np.random.default_rng(seed)
    n = np.fft.irfft2(a * np.exp(2j * np.pi * g.random(a.shape)), (N, N)); l, h = np.percentile(n, [1, 99]); return np.clip((n - l) / (h - l), 0, 1)
def polar(n, k): return nd.map_coordinates(n, [(np.log(r + .02) * 40) % N, ((th / 2 / np.pi) * N * k) % N], order=1, mode='wrap')
S = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
edge = S(1., .82, r)
def scorch():
    ray = polar(fbm(1, 1.4, 4), 1) * .6 + polar(fbm(2, 1.0, 12), 1) * .4; big = fbm(3, 2.4); f = 1.02 - r * (1.0 + .55 * (ray - .35)) - .16 * (big - .5); f = np.clip(f * 1.25, 0, 1) * edge
    ash = np.exp(-((r - .62 - .12 * (ray - .5)) / .12) ** 2) * fbm(4, 1.2, 10) * edge; return f, fbm(5, 1.0, 20), ash * .8
def crack():
    g = np.random.default_rng(8); n = 420; rr = g.random(n) ** 1.7 * 1.05; a = g.random(n) * 2 * np.pi; p = np.c_[np.cos(a) * rr, np.sin(a) * rr]; w1, w2 = fbm(9, 2.2, 6) - .5, fbm(10, 2.2, 6) - .5; q = np.c_[(x + w1 * .09).ravel(), (y + w2 * .09).ravel()]
    d, i = cKDTree(p).query(q, k=2); e = (d[:, 1] - d[:, 0]).reshape(N, N); wid = .004 + .013 * np.clip(1 - r, 0, 1) ** 1.6; ln = 1 - S(wid * .4, wid * 1.5, e); arms = polar(fbm(11, 1.6, 5), 1); keep = S(.0, .25, 1.15 - r * 1.15 + (arms - .5) * .9 - .12)
    k = 9; ra = np.abs(((th / 2 / np.pi * k + (w1 + w2) * .5 + .3) % 1) - .5) / k * 2 * np.pi * r; ray = (1 - S(.003, .012 * (1.1 - r).clip(.1) + .004, ra)) * S(1, .75, r)
    tilt = g.random(n)[i[:, 0]].reshape(N, N); return np.clip(1.1 - r * 1.05, 0, 1) * edge, tilt, np.clip(np.maximum(ln * keep, ray * .9), 0, 1)
def frost():
    rid = lambda s, lo: 1 - np.abs(fbm(s, 2.6, lo) * 2 - 1); fern = np.zeros((N, N))
    for k, s in ((6, 21), (14, 22), (34, 23)): fern += np.clip(rid(s, k) - .72, 0, 1) / .28 * (.7 if k < 10 else .5)
    ray = polar(fbm(24, 1.2, 8), 1); f = np.clip(1.15 - r * (1 + .5 * (ray - .4)) - .12 * (fbm(25, 2) - .5), 0, 1) * edge; return f, np.clip(fern, 0, 1), fbm(26, .8, 40)
def dust(): return np.clip(1.1 - r * 1.1 - .3 * (fbm(31, 2.2) - .5), 0, 1) * edge, fbm(32, 1.2, 12), fbm(33, 1.5, 6)
def wet():
    f = np.clip(1.05 - r * (1 + .5 * (polar(fbm(41, 1.6, 3), 1) - .5)) - .35 * (fbm(42, 2.4) - .5), 0, 1); g = np.random.default_rng(43); s = np.zeros((N, N))
    for _ in range(130): a, q, z = g.random() * 6.283, .55 + .42 * g.random(), .006 + .02 * g.random() ** 2; s = np.maximum(s, S(z * 1.3, z * .6, np.hypot(x - np.cos(a) * q, y - np.sin(a) * q)))
    return np.maximum(f, s * .8) * edge, fbm(44), fbm(45)
im = np.concatenate([np.dstack(f()) for f in (scorch, frost, crack, dust, wet)], 1); Image.fromarray((im.clip(0, 1) * 255).astype(np.uint8)).save(sys.argv[1], quality=80, subsampling='4:4:4')
