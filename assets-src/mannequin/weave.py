"""织物、漆面、玻璃纤维的 8 层贴图：每层 512 见方，竖排。RG 法线、B 高度兼遮蔽。层号 = SURF 0..7；TILE = 每层一格盖多少米"""
import numpy as np
from scipy.ndimage import gaussian_filter as G
TILE = [.064, .064, .08, .10, .064, .16, .20, .30, 0, 0, 0]
N = 512; y, x = np.mgrid[0:N, 0:N] / N; g = lambda a, s: G(a, s, mode='wrap'); rng = np.random.RandomState(7); ns = lambda s, q=0: (lambda a: a / a.std())(g(np.random.RandomState(int(s * 10) + q).normal(size=(N, N)), s))
def yarn(n, sh, wob=.0):
    """平纹 / 斜纹。sh = 每根纬线错开的比例"""
    wx = x + wob * ns(24) / n * .3; wy = y + wob * ns(24, 1) / n * .3; u = (wx * n) % 1; v = (wy * n) % 1; i = np.floor(wx * n); j = np.floor(wy * n); warp = np.sqrt(np.clip(1 - (2 * u - 1) ** 2, 0, 1)); weft = np.sqrt(np.clip(1 - (2 * v - 1) ** 2, 0, 1)); return i, j, u, v, warp, weft
def layers():
    i, j, u, v, a, b = yarn(64, 0, 1); p = (i + j) % 2; plain = np.where(p > 0, a * (.75 + .25 * np.sin(np.pi * v)), b * (.75 + .25 * np.sin(np.pi * u))); L = [plain * (1 + .12 * ns(10, 3)) * .8]
    i, j, u, v, a, b = yarn(72, 0, 1); p = (i + j) % 3; L.append(np.where(p > 0, a, .55 * b) * (1 + .18 * ns(5, 4) * (x * 0 + 1)) * .9)
    i, j, u, v, a, b = yarn(40, 0, 2); p = (i + j) % 4; w = np.where(p > 1, a, b * .9); L.append(.55 * g(w, 1.6) + .22 * ns(1.2, 5) * .5 + .15 * ns(3, 6))
    n = 20; u = (x * n) % 1; v = (y * n * 1.33 + .0) % 1; v2 = (y * 28) % 1; s = np.abs(u - .5) * 2; k = np.sin(np.pi * np.clip(1 - np.abs(((v2 - s * .55) % 1) - .5) * 2.1, 0, 1)); L.append(k * np.sqrt(np.clip(1 - (s * .95) ** 6, 0, 1)) * 1.7 + .1 * ns(1.2, 8))
    i, j, u, v, a, b = yarn(128, 0, 0); q = np.where((i + j) % 2 > 0, a, b) * .3; rs = np.maximum(np.exp(-((x * 8 % 1 - .5) / .05) ** 2), np.exp(-((y * 8 % 1 - .5) / .05) ** 2)); L.append(q + .5 * rs + .05 * ns(30, 2))
    pts = rng.rand(2200, 2); from scipy.spatial import cKDTree as KD; q = np.c_[x.ravel(), y.ravel()]; d = KD(pts, boxsize=1).query(q, k=2)[0]; c = np.clip((d[:, 1] - d[:, 0]).reshape(N, N) / .011, 0, 1); L.append(.9 * c ** .6 + .18 * ns(14, 9))
    L.append(.5 * ns(9, 1) + .32 * ns(5, 2) + .04 * ns(1.5, 3))                    # 橘皮
    f = np.zeros((N, N))
    for _ in range(900):                                                  # 短切毡：乱铺的纤维束
        t = rng.rand() * np.pi; c_ = rng.rand(2) * N; l = 40 + rng.rand() * 60; s = np.linspace(-l / 2, l / 2, 160); bx = 6e-3 * (rng.rand() - .5) * s ** 2
        for o in (-1.2, 0, 1.2): f[(c_[1] + s * np.sin(t) + (bx + o) * np.cos(t)).astype(int) % N, (c_[0] + s * np.cos(t) - (bx + o) * np.sin(t)).astype(int) % N] = np.maximum(f[(c_[1] + s * np.sin(t) + (bx + o) * np.cos(t)).astype(int) % N, (c_[0] + s * np.cos(t) - (bx + o) * np.sin(t)).astype(int) % N], .5 + .5 * rng.rand())
    L.append(g(f, .8) * 1.4 + .3 * ns(20, 1)); return L
AMP = [.9, 1.0, 1.1, 1.8, .5, 1.1, .7, 1.2]
if __name__ == '__main__':
    from PIL import Image; O = []
    for h, a in zip(layers(), AMP):
        gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * a; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * a; q = 1 / np.sqrt(1 + gx ** 2 + gy ** 2); b = (h - h.min()) / np.ptp(h); O.append(np.stack([-gx * q * .5 + .5, -gy * q * .5 + .5, b], -1))
    im = Image.fromarray((np.clip(np.vstack(O), 0, 1) * 255).round().astype(np.uint8)); import os; os.makedirs('/content/mqb/pub', exist_ok=True); im.save('/content/mqb/pub/weave.webp', quality=88, method=6); print(im.size, os.path.getsize('/content/mqb/pub/weave.webp')); Image.fromarray(np.hstack([(np.clip(o, 0, 1) * 255).astype(np.uint8)[:256, :256] for o in O])).save('/content/mqb/out/weave.jpg')
