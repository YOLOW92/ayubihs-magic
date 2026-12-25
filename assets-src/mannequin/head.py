"""头：从身体网格取头形，抹掉五官，做成 egg（光蛋）和 relief（只剩几毫米起伏）；五种发型是一整块塑出来的硬壳。都在立裁姿势坐标里。
产物 work/head_<f|m>.pkl：{egg, relief, hair:{名: 网格}}，网格带高模法线，还没减面"""
import numpy as np, pickle, sys
from skimage.measure import marching_cubes
from scipy.ndimage import gaussian_filter as GF, map_coordinates as MC
from scipy.spatial import cKDTree as KD
from fig2 import *; from mesh import mk, norm, sub
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def fib(n): i = np.arange(n) + .5; y = 1 - 2 * i / n; a = np.pi * (1 + 5 ** .5) * i; r = np.sqrt(1 - y * y); return np.stack([np.cos(a) * r, y, np.sin(a) * r], 1)
def aed(d): return np.degrees(np.arctan2(d[:, 0], d[:, 2])), np.degrees(np.arcsin(np.clip(d[:, 1], -1, 1)))      # 方位 0 = 正前，仰角
class Noise:
    def __init__(s, seed): s.r = np.random.RandomState(seed); s.g = [GF(s.r.normal(size=(256, 256)), 1.2, mode='wrap') for _ in range(4)]; s.g = [g / g.std() for g in s.g]
    def __call__(s, u, v, k=0): return MC(s.g[k], [np.mod(u, 256), np.mod(v, 256)], order=1, mode='wrap')
def build(sex):
    import trimesh; from trimesh.ray.ray_pyembree import RayMeshIntersector
    F = Fig(sex, 'S1', nf=1); y = F.rest; hd = F.w[:, IDX['head']]; k = hd > .6; top = y[k][:, 1].max(); P = F.P0; fz = y[k][:, 2]; c = np.array([0, top - (.105 if sex == 'f' else .11), (np.percentile(fz, 1) + np.percentile(fz, 99)) / 2 - .008]); D = fib(24000); R = RayMeshIntersector(trimesh.Trimesh(y, F.t, process=False))
    loc, ri, ti = R.intersects_location(c + D * .4, -D, multiple_hits=False); r = np.full(len(D), np.nan); r[ri] = .4 - np.linalg.norm(loc - c - D[ri] * .4, axis=1); az, el = aed(D); ear = (np.abs(np.abs(az) - 98) < 26) & (np.abs(el + 12) < 28); eye = (np.abs(np.abs(az) - 24) < 13) & (np.abs(el + 8) < 8); bad = np.isnan(r) | ear | (el < -62) | (r < .06) | (r > .17); T = KD(D[~bad])
    def low(sig, q=D):
        d, i = T.query(q, k=220 if sig > 8 else 60, workers=4); w = np.exp(-(d / np.radians(sig)) ** 2 / 2) + 1e-9; return (w * r[~bad][i]).sum(1) / w.sum(1)
    r1, r2 = low(4.), low(13.); r2 = r2 * 1.0; face = np.clip(1 - np.abs(az) / 80, 0, 1) * ss(45, 15, np.abs(el + 12)); egg = low(9.) * (1 - face) + r2 * face; egg += .0045 * np.exp(-(az / 26) ** 2 - ((el + 14) / 26) ** 2); dif = np.clip(r1 - egg, -.0045, .0075); dif = np.where(eye, np.minimum(dif, 0) * .55, dif); q4 = KD(D); w4d, w4i = q4.query(D, k=90, workers=4); w4 = np.exp(-(w4d / np.radians(3.2)) ** 2 / 2); dif = (dif[w4i] * w4).sum(1) / w4.sum(1); rel = egg + 1.15 * dif * ss(95, 60, np.abs(az)); hw = egg[(np.abs(az) > 80) & (np.abs(az) < 100) & (np.abs(el) < 15)].mean(); want = .0765 if sex == 'm' else .0735; kx = 1 + (want / hw - 1) * ss(-55, 0, el) * (1 + .25 * ss(10, 50, el))     # 颅宽对到规格
    def widen(a): p = D * a[:, None]; p[:, 0] *= kx; q_ = np.linalg.norm(p, axis=1); i = KD(p / q_[:, None]).query(D)[1]; return q_[i]
    egg, rel = widen(egg), widen(rel); f3 = KD(D).query(D, k=24)[1]; egg = egg[f3].mean(1); print(sex, '头半宽 %.3f 中心' % hw, c.round(3), '顶 %.3f' % top)
    TD = KD(D); h = .0026; g0 = c - [.12, .30, .205]; n = np.array([.24, .45, .345]) / h; n = n.astype(int); G = np.stack(np.meshgrid(*[g0[a] + np.arange(n[a]) * h for a in range(3)], indexing='ij'), -1).reshape(-1, 3); q = G - c; rho = np.linalg.norm(q, axis=1); dd, ii = TD.query(q / (rho[:, None] + 1e-9), k=3, workers=4); ww = 1 / (dd + 1e-3); ww /= ww.sum(1, keepdims=True); at = lambda a: (a[ii] * ww).sum(1); A, E = aed(q / (rho[:, None] + 1e-9))
    # 脖子：身体截面放样
    nk = y[(F.isarm < .3) & (y[:, 1] > P[IDX['neck'], 1] - .16)]; ys = np.arange(P[IDX['neck'], 1] - .15, c[1] - .02, .006); Rn = np.zeros((len(ys), 72)); ctr = np.zeros((len(ys), 2)); an = np.arange(72) * 5.
    nb = y[(F.w[:, IDX['neck']] + hd > .5) & (y[:, 1] < c[1] - .02)]
    for j, yy in enumerate(ys):
        s = nk[np.abs(nk[:, 1] - yy) < .008]; u = P[IDX['neck']] + (P[IDX['head']] - P[IDX['neck']]) * (yy - P[IDX['neck'], 1]) / (P[IDX['head'], 1] - P[IDX['neck'], 1]); ctr[j] = [0, u[2]]; a = np.degrees(np.arctan2(s[:, 0], s[:, 2] - u[2])) % 360; rr = np.hypot(s[:, 0], s[:, 2] - u[2]); Rn[j] = [np.median(rr[(np.abs((a - x + 180) % 360 - 180) < 8)]) if (np.abs((a - x + 180) % 360 - 180) < 8).any() else np.nan for x in an]
    fm = (hd > .6) & (np.abs(y[:, 0]) < .02) & (y[:, 2] > c[2] + .04); chin = y[fm][:, 1].min(); jr = np.nanmean(Rn, 1); jr[(ys < chin - .09) | (ys > c[1] - .05)] = 9; jm = int(np.nanargmin(jr)); print('脖最细 %.3f 下巴 %.3f 半径 %.3f' % (ys[jm], chin, jr[jm])); Rn[jm:] = Rn[jm]; Rn = np.where(np.isnan(Rn), np.nanmean(Rn, 1, keepdims=True), Rn); Rn = GF(Rn, [1.5, 1.5], mode=['nearest', 'wrap']); jy = np.clip((G[:, 1] - ys[0]) / .006, 0, len(ys) - 1); cz = np.interp(G[:, 1], ys, ctr[:, 1]); an_ = np.degrees(np.arctan2(G[:, 0], G[:, 2] - cz)) % 360 / 5; dn = np.hypot(G[:, 0], G[:, 2] - cz) - MC(np.c_[Rn, Rn[:, :1]], [jy, an_], order=1); dn = np.maximum(dn * .9, (G[:, 1] - np.clip(chin + .004 - 1.1 * (G[:, 2] - c[2]), chin - .005, c[1] - .02)) * .7)
    out = dict(c=c, r=egg, D=D); sh = tuple(n)
    def iso(f, sig=.6):
        f = GF(f.reshape(sh), sig); v, t, no, _ = marching_cubes(f, 0, spacing=(h,) * 3); g = np.stack(np.gradient(f, h), -1); nn = norm(np.stack([MC(g[..., a], (v / h).T, order=1) for a in range(3)], 1)); t = t[:, ::-1]; v = v + g0; fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
        if (fn * nn[t[:, 0]]).sum() < 0: t = t[:, ::-1]
        return v, t, nn
    low_ = P[IDX['neck'], 1] - .13
    H = {}
    for k_, a in (('egg', egg), ('relief', rel)):
        f = smin(rho - at(a), dn, .022); f = np.maximum(f, low_ - G[:, 1]); H[k_] = f; v, t, nn = iso(f); keep = (v[t][:, :, 1] > low_ + .004).all(1); m = mk(v, t[keep], 'paint', np.stack([np.arctan2(v[:, 0] - c[0], v[:, 2] - c[2]) * .085 + .3, v[:, 1] - low_ + .02], 1), nn); out[k_] = m
    hf = H['egg']; ra = at(egg); nz = Noise(5 if sex == 'f' else 9); hair = {}
    def crown(cd):
        """以发旋为极点的坐标：绕旋角度（横过发丝），离旋角距（顺着发丝）"""
        cd = norm(np.array(cd, float)); u = norm(np.cross([1, 0, .01], cd)); w = np.cross(cd, u); d = q / (rho[:, None] + 1e-9); return np.degrees(np.arctan2(d @ u, d @ w)), np.degrees(np.arccos(np.clip(d @ cd, -1, 1)))
    def groove(ps, la, fr, wav=1., seed=0):
        w = ps + wav * 6 * nz(la * .06 + 7, ps * .03, 1) + wav * 1.5 * nz(la * .2, ps * .1, 2); a = nz(w * fr * .35 + seed, la * .035, 0); b = nz(w * fr + seed * 3, la * .05, 3); return a * .62 + b * .38
    def line(pts):
        """发际线：方位 -> 仰角"""
        p = np.array(pts, float); return np.interp(np.abs(A), p[:, 0], p[:, 1])
    def cap(t, hl, gr, amp, soft=9.):
        e = E - hl; m = ss(0, soft, e); th = t * m + gr * amp * m; return rho - ra - np.maximum(th, -.004) + .0015 * (1 - ss(-1, 1.5, e)) * 4
    def emit(nm, f):
        v, t, nn = iso(f, .45); d = MC(hf.reshape(sh), ((v - g0) / h).T, order=1); keep = (d[t] > .0012).any(1); m = mk(v, t[keep], 'hair', np.stack([np.arctan2(v[:, 0], v[:, 2] - c[2]) * .09 + .3, v[:, 1] - c[1] + .3], 1), nn); hair[nm] = sub(m, np.ones(len(m['t']), bool)); print(nm, len(m['t']))
    top_ = ss(5, 60, E); fr_ = np.clip(1 - np.abs(A) / 90, 0, 1); men = line([[0, 41], [22, 43], [40, 36], [52, 22], [62, 8], [72, 2], [80, -14], [88, -16], [98, 4], [115, 0], [128, -22], [150, -44], [180, -48]])
    ps, la = crown([.012, .80, -.60]); g1 = groove(ps, la, .42); g2 = groove(ps, la, .7, 1.6, 40)
    if sex == 'm':
        side = q[:, 0]; pt = np.exp(-((side - .032) / .006) ** 2) * ss(20, 45, E) * fr_
        emit('short', cap(.0075 + .021 * top_ + .010 * top_ * fr_ - .009 * pt, men, g1, .0042)); emit('short2', cap(.0065 + .012 * top_ + .004 * fr_ * top_, men + 2, g2, .0032, 7.))
    lad = line([[0, 42], [25, 40], [45, 27], [58, 12], [68, -4], [78, -12], [92, -8], [104, -2], [116, -10], [135, -36], [180, -46]])
    if sex == 'f':
        # 齐肩：头顶一层加下面一圈垂下来的壳
        ps, la = crown([.02, .97, -.22]); g = groove(ps, la, .5, .8); az_ = np.degrees(np.arctan2(G[:, 0], G[:, 2] - c[2])); R0 = np.interp(np.abs(az_), [0, 55, 75, 95, 130, 180], [.09, .088, .087, .091, .102, .105]); yy = G[:, 1] - c[1]; az0 = np.linspace(-180, 180, 73); e0 = egg[KD(D).query(np.stack([np.sin(np.radians(az0)), 0 * az0, np.cos(np.radians(az0))], 1), k=12)[1]].mean(1); R0 = R0 * ss(0, -.075, yy) + (np.interp(az_, az0, e0) + .019) * (1 - ss(0, -.075, yy)); drop = -.150; flare = .006 * np.clip(-yy / .15, 0, 1) - .012 * ss(.0, .05, yy) - .010 * ss(-.115, -.150, yy); gv = groove(az_ * 1.05, 60 - yy * 300, .5, .8); rr = np.hypot(G[:, 0], G[:, 2] - c[2]); d1 = rr - (R0 + flare + gv * .0042); sheet = np.maximum(d1, -(d1 + .016)); edge = np.interp(yy, [-.16, -.10, -.03, .03, .06], [62, 58, 50, 44, 30]) + gv * 2.5; sheet = np.maximum(sheet, (edge - np.abs(az_)) * .0016); sheet = np.maximum(sheet, drop + gv * .004 - yy); sheet = np.maximum(sheet, yy - .05); parting = np.exp(-((G[:, 0] - .018) / .005) ** 2) * ss(30, 60, E) * .006
        emit('bob', smin(cap(.017 + .008 * top_ - parting, line([[0, 48], [20, 44], [38, 26], [50, 4], [62, -8], [180, -20]]), g, .0038, 6.), sheet, .02))
        # 低马尾
        tie = norm(np.array([0, -.12, -1.])); ps, la = crown(tie); g = groove(ps, la, .55, .5); base = cap(.0085 + .004 * top_, lad, g, .0024, 7.); tp = c + tie * .098; pts = np.array([tp, tp + [0, -.012, -.030], tp + [.004, -.055, -.050], tp + [.012, -.13, -.048], tp + [.016, -.215, -.036]]); rad = np.array([.016, .024, .029, .024, .008])
        d = np.full(len(G), 1e9); acc = 0; S = np.zeros(len(G)); AN = np.zeros(len(G))
        for i in range(4):
            e = pts[i + 1] - pts[i]; L = np.linalg.norm(e); t = np.clip((G - pts[i]) @ e / L ** 2, 0, 1); w = G - pts[i] - t[:, None] * e; dl = np.linalg.norm(w * [1, 1, 1.25], axis=1) - (rad[i] + (rad[i + 1] - rad[i]) * t); k = d > dl; d[k] = dl[k]; S[k] = (acc + t * L)[k]; AN[k] = np.degrees(np.arctan2(w[:, 0], w[:, 2]))[k]; acc += L
        gt = groove(AN, S * 300, .45, .5, 9); tail = d - gt * .0034 * ss(.0, .04, S); band = np.linalg.norm((G - tp - [0, -.004, -.012]) * [1, 1, 1.6], axis=1) - .0175; emit('pony', np.minimum(smin(base, tail, .006), band))
        # 丸子头
        tie = norm(np.array([0, .72, -.70])); ps, la = crown(tie); g = groove(ps, la, .55, .5); base = cap(.0085 + .003 * top_, lad, g, .0024, 7.); bc = c + tie * .128; w = G - bc; hh = w @ tie; pr = np.linalg.norm(w - hh[:, None] * tie, axis=1); a = np.degrees(np.arctan2(w[:, 0], np.cross(tie, [1, 0, 0]) @ w.T)); sw = groove(a + pr * 2600, pr * 500, .28, 1.2, 3); bun = np.sqrt((pr / .043) ** 2 + (hh / .032) ** 2); bun = (bun - 1) * .034 - sw * .0038; emit('bun', smin(base, bun, .005))
    out['hair'] = hair; pickle.dump(out, open(W + f'head_{sex}.pkl', 'wb')); return out
if __name__ == '__main__':
    sx = sys.argv[1]; o = build(sx)
    if len(sys.argv) > 2:
        from rend import rend; c = o['c']; L = []; hs = list(o['hair']); nm = ['egg', 'relief'] + hs
        for i, n in enumerate(nm):
            off = np.array([i * .32, 0, 0]); b = o[n] if n in o else o['relief' if i % 2 else 'egg']; L.append(dict(v=b['v'] + off, t=b['t'], n=b['n'], c=(.62, .52, .45), r=.35))
            if n in hs: m = o['hair'][n]; L.append(dict(v=m['v'] + off, t=m['t'], n=m['n'], c=(.07, .05, .04), r=.35))
        x = (len(nm) - 1) * .16; rend('head_' + sx, L, [(a, c[1] - .02, 2.4, x if a in (0, 180) else x, 0, 3, 17) for a in (0, 35, 180, 215)], size=(1500, 620), cols=1, ao=8, floor=False)
