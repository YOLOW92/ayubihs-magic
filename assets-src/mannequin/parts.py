"""拼一个人偶要用的部件：按立裁坐标裁开、插接口、底座、衣服细部（贴片、扣子、领子、包边）、手、脚。
"面片组" S = dict(X 立裁坐标, v 摆好的坐标, n, uv, z, t)，比 mesh 多一个 X，裁开时按 X 裁，两边共用裁线上的点，合起来没有缝。"""
import numpy as np, trimesh
from trimesh.ray.ray_pyembree import RayMeshIntersector
from fig2 import *; from mesh import *; from garment import boundary, tubef
from recipes import ZONE
KEYS = ('X', 'v', 'n', 'uv', 'z')
def S(X, v, t, zone, uv=None, n=None): m = mk(v, t, zone, uv, n); m['X'] = np.asarray(X, float); return m
def scat(L):
    L = [m for m in L if m is not None and len(m['t'])]; k = 0; T = []
    for m in L: T.append(m['t'] + k); k += len(m['v'])
    return dict(t=np.vstack(T), **{a: np.vstack([m[a] for m in L]) for a in KEYS})
def ssub(m, k): t = m['t'][k]; u, i = np.unique(t, return_inverse=True); return dict(t=i.reshape(-1, 3), **{a: m[a][u] for a in KEYS})
def split(m, f):
    """按 f(逐点) = 0 裁开，返回 (f>0 的一半, f<0 的一半)。裁线上补点，两半共用同一批坐标"""
    f = np.where(np.abs(f) < 1e-6, 1e-6, f); t = m['t']; s = f[t] > 0; c = s.sum(1); A = np.hstack([m[a] for a in KEYS]); w = np.cumsum([0] + [m[a].shape[1] for a in KEYS]); pos, neg = [t[c == 3]], [t[c == 0]]; new = []; base = len(A); cache = {}
    k = (c == 1) | (c == 2)
    for tri, sg, n in zip(t[k], s[k], c[k]):
        i = int(np.argmax(sg if n == 1 else ~sg)); a, b, d = tri[i], tri[(i + 1) % 3], tri[(i + 2) % 3]
        def mid(p, q):
            key = (min(p, q), max(p, q))
            if key not in cache: p, q = key; u = f[p] / (f[p] - f[q]); r = A[p] * (1 - u) + A[q] * u; r[w[4]] = A[p][w[4]]; cache[key] = base + len(new); new.append(r)
            return cache[key]
        e, g = mid(a, b), mid(a, d); one, two = (pos, neg) if n == 1 else (neg, pos); one.append(np.array([[a, e, g]])); two.append(np.array([[e, b, d], [e, d, g]]))
    A = np.vstack([A] + ([np.array(new)] if new else [])); o = []
    for T in (np.vstack(pos), np.vstack(neg)): u, i = np.unique(T, return_inverse=True); q = dict(t=i.reshape(-1, 3), **{a: A[u, w[j]:w[j + 1]] for j, a in enumerate(KEYS)}); q['n'] = norm(q['n']); o.append(q)
    return o
def tomesh(m): return {k: m[k] for k in ('v', 't', 'n', 'uv', 'z')}

class Kit:
    """一副摆好姿势的身体，加上接缝定义"""
    def __init__(s, F, form):
        s.F, s.G = F, form; P = F.P0; J = lambda n: P[IDX[n]]; s.J = J; s.up = F.fg['up']; s.o = 'R' if s.up == 'L' else 'L'; s.sex = F.b.sex; hp = J('hips')[1]; s.hp = hp; s.rm = RayMeshIntersector(trimesh.Trimesh(F.rest, F.t, process=False)); s.lift = 0.
        s.neckp = J('neck') * [0, 1, 1] + [0, .012 if s.sex == 'f' else -.006, 0]; s.neckn = norm(np.array([0, 1, .32])); s.waist = hp + (.085 if s.sex == 'm' else .11); s.Yend = F.Y[-1].astype(float); s.Nend = F.N[-1]
    def posed(s, X, bones=None):
        """立裁坐标 → 目标姿势。bones 给了就刚性跟那根骨头"""
        X = np.asarray(X, float)
        if bones is None: return s.F.bind(X).end()
        i = IDX[bones]; M = s.F.R1[i] @ s.F.R0[i].T; return (X - s.F.P0[i]) @ M.T + s.F.P1[i]
    def f_neck(s, X): return (X - s.neckp) @ s.neckn
    def f_arm(s, X, c):
        sx = 1 if c == 'L' else -1; a = s.J('uparm' + c); n = norm(np.array([sx * .95, -.32, 0])); pl = (X - a - n * .006) @ n; ax = [a, s.J('loarm' + c), s.J('hand' + c), s.J('hand' + c) + norm(s.J('hand' + c) - s.J('loarm' + c)) * .25]; d = tubef(X, ax, [.05, .045, .035, .05])[0]; tor = s.G.at(s.G.body, X); far = np.where(np.abs(X[:, 0]) > .42, 9., tor); return np.minimum(pl, (far - d) + .02 * 0)
    def f_leg(s, X, c):
        """可拆的那条腿：裤裆到胯外侧的斜线以下、中线这一侧"""
        sx = 1 if c == 'L' else -1; q = np.array([0, s.hp - .115, 0]); n = norm(np.array([sx * .62, -1., 0])); return np.minimum((X - q) @ n, X[:, 0] * sx)
    def body(s, f, zone, k=None):
        """身体上 f>0 的一块"""
        F = s.F; m = S(F.rest, s.Yend, F.t, zone, n=s.Nend); m['uv'] = np.stack([F.rest[:, 0] + .8, F.rest[:, 1]], 1); return split(m, f(F.rest))[0]
    def cap(s, p, n, bone, rmax, r0=.004, seg=14, depth=.03, plate=.020, zone='paint'):
        """插接口：从 p 处按法线 n 切身体，封口、往里一小截筒、圆形金属插座"""
        n = norm(np.asarray(n, float)); u = norm(np.cross(n, [0, .2, 1.])); w = np.cross(n, u); a = np.arange(seg) / seg * 2 * np.pi; d = np.cos(a)[:, None] * u + np.sin(a)[:, None] * w; loc, ri, _ = s.rm.intersects_location(np.tile(p, (seg, 1)), d, multiple_hits=False); r = np.full(seg, rmax); r[ri] = np.minimum(np.linalg.norm(loc - p, axis=1), rmax); r = np.maximum(r - r0, .012); ring = p + d * r[:, None]; back = ring - n * depth; T = []
        q = np.r_[[p], ring]; t = np.array([[0, i + 1, (i + 1) % seg + 1] for i in range(seg)]); g = np.cross(q[t[0, 1]] - q[0], q[t[0, 2]] - q[0]); t = t if g @ n > 0 else t[:, ::-1]; o = [S(q, q, t, zone, uv=np.c_[(q - p) @ u, (q - p) @ w] + .1, n=np.tile(n, (seg + 1, 1)))]
        X = np.r_[ring, back]; i = np.arange(seg); j = (i + 1) % seg; t = np.r_[np.c_[i, i + seg, j], np.c_[j, i + seg, j + seg]]; nn = np.r_[d, d]; g = np.cross(X[t[0, 1]] - X[t[0, 0]], X[t[0, 2]] - X[t[0, 0]]); t = t if g @ d[0] > 0 else t[:, ::-1]; o.append(S(X, X, t, zone, n=nn))
        if plate:
            for rr, h, z in ((plate, .003, 'metal'), (plate * .38, .012, 'metal')): m = tube([p - n * .001, p + n * h], rr, 10 if h < .01 else 7, z, cap=False); m = cat([m, disk(p + n * h, n, rr, 10 if h < .01 else 7, z)]); m['X'] = m['v'].copy(); o.append(m)
        m = scat(o); Rm = s.F.R1[IDX[bone]] @ s.F.R0[IDX[bone]].T; m['v'] = s.posed(m['X'], bone); m['n'] = m['n'] @ Rm.T; return tomesh(m)

class Gar:
    """一件解算完的衣服，外加细部的贴法"""
    def __init__(s, g, x, zone, period=None):
        s.g, s.X, s.t, s.x = g, g['X'], g['t'], x; s.n = vnormals(x, s.t); s.nX = vnormals(s.X, s.t); s.zone = zone; s.rm = RayMeshIntersector(trimesh.Trimesh(s.X, s.t, process=False)); s.det = []; s.zones = []; s.rim = None; s.lin = []; s.lin1 = []; s.uv = np.zeros((len(s.X), 2))
    def base(s, uv): return S(s.X, s.x, s.t, s.zone, uv, s.n)
    def hit(s, o, d):
        """从 o 沿 d 找版型表面第一个点 → (三角形, 重心坐标, 命中掩码)"""
        o = np.asarray(o, float); d = np.broadcast_to(np.asarray(d, float), o.shape); loc, ri, ti = s.rm.intersects_location(o, d, multiple_hits=False); T = np.zeros(len(o), int); B = np.zeros((len(o), 3)); ok = np.zeros(len(o), bool); ok[ri] = True; T[ri] = ti
        a, b, c = s.X[s.t[ti, 0]], s.X[s.t[ti, 1]], s.X[s.t[ti, 2]]; e0, e1, w = b - a, c - a, loc - a; d00, d01, d11, d20, d21 = [(p * q).sum(1) for p, q in ((e0, e0), (e0, e1), (e1, e1), (w, e0), (w, e1))]; dn = d00 * d11 - d01 ** 2; v = (d11 * d20 - d01 * d21) / dn; u = (d00 * d21 - d01 * d20) / dn; B[ri] = np.stack([1 - v - u, v, u], 1); return T, B, ok
    def ev(s, T, B): i = s.t[T]; g = lambda a: (a[i] * B[..., None]).sum(1); return g(s.X), g(s.x), norm(g(s.n))
    def front(s, xy, side=1):
        xy = np.asarray(xy, float); o = np.c_[xy, np.full(len(xy), .6 * side)]; T, B, ok = s.hit(o, [0, 0, -side]); ok &= (s.X[s.t[T]] * B[..., None]).sum(1)[:, 2] * side > -.03
        j = np.where(~ok)[0]
        if len(j):                                          # 落空的点（敞开处）贴到最近的布
            if not hasattr(s, '_kd'): s._kd = {}
            if side not in s._kd: v = np.where(s.nX[:, 2] * side > .15)[0]; tv = np.zeros(len(s.X), int); cv = np.zeros(len(s.X), int); [(tv.__setitem__(s.t[:, a], np.arange(len(s.t))), cv.__setitem__(s.t[:, a], a)) for a in range(3)]; s._kd[side] = (KD(s.X[v][:, :2]), v, tv, cv)
            kd, v, tv, cv = s._kd[side]; i = v[kd.query(xy[j])[1]]; T[j] = tv[i]; B[j] = np.eye(3)[cv[i]]; ok[j] = True
        return T, B, ok
    def patch(s, poly, side=1, off=.001, th=.003, zone=None, step=.016, lift=None, grid=.022, uvs=1.):
        """正面（side=1）或背面投影多边形贴片：贴着布面、有厚度、边上有侧壁。lift(xy)：额外翘起"""
        from scipy.spatial import Delaunay; P = np.asarray(poly, float); b = []
        for i in range(len(P)): a, c = P[i], P[(i + 1) % len(P)]; m = max(1, int(round(np.linalg.norm(c - a) / step))); b += [a + (c - a) * k / m for k in range(m)]
        b = np.array(b); import cv2; lo, hi = b.min(0), b.max(0); g = np.stack(np.meshgrid(np.arange(lo[0] + grid / 2, hi[0], grid), np.arange(lo[1] + grid / 2, hi[1], grid)), -1).reshape(-1, 2); ct = (b * 1e4).astype(np.float32).reshape(-1, 1, 2); g = np.array([q for q in g if cv2.pointPolygonTest(ct, (float(q[0] * 1e4), float(q[1] * 1e4)), True) > grid * 4.5e3]).reshape(-1, 2); q = np.vstack([b, g]); T = Delaunay(q).simplices; c = q[T].mean(1); T = T[[cv2.pointPolygonTest(ct, (float(p[0] * 1e4), float(p[1] * 1e4)), False) > 0 for p in c]]; a2 = np.cross(np.c_[q[T[:, 1]] - q[T[:, 0]], np.zeros(len(T))], np.c_[q[T[:, 2]] - q[T[:, 0]], np.zeros(len(T))])[:, 2]; T = T[np.abs(a2) > 1e-9]; a2 = a2[np.abs(a2) > 1e-9]; T[a2 * side < 0] = T[a2 * side < 0][:, ::-1]
        ti, B, ok = s.front(q, side); X, x, n = s.ev(ti, B); h = off + (lift(q) if lift is not None else 0) + th; h = np.broadcast_to(h, len(q))[:, None]; top = x + n * h; m = S(X, top, T, zone or s.zone, q * uvs - (q * uvs).min(0) + .05); m['n'] = norm(vnormals(top, T) * .7 + n * .3); nb = len(b); i = np.arange(nb); j = (i + 1) % nb; low = x[:nb] - n[:nb] * .003 + 0 * (n[:nb] * (h[:nb] - th - .002)).clip(-1, 1) * 1.; V = np.r_[top[:nb], low]; t = np.r_[np.c_[i, i + nb, j], np.c_[j, i + nb, j + nb]]; cen = top.mean(0); gg = np.cross(V[t[:nb, 1]] - V[t[:nb, 0]], V[t[:nb, 2]] - V[t[:nb, 0]]); out = (gg * (V[t[:nb]].mean(1) - cen)).sum(); t = t if out > 0 else t[:, ::-1]; r = S(np.r_[X[:nb], X[:nb]], V, t, zone or s.zone, np.r_[m['uv'][:nb], m['uv'][:nb] + th]); r['z'][nb:, 1] = .6; o = scat([m, r]); o['sn'] = np.vstack([n, n[:nb], n[:nb]]); o['h'] = np.r_[h[:, 0], h[:nb, 0], h[:nb, 0] - th - .003]; s.det.append(o); return o
    def button(s, x, y, side=1, r=.0075, zone='trim', off=.004, seg=8):
        ti, B, ok = s.front([[x, y]], side); X, p, n = s.ev(ti, B)
        if not ok[0]: return
        m = cat([tube([p[0] + n[0] * (off - .003), p[0] + n[0] * (off + .0022)], r, seg, zone, cap=False), disk(p[0] + n[0] * (off + .0022), n[0], r, seg, zone)]); m['X'] = np.tile(X, (len(m['v']), 1)); m['sn'] = np.tile(n, (len(m['v']), 1)); m['h'] = (m['v'] - p[0]) @ n[0]; s.det.append(m)
    def band(s, y0, y1, off=.003, th=.004, zone='trim', seg=40, tilt=0., arm=None, K=None, gap=None):
        """绕一圈的带子（腰带、袖襻、罗纹）：贴着布面"""
        ph = np.arange(seg) / seg * 2 * np.pi
        if arm is None: o = np.zeros((seg, 3)); o[:, 2] = .0; d = np.c_[np.sin(ph), 0 * ph, np.cos(ph)]; rows = [np.c_[o[:, 0], np.full(seg, y), o[:, 2]] for y in (y0, y1)]; dirs = d
        else: a, b = arm; ax = norm(b - a); u = norm(np.cross(ax, [0, 0, 1.])); w = np.cross(ax, u); dirs = np.cos(ph)[:, None] * u + np.sin(ph)[:, None] * w; rows = [np.tile(a + ax * q, (seg, 1)) for q in (y0, y1)]
        P, N, X, OK = [], [], [], []
        for o in rows: T, B, ok = s.hit(o, dirs); x_, p_, n_ = s.ev(T, B); P.append(p_); N.append(n_); X.append(x_); OK.append(ok)
        ok = OK[0] & OK[1]; i = np.arange(seg); j = (i + 1) % seg; k = ok[i] & ok[j]; i, j = i[k], j[k]; V = np.r_[P[0] - N[0] * .002, P[0] + N[0] * (off + th), P[1] + N[1] * (off + th), P[1] - N[1] * .002]; NN = np.r_[N[0] * .3, N[0], N[1], N[1] * .3]; up = norm((P[1] - P[0])); NN[:seg] -= up; NN[3 * seg:] += up; T = np.vstack([np.r_[np.c_[i + a * seg, j + a * seg, i + (a + 1) * seg], np.c_[j + a * seg, j + (a + 1) * seg, i + (a + 1) * seg]] for a in range(3)]); g = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); q = slice(2 * len(i), 4 * len(i))
        if (g[q] * NN[T[q, 0]]).sum() < 0: T = T[:, ::-1]
        ww = abs(y1 - y0); m = S(np.r_[X[0], X[0], X[1], X[1]], V, T, zone, np.c_[np.tile(ph * .16, 4) + .1, np.repeat([0, .004, .004 + ww, .008 + ww], seg) + .1], norm(NN)); s.det.append(m)
    def level(s, n, rim=True):
        """整件先减面（带着版型坐标），再从减完的边界长出折边和里子，最后才按件裁开，所以各级都不露缝"""
        b = simpS(s.base(s.uv), n)
        # 肩头、后背上沿朝天的面，绕身体的贴图坐标会把织纹拉成条：改成俯视投影，拆点
        A_, B_, C_ = (b['X'][b['t'][:, q]] for q in range(3)); fn = norm(np.cross(B_ - A_, C_ - A_)); up_ = np.abs(fn[:, 1]) > .62
        if up_.any(): q = b['t'][up_].ravel(); n0 = len(b['v']); b = dict(b, **{a: np.vstack([b[a], b[a][q]]) for a in KEYS}); b['uv'][n0:] = np.c_[b['X'][q][:, 0] + .9, b['X'][q][:, 2] + 1.2]; t_ = b['t'].copy(); t_[up_] = n0 + np.arange(len(q)).reshape(-1, 3); b['t'] = t_
        for f, zn in s.zones:
            a, c = split(b, f(b['X'])); a['z'][:, 0] = ZONE[zn]; b = scat([a, c])
        o = [b]; s.last = b
        if rim and s.rim: o += rimS(b, **s.rim)
        for f, off in (s.lin if rim else s.lin1):
            kq = (f(b['X'])[b['t']] > 0).any(1)
            if not kq.any(): continue
            q = ssub(b, kq); o.append(dict(q, v=q['v'] - q['n'] * off, n=-q['n'], t=q['t'][:, ::-1], z=q['z'] * [1, .45, 1]))
        return scat(o)
def simpS(m, n):
    """减面。减得太狠整只袖子会塌掉，所以量一遍面积，丢多了就放宽"""
    if len(m['t']) <= n: return m
    import fast_simplification as fs
    ar = lambda v, t: np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1).sum(); A0 = ar(m['v'], m['t']); w = weldt(m)
    for tryn in range(7):
        v, t = m['v'].astype(np.float32), w.astype(np.int32); cur = len(t)
        for a in (2, 3, 4, 5, 6, 7, 8, 9):
            v, t = fs.simplify(v, t, target_count=int(min(max(n, cur * .35), cur - 1)), agg=a); cur = len(t)
            if cur <= n * 1.05: break
        if len(t) and ar(v, t) > .86 * A0: break
        n = n * 1.35
    v = np.asarray(v, float); t = np.asarray(t, int); d, i = KD(m['v']).query(v, k=6); fn = vnormals(v, t); c = d + .02 * (1 - (m['n'][i] * fn[:, None]).sum(2)); j = i[np.arange(len(v)), c.argmin(1)]; nn = m['n'][j].copy(); bad = (nn * fn).sum(1) < .25; nn[bad] = fn[bad]; o = dict(v=v, t=t, n=nn, X=m['X'][j] + 0, uv=m['uv'][j].copy(), z=m['z'][j].copy()); return uvS(o)
def uvS(m, jump=.20):
    """贴图接缝：同一三角形里跳太远的角拆点挪近"""
    u = m['uv'][m['t']]; k = np.where((np.ptp(u, axis=1) > jump + np.linalg.norm(np.ptp(m['v'][m['t']], axis=1), axis=1)[:, None] * 1.5).any(1))[0]
    if not len(k): return m
    q = m['t'][k].ravel(); med = np.median(u[k], axis=1); nu = u[k].reshape(-1, 2).copy(); M = np.repeat(med, 3, 0); far = np.abs(nu - M).max(1) > jump; nu[far] = M[far]; b = len(m['v']); o = {a: np.vstack([m[a], m[a][q]]) for a in KEYS}; o['uv'][b:] = nu; t = m['t'].copy(); t[k] = b + np.arange(len(q)).reshape(-1, 3); o['t'] = t; return o
def rimS(m, th=.003, depth=.022, where=None, skip=None):
    out = []; w = weldt(m); cen = np.zeros_like(m['v']); cnt = np.zeros(len(cen)); c_ = m['v'][w].mean(1); [np.add.at(cen, w[:, a], c_) for a in range(3)]; [np.add.at(cnt, w[:, a], 1) for a in range(3)]; cen /= np.maximum(cnt, 1)[:, None]
    for l in boundary(w):
        X = m['X'][l]
        if len(l) < 6 or (where is not None and not where(X)): continue
        k = len(l); p, n = m['v'][l], m['n'][l]; mid = cen[l]
        for _ in range(3): n = norm(n + .5 * (np.roll(n, 1, 0) + np.roll(n, -1, 0)))
        tg = norm(np.roll(p, -1, 0) - np.roll(p, 1, 0)); inn = norm(np.cross(n, tg)); inn = inn * np.where((inn * (mid - p)).sum(1, keepdims=True) < 0, -1, 1)
        for _ in range(3): inn = norm(inn + .5 * (np.roll(inn, 1, 0) + np.roll(inn, -1, 0)))
        inn = norm(inn - (inn * n).sum(1, keepdims=True) * n); V = np.r_[p, p - n * th, p - n * (th + .0045) + inn * min(depth, .009)]; i = np.arange(k); j = (i + 1) % k; T = []
        for a in (0, 1): T += [np.c_[i + a * k, j + a * k, i + (a + 1) * k], np.c_[j + a * k, j + (a + 1) * k, i + (a + 1) * k]]
        T = np.vstack(T); g = np.cross(V[T[:k, 1]] - V[T[:k, 0]], V[T[:k, 2]] - V[T[:k, 0]])
        if (g * inn).sum() > 0: T = T[:, ::-1]
        if skip is not None: bad = skip(X)[np.arange(k)]; T = T[~(bad[T % k].any(1))]
        N = np.r_[norm(n - inn * .6), norm(-n * .6 - inn), -n]; z = np.tile(m['z'][l[0]], (3 * k, 1)); z[:k, 1] = .9; z[k:, 1] = .6; z[2 * k:, 1] = .35; s_ = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; out.append(dict(X=np.r_[X, X, X], v=V, n=N, uv=np.c_[np.tile(s_, 3) % 1.5 + .1, np.repeat([0, th, depth], k) + .1], z=z, t=T))
    return out
def weldt(m): _, i, r = np.unique(np.round(m['v'] / 1e-5).astype(np.int64), axis=0, return_index=True, return_inverse=True); t = i[r.ravel()[m['t']]]; return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
def weldS(m): return m
def collar(K, base, prof, phi, zone, seg=26, bone=None, th=.003, close=False, under=True, noise=None):
    """领子：base(phi)->立裁坐标的底圈点；prof(phi)->一串 (离开脖子轴多远, 高度) 相对底圈；沿 phi 放样，有厚度"""
    ph = np.linspace(phi[0], phi[1], seg) if not close else np.arange(seg) / seg * 360; b = np.array([base(p) for p in ph]); c = np.array([0, 0, K.J('neck')[2]]); o = b - c; o[:, 1] = 0; o = norm(o); P = [np.array(prof(p), float) for p in ph]; m = len(P[0]); X = np.array([[b[i] + o[i] * q[0] + np.array([0, q[1], 0]) for q in P[i]] for i in range(seg)])
    if noise is not None: X += noise(X)
    X = X.reshape(-1, 3); i, j = np.mgrid[0:seg - (0 if close else 1), 0:m - 1]; q = lambda a, d: (a % seg) * m + d; T = np.vstack([np.stack([q(i, j), q(i + 1, j), q(i, j + 1)], -1).reshape(-1, 3), np.stack([q(i, j + 1), q(i + 1, j), q(i + 1, j + 1)], -1).reshape(-1, 3)])
    n = vnormals(X, T); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(X[(seg // 2) * m:(seg // 2) * m + m], axis=0), axis=1))]; uv = np.c_[np.repeat(ph / 57.3 * .07, m), np.tile(s, seg)] + .4
    # 朝外的一面：放样末段（翻下来的领面）法线该朝外
    e = X.reshape(seg, m, 3); mid = n.reshape(seg, m, 3)[seg // 2, -2]; 
    if mid @ o[seg // 2] < 0: T = T[:, ::-1]; n = -n
    A = S(X, X, T, zone, uv, n); L = [A]
    if under: L.append(dict(A, t=T[:, ::-1], v=A['v'], X=X - n * th, n=-n, z=A['z'] * [1, .7, 1]))
    # 自由边的侧壁
    def wall(ids, cl=False):
        ids = np.asarray(ids); k = len(ids); V = np.r_[X[ids], X[ids] - n[ids] * th]; i = np.arange(k if cl else k - 1); j = (i + 1) % k; t = np.r_[np.c_[i, j, i + k], np.c_[j, j + k, i + k]]; g = np.cross(V[t[:, 1]] - V[t[:, 0]], V[t[:, 2]] - V[t[:, 0]]); ce = X.reshape(seg, m, 3).mean(1)[np.clip(ids[t[:len(i), 0]] // m, 0, seg - 1)]; 
        if (g[:len(i)] * (V[t[:len(i), 0]] - ce)).sum() < 0: t = t[:, ::-1]
        w = S(V, V, t, zone, np.r_[uv[ids], uv[ids]]); L.append(w)
    if under:
        wall(np.arange(seg) * m + m - 1, close)
        if not close: wall(np.arange(m)); wall((seg - 1) * m + np.arange(m))
    o_ = scat(L); o_['v'] = K.posed(o_['X'], bone); 
    M = o_['v']; o_['n'] = np.vstack([vnormals(M[a:b_], q_['t']) for q_, a, b_ in ((q_, sum(len(z['v']) for z in L[:w]), sum(len(z['v']) for z in L[:w + 1])) for w, q_ in enumerate(L))]); return o_
def neck_ring(K, y_back, y_front, gap, mesh=None):
    """绕脖子一圈的底线：后高前低，离身体（或给定网格）gap"""
    rm = mesh or K.rm; z0 = K.J('neck')[2]
    def f(ph):
        a = np.radians(ph); y = y_front + (y_back - y_front) * (1 - np.cos(a)) / 2; d = np.array([np.sin(a), 0, np.cos(a)]); o = np.array([0, y, z0]); loc, ri, _ = rm.intersects_location(o[None] , d[None], multiple_hits=False); r = np.linalg.norm(loc[0] - o) if len(ri) else .06; return o + d * (min(r, .11) + gap)
    c = {p: f(p) for p in range(-180, 181, 4)}; ks = np.array(sorted(c)); A = np.array([c[k] for k in ks]); from scipy.ndimage import gaussian_filter1d as g1; A = g1(A, 2, axis=0, mode='wrap')
    return lambda ph: np.array([np.interp((ph + 180) % 360 - 180, ks, A[:, i]) for i in range(3)])
def hand(K, s, nsub=0):
    """手：从手腕往里 5 厘米起；指甲、皱褶抹平；手腕接缝"""
    F = K.F; w = K.J('hand' + s); d = norm(w - K.J('loarm' + s)); m = K.body(lambda X: np.minimum((X - w) @ d + .125, X[:, 0] * (1 if s == 'L' else -1) - .30), 'paint'); m['v'] = lap(m['v'], m['t'], 3, .4); m['n'] = vnormals(m['v'], m['t']); q = (m['X'] - w) @ d; m['z'][:, 2] = np.clip(1 - np.abs(q + .012) / .03, 0, 1); m['z'][:, 2] *= m['z'][:, 2] > .5; return m
def shoe_lbs(v0, s, sex, J, G0, P, R, n=None):
    """鞋底点跟脚走（只要位置），关节用底模原姿势"""
    sg = 1 if s == 'L' else -1; a, to = J[IDX['foot' + s]], J[IDX['toe' + s]]; B = arc(np.array([0, -1., 0]), a - J[IDX['calf' + s]]); dr = to - a; yaw = np.arctan2(dr[0], dr[2]) * .75; Q = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]]); loc = v0 * [sg, 1, 1]; X = loc @ Q.T + [a[0], 0, a[2] - .006]; zt = .150 if sex == 'm' else .132; w = np.clip((loc[:, 2] - zt + .035) / .07, 0, 1); w = (w * w * (3 - 2 * w))[:, None]; o = 0
    N = 0 if n is None else (n * [sg, 1, 1]) @ Q.T; no = 0
    for bn, k in (('foot', 1 - w), ('toe', w)): i = IDX[bn + s]; M = R[i] @ G0[i].T; o = o + k * ((X - J[i]) @ M.T + P[i]); no = no + (k * (N @ M.T) if n is not None else 0)
    return o if n is None else (o, norm(no))
def shoe(K, kind, s, lib):
    m = lib[kind, K.sex]; sg = 1 if s == 'L' else -1; a = K.J('foot' + s); dr = K.J('toe' + s) - a; yaw = np.arctan2(dr[0], dr[2]) * .75; R = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]]); loc = m['v'] * [sg, 1, 1]; X = loc @ R.T + [a[0], 0, a[2] - .006]; n = (m['n'] * [sg, 1, 1]) @ R.T; F = K.F; zt = .150 if K.sex == 'm' else .132; w = np.clip((loc[:, 2] - zt + .035) / .07, 0, 1); w = w * w * (3 - 2 * w); A, B = [F.R1[IDX[b + s]] @ F.R0[IDX[b + s]].T for b in ('foot', 'toe')]; pa = (X - F.P0[IDX['foot' + s]]) @ A.T + F.P1[IDX['foot' + s]]; J0 = F.P0[IDX['toe' + s]]; pb = (X - J0) @ B.T + F.P1[IDX['toe' + s]]; v = pa * (1 - w[:, None]) + pb * w[:, None]; v, n = shoe_lbs(m['v'], s, K.sex, F.b.J, F.b.G0, F.P1, F.R1, m['n']); return dict(X=X, v=v, n=n, uv=m['uv'], z=m['z'].copy(), t=m['t'] if sg > 0 else m['t'][:, ::-1])
def base_plate(K, seg=40, rods=6, style='disc', lod=0):
    """圆盘（倒角、贴地）加插进小腿肚的支撑杆"""
    P = K.F.P1; s = K.up; a, k = P[IDX['foot' + s]] + [0, K.lift, 0], P[IDX['calf' + s]] + [0, K.lift, 0]; h = .27; q = a + (k - a) * (h - a[1]) / (k[1] - a[1]); r, b = .18, .0015; prof = [(0, .008), (r - b, .008), (r, .008 - b), (r, 0)]; an = np.arange(seg) / seg * 2 * np.pi; C = np.c_[np.cos(an), 0 * an, np.sin(an)]
    if style == 'square': C = C / np.maximum(np.abs(C[:, [0]]), np.abs(C[:, [2]])).clip(.05) * .16 / .18; C = C * np.minimum(1, 1)
    L = [mk(np.r_[[[0, .008, 0]], C * (r - b) + [0, .008, 0]], [[0, (i + 1) % seg + 1, i + 1] for i in range(seg)], 'metal', np.r_[[[.2, .2]], C[:, [0, 2]] * r + .2], np.tile([0, 1., 0], (seg + 1, 1)))]
    for (r0, y0), (r1, y1) in ((prof[1], prof[2]), (prof[2], prof[3])):
        V = np.r_[C * r0 + [0, y0, 0], C * r1 + [0, y1, 0]]; i = np.arange(seg); j = (i + 1) % seg; t = np.r_[np.c_[i, j, i + seg], np.c_[j, j + seg, i + seg]]; nn = C + ([0, .8, 0] if y0 == .008 else 0); g = np.cross(V[t[0, 1]] - V[t[0, 0]], V[t[0, 2]] - V[t[0, 0]]); t = t if g @ nn[0] > 0 else t[:, ::-1]
        if lod < 2: L.append(mk(V, t, 'metal', n=np.r_[norm(nn), norm(nn)]))
    foot = np.array([q[0], .008, q[2] - .075]); l = np.hypot(foot[0], foot[2]); foot[[0, 2]] *= min(1, .15 / l); e = q + [0, 0, -.012]; bend = foot + [0, h * .72, 0]
    if lod == 0: L += [tube([foot, [foot[0], .02, foot[2]]], .011, 10, 'metal'), tube([foot, bend, bend * .35 + e * .65 + [0, .004, 0], e], .005, rods, 'metal', cap=False)]
    elif lod == 1: L.append(tube([foot, bend, e], .005, 3, 'metal', cap=False))
    return cat(L), foot
