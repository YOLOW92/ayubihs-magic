"""一块碎块的断口重做。输入现成 GLB 里的碎块，输出三层：
  芯  断面和保护层剥掉以后露出来的混凝土（距离场挖出来再减面，处处闭合）
  皮  原来的外表面照原样留着（材质、贴图坐标、颜色一点不动），只在断边啃掉参差的一圈；瓷砖按整块砖缝掉
  筋  按构件种类配筋，露在外面和伸出断口的那几段才画，根部埋进去 8 厘米以上
碰撞盒、质量、块数都不在这里，一个不改。"""
import math
import numpy as np, shapely, shapely.affinity
from shapely.geometry import Polygon, MultiPolygon, box as sbox
from shapely.ops import unary_union
from skimage import measure
from fast_simplification import simplify
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from field import near, wind, inset, vnoise, chips, h3

REBAR, BROKEN, ROUGH = 12, 2, 1
TILE = {3: (12, 24, 0.), 4: (12, 24, .5), 5: (5, 18, .5)}  # 每 1.2 米横竖几块砖、错缝（和 build_mats.py 的 tiles 一致）
SOFT = {7, 22, 24, 6, 17, 23}  # 抹灰、墙纸、天花、砖、防水层、地面：面层比混凝土退得多一点
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)
def tnorm(T): return np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])

def comps(P):
    """按顶点位置焊起来的连通块编号（每个三角形一个）"""
    K = np.round(P.reshape(-1, 3), 4); _, inv = np.unique(K, axis=0, return_inverse=True); inv = inv.reshape(-1, 3); n = inv.max() + 1; a = np.r_[inv[:, 0], inv[:, 1]]; b = np.r_[inv[:, 1], inv[:, 2]]; _, lab = connected_components(coo_matrix((np.ones(len(a)), (a, b)), (n, n)), False); return lab[inv[:, 0]]

class Mesh:
    """收三角形：位置、法线、贴图坐标、层、种子、颜色"""
    def __init__(s): s.t = []
    def add(s, P, N, U, lay, seed, C):
        """U 是 n×3 的整数时是每个角的投影轴 1..3（贴图坐标由读取的那头按位置算，不占下载；断面在着色器里另按小面投影，这里跨轴拉花没关系）"""
        n = len(P)
        if n: U = np.asarray(U); own = U.ndim == 2; ax = U if own else np.zeros((n, 3), int); s.t.append((np.asarray(P, float), np.asarray(N, float), np.zeros((n, 3, 2)) if own else U.astype(float), np.broadcast_to(lay, n).astype(int).copy(), np.broadcast_to(seed, n).astype(float).copy(), np.asarray(C, float), ax.astype(int)))
    def out(s):
        P, N, U = (np.concatenate([t[k] for t in s.t]).reshape(-1, w) for k, w in ((0, 3), (1, 3), (2, 2))); L, S = (np.repeat(np.concatenate([t[k] for t in s.t]), 3) for k in (3, 4)); X = np.concatenate([t[6] for t in s.t]).reshape(-1); C = np.concatenate([t[5] for t in s.t]).reshape(-1, 4)
        C = np.c_[np.round(C[:, 0] * 24) / 24, np.round(C[:, 1] * 12) / 12, C[:, 2:]] * (X > 0)[:, None] + C * (X == 0)[:, None]; K = np.round(np.c_[P * 4e3, N * 24, U * 2e3, L, S * 250, C * 255, X]).astype(np.int64); _, idx, inv = np.unique(K, axis=0, return_index=True, return_inverse=True); I = inv.reshape(-1, 3); I = I[(I[:, 0] != I[:, 1]) & (I[:, 1] != I[:, 2]) & (I[:, 0] != I[:, 2])]; return dict(P=P[idx], N=N[idx], U=U[idx], L=L[idx], S=S[idx], C=C[idx], X=X[idx], I=I)

def weld(V, f, e):
    """挨得太近的顶点并成一个：细长的碎片会把减面卡住"""
    from scipy.spatial import cKDTree
    q = cKDTree(V).query_pairs(e, output_type='ndarray')
    if not len(q): return V, f
    _, lab = connected_components(coo_matrix((np.ones(len(q)), (q[:, 0], q[:, 1])), (len(V),) * 2), False); n = lab.max() + 1; W = np.stack([np.bincount(lab, V[:, k], n) for k in range(3)], 1) / np.bincount(lab, minlength=n)[:, None]; f = lab[f]; f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]; return W.astype(np.float32), f.astype(np.int32)

def axis_of(N):
    """每个角按法线的主轴投影"""
    a = np.abs(N); return np.where(a[..., 1] >= np.maximum(a[..., 0], a[..., 2]), 2, np.where(a[..., 2] >= a[..., 0], 3, 1))
def axuv(P, X):
    """和 load.ts 里算的一样：1 投 x（取 z、y），2 投 y（取 x、z），3 投 z（取 x、y）"""
    return np.stack([np.where(X == 1, P[:, 2], P[:, 0]), np.where(X == 2, P[:, 2], P[:, 1])], 1)
def soften(P, deg=34):
    """法线：夹角小于 deg 的面之间抹平，大于的留棱"""
    n = tnorm(P); fn = unit(n); K = np.round(P.reshape(-1, 3), 5); _, inv = np.unique(K, axis=0, return_inverse=True); inv = inv.reshape(-1); f = np.repeat(np.arange(len(P)), 3); o = np.argsort(inv, kind='stable'); st = np.r_[0, np.flatnonzero(np.diff(inv[o])) + 1, len(o)]; R = np.empty((len(o), 3)); c = math.cos(math.radians(deg))
    for a, b in zip(st[:-1], st[1:]): q = o[a:b]; m = fn[f[q]]; g = (m @ m.T) > c; R[q] = g @ n[f[q]]
    return unit(R).reshape(-1, 3, 3)

def bars_of(kind, half, off, mid):
    """配筋：原型坐标里的线段 (起点, 终点, 半径, 主次)。half 原型半边长；mid 混凝土芯的中心，off 各轴混凝土半厚"""
    B = []; ax = np.argsort(off); t, a, b = ax; L = lambda **k: np.array([k.get('xyz'[i], mid[i]) for i in range(3)])
    def seg(p, q, r, m): B.append((np.array(p, float), np.array(q, float), r, m))
    if kind in ('slab', 'wall', 'core', 'stair') and off[t] < .2:
        lay = [off[t] - .031, -off[t] + .031] if off[t] > .068 else [0.]
        for li, y in enumerate(lay):
            for u, v, dy in ((a, b, 0.), (b, a, .012)):
                n = max(1, int(2 * off[u] / .2)); s = mid[u] - off[u] + (2 * off[u] - (n - 1) * .2) / 2
                for i in range(n):
                    p = mid.copy(); p[u] = s + i * .2; p[t] += y - math.copysign(dy, y if y else 1); q = p.copy(); p[v] = mid[v] - off[v]; q[v] = mid[v] + off[v]; seg(p, q, .0065, 1 if li else 0)
    else:  # 梁、柱：主筋沿长轴，箍筋一圈圈
        big = kind == 'column'; r = .0125 if big else .011; e = .045; U, V = off[t] - e, off[a] - e
        n1, n2 = (max(2, round(2 * U / .16) + 1), max(2, round(2 * V / .16) + 1)) if big else ((2, 4) if U > V else (4, 2)); pts = set()
        for i in range(n1):
            for j in range(n2):
                if i in (0, n1 - 1) or j in (0, n2 - 1): pts.add((round(-U + 2 * U * i / (n1 - 1), 4), round(-V + 2 * V * j / (n2 - 1), 4)))
        for u, v in sorted(pts): p = mid.copy(); p[t] += u; p[a] += v; q = p.copy(); p[b] = mid[b] - off[b]; q[b] = mid[b] + off[b]; seg(p, q, r, 0)
        s = .15 if big else .2; k = int(2 * off[b] / s); U += .016; V += .016
        for i in range(k):
            z = mid[b] - off[b] + s * (i + .5); C = []
            for u, v in ((-U, -V), (U, -V), (U, V), (-U, V)): p = mid.copy(); p[t] += u; p[a] += v; p[b] = z; C.append(p)
            for i2 in range(4): seg(C[i2], C[(i2 + 1) % 4], .005, 2)
    return B

def tube(M, path, r, n, r_, seed):
    """弯管，两端不封（一头埋着，一头太细看不见，封一片）"""
    P = np.array(path); T = unit(np.gradient(P, axis=0)); a = unit(np.cross(T[0], [0, 1, .2] if abs(T[0][1]) < .9 else [1, 0, .1])); th = np.arange(n) * 2 * math.pi / n; R, NN = [], []
    for p, t in zip(P, T): a = unit(a - t * (a @ t)); b = np.cross(t, a); d = np.cos(th)[:, None] * a + np.sin(th)[:, None] * b; R.append(p + d * r); NN.append(d)
    Q, N, U = [], [], []; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    for i in range(len(P) - 1):
        for k in range(n):
            q = (k + 1) % n; w = 2 * math.pi * r; A = (R[i][k], R[i][q], R[i + 1][q], R[i + 1][k]); B = (NN[i][k], NN[i][q], NN[i + 1][q], NN[i + 1][k]); V = ((k / n * w, s[i]), ((k + 1) / n * w, s[i]), ((k + 1) / n * w, s[i + 1]), (k / n * w, s[i + 1]))
            for f in ((0, 1, 2), (0, 2, 3)): Q.append([A[j] for j in f]); N.append([B[j] for j in f]); U.append([V[j] for j in f])
    for k in range(1, n - 1): Q.append([R[-1][0], R[-1][k], R[-1][k + 1]]); N.append([T[-1]] * 3); U.append([(0, 0)] * 3)
    Q = np.array(Q); flip = np.einsum('ij,ij->i', tnorm(Q), np.array(N).mean(1)) < 0; Q[flip] = Q[flip][:, ::-1]; N = np.array(N); N[flip] = N[flip][:, ::-1]; U = np.array(U); U[flip] = U[flip][:, ::-1]
    M.add(Q, N, U, REBAR, seed, np.tile([.8, .55, 0, 0], (len(Q), 3, 1)))

class Src:
    """外表面按 (平面, 层, 种子, 贴图映射) 分组"""
    def __init__(s, m, keep):
        P, N, U, C, L, S = (m[k][keep] for k in ('P', 'N', 'U', 'C', 'lay', 'seed')); fn = unit(tnorm(P)); s.g = {}
        for i in range(len(P)):
            n = fn[i]; key = (*np.round(n, 2) + 0., round(float(P[i, 0] @ n), 3), L[i], round(S[i], 3))
            # 同一平面上贴图起点不同的分开（吊顶一块一个原点），不然插值会把格子线扭弯：比的是贴图坐标外推到平面上固定一点的值
            e1, e2 = P[i, 1] - P[i, 0], P[i, 2] - P[i, 0]; A2 = np.linalg.norm(np.cross(e1, e2))
            if A2 > 4e-3: o = n * (P[i, 0] @ n); M_ = np.linalg.pinv(np.stack([e1, e2]), rcond=1e-4) @ np.stack([U[i, 1] - U[i, 0], U[i, 2] - U[i, 0]]); uo = U[i, 0] + (o - P[i, 0]) @ M_; key += (*np.round(uo * 25).astype(int), *np.round(M_ * 4).astype(int).ravel())
            s.g.setdefault(key, []).append(i)
        s.P, s.N, s.U, s.C, s.L, s.S, s.fn = P, N, U, C, L, S, fn

def raster(poly_pts, fn, step):
    """在平面矩形上取样 fn(点)>0 的区域，返回 shapely 区域（平面坐标）"""
    lo, hi = poly_pts.min(0) - 2 * step, poly_pts.max(0) + 2 * step; nx, ny = (np.ceil((hi - lo) / step).astype(int) + 1); X, Y = np.meshgrid(lo[0] + np.arange(nx) * step, lo[1] + np.arange(ny) * step, indexing='ij'); V = fn(np.c_[X.ravel(), Y.ravel()]).reshape(nx, ny); V = np.pad(V, 1, constant_values=-step); R = None
    for c in measure.find_contours(V, 0.):
        if len(c) < 4: continue
        q = Polygon((c - 1) * step + lo).buffer(0)
        if q.area > 2e-4: R = q if R is None else R.symmetric_difference(q)
    return R if R is not None else Polygon()

def redo(m, kind, mat, half, pos, seed, tris=1000, extra=None, bars=None, stick=1., whole=False):
    """m：碎块（Glb.mesh）。返回 (近处网格, 远处网格, 统计)。extra(点) 多退进去多少米，bars 筋数上限、stick 伸出长度倍数：断茬用"""
    eat = lambda p3, do_, cv: inset(p3 + off0, do_, k, seed, cv, 1.) + (extra(p3) if extra else 0.)
    lab = comps(m['P']); capm = m['lay'] == BROKEN; steel = m['lay'] == REBAR; has = np.zeros(lab.max() + 1, bool); has[lab[capm]] = True; ext = np.array([np.ptp(m['P'][lab == c].reshape(-1, 3), axis=0).max() for c in range(lab.max() + 1)]); body = (has[lab] | whole) & ~steel  # whole：断面是另外贴上去的几片（压溃的柱子），不算进闭合的外壳
    if not body.any(): return None
    outer = body & ~capm; loose = ~body & ~steel; T = m['P'][outer if whole else body]; TO, TC = m['P'][outer], m['P'][capm & body]; P0 = T.reshape(-1, 3); lo, hi = P0.min(0), P0.max(0); sz = hi - lo; off0 = np.asarray(pos, float)
    # 混凝土芯多厚：断面面积加权的范围
    w = np.linalg.norm(tnorm(TC), axis=1); thin = int(np.argmin(half)); q = TC.reshape(-1, 3)[:, thin]; tk = float(min(np.ptp(q), 2 * half[thin])); k = min(1., max(.3, float(np.sort(sz)[0]) / .13)); cover = .036 if tk > .11 and mat in ('concrete', 'tile') and kind != 'prop' else 0.
    # 网格：薄的方向细，长的方向粗
    d = np.clip(sz / np.array([64, 64, 64]), .009, .021); d = np.where(sz < .3, np.minimum(d, .011), d)
    while np.prod(sz / d) > 330000: d *= 1.07
    n = np.ceil(sz / d).astype(int) + 5; o = lo - 2 * d - d * .37; ax = [o[i] + np.arange(n[i]) * d[i] for i in range(3)]; G = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3)
    W = wind(G, T) > .4; do, _ = near(G, TO) if len(TO) else (np.full(len(G), 1.), None); dc, _ = near(G, TC); g1 = np.where(W, -1., 1.) * np.minimum(do, dc); I = eat(G, do, cover * min(1, k * 1.2)); I = np.where(W, I, 0.) ; cut = np.where(W, I - dc, dc)
    st = dict(n0=len(m['P']))
    def surf(f, target, agg=4.):
        e_ = .12 * d.min(); F = np.where(np.abs(f) < e_, np.where(f < 0, -e_, e_), f).reshape(n); V, f_, _, _ = measure.marching_cubes(F, 0., spacing=tuple(d)); V = V + o
        Q = V[f_]; lb = comps(Q); ar = np.bincount(lb, np.linalg.norm(tnorm(Q), axis=1) / 2); ok = ar[lb] > min(max(.004, .03 * ar.max()), .99 * ar.max()); f_ = f_[ok]; u, inv = np.unique(f_, return_inverse=True); V, f_ = V[u], inv.reshape(-1, 3)
        c = V.mean(0); V = (V - c).astype(np.float32); f_ = f_.astype(np.int32)
        for t_, a_ in ((target * 6, 3.), (target * 2.2, 4.), (target, 5.), (target, 6.), (target, 7.), (target, 8.)):
            if len(f_) > t_ * 1.02: V, f_ = simplify(V, f_, target_count=int(t_), agg=a_); V, f_ = weld(V, f_, .0012)
        V = V.astype(float) + c
        Q = V[f_]; vol = np.einsum('ij,ij->', Q[:, 0], np.cross(Q[:, 1], Q[:, 2])); Q = Q if vol > 0 else Q[:, ::-1]; return Q[np.linalg.norm(tnorm(Q), axis=1) > 2e-7]
    capA = w.sum() / 2; tgt = int(np.clip(capA * 1150 + 150, 140, tris)); SK = .0045
    if np.maximum(g1 + SK, cut).min() > -.004: return None  # 退得一点不剩
    core = surf(np.maximum(g1 + SK, cut), tgt); M = Mesh(); S = Src(m, outer); skins = []
    # 皮
    for key, ids in S.g.items():
        ids = np.array(ids); L, sd = int(key[4]), S.S[ids[0]]; nn = unit(S.fn[ids].mean(0)); A = np.linalg.norm(tnorm(S.P[ids]), axis=1).sum() / 2; a = unit(np.cross(nn, [0, 0, 1.] if abs(nn[2]) < .8 else [1., 0, 0])); b = np.cross(nn, a); o_ = S.P[ids[0], 0]
        val = lambda p3: near(p3 - nn * .002, TC)[0] - eat(p3, np.zeros(len(p3)), cover * min(1, k * 1.2)) - .003
        pl = lambda p: (p - o_) @ np.c_[a, b]; back = lambda q: o_ + q @ np.stack([a, b])
        if A < 2.5e-3:  # 倒角一类的小条：按中心留或不留
            ok = val(S.P[ids].mean(1)) > 0; j = ids[ok]; M.add(S.P[j], S.N[j], S.U[j], L, sd, S.C[j]); continue
        tr = [Polygon(pl(S.P[i])) for i in ids]; base = unary_union([t.buffer(6e-5) for t in tr if t.area > 1e-8]).simplify(2e-4); q2 = pl(S.P[ids].reshape(-1, 3)); X = np.c_[q2, np.ones(len(q2))]; Mu, res, *_ = np.linalg.lstsq(X, S.U[ids].reshape(-1, 2), rcond=None); good = np.abs(X @ Mu - S.U[ids].reshape(-1, 2)).max() < 4e-3
        step = .011; ks = raster(q2, lambda q: val(back(q)), step).simplify(.0065)
        if L in TILE and good and abs(np.linalg.det(Mu[:2])) > .5:
            # 整块掉砖：砖的格子和贴图对上，靠边的按各自的胶粘得牢不牢决定掉不掉，掉一片露出砂浆
            nu, nv, bond = TILE[L]; bk = math.floor(sd * 8); fr = sd * 8 - bk - .5; tu = lambda U_: np.c_[(U_[:, 0] / 1.2 + fr * 7.37) * nu, (U_[:, 1] / 1.2 + fr * 3.61) * nv]; R_ = tu(X @ Mu); inv = np.linalg.inv(Mu[:2]); lo2, hi2 = np.floor(R_.min(0)).astype(int) - 1, np.ceil(R_.max(0)).astype(int) + 1; cells, ctr = [], []
            for v in range(lo2[1], hi2[1]):
                sh = bond * (v % 2)
                for u in range(lo2[0], hi2[0]): cells.append((u + sh, v)); ctr.append((u + sh + .5, v + .5))
            ut = lambda t: np.c_[(t[:, 0] / nu - fr * 7.37) * 1.2, (t[:, 1] / nv - fr * 3.61) * 1.2]; pq = lambda t: (ut(np.asarray(t, float)) - Mu[2]) @ inv; C3 = back(pq(ctr)); vv = val(C3); j = [h3(int(c[0] * 2) + 5000, c[1] + 5000, L, seed) for c in cells]; big = np.array([vnoise(*(p * 1.9), seed + 71) for p in C3 + off0]); keep = vv > .015 + .16 * np.clip((big - .42) * 3, 0, 1) + .05 * np.array(j) ** 2
            if keep.any(): ks = ks.intersection(unary_union([Polygon(pq([(c[0], c[1]), (c[0] + 1, c[1]), (c[0] + 1, c[1] + 1), (c[0], c[1] + 1)])).buffer(1e-4) for c, kk in zip(cells, keep) if kk]).simplify(3e-4))
            else: ks = Polygon()
        elif L in SOFT: ks = raster(q2, lambda q: val(back(q)) - .012 - .11 * np.clip(np.array([vnoise(*(p * 3.1), seed + 73) for p in back(q) + off0]) - .55, 0, 1) * 2, step).simplify(.0065)
        reg = base.intersection(ks).buffer(0)
        if reg.is_empty: continue
        reg = MultiPolygon([p for p in (reg.geoms if hasattr(reg, 'geoms') else [reg]) if p.geom_type == 'Polygon' and p.area > 9e-4])
        if reg.is_empty: continue
        skins.append((nn, o_, a, b, reg)); tv = [t for t in shapely.constrained_delaunay_triangles(reg).geoms if t.area > 1e-7]; Q = np.array([np.array(t.exterior.coords)[:3] for t in tv]); f = Q.reshape(-1, 2); P3 = back(f).reshape(-1, 3, 3); fl = np.einsum('ij,j->i', tnorm(P3), nn) < 0; P3[fl] = P3[fl][:, ::-1]; f = pl(P3.reshape(-1, 3))
        # 颜色从原来的三角形里插出来
        D, wh = near(P3.reshape(-1, 3), S.P[ids]); TT = S.P[ids][wh]; e0, e1, e2 = TT[:, 1] - TT[:, 0], TT[:, 2] - TT[:, 0], P3.reshape(-1, 3) - TT[:, 0]; d00, d01, d11, d20, d21 = (np.einsum('ij,ij->i', x, y) for x, y in ((e0, e0), (e0, e1), (e1, e1), (e2, e0), (e2, e1))); den = np.maximum(d00 * d11 - d01 * d01, 1e-14); v = np.clip((d11 * d20 - d01 * d21) / den, 0, 1); u_ = np.clip((d00 * d21 - d01 * d20) / den, 0, 1); bc = np.c_[np.clip(1 - v - u_, 0, 1), v, u_]; bc /= bc.sum(1, keepdims=True)
        mix = lambda A_: np.einsum('ij,ijk->ik', bc, A_[ids][wh]); C = mix(S.C); C[:, 2] = 0; Un = np.c_[f, np.ones(len(f))] @ Mu if good else mix(S.U); M.add(P3, unit(mix(S.N)).reshape(-1, 3, 3), Un.reshape(-1, 3, 2), L, sd, C.reshape(-1, 3, 4))
    # 没有断面的零件（窗框、挂在板底的管子）：还挨着芯的留下，悬空的丢掉
    if loose.any():
        for c in np.unique(lab[loose]):
            j = np.flatnonzero(lab == c); D, _ = near(m['P'][j].reshape(-1, 3), core)
            if D.min() < .035: C = m['C'][j].copy(); C[:, :, 2] = 0; M.t += [(m['P'][j], m['N'][j], m['U'][j], m['lay'][j], m['seed'][j], C, np.zeros((len(j), 3), int))]
    # 芯：被皮盖严的去掉
    fn = unit(tnorm(core)); hid = np.zeros(len(core), bool)
    for nn, o_, a, b, reg in skins:
        c = np.flatnonzero((fn @ nn > .97) & (np.abs((core.mean(1) - o_) @ nn + SK) < .007))
        if len(c): sh = reg.buffer(-.012); shapely.prepare(sh); z = pl_ = (core[c].reshape(-1, 3) - o_) @ np.c_[a, b]; mid = (core[c].mean(1) - o_) @ np.c_[a, b]; tt = shapely.polygons(np.concatenate([z.reshape(-1, 3, 2), z.reshape(-1, 3, 2)[:, :1]], 1)); hid[c] |= shapely.contains(sh, tt)
    full = core; core = core[~hid]; fn = fn[~hid]; cN = soften(core, 180); dO, wO = near(core.mean(1), TO) if len(TO) else (np.ones(len(core)), None); face = (dO < .0085) & (np.einsum('ij,ij->i', fn, S.fn[wO]) > .93) if len(TO) else np.zeros(len(core), bool)
    tint = .5 + .0 * dO; ao = occl(core, cN, full); V3 = core.reshape(-1, 3); inv = np.unique(np.round(np.c_[V3 * 4e3, cN.reshape(-1, 3) * 8]), axis=0, return_inverse=True)[1].reshape(-1); ao = (np.bincount(inv, ao.reshape(-1)) / np.bincount(inv))[inv].reshape(-1, 3)  # 同一个顶点一个暗度，不然每片各算各的，顶点并不起来
    dirt = np.array([vnoise(*(p * 5.), seed + 91) for p in V3 + off0]).reshape(-1, 3); C = np.zeros((len(core), 3, 4)); C[:, :, 0] = ao; C[:, :, 1] = .10 + .22 * dirt
    M.add(core, cN, axis_of(cN), np.where(face, ROUGH, BROKEN), (math.floor(h3(seed, 3, 1, 5) * 8) + .5) / 8, C); st['core'] = len(core); st['skin'] = sum(len(t[0]) for t in M.t) - len(core)
    # 筋
    nb0 = sum(len(t[0]) for t in M.t); 
    if mat in ('concrete', 'tile') and kind != 'prop' and tk > .05: rebars(M, kind, np.asarray(half, float), off0, tk, thin, q, T, TC, full, seed, k, bars, stick)
    st['bar'] = sum(len(t[0]) for t in M.t) - nb0; near_ = M.out(); st['n1'] = len(near_['I'])
    # 远处的一份：单层，整块按最近的原面取材质
    far = surf(np.maximum(g1, cut), max(60, min(240, int(.2 * st['n1']))), 4.); F = Mesh(); fn = unit(tnorm(far)); dO, wO = near(far.mean(1), TO) if len(TO) else (np.ones(len(far)), None); ok = (dO < .012) & (np.einsum('ij,ij->i', fn, S.fn[wO]) > .8) if len(TO) else np.zeros(len(far), bool)
    if ok.any():
        j = wO[ok]; C = np.repeat(S.C[j].mean(1)[:, None], 3, 1); C[:, :, 2] = 0; Q = far[ok]; Tj = S.P[j]; e0, e1 = Tj[:, 1] - Tj[:, 0], Tj[:, 2] - Tj[:, 0]; U = np.empty((len(Q), 3, 2)); d00, d01, d11 = (np.einsum('ij,ij->i', x, y) for x, y in ((e0, e0), (e0, e1), (e1, e1))); den = np.maximum(d00 * d11 - d01 * d01, 1e-14)
        for c in range(3): e2 = Q[:, c] - Tj[:, 0]; d20, d21 = np.einsum('ij,ij->i', e2, e0), np.einsum('ij,ij->i', e2, e1); v, w_ = (d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den; U[:, c] = S.U[j, 0] + v[:, None] * (S.U[j, 1] - S.U[j, 0]) + w_[:, None] * (S.U[j, 2] - S.U[j, 0])
        for l_ in {(a_, b_) for a_, b_ in zip(S.L[j], S.S[j])}: z = (S.L[j] == l_[0]) & (S.S[j] == l_[1]); M_ = F.add(Q[z], np.repeat(S.fn[j][z][:, None], 3, 1), U[z], l_[0], l_[1], C[z])
    Q = far[~ok]; qN = soften(Q, 180) if len(Q) else Q; F.add(Q, qN, axis_of(qN), BROKEN, .3, np.tile([.75, .15, 0, 0], (len(Q), 3, 1))); far_ = F.out(); st['far'] = len(far_['I']); return near_, far_, st

def occl(Q, N, full):
    """自己挡自己的那点暗：25 厘米内"""
    from embreex import rtcore_scene as rs, mesh_construction as mc
    sc = rs.EmbreeScene(); mc.TriangleMesh(sc, full.astype(np.float32)); m = 40; i = np.arange(m) + .5; z = np.sqrt(1 - i / m); r = np.sqrt(i / m); ph = i * 2.399963; H = np.c_[r * np.cos(ph), r * np.sin(ph), z]; n = N.reshape(-1, 3); a = unit(np.cross(n, np.where(np.abs(n[:, 1:2]) < .9, [[0, 1., 0]], [[1., 0, 0]]))); b = np.cross(n, a); c = np.repeat(Q.mean(1), 3, 0); p = Q.reshape(-1, 3); p = p + (c - p) * .06 + n * .003
    D = (H[None, :, :1] * a[:, None] + H[None, :, 1:2] * b[:, None] + H[None, :, 2:3] * n[:, None]).reshape(-1, 3); h = sc.run(np.repeat(p, m, 0).astype(np.float32), D.astype(np.float32), output=1); o = np.where(h['primID'] >= 0, np.clip(1 - h['tfar'] / .25, 0, 1), 0).reshape(-1, m).mean(1); return np.clip(1 - o * 1.35, .18, 1).reshape(-1, 3)

def rebars(M, kind, half, off, tk, thin, capz, T, TC, core, seed, k, most=None, stick=1.):
    """筋：在原来的块里、又露在芯外面的那几段，加上伸出断口的头"""
    cen = np.zeros(3); hc = half.copy(); cen[thin] = np.clip(off[thin] + (capz.min() + capz.max()) / 2, -half[thin], half[thin]); hc[thin] = tk / 2; B = bars_of(kind, half, hc, cen); lo, hi = T.reshape(-1, 3).min(0) + off - .02, T.reshape(-1, 3).max(0) + off + .02; n = 0; cap = most or dict(slab=11, wall=8, beam=10, column=11).get(kind, 7); jobs = []
    for bi, (p, q, r, cls) in enumerate(B):
        if (np.maximum(p, q) < lo).any() or (np.minimum(p, q) > hi).any(): continue
        ln = np.linalg.norm(q - p); e = (q - p) / ln; s = np.arange(0, ln, .02); X = p + e * s[:, None]; ins = wind(X - off, T) > .5
        if not ins.any(): continue
        D, _ = near(X - off, core); W = wind(X - off, core) > .5; vis = ins & (~W | (D < r * .8)); j = 0
        while j < len(s):  # 露在剥落台阶上的整段
            if not vis[j]: j += 1; continue
            a = j
            while j < len(s) and vis[j]: j += 1
            endA, endB = a == 0 or not ins[a - 1], j == len(s) or not ins[j]; jobs.append((bi, p, e, s[a], s[j - 1], endA and s[a] > .06, endB and s[j - 1] < ln - .06, r, cls, bool(W.any())))
    rnd = lambda i, c: h3(i + 7, c, seed, 17); jobs.sort(key=lambda t: rnd(t[0], int(t[3] * 50)))
    for bi, p, e, a, b, fa, fb, r, cls, anyin in jobs:
        if n >= cap: break
        if not anyin or (cls == 2 and b - a < .05): continue
        ks = int(a * 50); n1 = 4 if r > .01 else 3; a0, b0 = a - .09, b + .09; out = 0
        if fa or fb:
            sg_ = -1 if fa else 1; root = a if fa else b
            if rnd(bi, ks + 1) < .18 and cls: continue
            L = (.05 + .42 * rnd(bi, ks + 2) ** 2.1) * (1.15 if r > .01 else 1) * min(1, k + .2) * stick; side = unit(np.cross(e, [.3, .9, .2])); up = np.cross(e, side); an = rnd(bi, ks + 3) * 6.283; bend = (side * math.cos(an) + up * math.sin(an)) * L * (.12 + .75 * rnd(bi, ks + 4) ** 1.6); kink = (up * math.cos(an * 1.7) + side * math.sin(an * 1.7)) * L * .10; st_ = (b0 if fa else a0); P = [p + e * st_, p + e * root]
            for t in (.4, .75, 1.): P.append(p + e * (root + sg_ * L * t * (1 - .22 * t)) + bend * t * t + kink * math.sin(t * 5))
        elif b - a > .05: P = [p + e * a0, p + e * b0]
        else: continue
        n += 1; tube(M, [x - off for x in P], r, n1, 0, .06 + .12 * int(8 * rnd(bi, 9)))
