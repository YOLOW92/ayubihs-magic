"""三套共用的下半身：安全裤、百褶裙、泡泡袜、中筒袜。换花色只换贴图。"""
from tops import *
def loose(y, t, m, ease, n=60, k=.5, push=8):
    """贴身件：身体表面往外放 ease、抹平、再推回身体外面（做法同 suit.py，单独一份免得受它改动影响）"""
    tt = t[m[t].all(1)]; i = np.unique(tt); re = np.full(len(y), -1); re[i] = np.arange(len(i)); tt = re[tt]; N = vnormals(y, t); T = cKDTree(y); x = y[i] + N[i] * ease[i, None]; A = lap(tt, len(i)).tolil(); e = np.sort(np.vstack([tt[:, [0, 1]], tt[:, [1, 2]], tt[:, [2, 0]]]), 1); u, c = np.unique(e, axis=0, return_counts=True); u = u[c == 1]; nb = {}
    for a, b in u: nb.setdefault(a, []).append(b); nb.setdefault(b, []).append(a)
    for a, l in nb.items(): A[a] = 0; A[a, l] = 1 / len(l)
    A = A.tocsr()
    for r in range(push):
        for _ in range(n // push): x += k * (A @ x - x)
        d, q = T.query(x, k=6); w = 1 / (d + 1e-3); w /= w.sum(1, keepdims=True); nn = norm((N[q] * w[..., None]).sum(1)); h = ((x - (y[q] * w[..., None]).sum(1)) * nn).sum(1); e = (ease[q] * w).sum(1); x += nn * np.clip(e - h, 0, .02)[:, None]
    return x, tt, i
def body_bit(name, mask, ease, n=60, frames=None):
    """贴身件 → Still，每 4 帧算一次，中间插值"""
    tr = np.zeros((NF_ + 1, 0, 3), np.float32); L = {}; f = None
    for i in [0, FIN, FI] if frames == 'key' else sorted({*range(0, NF_ + 1, 6), FIN, FI}): L[i], f, idx = loose(bpose(i)[2][:B.nb], B.tri, mask, ease, n)
    ks = sorted(L); X = np.stack([L[k] for k in ks]).astype(np.float32); tr = np.stack([X[a] * (1 - u) + X[a + 1] * u for i in range(NF_ + 1) for a in [min(max(np.searchsorted(ks, i, 'right') - 1, 0), len(ks) - 2)] for u in [(i - ks[a]) / (ks[a + 1] - ks[a])]]); return Still(name, f, tr, idx=idx)
V0Y = bpose(0)[2][:B.nb, 1]
def shorts(ylo=.695, yhi=1.075):
    """黑色运动安全裤：独立实心网格，腰到大腿中段，裤脚收平"""
    m = (V0Y > ylo - .03) & (V0Y < yhi) & (gw('uparm', 'loarm', 'hand', *F) < .3); e = np.full(B.nb, .0045) + .003 * np.exp(-((V0Y - .88) / .05) ** 2); s = body_bit('shorts', m, e); return s
def shorts_item(s):
    y = bpose(0)[2][s.idx, 1]; return still('shorts', (s.traj[FIN], s.traj[FI]), s.tri, color=[.012, .012, .014], rough=.72, sheen=.12, sub=2, thick=.0016)
# ---------- 百褶裙 ----------
def slc(pts, y):
    """高度 y 附近的点；太少就放宽"""
    for h in (.012, .02, .03, .05):
        q = pts[np.abs(pts[:, 1] - y) < h]
        if len(q) > 12: return q
    return q
def hull_r(pts, th, c):
    """水平截面凸包的极坐标半径"""
    d = pts[:, [0, 2]] - c; H = ConvexHull(d).equations; u = np.stack([np.sin(th), np.cos(th)], 1); q = u @ H[:, :2].T; return np.min(np.where(q > 1e-3, -H[:, 2] / np.maximum(q, 1e-3), 9), 1)
NP, WP = 24, .098                       # 褶数、每褶用布（也是格子的循环宽）
def skirt(under, yw=1.105, yh=.645, name='skirt', slope=.20, g=.0095, rows=None, stiff=1., fit_=.006, aline=False):
    """顺风褶：每褶一长面一回折，布料是直纹的整幅，腰上叠得多、下摆叠得少。腰头一圈钉在腰上，褶线之间有弱弹簧（熨褶）"""
    h = .008 * HSM; nr = rows or int(round((yw - yh) / h)); nf_, nb_ = (7, 5) if HSM < 1.2 else (5, 3); m = nf_ + nb_; ncol = NP * m; Y = np.linspace(yw, yh, nr + 1); y0 = bpose(0)[2][:B.nb]; k = gw('uparm', 'loarm', 'hand', *F) < .3; pts = np.vstack([y0[k]] + [u.traj[0].astype(float) for u in under]); c = np.array([0, .012]); th = np.linspace(0, 2 * np.pi, 361); R = []
    for y in Y:
        q = slc(pts, y); cy = np.array([0, np.interp(y, [.85, .95, 1.05, 1.12], [.005, .003, .018, .035])]); r = hull_r(q, th, c) + fit_; R.append(r)
    R = np.array(R); dy = Y[0] - Y[1]; hip = np.argmin(np.abs(Y - .93))
    if aline:      # 从腰到摆一条直线，刚好擦过胯，不鼓肚子
        from scipy.ndimage import gaussian_filter1d; n0 = int(.045 / dy); dd = np.maximum(Y[n0] - Y, 0)[:, None]; sl = np.maximum(((R[n0 + 3:] - R[n0:n0 + 1]) / np.maximum(dd[n0 + 3:], 1e-6)).max(0), slope); sl = np.maximum(gaussian_filter1d(sl, 14, mode='wrap'), slope); R[n0:] = np.maximum(R[n0:n0 + 1] + sl * dd[n0:], R[n0:])
    for i in range(1, nr + 1): R[i] = np.maximum(R[i], R[i - 1] + (slope * dy if i > 6 and not aline else 0))
    from scipy.ndimage import gaussian_filter1d; R = gaussian_filter1d(gaussian_filter1d(R, 6, axis=1, mode='wrap'), 2, axis=0, mode='nearest'); x = np.zeros((nr + 1, ncol, 3)); uv = np.zeros((nr + 1, ncol + 1, 2)); D = np.zeros(nr + 1)
    def lay(R, Y, i):
        q = np.stack([R * np.sin(th), R * np.cos(th)], 1) + c; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; return q, s
    for i, y in enumerate(Y):
        q, s = lay(R[i], y, i); per = s[-1]; dl = per / NP; d = max((WP - dl) / 2, .004); D[i] = dl; gi = g * np.interp(i / nr, [0, .08, .4, 1], [.15, .4, .65, 1.25] if aline else [.42, .5, .75, 1.25]); t, z, U = [], [], []
        for p in range(NP):
            for j in range(nf_): a = j / nf_; t.append(p * dl + a * (dl + d)); z.append(gi * a); U.append(p * WP + a * (dl + d))
            for j in range(nb_): a = j / nb_; t.append((p + 1) * dl + d * (1 - a)); z.append(gi * (1 - a)); U.append(p * WP + dl + d + a * d)
        t = np.array(t) % per; z = np.array(z); a = np.stack([np.interp(t, s, q[:, k]) for k in (0, 1)], 1); n = norm(a - c); a = a + n * z[:, None]; x[i] = np.stack([a[:, 0], np.full(ncol, y), a[:, 1]], 1); uv[i, :, 0] = np.r_[U, NP * WP]; uv[i, :, 1] = -(yw - y) * 1.02
    w = Wear(name, h); w.nv = (nr + 1) * ncol; w.x0 = x.reshape(-1, 3); I = lambda i, j: i * ncol + j % ncol; T, UV = [], []; i, j = [a.ravel() for a in np.meshgrid(np.arange(nr), np.arange(ncol), indexing='ij')]; alt = ((i + j) % 2 == 0)[:, None]
    a, b, c_, d_ = I(i, j), I(i, j + 1), I(i + 1, j + 1), I(i + 1, j); ua, ub, uc, ud = uv[i, j], uv[i, j + 1], uv[i + 1, j + 1], uv[i + 1, j]; st = lambda *q: np.stack(q, 1); w.tri = np.vstack([np.where(alt, st(a, d_, b), st(a, d_, c_)), np.where(alt, st(b, d_, c_), st(a, c_, b))]); al = alt[:, :, None]; w.uvt = np.vstack([np.where(al, st(ua, ud, ub), st(ua, ud, uc)), np.where(al, st(ub, ud, uc), st(ua, uc, ub))])
    w.quad = st(a, d_, c_, b); w.uvq = st(ua, ud, uc, ub); w.seam = np.zeros(w.nv, bool); w.fold = set(); A_ = np.arange(NP) * m; B_ = A_ + nf_; S, SL, SK = [], [], []
    for r in range(nr):      # 折线是锐折：几乎不抗弯；相邻褶线之间弱弹簧
        for q in np.r_[A_, B_]: w.fold.add(tuple(sorted((I(r, q), I(r + 1, q)))))
    for r in range(1, nr + 1):
        top = r * dy < .055; kk = 4000 if top else 60 * stiff
        for base in (A_, B_): S.append(np.stack([I(r, base), I(r, base + m)], 1)); q = np.linalg.norm(w.x0[S[-1][:, 0]] - w.x0[S[-1][:, 1]], axis=1); SL.append(q * (1 if top else .97)); SK.append(np.full(NP, kk))
        S.append(np.stack([I(r, B_), I(r, A_ + m + nf_ // 2)], 1)); SL.append(np.linalg.norm(w.x0[S[-1][:, 0]] - w.x0[S[-1][:, 1]], axis=1)); SK.append(np.full(NP, 4000 if top else 25 * stiff))
    w.spr = (np.vstack(S), np.concatenate(SL), np.concatenate(SK)); n0 = 4 * ncol; pin = np.arange(n0); cache = {}; W0 = [None]
    def pf(i):
        if i not in cache: cache[i], W0[0] = bskin(w.x0[pin], i, W0[0])
        return cache[i]
    # 腰头只跟骨盆和腰走，不跟大腿
    _, wt = bskin(w.x0[pin], 0); wt[:, [IDX[n] for n in NAMES if n not in ('hips', 'spine1', 'spine2')]] = 0; wt = wt.mean(0)[None] * np.ones((n0, 1)); W0[0] = wt / wt.sum(1, keepdims=True); w.pin = (pin, pf); w.ncol, w.nr, w.m, w.Bc, w.Ac, w.yw = ncol, nr, m, B_, A_, yw; w.P = {}; w.pan = {}; return w.outward()
def run_skirt(w, under, **k):
    sf = np.ones(w.nv) * 3.; w.run(under, rho=.30, B=1.6e-4, thick=.0034, springs=w.spr, pins=w.pin, stiff=sf, off=.0035, foldk=.004, ramp=.3, damp=3., mu=.25, **k); w.raw = w.traj.copy(); return press(w, under)
def press(w, under=(), waist=.0040, mid=.0062, hem=.0115, even=.65):
    """熨褶：布料算出来的只取裙子整体的走向（每褶外折线那一圈）和下摆高低，褶子照样板重新叠一遍——
    间距匀开 even 成，每褶的长面从里折线斜着抬到外折线，回折和下一褶压在底下，层与层不会互相戳穿。越往下摆挑得越开"""
    nr, nc, m, nf_ = w.nr, w.ncol, w.m, w.Bc[0]; nb_ = m - nf_; j = np.arange(m); amp = np.interp(np.arange(nr + 1) / nr, [0, .10, .45, 1], [waist, waist, mid, hem]); u = np.linspace(0, NP, 481)
    from scipy.ndimage import gaussian_filter1d; from scipy.interpolate import CubicSpline
    for i in range(len(w.traj)):
        X = w.traj[i].reshape(nr + 1, nc, 3).astype(float); q = X[:, w.Bc]; sm = getattr(w, 'smo', (.9, 1.5)); q = gaussian_filter1d(gaussian_filter1d(q, sm[0], axis=1, mode='wrap'), sm[1], axis=0, mode='nearest'); q[:4] = X[:4, w.Bc]
        for r in range(nr + 1):
            C = CubicSpline(np.arange(NP + 1), np.vstack([q[r], q[r, :1]]), bc_type='periodic'); c = C(u); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c[:, [0, 2]], axis=0), axis=1))]; per = s[-1]; dl = per / NP; sb = s[::20][:NP]; ev = np.arange(NP) * dl; ev = ev + (sb - ev).mean(); S_ = ev * even + sb * (1 - even); d = max((WP - dl) / 2, .004)
            a = np.where(j <= nf_, j / nf_, 1 - (j - nf_) / nb_); t = (S_[:, None] - np.where(j <= nf_, (dl + d) * (1 - a), d * (1 - a))).ravel(); z = np.tile(amp[r] * (np.where(j <= nf_, a ** 1.4, a) - 1), NP); tt = np.interp(t % per, s, u); p = C(tt); g = C(tt, 1); n = np.stack([-g[:, 2], 0 * t, g[:, 0]], 1); n = norm(n * np.sign((n * (p - q[r].mean(0))).sum())); X[r] = p + n * z[:, None]
        for u_ in under:      # 褶子压进去的那几层别碰到安全裤：不够的地方整片往外让，左右上下抹匀
            c0 = X.mean(1, keepdims=True); o = norm((X - c0) * [1, 0, 1]).reshape(-1, 3); y = u_.traj[i].astype(float); dd, ix = cKDTree(y).query(X.reshape(-1, 3)); h = ((X.reshape(-1, 3) - y[ix]) * u_.normals(i)[ix]).sum(1); e = np.where(dd < .04, np.clip(.0035 - h, 0, .02), 0).reshape(nr + 1, nc)
            if e.max() > 0: from scipy.ndimage import maximum_filter; e = gaussian_filter1d(gaussian_filter1d(maximum_filter(e, (9, 3 * m), mode=('nearest', 'wrap')), m, axis=1, mode='wrap'), 2.5, axis=0, mode='nearest'); X = X + (o * e.reshape(-1, 1)).reshape(X.shape)
        w.traj[i] = X.reshape(-1, 3)
    return w
def skirt_shell(w):
    """裙子给外层当碰撞体：只留外面看得见的褶面，法线一律朝外（不然折进去的那面会把外衣往里拽）"""
    X = w.x0.reshape(w.nr + 1, w.ncol, 3); k = np.zeros((w.nr + 1, w.ncol), bool)
    for a in range(w.ncol):
        if (a % w.m) >= 3 and (a % w.m) <= w.Bc[0]: k[:, a] = 1
    k = k.ravel(); s = Still('skirt', np.zeros((0, 3), int), w.traj[:, k]); ro = np.repeat(np.arange(w.nr + 1), w.ncol)[k]; cnt = np.bincount(ro)
    def nrm(i): x = s.traj[i].astype(float); c = np.stack([np.bincount(ro, x[:, j]) / cnt for j in (0, 2)], 1)[ro]; n = np.stack([x[:, 0] - c[:, 0], np.full(len(x), .012), x[:, 2] - c[:, 1]], 1); return norm(n)
    s.nrm = nrm; return s
def skirt_item(w, tex, name='skirt', per=WP, vper=None):
    """格子贴图一循环 = 一褶用布，所以每褶花样对齐"""
    vper = vper or per; uv = w.uvq.reshape(-1, 2) / [per, vper]; n = len(w.quad); np.savez(W + f'w_{name}.npz', v=w.traj[FI], v_rest=w.traj[FIN], f=w.quad, vt=uv, ft=np.arange(4 * n).reshape(-1, 4), cre=np.array([(r * w.ncol + q, (r + 1) * w.ncol + q) for r in range(w.nr) for q in np.r_[w.Ac, w.Bc]])); return dict(name=name, npz=f'w_{name}.npz', uv='vt', tex=W + f'w_{tex}_c.png', bump=W + f'w_{tex}_h.png', bumpd=BD, rough=.86, sheen=.2, thick=.0011, sub=1)
def waistband(w, hgt=.034, name='waistband', **k):
    """腰头：裹在褶外面的一条直带"""
    xs = []; rows = int(np.ceil(hgt / (w.x0[0, 1] - w.x0[w.ncol, 1])))
    for i in (FIN, FI):
        X = w.traj[i].reshape(w.nr + 1, w.ncol, 3).astype(float); th = np.linspace(0, 2 * np.pi, 97)[:-1]; o = []
        for r in range(rows + 1): q = X[min(r, w.nr)]; c = q.mean(0); R = hull_r(q, th, c[[0, 2]]) + .0016; o.append(np.stack([c[0] + R * np.sin(th), np.interp(th, *(lambda a, y: (np.sort(a), y[np.argsort(a)]))(np.arctan2(q[:, 0] - c[0], q[:, 2] - c[2]) % (2 * np.pi), q[:, 1])), c[2] + R * np.cos(th)], 1))
        o = np.array(o); top = o[0].copy(); top[:, 1] += .002; xs.append(np.vstack([o[0] * [.985, 1, .985] + [0, 0, .0003], top, *o[1:]]))
    n = 96; k_ = np.arange(n); k1 = (k_ + 1) % n; f = np.vstack([np.stack([k_ + a * n, k_ + a * n + n, k1 + a * n + n, k1 + a * n], 1) for a in range(rows + 1)]); return still(name, xs, f, **{**dict(rough=.85, thick=.0014, sub=2), **k})
# ---------- 袜子 ----------
def leg_frame(d, i=0):
    P = bpose(i)[0]; return P[IDX['calf' + d]], P[IDX['foot' + d]]
def loose_sock(d, shoe, ytop=.312, ybot=.088, extra=1.80, flare=.55, nz=5):
    """泡泡袜：长筒的粗罗纹布套在小腿上，上口贴住，下面堆着垂到鞋面。初始就是一圈圈手风琴褶，再让它自己塌下来。夏天的：短、薄、只堆两三道；下口被圈在鞋帮以内，不会塌到鞋外"""
    h = .0065 * HSM; ka, fa = leg_frame(d); y0 = bpose(0)[2][:B.nb]; k = gw('calf' + d, 'foot' + d, 'thigh' + d) > .5; pts = y0[k]; L = (ytop - ybot) * extra; nr = int(L / h); ns = int(.43 / h); th = np.arange(ns) / ns * 2 * np.pi; s = np.linspace(0, 1, nr + 1); rs = np.random.RandomState(5 if d == 'L' else 9)
    y = ytop - (ytop - ybot) * s ** .92; warp = np.interp(s, np.linspace(0, 1, 14), np.cumsum(np.r_[0, rs.uniform(.6, 1.4, 13)])); warp = warp / warp[-1] * nz; pr = np.stack([rs.uniform(0, 6.3, 5), rs.uniform(.15, .5, 5)], 1); x = np.zeros((nr + 1, ns, 3)); uv = np.zeros((nr + 1, ns + 1, 2)); up = norm(ka - fa)
    for i in range(nr + 1):
        c = fa + up * ((y[i] - fa[1]) / up[1]) if y[i] > fa[1] + .0 else np.array([fa[0], y[i], fa[2] + .5 * (fa[1] - y[i])]); q = slc(pts, y[i]); r = hull_r(q, th, c[[0, 2]]); r = np.minimum(r, .062 if y[i] < .13 else 9); a = smooth(np.array((s[i] - .05) / .22)); w_ = sum(m * np.sin((j + 1) * th + p) for j, (p, m) in enumerate(pr)); amp = a * (.008 + .011 * s[i]) ; r = r + .0055 + .012 * a * s[i] ** .6 * flare + amp * (1 + np.sin(2 * np.pi * warp[i] + .9 * w_)); lift = .030 * smooth(np.cos(th)) * smooth(np.array((s[i] - .35) / .65)) * (ytop - ybot) / .325; x[i] = np.stack([c[0] + r * np.sin(th), y[i] + lift + .006 * a * np.sin(th + 1.7 * i / nr * 6), c[2] + r * np.cos(th)], 1); gir = np.interp(s[i], [0, .12, .35, 1], [.285, .31, .37, .43]); uv[i, :, 0] = np.arange(ns + 1) / ns * gir; uv[i, :, 1] = -L * s[i]
    w = Wear('sock' + d, h); w.nv = (nr + 1) * ns; w.x0 = x.reshape(-1, 3); I = lambda i, j: i * ns + j % ns; i, j = [a.ravel() for a in np.meshgrid(np.arange(nr), np.arange(ns), indexing='ij')]; al = ((i + j) % 2 == 0)[:, None]; st = lambda *q: np.stack(q, 1); a, b, c_, d_ = I(i, j), I(i, j + 1), I(i + 1, j + 1), I(i + 1, j); ua, ub, uc, ud = uv[i, j], uv[i, j + 1], uv[i + 1, j + 1], uv[i + 1, j]
    w.tri = np.vstack([np.where(al, st(a, d_, b), st(a, d_, c_)), np.where(al, st(b, d_, c_), st(a, c_, b))]); A2 = al[:, :, None]; w.uvt = np.vstack([np.where(A2, st(ua, ud, ub), st(ua, ud, uc)), np.where(A2, st(ub, ud, uc), st(ua, uc, ub))]); w.quad = st(a, d_, c_, b); g = np.arange(ns + 1) / ns; UQ = np.stack([np.broadcast_to(g, (nr + 1, ns + 1)), np.broadcast_to(s[:, None] * L, (nr + 1, ns + 1))], 2); w.uvq = st(UQ[i, j], UQ[i + 1, j], UQ[i + 1, j + 1], UQ[i, j + 1]); w.seam = np.zeros(w.nv, bool); w.fold = set(); pin = np.arange(4 * ns); W0 = [None]; cache = {}
    def pf(i):
        if i not in cache: cache[i], W0[0] = bskin(w.x0[pin], i, W0[0])
        return cache[i]
    w.pin = (pin, pf); w.len = L; rr = np.round(np.array([.05, .26, .46, .66, .86]) * nr).astype(int); jj = np.arange(0, ns, 3); S = np.vstack([np.stack([I(rr[q], jj), I(rr[q + 1], jj)], 1) for q in range(4)]); spr = (S, np.linalg.norm(w.x0[S[:, 0]] - w.x0[S[:, 1]], axis=1) * np.repeat([.94, 1., 1.05, 1.1], len(jj)), np.full(len(S), 160.)); w.P = {}; w.pan = {}; return w.outward().run(shoe, springs=spr, rho=.26, B=2.6e-4, thick=.0042, off=.0035, pins=w.pin, ramp=.4, kc=2e3, mu=.5, damp=6., extra=corral(d))
def corral(d, side=.054, back=.066, front=.100, h=.075, low=.070):
    """袜子下口的围栏：脚踝附近的点出不了鞋帮的椭圆，也掉不进鞋口里面（后跟、两侧都搭在鞋帮外）"""
    def f(x, i):
        P, R = bpose(int(i))[:2]; b = IDX['foot' + d]; R0 = bpose(0)[1][b]; M = R[b] @ R0.T; q = (x - P[b]) @ M; k = q[:, 1] < h; e = np.sqrt((q[:, 0] / side) ** 2 + (q[:, 2] / np.where(q[:, 2] > 0, front, back)) ** 2); u = np.clip((h - q[:, 1]) / .03, 0, 1); s = np.where(k & (e > 1), 1 - u * (1 - 1 / np.maximum(e, 1)), 1); v = np.sqrt((q[:, 0] / (side - .007)) ** 2 + (q[:, 2] / (back - .006)) ** 2); s = np.where((q[:, 1] < .004) & (q[:, 2] < .012) & (v < 1), 1 + .5 * (1 / np.maximum(v, .3) - 1), s); q[:, 0] *= s; q[:, 2] *= s; lo = low - P[b][1]; q[:, 1] = np.maximum(q[:, 1], lo); x[:] = q @ M.T + P[b]
    return f
def section_r(v, t, y, th, c):
    """网格在高度 y 的真实截面 → 各方位角上最外侧的半径（不取凸包，脚背那种凹进去的地方也贴得住）"""
    p = []
    for a, b in ((0, 1), (1, 2), (2, 0)): u, q = v[t[:, a]], v[t[:, b]]; k = (u[:, 1] - y) * (q[:, 1] - y) < 0; f = ((y - u[k, 1]) / (q[k, 1] - u[k, 1]))[:, None]; p.append(u[k] + f * (q[k] - u[k]))
    p = np.vstack(p)[:, [0, 2]] - c; a = np.arctan2(p[:, 0], p[:, 1]); r = np.hypot(p[:, 0], p[:, 1]); b = np.arange(-24, 24) * np.pi / 24; R = np.array([r[np.abs((a - x + np.pi) % (2 * np.pi) - np.pi) < .12].max() if (np.abs((a - x + np.pi) % (2 * np.pi) - np.pi) < .12).any() else np.nan for x in b]); g = np.isfinite(R); return np.interp((th + np.pi) % (2 * np.pi) - np.pi, b[g], R[g], period=2 * np.pi)
def fit_sock(d, ytop=.180, ybot=.055, ease=.0032, name='anklet', bunch=.0009, h=.005, cut=1.):
    """贴腿的袜子（短袜、中筒袜）：上口齐平，脚踝有几道浅褶，下口藏进鞋里。带罗纹坐标，花色用 sock_tex 那一类贴图"""
    ka, fa = leg_frame(d); y0 = bpose(0)[2][:B.nb]; tl = B.tri[(gw('calf' + d, 'foot' + d, 'toe' + d, 'thigh' + d)[B.tri] > .5).all(1)]; nr = int((ytop - ybot) / h); ns = 56; th = np.arange(ns) / ns * 2 * np.pi; Y = np.linspace(ytop, ybot, nr + 1); up = norm(ka - fa); R, C_ = [], []
    for y in Y: c = fa + up * ((y - fa[1]) / up[1]) if y > fa[1] else np.array([fa[0], y, fa[2] + .6 * (fa[1] - y)]); C_.append(c); R.append(np.minimum(section_r(y0, tl, y, th, c[[0, 2]]), .10))
    from scipy.ndimage import gaussian_filter1d; R = gaussian_filter1d(gaussian_filter1d(np.array(R), 1.2, axis=1, mode='wrap'), 1.5, axis=0, mode='nearest') + np.where(np.cos(th) > .25, ease - cut * .0075 * smooth((.116 - Y[:, None]) / .022), ease - cut * .0085 * smooth((.092 - Y[:, None]) / .012)); rs = np.random.RandomState(3 if d == 'L' else 8); ph = rs.uniform(0, 6.3, 3); s = np.linspace(0, 1, nr + 1)[:, None]; w_ = np.exp(-((Y[:, None] - .125) / .030) ** 2); R = R + bunch * 1.6 * w_ * (1 + np.sin(Y[:, None] / .0105 * 2 * np.pi + 1.1 * np.sin(th + ph[0]) + .6 * np.sin(2 * th + ph[1]))); C_ = np.array(C_)
    x = np.stack([C_[:, None, 0] + R * np.sin(th), np.broadcast_to(Y[:, None], R.shape), C_[:, None, 2] + R * np.cos(th)], 2).reshape(-1, 3); i, j = [a.ravel() for a in np.meshgrid(np.arange(nr), np.arange(ns), indexing='ij')]; I = lambda i, j: i * ns + j % ns; f = np.stack([I(i, j), I(i + 1, j), I(i + 1, j + 1), I(i, j + 1)], 1); g = np.arange(ns + 1) / ns; v = ytop - Y; uv = np.stack([np.stack([g[a], v[b]], 1) for a, b in ((j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i))], 1); w = Wear(name + d, h); w.nv = len(x); w.x0 = x; w.quad = f; w.uvq = uv; W0 = [None]; tr = {}
    for k in (0, FIN, FI): tr[k], W0[0] = bskin(x, k, W0[0])
    w.traj = tr; w.tri = tris(f); return w
def sock_tex(name='sock', c=(.86, .85, .82), n=58, amp=.0017, knit=1.):
    """罗纹：一圈 n 条竖棱（泡泡袜 58，短袜 84）。贴图横向一圈、纵向 4 厘米一循环"""
    H_, W_ = 256, 3480; u = np.arange(W_) / W_ * n; s = np.abs(np.sin(np.pi * u)) ** .8; v = np.arange(H_) / H_; k = np.abs(np.sin(np.pi * (v[:, None] * 12 + .3 * np.abs((u % 1) - .5)))); Z = (s[None] * amp + .0001 * knit * k).astype(np.float32); C = np.array(c, np.float32) * (.74 + .26 * s[None, :, None] * np.ones((H_, 1, 1))) * (1 - .04 * knit * (1 - k[..., None])); save_tex(name, C, Z); return name
def sock_item(w, tex='sock'):
    n = len(w.quad); uv = w.uvq.reshape(-1, 2) / [1, .04]; nm = 'w_' + w.name + '.npz'; np.savez(W + nm, v=w.traj[FI], v_rest=w.traj[FIN], f=w.quad, vt=uv, ft=np.arange(4 * n).reshape(-1, 4)); return dict(name=w.name, npz=nm, uv='vt', tex=W + f'w_{tex}_c.png', bump=W + f'w_{tex}_h.png', bumpd=BD, rough=.92, sheen=.3, thick=.0015, sub=1)
def crew_sock(d, ytop=.335, color=(.013, .013, .015)):
    """贴腿的中筒袜，上口一圈罗纹"""
    y0 = V0Y; m = (y0 < ytop + .02) & (gw('calf' + d, 'foot' + d, 'toe' + d, 'thigh' + d) > .5); s = body_bit('crew' + d, m, np.full(B.nb, .0030), n=32, frames='key'); return s
def crew_item(s, ytop, color=(.013, .013, .015), name=None):
    """袜口按高度裁平：上口的点沿小腿方向拉到同一高度"""
    xs = []; x0 = s.traj[0].astype(float); e = np.sort(np.vstack([s.tri[:, [0, 1]], s.tri[:, [1, 2]], s.tri[:, [2, 0]]]), 1); u, c = np.unique(e, axis=0, return_counts=True); bd = np.unique(u[c == 1]); return still(name or s.name, (s.traj[FIN], s.traj[FI]), s.tri, color=list(color), rough=.88, sheen=.2, sub=2, thick=.0016)
