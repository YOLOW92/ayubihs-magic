"""布料解算：小步长 XPBD。做法取自 assets-src/character/cloth.py（同一工程里角色组写的），改成：静止形状直接取立体版型、
身体逐帧插值、钉住的点跟着身体走、分层时外层认里层。单位米、千克、秒。"""
import numpy as np
from numba import njit, prange
from scipy.spatial import cKDTree
def color(E, nv): return _color(E.astype(np.int64), nv)
@njit(cache=True)
def _color(E, nv):
    m, k = E.shape; used = np.zeros(nv, np.uint64); c = np.zeros(m, np.int64); mx = 0
    for i in range(m):
        u = np.uint64(0)
        for j in range(k): u |= used[E[i, j]]
        b = 0
        while (u >> np.uint64(b)) & np.uint64(1): b += 1
        c[i] = b; mx = max(mx, b + 1)
        for j in range(k): used[E[i, j]] |= np.uint64(1) << np.uint64(b)
    order = np.argsort(c); off = np.zeros(mx + 1, np.int64)
    for i in range(m): off[c[i] + 1] += 1
    return order, np.cumsum(off)
@njit(parallel=True, cache=True, fastmath=True)
def s_dist(x, w, e, L, al, off):
    for c in range(len(off) - 1):
        for i in prange(off[c], off[c + 1]):
            a, b = e[i, 0], e[i, 1]; W = w[a] + w[b]
            if W == 0: continue
            d0 = x[a, 0] - x[b, 0]; d1 = x[a, 1] - x[b, 1]; d2 = x[a, 2] - x[b, 2]; l = np.sqrt(d0 * d0 + d1 * d1 + d2 * d2) + 1e-12; C = l - L[i]
            s = -C / (W + (al[i, 0] if C > 0 else al[i, 1])) / l
            x[a, 0] += w[a] * s * d0; x[a, 1] += w[a] * s * d1; x[a, 2] += w[a] * s * d2; x[b, 0] -= w[b] * s * d0; x[b, 1] -= w[b] * s * d1; x[b, 2] -= w[b] * s * d2
@njit(parallel=True, cache=True, fastmath=True)
def s_bend(x, w, e, k, al, off):
    for c in range(len(off) - 1):
        for i in prange(off[c], off[c + 1]):
            W = al[i]
            for j in range(4): W += w[e[i, j]] * k[i, j] * k[i, j]
            for a in range(3):
                C = 0.
                for j in range(4): C += k[i, j] * x[e[i, j], a]
                s = -C / W
                for j in range(4): x[e[i, j], a] += w[e[i, j]] * k[i, j] * s
@njit(parallel=True, cache=True, fastmath=True)
def s_body(x, px, w, cp, cn, cv, th, mu, h):
    for i in prange(len(x)):
        if w[i] == 0: continue
        d = (x[i, 0] - cp[i, 0]) * cn[i, 0] + (x[i, 1] - cp[i, 1]) * cn[i, 1] + (x[i, 2] - cp[i, 2]) * cn[i, 2] - th[i]
        if d < 0:
            if d < -.004: d = -.004 + .35 * (d + .004)      # 陷得深时慢慢推出来，不弹
            for a in range(3): x[i, a] -= d * cn[i, a]
            t0 = x[i, 0] - px[i, 0] - cv[i, 0] * h; t1 = x[i, 1] - px[i, 1] - cv[i, 1] * h; t2 = x[i, 2] - px[i, 2] - cv[i, 2] * h; dn = t0 * cn[i, 0] + t1 * cn[i, 1] + t2 * cn[i, 2]
            t0 -= dn * cn[i, 0]; t1 -= dn * cn[i, 1]; t2 -= dn * cn[i, 2]; l = np.sqrt(t0 * t0 + t1 * t1 + t2 * t2); k = min(1., -mu[i] * d / (l + 1e-12)); x[i, 0] -= k * t0; x[i, 1] -= k * t1; x[i, 2] -= k * t2
@njit(cache=True)
def grid_build(x, cs):
    n = len(x); H = 1 << 17; key = np.empty(n, np.int64); cnt = np.zeros(H + 1, np.int64)
    for i in range(n):
        k = (int(np.floor(x[i, 0] / cs)) * 73856093 ^ int(np.floor(x[i, 1] / cs)) * 19349663 ^ int(np.floor(x[i, 2] / cs)) * 83492791) & (H - 1); key[i] = k; cnt[k + 1] += 1
    st = np.cumsum(cnt); p = st.copy(); idx = np.empty(n, np.int64)
    for i in range(n): idx[p[key[i]]] = i; p[key[i]] += 1
    return st, idx
@njit(parallel=True, cache=True)
def nbr(x, r, cs, st, idx, K, X, near2):
    """自碰撞的邻居；版型上本来就挨着的不算"""
    n = len(x); H = 1 << 17; N = -np.ones((n, K), np.int32); r2 = cs * cs
    for i in prange(n):
        c0, c1, c2 = int(np.floor(x[i, 0] / cs)), int(np.floor(x[i, 1] / cs)), int(np.floor(x[i, 2] / cs)); m = 0
        for a in range(-1, 2):
            for b in range(-1, 2):
                for c in range(-1, 2):
                    k = ((c0 + a) * 73856093 ^ (c1 + b) * 19349663 ^ (c2 + c) * 83492791) & (H - 1)
                    for q in range(st[k], st[k + 1]):
                        j = idx[q]
                        if j == i or m >= K: continue
                        if (X[i, 0] - X[j, 0]) ** 2 + (X[i, 1] - X[j, 1]) ** 2 + (X[i, 2] - X[j, 2]) ** 2 < near2: continue
                        if (x[i, 0] - x[j, 0]) ** 2 + (x[i, 1] - x[j, 1]) ** 2 + (x[i, 2] - x[j, 2]) ** 2 < r2:
                            dup = False
                            for z in range(m): dup |= N[i, z] == j
                            if not dup: N[i, m] = j; m += 1
    return N
@njit(parallel=True, cache=True, fastmath=True)
def s_self(x, w, N, r, out):
    n = len(x)
    for i in prange(n):
        a0 = a1 = a2 = 0.; m = 0
        if w[i] > 0:
            for z in range(N.shape[1]):
                j = N[i, z]
                if j < 0: break
                d0, d1, d2 = x[i, 0] - x[j, 0], x[i, 1] - x[j, 1], x[i, 2] - x[j, 2]; l = np.sqrt(d0 * d0 + d1 * d1 + d2 * d2)
                if l < r and l > 1e-9: s = (r - l) / l * w[i] / (w[i] + w[j]); a0 += d0 * s; a1 += d1 * s; a2 += d2 * s; m += 1
        k = min(1.2 / (1 + .35 * m), 1.) if m else 0.; out[i, 0] = a0 * k; out[i, 1] = a1 * k; out[i, 2] = a2 * k
    for i in prange(n):
        for a in range(3): x[i, a] += out[i, a]
@njit(parallel=True, cache=True, fastmath=True)
def smooth_v(v, e0, e1, inc, k):
    """相邻点速度略微拉齐，去掉单点抖动"""
    n = len(v); o = v.copy()
    for i in prange(n):
        a0 = a1 = a2 = 0.; c = 0
        for q in range(e0[i], e0[i + 1]): j = e1[q]; a0 += o[j, 0]; a1 += o[j, 1]; a2 += o[j, 2]; c += 1
        if c: v[i, 0] += k * (a0 / c - o[i, 0]); v[i, 1] += k * (a1 / c - o[i, 1]); v[i, 2] += k * (a2 / c - o[i, 2])

def edges(tri):
    e = np.sort(np.vstack([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), 1); return e
def bend_stencil(X, tri):
    """二次弯曲：每条内部边四个点的系数。静止形状当平布，所以布总想抹平、压不住时才起褶"""
    m = len(tri); a = np.r_[tri[:, 0], tri[:, 1], tri[:, 2]]; b = np.r_[tri[:, 1], tri[:, 2], tri[:, 0]]; o = np.r_[tri[:, 2], tri[:, 0], tri[:, 1]]; lo, hi = np.minimum(a, b), np.maximum(a, b); key = lo.astype(np.int64) * (1 << 32) + hi; s = np.argsort(key, kind='stable'); k = key[s]; p = np.where(k[1:] == k[:-1])[0]
    p = p[np.r_[True, np.diff(p) > 1]] if len(p) else p; i, j = s[p], s[p + 1]; A, B, C, D = lo[i], hi[i], o[i], o[j]
    def cots(P, Q, O):
        u = X[Q] - X[P]; v = X[O] - X[P]; cr = np.linalg.norm(np.cross(u, v), axis=1) + 1e-12; ca = (u * v).sum(1) / cr; u2 = -u; v2 = X[O] - X[Q]; cb = (u2 * v2).sum(1) / cr; return ca, cb, cr / 2
    c1a, c1b, a1 = cots(A, B, C); c2a, c2b, a2 = cots(A, B, D); S = np.stack([A, B, C, D], 1); K = np.stack([c1b + c2b, c1a + c2a, -(c1a + c1b), -(c2a + c2b)], 1); return S, K, a1 + a2
class Cloth:
    def __init__(s, X, tri, x0=None, rho=.25, B=1e-4, thick=.004, mu=.4, kc=2.5e4, scale=None, pin=None, off=.004):
        """X 版型（静止）坐标；scale 每条边的静止长度倍数 f(边中点, 边方向)->倍数；off 离身体多远"""
        n = len(X); s.X = X.astype(float); s.tri = tri; s.x = (X if x0 is None else x0).astype(float).copy(); s.v = np.zeros_like(s.x)
        ar = np.linalg.norm(np.cross(X[tri[:, 1]] - X[tri[:, 0]], X[tri[:, 2]] - X[tri[:, 0]]), axis=1) / 2; m = np.zeros(n); rr = np.broadcast_to(rho, n); [np.add.at(m, tri[:, k], ar / 3) for k in range(3)]; s.m = np.maximum(m * rr, 1e-7); s.w = 1 / s.m; s.pin = np.zeros(0, int) if pin is None else np.asarray(pin); s.w[s.pin] = 0
        E = np.unique(edges(tri), axis=0); d = X[E[:, 1]] - X[E[:, 0]]; L = np.linalg.norm(d, axis=1)
        if scale is not None: L = L * scale((X[E[:, 1]] + X[E[:, 0]]) / 2, d / L[:, None])
        o, s.eo = color(E, n); s.e, s.L = E[o].astype(np.int64), L[o]; S, K, A = bend_stencil(X, tri); kb = 3 * np.broadcast_to(B, n)[S].mean(1) / A; ok = np.abs(K).max(1) < 12; S, K, kb = S[ok], K[ok], kb[ok]
        o, s.bo = color(S, n); s.b, s.bk, s.kb = S[o].astype(np.int64), K[o], kb[o]; s.L0 = np.linalg.norm(s.x[s.e[:, 0]] - s.x[s.e[:, 1]], axis=1); s.thick = thick; s.mu = np.broadcast_to(mu, n).astype(float).copy(); s.kc = kc; s.ks = 1e6; s.off = np.broadcast_to(off, n).astype(float).copy(); s.out = np.zeros_like(s.x)
        es = np.vstack([E, E[:, ::-1]]); es = es[np.argsort(es[:, 0], kind='stable')]; s.a0 = np.searchsorted(es[:, 0], np.arange(n + 1)); s.a1 = es[:, 1]; s.near2 = (thick * 3.2) ** 2; s.edge = L.mean()
    def frame(s, col, t, dt=1 / 60, sub=14, g=9.81, damp=1.5, ramp=1., every=7, pinf=None, vs=.12, maxv=None, floor=None):
        """col(时刻) -> (点, 法线, 速度, 额外间隙)。t 是这一帧开头的时刻"""
        h = dt / sub; a0 = np.full(len(s.L), 1 / s.ks / h ** 2); a1 = np.full(len(s.L), 1 / s.kc / h ** 2); al = np.stack([a0, a1], 1); ab = 1 / s.kb / h ** 2; L = s.L * ramp + s.L0 * (1 - ramp)
        for q in range(sub):
            if q % every == 0:
                bx, bn, bv, bo, tree = col(t + (q + every / 2) * h); d, i = tree.query(s.x, workers=8); cp, cn, cv, th = bx[i], bn[i], bv[i], s.off + bo[i]; cs = s.thick * 1.7; st, idx = grid_build(s.x, cs); N = nbr(s.x, s.thick, cs, st, idx, 16, s.X, s.near2)
            s.v[:, 1] -= g * h; s.v *= max(0, 1 - damp * h); smooth_v(s.v, s.a0, s.a1, 0, vs); sp = np.linalg.norm(s.v, axis=1); vm = maxv or s.thick * .9 / h; k = sp > vm; s.v[k] *= (vm / sp[k])[:, None]
            s.v[s.w == 0] = 0; px = s.x.copy(); s.x += s.v * h
            if len(s.pin): s.x[s.pin] = pinf(t + (q + 1) * h)
            s_bend(s.x, s.w, s.b, s.bk, ab, s.bo); s_dist(s.x, s.w, s.e, L, al, s.eo); s_self(s.x, s.w, N, s.thick, s.out); s_body(s.x, px, s.w, cp, cn, cv, th, s.mu, h)
            if floor is not None: k = (s.x[:, 1] < floor[0]) & (s.x[:, 2] < floor[1]) & (s.w > 0) & floor[2]; s.x[k, 1] += np.minimum(floor[0] - s.x[k, 1], .002)
            s.v = (s.x - px) / h
    def stretch(s): l = np.linalg.norm(s.x[s.e[:, 0]] - s.x[s.e[:, 1]], axis=1) / s.L; return np.percentile(l, [1, 50, 99]).round(3)
