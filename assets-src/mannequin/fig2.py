"""细身体、立裁姿势到目标姿势的动画、碰撞体。"""
import numpy as np
from scipy.spatial import cKDTree as KD
from scipy.spatial.transform import Rotation as Ro, Slerp
from body import *; from figure import posed
from mesh import norm
def loop(v, t, extra=()):
    """一次 Loop 细分；extra 里的逐点量一起细分"""
    e = np.sort(np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1); u, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.ravel(); m = len(t); o = np.r_[t[:, 2], t[:, 0], t[:, 1]]; n = len(v); cnt = np.bincount(inv, minlength=len(u)); bd = cnt == 1
    def go(a):
        a = np.asarray(a, float); s = np.zeros((len(u), a.shape[1])); np.add.at(s, inv, a[o]); mid = .375 * (a[u[:, 0]] + a[u[:, 1]]) + .125 * s; mid[bd] = .5 * (a[u[bd, 0]] + a[u[bd, 1]]); nb = np.zeros_like(a); k = np.bincount(u.ravel(), minlength=n).astype(float); np.add.at(nb, u[:, 0], a[u[:, 1]]); np.add.at(nb, u[:, 1], a[u[:, 0]]); be = np.where(k > 3, .375 / np.maximum(k, 1), .1875)[:, None]; w = a * (1 - k[:, None] * be) + nb * be
        bv = np.unique(u[bd]); 
        if len(bv): q = np.zeros_like(a); c = np.zeros(n); np.add.at(q, u[bd, 0], a[u[bd, 1]]); np.add.at(q, u[bd, 1], a[u[bd, 0]]); np.add.at(c, u[bd].ravel(), 1); w[bv] = .75 * a[bv] + .25 * q[bv] / np.maximum(c[bv], 1)[:, None]
        return np.vstack([w, mid])
    a, b, c = inv[:m] + n, inv[m:2 * m] + n, inv[2 * m:] + n; T = np.vstack([np.stack([t[:, 0], a, c], 1), np.stack([t[:, 1], b, a], 1), np.stack([t[:, 2], c, b], 1), np.stack([a, b, c], 1)]); return go(v), T, [go(x) for x in extra]
def lap(v, t, it, k=.5, w=None):
    """拉普拉斯抹平，w 逐点强度"""
    e = np.unique(np.sort(np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1), axis=0); c = np.bincount(e.ravel(), minlength=len(v))[:, None].astype(float); w = 1 if w is None else w[:, None]
    for _ in range(it): s = np.zeros_like(v); np.add.at(s, e[:, 0], v[e[:, 1]]); np.add.at(s, e[:, 1], v[e[:, 0]]); v = v + w * k * (s / np.maximum(c, 1) - v)
    return v
def drape_pose():
    """立裁姿势：胳膊外张、腿略分"""
    L = {}
    for s in 'LR': L.update(arm(s, 4, 10, abd=30)); L.update(leg(s, 0, 1, abd=4, turn=4)); L.update(fingers(s))
    return L
class Fig:
    def __init__(s, sex, p, nf=40, kind=None):
        b = Body(sex); s.b = b; nb = b.nb; W_ = b.w[:nb]; g = lambda *n: sum(W_[:, IDX[x]] for x in n)
        # 躯干抹平：不要乳头、肚脐、臀沟这些细节
        k = np.clip(g('chest', 'spine1', 'spine2', 'hips', 'clavL', 'clavR') * 1.4 + .5 * g('thighL', 'thighR'), 0, 1); v = lap(b.v[:nb].copy(), b.tri, 14, .5, k); used = np.unique(b.tri); rm = np.full(nb, -1); rm[used] = np.arange(len(used)); t = rm[b.tri]
        s.v, s.t, (s.w,) = loop(v[used], t, [W_[used]]); s.w /= s.w.sum(1, keepdims=True); s.fg = posed(b, p, kind); s.nf = nf; L0, L1 = drape_pose(), s.fg['L']; keys = [k for k in set(L0) | set(L1) if k != '_t']; I = np.eye(3)
        P0, R0 = fk(b.J, b.G0, L0); y0 = skin(b.J, b.G0, s.v, s.w, P0, R0); s.root0 = -np.array([0, y0[:, 1].min(), P0[0, 2]]); P1 = s.fg['P']; Pr, _ = fk(b.J, b.G0, L1); root1 = P1[0] - Pr[0]; s.F = []; sl = {k: Slerp([0, 1], Ro.from_matrix([L0.get(k, I), L1.get(k, I)])) for k in keys}
        for f in range(nf + 1):
            u = f / nf; u = u * u * (3 - 2 * u); L = {k: q(u).as_matrix() for k, q in sl.items()}; P, R = fk(b.J, b.G0, L); r = s.root0 * (1 - u) + root1 * u; s.F.append((P + r, R))
        s.Y = [skin(b.J, b.G0, s.v, s.w, P, R).astype(np.float32) for P, R in s.F]; s.N = [vnormals(y.astype(float), s.t) for y in s.Y]; s.rest = s.Y[0].astype(float); s.P0, s.R0 = s.F[0]; s.P1, s.R1 = s.F[-1]; s.extra = np.zeros(len(s.v)); s._c = {}; s.layers = []
        s.isarm = sum(s.w[:, i] for i, n in enumerate(NAMES) if n[:-1].rstrip('123') in ('uparm', 'loarm', 'hand', *F)); s.ishand = sum(s.w[:, i] for i, n in enumerate(NAMES) if n[:-1].rstrip('123') in ('hand', *F))
    def col(s, mask=None):
        """碰撞体：身体（加上里层衣服）按时刻给点、法线、速度、间隙"""
        m = np.arange(len(s.v)) if mask is None else np.where(mask)[0]; c = {}
        def f(t):
            q = min(max(t * 60, 0), s.nf); i = min(int(q), s.nf - 1); a = q - i; st = q >= s.nf; key = 'end' if st else None
            if st and 'end' in c: return c['end']
            x = (s.Y[i][m] * (1 - a) + s.Y[i + 1][m] * a).astype(float) if not st else s.Y[-1][m].astype(float); n = norm(s.N[i][m] * (1 - a) + s.N[i + 1][m] * a) if not st else s.N[-1][m]; v = np.zeros_like(x) if st else (s.Y[i + 1][m] - s.Y[i][m]).astype(float) * 60; o = s.extra[m]
            r = (x, n, v, o, KD(x))
            if st: c['end'] = r
            return r
        return f
    def bind(s, X):
        """把版型上的点刚性绑到最近的身体点，返回按时刻求位置的函数"""
        d, i = KD(s.rest).query(X, k=4); a = 1 / (d + 1e-4); w = (s.w[i] * a[..., None]).sum(1); w /= w.sum(1, keepdims=True); P0, R0 = s.P0, s.R0
        def at(P, R): M = np.einsum('bij,bkj->bik', R, R0); y = np.zeros_like(X); [np.add(y, w[:, b, None] * ((X - P0[b]) @ M[b].T + P[b]), out=y) for b in range(len(P)) if w[:, b].max() > 0]; return y
        def f(t):
            q = min(max(t * 60, 0), s.nf); i = min(int(q), s.nf - 1); a = q - i; A = at(*s.F[i]); return A if a == 0 else A * (1 - a) + at(*s.F[i + 1]) * a
        f.end = lambda: at(*s.F[-1]); f.w = w; return f
