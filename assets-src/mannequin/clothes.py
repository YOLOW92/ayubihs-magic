"""每种衣服的版型和料子。都在立裁姿势上做；返回 dict(X 版型点, t 三角形, ...料子参数)"""
from garment import *
J = lambda F, n: F.P0[IDX[n]]
def axis_arm(F, s, ext=0.):
    a, b, c = J(F, 'uparm' + s), J(F, 'loarm' + s), J(F, 'hand' + s); d = norm(c - b); return [a - norm(b - a) * .02, b, c + d * ext]
def trousers(F, G, waist=None, ease=.014, thigh=.092, knee=.072, hem=.062, length=.0, crotch=.02, h=.0085):
    m = F.b.sex == 'm'; k = 1.06 if m else .98; hp = J(F, 'hips')[1]; yw = waist or hp + (.075 if m else .10); hemy = .056 + length; pts = {}; R = {}
    for s in 'LR':
        a, b, c = J(F, 'thigh' + s), J(F, 'calf' + s), J(F, 'foot' + s); e = c + np.array([0, hemy - c[1], 0]) + (c - b) * 0; x = np.sign(a[0]); pts[s] = [a * [1, 1, 1] + [x * .004, .02, -.004], b + [0, 0, -.004], np.array([c[0], hemy - .03, c[2] + .012])]; R[s] = [thigh * k, knee * k, hem * k]
    def f(p):
        y = p[:, 1]; tor = np.maximum(G.at(G.body, p) - ease * np.clip((yw + .02 - y) / .10, .35, 1), (hp - .10 - y) * .9); L = []
        for s in 'LR': d, S = tubef(p, pts[s], R[s]); side = -p[:, 0] * np.sign(pts[s][1][0]) + .0; L.append(np.maximum(smin(d, G.at(G.leg[s], p) - ease * .75, .02), (y - hp + .02) * .9))
        return smin(tor, np.minimum(*L), .03)
    v, t = build(f, [lambda p: yw - p[:, 1] - .03 * (p[:, 2] > 0) * 0, lambda p: p[:, 1] - hemy], [-.36, hemy - .03, -.3], [.36, yw + .03, .32], h); v = smooth_edge(v, t)
    return dict(X=v, t=t, yw=yw, hemy=hemy, pin=np.where(v[:, 1] > yw - .025)[0], rho=.26, B=6e-5, scale=lambda m, d: 1 + .035 * d[:, 1] ** 2, thick=.0055, mu=.35, off=.004)
def torso_top(F, G, hem, ease, neck, sleeve, wrist=0., clips=(), k=.045, h=.0085, flare=0., shoulder=.0, armup=None):
    """上衣通式。hem 下摆高度；ease(y) 松量；neck = (高度, 前后斜率)；sleeve = (上臂, 肘, 袖口) 半径"""
    yn, tl = neck; hp = J(F, 'hips')[1]; ch = J(F, 'chest')[1]; ax = {s: axis_arm(F, s, wrist) for s in 'LR'}; nk = J(F, 'neck')
    def f(p):
        y = p[:, 1]; d = G.at(G.body, p) - ease(p); arm = 1e9
        for s in 'LR': a, S = tubef(p, ax[s], sleeve); arm = np.minimum(arm, a)
        return smin(d, arm, k)
    cl = [lambda p: p[:, 1] - hem, lambda p: (yn + tl * (p[:, 2] - nk[2])) - p[:, 1]]
    for s in 'LR':
        e, d = ax[s][2], norm(ax[s][2] - ax[s][1]); cl.append(lambda p, e=e, d=d, s=s: np.where((np.sign(p[:, 0]) == np.sign(e[0])) & (np.linalg.norm(p - e - np.outer((p - e) @ d, d), axis=1) < sleeve[2] + .035) & ((p - e) @ d > -.2) & (np.abs(p[:, 0]) > abs(e[0]) - .075), (e - p) @ d, .5))
    lo = np.array([min(ax['R'][2][0], -.3) - .13, hem - .03, -.33]); hi = np.array([max(ax['L'][2][0], .3) + .13, yn + .1, .36]); v, t = build(f, cl + list(clips), lo, hi, h); return smooth_edge(v, t), t
def poly_clip(P):
    """正面投影多边形之内剪掉；返回到多边形的有向距离（外正）"""
    P = np.asarray(P, float)
    def c(p):
        x, y = p[:, 0], p[:, 1]; d = np.full(len(p), 1e9); ins = np.zeros(len(p), bool)
        for i in range(len(P)):
            a, b = P[i], P[i - 1]; e = b - a; wx, wy = x - a[0], y - a[1]; q = np.clip((wx * e[0] + wy * e[1]) / (e @ e), 0, 1); d = np.minimum(d, np.hypot(wx - e[0] * q, wy - e[1] * q)); k = (a[1] > y) != (b[1] > y); ins ^= k & (x < e[0] * (y - a[1]) / (e[1] + 1e-12) + a[0])
        return np.where(p[:, 2] > .0, np.where(ins, -d, d), .5)
    return c
def jacket(F, G):
    """单排两粒扣西装：垫肩、收腰、前襟扣住，下摆开成倒 V，后中开衩"""
    m = F.b.sex == 'm'; hp = J(F, 'hips')[1]; ch = J(F, 'chest')[1]; nk = J(F, 'neck'); hem = hp - (.135 if m else .075); yb = hp + (.105 if m else .12); 
    ease = lambda p: .021 + .012 * np.clip((hp + .1 - p[:, 1]) / .2, 0, 1) + .010 * np.exp(-((p[:, 1] - ch - .06) / .10) ** 2)
    V = [[-.004, yb], [.030, yb + .10], [.062, yb + .22], [.082, nk[1] - .03], [.075, nk[1] + .08], [-.075, nk[1] + .08], [-.082, nk[1] - .03], [-.040, yb + .22], [-.018, yb + .10]]
    W = [[.004, yb - .11], [.035, hem + .06], [.085, hem - .05], [-.04, hem - .05], [-.012, hem + .06]]
    v, t = torso_top(F, G, hem, ease, (nk[1] + .012, -.32), (.068 if m else .056, .057 if m else .048, .047 if m else .040), wrist=-.012, clips=[poly_clip(V), poly_clip(W)])
    return dict(X=v, t=t, hem=hem, yb=yb, rho=.42, B=3.2e-4, thick=.006, mu=.3, off=.012)

def dress(F, g, col, frames=None, settle=70, sub=14, log='', ramp=0, floor=None, **k):
    """从立裁姿势走到目标姿势，再晃停。返回目标姿势下的点"""
    from cloth import Cloth; import hashlib, os
    hh = hashlib.md5(); [hh.update(np.ascontiguousarray(np.round(np.asarray(a, float), 5)).tobytes()) for a in (g['X'], F.extra, F.Y[-1], F.Y[F.nf // 2], [g.get(q, 0) for q in ('rho', 'B', 'mu', 'thick', 'off', 'kc')], [settle, sub, *(floor or (0, 0))], g.get('pin') if g.get('pin') is not None else [0], (g['scale'](g['X'], np.tile([0, 1., 0], (len(g['X']), 1))) if 'scale' in g else [0]))]; cf = f'/content/mqb/work/sim/{hh.hexdigest()}.npy'; os.makedirs('/content/mqb/work/sim', exist_ok=True)
    if os.path.exists(cf): print(log, '取缓存'); return np.load(cf)
    b = F.bind(g['X']); kw = {q: g[q] for q in ('rho', 'B', 'thick', 'mu', 'off', 'kc', 'scale') if q in g}; c = Cloth(g['X'], g['t'], pin=g.get('pin'), **kw); pb = F.bind(g['X'][g['pin']]) if g.get('pin') is not None else None; n = F.nf + settle; import time; t0 = time.time()
    for i in range(n): c.frame(col, i / 60, sub=sub, damp=2. if i < F.nf else 2. + 7 * (i - F.nf) / settle, pinf=pb, ramp=min(1, (i + 1) / ramp) if ramp else 1, vs=.10 if i < F.nf else .18, floor=None if floor is None or i < F.nf - 6 else (*floor, g['X'][:, 1] > J(F, 'calfL')[1] + .07))
    print(log, '点', len(c.x), '拉伸', c.stretch(), '末速 %.3f' % np.linalg.norm(c.v, axis=1).mean(), '%.0f 秒' % (time.time() - t0), flush=True); np.save(cf, c.x); return c.x

Vs = lambda K: K
def top(F, G, hem, ease, dy_neck=.012, tilt=-.32, sleeve=(.060, .052, .043), wrist=-.012, neckw=None, V=None, front=None, vent=None, h=.0085, k=.045, **mat):
    """通用上衣。hem 相对胯高；V = (最低点高度相对胯, 半宽折线) 敞领；front = 前面从下往上开的缝 (起点高度, 下摆处半宽)；vent 同，后面"""
    hp, nk = J(F, 'hips')[1], J(F, 'neck'); hy = hp + hem; cl = []
    if V is not None:
        yb, pts = hp + V[0], V[1]; H = nk[1] - yb; R = [[w, yb + t * H] for t, w in pts]; cl.append(poly_clip([[.0, yb]] + R + [[R[-1][0], nk[1] + .1], [-R[-1][0], nk[1] + .1]] + [[-x, y] for x, y in R[::-1]]))
    if front: y1, w = hp + front[0], front[1]; cl.append(poly_clip([[0, y1], [w * .55, (y1 + hy) / 2], [w, hy - .06], [-w, hy - .06], [-w * .55, (y1 + hy) / 2]]))
    if vent: y1, w = hp + vent[0], vent[1]; c = poly_clip([[0, y1], [w, hy - .06], [-w, hy - .06]]); cl.append(lambda p, c=c: c(p * [1, 1, -1]))
    v, t = torso_top(F, G, hy, ease, (nk[1] + dy_neck, tilt), sleeve, wrist=wrist, clips=cl, h=h, k=k); return dict(X=v, t=t, hem=hy, **mat)
def skirt(F, G, waist, hem, flare, ease=.010, h=.0095, slit=None, **mat):
    """裙子：腰到臀贴身，往下放开；多出来的量垂下去自己成褶"""
    hp = J(F, 'hips')[1]; yw, hy = hp + waist, hp + hem
    def f(p): y = p[:, 1]; d = np.clip((hp - .02 - y) / (hp - hy), 0, 1); return G.at(G.body, p) - ease - flare * d ** 1.0
    cl = [lambda p: yw - p[:, 1], lambda p: p[:, 1] - hy]
    if slit: c = poly_clip([[0, hp + slit[0]], [slit[1], hy - .05], [-slit[1], hy - .05]]); cl.append(lambda p: c(p * [1, 1, -1]))
    w = .24 + flare; v, t = build(f, cl, [-w - .04, hy - .03, -w], [w + .04, yw + .03, w], h); v = smooth_edge(v, t); return dict(X=v, t=t, hem=hy, yw=yw, pin=np.where(v[:, 1] > yw - .022)[0], **mat)
