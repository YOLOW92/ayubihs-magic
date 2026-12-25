"""版型：在立裁姿势上，用有向距离场拼出衣服的立体形状（躯干按每层截面的凸包撑开，袖子、裤腿是沿骨头的锥筒），再走一遍表面网格化、按线裁开。"""
import numpy as np, cv2
from scipy.ndimage import distance_transform_edt as EDT, gaussian_filter as GF, map_coordinates as MC
from scipy.spatial import ConvexHull, cKDTree as KD
from body import IDX, NAMES
from fig2 import *
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
VX = .005
class Form:
    """人台：躯干和两腿各一个截面凸包体，格子 5 毫米"""
    def __init__(s, F):
        s.F = F; y = F.rest; s.lo = np.array([-.42, -.06, -.36]); s.n = np.array([168, 390, 144]); P = F.P0; s.P = P; tor = F.isarm < .55
        s.body = s.vol(y[tor], True); legs = (y[:, 1] < P[0, 1] + .02) & (sum(F.w[:, IDX[k]] for k in ('footL', 'footR', 'toeL', 'toeR')) < .3)
        s.leg = {c: s.vol(y[tor & legs & ((y[:, 0] > 0) == (c == 'L'))], True) for c in 'LR'}
    def vol(s, p, hull):
        O = np.zeros(s.n, np.uint8)
        for j in range(s.n[1]):
            yy = s.lo[1] + (j + .5) * VX; q = p[np.abs(p[:, 1] - yy) < .009][:, [0, 2]]
            if len(q) < 6 or np.ptp(q[:, 0]) < .004: continue
            q = (q - s.lo[[0, 2]]) / VX - .5; h = q[ConvexHull(q).vertices]; im = np.zeros((s.n[0], s.n[2]), np.uint8); cv2.fillPoly(im, [np.round(h[:, ::-1] * 16).astype(np.int32)], 1, shift=4); O[:, j] = im
        O = O > 0; d = (EDT(~O) - EDT(O)) * VX; return GF(d, 1.6).astype(np.float32)
    def at(s, V, x): return MC(V, ((x - s.lo) / VX - .5).T, order=1, mode='nearest')
def tubef(x, pts, r, sx=1.):
    """沿折线的锥筒距离；r 逐点。返回 (距离, 沿线长度)"""
    pts = np.asarray(pts, float); best = np.full(len(x), 1e9); S = np.zeros(len(x)); acc = 0
    for i in range(len(pts) - 1):
        a, e = pts[i], pts[i + 1] - pts[i]; L = np.linalg.norm(e); t = ((x - a) @ e) / L ** 2; tc = np.clip(t, 0, 1 if i < len(pts) - 2 else 9); d = np.linalg.norm(x - a - tc[:, None] * e, axis=1) - (r[i] + (r[i + 1] - r[i]) * np.clip(tc, 0, 1)); k = d < best; best[k] = d[k]; S[k] = acc + tc[k] * L; acc += L
    return best, S
def nets(phi, lo, h):
    """表面网格（surface nets）：三角形匀，边长约等于格子"""
    s = phi < 0; nx, ny, nz = phi.shape; c = np.zeros((nx - 1, ny - 1, nz - 1), int); 
    for a in (0, 1):
        for b in (0, 1):
            for d in (0, 1): c += s[a:nx - 1 + a, b:ny - 1 + b, d:nz - 1 + d]
    act = (c > 0) & (c < 8); I = np.stack(np.nonzero(act), 1); idx = np.full(act.shape, -1); idx[act] = np.arange(len(I)); acc = np.zeros((len(I), 3)); n = np.zeros(len(I)); G = lambda o: phi[I[:, 0] + o[0], I[:, 1] + o[1], I[:, 2] + o[2]]
    for a in range(3):
        u, w = (a + 1) % 3, (a + 2) % 3
        for i in (0, 1):
            for j in (0, 1):
                o = [0, 0, 0]; o[u] = i; o[w] = j; p = list(o); p[a] = 1; A, B = G(o), G(p); k = (A < 0) != (B < 0); t = A[k] / (A[k] - B[k]); q = np.zeros((k.sum(), 3)); q[:, u] = i; q[:, w] = j; q[:, a] = t; acc[k] += q; n[k] += 1
    v = lo + (I + acc / n[:, None]) * h; T = []
    for a in range(3):
        u, w = (a + 1) % 3, (a + 2) % 3; sl0 = [slice(None)] * 3; sl1 = [slice(None)] * 3; sl0[a] = slice(0, -1); sl1[a] = slice(1, None); A, B = s[tuple(sl0)], s[tuple(sl1)]; E = np.stack(np.nonzero(A != B), 1); ok = (E[:, u] > 0) & (E[:, w] > 0) & (E[:, u] < phi.shape[u] - 1) & (E[:, w] < phi.shape[w] - 1); E = E[ok]; fl = A[tuple(E.T)]
        def cell(du, dw): q = E.copy(); q[:, u] -= du; q[:, w] -= dw; return idx[tuple(q.T)]
        Q = np.stack([cell(1, 1), cell(0, 1), cell(0, 0), cell(1, 0)], 1); Q[~fl] = Q[~fl][:, ::-1]; d1 = np.linalg.norm(v[Q[:, 0]] - v[Q[:, 2]], axis=1); d2 = np.linalg.norm(v[Q[:, 1]] - v[Q[:, 3]], axis=1); k = d1 <= d2; T += [Q[k][:, [0, 1, 2]], Q[k][:, [0, 2, 3]], Q[~k][:, [1, 2, 3]], Q[~k][:, [1, 3, 0]]]
    return v, np.vstack(T)
def relax(v, t, f, h, it=12):
    """切向放松再投回曲面"""
    e = h * .3
    def proj(v):
        g = np.stack([f(v + d) - f(v - d) for d in np.eye(3) * e], 1) / (2 * e); return v - (f(v) / ((g * g).sum(1) + 1e-6))[:, None].clip(-60, 60) * g
    for _ in range(it): v = lap(v, t, 1, .5); v = proj(v) if _ % 3 == 2 or _ == it - 1 else v
    return v
def largest(v, t, keep=1):
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components as CC
    n, l = CC(coo_matrix((np.ones(len(t) * 2), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), shape=(len(v),) * 2), directed=False); c = np.bincount(l[t[:, 0]], minlength=n); k = np.isin(l[t[:, 0]], np.argsort(-c)[:keep]); t = t[k]; u, i = np.unique(t, return_inverse=True); return v[u], i.reshape(-1, 3)
def build(f, clips, lo, hi, h=.0085, keep=1):
    """f(点)->距离；clips：每个 c(点)>0 的地方留下。边界点挪到裁剪线上"""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float); n = np.ceil((hi - lo) / h).astype(int) + 1; g = np.stack(np.meshgrid(*[lo[a] + np.arange(n[a]) * h for a in range(3)], indexing='ij'), -1).reshape(-1, 3); phi = f(g).reshape(n); v, t = nets(phi, lo, h); v = relax(v, t, f, h)
    for c in clips:
        d = c(v); near = np.abs(d) < h * .62
        for _ in range(3):
            i = np.where(near)[0]
            if not len(i): break
            x = v[i]; e = h * .2; gr = np.stack([c(x + q) - c(x - q) for q in np.eye(3) * e], 1) / (2 * e); gn = np.stack([f(x + q) - f(x - q) for q in np.eye(3) * e], 1) / (2 * e); gn = norm(gn); gr -= (gr * gn).sum(1, keepdims=True) * gn; m = (gr * gr).sum(1); st = -(c(x) / np.maximum(m, .05))[:, None] * gr; l = np.linalg.norm(st, axis=1, keepdims=True); v[i] = x + st * np.minimum(1, h * .8 / (l + 1e-9))
        d = c(v); t = t[(d[t] > -h * .30).all(1)]; v, t = largest(v, t, keep)
    # 裁边再顺一遍：边界点沿边界方向拉匀
    return v, t
def boundary(t):
    """边界环，按长度排，每个是有序点号"""
    e = np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); k = e[:, 0].astype(np.int64) << 32 | e[:, 1]; r = e[:, 1].astype(np.int64) << 32 | e[:, 0]; b = e[~np.isin(k, r)]; nx = {}
    for a, c in b: nx.setdefault(a, []).append(c)
    out = []
    while nx:
        a = next(iter(nx)); L = [a]
        while True:
            q = nx.get(L[-1])
            if not q: break
            c = q.pop()
            if not q: del nx[L[-1]]
            if c == L[0]: break
            L.append(c)
        if len(L) > 5: out.append(np.array(L))
    return sorted(out, key=lambda l: -len(l))
def smooth_edge(v, t, it=6):
    for l in boundary(t):
        for _ in range(it): v[l] = .5 * v[l] + .25 * (v[np.roll(l, 1)] + v[np.roll(l, -1)])
    return v
