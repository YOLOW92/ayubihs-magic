"""十套衣服：版型 + 解算 + 细部。wear(K, 套名) 返回 [(件类, 面片组)]，件类 top = 躯干加两袖，bot = 两腿，torso = 只归躯干"""
import numpy as np, pickle, os
from parts import *; from clothes import *; from garment import *
CACHE = '/content/mqb/work/pat/'; VER = 9
def pat(K, name, fn):
    """版型只跟性别有关，存盘"""
    os.makedirs(CACHE, exist_ok=True); f = f'{CACHE}{name}_{K.sex}_{VER}.pkl'
    if os.path.exists(f): return pickle.load(open(f, 'rb'))
    g = fn(K.F, K.G); g.pop('scale', None); pickle.dump(g, open(f + f'.{os.getpid()}', 'wb')); os.replace(f + f'.{os.getpid()}', f); return g
def cyl_uv(K, X):
    """贴图坐标：躯干绕身体轴，袖子绕胳膊轴，按米"""
    P = K.J; u = np.arctan2(X[:, 0], X[:, 2] - .0) * .15 + .6; uv = np.c_[u, X[:, 1]]
    for s in 'LR':
        a, b = P('uparm' + s), P('hand' + s); d = norm(b - a); k = K.f_arm(X, s) > 0; w = np.cross(d, [0, 0, 1.]); w = norm(w); q = X[k] - a; uv[k] = np.c_[np.arctan2(q @ w, q @ np.cross(d, w)) * .06 + .4, q @ d + .3]
    return uv
def leg_uv(K, X): sx = np.sign(X[:, 0]); c = np.interp(X[:, 1], [.07, K.hp], [K.J('footL')[0], K.J('thighL')[0]]); return np.c_[np.arctan2((X[:, 0] - c * sx) * sx, X[:, 2]) * .08 + .4 + (sx < 0) * .6, X[:, 1]]
def near_neck(K, X, y0): return np.where(X[:, 1] > y0)[0]
def legs_out(K, k): F = K.F; F.extra = np.maximum(F.extra, k * np.clip(F.w[:, [IDX[q] for q in ('hips', 'thighL', 'thighR', 'calfL', 'calfR', 'spine1')]].sum(1), 0, 1))
def torso_out(K, k, arms=0): F = K.F; w = np.clip(F.w[:, [IDX[q] for q in ('hips', 'spine1', 'spine2', 'chest', 'clavL', 'clavR')]].sum(1), 0, 1); F.extra = np.maximum(F.extra, k * w + arms * np.clip(F.isarm - F.ishand, 0, 1))
def pants(K, name='slacks', zone='bottom', fly=True, belt=True, **k):
    F = K.F; ft = F.w[:, [IDX[q] for q in ('footL', 'footR', 'toeL', 'toeR')]].sum(1); y0 = F.rest[:, 1]; F.extra = np.maximum(F.extra, .014 * ss(.17, .07, y0) * (np.abs(F.rest[:, 0]) < .3) ); g = pat(K, name, lambda F, G: trousers(F, G, **k)); g['scale'] = lambda m, d: 1 + .010 * d[:, 1] ** 2; x = dress(K.F, g, K.F.col(), log=name, floor=sit(K)); r = Gar(g, x, zone); r.rim = dict(th=.0025, depth=.03); r.uv = leg_uv(K, r.X); r.lin = [(lambda X: g['hemy'] + .10 - X[:, 1], .003)]; yw = g['yw']; hp = K.hp
    if fly:
        r.patch([[-.012, yw - .16], [.014, yw - .17], [.017, yw - .005], [-.012, yw - .005]], off=0, th=.0012, step=.05, grid=.05)
    for sx in (1, -1):
        w = .115 if K.sex == 'm' else .10; r.patch([[sx * (w - .035), yw - .035], [sx * (w - .030), yw - .035], [sx * (w + .012), yw - .165], [sx * (w + .005), yw - .165]], off=0, th=.001, step=.06, grid=.05)
    legs_out(K, .009); return [('bot', r, 1.)]
def shirt_front(K, zone, y0, y1, w, off=.010, extra=(), side=1):
    """只在敞开的领口里露出来的那块衬衫"""
    F = K.F; rm = K.rm; ys = np.linspace(y0, y1, 13); xs = np.linspace(-1, 1, 11); q = np.array([[x * w(y), y] for y in ys for x in xs]); o = np.c_[q, np.full(len(q), .6)]; loc, ri, _ = rm.intersects_location(o, np.tile([0, 0, -1.], (len(o), 1)), multiple_hits=False); z = np.full(len(q), np.nan); z[ri] = loc[:, 2]; Z = z.reshape(13, 11); 
    for i in range(13): k = ~np.isnan(Z[i]); Z[i] = np.interp(xs, xs[k], Z[i][k]) if k.any() else (Z[i - 1] if i else 0)
    from scipy.ndimage import gaussian_filter as G2; Z = G2(np.maximum(Z, G2(Z, 1.5, mode='nearest')), .7, mode='nearest'); X = np.c_[q, Z.ravel() + off]; i, j = np.mgrid[0:12, 0:10]; k = lambda a, b: a * 11 + b; T = np.vstack([np.stack([k(i, j), k(i, j + 1), k(i + 1, j)], -1).reshape(-1, 3), np.stack([k(i + 1, j), k(i, j + 1), k(i + 1, j + 1)], -1).reshape(-1, 3)]); g = dict(X=X, t=T); r = Gar(g, K.posed(X), zone); return r
def tie(K, r, zone='trim', y0=None, y1=None):
    """领带：结加带身"""
    k = y1; w = .036 if K.sex == 'm' else .03; r.patch([[-.012, k - .040], [-w * .62, k - .20], [-w, y0], [w, y0], [w * .62, k - .20], [.012, k - .040]], off=.0015, th=.003, zone=zone, step=.05, grid=.05); r.patch([[-.0115, k - .046], [-.019, k - .004], [.019, k - .004], [.0115, k - .046]], off=.004, th=.006, zone=zone, step=.02, grid=.014, lift=lambda q: .003 * np.cos(q[:, 0] / .019 * 1.4))
def shirt_collar(K, zone, yb, yf, open_=16, leaf=.046, point=.070, spread=.35, stand=.034, gap=.004, seg=30):
    R = neck_ring(K, yb, yf, gap)
    def prof(p):
        c = (1 + np.cos(np.radians(p))) / 2; e = np.clip((abs(((p + 180) % 360) - 180)), 0, 180); f = np.clip(1 - (e - open_) / 60, 0, 1); l = leaf + (point - leaf) * f ** 1.6; st = stand * (1 - .22 * c); return [(0, 0), (.0, st * .6), (.002, st), (.0065, st + .0025), (.0105, st - .004), (.0135 + .004 * f, st - l * .55), (.0165 + .010 * f, st - l)]
    return collar(K, R, prof, (open_, 360 - open_), zone, seg=seg, th=.0016)
def lapel(K, r, pts, th=.0035, zone=None, lift=.004):
    P = np.array(pts, float); r.patch(P, off=.0008, th=th, zone=zone, step=.014, grid=.02, lift=lambda q: lift * np.clip((np.abs(q[:, 0]) - .03) / .06, 0, 1))
def welt(r, x, y, w, h=.007, rot=0., flap=0., **k):
    """袋口：一条压线，flap>0 时下面带袋盖"""
    c, s = np.cos(rot), np.sin(rot); R = np.array([[c, -s], [s, c]]); q = lambda P: np.array(P) @ R.T + [x, y]; r.patch(q([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]), off=0, th=.0022, step=.04, grid=.05, **k)
    if flap: r.patch(q([[-w / 2 + .002, -flap + .004], [-w / 2 + .008, -flap], [w / 2 - .008, -flap], [w / 2 - .002, -flap + .004], [w / 2, 0], [-w / 2, 0]]), off=.0008, th=.003, step=.04, grid=.035, **k)
def slack(K, k=.035):
    """袖子顺长多给一点料，弯肘处才堆得出褶"""
    ax = {s: (K.J('uparm' + s), norm(K.J('hand' + s) - K.J('uparm' + s))) for s in 'LR'}
    def f(m, d):
        o = np.ones(len(m))
        for s, (a, u) in ax.items(): o += k * np.clip(((m - a) @ u - .06) / .08, 0, 1) * (np.abs(m[:, 0]) > abs(a[0]) + .02) * (m[:, 0] * a[0] > 0) * (d @ u) ** 2
        return o
    return f
def pin_top(K, g, ny=.03, extra=None):
    """肩领钉住：衣领一圈和肩线跟身体走，其余自由"""
    X = g['X']; nk = K.J('neck'); a = K.J('uparmL'); k = (X[:, 1] > nk[1] - ny) & (np.abs(X[:, 0]) < .12)
    if extra is not None: k |= extra(X)
    g['pin'] = np.where(k)[0]; g['scale'] = slack(K, .03 if g.get('B', 0) > 2e-4 else .045); return g
def suit(K):
    m = K.sex == 'm'; L = pants(K, length=.012); hp, nk, yb = K.hp, K.J('neck'), None; g = pat(K, 'jacket', jacket); yb = g['yb']; hem = g['hem']; torso_out(K, .004, 0); pin_top(K, g, .035, lambda X: (X[:, 2] > 0) & ((np.hypot(X[:, 0], X[:, 1] - yb + .008) < .022) | ((X[:, 1] > yb) & (np.abs(X[:, 0]) < np.interp(X[:, 1], [yb, yb + .10, yb + .22, K.J('neck')[1] - .03], [.02, .075, .115, .12]))))); x = dress(K.F, g, K.F.col(), log='西装', settle=60, floor=sit(K)); r = Gar(g, x, 'top'); r.rim = dict(th=.0035, depth=.025); r.uv = cyl_uv(K, r.X); r.lin = [(lambda X: hp + .03 - X[:, 1], .0036)] + [(cuffline(K, c, .13), .003) for c in 'LR']
    r.rim['skip'] = VSKIP(yb); top = nk[1]; k = 1. if m else .86; V = lambda t: np.interp(t, [0, .1, .22, top - .03 - yb], [.004, .034, .066, .084])      # 前襟边离中线多远
    H = top - yb
    for sx in (1, -1):
        nt = .62; e = [[sx * V(t), yb + t] for t in np.linspace(.0, H * .80, 6)]; out = [[sx * .105 * k, yb + H * .80], [sx * .140 * k, yb + H * .745], [sx * .118 * k, yb + H * .52], [sx * .070 * k, yb + H * .22]]; lapel(K, r, e + out, zone='top')
        r.patch([[sx * V(H * .81), yb + H * .81], [sx * .112 * k, yb + H * .835], [sx * .122 * k, yb + H * .90], [sx * .085, yb + H * 1.0], [sx * .078, yb + H * .97]], off=.0015, th=.0035, step=.02, grid=.02)
        welt(r, sx * (.112 if m else .098), hp + .015, .14 if m else .12, rot=-sx * .06, flap=.048)
    welt(r, .092 * k, yb + H * .47, .095, h=.022, rot=.10)
    for y in (yb - .010, yb - .105 if m else yb - .10): r.button(.004, y, r=.0095, off=.0045)
    fe = [[-.004, yb + .002], [.0065, yb + .002], [.0075, yb - .105], [.0005, yb - .105]]; r.patch(fe, off=.0004, th=.0025, step=.03, grid=.05)
    cb = [[-.0018, hem + .20], [.0018, hem + .20], [.0018, top - .06], [-.0018, top - .06]]; r.patch(cb, side=-1, off=-.0012, th=.0016, step=.08, grid=.05)
    R = neck_ring(K, nk[1] + .016, nk[1] - .055, .011 if m else .012)
    def prof(p): e = abs(((p + 180) % 360) - 180); f = np.clip((e - 50) / 60, 0, 1); st = .028 * f + .006; return [(0, -.006), (.002, st * .7), (.005, st), (.0095, st + .002), (.0145, st - .010), (.024, st - .046 * (.6 + .4 * f))]
    r.det.append(collar(K, R, prof, (48, 312), 'top', seg=26, th=.003))
    s = shirt_front(K, 'inner', yb - .03, nk[1] + .000, lambda y: np.interp(y, [yb - .03, yb + .1, yb + .22, nk[1] - .06, nk[1]], [.075, .10, .115, .105, .062]), off=.0075)
    yc = nk[1] - (.052 if m else .045)
    if m: tie(K, s, y0=yb - .02, y1=yc + .012)
    else:
        for j in range(4): s.button(0, yb + .04 + j * .075, r=.0055, zone='inner', off=.002)
    c = shirt_collar(K, 'inner', nk[1] + .022, yc, open_=13 if m else 24, point=.066 if m else .062)
    s.uv = np.c_[s.X[:, 0] + .3, s.X[:, 1]]; s.det.append(c); return L + [('top', r, 1.), ('torso', s, .5)]

def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def sit(K): return (K.F.fg['P'][IDX['thigh' + K.up]][1] - (.085 if K.sex == 'f' else .092), K.F.fg['P'][IDX['calf' + K.up]][2] - .09) if K.F.fg['T']['seat'] else None
def tops(K, name, fn, pins=None, ny=.03, settle=60, legs=.009, zone='top', rim=.003, lin=None, **k):
    """解算一件上衣，返回 Gar"""
    g = pat(K, name, fn); pin_top(K, g, ny, pins); x = dress(K.F, g, K.F.col(), log=name, settle=settle, floor=sit(K), **k); r = Gar(g, x, zone); r.rim = dict(th=rim, depth=.02); r.uv = cyl_uv(K, r.X); y0 = K.hp + (.03 if lin is None else lin); r.lin1 = [(lambda X: hem1 - X[:, 1], rim)] if g['hem'] < K.hp - .2 else []; hem1 = K.hp - .12; r.lin = [(lambda X: y0 - X[:, 1], rim)] + [(cuffline(K, c, .13), rim) for c in 'LR']; return r
def cuffline(K, c, d):
    """离袖口 d 米处"""
    a, b = K.J('loarm' + c), K.J('hand' + c); u = norm(b - a); return lambda X: np.where(X[:, 0] * (1 if c == 'L' else -1) > .24, (X - b) @ u + d, -1.)
def ribs(r, K, f, amp=.0009, n=95, arm=None):
    """罗纹：沿一圈起细棱（只动法线和一点点位置）"""
    k = f(r.X) > 0; u = r.uv[:, 0] * 2 * np.pi * n / .94 * .5; r.x[k] += r.n[k] * (np.sin(u[k]) * amp)[:, None]
def puff(r, K, pitch=.078, h=.017):
    """羽绒服绗缝：一格一格鼓起来，缝线处收紧起细皱"""
    X = r.X; ph = X[:, 1] / pitch
    for c in 'LR': a, b = K.J('uparm' + c), K.J('hand' + c); u = norm(b - a); k = K.f_arm(X, c) > -.03; w = ss(-.03, .03, K.f_arm(X, c)); ph = np.where(k, ph * (1 - w) + (-((X - a) @ u) / pitch + round((a[1] / pitch))) * w, ph)
    s = np.abs(np.sin(ph * np.pi)); th = np.arctan2(X[:, 0], X[:, 2]) * 9; wr = np.sin(X[:, 0] * 190 + 1.7 * np.sin(X[:, 1] * 60)) * np.cos(X[:, 2] * 170 + X[:, 1] * 30); r.x = r.x + r.n * (h * s ** .55 + .0022 * wr * np.exp(-(s / .5) ** 2))[:, None]; r.n = vnormals(r.x, r.t)
def zipper(r, y0, y1, x=0., w=.011, zone='metal'):
    r.patch([[x - w * 1.6, y0], [x + w * 1.6, y0], [x + w * 1.6, y1], [x - w * 1.6, y1]], off=.0003, th=.0014, step=.06, grid=.04, zone='trim'); r.patch([[x - w * .35, y0 + .005], [x + w * .35, y0 + .005], [x + w * .35, y1 - .003], [x - w * .35, y1 - .003]], off=.0012, th=.0016, step=.06, grid=.05, zone=zone)
def stand(K, zone, yb, yf, h, gap=.008, open_=4, th=.004, out=.004, seg=28, close=False, fold=None, fl=.014):
    """立领；fold = 翻下来的长度"""
    R = neck_ring(K, yb, yf, gap)
    def prof(p):
        if fold: return [(0, -.012), (.001, h * .6), (.004, h), (.012, h + .004), (.020, h - .008), (.025, h - fold * .6), (.030, h - fold)]
        return [(0, -.014), (.001, h * .4), (out * .6, h * .8), (out, h), (out + th, h + .002), (out + th + .001, h * .55), (out + th + .002, .004), (out + th + fl, -.016 - .2 * (fl - .014))]
    return collar(K, R, prof, (open_, 360 - open_), zone, seg=seg, th=.0025, close=close)
def hood_down(K, zone, yb, yf, size=1., gap=.010):
    R = neck_ring(K, yb, yf, gap); rng = np.random.RandomState(3)
    def prof(p): e = abs(((p + 180) % 360) - 180); f = ss(35, 150, e) * size; return [(0, -.012), (.004, .018 + .012 * f), (.018 + .012 * f, .034 + .022 * f), (.040 + .030 * f, .022 + .020 * f), (.050 + .048 * f, -.010 - .015 * f), (.050 + .052 * f, -.036 - .055 * f), (.040 + .040 * f, -.050 - .105 * f), (.018 + .016 * f, -.056 - .125 * f)]
    nz = lambda X: norm(X - [0, X[:, 1].mean(), 0]) * (.006 * np.sin(X[:, 1] * 95 + X[:, 0] * 55 + 2 * np.sin(X[:, 0] * 38)) + .004 * np.sin(X[:, 0] * 130 - X[:, 1] * 60))[:, None]
    return collar(K, R, prof, (22, 338), zone, seg=40, th=.004, noise=nz, bone='chest')
def scarf(K, zone, yb, yf, r=1.):
    """围巾：绕脖子一大圈，斜着起褶"""
    R = neck_ring(K, yb, yf, .012)
    def prof(p):
        a = np.radians(p); q = .85 + .15 * np.cos(a) + .06 * np.sin(3 * a); w = lambda t: .0045 * np.sin(t * 11 + a * 2.2); T = np.linspace(-2.5, 1.9, 15); return [(.026 * q + (.030 * q + w(t)) * np.cos(t), .034 * q + (.046 * q + w(t + 1)) * np.sin(t)) for t in T]
    return collar(K, R, prof, (0, 360), zone, seg=44, th=.004, close=True, under=False)
def placket(r, y0, y1, w=.016, zone=None): r.patch([[-w, y0], [w, y0], [w, y1], [-w, y1]], off=.0004, th=.0018, step=.05, grid=.05, zone=zone)
def inner_front(K, yb, w=(.05, .10, .11, .07), zone='inner', off=.009, crew=True, neck_h=.012, turtle=False):
    nk = K.J('neck')[1]; s = shirt_front(K, zone, yb, nk + .0, lambda y: np.interp(y, [yb, yb + .12, nk - .06, nk], w), off=off); s.uv = np.c_[s.X[:, 0] + .3, s.X[:, 1]]
    if turtle: s.det.append(stand(K, zone, nk + .010, nk - .050, .070, gap=.003, close=True, fold=.048, seg=26))
    elif crew: s.det.append(stand(K, zone, nk + .012, nk - .052, neck_h, gap=.002, close=True, th=.0025, out=.001, seg=24))
    return ('torso', s, .4)
B = lambda F, G: (J(F, 'hips')[1], J(F, 'chest')[1])
VSKIP = lambda yb: (lambda X: (X[:, 2] > 0) & (X[:, 1] > yb - .01) & (np.abs(X[:, 0]) < .12))
def lapels(K, r, yb, Vp, wmax=.105, notch=.76, zone='top', th=.0045, up=.0, x0=0.):
    """翻驳领：沿敞口边外侧一片，加领嘴。Vp(t) 半宽"""
    nk = K.J('neck')[1]; H = nk - yb; r.rim['skip'] = VSKIP(yb)
    for sx in (1, -1):
        e = [[sx * (Vp(t) + x0), yb + t * H] for t in np.linspace(.0, notch + .02, 6)]; lapel(K, r, e + [[sx * (wmax * .80), yb + H * (notch + .02)], [sx * wmax, yb + H * (notch - .05)], [sx * wmax * .86, yb + H * .45], [sx * wmax * .50, yb + H * .15]], th=th, zone=zone)
def coat_collar(K, r, zone, open_=44, stand_=.032, leaf=.060, gap=.013):
    nk = K.J('neck'); R = neck_ring(K, nk[1] + .016, nk[1] - .055, gap)
    def prof(p): e = abs(((p + 180) % 360) - 180); f = ss(open_, open_ + 60, e); st = stand_ * (.35 + .65 * f); return [(0, -.008), (.002, st * .7), (.006, st), (.012, st + .003), (.019, st - .012), (.030, st - leaf * .65), (.038, st - leaf * (.75 + .25 * f))]
    r.det.append(collar(K, R, prof, (open_, 360 - open_), zone, seg=28, th=.0045))
def trench(K):
    m = K.sex == 'm'; L = pants(K, 'slim', thigh=.080, knee=.058, hem=.053, ease=.008); hp = K.hp; nk = K.J('neck')[1]; yw = hp + (.10 if m else .14); Vp = [(0, .004), (.35, .040), (.7, .070), (1, .080)]; vb = .21 if m else .235; torso_out(K, .006)
    def fn(F, G):
        def ease(p): y = p[:, 1]; w = np.exp(-((y - yw) / .035) ** 2); lo = np.clip((yw - .03 - y) / .5, 0, 1); return .026 - .014 * w + .075 * lo + .010 * np.exp(-((y - J(F, 'chest')[1] - .05) / .10) ** 2)
        return top(F, G, -.40, ease, sleeve=(.064, .058, .056) if not m else (.074, .066, .062), wrist=.002, V=(vb, Vp), front=(-.12, .055), vent=(-.08, .035), rho=.30, B=1.3e-4, thick=.0055, mu=.35, off=.010)
    V = lambda t: np.interp(t, *zip(*Vp)); r = tops(K, 'trench', fn, lambda X: (np.abs(X[:, 1] - yw) < .016) | ((X[:, 2] > 0) & (X[:, 1] > hp + vb) & (np.abs(X[:, 0]) < V((X[:, 1] - hp - vb) / (nk - hp - vb)) + .012 + .05 * ss(0, .08, X[:, 1] - hp - vb))), settle=80, lin=-.02)
    r.band(yw - .021, yw + .021, zone='trim', off=.002, th=.004); r.patch([[-.026, yw - .028], [.026, yw - .028], [.026, yw + .028], [-.026, yw + .028]], off=.008, th=.004, zone='prop', step=.03, grid=.05); r.patch([[.03, yw - .018], [.045, yw + .010], [.085, yw - .15], [.052, yw - .165]], off=.008, th=.003, zone='trim', step=.05, grid=.05)
    lapels(K, r, hp + vb, V, .128 if m else .108, .74); coat_collar(K, r, 'top')
    for y in (yw + .075, yw - .085, yw - .185):
        for x in (-.062, .062): r.button(x, y, r=.012, zone='trim', off=.003, seg=8)
    r.patch([[.056, hp + vb + .03], [.14 * (1 if m else .88), hp + vb + .07], [.15 * (1 if m else .88), nk - .05], [.115, nk - .035]], off=.001, th=.0025, step=.04, grid=.03)      # 挡风片
    placket(r, hp - .11, yw - .024, .0012); r.patch([[.060, hp - .10], [.062, yw - .03], [.064, yw - .03], [.063, hp - .10]], off=0, th=.0015, step=.08, grid=.09)
    for sx in (1, -1): welt(r, sx * (.135 if m else .118), yw - .13, .15, h=.030, rot=sx * 1.15)
    r.patch([[-.15, nk - .20], [.15, nk - .20], [.155, nk - .06], [.07, nk + .0], [-.07, nk + .0], [-.155, nk - .06]], side=-1, off=.002, th=.0025, step=.03, grid=.045)
    for c in 'LR': a, b = K.J('loarm' + c), K.J('hand' + c); r.band(np.linalg.norm(b - a) - .062, np.linalg.norm(b - a) - .040, zone='trim', arm=(a, b), seg=20, th=.003, off=.0015)
    return L + [('top', r, 1.), inner_front(K, hp + vb - .04)]
def puffer(K):
    m = K.sex == 'm'; L = pants(K, 'jeans', thigh=.082 if not m else .088, knee=.064, hem=.056, ease=.009); hp = K.hp; nk = K.J('neck')[1]; torso_out(K, .006)
    fn = lambda F, G: top(F, G, -.055, lambda p: .034 - .012 * np.exp(-((p[:, 1] - hp + .03) / .03) ** 2), dy_neck=.018, sleeve=(.070, .062, .052) if m else (.062, .055, .046), wrist=.0, rho=.20, B=1.6e-4, thick=.007, mu=.35, off=.012)
    r = tops(K, 'puffer', fn, lambda X: (np.abs(X[:, 0]) < .012) & (X[:, 2] > 0) & (X[:, 1] > hp + .05), rim=.005); puff(r, K); zipper(r, hp - .05, nk - .045); r.zones = [(lambda X: hp - .055 + .022 - X[:, 1], 'trim')] + [(cuffline(K, c, .026), 'trim') for c in 'LR']
    r.det.append(stand(K, 'top', nk + .014, nk - .055, .052, gap=.012, open_=5, th=.012, out=.010, fl=.036))
    for sx in (1, -1): welt(r, sx * (.125 if m else .11), hp + .055, .14, h=.010, rot=sx * 1.2, zone='trim')
    return L + [('top', r, 1.1), inner_front(K, nk - .16, (.04, .06, .06, .05), crew=True, neck_h=.030)]
def hoodie(K):
    m = K.sex == 'm'; L = pants(K, 'cargo', length=.012, thigh=.097 if m else .090, knee=.078, hem=.070, ease=.014); hp = K.hp; nk = K.J('neck')[1]; torso_out(K, .004); b = L[0][1]
    for sx in (1, -1): kx = K.J('thighL')[0]; b.patch([[sx * (kx + .015), hp - .40], [sx * (kx + .085), hp - .40], [sx * (kx + .085), hp - .24], [sx * (kx + .015), hp - .24]], off=.002, th=.006, step=.05, grid=.06); b.patch([[sx * (kx + .012), hp - .275], [sx * (kx + .088), hp - .275], [sx * (kx + .088), hp - .225], [sx * (kx + .012), hp - .225]], off=.009, th=.003, step=.05, grid=.06)
    fn = lambda F, G: top(F, G, -.075, lambda p: .030 + .010 * np.exp(-((p[:, 1] - hp - .04) / .06) ** 2) - .020 * ss(.0, -.055, p[:, 1] - hp), dy_neck=.006, sleeve=(.070, .063, .046) if m else (.062, .056, .040), wrist=.012, rho=.36, B=1.8e-4, thick=.0065, mu=.4, off=.007)
    r = tops(K, 'hoodie', fn, lambda X: X[:, 1] < hp - .055, rim=.004); r.zones = [(lambda X: hp - .075 + .055 - X[:, 1], 'trim')] + [(cuffline(K, c, .050), 'trim') for c in 'LR']
    r.patch([[-.15, hp - .015], [.15, hp - .015], [.15, hp + .06], [.09, hp + .17], [-.09, hp + .17], [-.15, hp + .06]] if m else [[-.13, hp - .015], [.13, hp - .015], [.13, hp + .055], [.08, hp + .15], [-.08, hp + .15], [-.13, hp + .055]], off=.002, th=.005, step=.03, grid=.045); r.det.append(hood_down(K, 'top', nk + .012, nk - .060))
    for sx in (1, -1): r.patch([[sx * .030, nk - .27], [sx * .035, nk - .27], [sx * .040, nk - .085], [sx * .034, nk - .085]], off=.004, th=.004, step=.05, grid=.09, zone='inner')
    return L + [('top', r, 1.), inner_front(K, nk - .15, (.04, .06, .06, .05))]
def knit(K):
    hp = K.hp; nk = K.J('neck')[1]; F = K.F; m = K.sex == 'm'; g = pat(K, 'longskirt', lambda F, G: skirt(F, G, .10, -.60, .165, rho=.20, B=3.2e-5, thick=.006, mu=.3, off=.006)); x = dress(F, g, F.col(), log='长裙', settle=90, floor=sit(K)); q = Gar(g, x, 'bottom'); q.rim = dict(th=.002, depth=.02); q.uv = np.c_[np.arctan2(q.X[:, 0], q.X[:, 2]) * .25 + 1., q.X[:, 1]]; q.lin = q.lin1 = [(lambda X: hp - .30 - X[:, 1], .003)]; torso_out(K, .006); legs_out(K, .008)
    fn = lambda F, G: top(F, G, .015, lambda p: .026 + .012 * np.exp(-((p[:, 1] - hp - .10) / .05) ** 2) - .012 * ss(.05, .015, p[:, 1] - hp), dy_neck=.016, sleeve=(.062, .058, .040), wrist=.012, rho=.32, B=1.2e-4, thick=.006, mu=.45, off=.006)
    r = tops(K, 'knit', fn, lambda X: X[:, 1] < hp + .035, rim=.004); r.zones = [(lambda X: hp + .015 + .045 - X[:, 1], 'trim')] + [(cuffline(K, c, .055), 'trim') for c in 'LR']; r.det.append(stand(K, 'trim', nk + .012, nk - .050, .060, gap=.006, close=True, fold=.045, seg=28)); return [('skirt', q, 1.), ('top', r, 1.)]
def office(K):
    m = K.sex == 'm'; L = pants(K, length=.012); hp = K.hp; nk = K.J('neck')[1]; b = L[0][1]; yw = b.g['yw']; torso_out(K, .002)
    fn = lambda F, G: top(F, G, yw - hp - .035, lambda p: .018 + .013 * np.exp(-((p[:, 1] - yw - .05) / .04) ** 2) - .014 * ss(.025, -.01, p[:, 1] - yw), dy_neck=.006, sleeve=(.064, .056, .044) if m else (.056, .050, .040), wrist=.006, rho=.13, B=2.2e-5, thick=.005, mu=.35, off=.004)
    r = tops(K, 'shirt', fn, lambda X: X[:, 1] < yw - .008, rim=.0015); placket(r, yw + .02, nk - .055, .016)
    for j in range(6): r.button(0, yw + .06 + j * (nk - .09 - yw - .06) / 5.2, r=.0055, zone='inner', off=.003, seg=7)
    r.patch([[.055, nk - .235], [.075, nk - .25], [.095, nk - .235], [.095, nk - .14], [.055, nk - .14]] if m else [[.045, nk - .225], [.06, nk - .238], [.075, nk - .225], [.075, nk - .15], [.045, nk - .15]], off=.0004, th=.0014, step=.05, grid=.05); r.det.append(shirt_collar(K, 'top', nk + .020, nk - .050, open_=11, leaf=.044, point=.062, stand=.032))
    b.band(yw - .036, yw - .004, zone='shoes', off=.002, th=.0035, seg=44); b.patch([[-.019, yw - .040], [.019, yw - .040], [.019, yw], [-.019, yw]], off=.006, th=.003, zone='metal', step=.04, grid=.05)
    for a in (.075, -.075): b.patch([[a - .005, yw - .045], [a + .005, yw - .045], [a + .005, yw + .002], [a - .005, yw + .002]], off=.006, th=.002, step=.06, grid=.05)
    for c in 'LR': a, e = K.J('loarm' + c), K.J('hand' + c); l = np.linalg.norm(e - a); r.band(l - .055, l + .002, zone='top', arm=(a, e), seg=18, th=.0016, off=.0008)
    return L + [('top', r, 1.)]
def leather(K):
    m = K.sex == 'm'; L = pants(K, 'jeans', thigh=.082 if not m else .088, knee=.064, hem=.056, ease=.009); hp = K.hp; nk = K.J('neck')[1]; torso_out(K, .006)
    fn = lambda F, G: top(F, G, -.005, lambda p: .024 - .008 * ss(.05, .0, p[:, 1] - hp), dy_neck=.006, sleeve=(.068, .060, .049) if m else (.060, .053, .043), wrist=.002, rho=.65, B=2.6e-4, thick=.0065, mu=.3, off=.009)
    r = tops(K, 'leather', fn, lambda X: (np.abs(X[:, 0]) < .012) & (X[:, 2] > 0) & (X[:, 1] > hp + .02) | (X[:, 1] < hp + .012), rim=.0035); zipper(r, hp, nk - .048); r.det.append(stand(K, 'top', nk + .014, nk - .052, .040, gap=.010, open_=5, th=.004, out=.003)); r.patch([[-.018, nk - .062], [.045, nk - .062], [.045, nk - .040], [-.018, nk - .040]], off=.005, th=.002, step=.04, grid=.05)
    for sx in (1, -1): welt(r, sx * .118, hp + .11, .13, h=.012, rot=sx * 1.05, zone='metal'); r.patch([[sx * .055, nk - .13], [sx * .165, nk - .115], [sx * .165, nk - .112], [sx * .055, nk - .127]], off=0, th=.0018, step=.06, grid=.09)
    r.band(hp - .004, hp + .046, zone='top', off=.0008, th=.0028, seg=44)
    for c in 'LR': a, e = K.J('loarm' + c), K.J('hand' + c); l = np.linalg.norm(e - a); r.band(l - .030, l + .0, zone='top', arm=(a, e), seg=18, th=.002, off=.001)
    return L + [('top', r, 1.), inner_front(K, nk - .15, (.04, .06, .06, .05))]
def raincoat(K):
    m = K.sex == 'm'; L = pants(K, 'jeans', thigh=.082 if not m else .088, knee=.064, hem=.056, ease=.009); hp = K.hp; nk = K.J('neck')[1]; torso_out(K, .008)
    fn = lambda F, G: top(F, G, -.36, lambda p: .036 + .060 * np.clip((hp + .2 - p[:, 1]) / .5, 0, 1), dy_neck=.006, sleeve=(.080, .074, .068), wrist=.010, front=(-.14, .035), rho=.16, B=2.6e-5, thick=.0055, mu=.3, off=.010)
    r = tops(K, 'raincoat', fn, lambda X: (np.abs(X[:, 0]) < .010) & (X[:, 2] > 0) & (X[:, 1] > hp - .02), settle=80, rim=.0014, lin=-.02); placket(r, hp - .13, nk - .05, .022)
    for j in range(5): r.button(0, hp - .09 + j * .115, r=.008, zone='metal', off=.003, seg=8)
    r.det.append(hood_down(K, 'top', nk + .012, nk - .060, .9))
    for sx in (1, -1): welt(r, sx * .13, hp - .03, .16, rot=0, flap=.055)
    return L + [('top', r, 1.), inner_front(K, nk - .15, (.04, .06, .06, .05))]
def wool(K):
    m = K.sex == 'm'; L = pants(K, 'slim', thigh=.080, knee=.058, hem=.053, ease=.008); hp = K.hp; nk = K.J('neck')[1]; torso_out(K, .006); vb = .27; Vp = [(0, .004), (.35, .040), (.7, .068), (1, .080)]; V = lambda t: np.interp(t, *zip(*Vp))
    fn = lambda F, G: top(F, G, -.44 if not m else -.38, lambda p: .030 + .046 * np.clip((hp + .15 - p[:, 1]) / .6, 0, 1), sleeve=(.066, .060, .053) if not m else (.076, .067, .058), wrist=.0, V=(vb, Vp), front=(-.10, .045), vent=(-.12, .030), rho=.50, B=2.8e-4, thick=.0065, mu=.35, off=.012)
    r = tops(K, 'wool', fn, lambda X: (X[:, 2] > 0) & ((X[:, 1] > hp + vb) & (np.abs(X[:, 0]) < V((X[:, 1] - hp - vb) / (nk - hp - vb)) + .012 + .05 * ss(0, .08, X[:, 1] - hp - vb)) | (np.abs(X[:, 0]) < .012) & (X[:, 1] > hp + .02)), settle=80, rim=.004, lin=-.02); lapels(K, r, hp + vb, V, .125 if m else .108, .76, th=.005); coat_collar(K, r, 'top')
    for y in (hp + vb - .02, hp + vb - .13, hp + vb - .24): r.button(.012, y, r=.012, zone='trim' if 0 else 'shoes', off=.004, seg=8)
    r.patch([[-.0015, hp - .10], [.0015, hp - .10], [.0015, hp + vb], [-.0015, hp + vb]], off=.0005, th=.002, step=.08, grid=.09)
    for sx in (1, -1): welt(r, sx * (.135 if m else .12), hp + .0, .15, h=.012, rot=-sx * .10, flap=.055)
    r.det.append(scarf(K, 'trim', nk + .022, nk - .045)); w = .052; r.patch([[.012, hp + .16], [.012 + 2 * w * .8, hp + .165], [.020 + 1.5 * w, nk - .06], [.022, nk - .06]], off=.008, th=.011, zone='trim', step=.035, grid=.03, lift=lambda q: .0035 * np.sin(q[:, 0] * 190))
    return L + [('top', r, 1.), inner_front(K, hp + vb - .03, (.06, .10, .10, .06), crew=False)]
def shortjk(K):
    hp = K.hp; nk = K.J('neck')[1]; F = K.F; g = pat(K, 'kneeskirt', lambda F, G: skirt(F, G, .10, -.44, .045, ease=.012, rho=.30, B=1.2e-4, thick=.006, mu=.35, off=.006)); x = dress(F, g, F.col(), log='及膝裙', settle=80, floor=sit(K)); q = Gar(g, x, 'bottom'); q.rim = dict(th=.0025, depth=.02); q.uv = np.c_[np.arctan2(q.X[:, 0], q.X[:, 2]) * .22 + 1., q.X[:, 1]]; q.lin = q.lin1 = [(lambda X: hp - .14 - X[:, 1], .003)]; torso_out(K, .006); legs_out(K, .008)
    fn = lambda F, G: top(F, G, .03, lambda p: .026 + .004 * np.sin(p[:, 0] * 3), dy_neck=.004, sleeve=(.062, .054, .047), wrist=-.004, rho=.46, B=2.4e-4, thick=.0065, mu=.35, off=.010)
    r = tops(K, 'shortjk', fn, lambda X: (np.abs(X[:, 0]) < .012) & (X[:, 2] > 0) & (X[:, 1] > hp + .06), rim=.004); placket(r, hp + .035, nk - .06, .0015)
    for j in range(4): r.button(.014, hp + .08 + j * .085, r=.010, zone='metal', off=.003, seg=8)
    for sx in (1, -1): welt(r, sx * .095, hp + .10, .10, h=.010, flap=.040); welt(r, sx * .085, nk - .19, .085, h=.010, flap=.034)
    r.det.append(stand(K, 'top', nk + .012, nk - .055, .010, gap=.010, open_=5, th=.004, out=.002)); return [('skirt', q, 1.), ('top', r, 1.), inner_front(K, nk - .16, (.04, .06, .06, .05), turtle=True)]
SHOE = dict(O1=dict(m='oxford', f='loafer'), O2=dict(m='boot', f='boot'), O3=dict(m='sneaker', f='sneaker'), O4=dict(m='sneaker', f='sneaker'), O5=dict(m='loafer', f='loafer'), O6=dict(m='oxford', f='loafer'), O7=dict(m='boot', f='boot'), O8=dict(m='boot', f='boot'), O9=dict(m='boot', f='boot'), O10=dict(m='loafer', f='loafer'))
WEAR = dict(O1=suit, O2=trench, O3=puffer, O4=hoodie, O5=knit, O6=office, O7=leather, O8=raincoat, O9=wool, O10=shortjk)
