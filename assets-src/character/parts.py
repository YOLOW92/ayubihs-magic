"""靴子（MakeHuman 社区 CC0 模型，按 mhclo 贴合脚并加厚底）和长裤（同一个布料求解器）。parts.py boots|pants"""
import numpy as np, sys, time
from coat import *
DL = '/content/char/dl/'
def fit(folder, name, obj):
    """按 mhclo 把衣物贴到我们的人体原姿势"""
    L = open(f'{DL}{folder}/{name}.mhclo').read().split('\n'); sc = {}; rows = []; on = False
    for l in L:
        t = l.split()
        if not t or t[0].startswith('#'): continue
        if t[0] in ('x_scale', 'y_scale', 'z_scale'): sc['xyz'.index(t[0][0])] = (int(t[1]), int(t[2]), float(t[3]))
        elif t[0] == 'verts': on = True
        elif on and len(t) == 9: rows.append([float(x) for x in t])
        elif on and len(t) == 1 and t[0].isdigit(): rows.append([float(t[0])] * 3 + [1, 0, 0, 0, 0, 0])
        elif on: break
    r = np.array(rows); s = np.array([abs(V0[sc[k][0], k] - V0[sc[k][1], k]) / sc[k][2] for k in range(3)]); i = r[:, :3].astype(int)
    v, vt, f, ft, g = load_obj(f'{DL}{folder}/{obj}'); assert len(v) == len(r), (len(v), len(r)); return (V0[i] * r[:, 3:6, None]).sum(1) + r[:, 6:9] * s, vt, f, ft
def body_weights(x, k=4):
    d, i = cKDTree(V0[:NBV]).query(x, k=k); w = 1 / (d + 1e-4); w /= w.sum(1, keepdims=True); return (wb[i] * w[..., None]).sum(1)
REST = locals_(72., 28.)
def posed(x, w): _, _, y = pose(JB, G0B, x, w, REST); y[:, 1] += DY; return y
if __name__ == '__main__':
    if sys.argv[1] == 'boots':
        x, vt, f, ft = fit('shoes01/clothes/toigo_ankle_boots_male', 'toigo_ankle_boots_male', 'boots_ankle_male.obj'); w = body_weights(x, 6); y = posed(x, w); print('靴', len(x), len(f), y.min(0), y.max(0), 'uv', vt.min(0), vt.max(0)); np.savez(W + 'boots.npz', v=y, f=f, vt=vt, ft=ft, w=w)
    if sys.argv[1] == 'pants':
        h = .013; top, bot = .90, .085; LEN = top - bot + .045
        def panel():
            n = int(LEN / h); m = 2 * int(.31 / h); v = np.linspace(0, LEN, n); circ = np.interp(v, [0, .12, .42, LEN], [.66, .62, .47, .42]); uv = np.array([[(j / m - .5) * circ[i], v[i]] for i in range(n) for j in range(m + 1)]); q = lambda i, j: i * (m + 1) + j; T = []
            for i in range(n - 1):
                for j in range(m): a, b, c, d = q(i, j), q(i, j + 1), q(i + 1, j), q(i + 1, j + 1); T += [[a, c, b], [b, c, d]] if (i + j) % 2 else [[a, c, d], [a, d, b]]
            return n, m, circ, uv, np.array(T)
        n, m, circ, uv, T = panel(); bf0 = animated(lambda t: REST); P, X, N = bf0.at(0.); bo = np.load(W + 'boots.npz'); by = bo['v']; bn = bo['n']; lc = bo['loc']; ko = ((bn * ((lc * [1, 0, 1] - [0, 0, -.02]) * np.where(np.arange(len(lc))[:, None] < len(lc) // 2, [1, 1, 1], [-1, 1, 1]))).sum(1) * np.where(np.arange(len(lc)) < len(lc) // 2, 1, 1) > .01) & (lc[:, 1] < .22); by, bn = by[ko], bn[ko]; X2 = np.vstack([X, by]); N2 = np.vstack([N, bn]); O = np.r_[OFFS * 0 + .006, np.full(len(by), .003)]; bf = lambda t: (X2, N2, O, np.zeros_like(X2)); out = {}; xs, tr, uvt = [], [], []
        for s, sg in (('L', 1), ('R', -1)):
            a, b = P[NAMEI['thigh' + s]], P[NAMEI['foot' + s]]; x = np.zeros((len(uv), 3)); j = np.tile(np.arange(m + 1), n); i = np.repeat(np.arange(n), m + 1); ph = (j / m) * 2 * np.pi; r = circ[i] / 2 / np.pi; Y = top - uv[:, 1] * (top - bot) / LEN; u = np.clip((a[1] - Y) / (a[1] - b[1]), 0, 1); c = a + (b - a) * u[:, None]
            x[:, 0] = c[:, 0] + sg * .004 - sg * np.cos(ph) * r; x[:, 1] = Y; x[:, 2] = c[:, 2] - .004 + np.sin(ph) * r; k = np.arange(len(uv)); k[m::m + 1] = k[0::m + 1]     # 内缝缝合
            t = k[T] if sg > 0 else k[T][:, ::-1]; o = len(uv) * len(xs); xs.append(x); tr.append(t + o); uvt.append(uv[T] if sg > 0 else uv[T][:, ::-1])
        x = np.vstack(xs); tri = np.vstack(tr); us = np.unique(tri); re = -np.ones(len(x), int); re[us] = np.arange(len(us)); tri = re[tri]; pu = np.vstack([uv + [k, 0] for k in range(2)])[us]; x = x[us]
        c = Cloth(x, tri, np.vstack(uvt), rho=.3, B=3e-5, thick=.008, mu=.5); fix = pu[:, 1] < .06; c.w[fix] = 0
        for i in range(130): c.frame(bf, i / 60, ramp=min(1, .5 + i / 40), g=9.81 * min(1, i / 20), damp=6 if i < 40 else 2)
        e = np.linalg.norm(c.v, axis=1).mean(); print('裤', len(x), len(tri), '速度', e); np.savez(W + 'pants.npz', v=c.x, f=tri, uv=pu, m=m, n=n)
