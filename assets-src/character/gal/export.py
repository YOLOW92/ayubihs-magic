"""导出运行时模型（在云上跑，由 export.sh 调用）：件表见 export_parts.py，约定见 RUNTIME.md §1。
产物 out/gal.json gal.bin 和贴图：gal_c 布的颜色、gal_n 布法线（rg 切线空间）、gal_orm 遮蔽/粗糙/绒、gal_skin 皮肤色、gal_skin_n rg 法线 b 粗糙、gal_hair 发丝。
坐标：立裁姿势、不含鞋底，鞋底在 y = -sole。"""
import os, sys, json, heapq, time, shutil
from concurrent.futures import ProcessPoolExecutor
ROOT = '/content/galexp/'; os.environ['GALW'] = ROOT + 'body/'; os.makedirs(ROOT + 'body', exist_ok=True)
import export_parts as X
dirof = lambda p: ROOT + 'stage/' + ''.join(X.SRC[p.get('src', 'cloth')])
for f in X.BASE: shutil.copy(ROOT + 'stage/' + ''.join(X.SRC['cloth']) + f, ROOT + 'body/' + f)
import numpy as np, fast_simplification
from lib import *
from numba import njit, prange
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation
from PIL import Image
OUT = ROOT + 'out/'; os.makedirs(OUT, exist_ok=True); RES, SRES = 2048, 2048; T0 = time.time(); Image.MAX_IMAGE_PIXELS = None
say = lambda *a: print('%5.1fs' % (time.time() - T0), *a, flush=True)
sm = lambda a: (lambda t: t * t * (3 - 2 * t))(np.clip(a, 0, 1)); srgb = lambda c: (lambda c: np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055))(np.clip(c, 0, 1)); unsrgb = lambda c: np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
B = Body(); P0, R0, YB = B.pose(rest(), sole=False); YB = YB[:B.nb]; NB_ = vnormals(YB, B.tri); SOLE_ = B.sole; NC = 9
ALL = list(B.names) + ['hood', 'yoke'] + [f'sk{s}{c}_{r}' for s in 'LR' for c in range(NC) for r in range(6)]; AI = {n: i for i, n in enumerate(ALL)}; NW = len(ALL)
gw = lambda *p: B.w[:B.nb][:, [i for i, n in enumerate(B.names) if n.startswith(p)]].sum(1)

# ---------- 工具 ----------
@njit(parallel=True, cache=True)
def ao_march(p, n, G, lo, h, D, far):
    o = np.ones(len(p), np.float32); S = np.array(G.shape)
    for i in prange(len(p)):
        a = 0.; b = 0.
        for d in D:
            c = d[0] * n[i, 0] + d[1] * n[i, 1] + d[2] * n[i, 2]
            if c <= .05: continue
            b += c; t = h * 2.2
            while t < far:
                q0 = int((p[i, 0] + n[i, 0] * h * 1.3 + d[0] * t - lo[0]) / h); q1 = int((p[i, 1] + n[i, 1] * h * 1.3 + d[1] * t - lo[1]) / h); q2 = int((p[i, 2] + n[i, 2] * h * 1.3 + d[2] * t - lo[2]) / h)
                if q0 < 0 or q1 < 0 or q2 < 0 or q0 >= S[0] or q1 >= S[1] or q2 >= S[2]: break
                if G[q0, q1, q2]: a += c * (1 - t / far); break
                t += h
        o[i] = 1 - a / (b + 1e-9)
    return o
@njit(cache=True)
def raster(uv, t, A, out, mask):
    """按重心插值把逐点属性画进贴图；uv 是像素坐标"""
    H, W_ = mask.shape; K = A.shape[1]
    for i in range(len(t)):
        a, b, c = uv[t[i, 0]], uv[t[i, 1]], uv[t[i, 2]]; den = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(den) < 1e-9: continue
        x0, x1 = max(0, int(np.floor(min(a[0], b[0], c[0]) - 1))), min(W_ - 1, int(np.ceil(max(a[0], b[0], c[0]) + 1))); y0, y1 = max(0, int(np.floor(min(a[1], b[1], c[1]) - 1))), min(H - 1, int(np.ceil(max(a[1], b[1], c[1]) + 1)))
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                px, py = x + .5, y + .5; v = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / den; w = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / den; u = 1 - v - w; m = min(u, v, w)
                if m >= 0 or (m >= -.6 / (abs(den) ** .5) and mask[y, x] < 0 and mask[y, x] < m):
                    mask[y, x] = m
                    for k in range(K): out[y, x, k] = u * A[t[i, 0], k] + v * A[t[i, 1], k] + w * A[t[i, 2], k]
def draw(uv, t, A, res): o = np.zeros((res, res, A.shape[1]), np.float32); m = np.full((res, res), -9., np.float32); raster(np.asarray(uv, float) * res, np.asarray(t, np.int64), np.asarray(A, float), o, m); return o, m > -9
def dilate(img, mask, r=8): d, i = distance_transform_edt(~mask, return_indices=True); return np.where((d < r)[..., None], img[i[0], i[1]], img)
def adj(t, n):
    e = np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); e = np.vstack([e, e[:, ::-1]]); A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr(); A.data[:] = 1; return sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
def tangents(x, n, uv, t):
    e1, e2 = x[t[:, 1]] - x[t[:, 0]], x[t[:, 2]] - x[t[:, 0]]; d1, d2 = uv[t[:, 1]] - uv[t[:, 0]], uv[t[:, 2]] - uv[t[:, 0]]; den = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]; g = np.sign(den)[:, None]
    T = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * g; Bt = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * g; a, b = np.zeros_like(x), np.zeros_like(x)
    for k in range(3): np.add.at(a, t[:, k], T); np.add.at(b, t[:, k], Bt)
    a = a - n * (a * n).sum(1, keepdims=True); z = np.linalg.norm(a, axis=1) < 1e-12; a[z] = np.cross(n[z], np.where(np.abs(n[z, 1:2]) < .9, [[0, 1., 0]], [[1., 0, 0]])); a = norm(a); return np.hstack([a, np.where((np.cross(n, a) * b).sum(1, keepdims=True) < 0, -1., 1.)])
def qem(v, F, wv, target, maxlen=9., minlen=0.):
    """减面：半边坍缩（留下的点都是原来的点，权重、贴图坐标原样带走）。F 是逐角的“楔”号，wv 楔 → 点；贴图接缝和布边只沿着自己收，两边同时收，不裂"""
    F = [list(map(int, f)) for f in F]; wv = list(map(int, wv)); nv = len(v); live = [True] * len(F); vf = [set() for _ in range(nv)]
    for i, f in enumerate(F):
        for w in f: vf[wv[w]].add(i)
    def fn(a, b, c): m = np.cross(b - a, c - a); return m
    V = np.asarray(v, float); T = np.array([[wv[w] for w in f] for f in F]); m = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); ar = np.linalg.norm(m, axis=1); n = m / (ar[:, None] + 1e-15); pl = np.hstack([n, -(n * V[T[:, 0]]).sum(1, keepdims=True)]); Q = np.zeros((nv, 4, 4)); K = np.einsum('ni,nj->nij', pl, pl) * ar[:, None, None]
    for k in range(3): np.add.at(Q, T[:, k], K)
    E = {}
    for i, f in enumerate(F):
        for k in range(3): a, b = f[k], f[(k + 1) % 3]; p, q = wv[a], wv[b]; E.setdefault((min(p, q), max(p, q)), []).append((i, (a, b) if p < q else (b, a)))
    border = np.zeros(nv, bool)
    for (p, q), L in E.items():
        hard = len(L) == 1; seam = len(L) > 1 and len({x[1] for x in L}) > 1
        if hard: border[[p, q]] = True
        if hard or seam:      # 沿边再加一个立面，边不会缩进去
            e = V[q] - V[p]
            for i, _ in L: g = np.cross(e, n[i]); l = np.linalg.norm(g); g = g / (l + 1e-15); z = np.append(g, -g @ V[p]); z = np.outer(z, z) * (e @ e) * (6. if hard else 2.); Q[p] += z; Q[q] += z
    P = [tuple(x) for x in V.tolist()]; ver = [0] * nv; H = []
    def cost(u, w):
        a = Q[u] + Q[w]; x = V[w]; c = x @ a[:3, :3] @ x + 2 * a[:3, 3] @ x + a[3, 3]; d = V[u] - V[w]; l2 = d @ d; return c + 1e-9 * l2 + (1e3 if l2 > maxlen ** 2 else 0) - (0 if l2 > minlen ** 2 else 1e-9)
    def push(u):
        for w in {wv[c] for i in vf[u] for c in F[i]} - {u}: heapq.heappush(H, (cost(u, w), u, w, ver[u], ver[w])); heapq.heappush(H, (cost(w, u), w, u, ver[w], ver[u]))
    for (p, q) in E: heapq.heappush(H, (cost(p, q), p, q, 0, 0)); heapq.heappush(H, (cost(q, p), q, p, 0, 0))
    cnt = len(F)
    while H and cnt > target:
        c, u, w, a, b = heapq.heappop(H)
        if a != ver[u] or b != ver[w]: continue
        if c > 500: break
        sh = vf[u] & vf[w]
        if not sh or (border[u] and (len(sh) != 1 or not border[w])): continue
        mp = {}; ok = True
        for i in sh:
            x = next(z for z in F[i] if wv[z] == u); y = next(z for z in F[i] if wv[z] == w)
            if mp.setdefault(x, y) != y: ok = False
        if not ok: continue
        rest_ = vf[u] - sh; nu = {wv[z] for i in vf[u] for z in F[i]}; nw = {wv[z] for i in vf[w] for z in F[i]}
        if len((nu & nw) - {u, w}) != len(sh): continue
        for i in rest_:
            f = F[i]; k = next(j for j in range(3) if wv[f[j]] == u)
            if f[k] not in mp: ok = False; break
            p1, p2, pu, pw = P[wv[f[(k + 1) % 3]]], P[wv[f[(k + 2) % 3]]], P[u], P[w]
            e = (p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2])
            def cr(z): d = (z[0] - p1[0], z[1] - p1[1], z[2] - p1[2]); return (e[1] * d[2] - e[2] * d[1], e[2] * d[0] - e[0] * d[2], e[0] * d[1] - e[1] * d[0]), d
            (n0, _), (n1, d1) = cr(pu), cr(pw); l0 = (n0[0] ** 2 + n0[1] ** 2 + n0[2] ** 2) ** .5; l1 = (n1[0] ** 2 + n1[1] ** 2 + n1[2] ** 2) ** .5; ee = max(e[0] ** 2 + e[1] ** 2 + e[2] ** 2, d1[0] ** 2 + d1[1] ** 2 + d1[2] ** 2)
            if l1 < .04 * ee or n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < .35 * l0 * l1 or (maxlen < 5 and ((pw[0] - p1[0]) ** 2 + (pw[1] - p1[1]) ** 2 + (pw[2] - p1[2]) ** 2 > 2.2 * maxlen ** 2 or (pw[0] - p2[0]) ** 2 + (pw[1] - p2[1]) ** 2 + (pw[2] - p2[2]) ** 2 > 2.2 * maxlen ** 2)): ok = False; break
        if not ok: continue
        for i in sh:
            for z in F[i]: vf[wv[z]].discard(i)
            live[i] = False; cnt -= 1
        for i in rest_: F[i] = [mp.get(z, z) if wv[z] == u else z for z in F[i]]; vf[w].add(i)
        vf[u] = set(); Q[w] += Q[u]; ver[u] += 1; ver[w] += 1; push(w)
    return np.array([f for f, l in zip(F, live) if l])

# ---------- 读一件 ----------
def load(name):
    p = X.PARTS[name]; z = np.load(dirof(p) + p['npz']); v = z['v_rest'].astype(float) - [0, SOLE_, 0]; f = z['f'].astype(int); ft = z['ft'].astype(int) if 'ft' in z.files else None; vt = z['vt'].astype(float) if 'vt' in z.files else None; quad = f
    if 'mask' in p:
        m = z[p['mask']].astype(bool); g = p.get('grow', 0)
        for _ in range(g): t = np.zeros(len(v), bool); t[f[m]] = True; m = t[f].any(1) if g > 1 else (t[f].sum(1) >= 2)
        f = f[m]; ft = ft[m] if ft is not None else None
    if f.shape[1] == 4:
        a, b = f[:, [0, 1, 2]], f[:, [0, 2, 3]]; s = np.vstack([a, b]); k = np.vstack([ft[:, [0, 1, 2]], ft[:, [0, 2, 3]]]) if ft is not None else None
    else: s, k = f, ft
    ok = (s[:, 0] != s[:, 1]) & (s[:, 1] != s[:, 2]) & (s[:, 2] != s[:, 0]); s = s[ok]; uv = vt[k[ok]] if k is not None else None
    if uv is None and p['mesh'] != 'gear': p = {**p, 'uv': 'sph'}
    if p.get('uv') == 'sph' and len(s) > 6000: v, s = (np.asarray(a) for a in fast_simplification.simplify(v.astype(np.float32), s.astype(np.int32), target_reduction=1 - 4 * p['tri'] / len(s))); v = v.astype(float)
    if p.get('uv') == 'sph':      # 没有贴图坐标的件：绕竖轴展开
        c = (v.min(0) + v.max(0)) / 2; r = np.ptp(v, axis=0).mean() / 2; d = v - c; th = np.arctan2(d[:, 0], d[:, 2]) / (2 * np.pi); q = th[s]; q = np.where(np.ptp(q, axis=1)[:, None] > .5, np.where(q < 0, q + 1, q), q); uv = np.stack([q * 2 * np.pi * r, v[s][..., 1]], 2)
    d = dict(name=name, p=p, v=v, t=s, uv=uv, vcol=z[p['vcol']] if 'vcol' in p else None, thk=None)
    if 'grid' in p: d['quad'] = quad; d['quv'] = vt[z['ft'].astype(int)]
    n = vnormals(v, s); u = np.unique(s)
    d['n'] = n; return d
def outward(d):
    """面朝外：和最近的身体点的朝外方向比；整件一起翻"""
    k = cKDTree(YB).query(d['v'][d['t']].mean(1))[1]; m = np.cross(d['v'][d['t'][:, 1]] - d['v'][d['t'][:, 0]], d['v'][d['t'][:, 2]] - d['v'][d['t'][:, 0]])
    c = d['v'].mean(0); s = (m * NB_[k]).sum() if d['p']['w'] not in ('foot', 'head', 'bow', 'chest') else (m * (d['v'][d['t']].mean(1) - c)).sum()
    if s < 0: d['t'] = d['t'][:, ::-1].copy(); d['n'] = -d['n']; d['uv'] = d['uv'][:, ::-1].copy() if d['uv'] is not None else None
    return s < 0

# ---------- 权重 ----------
def near(x, n, mask, k=10):
    """抄最近身体点的权重，朝向相反的不要（腋下、两腿之间）"""
    ids = np.where(mask)[0]; d, i = cKDTree(YB[ids]).query(x, k=k); i = ids[i]; w = 1 / (d ** 2 + 1e-4) * (.03 + np.clip((NB_[i] * n[:, None]).sum(2) + .2, 0, 1)); w /= w.sum(1, keepdims=True); return (B.w[:B.nb][i] * w[..., None]).sum(1)
wide = lambda w: np.hstack([w, np.zeros((len(w), NW - w.shape[1]))])
def merge(w, src, dst):
    for s in src: w[:, AI[dst]] += w[:, AI[s]]; w[:, AI[s]] = 0
    return w
def smooth_w(w, t, n, it):
    A = adj(t, n)
    for _ in range(it): w = w * .45 + (A @ w) * .55
    return w
FING = [f + k + s for f in F for k in '123' for s in 'LR']; SK = None
def skirt_rig(d):
    """裙子控制点：每列在布圈的平均半径上，行高 腰下 / 中段 / 裙边；返回 nodes[侧][列][3 行] 和 (点 → 列, 行) 的坐标"""
    v = d['v']; hem = np.percentile(v[:, 1], 3); rows = np.array([.980, (.980 + hem) / 2, hem]); c = v[np.abs(v[:, 1] - rows[1]) < .03].mean(0); ang = lambda x: np.arctan2(np.abs(x[:, 0]), -(x[:, 2] - c[2])); g = np.linspace(0, np.pi, 61); N = np.zeros((2, NC, 3, 3)); av = np.arctan2(v[:, 0], -(v[:, 2] - c[2]))
    def ring(y, a):
        """高度 y、方位 a（-π..π，0 正后）处的平均位置"""
        m = np.abs(v[:, 1] - y) < .022; o = []
        for q in np.atleast_1d(a): w = np.exp(-((av[m] - q + np.pi) % (2 * np.pi) - np.pi) ** 2 / (2 * .10 ** 2)); r = np.hypot(v[m][:, 0], v[m][:, 2] - c[2]); R = (w * r).sum() / w.sum(); o.append([R * np.sin(q), y, c[2] - R * np.cos(q)])
        return np.array(o)
    h = (ring(rows[2], g) + ring(rows[2], -g) * [-1, 1, 1]) / 2; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(h, axis=0), axis=1))]; ca = np.interp(np.linspace(0, s[-1], NC), s, g)
    for r in range(3):
        N[0, :, r] = ring(rows[r], ca); N[1, :, r] = ring(rows[r], -ca)
        for e in (0, NC - 1): m = (N[0, e, r] + N[1, e, r]) / 2; m[0] = 0; N[0, e, r] = N[1, e, r] = m
    return N, rows, lambda x: (np.interp(ang(x), ca, np.arange(NC)), np.interp(-x[:, 1], -rows, [0, 1, 2]), x[:, 0] >= 0)
def bilinear(W_, a, r, L, k, r0=0, nr=3):
    """按（列, 行）把 k 份权重分给控制点"""
    c0 = np.minimum(a.astype(int), NC - 2); q0 = np.minimum(r.astype(int), nr - 2); fa, fr = a - c0, r - q0; i = np.arange(len(a))
    for dc, dr, ww in ((0, 0, (1 - fa) * (1 - fr)), (1, 0, fa * (1 - fr)), (0, 1, (1 - fa) * fr), (1, 1, fa * fr)): np.add.at(W_, (i, 52 + 2 + (np.where(L, 0, NC) + c0 + dc) * 6 + r0 + q0 + dr), ww * k)
    return W_
def weights(d):
    p, v, n, t = d['p'], d['v'], d['n'], d['t']; k = p['w']; N = len(v); arm_ = gw('uparm', 'loarm', 'hand', *F); leg_ = gw('thigh', 'calf', 'foot', 'toe'); one = lambda b: (lambda w: (w.__setitem__((slice(None), AI[b]), 1.), w)[1])(np.zeros((N, NW)))
    if k in ('head', 'chest'): return one(k)
    if k == 'body':      # 身体自己的点，号没变
        return wide(B.w[:B.nb].copy())
    if k == 'torso': w = near(v, n, (leg_ < .25) & (gw('hand', *F, 'head') < .2)); w = merge(w, FING + ['handL', 'handR', 'footL', 'footR', 'toeL', 'toeR', 'calfL', 'calfR'], 'hips') if False else w; w = wide(w); w = merge(w, ['thighL', 'thighR'], 'hips'); w = merge(w, ['head'], 'neck'); return smooth_w(w, t, N, 14) if N > 1500 else w
    if k == 'belt': w = wide(near(v, n, (leg_ < .2) & (arm_ < .1), 24)); w = merge(w, ['thighL', 'thighR'], 'hips'); return w
    if k == 'skirt':
        nodes, rows, co = SK; w = wide(near(v, n, (leg_ < .2) & (arm_ < .1), 24)); w = merge(w, ['thighL', 'thighR'], 'hips'); a, r, L = co(v); s = sm((1.045 - v[:, 1]) / .06); w *= (1 - s)[:, None]; return bilinear(w, a, r, L, s)
    if k == 'shorts': w = wide(near(v, n, (gw('hips', 'thigh', 'spine1') > .5) & (arm_ < .1), 8)); w = merge(w, ['spine1', 'spine2'], 'hips'); w = merge(w, ['calfL'], 'thighL'); w = merge(w, ['calfR'], 'thighR'); return smooth_w(w, t, N, 6)
    if k == 'leg': s = 'L' if v[:, 0].mean() > 0 else 'R'; w = wide(near(v, n, (gw('calf' + s, 'foot' + s, 'toe' + s, 'thigh' + s) > .9), 8)); return smooth_w(w, t, N, 4)
    if k == 'foot':
        w = np.zeros((N, NW)); L = v[:, 0] > 0
        for s, m in (('L', L), ('R', ~L)): ft, to = P0[AI['foot' + s]], P0[AI['toe' + s]]; e = to - ft; e[1] = 0; e /= np.linalg.norm(e); a = sm(((v[m] - to) @ e + .022) / .044); w[np.where(m)[0], AI['toe' + s]] = a; w[np.where(m)[0], AI['foot' + s]] = 1 - a
        return w
    if k == 'bow': c = d['pivot']; w = one('chest'); a = .9 * sm((np.linalg.norm(v - c, axis=1) - .012) / .07); w[:, AI['chest']] -= a; w[:, AI['yoke']] = a; return w
    raise ValueError(k)

# ---------- 每件：展开、减面 ----------
def charts(d):
    """逐角贴图坐标 → 米；分出一片片（岛）。输出 楔：点号 wv、米坐标 wq、片号 wc，逐角楔号 F"""
    p, v, t, uv = d['p'], d['v'], d['t'], d['uv']; e1, e2 = v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]; d1, d2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]; den = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]; g = np.abs(den) > 1e-12; r = 1 / np.where(g, den, 1); du = np.linalg.norm((e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * r[:, None], axis=1)[g]; dv = np.linalg.norm((e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * r[:, None], axis=1)[g]
    mu = np.array([np.median(du), np.median(dv)]); mu = np.array([p['per']] * 2) if 'per' in p else mu; mu = np.array([1., 1.]) if p.get('uv') == 'sph' else mu; q = uv * mu; d['mu'] = mu; sec = np.zeros(len(t), int)
    if 'split' in p: u = q[..., 0].mean(1); a, b = q[..., 0].min(), q[..., 0].max(); sec = np.minimum(((u - a) / (b - a) * p['split']).astype(int), p['split'] - 1)
    key = np.stack([t.ravel(), np.round(q[..., 0].ravel() / 2e-5), np.round(q[..., 1].ravel() / 2e-5), np.repeat(sec, 3)], 1).astype(np.int64); _, i, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); FW = inv.ravel().reshape(-1, 3); wv = t.ravel()[i]; wq = q.reshape(-1, 2)[i]; wu = uv.reshape(-1, 2)[i]
    G = sp.coo_matrix((np.ones(len(FW) * 2), (np.r_[FW[:, 0], FW[:, 0]], np.r_[FW[:, 1], FW[:, 2]])), shape=(len(wv),) * 2); wc = sp.csgraph.connected_components(G, directed=False)[1]; d.update(F=FW, wv=wv, wq=wq, wu=wu, wc=wc); return d
def reduce_(d):
    p = d['p']
    if 'grid' in p:      # 规整网格：按行抽
        nc, keep = p['grid']; qd, quv = d['quad'], d['quv']; nr = len(d['v']) // nc - 1; look = {}
        for i, (f, u) in enumerate(zip(qd, quv)):
            for a, b in zip(f, u): look[(i // nc, i % nc, int(a))] = b
        rr = np.unique(np.round(np.linspace(0, nr, keep)).astype(int)); W3 = {}; key = {}; FL = []
        for (vv, q), i in zip(zip(d['wv'], d['wq']), range(len(d['wv']))): key.setdefault(int(vv), []).append(i)
        def wedge(vi, u, cu):      # 找同一点里、和这块布在同一片的那个楔
            c = key[vi]; q = u * d['mu']; return min(c, key=lambda i: np.abs(d['wq'][i] - q).sum() + (0 if d['wc'][i] == cu else 1e-3))
        qc = {}; nq = len(qd)
        for i in range(nq): qc[i] = None
        T = d['F']; first = T[:, 0]; triq = np.r_[np.arange(nq), np.arange(nq)][:len(T)]
        for i, w in zip(triq, first): qc[int(i)] = d['wc'][w]
        for a, b in zip(rr[:-1], rr[1:]):
            for c in range(nc):
                qa, qb = a * nc + c, (b - 1) * nc + c; cu = qc[qa]; f, fb = [int(x) for x in qd[qa]], [int(x) for x in qd[qb]]; o = []
                for x in f:
                    if x // nc == a: o.append(wedge(x, look[(a, c, x)], cu))
                    else: y = x + (b - a - 1) * nc; o.append(wedge(y, look[(b - 1, c, y)], cu))
                FL += [[o[0], o[1], o[2]], [o[0], o[2], o[3]]]
        FL = np.array(FL)
        if d['flip']: FL = FL[:, ::-1]
        return FL
    return qem(d['v'], d['F'], d['wv'], p['tri'], p.get('maxlen', 9.))
def job(name):
    d = load(name); d['flip'] = outward(d); p = d['p']
    if d['uv'] is not None: charts(d); d['L'] = reduce_(d)
    elif p.get('tri'):      # 没有贴图坐标：普通减面，再从高模抄法线
        n0 = len(d['t']); keep = min(.999, p['tri'] / n0); v2, t2 = (d['v'], d['t']) if keep > .99 else fast_simplification.simplify(d['v'].astype(np.float32), d['t'].astype(np.int32), target_reduction=1 - keep, agg=3); d['lv'], d['lt'] = np.asarray(v2, float), np.asarray(t2)
    say('  ', name, len(d['t']), '→', len(d['L']) if 'L' in d else len(d['lt'])); return d

# ---------- 贴图坐标排布 ----------
def pack(rects, g=128):
    """rects: [(宽, 高)]（米，已含边）→ 正方形边长和每块位置"""
    s = np.array(rects); A = max(s.max() * 1.0001, np.sqrt((s[:, 0] * s[:, 1]).sum()) * 1.02)
    while True:
        occ = np.zeros((g * 2, g * 2), bool); N = g * 2; o = [None] * len(s); ok = True
        for k in np.argsort(-s.max(1) - s.min(1) * .2):
            a, b = np.ceil(s[k] / A * N).astype(int); a, b = min(a, N), min(b, N); I = np.pad(occ.cumsum(0).cumsum(1), ((1, 0), (1, 0))); Z = I[b:, a:] - I[:-b, a:] - I[b:, :-a] + I[:-b, :-a]; f = np.argwhere(Z == 0)
            if not len(f): ok = False; break
            y, x = f[0]; occ[y:y + b, x:x + a] = True; o[k] = np.array([x, y]) / N
        if ok: return A, o
        A *= 1.02
def layout(D, pad=.008):
    """一个网格里所有件的岛一起排；写回 d['wuv']（0..1）"""
    R, K = [], []
    for d in D:
        s = d['p'].get('dens', 1.); d['s'] = s
        for c in range(d['wc'].max() + 1): m = d['wc'] == c; a, b = d['wq'][m].min(0), d['wq'][m].max(0); rot_ = (b - a)[1] > (b - a)[0] * 1.0; sz = (b - a) * s; R.append((sz[::-1] if rot_ else sz) + pad); K.append((d, m, a, rot_, s))
    A, o = pack(R)
    for d in D: d['wuv'] = np.zeros_like(d['wq'])
    for (d, m, a, rt, s), p in zip(K, o): q = (d['wq'][m] - a) * s; q = q[:, ::-1] if rt else q; d['wuv'][m] = p + (q + pad / 2) / A
    say('贴图边长 %.2f 米' % A, '岛', len(R)); return A
def texel(img, u, tile=False):
    H, W_ = img.shape[:2]; x, y = u[:, 0] * W_ - .5, (1 - u[:, 1]) * H - .5; md = 'grid-wrap' if tile else 'nearest'; return map_coordinates(img, [y, x], order=1, mode=md) if img.ndim == 2 else np.stack([map_coordinates(img[..., c], [y, x], order=1, mode=md) for c in range(img.shape[2])], 1)
hexl = lambda h: unsrgb(np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]))
def plaid(q, per=.196):
    """浅蓝格子：底色天空蓝偏灰，白色粗细条，一道藏青细线。q 摊平的布（米），两褶一循环"""
    G, WH, NV = hexl('a9c4dd'), hexl('f4f7fa'), hexl('2b3f66'); c = np.tile(G, (len(q), 1)); fp = .0009
    bars = [(.30, .150, WH, .62), (.30, .030, G * .82, .55), (.47, .020, WH, .80), (.13, .020, WH, .80), (.80, .012, NV, .80), (.86, .020, WH, .45)]
    for ax in (0, 1):
        x = q[:, ax] / per % 1
        for at, w, col, k in bars: e = np.abs((x - at + .5) % 1 - .5) * per; m = np.clip((w * per / 2 - e) / fp + .5, 0, 1) * k * (.82 if ax else 1.); c = c + (col - c) * m[:, None]
    return c * .92
def bake(D, res):
    """布：颜色、法线、遮蔽粗糙绒"""
    C, NM, ORM, HT = np.zeros((res, res, 3), np.float32), np.zeros((res, res, 3), np.float32), np.zeros((res, res, 3), np.float32), np.zeros((res, res), np.float32); NM[..., 2] = 1; ORM[:] = (1, .7, 0); FULL = np.zeros((res, res), bool); A = D[0]['A']
    for d in D:
        p = d['p']; wv = d['wv']; H, ok = draw(d['wuv'], d['F'], np.hstack([d['nh'][wv], d['ao'][wv, None], d['wu'], d['wq']]), res); L, ok2 = draw(d['wuv'], d['L'], np.hstack([d['nl'][wv], d['tl']]), res); m = ok & ok2; h, l = H[m], L[m]; N = norm(l[:, :3]); T = l[:, 3:6]; T = norm(T - N * (N * T).sum(1, keepdims=True)); Bn = np.cross(N, T) * np.sign(l[:, 6:7]); n = norm(h[:, :3])
        NM[m] = np.stack([(n * T).sum(1), (n * Bn).sum(1), np.maximum((n * N).sum(1), .25)], 1); u, q = h[:, 4:6], h[:, 6:8]; dd = dirof(p); tx = p.get('tex')
        if tx == 'plaid': col = plaid(q, p['per'])
        elif tx == 'rib': col = np.tile(np.array(p['color']), (len(q), 1)) * (1 - .10 * (.5 - .5 * np.cos(q[:, 0] / .0028 * 2 * np.pi)))[:, None]
        elif tx: im = unsrgb(np.asarray(Image.open(dd + tx + '_c.png').convert('RGB'), np.float32) / 255); col = texel(im, u, 'per' in p)
        else: col = np.tile(np.array(p['color']), (len(q), 1))
        if 'mul' in p: col = col * np.array(p['mul'])
        C[m] = col; hh = np.zeros(len(q))
        if p.get('bump'): im = np.asarray(Image.open(dd + p['bump'] + '_h.png'), np.float32) / 65535; hh = (texel(im, u, 'per' in p or p['w'] == 'leg') - .5) * .006
        HT[m] = hh * p.get('bumpk', 1.) * d['s']; ORM[m] = np.stack([.16 + .84 * np.clip(h[:, 3], 0, 1), np.full(len(q), p['rough']), np.full(len(q), p.get('fuzz', 0) * 4)], 1); FULL |= m
    px = res / A; hd = dilate(HT[..., None], FULL)[..., 0]; gy, gx = np.gradient(hd * px); NM[..., 0] -= gx * NM[..., 2]; NM[..., 1] -= gy * NM[..., 2]; NM = norm(dilate(norm(NM), FULL, 12)); return dilate(C, FULL, 12), NM, dilate(ORM, FULL, 12), FULL
def save(a, name, q=90): Image.fromarray(np.uint8(np.clip(a * 255 + .5, 0, 255))).save(OUT + name + '.webp', quality=q, method=6)

# ---------- 头发（占位：gal/hair.py 的长发，按头的大小换到新身体上） ----------
def hair_part():
    p = X.PARTS['hair']; dd = dirof(p); z = np.load(dd + p['npz']); js = json.load(open(dd + p['json'])); old = np.load(dd + p['body']); iH = IDX['head']; o = pose(old['J0'], old['G0'], old['v0'], old['w'], rest()); dy = -o[2][:int(old['nb']), 1].min(); J1 = o[0][iH] + [0, dy, 0]; hw = old['w'][:int(old['nb']), iH] > .9; yo = o[2][:int(old['nb'])][hw] + [0, dy, 0]
    yn = YB[B.w[:B.nb, iH] > .9]; k = np.ptp(yn[:, 1]) / np.ptp(yo[:, 1]) * 1.02; c0, c1 = (yo.min(0) + yo.max(0)) / 2, (yn.min(0) + yn.max(0)) / 2; to = lambda x: (np.asarray(x) - c0) * k + c1; t = z['f'][z['m_hair']]; v = to(z['v']); say('头发缩放 %.3f' % k)
    nodes = np.zeros((2, NC, 3, 3))
    for c in js['chains']:
        i = np.array(c['flat']) if 'flat' in c else None; P = np.array(c['pos'] if 'pos' in c else c['nodes'])
        for f, q in zip(i, P): nodes[f // 54, f % 54 // 6, f % 6 - 3] = to(q)
    nodes[1, 0] = nodes[0, 0]; w = np.zeros((len(v), NW)); bn = [str(b) for b in z['bones']]
    for a in range(4): np.add.at(w, (np.arange(len(v)), np.array([AI[b] for b in bn])[z['wi'][:, a]]), z['ww'][:, a])
    # 肩窄了、衣服换了：压进衣服里的发丝往外推
    cl = np.vstack([d['v'] for d in S if d['p']['w'] in ('torso',) and len(d['v']) > 1500]); cn = np.vstack([d['n'] for d in S if d['p']['w'] in ('torso',) and len(d['v']) > 1500]); K = cKDTree(cl)
    def out(x, g):
        for _ in range(3): d_, i = K.query(x, k=6); h = ((x[:, None] - cl[i]) * cn[i]).sum(2).min(1); m = (d_[:, 0] < .06) & (h < g); x = x + norm(cn[i].mean(1)) * np.where(m, g - h, 0)[:, None]
        return x
    s = v[:, 1] < P0[AI['neck'], 1] + .03; v[s] = out(v[s], .006 + .010 * z['aux'][s, 3]); nodes[:, :, 1:] = out(nodes[:, :, 1:].reshape(-1, 3), .012).reshape(2, NC, 2, 3); nodes[1, 0] = nodes[0, 0]
    u = np.unique(t); re = -np.ones(len(v), int); re[u] = np.arange(len(u)); im = Image.open(dd + p['tex']); im.save(OUT + 'gal_hair.webp', quality=88, method=6, exact=True)
    return dict(x=v[u], n=norm(z['n'][u]), t=np.hstack([norm(z['t'][u]), np.ones((len(u), 1))]), uv=np.stack([z['uv'][u, 0], 1 - z['uv'][u, 1]], 1), w=w[u], aux=z['aux'][u], tri=re[t]), nodes, int(js['core']), to(js['hoodPivot'])

# ---------- 主流程 ----------
if __name__ == '__main__':
    names = [k for k in X.PARTS if k != 'hair']; say('件', len(names))
    with ProcessPoolExecutor(6) as ex: S = list(ex.map(job, names))
    by = {d['name']: d for d in S}; SK = skirt_rig(by['skirt']); say('裙子行高', SK[1].round(3).tolist()); kn = by.get('knot') or by.get('bow'); piv = kn['v'].mean(0) if kn else np.array([0, 1.36, .07])
    cloud = [YB]
    for d in S: cloud += [d['v'], d['v'][d['t']].mean(1)]
    cloud = np.vstack(cloud); GH = .0055; GL = cloud.min(0) - .03; G_ = np.zeros(np.ceil((cloud.max(0) + .03 - GL) / GH).astype(int), bool); G_[tuple(((cloud - GL) / GH).astype(int).T)] = True; gr = np.arange(96) + .5; ph = np.arccos(1 - 2 * gr / 96); th = np.pi * (1 + 5 ** .5) * gr; DIR = np.stack([np.cos(th) * np.sin(ph), np.cos(ph), np.sin(th) * np.sin(ph)], 1); aof = lambda x, n: ao_march(np.ascontiguousarray(x, np.float64), np.ascontiguousarray(n, np.float64), G_, GL, GH, DIR, .14)
    for d in S:
        d['pivot'] = piv; d['w'] = weights(d); d['w'] /= d['w'].sum(1, keepdims=True); A = adj(d['t'], len(d['v'])); ao = aof(d['v'] + d['n'] * .002, d['n']); d['ao'] = A @ (A @ ao); d['nh'] = d['n']; n = d['n'].copy()
        for _ in range(3): n = norm(n * .5 + A @ n)
        d['nl'] = n
    say('权重和遮蔽'); MESH = {}; TEX = {}
    for mesh, res in (('coat', RES), ('skin', SRES)):
        D = [d for d in S if d['p']['mesh'] == mesh]; A = layout(D); acc = {k: [] for k in ('x', 'n', 't', 'uv', 'w', 'q', 'aux')}; tri = []; o = 0
        for d in D:
            d['A'] = A; d['tl'] = tangents(d['v'][d['wv']], d['nl'][d['wv']], d['wuv'], d['L']); u = np.unique(d['L']); re = -np.ones(len(d['wv']), int); re[u] = np.arange(len(u)) + o; o += len(u); tri.append(re[d['L']]); i = d['wv'][u]; p = d['p']
            aux = np.tile([.3, p.get('fuzz', 0) * 4, 0, p.get('cloth', 0) / 12], (len(u), 1)) if mesh == 'coat' else np.stack([d['ao'][i], np.zeros(len(u))], 1)
            for k, a in zip(acc, (d['v'][i], d['nl'][i], d['tl'][u], d['wuv'][u], d['w'][i], d['wq'][u], aux)): acc[k].append(a)
        M = {k: np.vstack(a) for k, a in acc.items()}; M['tri'] = np.vstack(tri); MESH[mesh] = M; M['uv'] = np.clip(M['uv'], 0, 1)
        if mesh == 'coat': C, NM, ORM, full = bake(D, res); save(srgb(C), 'gal_c', 88); save(NM * .5 + .5 + np.random.RandomState(1).uniform(-.5, .5, NM.shape) / 255, 'gal_n', 91); save(ORM, 'gal_orm', 86); say('布贴图，占用 %.2f' % full.mean())
        else:
            C, SN, full = np.zeros((res, res, 3), np.float32), np.zeros((res, res, 3), np.float32), np.zeros((res, res), bool); SN[:] = (0, 0, 1); C[:] = X.PARTS['neck']['color'] if 'neck' in X.PARTS else (.8, .56, .46)
            for d in D:
                p = d['p']; wv = d['wv']; col = np.asarray(d['vcol'], float) if d['vcol'] is not None else np.tile(np.array(p['color'], float), (len(d['v']), 1)); H, a = draw(d['wuv'], d['F'], np.hstack([d['nh'][wv], col[wv], d['wu']]), res); L, b = draw(d['wuv'], d['L'], np.hstack([d['nl'][wv], d['tl']]), res); m = a & b; h, l = H[m], L[m]; N = norm(l[:, :3]); T = l[:, 3:6]; T = norm(T - N * (N * T).sum(1, keepdims=True)); Bn = np.cross(N, T) * np.sign(l[:, 6:7]); n = norm(h[:, :3]); SN[m] = np.stack([(n * T).sum(1) * .5 + .5, (n * Bn).sum(1) * .5 + .5, np.full(len(n), p['rough'])], 1); C[m] = h[:, 3:6]; full |= m
                if p.get('tex'): im = unsrgb(np.asarray(Image.open(dirof(p) + p['tex']).convert('RGB'), np.float32) / 255); C[m] = texel(im, h[:, 6:8])
            C = dilate(C, full, 12); SN = np.where(full[..., None], SN, (.5, .5, .48)); SN = dilate(SN, full, 12); save(srgb(C), 'gal_skin', 90); save(SN.reshape(res // 2, 2, res // 2, 2, 3).mean((1, 3)), 'gal_skin_n', 90); say('皮贴图，占用 %.2f' % full.mean())
    g = {k: [] for k in ('x', 'n', 'w', 'c', 'q', 'm')}; tri = []; o = 0
    for d in S:
        p = d['p']
        if p['mesh'] != 'gear': continue
        x, t = d['lv'], d['lt']; k = cKDTree(d['v']); di, i = k.query(x, k=4); q = 1 / (di + 1e-5); q /= q.sum(1, keepdims=True); ln = vnormals(x, t); hn = d['n'][i]; hn = hn * (np.sign((hn * ln[:, None]).sum(2, keepdims=True)) > 0); n = norm((hn * q[..., None]).sum(1) + ln * .15); w = (d['w'][i] * q[..., None]).sum(1); ao = (d['ao'][i] * q).sum(1)
        for a, b in zip(g, (x, n, w, np.hstack([np.tile(np.array(p['color'], float), (len(x), 1)), .15 + .85 * ao[:, None]]), x, np.tile([p['rough'], p['kind']], (len(x), 1)))): g[a].append(b)
        tri.append(t + o); o += len(x)
    MESH['gear'] = {k: np.vstack(a) for k, a in g.items()}; MESH['gear']['tri'] = np.vstack(tri); MESH['hair'], HN, core, hoodP = hair_part()

    # ---------- 写文件 ----------
    blob = bytearray(); nodes = np.concatenate([SK[0], HN], 2); js = dict(bones=ALL, parents=[int(q) for q in B.par], bindPos=np.round(P0, 5).tolist(), bindRot=np.round(Rotation.from_matrix(R0).as_quat(), 6).tolist(), hoodPivot=np.round(hoodP, 4).tolist(), yokePivot=np.round(piv, 4).tolist(), sole=SOLE_, skirt=dict(cols=NC, rows=np.round(np.r_[SK[1], HN[0, 0, :, 1]], 4).tolist(), split=3, nodes=np.round(nodes, 4).tolist()), tex=dict(c='gal_c.webp', n='gal_n.webp', orm='gal_orm.webp', skin='gal_skin.webp', skin_n='gal_skin_n.webp', hair='gal_hair.webp'), plaid=dict(per=.196), meshes={})
    def put(name, attr, a, dt, nm=False):
        a = np.asarray(a); s = 1 if a.ndim == 1 else a.shape[1]
        if nm: a = np.round(np.clip(a, -1 if dt[-2] == 'i' else 0, 1) * {'|i1': 127, '|u1': 255, '<i2': 32767, '<u2': 65535}[dt])
        blob.extend(b'\0' * (-len(blob) % 4)); js['meshes'].setdefault(name, dict(attr={}))['attr'][attr] = dict(off=len(blob), n=int(a.size), size=s, type=dt.strip('|<'), norm=nm); blob.extend(a.astype(dt).tobytes())
    p4 = lambda a: np.hstack([a, np.zeros((len(a), 1))])
    for k, M in MESH.items():
        i4 = np.argsort(-M['w'], 1)[:, :4]; w4 = np.take_along_axis(M['w'], i4, 1); w4 = np.round(w4 / w4.sum(1, keepdims=True) * 255); w4[:, 0] += 255 - w4.sum(1); M['i4'], M['w4'] = i4, w4; put(k, 'position', M['x'], '<f4'); put(k, 'normal', p4(M['n']), '<i2', True); put(k, 'skinIndex', i4, '|u1'); put(k, 'skinWeight', w4 / 255, '|u1', True); put(k, 'index', M['tri'].astype(np.uint32).ravel(), '<u4' if len(M['x']) > 65535 else '<u2')
        if k in ('coat', 'skin', 'hair'): put(k, 'tangent', M['t'], '<i2', True); put(k, 'uv', M['uv'], '<u2', True)
        if k == 'coat': put(k, 'metre', M['q'], '<f4'); put(k, 'aux', M['aux'], '|u1', True); put(k, 'fold', np.zeros((len(M['x']), 4)), '|u1', True)
        if k == 'gear': put(k, 'color', M['c'], '<u2', True); put(k, 'metre', M['q'], '<f4'); put(k, 'aux', M['m'] / 2, '<u2', True)
        if k == 'skin': put(k, 'aux', M['aux'], '<u2', True)
        if k == 'hair': put(k, 'aux', M['aux'], '|u1', True); js['meshes'][k]['core'] = core
        assert np.isfinite(M['x']).all() and np.isfinite(M['n']).all() and M['tri'].max() < len(M['x']); say(k, '点', len(M['x']), '三角', len(M['tri']))
    open(OUT + 'gal.bin', 'wb').write(blob); json.dump(js, open(OUT + 'gal.json', 'w')); np.savez(ROOT + 'mesh.npz', **{f'{k}_{a}': M[a] for k, M in MESH.items() for a in ('x', 'tri', 'w', 'n') + (('uv',) if k != 'gear' else ('c',))}, P0=P0, nodes=nodes)
    gx = MESH['gear']; mw = gx['w'][:, [AI[b] for b in ('footL', 'footR', 'toeL', 'toeR')]].sum(1); low = gx['x'][:, 1] < gx['x'][:, 1].min() + .008; so = low & (mw > .8); say('鞋底点', int(so.sum()), '前后', (gx['x'][so, 2].min() if so.any() else 0, gx['x'][so, 2].max() if so.any() else 0), '最低', gx['x'][:, 1].min())
    say('三角合计', sum(len(M['tri']) for M in MESH.values()), '字节', {f: os.path.getsize(OUT + f) for f in sorted(os.listdir(OUT))})
