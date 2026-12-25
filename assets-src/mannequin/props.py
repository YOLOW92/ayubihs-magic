"""配件。make(K, 哪只手, 名) → dict(part 件号, lod=[{m, clear?}]*3, mass, tough, mat)"""
import numpy as np
from parts import *; from recipes import PART
def grip(K, s):
    """手心里握东西的点和三个轴：往指尖、手背朝外、沿虎口（拇指侧）"""
    F = K.F; R = F.R1; P = F.P1; h, m, i, p = (P[IDX[n + s]] for n in ('hand', 'middle1', 'index1', 'pinky1')); f = norm(m - h); th = norm(i - p); k2 = P[IDX['middle2' + s]]; k3 = P[IDX['middle3' + s]]; w = k3 - m; palm = norm(w - (w @ f) * f); palm = norm(palm - (palm @ th) * th); th = norm(th - (th @ f) * f); c = (m + k2) / 2 + palm * .019; return c, f, -palm, th     # 手心朝哪边由手指弯的方向定
def frame(y, z): y = norm(np.asarray(y, float)); z = np.asarray(z, float); z = norm(z - (z @ y) * y); return np.stack([np.cross(y, z), y, z], 1)
def lods(m, a, b): return [dict(m=m), dict(m=simp(m, a)), dict(m=simp(weld(m, 1e-4), b))]
def grid(P, zone, closeu=False, uv=None, flipn=None):
    """点阵 [行, 列, 3] 成面，flipn = 朝外参考中心"""
    a, b = P.shape[:2]; i, j = np.mgrid[0:a - 1, 0:b if closeu else b - 1]; q = lambda x, y: x * b + y % b; T = np.vstack([np.stack([q(i, j), q(i + 1, j), q(i, j + 1)], -1).reshape(-1, 3), np.stack([q(i, j + 1), q(i + 1, j), q(i + 1, j + 1)], -1).reshape(-1, 3)]); V = P.reshape(-1, 3); g = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); ref = V.mean(0) if flipn is None else np.asarray(flipn)
    if (g * (V[T].mean(1) - ref)).sum() < 0: T = T[:, ::-1]
    if uv is None: du = np.linalg.norm(np.diff(P, axis=1), axis=2).mean(); dv = np.linalg.norm(np.diff(P, axis=0), axis=2).mean(); r, c = np.mgrid[0:a, 0:b]; uv = np.stack([c * du, r * dv], -1).reshape(-1, 2) + .1
    return mk(V, T, zone, uv)
def back(m, th): return dict(flip(m), v=m['v'] - m['n'] * th)
def sbox(h, p=5., nu=18, nv=11, c=(0, 0, 0), zone='prop'):
    """圆角软包：超椭球"""
    u = np.arange(nu) / nu * 2 * np.pi; v = np.linspace(-np.pi / 2, np.pi / 2, nv); f = lambda w: np.sign(w) * np.abs(w) ** (2 / p); P = np.stack([h[0] * f(np.cos(v))[:, None] * f(np.sin(u)), h[1] * f(np.sin(v))[:, None] * np.ones(nu), h[2] * f(np.cos(v))[:, None] * f(np.cos(u))], -1) + c; return grid(P, zone, True)
class Head:
    def __init__(s, K):
        import pickle; d = pickle.load(open(f'/content/mqb/work/head_{K.sex}.pkl', 'rb')); s.c, s.T, s.r, s.K = d['c'], KD(d['D']), d['r'], K
    def at(s, az, el, off):
        az, el = np.radians(np.broadcast_arrays(np.asarray(az, float), np.asarray(el, float))); d = np.stack([np.sin(az) * np.cos(el), np.sin(el), np.cos(az) * np.cos(el)], -1); w, i = s.T.query(d, k=6); r = s.r[i].mean(-1); return s.c + d * (r + off)[..., None]
    def out(s, m): K = s.K; M = K.F.R1[IDX['head']] @ K.F.R0[IDX['head']].T; return dict(m, v=K.posed(m['v'], 'head'), n=m['n'] @ M.T)
def make(K, s, n):
    """挂在手上的东西竖直垂着，不跟手转"""
    out = dict(mass=.6, tough=.5, mat='fabric')
    if s:
        c, f, bk, th = grip(K, s); k = PART['prop' + s]; out['part'] = k; axis = th - th[1] * np.array([0, 1, 0]); axis = norm(axis) if np.linalg.norm(axis) > .2 else np.array([0, 0, 1.]); D = frame([0, 1, 0], np.cross(axis, [0, 1, 0]))   # 局部 X 沿把手（前后），Y 上，Z 厚度
        if D[:, 2] @ (c * [1, 0, 1]) < 0: D = D @ np.diag([-1, 1, -1])
    if n == 'briefcase':
        w, h, t = .195, .140, .042; y = -.065 - h; L = [box([w, h, t], [0, y, 0], bev=.010), box([w + .001, .0015, t + .001], [0, y + h * .42, 0], 'metal'), box([w - .004, h * .52, .003], [0, y + h * .42, t + .002], bev=.002), box([.016, .024, .004], [0, y - h * .02, t + .006], 'metal', bev=.002)]
        L += [tube([[-.062, -.062, 0], [-.060, -.018, 0], [-.045, 0, 0], [0, .003, 0], [.045, 0, 0], [.060, -.018, 0], [.062, -.062, 0]], .0075, 8, up=(0, 0, 1))] + [box([.010, .006, .010], [x, -.064, 0], 'metal') for x in (-.062, .062)]
        lo1 = cat([box([w, h, t], [0, y, 0]), tube([[-.06, -.062, 0], [-.045, 0, 0], [.045, 0, 0], [.06, -.062, 0]], .009, 3, up=(0, 0, 1), cap=False)]); lo2 = box([w, h, t], [0, y, 0]); out.update(mass=1.5, lod=[dict(m=xf(q, D, c)) for q in (cat(L), lo1, lo2)], mat='fabric')
    if n in ('tote', 'paperbag'):
        pb = n == 'paperbag'; w, h, t = (.150, .185, .055) if pb else (.180, .185, .045); y0 = -.075 - 2 * h if pb else -.25 - 2 * h; y1 = y0 + 2 * h; ny, nx = 9, 24; u = np.linspace(0, 1, ny); per = []
        for q in range(nx):
            z = q / nx * 4; e, r = int(z), z - int(z); per.append([[-w + 2 * w * r, t], [w, t - 2 * t * r], [w - 2 * w * r, -t], [-w, -t + 2 * t * r]][e])
        per = np.array(per); rg = np.random.RandomState(6); P = np.zeros((ny, nx, 3))
        for i, a in enumerate(u):
            g = 1 - (.30 if pb else .55) * a ** 2 * np.exp(-((np.abs(per[:, 0]) - w) / .02) ** 2) * (np.abs(per[:, 1]) < t * .7); th_ = (1 - .35 * a) if not pb else 1 - .10 * a; bul = 0 if pb else .022 * np.sin(np.pi * min(1, a * 1.15)) * (1 - (per[:, 0] / w) ** 2); P[i, :, 0] = per[:, 0] * g * (1 - (0 if pb else .05 * np.sin(np.pi * a))); P[i, :, 2] = per[:, 1] * th_ + np.sign(per[:, 1]) * bul; P[i, :, 1] = y0 + 2 * h * a - (0 if pb else .018 * a * np.cos(per[:, 0] / w * np.pi / 2))
        P[:, :, [0, 2]] += (rg.normal(size=(ny, nx, 2)) * (.0016 if pb else .0035)); o = grid(P, 'prop', True, flipn=[0, y0 + h, 0]); bot = mk(np.r_[[[0, y0, 0]], P[0]], [[0, (i + 1) % nx + 1, i + 1] for i in range(nx)], 'prop'); bot = bot if bot['n'][0, 1] < 0 else flip(bot); top_ = P[-1].copy(); L = [o, bot, back(o, .004)]
        if pb: hd = [tube([[-.05, y1 - .045, q * .058], [-.05, y1 + .02, q * .040], [-.035, -.012, q * .012], [0, -.001, q * .006], [.035, -.012, q * .012], [.05, y1 + .02, q * .040], [.05, y1 - .045, q * .058]], .0026, 5, zone='inner', up=(0, 0, 1), cap=False) for q in (1, -1)]; L += hd + [box([.151, .006, .0555], [0, y1 - .10, 0], 'trim')]
        else: L += [tube([[-.075, y1 - .05, q * .036], [-.072, y1 + .06, q * .030], [-.045, y1 + .19, q * .015], [-.02, -.006, q * .008], [.02, -.006, q * .008], [.045, y1 + .19, q * .015], [.072, y1 + .06, q * .030], [.075, y1 - .05, q * .036]], .0095, 6, zone='prop', up=(0, 0, 1), sx=.35, cap=False) for q in (1, -1)]
        body = box([w, h, t], [0, y0 + h, 0]); str_ = tube([[-.06, y1, 0], [-.03, 0, 0], [.03, 0, 0], [.06, y1, 0]], .006, 3, up=(0, 0, 1), cap=False); out.update(mass=.6 if pb else .8, lod=[dict(m=xf(q, D, c)) for q in (cat(L), cat([body, str_]), body)], mat='fabric')
    if n == 'folded':
        L = [tube([[0, .02, 0], [0, -.05, 0], [0, -.095, 0]], [.010, .013, .013], 8, 'shoes'), tube([[0, -.095, 0], [0, -.11, 0], [0, -.20, 0], [0, -.31, 0], [0, -.335, 0]], [.014, .024, .027, .025, .012], 12, 'prop'), tube([[0, -.335, 0], [0, -.352, 0]], .006, 6, 'metal'), tube([[0, -.215, 0], [0, -.228, 0]], .0275, 12, 'trim')]; m = xf(cat(L), rot([0, 0, 1], 0) , c); lo = xf(tube([[0, .02, 0], [0, -.11, 0], [0, -.33, 0]], [.012, .024, .02], 5, 'prop'), np.eye(3), c); out.update(mass=.3, tough=.5, lod=[dict(m=m), dict(m=lo), dict(m=xf(tube([[0, .0, 0], [0, -.33, 0]], .022, 3, 'prop'), np.eye(3), c))], mat='fabric')
    if n == 'phone':
        out['part'] = PART['arm' + s]; hc = K.J('head'); Hd = Head(K); face = K.posed(Hd.at(0, -12, 0)[None], 'head')[0]
        if K.F.fg['H'][s] == 'phone' and K.pose != 'S4': p = c - bk * .002 + f * .004; N = norm(face - p); N = norm(N * .75 - bk * .25); up = norm(f - (f @ N) * N); R = np.stack([np.cross(up, N), up, N], 1)
        elif K.pose == 'S4': ear = K.posed(Hd.at(-90 if s == 'R' else 90, -8, .012)[None], 'head')[0]; mo = K.posed(Hd.at(-60 if s == 'R' else 60, -38, .020)[None], 'head')[0]; up = norm(ear - mo); q = K.posed(Hd.at(-90 if s == 'R' else 90, -8, .1)[None], 'head')[0]; N = -(q - ear); N = norm(N - (N @ up) * up); R = np.stack([np.cross(up, N), up, N], 1); p = ear * .65 + mo * .35
        else: p = c + f * .02; up = norm(f); N = -bk; N = norm(N - (N @ up) * up); R = np.stack([np.cross(up, N), up, N], 1)
        sc = mk([[-.0325, -.070, .0043], [.0325, -.070, .0043], [.0325, .070, .0043], [-.0325, .070, .0043]], [[0, 1, 2], [0, 2, 3]], 'screen', [[0, 0], [1, 0], [1, 1], [0, 1]], np.tile([0, 0, 1.], (4, 1))); cam = [tube([[x, .058, -.0038], [x, .058, -.0056]], .006, 7, 'metal') for x in (.018, .003)]; m = xf(cat([box([.036, .0745, .004], zone='shoes', bev=.002), sc] + cam), R, p); lo = xf(cat([box([.036, .0745, .004], zone='shoes'), sc]), R, p); out.update(lod=[dict(m=m), dict(m=lo), dict(m=None)])
        out['lod'][2] = {}
    if n == 'umbrella':
        hd = Head(K); top = K.posed(hd.at(0, 90, 0)[None], 'head')[0]; tilt = np.array([(top[0] - c[0]) * .30, 1., (top[2] - c[2]) * .32]); ax = norm(tilt); L_ = (top[1] + .175 - c[1]) / ax[1]; u = norm(np.cross(ax, [0, 0, 1.])); w = np.cross(ax, u); fr = np.stack([u, ax, w], 1); rm, hh = .475, .20; nv, sub_ = 7, 4; th_ = np.linspace(0, 1, nv)
        def dome(rib, t, sag=0.): a = rib * np.pi / 4; r = rm * np.sin(t * 1.12) / np.sin(1.12); y = L_ - hh * (1 - np.cos(t * 1.12)) / (1 - np.cos(1.12)); return np.array([np.cos(a) * r, y, np.sin(a) * r])
        P = np.zeros((nv, 8 * sub_ + 1, 3)); UV = np.zeros((nv, 8 * sub_ + 1, 2))
        for i, t in enumerate(th_):
            for j in range(8 * sub_ + 1):
                b_ = j / sub_; q = b_ % 1; A, B = dome(np.floor(b_), t), dome(np.floor(b_) + 1, t); st = A * (1 - q) + B * q; arc = dome(b_, t); e = 4 * q * (1 - q); P[i, j] = st * .72 + arc * .28 + np.array([0, .010 * e * t, 0]) - st * [1, 0, 1] * (.055 * e * t ** 4); UV[i, j] = [b_ * .375, t * .55 + .1]
        can = grid(P, 'prop', uv=UV.reshape(-1, 2), flipn=[0, 0, 0]); L = [tube([[0, -.10, 0], [0, .05, 0]], .0125, 8, 'shoes'), tube([[0, .05, 0], [0, L_ + .004, 0]], .0045, 6, 'metal', cap=False), tube([[0, L_ - .002, 0], [0, L_ + .050, 0]], [.007, .0035], 6, 'shoes'), tube([[0, L_ - .235, 0], [0, L_ - .20, 0]], .010, 8, 'shoes')]
        L.append(tube([[0, -.10, 0], [.004, -.125, 0], [.022, -.142, 0], [.044, -.136, 0], [.052, -.112, 0]], .0115, 8, 'shoes', up=(0, 0, 1)))
        for q in range(8): L.append(tube([dome(q, t) - [0, .0035, 0] for t in (0.02, .35, .68, 1.)], .0018, 3, 'metal', cap=False)); L.append(tube([[0, L_ - .215, 0], dome(q, .52) - [0, .004, 0]], .0015, 3, 'metal', cap=False)); L.append(tube([dome(q, .985), dome(q, 1.0) + (dome(q, 1.) - dome(q, .97)) * .35], .0035, 4, 'shoes'))
        O = c - bk * .0; clr = xf(can, fr, O); m = xf(cat(L), fr, O); s1 = tube([[0, -.12, 0], [0, L_ + .04, 0]], .007, 3, 'metal', cap=False); r1 = [tube([dome(q, t) for t in (0, .6, 1.)], .0022, 3, 'metal', cap=False) for q in range(8)]; can1 = dict(can, v=can['v'] - [0, .002, 0]); out.update(mass=.45, tough=.4, mat='plastic', lod=[dict(m=m, clear=clr), dict(m=xf(cat([s1] + r1), fr, O)), dict(m=xf(tube([[0, -.1, 0], [0, L_ + .03, 0]], .008, 3, 'metal', cap=False), fr, O))])
    if s: return out
    # 戴的、背的
    out['part'] = 4; H = Head(K); az = np.arange(0, 360, 15.)
    if n == 'cap':
        el = np.array([np.interp(np.abs((az + 180) % 360 - 180), [0, 60, 110, 180], [22, 14, 4, -4])]); rows = [el + (90 - el) * t for t in (0, .05, .25, .5, .75, .94)]; P = np.vstack([H.at(az[None], r, .0075 + .006 * np.sin(np.pi * t) + .0012 * np.cos(np.radians(az * 6)) * t)[0][None] for r, t in zip(rows, (0, .05, .25, .5, .75, .94))]); P = np.vstack([P, np.repeat(H.at(0, 90, .010)[None, None], len(az), 1)]); d = grid(P, 'top', True, flipn=H.c); ba = np.linspace(-58, 58, 13); e0 = np.interp(np.abs(ba), [0, 60], [22, 14]); A = H.at(ba, e0, .007); fw = np.stack([np.sin(np.radians(ba)) * .35, -.22 - .0 * ba, np.cos(np.radians(ba)) * 1.], 1); ln = .076 * np.sqrt(np.clip(1 - (ba / 60) ** 2, 0, 1)); cu = -.010 * (ba / 58) ** 2; Q = np.stack([A, A + fw * ln[:, None] * .5 + [0, .004, 0] + np.c_[0 * ba, cu * .5, 0 * ba], A + fw * ln[:, None] + np.c_[0 * ba, cu, 0 * ba]]); br = grid(Q, 'top', flipn=H.c + [0, -.4, 0]); L = [d, br, back(br, .0025), tube([H.at(0, 89, .010), H.at(0, 89, .014)], .006, 8, 'top')]; m = H.out(cat(L)); out['lod'] = [dict(m=m), dict(m=simp(m, 130)), dict(m=simp(weld(m, 1e-4), 26))]
    if n == 'beanie':
        az = np.arange(0, 360, 7.5); a0 = np.abs((az + 180) % 360 - 180); el = np.interp(a0, [0, 60, 100, 180], [27, 16, 0, -18]); tt = (0, .0, .06, .16, .20, .22, .4, .62, .82, .95); off = np.array([.003, .009, .0125, .0125, .009, .006, .013, .019, .021, .017]); P = np.stack([H.at(az, el + (90 - el) * t, o + .0011 * np.cos(np.radians(az * 24)) * (1 - t)) for t, o in zip(tt, off)]); P = np.vstack([P, np.repeat(H.at(0, 90, .015)[None, None], len(az), 1)]); m = H.out(grid(P, 'trim', True, flipn=H.c)); out['lod'] = [dict(m=m), dict(m=simp(m, 130)), dict(m=simp(weld(m, 1e-4), 26))]
    if n == 'headphones':
        e = np.linspace(-6, 186, 17); arc = np.array([H.c + (H.at(90 if q < 90 else -90, q if q < 90 else 180 - q, .030) - H.c) for q in e]); L = [tube(arc, .008, 6, 'prop', up=(0, 0, 1), sx=1.5)]
        for sx in (1, -1): p = H.at(90 * sx, -8, .018); L += [tube([p - [sx * .016, 0, 0], p + [sx * .006, 0, 0], p + [sx * .016, 0, 0]], [.034, .036, .029], 14, 'prop'), tube([p - [sx * .024, 0, 0], p - [sx * .014, 0, 0]], .032, 12, 'shoes')]
        m = H.out(cat(L)); out['lod'] = [dict(m=m), dict(m=simp(m, 90)), dict(m=simp(weld(m, 1e-4), 18))]
    if n == 'mask':
        a = np.linspace(-66, 66, 15); e = np.linspace(-50, -10, 9); P = np.stack([H.at(a, q * (1 - .25 * (np.abs(a) / 66) ** 2) - 6 * (np.abs(a) / 66) ** 2, .0085 + .006 * np.exp(-(a / 22) ** 2) * (1 - ((q + 26) / 24) ** 2) + .0011 * np.sign(np.sin(i * 2.2))) for i, q in enumerate(e)]); g = grid(P, 'inner', flipn=H.c); L = [g, back(g, .0015)] + [tube([H.at(sx * 66, el_, .008), H.at(sx * 85, el_ * .6 - 4, .004), H.at(sx * 97, -6, .002)], .0013, 4, 'inner', cap=False) for sx in (1, -1) for el_ in (-14, -46)]; m = H.out(cat(L)); out['lod'] = [dict(m=m), dict(m=simp(H.out(g), 40)), dict(m=simp(H.out(g), 6))]
    if n == 'glasses':
        L, C = [], []
        for sx in (1, -1):
            t = np.linspace(0, 2 * np.pi, 19)[:-1]; ea = sx * 21 + 15 * np.sign(np.cos(t)) * np.abs(np.cos(t)) ** .8; ee = -8 + 10 * np.sign(np.sin(t)) * np.abs(np.sin(t)) ** .8; P = H.at(ea, ee, .015); z = P.mean(0); P[:, 2] = P[:, 2] * .3 + z[2] * .7; L.append(tube(np.r_[P, P[:2]], .0014, 4, 'metal', cap=False)); C.append(mk(np.r_[[P.mean(0)], P], [[0, i + 1, (i + 1) % 18 + 1] for i in range(18)], 'metal', np.zeros((19, 2)) + .19)); L.append(tube([H.at(sx * 36, -6, .015), H.at(sx * 60, -5, .010), H.at(sx * 92, -4, .006), H.at(sx * 112, -14, .004)], .0016, 4, 'metal', cap=False))
        L.append(tube([H.at(7, -6, .016), H.at(0, -5, .018), H.at(-7, -6, .016)], .0014, 4, 'metal', cap=False)); m = H.out(cat(L)); cl = cat(C); cl = cl if cl['n'][:, 2].mean() > 0 else flip(cl); out['lod'] = [dict(m=m, clear=H.out(cl)), dict(m=simp(m, 60)), {}]
    if n == 'backpack':
        out['part'] = 3; r = K.top; ch = K.J('chest')[1]; m_ = K.sex == 'm'; h = np.array([.145, .215, .075]); yc = ch + .05; o = np.array([[0, y, -.7] for y in np.linspace(yc - .17, yc + .17, 9)]); T, B, ok = r.hit(o, [0, 0, 1.]); X, p, nn = r.ev(T, B); zb = X[ok][:, 2].min(); cen = np.array([0, yc, zb - h[2] * .82]); body = sbox(h, 4.5, 24, 13, cen); pk = sbox([.115, .095, .026], 4., 18, 9, cen + [0, -.085, -h[2] * .98]); L = [body, pk, tube([cen + [-.03, h[1] * .97, .02], cen + [-.022, h[1] * 1.12, .02], cen + [.022, h[1] * 1.12, .02], cen + [.03, h[1] * .97, .02]], .006, 6, 'prop')]; zc = np.array([[sx * h[0] * np.cos(a), h[1] * (.42 + .5 * np.sin(a)), -h[2] * .30] for sx in (1,) for a in np.linspace(0, np.pi, 11)]); 
        M = K.F.R1[IDX['chest']] @ K.F.R0[IDX['chest']].T; pc = p[ok].mean(0) - X[ok].mean(0) @ M.T; pr_ = lambda q: dict(q, v=q['v'] @ M.T + pc, n=q['n'] @ M.T); L = [pr_(q) for q in L]; lo = [pr_(sbox(h, 4.5, 10, 6, cen))]
        for sx in (1, -1):
            pts = [(sx * .070, yc + .17, -1), (sx * .078, yc + .215, -1), (sx * .086, 9, 0), (sx * .094, ch + .19, 1), (sx * .106, ch + .10, 1), (sx * .122, ch - .01, 1), (sx * .150, ch - .09, 2), (sx * .165, ch - .13, -2), (sx * .13, yc - .19, -1)]; Q = []
            for x, y, w in pts:
                if w in (1, -1): oo, dd = [x, y, .7 * w], [0, 0, -w]
                elif w == 0: oo, dd = [x, K.J('neck')[1] + .4, K.J('neck')[2] - .005], [0, -1, 0]
                else: oo, dd = [0, y, .05 if w == 2 else -.05], [sx, 0, 0]
                t_, b_, k_ = r.hit([oo], dd)
                if k_[0]: xx, pp, n_ = r.ev(t_, b_); Q.append((pp[0] + n_[0] * .008, n_[0]))
            C_ = np.array([q[0] for q in Q]); N_ = np.array([q[1] for q in Q]); tt = np.arange(len(C_)); t2 = np.linspace(0, len(C_) - 1, 26); from scipy.interpolate import PchipInterpolator as CS; C2 = CS(tt, C_)(t2); N2 = norm(CS(tt, N_)(t2)); d = norm(np.gradient(C2, axis=0)); sd = norm(np.cross(d, N2)); wd = np.interp(t2, [0, 5, 6, 8], [.026, .024, .010, .010])[:, None]; th2 = np.interp(t2, [0, 5, 6, 8], [.010, .010, .003, .003])[:, None]; P = np.stack([C2 - sd * wd - N2 * .004, C2 - sd * wd + N2 * th2 * .6, C2 + N2 * th2, C2 + sd * wd + N2 * th2 * .6, C2 + sd * wd - N2 * .004], 1); g = grid(P, 'prop', flipn=C2.mean(0)); k = np.sign((g['n'].reshape(-1, 5, 3)[:, 2] * N2).sum()); g = g if k > 0 else flip(g); L.append(g); lo.append(simp(g, 24))
        m = cat(L); out['lod'] = [dict(m=m), dict(m=cat(lo)), dict(m=pr_(sbox(h, 6, 5, 4, cen)))]
    return out
