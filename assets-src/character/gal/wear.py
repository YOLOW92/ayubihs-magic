"""三套制服共用的裁缝铺：平面裁片 → 剖分 → 按人体摆成初始形状 → 缝合 → 布料垂坠（穿上、放下手臂、换成站姿）→ 裁片空间画贴图。
每件衣服按层依次算，外层把里层的整段运动当碰撞体。接口见 README.md 的“衣服”一节。单位米、秒、千克。"""
import os, sys, json, time
import numpy as np
sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from lib import *
from cloth import Cloth, color
from pattern import spl, resample, length, inside, locate
from scipy.spatial import cKDTree, Delaunay
from scipy.spatial.transform import Rotation, Slerp
from scipy.ndimage import distance_transform_edt, gaussian_filter
from skimage.draw import line as rline
from PIL import Image
B = Body(); gw = lambda *p: B.w[:B.nb][:, [i for i, n in enumerate(NAMES) if n.startswith(p)]].sum(1)
FPS = 60; HSM = float(os.environ.get('HSM', 1))            # HSM：网格粗细倍数，试样时 1.4 更快
# ---------- 姿势时间线：抬臂穿上 → 放下 → 垂稳（rest）→ 站姿 → 垂稳 ----------
KEYS = [(0, 'don'), (.55, 'don'), (1.3, 'rest'), (2.0, 'rest'), (2.7, 'stand'), (3.6, 'stand')]; T_REST, T_END = 2.0, 3.6; NF_ = int(T_END * FPS)
POSE = dict(don=rest(arm=42., elbow=12.), rest=rest(), stand=stand())
def locals_at(t):
    k = max(0, min(len(KEYS) - 2, sum(t >= a for a, _ in KEYS) - 1)); (a, p), (b, q) = KEYS[k], KEYS[k + 1]; u = float(smooth(np.array((t - a) / (b - a)))); p, q = POSE[p], POSE[q]
    if u <= 0: return p
    return {n: Slerp([0, 1], Rotation.from_matrix([p.get(n, np.eye(3)), q.get(n, np.eye(3))]))([u]).as_matrix()[0] for n in {*p, *q}}
_S = subdiv(B.f, B.nb)[0]; _FT = gw('toe'); KEEP = (_FT[_S].max(1) < .3) & (gw('hand', *F)[_S].max(1) < .7); _C = {}
def bpose(i):
    """第 i 帧：(关节, 世界旋转, 全部身体顶点, 碰撞点, 法线)"""
    i = int(np.clip(i, 0, NF_))
    if i not in _C:
        if len(_C) > 8: _C.pop(next(iter(_C)))
        P, R, y = B.pose(locals_at(i / FPS)); v = y[:B.nb]; n = vnormals(v, B.tri); _C[i] = (P, R, y, v[_S].mean(1)[KEEP], norm(n[_S].mean(1)[KEEP]))
    return _C[i]
FIN, FI = int(T_REST * FPS), NF_
def bone_xf(b, i):
    """骨头 b 从第 0 帧到第 i 帧的刚体变换"""
    P0, R0 = bpose(0)[:2]; P, R = bpose(i)[:2]; b = IDX[b]; M = R[b] @ R0[b].T; return M, P[b] - M @ P0[b]
def bskin(x, i, w=None):
    """第 0 帧里的点跟着身体走到第 i 帧（抄最近皮肤的权重）"""
    y0 = bpose(0)[2][:B.nb]
    if w is None: d, k = cKDTree(y0).query(x, k=6); q = 1 / (d + 1e-4); q /= q.sum(1, keepdims=True); w = (B.w[k] * q[..., None]).sum(1)
    P0, R0 = bpose(0)[:2]; P, R = bpose(i)[:2]; M = np.einsum('bij,bkj->bik', R, R0); return np.einsum('nb,nbi->ni', w, np.einsum('bij,nbj->nbi', M, x[:, None] - P0) + P), w

# ---------- 裁片 ----------
def mesh2d(poly, h, seed=3):
    """折线围成的裁片（边界点固定）→ 近似等边三角形"""
    m = len(poly); lo, hi = poly.min(0), poly.max(0); gx, gy = np.meshgrid(np.arange(lo[0], hi[0] + h, h), np.arange(lo[1], hi[1] + h, h * .866)); gx = gx + (np.arange(gx.shape[0]) % 2)[:, None] * h / 2
    I = np.stack([gx.ravel(), gy.ravel()], 1); I = I[inside(I, poly)]; I = I[cKDTree(poly).query(I)[0] > h * .62] if len(I) else I; pt = np.vstack([poly, I])
    def tr(pt):
        T = Delaunay(pt).simplices; T = T[inside(pt[T].mean(1), poly)]; u = pt[T]; a = np.cross(np.pad(u[:, 1] - u[:, 0], ((0, 0), (0, 1))), np.pad(u[:, 2] - u[:, 0], ((0, 0), (0, 1))))[:, 2]; k = np.abs(a) > h * h * .02; T, a = T[k], a[k]; T[a < 0] = T[a < 0][:, ::-1]; return T
    for _ in range(12):
        T = tr(pt); acc = np.zeros_like(pt); c = np.zeros(len(pt))
        for q in range(3): np.add.at(acc, T[:, q], pt[T[:, (q + 1) % 3]] + pt[T[:, (q + 2) % 3]]); np.add.at(c, T[:, q], 2)
        pt[m:] = pt[m:] * .4 + (acc / np.maximum(c, 1)[:, None])[m:] * .6
    return pt, tr(pt)
class Wear:
    """w = Wear('cardigan', h=.007); w.add(片名, [(边名, 折线), …], 摆放函数); w.sew(片, 边, 片, 边); w.build(); w.run([里层…])"""
    def __init__(s, name, h=.007): s.name = name; s.h = h * HSM; s.P = {}; s.sews = []; s.place = {}; s.pan = {}; s.traj = None
    def add(s, name, edges, place): s.P[name] = [(e, np.asarray(p, float)) for e, p in edges]; s.place[name] = place
    def sew(s, a, ea, b, eb, fold=False): s.sews.append((a, ea, b, eb, fold))
    def build(s, smooth_it=6, gap=.012, push=True, under=None):
        # 相缝的边点数一样
        key = {}; up = {}
        def fd(i):
            while up.setdefault(i, i) != i: i = up[i]
            return i
        for a, ea, b, eb, _ in s.sews: up[fd((a, ea))] = fd((b, eb))
        L = {}
        for k in s.P:
            for e, c in s.P[k]: r = fd((k, e)); L[r] = max(L.get(r, 0), length(c))
        nv = 0; s.edges = {}
        for k in s.P:
            bd, E, i0 = [], {}, 0
            for e, c in s.P[k]: n = max(1, int(round(L[fd((k, e))] / s.h))); q = resample(c, n); bd.append(q[:-1]); E[e] = np.arange(i0, i0 + n + 1); i0 += n
            pt, T = mesh2d(np.vstack(bd), s.h); s.edges[k] = {e: i % i0 + nv for e, i in E.items()}; s.pan[k] = [np.arange(nv, nv + len(pt)), pt, T]; nv += len(pt)
        X = np.vstack([s.place[k](s.pan[k][1]) for k in s.P]); g = np.arange(nv)
        def f2(i):
            while g[i] != i: g[i] = g[g[i]]; i = g[i]
            return i
        fold = []
        for a, ea, b, eb, fo in s.sews:
            i, j = s.edges[a][ea], s.edges[b][eb]
            if np.linalg.norm(X[i] - X[j[::-1]], axis=1).sum() < np.linalg.norm(X[i] - X[j], axis=1).sum(): j = j[::-1]
            for p, q in zip(i, j): p, q = f2(p), f2(q); g[max(p, q)] = min(p, q)
            if fo: fold.append(i)
        r = np.array([f2(i) for i in range(nv)]); uq, s.map = np.unique(r, return_inverse=True); s.nv = len(uq); s.seam = np.zeros(s.nv, bool)
        for a, ea, b, eb, _ in s.sews: s.seam[s.map[s.edges[a][ea]]] = True
        x = np.zeros((s.nv, 3)); c = np.zeros(s.nv); np.add.at(x, s.map, X); np.add.at(c, s.map, 1); x /= c[:, None]; s.fold = {tuple(sorted((int(s.map[i[k]]), int(s.map[i[k + 1]])))) for i in fold for k in range(len(i) - 1)}
        ref, rn = [np.vstack(q) for q in zip(bpose(0)[3:5], MITT.at(0))]
        if under: ref = np.vstack([ref] + [u.traj[0] for u in under]); rn = np.vstack([rn] + [u.normals(0) for u in under])
        tr = cKDTree(ref)
        for k, p in s.pan.items():       # 每片朝外
            t = s.map[p[0]][p[2]]; n = np.cross(x[t[:, 1]] - x[t[:, 0]], x[t[:, 2]] - x[t[:, 0]]); o = rn[tr.query(x[t].mean(1))[1]]
            if (n * o).sum() < 0: p[2] = p[2][:, ::-1]
        s.tris(); A = lap(s.tri, s.nv); free = np.ones(s.nv, bool)
        for it in range(smooth_it):
            y = A @ x; x = x * .5 + y * .5
        if push:
            for it in range(12):
                d, i = tr.query(x); h = ((x - ref[i]) * rn[i]).sum(1); x += rn[i] * np.clip(gap - h, 0, .02)[:, None] * .7
        s.x0 = x; return s
    def tris(s):
        s.tri = np.vstack([s.map[p[0]][p[2]] for p in s.pan.values()]); s.uvt = np.vstack([p[1][p[2]] for p in s.pan.values()]); s.tpan = np.concatenate([[k] * len(p[2]) for k, p in s.pan.items()])
    def field(s, f):
        """f(片名, 纸样坐标) → 合并后的每点标量"""
        o = np.zeros(s.nv); c = np.zeros(s.nv)
        for k, p in s.pan.items(): i = s.map[p[0]]; np.add.at(o, i, f(k, p[1])); np.add.at(c, i, 1)
        return o / c
    def ev(s, k, e): return s.map[s.edges[k][e]]
    def normals(s, i): return vnormals(s.traj[i].astype(float), s.tri)
    def run(s, under=(), rho=.2, B=8e-5, thick=None, off=.004, mu=.4, ks=1e7, kc=6e3, stiff=None, shrink=None, excess=None, springs=None, pins=None, wind=None, body=.003, sub=16, damp=3., ramp=.5, head=True, foldk=.01, f0=0, seamB=2.5, rs=None, nobody=False, slack=0, extra=None, nolimb=False):
        """springs: [(i, j, 原长, 刚度 N/m)]；pins: (点号, fn(帧) → 位置)；extra(x, 帧)：每小步直接改位置（腰带收紧、袜口别塌到鞋外）"""
        t0 = time.time(); c = Cloth(s.x0, s.tri, s.uvt, rho=rho, B=B, seam=s.seam, seamB=seamB, stiff=stiff, shrink=shrink, excess=excess, thick=thick or .7 * s.h, mu=mu, rs=rs); c.kc = kc; c.ks[:] = ks
        if s.fold: k = np.array([tuple(sorted(e)) in s.fold for e in c.b[:, :2].tolist()]); c.kb[k] *= foldk
        if springs is not None:
            E = np.vstack([c.e, springs[0]]); L = np.r_[c.L, springs[1]]; K = np.r_[c.ks, springs[2]]; o, c.eo = color(E, s.nv); c.e, c.L, c.ks = E[o].astype(np.int64), L[o], K[o]; c.L0 = np.linalg.norm(c.x[c.e[:, 0]] - c.x[c.e[:, 1]], axis=1)
        gc = c.kc; keep = None
        if not head: P = bpose(0)[0]; keep = B0H < .5
        if nolimb: keep = B0A < .5      # 前臂和手不当碰撞体（跑起来摆到身后的手会把后片卡住）
        if pins is not None: c.w[pins[0]] = 0
        N = {}; cnt = [len(bpose(0)[3]) if keep is None else keep.sum()]
        def col(i):
            i = int(np.clip(i, 0, NF_)); b = bpose(i); X, M = [b[3] if keep is None else b[3][keep]], [b[4] if keep is None else b[4][keep]]; m = MITT.at(0 if nolimb else i); X.append(m[0] + 9. * nolimb); M.append(m[1])
            for u in under: X.append(u.traj[i]); M.append(u.normals(i) if not hasattr(u, 'nrm') else u.nrm(i))
            return np.vstack(X).astype(float), np.vstack(M)
        TH = np.concatenate([np.full(cnt[0], body + off), np.full(len(MITT.at(0)[0]), off)] + [np.full(len(u.traj[0]), off) for u in under]); cache = {}
        def get(i):
            if i not in cache:
                if len(cache) > 3: cache.pop(next(iter(cache)))
                cache[i] = col(i)
            return cache[i]
        def bodyfn(t):
            a = t * FPS; i = int(a); u = a - i; X, M = get(i); Y, _ = get(i + 1); return X * (1 - u) + Y * u, M, TH, (Y - X) * FPS
        tr = np.zeros((NF_ + 1, s.nv, 3), np.float32); tr[0] = s.x0
        for i in range(NF_):
            if pins is not None or extra is not None:
                a, b = (pins[1](i), pins[1](i + 1)) if pins is not None else (0, 0); q = [0]
                def ex(x, h, a=a, b=b, q=q, i=i):
                    q[0] += 1; u = q[0] / sub
                    if extra is not None: extra(x, i + u)
                    if pins is not None: x[pins[0]] = a * (1 - u) + b * u
                c.extra = ex
            r = min(1, (i + 1) / FPS / ramp); c.frame(bodyfn, i / FPS, 1 / FPS, sub, 9.81 * min(1, r * 1.5), damp if i > 40 else 8., r, every=max(4, sub // 3), wind=(lambda x, t: wind(x, t)) if wind else None); tr[i + 1] = c.x
        s.traj = tr; e = np.linalg.norm(c.x[c.e[:, 0]] - c.x[c.e[:, 1]], axis=1) / c.L; print(f'{s.name}: {s.nv} 点 {len(s.tri)} 面 {time.time() - t0:.0f}s  边伸长 p99 {np.percentile(e, 99):.3f} 末速 {np.linalg.norm(c.v, axis=1).mean():.3f}', flush=True); return s
    def outward(s, c=None):
        """筒状件（裙、袜）法线朝外"""
        n = vnormals(s.x0, s.tri); d = s.x0 - (s.x0.mean(0) if c is None else c); d[:, 1] = 0
        if (n * d).sum() < 0: s.tri = s.tri[:, ::-1]; s.uvt = s.uvt[:, ::-1]; s.quad = s.quad[:, ::-1]; s.uvq = s.uvq[:, ::-1]
        return s
    def panel_x(s, k, i, q):
        """第 i 帧，裁片 k 上纸样坐标 q 处的 (位置, 法线)"""
        p = s.pan[k]; t, b, _ = locate(p[1], p[2], q); v = s.map[p[0]][p[2][t]]; X = s.traj[i].astype(float); n = s.normals(i); return (X[v] * b[..., None]).sum(1), norm((n[v] * b[..., None]).sum(1))
class _Mitt:
    """手指之间的缝会勾住袖口：两只手各用一个凸包当碰撞体"""
    def __init__(s):
        s.L = []
        for d in 'LR':
            k = gw('hand' + d, *[a + n + d for a in F for n in '123']) > .5; b = IDX['hand' + d]; q = np.vstack([(bpose(i)[2][:B.nb][k] - bpose(i)[0][b]) @ bpose(i)[1][b] for i in (0, FIN, FI)]); H = ConvexHull(q); t = H.simplices; n = H.equations[:, :3]; X, N = [], []
            for f, m in zip(t, n):
                a, c, e = q[f]; r = max(1, int(np.sqrt(np.linalg.norm(np.cross(c - a, e - a)) / 2) / .006)); g = [(i / r, j / r) for i in range(r + 1) for j in range(r + 1 - i)]; X += [a + u * (c - a) + v * (e - a) for u, v in g]; N += [m] * len(g)
            s.L.append((b, np.array(X), np.array(N)))
    def at(s, i): P, R = bpose(i)[:2]; return np.vstack([x @ R[b].T + P[b] for b, x, _ in s.L]), np.vstack([n @ R[b].T for b, _, n in s.L])
MITT = _Mitt()
B0H = gw('head')[_S].mean(1)[KEEP]; B0A = gw('loarm', 'hand', *F)[_S].mean(1)[KEEP]
class Still:
    """按固定拓扑跟着走的里层（鞋、安全裤、领带圈……），只当碰撞体和渲染件"""
    def __init__(s, name, f, traj, **k): s.name = name; s.f = f; s.traj = traj; s.tri = tris(f) if f.shape[1] == 4 else f; s.__dict__.update(k)
    def normals(s, i): return vnormals(s.traj[i].astype(float), s.tri)

def part(w, keep):
    """里层的一部分当碰撞体（裙子只该碰衬衫的身片，不碰袖子）。keep(片名) → bool"""
    k = np.zeros(w.nv, bool)
    for n, p in w.pan.items(): k[w.map[p[0]]] |= keep(n)
    s = Still(w.name, np.zeros((0, 3), int), w.traj[:, k]); s.nrm = lambda i: w.normals(i)[k]; return s
body_only = lambda w: part(w, lambda n: n[:2] != 'sl')
# ---------- 贴图：每件衣服一张，裁片平铺 ----------
class Pane:
    """一片的画布。U V 纸样坐标（米）；d(边名) → (到这条边的距离, 沿边的弧长)；col 颜色（线性 0..1）、hei 高度（米）"""
    def __init__(s, k, edges, lo, wh, ppm, base): s.k = k; s.edges = dict(edges); s.lo = lo; s.ppm = ppm; s.W, s.H = wh; s.U = lo[0] + (np.arange(s.W) + .5) / ppm; s.V = lo[1] + (np.arange(s.H) + .5) / ppm; s.U, s.V = np.meshgrid(s.U, s.V); s.col = np.ones((s.H, s.W, 3), np.float32) * np.array(base, np.float32); s.hei = np.zeros((s.H, s.W), np.float32); s._d = {}
    def dl(s, pts):
        """到任意折线的 (距离, 弧长)"""
        q = resample(np.asarray(pts, float), max(2, int(length(np.asarray(pts, float)) * s.ppm * 1.5))); ij = np.round((q - s.lo) * s.ppm - .5).astype(int); m = np.ones((s.H, s.W), bool); a = np.zeros((s.H, s.W), np.float32); k = (ij[:, 0] >= 0) & (ij[:, 0] < s.W) & (ij[:, 1] >= 0) & (ij[:, 1] < s.H); ij = ij[k]
        if not len(ij): return np.full((s.H, s.W), 9., np.float32), a
        m[ij[:, 1], ij[:, 0]] = 0; a[ij[:, 1], ij[:, 0]] = np.linspace(0, length(q), len(q))[k]; d, i = distance_transform_edt(m, return_indices=True); return (d / s.ppm).astype(np.float32), a[i[0], i[1]]
    def d(s, e):
        if e not in s._d: s._d[e] = s.dl(s.edges[e])
        return s._d[e]
    def near(s, *es): return np.min([s.d(e)[0] for e in es if e in s.edges] or [np.full((s.H, s.W), 9.)], 0)
    def mix(s, m, c): m = np.clip(m, 0, 1)[..., None]; s.col = s.col * (1 - m) + np.array(c, np.float32) * m
    def stitch(s, dist, arc, at, c=None, pitch=.0032, w=.0005, depth=.0004):
        """一道车线：线迹一段一段，压出一条浅沟"""
        g = np.exp(-((dist - at) / .0016) ** 2); s.hei -= g * depth; m = np.exp(-((dist - at) / w) ** 2) * ((arc / pitch) % 1 < .72); s.hei += m * depth * .9; s.mix(m * .85, c if c is not None else 0) if c is not None else None; s.col *= (1 - .18 * g)[..., None]
    def seamline(s, e, stitch=.006, c=None):
        if e in s.edges: d, a = s.d(e); s.hei -= np.exp(-(d / .0018) ** 2) * .0009; s.col *= (1 - .25 * np.exp(-(d / .0016) ** 2))[..., None]; s.stitch(d, a, stitch, c) if stitch else None
def noise(shape, sig, seed=0): r = np.random.RandomState(seed).randn(*shape).astype(np.float32); r = gaussian_filter(r, sig, mode='wrap'); return r / r.std()
def knit(p, sx=.0042, sy=.0034, h=.0007):
    """平针：一列一列的 V"""
    a = (p.U / sx) % 1; v = p.V / sy + np.abs(a - .5) * 1.5; p.hei += h * (np.abs(np.sin(np.pi * a)) ** .6 * .7 + .3 * np.abs(np.sin(np.pi * v))); p.col *= (.86 + .14 * np.abs(np.sin(np.pi * a)) ** .5)[..., None]
def rib(p, m, along='v', per=.0062, h=.0022):
    """罗纹：m 蒙版，along 竖条走向"""
    q = along if not isinstance(along, str) else p.U if along == 'v' else p.V; s_ = np.abs(np.sin(np.pi * q / per)) ** .7; p.hei = p.hei * (1 - m) + m * h * s_; p.col = p.col * (1 - m[..., None] * (.30 * (1 - s_))[..., None])
def twill(p, per=.0016, h=.00022, ang=1.): p.hei += h * np.sin(2 * np.pi * (p.U + ang * p.V) / per)
def cloth_noise(p, amt=.05, seed=0): n = noise((p.H, p.W), 1.1, seed) * .6 + noise((p.H, p.W), 40, seed + 1) * .5; p.col *= (1 + amt * n)[..., None]
STROKE = {'Y': [[(0, 1), (.45, .5)], [(.9, 1), (.45, .5), (.45, 0)]], 'O': [[(.45 + .42 * np.sin(a), .5 + .5 * np.cos(a)) for a in np.linspace(0, 2 * np.pi, 24)]], 'L': [[(.05, 1), (.05, 0), (.75, 0)]], 'W': [[(0, 1), (.28, 0), (.55, .8), (.82, 0), (1.1, 1)]], '9': [[(.75, .68), (.72, .5), (.55, .38), (.3, .38), (.08, .52), (.05, .72), (.18, .93), (.42, 1), (.65, .92), (.76, .7), (.7, .38), (.52, .12), (.2, 0)]], '2': [[(.05, .78), (.18, .96), (.42, 1), (.66, .92), (.72, .7), (.58, .48), (.05, 0), (.78, 0)]]}
def embroider(p, text, at, h, c, th=.17, flip=False, edge=None, gap=.24, slant=.0):
    """缎面绣字：笔画折线 → 斜向线迹的鼓包。at 中心，h 字高，flip 背面看要镜像"""
    x = 0; S = []
    for ch in text:
        g = STROKE[ch]; w = max(q[0] for l in g for q in l); S += [[(q[0] + x + slant * q[1], q[1]) for q in l] for l in g]; x += w + gap
    W_ = x - gap + slant; best = np.full((p.H, p.W), 9., np.float32); m = (np.abs(p.V - at[1]) < h * 1.2) & (np.abs(p.U - at[0]) < W_ * h * .7 + h)
    for l in S:
        q = (np.array(l) - [W_ / 2, .5]) * h * [-1 if flip else 1, 1] + at; d, _ = p.dl(q); best = np.minimum(best, d)
    r = th * h / 2 * 1.0; k = smooth((r - best) / .0007 + .5) * m; body_ = np.sqrt(np.clip(1 - (best / r) ** 2, 0, 1)); thr = .5 + .5 * np.sin(2 * np.pi * (p.U * .8 + p.V) / .0011)
    if edge is not None: ke = smooth((r + .0022 - best) / .0007 + .5) * m; p.mix(ke, edge); p.hei = np.where(ke > .3, .0008, p.hei)
    p.mix(k, np.array(c)); p.col *= (1 - .22 * k * (1 - thr))[..., None]; p.hei = p.hei * (1 - k) + k * (.0012 + .0012 * body_ + .00025 * thr)
def atlas(w, paint, name, ppm=1500, base=(1, 1, 1), width=4096, pad=10, thk=None):
    """画贴图、存网格。paint(Pane)。返回渲染件字典（bump、thk 见 wear_render.py）"""
    ks = list(w.pan); box = {k: (w.pan[k][1].min(0) - pad / ppm, np.ceil((np.ptp(w.pan[k][1], axis=0)) * ppm).astype(int) + 2 * pad) for k in ks}; pos = {}; x = y = rowh = 0
    for k in sorted(ks, key=lambda k: -box[k][1][1]):
        W_, H_ = box[k][1]
        if x + W_ > width: x = 0; y += rowh; rowh = 0
        pos[k] = (x, y); x += W_; rowh = max(rowh, H_)
    H = y + rowh; C = np.ones((H, width, 3), np.float32) * np.array(base, np.float32); Z = np.zeros((H, width), np.float32); uv = np.zeros((len(w.tri), 3, 2))
    for k in ks:
        lo, wh = box[k]; p = Pane(k, w.P[k], lo, wh, ppm, base); paint(p); a, b = pos[k]; C[b:b + p.H, a:a + p.W] = p.col; Z[b:b + p.H, a:a + p.W] = p.hei; m = w.tpan == k; uv[m] = ((w.uvt[m] - lo) * ppm + [a, b]) / [width, H]
    save_tex(name, C, Z); nf = len(w.tri); d = dict(v=w.traj[FI], v_rest=w.traj[FIN], f=w.tri, vt=uv.reshape(-1, 2), ft=np.arange(nf * 3).reshape(-1, 3))
    if thk is not None: d['thk'] = thk
    np.savez(W + f'w_{name}.npz', **d); return dict(name=name, npz=f'w_{name}.npz', uv='vt', tex=W + f'w_{name}_c.png', bump=W + f'w_{name}_h.png', bumpd=BD)
BD = .006                                     # 高度图满量程（米），中灰 = 0
def srgb(c): c = np.clip(c, 0, 1); return np.where(c < .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
def lin(h): c = np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]); return np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def save_tex(name, C, Z):
    """第 0 行 = v 0，存图时上下翻"""
    Image.fromarray((srgb(C[::-1]) * 255 + .5).astype(np.uint8)).save(W + f'w_{name}_c.png', compress_level=2); Image.fromarray((np.clip(Z[::-1] / BD + .5, 0, 1) * 65535).astype(np.uint16)).save(W + f'w_{name}_h.png', compress_level=2)
def still(name, xs, f, **k):
    """不带贴图的件。xs = (rest 顶点, stand 顶点)"""
    np.savez(W + f'w_{name}.npz', v=xs[1], v_rest=xs[0], f=f, **k.pop('extra', {})); return dict(name=name, npz=f'w_{name}.npz', **k)
def tube(p, r, n=10, up=None, flat=1.):
    """沿折线的圆（扁）管，返回 (点, 四边面)"""
    p = np.asarray(p, float); t = norm(np.gradient(p, axis=0)); u = np.array([0, 0, 1.]) if up is None else np.asarray(up, float); u = np.broadcast_to(u, p.shape); a = norm(np.cross(t, u)); b = np.cross(a, t); th = np.arange(n) / n * 2 * np.pi; r = np.broadcast_to(r, len(p)); x = p[:, None] + r[:, None, None] * (np.cos(th)[None, :, None] * a[:, None] + flat * np.sin(th)[None, :, None] * b[:, None]); m = len(p); k = np.arange(n); k1 = (k + 1) % n
    f = np.vstack([np.stack([k + i * n, k1 + i * n, k1 + i * n + n, k + i * n + n], 1) for i in range(m - 1)]); x = np.vstack([x.reshape(-1, 3), p[:1], p[-1:]]); return x, np.vstack([f, np.stack([k1, k, np.full(n, m * n), np.full(n, m * n)], 1), np.stack([k + (m - 1) * n, k1 + (m - 1) * n, np.full(n, m * n + 1), np.full(n, m * n + 1)], 1)])
def disc(c, n, r=.0065, h=.0022, seg=20, up=(0, 1, 0)):
    """扣子：中间凹、四个眼、圆边"""
    n = norm(np.asarray(n, float)); a = norm(np.cross(up, n)); b = np.cross(n, a); th = np.arange(seg) / seg * 2 * np.pi; pr = [(1, 0), (1.0, .6), (.93, 1), (.8, .95), (.72, .62), (0.001, .6)]; x = np.vstack([c + n * h * z + r * q * (np.cos(th)[:, None] * a + np.sin(th)[:, None] * b) for q, z in pr]); k = np.arange(seg); k1 = (k + 1) % seg
    f = [np.stack([k + i * seg, k1 + i * seg, k1 + i * seg + seg, k + i * seg + seg], 1) for i in range(len(pr) - 1)]; X, F_ = [x], [np.vstack(f)]; o = len(x)
    for s1, s2 in ((1, 1), (1, -1), (-1, 1), (-1, -1)): q = c + n * h * .66 + r * .22 * (s1 * a + s2 * b); y = q + r * .1 * (np.cos(th[::4])[:, None] * a + np.sin(th[::4])[:, None] * b); X.append(np.vstack([y + n * .0002, y - n * .0002])); m = len(y); j = np.arange(m); F_.append(np.stack([j, np.roll(j, -1), np.roll(j, -1) * 0 + 0, j * 0], 1) + o); o += 2 * m
    return np.vstack(X), np.vstack(F_)
def join(L): X, F_, o = [], [], 0; [(X.append(x), F_.append(f + sum(len(q) for q in X[:-1]))) for x, f in L]; return np.vstack(X), np.vstack(F_)
def buttons(name, w, items, off=.001, **kw):
    """items = [(片, (u, v))]；扣子钉在衣服表面上，两个姿势各算一次"""
    xs = []
    for i in (FIN, FI):
        L = []
        for k, q in items: x, n = w.panel_x(k, i, np.array([q], float)); L.append(disc(x[0] + n[0] * off, n[0], **{a: b for a, b in kw.items() if a in ('r', 'h')}))
        X, F_ = join(L); xs.append(X)
    return still(name, xs, F_, **{a: b for a, b in kw.items() if a not in ('r', 'h')})
