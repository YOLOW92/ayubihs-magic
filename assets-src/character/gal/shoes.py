"""鞋：乐福鞋（薄底棕 / 厚底黑）和厚底运动鞋。按脚的形状做有向距离场 → 等值面。左脚做好镜像出右脚，跟着脚的骨头走。
脚底永远离地 SOLE（2.6 厘米），厚底的样子靠鞋底侧墙往上包住脚做出来，所以胯高不变。"""
from bottoms import *
from skimage.measure import marching_cubes
VX = .0017
_v0 = bpose(0)[2][:B.nb]; _A = bpose(0)[0][IDX['footL']]; _k = (gw('footL', 'toeL', 'calfL') > .5) & (_v0[:, 1] < .16)
_f = gw('footL', 'toeL') > .5; KF = np.ptp(_v0[_f][:, 2]) / .2375; _v0 = (_v0 - [_A[0], 0, _A[2]]) / KF + [_A[0], 0, -.0035]      # 鞋的尺寸都按 23.75 厘米的脚写，做完再按现在的脚长缩回去
X, Y, Z = np.meshgrid(np.arange(-.072, .086, VX), np.arange(-.004, .150, VX), np.arange(-.085, .235, VX), indexing='ij'); OR = np.array([_A[0], 0, 0.])
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def unit(f): g = np.gradient(f, VX); return f / np.maximum(np.sqrt(sum(q * q for q in g)), .25)
def foot_sdf():
    from lib import vnormals; n = vnormals(_v0, B.tri); q = _v0[_k] - OR; d, i = cKDTree(q).query(np.stack([X, Y, Z], 3).reshape(-1, 3), workers=8, distance_upper_bound=.06); i = np.minimum(i, len(q) - 1); s = ((np.stack([X, Y, Z], 3).reshape(-1, 3) - q[i]) * n[_k][i]).sum(1); d = np.where(np.isfinite(d), d * np.where(s < 0, -1, 1), .06); return gaussian_filter(d.reshape(X.shape), 5.5)
FS = foot_sdf(); _p = _v0[_k] - OR
ZS = np.linspace(-.049, .189, 25); _w = np.array([[q[:, 0].min(), q[:, 0].max(), q[:, 1].max()] for z in ZS for q in [_p[np.abs(_p[:, 2] - z) < .010]]])
_lo = _p[_p[:, 1] < .055]; _ww = np.array([[q[:, 0].min(), q[:, 0].max()] for z in ZS for q in [_lo[np.abs(_lo[:, 2] - z) < .010]]])
def outline(m, toe=.010, heel=.006, sq=0.):
    """鞋底轮廓（俯视）：脚印往外放 m，前后再加长，抹顺"""
    q = _ww.copy(); c = q.mean(1); h = (q[:, 1] - q[:, 0]) / 2; i = np.argmax(h); zz = np.linspace(-1, 1, 61); z0, z1 = ZS[0] - heel, ZS[-1] + toe; zc = z0 + (z1 - z0) * (zz + 1) / 2; cx = np.interp(zc, ZS, gaussian_filter(c, 2.)); hw = np.interp(zc, ZS, gaussian_filter(h, 1.6)); hw = np.minimum(hw, .047); e = np.minimum((zc - z0) / .030, (z1 - zc) / (.052 - .012 * sq)); hw = np.maximum(hw, np.where(zc > .1, hw.max() * .96, hw)) * np.sqrt(np.clip(1 - (1 - np.clip(e, 0, 1)) ** (2.3 + sq), 0, 1)) + m * np.clip(e * 6, 0, 1); return zc, cx, hw
def last(m, prof, n=2.5, y0=.018, **k):
    """鞋楦：每个截面一个超椭圆。prof = [(z, 鞋面高)]"""
    zc, cx, hw = outline(m, **k); z = Z[0, 0]; c = np.interp(z, zc, cx); h = np.interp(z, zc, hw, left=0, right=0); t = np.interp(z, *np.array(spl(prof)).T); h = np.maximum(gaussian_filter(h, 1.), 1e-4); f = (np.abs((X - c) / h) ** n + np.abs((Y - y0) / (t - y0)) ** n) ** (1 / n) - 1; f = np.minimum(f, 3); s = unit(f); s2 = np.maximum(z - zc[-1], zc[0] - z); return gaussian_filter(np.maximum(s, s2), 1.2), c, h
def slab(m, y0, y1, r=.003, **k):
    zc, cx, hw = outline(m, **k); P = np.vstack([np.stack([cx + hw, zc], 1), np.stack([cx - hw, zc], 1)[::-1]]); P = resample(np.vstack([P, P[:1]]), 1100); a, b = X[:, 0], Z[:, 0]; d = cKDTree(P).query(np.stack([a.ravel(), b.ravel()], 1))[0].reshape(a.shape); d = np.where(inside(np.stack([a.ravel(), b.ravel()], 1), P[:-1]).reshape(a.shape), -d, d)[:, None]; q = np.maximum(y0 - Y, Y - y1); return smax(np.broadcast_to(d, X.shape), q, r) , np.broadcast_to(d, X.shape)
def mesh(f):
    f = np.pad(f, 1, constant_values=.01); v, t, _, _ = marching_cubes(f, 0, spacing=(VX,) * 3); v = v - VX + [X[0, 0, 0], Y[0, 0, 0], Z[0, 0, 0]]
    A = lap(t.astype(int), len(v))
    for i in range(6): v = v + (.5 if i % 2 == 0 else -.51) * (A @ v - v)
    return v * KF + [0, 0, _A[2] + .0035 * KF], t.astype(int)
def loafer(thick=False):
    sy = .040 if thick else .0225; up, c, hw = last(.0045, [(-.09, .088), (-.05, .092), (-.01, .092), (.03, .098), (.062, .094), (.10, .080), (.14, .066), (.170, .056), (.190, .044), (.202, .030), (.235, .022)], y0=.020, toe=.013); up = smin(up, FS - .0062, .006); base = up.copy(); z = Z[0, 0]
    # 鞋口：后跟高、两侧低、前面到脚背
    tl = np.interp(z, *spl([(-.09, .083), (-.05, .081), (-.015, .071), (.02, .067), (.045, .072), (.070, .080), (.235, .10)]).T); cx = np.interp(.06, z, c); tongue = np.maximum(np.abs(X - c) - .026, 0) * 1.4; rem = np.maximum(tl - Y, Z - (.054 - 14 * (X - c) ** 2)); shell = smax(base, -rem, .0025); inner = np.maximum(base + .0030, .030 - Y); op = np.where(Z < .066, 1, 0); rim = np.exp(-((Y - tl) / .003) ** 2) * (Z < .035) * .0008; shell = np.maximum(shell - rim, -np.where(Z < .070, inner, 9))
    # 鞋面的围条缝：U 形棱
    U = spl([(-.034, .052), (-.034, .095), (-.028, .135), (-.006, .170), (.016, .168), (.034, .135), (.036, .095), (.034, .052)]); U = U + [np.interp(.1, z, c), 0]; d = cKDTree(resample(U, 300)).query(np.stack([X[:, 0].ravel(), Z[:, 0].ravel()], 1))[0].reshape(X[:, 0].shape)[:, None]; ar = np.arctan2(X, Z - .09) * 40; shell = shell - (Y > .045) * (.0020 * np.exp(-(d / .0022) ** 2) * (1 + .22 * np.sin(Z / .0026 * 2 * np.pi)) - .0009 * np.exp(-((d - .0042) / .0014) ** 2))
    # 横带，中间开一个窄口
    zz = Z - .0745 - .10 * np.abs(X - c) ** 1.0 * 0; hb = .0125 + .10 * np.clip(np.abs(X - c) - .015, 0, .03); strap = np.maximum(np.maximum(np.maximum(base - .0030, -(base + .0028)), np.abs(zz) - hb), sy - .002 - Y); hole = np.maximum(np.abs(X - c) / .0135 + np.abs(zz) / .0062 - 1, 0); hole = (np.abs(X - c) / .0140 + np.abs(zz) / .0060 - 1) * .005; strap = smax(strap, -hole, .001)
    shell = np.maximum(shell, sy - .004 - Y); s1, d = slab(.0070, 0.0005, sy, .0025, toe=.013, heel=.008); s1 = smax(s1, -(np.maximum(np.abs(Z - .045) - .034, 0) * .25 + Y - (.012 if thick else .006)), .002)
    gr = .0009 * np.exp(-((Y - (sy - .0058)) / .0009) ** 2); s1 = s1 + gr
    if thick: tr = (np.abs(((Z + X * .3) / .0105) % 1 - .5) < .20) & (Y < .013); s1 = np.where(tr, np.maximum(s1, d + .0032), s1)
    else: s1 = s1 + .0012 * np.exp(-((Z - .008) / .001) ** 2) * (Y < .018)
    welt, _ = slab(.0086, sy - .0035, sy + .0005, .0015, toe=.013, heel=.008); s1 = np.minimum(s1, welt); return dict(upper=shell, strap=strap, sole=s1)
def sneaker():
    """厚底运动鞋：杯形大底、鞋头盖片、侧片、鞋舌、鞋带、加厚鞋口"""
    sy = .045; up, c, hw = last(.0070, [(-.09, .104), (-.05, .110), (-.01, .112), (.03, .114), (.06, .106), (.10, .088), (.14, .077), (.170, .069), (.190, .057), (.205, .043), (.235, .030)], y0=.022, toe=.014, n=2.6); up = smin(up, FS - .0085, .008); base = up.copy(); z = Z[0, 0]; tl = np.interp(z, *spl([(-.09, .108), (-.058, .106), (-.02, .096), (.015, .098), (.045, .112), (.07, .125), (.235, .16)]).T); pad = .0035 * np.exp(-((Y - tl + .008) / .009) ** 2) * smooth((.05 - Z) / .03); shell = np.maximum(smax(base - pad, Y - tl, .005), sy - .004 - Y); thr = np.clip((Z - .032) / .09, 0, 1); hwid = .0155 - .004 * thr; slot = np.maximum(np.maximum(np.abs(X - c) - hwid, .030 - Z), Z - .122); shell = np.maximum(shell, -np.maximum(slot, .06 - Y)); shell = np.maximum(shell, -np.where(Z < .055, np.maximum(base + .0045, .035 - Y), 9))
    ton = np.maximum(np.maximum(np.abs(X - c) - .021, Z - .125), .024 - Z); tongue = np.maximum(np.maximum(smax(base + .0006 - .0045 * smooth((.075 - Z) / .05), ton, .003), Y - tl - .014), .062 - Y); tongue = np.maximum(tongue, -np.maximum(base + .0048, 0 * Y - .0))
    lay = lambda th, m: np.maximum(np.maximum(base - th, -(base + .0040)), smax(m, sy - .004 - Y, .001)); toe = lay(.0020, smax(.128 + 6 * (X - c) ** 2 * 1.4 - Z, np.maximum(-slot - .003, -9) if False else -(slot - .006), .002)); eye = lay(.0021, np.maximum(np.maximum(-(slot - .0002), np.abs(X - c) - hwid - .017), np.maximum(.028 - Z, Z - .128))); eye = np.maximum(eye, .055 - Y); heel = lay(.0021, smax(Z + .028 + .5 * (Y - .06), Y - tl + .006, .002)); q = (Z - .055) - .9 * (Y - .07); side = lay(.0016, np.maximum(np.maximum(np.abs(q) - .011, Y - .092), np.maximum(-Z - .02, 0 * Z - 1)))
    s1, d = slab(.0110, .0005, sy, .004, toe=.016, heel=.010); s1 = s1 - .0011 * np.exp(-((Y - sy + .004) / .003) ** 2) + .0011 * np.exp(-((Y - sy + .0105) / .0011) ** 2) + .0010 * np.exp(-((Y - .013) / .0011) ** 2); tr = (np.abs((Z / .0085) % 1 - .5) < .22) & (Y < .010); s1 = np.where(tr, np.maximum(s1, d + .0030), s1);
    # 鞋带：贴着鞋面走的扁带
    from scipy.interpolate import RegularGridInterpolator as RGI
    f = RGI((X[:, 0, 0], Y[0, :, 0], Z[0, 0]), np.minimum(base, 1), bounds_error=False, fill_value=1.); ys = np.linspace(.13, .05, 220); ytop = lambda x, zz_: np.array([ys[np.argmax(f(np.stack([np.full(220, a), ys, np.full(220, b)], 1)) < 0)] for a, b in zip(x, zz_)]); L = []; cc = float(np.interp(.08, z, c)); zs = np.linspace(.040, .114, 6)
    for i, zz_ in enumerate(zs):
        w = np.interp(zz_, [.032, .122], [.0155, .0115]) + .0045; t = np.linspace(-1, 1, 15); x = cc + t * w; b = np.full(15, zz_) + (.0 if i % 2 else .0); p = np.stack([x, ytop(x, b) + .0042 - .0022 * np.abs(t) ** 6, b], 1); L.append(tube(p, .0032, 10, up=[0, 1, 0], flat=.42))
        if i < 5: b2 = zz_ + (t + 1) / 2 * (zs[1] - zs[0]); [L.append(tube(np.stack([cc + sg * t * w * .96, ytop(cc + sg * t * w * .96, b2) + .0030, b2], 1), .0030, 10, up=[0, 1, 0], flat=.42)) for sg in (1, -1)]
    z0 = zs[0] - .002; y1 = float(ytop([cc], [z0])[0]) + .006
    for sg in (1, -1):      # 蝴蝶结和带头
        q = spl([(cc, y1, z0), (cc + sg * .014, y1 + .007, z0 + .006), (cc + sg * .031, y1 + .003, z0 + .013), (cc + sg * .036, y1 - .010, z0 + .013), (cc + sg * .024, y1 - .006, z0 + .003), (cc, y1 - .001, z0)]); L.append(tube(resample(q, 40), .0027, 8, up=[0, .5, 1], flat=.45)); q = spl([(cc, y1, z0), (cc + sg * .010, y1 + .002, z0 + .010), (cc + sg * .024, y1 - .010, z0 + .024), (cc + sg * .036, y1 - .034, z0 + .026)]); L.append(tube(resample(q, 30), .0026, 8, up=[0, .5, 1], flat=.45))
    L = [(a * KF + [0, 0, _A[2] + .0035 * KF], b) for a, b in L]; return dict(upper=shell, tongue=tongue, toe=toe, eye=eye, heel=heel, side=side, sole=s1), join(L)
def shoe_items(parts, mats, prefix, extra=None):
    """→ (渲染件, {'L': 碰撞体, 'R': …})"""
    items = []; col = {'L': [], 'R': []}
    def put(n, v, t):
        qs = t.shape[1] == 4; V, T = [], []
        for d in 'LR': w = (v if d == 'L' else v * [-1, 1, 1]) + OR * ([1, 1, 1] if d == 'L' else [-1, 1, 1]); tt = t if d == 'L' else t[:, ::-1]; V.append(w); T.append(tt); (n != 'lace') and col[d].append((w, tt))
        xs = [np.vstack([V[j] @ M.T + b for j, d in enumerate('LR') for M, b in [bone_xf('foot' + d, i)]]) for i in (FIN, FI)]; items.append(still(prefix + n, xs, np.vstack([T[0], T[1] + len(v)]), **mats[n]))
    for n, f in parts.items(): put(n, *(f if isinstance(f, tuple) else mesh(f)))
    if extra: put('lace', *extra)
    C = {}
    for d in 'LR':
        v = np.vstack([a for a, _ in col[d]]); t = np.vstack([b + sum(len(a) for a, _ in col[d][:i]) for i, (_, b) in enumerate(col[d])]); n = vnormals(v, t); cc = np.array([_A[0] * (1 if d == 'L' else -1), .045, .06]); o = (v - cc) / [.045, .05, .12]; k = np.where((n * o).sum(1) > .1)[0][::3]; tr = np.stack([(v[k] @ M.T + b) for i in range(NF_ + 1) for M, b in [bone_xf('foot' + d, i)]]).astype(np.float32); s = Still('shoe' + d, np.zeros((0, 3), int), tr); nn = n[k]; s.nrm = lambda i, d=d, nn=nn: nn @ bone_xf('foot' + d, i)[0].T; C[d] = s
    return items, C
