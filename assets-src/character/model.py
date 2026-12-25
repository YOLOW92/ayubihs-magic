"""拼装导出：低模、权重、下摆控制点、烘焙贴图。产物 $OUT/model.{json,bin} 和 webp，预览网格写回 work/。"""
from parts import *
import creases, armpit
from numba import njit, prange
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates
from PIL import Image
import json, os, scipy.sparse as sp
OUT = '/content/out/char/model/'; os.makedirs(OUT, exist_ok=True); RES = 2048
rs = np.random.RandomState(5); sm = lambda a: (lambda t: t * t * (3 - 2 * t))(np.clip(a, 0, 1))
P0, R0, _ = pose(JB, G0B, V0[:NBV], wb, REST); P0[:, 1] += DY; ALL = NAMES + ['hood', 'yoke']; NH = 9; ROWS = [.50, .60, .70, .80, .95, 1.105]
for s in 'LR':
    for c in range(NH):
        for r in range(len(ROWS)): ALL.append(f'sk{s}{c}_{r}')
AI = {n: i for i, n in enumerate(ALL)}
def nrmz(v): return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)
def tnorm(x, t):
    n = np.zeros_like(x); m = np.cross(x[t[:, 1]] - x[t[:, 0]], x[t[:, 2]] - x[t[:, 0]]); [np.add.at(n, t[:, k], m) for k in range(3)]; return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-15)
def lap(t, n):
    e = np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); e = np.vstack([e, e[:, ::-1]]); A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr(); A.data[:] = 1; return sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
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
    """按重心插值把顶点属性画进贴图；uv 是像素坐标"""
    H, W_ = mask.shape; K = A.shape[1]
    for i in range(len(t)):
        a, b, c = uv[t[i, 0]], uv[t[i, 1]], uv[t[i, 2]]; den = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(den) < 1e-12: continue
        x0, x1 = max(0, int(np.floor(min(a[0], b[0], c[0]) - 1))), min(W_ - 1, int(np.ceil(max(a[0], b[0], c[0]) + 1))); y0, y1 = max(0, int(np.floor(min(a[1], b[1], c[1]) - 1))), min(H - 1, int(np.ceil(max(a[1], b[1], c[1]) + 1)))
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                px, py = x + .5, y + .5; v = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / den; w = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / den; u = 1 - v - w; m = min(u, v, w)
                if m >= -.6 / (abs(den) ** .5) and (mask[y, x] < m or m >= 0):
                    if m >= 0 or mask[y, x] < 0:
                        mask[y, x] = max(m, 0) if m >= 0 else m
                        for k in range(K): out[y, x, k] = u * A[t[i, 0], k] + v * A[t[i, 1], k] + w * A[t[i, 2], k]
def dilate(img, mask, r=6):
    d, i = distance_transform_edt(~mask, return_indices=True); return np.where((d < r)[..., None], img[i[0], i[1]], img)
def nrmz(v): return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)
def top4(w):
    i = np.argsort(-w, 1)[:, :4]; v = np.take_along_axis(w, i, 1); return i, v / v.sum(1, keepdims=True)

# ---------- 雨衣 ----------
hi = Garment(.006); xh = np.load(W + 'coat_hi.npz')['v']; orient(hi, xh); Ah = lap(hi.tri, hi.nv); xh = xh * .5 + (Ah @ xh) * .5; nh = tnorm(xh, hi.tri); xs = xh.copy()
for _ in range(40): xs = xs * .4 + (Ah @ xs) * .6
ns = tnorm(xs, hi.tri); lo = Garment(.0152); xl = transfer(hi, xh, lo); orient(lo, xl); wb_ = lo.field(lambda k, p: np.exp(-((p[:, 1] - WAIST) / .042) ** 4) * sm((.33 - np.abs(p[:, 0])) / .04) if k == 'back' else np.zeros(len(p))); xsl = transfer(hi, xs, lo); nsl = transfer(hi, ns, lo); xl = xl + wb_[:, None] * ((xsl - xl) * .75 - nrmz(nsl) * .012)     # 腰带下面的褶压平一点
nl = tnorm(xl, lo.tri); Al = lap(lo.tri, lo.nv); print('雨衣 高', hi.nv, len(hi.tri), '低', lo.nv, len(lo.tri))
kind = np.array([''] * lo.nv, dtype='U6'); pc = np.zeros((lo.nv, 2))
for k in ('yoke', 'hoodL', 'hoodR', 'strip', 'sbL', 'sfL', 'sbR', 'sfR', 'frontL', 'frontR', 'backL', 'backR'): p = lo.pan[k]; i = lo.map[p[0]]; kind[i] = p[3]; pc[i] = p[1]
armw = gw('uparm', 'loarm', 'hand', *F); tors = armw < .35; legs = gw('thigh', 'calf', 'foot', 'toe')
def near(x, mask, k=8):
    ids = np.where(mask)[0]; y = bodyv[ids]; d, i = cKDTree(y).query(x, k=k); w = 1 / (d ** 2 + 1e-4); w /= w.sum(1, keepdims=True); return (wb[ids][i] * w[..., None]).sum(1)
_, _, bodyv = pose(JB, G0B, V0[:NBV], wb, REST); bodyv[:, 1] += DY
isS = np.isin(kind, ['sb', 'sf']); w0 = np.zeros((lo.nv, len(NAMES))); w0[~isS] = near(xl[~isS], tors & (legs < .3)); w0[isS] = near(xl[isS], legs < .1)
ix = lambda n: AI[n]
for s in 'LR':                                                     # 手和手指的权重大半并到前臂，袖口不跟手腕折死
    hs = sum(w0[:, ix(n)] for n in ['hand' + s] + [f + k + s for f in F for k in '123'])
    for n in [f + k + s for f in F for k in '123']: w0[:, ix(n)] = 0
    w0[:, ix('loarm' + s)] += hs * .55; w0[:, ix('hand' + s)] = hs * .45      # 袖口随手腕偏一点，不然反手时袖口戳进掌心
for _ in range(22): w0 = w0 * .45 + (Al @ w0) * .55
w = np.zeros((lo.nv, len(ALL))); w[:, :len(NAMES)] = w0
hd = np.isin(kind, ['hood', 'strip']); wh = np.where(hd, sm((xl[:, 1] - 1.475) / .115), 0); body_h = w.copy(); body_h[:, ix('chest')] += body_h[:, ix('head')]; body_h[:, ix('head')] = 0; w = np.where(hd[:, None], body_h, w) * (1 - wh)[:, None]; w[:, AI['hood']] += wh
rl = np.vstack([dict(lo.raw['back'])['rag'], dict(lo.raw['back'])['rag'] * [-1, 1]]); yk = kind == 'yoke'; wy = np.where(yk, sm((pc[:, 1] - .09) / .2) * sm(cKDTree(resample(dict(lo.raw['back'])['rag'], 300)).query(np.stack([np.abs(pc[:, 0]), pc[:, 1]], 1))[0] / .09), 0); w *= (1 - wy)[:, None]; w[:, AI['yoke']] += wy
sd = dict(lo.raw['back'])['side']
def grid_coord(k, x, y):
    xx = np.interp(y, sd[:, 1], sd[:, 0]); a = np.clip(np.abs(x) / xx, 0, 1) * .5; return a if k == 'back' else 1 - a
for k in ('backL', 'backR', 'frontL', 'frontR'):
    p = lo.pan[k]; i = lo.map[p[0]]; x, y = p[1][:, 0], p[1][:, 1]; sg = 1 if k[-1] == 'L' else -1; a = grid_coord(p[3], np.maximum(x * sg, 0), y) * (NH - 1); ws = sm((y - .24) / .25); r = np.interp(y, ROWS, np.arange(len(ROWS))); c0 = np.minimum(a.astype(int), NH - 2); r0 = np.minimum(r.astype(int), len(ROWS) - 2); fa, fr_ = a - c0, r - r0
    m = ws > 0; j = i[m]; w[j] *= (1 - ws[m])[:, None]; g_ = np.zeros((m.sum(), len(ALL))); q = np.arange(m.sum())
    for dc, dr, ww in ((0, 0, (1 - fa) * (1 - fr_)), (1, 0, fa * (1 - fr_)), (0, 1, (1 - fa) * fr_), (1, 1, fa * fr_)): np.add.at(g_, (q, [AI[f'sk{k[-1]}{c}_{rr}'] for c, rr in zip(c0[m] + dc, r0[m] + dr)]), ww[m])
    w[j] += g_ * ws[m][:, None]
w /= w.sum(1, keepdims=True); w = armpit.soften(xl, w, ALL, p=1.45, clav=.7, lim=w[:, AI['hood']] < .05)      # 胸前靠腋下的布留在胸上，手臂前伸时不整块翘起来
def surf(k, q, X):
    """纸样坐标处取高模上的值；k 是片名"""
    p = hi.pan[k]; t, b, _ = locate(p[1], p[2], q); return (X[hi.map[p[0]]][p[2][t]] * b[..., None]).sum(1)
def surf_lo(k, q, X): p = lo.pan[k]; t, b, _ = locate(p[1], p[2], q); return (X[lo.map[p[0]]][p[2][t]] * b[..., None]).sum(1)
nodes = np.zeros((2, NH, len(ROWS), 3))
for si, s in enumerate('LR'):
    for c in range(NH):
        a = c / (NH - 1); k = 'back' if a <= .5 else 'front'; y = np.array(ROWS); xx = np.interp(y, sd[:, 1], sd[:, 0]) * (a if a <= .5 else 1 - a) * 2 * (1 if s == 'L' else -1); nodes[si, c] = surf(k + s, np.stack([xx, y], 1), xs)
xh, xs, xl = (armpit.flatten(q) for q in (xh, xs, xl)); nh, ns, nl = tnorm(xh, hi.tri), tnorm(xs, hi.tri), tnorm(xl, lo.tri)      # 布料解算出来的前胸两侧各鼓一只包，出掌时像衣服里塞了盘子：压平三厘米。下摆控制点在这之前取，不变

# 贴图布局：每片一个矩形，米为单位
AR = {}
def lay(k, p):
    if k[:2] in ('sb', 'sf'): m = 1 if k[2] == 'L' else -1; return np.stack([p @ (AN * [m, 1]), p @ (AD * [m, 1])], 1)
    return p
HL = lo.pan['strip'][1][:, 1].max(); PATCH = {   # 名: (片, 纸样矩形 x0 x1 y0 y1, 厚, 网格)
    'strap': ('back', (-.330, .330, WAIST - .023, WAIST + .023), .0030, (52, 4)), 'zip': ('front', (-.017, .017, CFN + .006, YZ + .004), .0022, (4, 60)), 'pocketL': ('front', (.105, .275, .565, .628), .0042, (12, 5)), 'pocketR': ('front', (-.275, -.105, .565, .628), .0042, (12, 5)),
    'tabL': ('sbL', (.028, .128, .535 - .052, .535 - .020), .0032, (8, 3)), 'tabR': ('sbR', (.028, .128, .535 - .052, .535 - .020), .0032, (8, 3))}
rects = {}
for k, p in lo.pan.items(): q = lay(k, p[1]); rects[k] = (q.min(0), q.max(0))
for k, (_, r, _, _) in PATCH.items(): rects['P' + k] = (np.array([r[0], r[2]]), np.array([r[1], r[3]]))
def pack(A):
    g_ = .01; N = int(A / g_); occ = np.zeros((N, N), bool); o = {}
    for k in sorted(rects, key=lambda k: -(rects[k][1] - rects[k][0])[1]):
        s = rects[k][1] - rects[k][0] + .012; a, b = int(np.ceil(s[0] / g_)), int(np.ceil(s[1] / g_)); ok = False
        I = np.pad(occ.cumsum(0).cumsum(1), ((1, 0), (1, 0))); S = I[b:, a:] - I[:-b, a:] - I[b:, :-a] + I[:-b, :-a]; f = np.argwhere(S == 0)
        if not len(f): return None
        y, x = f[0]; occ[y:y + b, x:x + a] = True; o[k] = np.array([x, y]) * g_ + .006 - rects[k][0]
    return o
A = 1.8
while (off := pack(A)) is None: A += .02
print('贴图边长(米)', round(A, 2), '每米像素', RES / A); uvp = lambda k, p: (lay(k, p) + off[k]) / A
lo_uv = {k: uvp(k, p[1]) for k, p in lo.pan.items()}

# 环境光遮蔽
pants = np.load(W + 'pants.npz'); boots = np.load(W + 'boots.npz'); cloud = np.vstack([xh, xh[hi.tri].mean(1), pants['v'], boots['v'], bodyv[SX].mean(1)]); GL = cloud.min(0) - .03; GH = .0065; G_ = np.zeros(np.ceil((cloud.max(0) + .03 - GL) / GH).astype(int), bool); G_[tuple(((cloud - GL) / GH).astype(int).T)] = True
gr = np.arange(96) + .5; ph = np.arccos(1 - 2 * gr / 96); th = np.pi * (1 + 5 ** .5) * gr; DIR = np.stack([np.cos(th) * np.sin(ph), np.cos(ph), np.sin(th) * np.sin(ph)], 1); aof = lambda x, n: ao_march(x.astype(np.float64), n.astype(np.float64), G_, GL, GH, DIR, .16)
aoh = aof(xs * .3 + xh * .7, nh); aoh = Ah @ (Ah @ aoh); ridge = ((xh - Ah @ (Ah @ xh)) * nh).sum(1); ridge = np.clip(Ah @ ridge / .00045, 0, 1)    # 褶脊，磨白用

# 烘焙：高模法线 - 低模切线空间
def tangents(x, n, uv, t):
    e1, e2 = x[t[:, 1]] - x[t[:, 0]], x[t[:, 2]] - x[t[:, 0]]; d1, d2 = uv[t[:, 1]] - uv[t[:, 0]], uv[t[:, 2]] - uv[t[:, 0]]; den = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]; r = 1 / np.where(np.abs(den) < 1e-14, 1e-14, den); T = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * r[:, None]; Bt = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * r[:, None]; ar = np.abs(den)[:, None]
    a, b = np.zeros_like(x), np.zeros_like(x); [(np.add.at(a, t[:, k], T * ar), np.add.at(b, t[:, k], Bt * ar)) for k in range(3)]; a = a - n * (a * n).sum(1, keepdims=True); z = np.linalg.norm(a, axis=1) < 1e-9; a[z] = np.cross(n[z], np.where(np.abs(n[z, 1:2]) < .9, [[0, 1., 0]], [[1., 0, 0]])); a = nrmz(a); return np.hstack([a, np.where((np.cross(n, a) * b).sum(1, keepdims=True) < 0, -1., 1.)])
NM = np.zeros((RES, RES, 3), np.float32); NM[..., 2] = 1; ORM = np.zeros((RES, RES, 3), np.float32); ORM[...] = (1, .5, 0); FULL = np.zeros((RES, RES), bool); HT = np.zeros((RES, RES), np.float32); px = RES / A
def noise(sig, seed): n = gaussian_filter(np.random.RandomState(seed).randn(RES, RES).astype(np.float32), sig * px / 1000, mode='wrap'); return n / n.std()
CR = noise(24, 3) * .00035 + noise(7, 2) * .00005
org = lambda k: off[k]
def rect(k): a, b = (rects[k][0] + off[k]) * px, (rects[k][1] + off[k]) * px; return max(0, int(a[0]) - 6), min(RES, int(b[0]) + 7), max(0, int(a[1]) - 6), min(RES, int(b[1]) + 7)
CS = creases.static(WAIST).raster(RES, px, org, rect); CS = .0050 * np.tanh(CS * 2.1 / .0050); CF = creases.dynamic(WAIST).raster(RES, px, org, rect); CF = .0062 * np.tanh(CF / .0062); CR = CR + CS
RID = np.clip(CS / .0024, 0, 1) ** 1.5; CAV = np.clip(-(CS - gaussian_filter(CS, 5)) / .0014, 0, 1)      # 褶脊磨白、褶沟发暗
Nr = noise(9, 7) * .5 + noise(28, 8) * .5
def dens(c, h=.0012): n = max(2, int(length(c) / h)); return resample(c, n), np.linspace(0, length(c), n + 1)
FREE = {'back': ['vent', 'hem'], 'front': ['open', 'hem'], 'sb': ['cuff'], 'sf': ['cuff'], 'hood': ['front'], 'strip': ['front'], 'yoke': ['bot']}
def edgeset(k, names):
    pts, arc = [], []; o = 0
    for e, c in lo.raw[k]:
        if e in names: a, b = dens(c); pts.append(a); arc.append(b + o); o += b[-1] + .013
    return np.vstack(pts), np.concatenate(arc)
TAN = {}
for k, p in lo.pan.items():
    kd = p[3]; mir = k[-1] == 'R' and k != 'strip'; i = lo.map[p[0]]; T = tangents(xl[i], nl[i], lo_uv[k], p[2]); TAN[k] = T
    a = np.zeros((RES, RES, 11), np.float32); m = np.full((RES, RES), -9., np.float32); raster(lo_uv[k] * RES, p[2], np.hstack([nl[i], T, p[1], np.zeros((len(i), 2))]), a, m); hp = hi.pan[k]; b = np.zeros((RES, RES, 5), np.float32); m2 = np.full((RES, RES), -9., np.float32); j = hi.map[hp[0]]; raster(uvp(k, hp[1]) * RES, hp[2], np.hstack([nh[j], aoh[j, None], ridge[j, None]]), b, m2)
    ok = (m > -9) & (m2 > -9); yy, xx = np.where(ok); N, Tt, sgn, q = nrmz(a[ok][:, :3]), a[ok][:, 3:6], np.sign(a[ok][:, 6:7]), a[ok][:, 7:9]; Tt = nrmz(Tt - N * (N * Tt).sum(1, keepdims=True)); Bn = np.cross(N, Tt) * sgn; H = nrmz(b[ok][:, :3]); NM[yy, xx] = np.stack([(H * Tt).sum(1), (H * Bn).sum(1), np.maximum((H * N).sum(1), .2)], 1)
    q = q * [-1, 1] if mir else q.copy()
    sy = [e for e, _ in lo.raw[kd] if e not in FREE[kd]]; fold = q.copy()
    if kd == 'back' or kd == 'front': fold[:, 0] = np.maximum(q[:, 0], 0)
    ps, ar_ = edgeset(kd, sy); d, ii = cKDTree(ps).query(fold, workers=8); s_ = ar_[ii]; pf, af = edgeset(kd, FREE[kd]); d2, i2 = cKDTree(pf).query(q, workers=8); s2 = af[i2]; step = lambda x, w_: 1 - sm(x / w_)
    dash = lambda s: .5 + .5 * np.clip(np.sin(s * 2 * np.pi / .0042) * 2.5, -1, 1); w1 = np.interp(s_, np.arange(0, 40, .009), rs.randn(4445)); w2 = np.interp(s2, np.arange(0, 40, .009), rs.randn(4445))
    h = .0009 * step(d - .0065, .002) - .0009 * step(d - .0002, .0012) - .0005 * np.exp(-((d - .0052) / .0008) ** 2) * (.35 + .65 * dash(s_)) + .00045 * w1 * np.exp(-d / .011)
    h += .0007 * step(d2 - .0235, .002) - .0005 * np.exp(-((d2 - .0215) / .0008) ** 2) * (.35 + .65 * dash(s2)) + .0005 * w2 * np.exp(-d2 / .016)
    HT[yy, xx] = h + CR[yy, xx]; cav = .16 * step(d - .0002, .002) + .10 * np.exp(-((d - .0085) / .002) ** 2) + .22 * CAV[yy, xx]; ORM[yy, xx, 0] = (.22 + .78 * np.clip(b[ok][:, 3], 0, 1)) * (1 - cav); ORM[yy, xx, 1] = np.clip(.50 + .05 * Nr[yy, xx] + .10 * step(d - .007, .004) + .06 * step(d2 - .024, .004), .25, .8); ORM[yy, xx, 2] = .42 * np.clip(.30 * b[ok][:, 4] + .62 * RID[yy, xx] * np.clip(.6 + .5 * Nr[yy, xx], 0, 1) + .75 * np.exp(-(d2 / .0035) ** 2) + .40 * np.exp(-((d - .003) / .0025) ** 2) + .25 * np.exp(-((d2 - .024) / .003) ** 2), 0, 1); FULL |= ok

# 贴片：扣带、拉链、袋盖、袖襻、帽襻
parts_ = []
def patch(name):
    pk, (x0, x1, y0, y1), th, (nx, ny) = PATCH[name]; S, Tt = np.meshgrid(np.linspace(0, 1, nx + 1), np.linspace(0, 1, ny + 1)); s, t = S.ravel(), Tt.ravel(); q = np.stack([x0 + (x1 - x0) * s, y0 + (y1 - y0) * t], 1); r = min(.007, (x1 - x0) * .2)
    edge = np.minimum(np.minimum(q[:, 0] - x0, x1 - q[:, 0]), np.minimum(q[:, 1] - y0, y1 - q[:, 1])) < 1e-9
    def ev(X, fn=surf):
        o = np.zeros((len(q), X.shape[1]))
        if pk in ('back', 'front'):
            for sd_, m in (('L', q[:, 0] >= 0), ('R', q[:, 0] < 0)):
                if m.any(): o[m] = fn(pk + sd_, q[m], X)
        elif pk[:2] == 'sb': mm = 1 if pk[2] == 'L' else -1; o = fn(pk, (S1 + np.outer(q[:, 1], AD) + np.outer(q[:, 0], AN)) * [mm, 1], X)
        else: o = fn(pk, q, X)
        return o
    a, b, n = ev(xs), ev(xh), nrmz(ev(ns)); shp = (ny + 1, nx + 1); dd = np.maximum(((b - a) * n).sum(1), ((ev(xl, surf_lo) - a) * n).sum(1)).reshape(shp); from scipy.ndimage import maximum_filter
    if name == 'strap':                                             # 绷直的带子：横向拟合成平滑曲线
        X_ = b.reshape(shp + (3,)); c = np.linspace(-1, 1, nx + 1); V = np.vander(c, 8); fit_ = np.stack([[V @ np.linalg.lstsq(V, X_[r_, :, k], rcond=None)[0] for k in range(3)] for r_ in range(ny + 1)]).transpose(0, 2, 1); nn = nrmz(np.gradient(fit_.mean(0), axis=0) @ np.array([[0, 0, 1], [0, 0, 0], [-1, 0, 0.]])); nn = nn * np.sign((nn * n.reshape(shp + (3,))[0]).sum()); need = np.maximum(((X_ - fit_) * nn).sum(-1).max(0), ((ev(xl, surf_lo).reshape(shp + (3,)) - fit_) * nn).sum(-1).max(0)); need = gaussian_filter(maximum_filter(need, 5), 2); need = np.maximum(need, 0) * sm((1 - np.abs(c)) / .10) - .0035 * (1 - sm((1 - np.abs(c)) / .05)); a = (fit_ + (nn * need[:, None])[None]).reshape(-1, 3); n = np.repeat(nn[None], ny + 1, 0).reshape(-1, 3); dd = dd * 0
    pos = a + n * (gaussian_filter(np.maximum(maximum_filter(dd, 3), 0), .7).ravel() + th + .0012)[:, None]; low = pos - n * (th + .006)[..., None] if np.ndim(th) else pos - n * (th + .007); g_ = lambda i, j: i * (nx + 1) + j; tr = []
    for i in range(ny):
        for j in range(nx): tr += [[g_(i, j), g_(i, j + 1), g_(i + 1, j)], [g_(i, j + 1), g_(i + 1, j + 1), g_(i + 1, j)]]
    ring = [g_(0, j) for j in range(nx)] + [g_(i, nx) for i in range(ny)] + [g_(ny, j) for j in range(nx, 0, -1)] + [g_(i, 0) for i in range(ny, 0, -1)]; M = len(pos); pos2 = np.vstack([pos, pos[ring], low[ring]]); R_ = len(ring)
    for i in range(R_): j = (i + 1) % R_; tr += [[M + i, M + j + R_, M + j], [M + i, M + i + R_, M + j + R_]]
    tr = np.array(tr); fn = np.cross(pos[tr[:1, 1]] - pos[tr[:1, 0]], pos[tr[:1, 2]] - pos[tr[:1, 0]])[0]
    if fn @ n[0] < 0: tr = tr[:, ::-1]
    uv = (q + off['P' + name]) / A; uv2 = np.vstack([uv, uv[ring], uv[ring]]); wt = ev(w, surf_lo); wt2 = np.vstack([wt, wt[ring], wt[ring]]); cen = pos.mean(0); side = nrmz(np.cross(np.roll(pos[ring], -1, 0) - pos[ring], n[ring])); side *= np.sign(((pos[ring] - cen) * side).sum()); nn2 = np.vstack([n, nrmz(side + n[ring] * .4), side]); q2 = np.vstack([q, q[ring], q[ring]])
    TT = tangents(pos2, nn2, uv2, tr); ao = aof(pos2 + nn2 * .004, nn2) * .5 + .5; parts_.append(dict(x=pos2, n=nn2, t=TT, uv=uv2, w=wt2, tri=tr, q=q2, wet=dict(strap=.34, zip=.5).get(name, .28), metal=0))
    # 贴图
    y, x = np.mgrid[0:RES, 0:RES][:, int((y0 + off['P' + name][1]) * px) - 3:int((y1 + off['P' + name][1]) * px) + 4, int((x0 + off['P' + name][0]) * px) - 3:int((x1 + off['P' + name][0]) * px) + 4]; u = (x + .5) / px - off['P' + name][0]; v = (y + .5) / px - off['P' + name][1]; e = np.minimum(np.minimum(u - x0, x1 - u), np.minimum(v - y0, y1 - v)); al = np.where(np.minimum(u - x0, x1 - u) < np.minimum(v - y0, y1 - v), v, u); h = -.0008 * step(e, .0022) - .0005 * np.exp(-((e - .0045) / .0008) ** 2) * (.35 + .65 * dash(al)); rough = np.full(u.shape, .48); met = .30 * np.exp(-(e / .003) ** 2); aoo = np.full(u.shape, .92)
    def snap(cx, cy):
        nonlocal h, rough, met
        d = np.hypot(u - cx, v - cy); h = np.where(d < .0072, .0011 * np.sqrt(np.clip(1 - (d / .0074) ** 2, 0, 1)) - .0007 * np.exp(-((d - .0042) / .0007) ** 2), h); met = np.where(d < .0072, 1, met); rough = np.where(d < .0072, .34, rough)
    if name == 'zip': c = np.abs(u); row = np.sin(v * 2 * np.pi / .0046 + np.where(u > 0, np.pi, 0)); tooth = (c < .0042) & (row > -.35); h = np.where(c < .0050, -.0008 + .0013 * tooth, h - .0004 * np.exp(-((c - .0085) / .0008) ** 2)); met = np.where(tooth, 1., met); rough = np.where(tooth, .36, .62); aoo = np.where((c < .005) & ~tooth, .45, aoo)
    if name == 'strap': [snap(z, (y0 + y1) / 2) for z in (-.150, -.112, .112, .150)]
    if name.startswith('pocket'): snap((x0 + x1) / 2, y1 - .016)
    if name.startswith('tab'): snap(x1 - .015, (y0 + y1) / 2)
    if name == 'hoodtab': snap(0, y1 - .016)
    HT[y, x] = h; NM[y, x] = (0, 0, 1); ORM[y, x, 0] = aoo; ORM[y, x, 1] = rough + .03 * Nr[y, x]; ORM[y, x, 2] = met; FULL[y, x] = True
for k in PATCH: patch(k)
hd_ = dilate(HT[..., None], FULL)[..., 0]; gy, gx = np.gradient(hd_ * px); NM[..., 0] -= gx * NM[..., 2]; NM[..., 1] -= gy * NM[..., 2]; NM = nrmz(dilate(nrmz(NM), FULL)); ORM = dilate(ORM, FULL)
Image.fromarray(np.uint8(np.clip(NM * 127.5 + 127.5 + np.random.RandomState(1).uniform(-.5, .5, NM.shape), 0, 255).round())).save(OUT + 'coat_n.webp', quality=93, method=6); Image.fromarray(np.uint8(np.clip(ORM * 255, 0, 255))).save(OUT + 'coat_orm.webp', quality=88, method=6)
gy, gx = np.gradient(gaussian_filter(CF, 1.) * px); FS = np.stack([-gx, -gy], 2).reshape(RES // 2, 2, RES // 2, 2, 2).mean((1, 3)); FA = np.clip((CF - gaussian_filter(CF, 9)) / .004, -.5, .5).reshape(RES // 2, 2, RES // 2, 2).mean((1, 3)); print('深褶最大坡度', np.abs(FS).max().round(2)); Image.fromarray(np.uint8(np.clip(np.concatenate([FS / 2.4 + .5, FA[..., None] + .5], 2), 0, 1) * 255 + .5)).save(OUT + 'coat_f.webp', quality=90, method=6)     # rg 坡度 ±1.2，b 高低
_l = np.array([-.45, -.55, .70]); Image.fromarray(np.uint8(np.clip(np.concatenate([(NM @ _l)[::2, ::2], (nrmz(np.dstack([FS, np.ones(FS.shape[:2])])) @ _l)], 1) * 200, 0, 255))).save(OUT + '../tex.jpg', quality=88)

# 渲染网格：每片独立顶点（位置法线焊接一致），加折边
BO = lambda k, x: .335 - .05 * (np.abs(x) / .25) ** 2
wetv = sm((xl[:, 1] - .95) / .5) * .5 + .5 * sm(nl[:, 1] * 1.5 + .35)
for _ in range(45): wetv = wetv * .4 + (Al @ wetv) * .6      # 抹匀，胸口下面不出一条直线
V_, base = {}, 0; acc = {k: [] for k in ('x', 'n', 't', 'uv', 'w', 'q', 'aux', 'fold')}; tri = []; side_ = lambda k, n: np.full((n, 1), 1. if k[-1] == 'L' else 0.)
def push(x, n, t, uv, w_, q, aux, tr, fold=None):
    global base
    for k, v in zip(('x', 'n', 't', 'uv', 'w', 'q', 'aux', 'fold'), (x, n, t, uv, w_, q, aux, np.zeros((len(x), 4)) if fold is None else fold)): acc[k].append(np.asarray(v, np.float32))
    tri.append(tr + base); base += len(x)
hyo = .5
for pi, (k, p) in enumerate(lo.pan.items()):
    i = lo.map[p[0]]; T = p[2]
    if p[3] == 'back': c = p[1][T].mean(1); rd_ = cKDTree(np.vstack([resample(dict(lo.raw['back'])['rag'], 300)] * 2) * np.r_[np.ones((301, 2)), np.tile([-1, 1], (301, 1))]).query(c)[0]; T = T[(c[:, 1] > BO(k, c[:, 0]) - .15) | (rd_ < .03)]
    u = np.unique(T); re = -np.ones(len(i), int); re[u] = np.arange(len(u)); T = re[T]; j = i[u]
    fq = lay(k, p[1][u]); fq = np.stack([np.abs(fq[:, 0]) if p[3] in ('back', 'front') else fq[:, 0], fq[:, 1]], 1); fw3 = creases.weights(p[3], fq); up_ = nl[j][:, 1]; wet = wetv[j]; aux = np.stack([wet, np.zeros(len(j)), np.zeros(len(j)), np.full(len(j), pi / 12)], 1); push(xl[j], nl[j], TAN[k][u], lo_uv[k][u], w[j], lay(k, p[1][u]), aux, T, np.hstack([fw3, side_(k, len(j))]))
    # 折边：自由边向内翻
    e = {}
    for t in p[2]:
        for a, b, c in ((t[0], t[1], t[2]), (t[1], t[2], t[0]), (t[2], t[0], t[1])): e[a, b] = c
    cnt = lo.edgecount if hasattr(lo, 'edgecount') else None
    if cnt is None:
        cnt = {}
        for t in lo.tri:
            for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])): cnt[min(a, b), max(a, b)] = cnt.get((min(a, b), max(a, b)), 0) + 1
        lo.edgecount = cnt
    B_ = [(a, b, c) for (a, b), c in e.items() if (b, a) not in e and cnt[min(i[a], i[b]), max(i[a], i[b])] == 1]
    if B_:
        B_ = np.array(B_); us = np.unique(B_[:, :2]); re = {v: n for n, v in enumerate(us)}; inn = np.zeros((len(p[1]), 3)); inq = np.zeros((len(p[1]), 2))
        for a, b, c in B_:
            t_ = nrmz(xl[i[b]] - xl[i[a]]); d_ = xl[i[c]] - xl[i[a]]; d_ = d_ - t_ * (d_ @ t_); d_ = nrmz(d_); inn[a] += d_; inn[b] += d_; tq = nrmz(p[1][b] - p[1][a]); dq = p[1][c] - p[1][a]; dq = nrmz(dq - tq * (dq @ tq)); inq[a] += dq; inq[b] += dq
        j = i[us]; inn = nrmz(inn[us]); inq = nrmz(inq[us]); x0_, n0 = xl[j], nl[j]; wd = .024; x1_ = x0_ - n0 * .0036 - inn * .0002; x2_ = xl[j] + inn * wd; x2_ = surf_lo(k, p[1][us] + inq * wd, xl) - n0 * .0045 if True else x2_; m = len(us); q3 = lay(k, np.vstack([p[1][us]] * 2 + [p[1][us] + inq * wd])); aux = np.tile([.35, 0, .6, pi / 12], (3 * m, 1)); tb = np.array([[re[a], re[b]] for a, b, _ in B_]); T2 = np.vstack([np.stack([tb[:, 1], tb[:, 0], tb[:, 0] + m], 1), np.stack([tb[:, 1], tb[:, 0] + m, tb[:, 1] + m], 1), np.stack([tb[:, 1] + m, tb[:, 0] + m, tb[:, 0] + 2 * m], 1), np.stack([tb[:, 1] + m, tb[:, 0] + 2 * m, tb[:, 1] + 2 * m], 1)])
        nn = np.vstack([nrmz(n0 - inn * .6), nrmz(-n0 - inn * .6), -n0]); tt = np.tile(TAN[k][us], (3, 1)); push(np.vstack([x0_, x1_, x2_]), nn, tt, np.vstack([lo_uv[k][us]] * 2 + [uvp(k, p[1][us] + inq * wd)]), np.vstack([w[j]] * 3), q3, aux, T2)
for d in parts_: push(d['x'], d['n'], d['t'], d['uv'], d['w'], d['q'], np.tile([d['wet'], 1, 0, .97], (len(d['x']), 1)), d['tri'])
MESH = {}; C = {k: np.vstack(v) for k, v in acc.items()}; C['tri'] = np.vstack(tri); MESH['coat'] = C; print('雨衣渲染网格', len(C['x']), len(C['tri']))

# ---------- 长裤和靴子 ----------
m, n_ = int(pants['m']), int(pants['n']); pv, pf, pu = pants['v'], pants['f'], pants['uv']; pn = tnorm(pv, pf); half = len(pv) // 2; cols = m            # 每圈 m 个点（内缝已焊）
X, N, Q, WT, T3, AX = [], [], [], [], [], []
for li, s in enumerate('LR'):
    g_ = lambda r, c: li * half + r * cols + c % cols; rr = list(range(0, n_, 2)) + ([n_ - 1] if (n_ - 1) % 2 else []); cc = list(range(0, cols, 2)); idx = np.array([[g_(r, c) for c in cc + [cols]] for r in rr]); K = len(cc) + 1; o = sum(len(x) for x in X); ii = idx.ravel(); X.append(pv[ii]); N.append(pn[ii]); q = pu[ii].copy(); Q.append(q)
    for a in range(len(rr) - 1):
        for b in range(K - 1): p0 = o + a * K + b; q_ = [[p0, p0 + K, p0 + 1], [p0 + 1, p0 + K, p0 + K + 1]]; T3 += q_
    ft_ = P0[NAMEI['foot' + s]]; yy = X[-1][:, 1]; kn, hp = P0[NAMEI['calf' + s]], P0[NAMEI['thigh' + s]]; axx = np.stack([np.interp(yy, [ft_[1], kn[1], hp[1]], [ft_[k], kn[k], hp[k]]) for k in (0, 2)], 1); sc_ = 1 + .10 * sm((.17 - yy) / .07) - .17 * sm((yy - .17) / .13) - .09 * sm((yy - .34) / .12) - .32 * sm((yy - .58) / .11); X[-1] = X[-1].copy(); ring_ = np.repeat(pv[idx[:, :-1]].mean(1)[:, [0, 2]], K, 0); cen_ = axx + (ring_ - axx) * (1 - .75 * sm((yy - .17) / .12))[:, None]; X[-1][:, [0, 2]] = cen_ + (X[-1][:, [0, 2]] - ring_) * sc_[:, None]     # 雨衣罩住的部分收细，免得顶穿（下摆控制点之间会内凹三厘米，大腿粗了跑起来就露）
    # 裤腰和裆：平时全藏在雨衣里，人倒过来才看得见。裆部内侧并到正中，最上面再接三圈收到腰里
    x = X[-1]; sg = 1 if s == 'L' else -1; g_in = sm((x[:, 1] - .775) / .05); d_ = (x[:, 0] - axx[:, 0]) * -sg; x[:, 0] = np.where(d_ > 0, x[:, 0] + (np.where(d_ > 0, d_, 0) / .044) * (0 - (axx[:, 0] - sg * .044)) * g_in, x[:, 0]); x[:, [0, 2]] = axx + (x[:, [0, 2]] - axx) * (1 - .18 * sm((x[:, 1] - .74) / .10))[:, None]; x0_ = X[-1][:K].copy(); q0_ = Q[-1][:K].copy(); n0_ = N[-1][:K].copy(); hx_ = axx[:K]
    top_ = [np.column_stack([x0_[:, 0] * kx, np.full(K, y_), hx_[:, 1] + (x0_[:, 2] - hx_[:, 1]) * kz]) for y_, kx, kz in ((.972, .05, .05), (.960, .62, .66), (.935, .93, .95))]; X[-1] = np.vstack(top_ + [X[-1]]); N[-1] = np.vstack([nrmz(n0_ + [0, up, 0]) for up in (9, 1.2, .3)] + [N[-1]]); Q[-1] = np.vstack([q0_ - [0, dv] for dv in (.13, .10, .05)] + [Q[-1]])
    for a in range(len(rr) - 1, len(rr) + 2):
        for b in range(K - 1): p0 = o + a * K + b; T3 += [[p0, p0 + K, p0 + 1], [p0 + 1, p0 + K, p0 + K + 1]]
    x = np.vstack(top_ + [pv[ii]]); xin = np.clip((X[-1][:, 0] * -sg + .05) / .05, 0, 1) * sm((X[-1][:, 1] - .76) / .05); ii = np.r_[ii[:K], ii[:K], ii[:K], ii]; kn, hp = P0[NAMEI['calf' + s]], P0[NAMEI['thigh' + s]]; w_ = np.zeros((len(ii), len(ALL))); a = sm((kn[1] + .075 - x[:, 1]) / .15); b = np.maximum(sm((x[:, 1] - hp[1] + .19) / .13), xin * .7); w_[:, AI['calf' + s]] = a; w_[:, AI['thigh' + s]] = (1 - a) * (1 - b); w_[:, AI['hips']] = (1 - a) * b; WT.append(w_)
px_, pnn = np.vstack(X), np.vstack(N); T3 = np.array(T3); fn = tnorm(px_, T3)
if (fn * pnn).sum() < 0: T3 = T3[:, ::-1]
ao = aof(px_ + pnn * .004, pnn); ao = np.maximum(ao, .55 * sm((px_[:, 1] - .45) / .2)); q = np.vstack(Q); hem = np.exp(-(((q[:, 1].max() - q[:, 1]) - .022) / .004) ** 2); col = np.array([.020, .021, .026]) * (1 - .3 * hem[:, None]); G2 = dict(x=[px_], n=[pnn], w=[np.vstack(WT)], c=[np.hstack([np.tile(col[:1], (len(px_), 1)), ao[:, None]])], q=[np.hstack([q, np.zeros((len(q), 1))])], m=[np.tile([.80, 0.], (len(px_), 1))], tri=[T3])
bv, bl = boots['v'], boots['loc']; bn = boots['n']; ao = aof(bv + bn * .003, bn); sole = bl[:, 1] < -.0036; bw = np.zeros((len(bv), len(ALL))); bw[:, :len(NAMES)] = boots['w']; bc = np.where(sole[:, None], [.012, .012, .013], [.020, .0165, .0145]); keep = ~((bl[boots['f']][:, :, 1] > .122).all(1)); G2['x'].append(bv); G2['n'].append(bn); G2['w'].append(bw); G2['c'].append(np.hstack([bc, ao[:, None] * .7 + .3])); G2['q'].append(bl); G2['m'].append(np.stack([np.where(sole, .75, .40), np.where(sole, 2, 1)], 1)); G2['tri'].append(boots['f'][keep] + len(px_))
GE = {k: np.vstack(v) for k, v in G2.items()}; u = np.unique(GE['tri']); re = -np.ones(len(GE['x']), int); re[u] = np.arange(len(u)); GE = {k: (re[v] if k == 'tri' else v[u]) for k, v in GE.items()}; MESH['gear'] = GE; print('裤靴', len(GE['x']), len(GE['tri']))

# ---------- 手和脸 ----------
B0 = B; f, ft, vt = B0['f'], B0['ft'], B0['vt']; bn = vnorm(bodyv, f); hw, fw = gw('hand', *F), gw('head', 'neck'); fc = bodyv[f].mean(1)
hand = (hw[f] > .02).any(1); face = (fw[f] > .6).all(1) & (fc[:, 2] > -.005) & (fc[:, 1] > 1.40) & ~((np.abs(fc[:, 0]) > .066) & (fc[:, 1] > 1.52)) & ~((np.abs(fc[:, 0]) > .058) & (fc[:, 1] > 1.575)) & (fc[:, 1] < 1.665); wr = {s: (P0[NAMEI['loarm' + s]], P0[NAMEI['hand' + s]]) for s in 'LR'}
for s, sg in (('L', 1), ('R', -1)): a, b = wr[s]; d = (b - a) / np.linalg.norm(b - a); hand |= ((fc - b) @ d > -.075) & (fc[:, 0] * sg > .2) & (((fc - b) @ d) < .3) & (np.linalg.norm(fc - b, axis=1) < .25)
sel = hand | face; fs_, fts = f[sel], ft[sel]; ih = hand[sel]
src = np.asarray(Image.open('/content/char/dl/sys/skins/young_asian_male/young_lightskinned_male_diffuse3.png').convert('RGB'), np.float32) / 255; SZ = 1024
# UV 岛
up2 = np.arange(len(vt))
def fd(i):
    while up2[i] != i: up2[i] = up2[up2[i]]; i = up2[i]
    return i
for q in fts:
    for a in q[1:]: up2[fd(a)] = fd(q[0])
rt = np.array([fd(q[0]) for q in fts]); isl = []
for r in np.unique(rt): k = rt == r; ids = np.unique(fts[k]); isl.append((r, ids, vt[ids].min(0), vt[ids].max(0), ih[k].mean() > .5))
isl.sort(key=lambda t: -(t[3] - t[2])[1]); print('皮肤岛', [(int(len(i[1])), np.round(i[3] - i[2], 3).tolist(), bool(i[4])) for i in isl[:8]])
nuv = np.zeros_like(vt)
def packs(S):
    g_ = 1 / 256; occ = np.zeros((256, 256), bool); res = []
    for r, ids, a, b, h in isl:
        k = S * (1. if h else .55); s = (b - a) * k + .006; c, d = [max(1, int(np.ceil(z / g_))) for z in s]
        if c >= 256 or d >= 256: return None
        I = np.pad(occ.cumsum(0).cumsum(1), ((1, 0), (1, 0))); Z = I[d:, c:] - I[:-d, c:] - I[d:, :-c] + I[:-d, :-c]; q = np.argwhere(Z == 0)
        if not len(q): return None
        y, x = q[0]; occ[y:y + d, x:x + c] = True; res.append((ids, a, k, np.array([x, y]) * g_ + .003))
    return res
S = 6.
while (r := packs(S)) is None: S *= .97
for ids, a, k, o in r: nuv[ids] = (vt[ids] - a) * k + o
print('皮肤贴图放大', S)
tq = np.vstack([fts[:, [0, 1, 2]], fts[:, [0, 2, 3]]]); tp = np.vstack([fs_[:, [0, 1, 2]], fs_[:, [0, 2, 3]]]); gd = (tp[:, 0] != tp[:, 1]) & (tp[:, 1] != tp[:, 2]) & (tp[:, 0] != tp[:, 2]); tq, tp = tq[gd], tp[gd]
img = np.zeros((SZ, SZ, 2), np.float32); mk = np.full((SZ, SZ), -9., np.float32); raster(nuv * SZ, tq, vt, img, mk); ok = mk > -9; H0 = src.shape[0]; co = np.zeros((SZ, SZ, 3), np.float32)
for c in range(3): co[..., c][ok] = map_coordinates(src[..., c], [(1 - img[ok][:, 1]) * H0 - .5, img[ok][:, 0] * H0 - .5], order=1)
pu_ = np.zeros((len(vt), 3)); pu_[tq.ravel()] = bodyv[tp.ravel()]; im3 = np.zeros((SZ, SZ, 3), np.float32); mk3 = np.full((SZ, SZ), -9., np.float32); raster(nuv * SZ, tq, pu_, im3, mk3)
co = dilate(co, ok, 40); side_f = ok & (im3[..., 1] > 1.35) & (np.abs(im3[..., 0]) < .12); kb = np.clip((np.abs(im3[..., 0]) - .026) / .014, 0, 1) * np.clip((im3[..., 1] - 1.44) / .02, 0, 1) * side_f     # 贴图鬓角画了一根根胡茬，从帽子里露出来像梳齿：两颊抹匀
from scipy.ndimage import percentile_filter; bl = np.stack([gaussian_filter(percentile_filter(co[..., c], 88, 19), 9) for c in range(3)], 2); kb = gaussian_filter(kb, 5) * side_f; co = co + (bl - co) * kb[..., None]
co = dilate(co, ok); Image.fromarray(np.uint8(np.clip(co, 0, 1) * 255)).save(OUT + 'skin.webp', quality=90, method=6)
key, inv = np.unique(np.stack([tp.ravel(), tq.ravel()], 1), axis=0, return_inverse=True); inv = inv.ravel(); x = bodyv[key[:, 0]]; n = bn[key[:, 0]]; tr = inv.reshape(-1, 3)
if (np.cross(x[tr[:, 1]] - x[tr[:, 0]], x[tr[:, 2]] - x[tr[:, 0]]) * n[tr[:, 0]]).sum() < 0: tr = tr[:, ::-1]
sw = np.zeros((len(x), len(ALL))); sw[:, :len(NAMES)] = wb[key[:, 0]]; ao = aof(x + n * .004, n); isf = fw[key[:, 0]] > .5; ao = np.where(isf, ao * (.03 + .85 * sm((1.583 - x[:, 1]) / .060)), ao); hr = sm((x[:, 1] - 1.665) / .02) * (fw[key[:, 0]] > .5); MESH['skin'] = dict(x=x, n=n, w=sw, uv=nuv[key[:, 1]], c=np.stack([ao, hr], 1), tri=tr); print('皮肤', len(x), len(tr))

# ---------- 写文件 ----------
blob = b''; js = dict(bones=ALL, parents=[int(p) for p in PAR], bindPos=np.round(P0, 5).tolist(), bindRot=[], hoodPivot=[0, 1.50, -.02], yokePivot=[0, 1.47, -.085], skirt=dict(cols=NH, rows=ROWS, nodes=np.round(nodes, 4).tolist()), sole=.026, meshes={})
from scipy.spatial.transform import Rotation as Rot
js['bindRot'] = np.round(Rot.from_matrix(R0).as_quat(), 6).tolist()
def put(name, attr, a, dt, norm=False):
    global blob
    a = np.asarray(a); s = 1 if a.ndim == 1 else a.shape[1]
    if norm: a = np.round(np.clip(a, -1 if dt[-2] == 'i' else 0, 1) * {'|i1': 127, '|u1': 255, '<i2': 32767, '<u2': 65535}[dt])
    blob += b'\0' * (-len(blob) % 4); js['meshes'].setdefault(name, dict(attr={}))['attr'][attr] = dict(off=len(blob), n=int(a.size), size=s, type=dt.strip('|<'), norm=norm); blob += a.astype(dt).tobytes()
p4 = lambda a: np.hstack([a, np.zeros((len(a), 1))])
for k, M in MESH.items():
    i4, w4 = top4(M['w']); w4 = np.round(w4 * 255); w4[:, 0] += 255 - w4.sum(1); put(k, 'position', M['x'], '<f4'); put(k, 'normal', p4(M['n']), '<i2', True); put(k, 'skinIndex', i4, '|u1'); put(k, 'skinWeight', w4 / 255, '|u1', True); put(k, 'index', M['tri'].astype(np.uint32).ravel(), '<u4' if len(M['x']) > 65535 else '<u2')
    if k == 'coat': put(k, 'tangent', M['t'], '<i2', True); put(k, 'uv', M['uv'], '<u2', True); put(k, 'metre', M['q'], '<f4'); put(k, 'aux', M['aux'], '|u1', True); put(k, 'fold', M['fold'], '|u1', True)
    if k == 'gear': put(k, 'color', M['c'], '<u2', True); put(k, 'metre', M['q'], '<f4'); put(k, 'aux', M['m'] / 2, '|u1' if False else '<u2', True)
    if k == 'skin': put(k, 'uv', M['uv'], '<u2', True); put(k, 'aux', M['c'], '<u2', True)
    np.savez(W + 'm_' + k + '.npz', v=M['x'], f=M['tri'], w=M['w'])
open(OUT + 'model.bin', 'wb').write(blob); json.dump(js, open(OUT + 'model.json', 'w')); np.save(W + 'pose0.npy', P0)
print('model.bin', len(blob), {f_: os.path.getsize(OUT + f_) for f_ in os.listdir(OUT)}, '三角形', sum(len(M['tri']) for M in MESH.values()))
