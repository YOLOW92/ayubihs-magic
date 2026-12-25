"""压溃的柱子：柱身中段保护层崩光，主筋和箍筋露出来往外鼓，芯子胀出一圈。柱子快断的那一两秒换上（贴面，碰撞盒不变）。"""
import zlib
import numpy as np
import chunk
from field import vnoise
def make(m, kind, mat, half, name):
    h = np.asarray(half, float); y0, dy = -.08 * h[1], min(.62, .42 * h[1]); Q = []
    for ax, o in ((0, 2), (2, 0)):
        for s in (1, -1):
            q = np.zeros((4, 3)); q[:, ax] = s * h[ax]; q[:, o] = [-h[o], h[o], h[o], -h[o]]; q[:, 1] = [y0 - dy * 1.45, y0 - dy * 1.45, y0 + dy * 1.45, y0 + dy * 1.45]; n = np.cross(q[1] - q[0], q[2] - q[0]); q = q if n[ax] * s > 0 else q[::-1]; Q += [q[[0, 1, 2]], q[[0, 2, 3]]]
    Q = np.array(Q); k = len(Q); N = np.repeat(chunk.unit(chunk.tnorm(Q))[:, None], 3, 1); big = m['P'].reshape(-1, 3)
    M = {a: np.concatenate([m[a], b]) for a, b in dict(P=Q, N=N, U=np.zeros((k, 3, 2)), C=np.tile([.8, .1, 0, 0.], (k, 3, 1)), lay=np.full(k, 2), seed=np.full(k, .5)).items()}; sd = zlib.crc32(name.encode()) % 4093
    # 剥落的上下沿参差不齐，有的地方多掉一尺
    def extra(p):
        w = np.array([vnoise(x * 4.3, float(y > y0) * 9.7, z * 4.3, sd) * .65 + vnoise(x * 13., y * 5., z * 13., sd + 3) * .35 for x, y, z in p]); return np.where(np.abs(p[:, 1] - y0) < dy * (.45 + 1.0 * w), .030, -.4)
    R = chunk.redo(M, kind, mat, h, [0, 0, 0], sd, 900, extra, 30, 1., True)
    if not R: return None
    for i, g in enumerate(R[:2]):
        P = g['P']; b = np.exp(-((P[:, 1] - y0) / (dy * .62)) ** 2); r = np.linalg.norm(P[:, [0, 2]], axis=1) / np.hypot(h[0], h[2]); bar = g['L'] == chunk.REBAR; P[:, [0, 2]] *= (1 + b * (.055 + .13 * bar))[:, None]; P[:, 0] += .03 * b * np.sin(P[:, 1] * 9 + sd) * bar
    return R
