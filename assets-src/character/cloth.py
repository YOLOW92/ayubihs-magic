"""小步长 XPBD 布料：边长约束 + 二次弯曲 + 人体平面接触（带摩擦）+ 自碰撞。约束按颜色分组并行。真实单位：米、千克、秒。"""
import numpy as np
from numba import njit, prange
from scipy.spatial import cKDTree

def color(elems, nv):
    """贪心着色，返回重排顺序和每组起点"""
    return _color(elems.astype(np.int64), nv)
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
            d0 = x[a, 0] - x[b, 0]; d1 = x[a, 1] - x[b, 1]; d2 = x[a, 2] - x[b, 2]; l = np.sqrt(d0 * d0 + d1 * d1 + d2 * d2) + 1e-12
            C = l - L[i]
            if C < 0 and al[i, 1] < 0: continue          # 只抗拉
            s = -C / (W + (al[i, 0] if C > 0 else al[i, 1])) / l
            x[a, 0] += w[a] * s * d0; x[a, 1] += w[a] * s * d1; x[a, 2] += w[a] * s * d2
            x[b, 0] -= w[b] * s * d0; x[b, 1] -= w[b] * s * d1; x[b, 2] -= w[b] * s * d2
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
            for a in range(3): x[i, a] -= d * cn[i, a]
            t = np.zeros(3); dn = 0.
            for a in range(3): t[a] = x[i, a] - px[i, a] - cv[i, a] * h; dn += t[a] * cn[i, a]
            l = 0.
            for a in range(3): t[a] -= dn * cn[i, a]; l += t[a] * t[a]
            l = np.sqrt(l); k = 1. if l < -mu * d * 2 else -mu * d / (l + 1e-12)
            if k > 1: k = 1.
            for a in range(3): x[i, a] -= k * t[a]
@njit(cache=True)
def grid_build(x, cs):
    n = len(x); H = 1 << 18; key = np.empty(n, np.int64); cnt = np.zeros(H + 1, np.int64)
    for i in range(n):
        k = (int(np.floor(x[i, 0] / cs)) * 73856093 ^ int(np.floor(x[i, 1] / cs)) * 19349663 ^ int(np.floor(x[i, 2] / cs)) * 83492791) & (H - 1); key[i] = k; cnt[k + 1] += 1
    st = np.cumsum(cnt); p = st.copy(); idx = np.empty(n, np.int64)
    for i in range(n): idx[p[key[i]]] = i; p[key[i]] += 1
    return st, idx
@njit(parallel=True, cache=True)
def nbr(x, cs, st, idx, K, grp):
    n = len(x); H = 1 << 18; N = -np.ones((n, K), np.int32); r2 = cs * cs
    for i in prange(n):
        c0, c1, c2 = int(np.floor(x[i, 0] / cs)), int(np.floor(x[i, 1] / cs)), int(np.floor(x[i, 2] / cs)); m = 0
        for a in range(-1, 2):
            for b in range(-1, 2):
                for c in range(-1, 2):
                    k = ((c0 + a) * 73856093 ^ (c1 + b) * 19349663 ^ (c2 + c) * 83492791) & (H - 1)
                    for q in range(st[k], st[k + 1]):
                        j = idx[q]
                        if j == i or m >= K or (grp[i] >= 0 and grp[i] == grp[j]): continue
                        d = (x[i, 0] - x[j, 0]) ** 2 + (x[i, 1] - x[j, 1]) ** 2 + (x[i, 2] - x[j, 2]) ** 2
                        if d < r2:
                            dup = False
                            for z in range(m): dup |= N[i, z] == j
                            if not dup: N[i, m] = j; m += 1
    return N
@njit(parallel=True, cache=True, fastmath=True)
def s_self(x, w, N, r0, rs, out):
    n = len(x)
    for i in prange(n):
        a0 = a1 = a2 = 0.; m = 0
        if w[i] > 0:
            for z in range(N.shape[1]):
                j = N[i, z]
                if j < 0: break
                r = r0 * min(rs[i], rs[j])
                d0, d1, d2 = x[i, 0] - x[j, 0], x[i, 1] - x[j, 1], x[i, 2] - x[j, 2]; l = np.sqrt(d0 * d0 + d1 * d1 + d2 * d2)
                if l < r and l > 1e-9:
                    s = (r - l) / l * w[i] / (w[i] + w[j]); a0 += d0 * s; a1 += d1 * s; a2 += d2 * s; m += 1
        k = 1. / (1 + .35 * m) if m else 0.; k = min(k * 1.2, 1.)
        out[i, 0] = a0 * k; out[i, 1] = a1 * k; out[i, 2] = a2 * k
    for i in prange(n):
        for a in range(3): x[i, a] += out[i, a]

def cot_bend(uv_tri, tri, nv, X=None):
    """每条内部边的弯曲模板。uv_tri: (m,3,2) 每个三角形自己的平面坐标，所以跨缝线也成立"""
    m = len(tri); ed = {}
    for t in range(m):
        for k in range(3):
            a, b = int(tri[t, k]), int(tri[t, (k + 1) % 3]); ed.setdefault((min(a, b), max(a, b)), []).append((t, k))
    S, K, A = [], [], []
    for (a, b), l in ed.items():
        if len(l) != 2: continue
        s = [a, b]; kk = np.zeros(4); ar = 0
        ok = True
        for q, (t, k) in enumerate(l):
            i0, i1, i2 = k, (k + 1) % 3, (k + 2) % 3
            if tri[t, i0] != a: i0, i1 = i1, i0
            p, r, o = uv_tri[t, i0], uv_tri[t, i1], uv_tri[t, i2]; s.append(int(tri[t, i2]))
            cr = lambda u, v: abs(u[0] * v[1] - u[1] * v[0]) + 1e-12
            ca = (r - p) @ (o - p) / cr(r - p, o - p); cb = (p - r) @ (o - r) / cr(p - r, o - r); ar += cr(r - p, o - p) / 2
            kk[0] += cb; kk[1] += ca; kk[2 + q] -= ca + cb
        if len(set(s)) == 4: S.append(s); K.append(kk); A.append(ar)
    return np.array(S), np.array(K), np.array(A), ed

class Cloth:
    def __init__(s, x, tri, uv_tri, rho=.33, B=1.2e-4, seam=None, seamB=4., stiff=None, shrink=None, rs=None, excess=None, thick=.008, mu=.45, grp=None):
        s.x = x.astype(np.float64).copy(); n = len(x); s.v = np.zeros_like(s.x); s.tri = tri
        e1, e2 = uv_tri[:, 1] - uv_tri[:, 0], uv_tri[:, 2] - uv_tri[:, 0]; ar = np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]) / 2
        m = np.zeros(n); [np.add.at(m, tri[:, k], ar / 3 * rho) for k in range(3)]; s.m = np.maximum(m, 1e-7); s.w = 1 / s.m
        S, K, A, ed = cot_bend(uv_tri, tri, n)
        E = np.array(list(ed.keys())); L = np.zeros(len(E))
        for i, l in enumerate(ed.values()): L[i] = np.mean([np.linalg.norm(uv_tri[t, k] - uv_tri[t, (k + 1) % 3]) for t, k in l])
        if shrink is not None:                               # 松紧带：横向边缩短
            for i, ((a, b), l) in enumerate(ed.items()):
                k = (shrink[a] + shrink[b]) / 2
                if k > 0: t, q = l[0]; d = uv_tri[t, q] - uv_tri[t, (q + 1) % 3]; c = (d[0] / np.linalg.norm(d)) ** 2; L[i] *= 1 - k * c
        if excess is not None: L *= 1 + (excess[E[:, 0]] + excess[E[:, 1]]) / 2
        o, s.eo = color(E, n); s.e, s.L = E[o].astype(np.int64), L[o]
        kb = 3 * B / A                                       # 二次弯曲的刚度
        if seam is not None: kb = kb * np.where(seam[S[:, 0]] & seam[S[:, 1]], seamB, 1)
        if stiff is not None: kb = kb * stiff[S].mean(1)
        o, s.bo = color(S, n); s.b, s.bk, s.kb = S[o].astype(np.int64), K[o], kb[o]
        s.L0 = np.linalg.norm(s.x[s.e[:, 0]] - s.x[s.e[:, 1]], axis=1); s.thick = thick; s.mu = mu; s.grp = np.full(n, -1) if grp is None else grp
        s.kc = 3e4                                          # 抗压弱、抗拉硬，才会起褶而不是鼓包
        s.ks = np.full(len(s.L), 1e7); s.out = np.zeros_like(s.x); s.extra = None; s.rs = np.ones(n) if rs is None else rs
    def body(s, x, nrm, off): s.nb, s.no = (x, nrm), off
    def frame(s, bodyfn, t0, dt=1 / 60, sub=20, g=9.81, damp=2., ramp=1., every=5, wind=None):
        h = dt / sub; al = np.stack([1 / s.ks / h ** 2, np.full(len(s.L), 1 / s.kc / h ** 2)], 1); ab = 1 / s.kb / h ** 2
        L = s.L * ramp + s.L0 * (1 - ramp)
        for q in range(sub):
            if q % every == 0:
                bx, bn, bo, bv = bodyfn(t0 + (q + every / 2) * h)
                d, i = cKDTree(bx).query(s.x, workers=8); cp, cn, cv, th = bx[i], bn[i], bv[i], bo[i]
                cs = s.thick * 1.6; st, idx = grid_build(s.x, cs); N = nbr(s.x, cs, st, idx, 24, s.grp)
            s.v[:, 1] -= g * h; s.v *= max(0, 1 - damp * h)
            if wind is not None: s.v += wind(s.x, t0) * h
            sp = np.linalg.norm(s.v, axis=1); vm = s.thick * .5 / h; k = sp > vm; s.v[k] *= (vm / sp[k])[:, None]
            s.v[s.w == 0] = 0; px = s.x.copy(); s.x += s.v * h
            s_bend(s.x, s.w, s.b, s.bk, ab, s.bo); s_dist(s.x, s.w, s.e, L, al, s.eo)
            if s.extra: s.extra(s.x, h)
            s_self(s.x, s.w, N, s.thick, s.rs, s.out); s_body(s.x, px, s.w, cp, cn, cv, th, s.mu, h)
            s.v = (s.x - px) / h
