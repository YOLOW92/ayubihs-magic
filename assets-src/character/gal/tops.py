"""上衣版型：身片（整片或左右对开）、装袖、各种领子和贴片。所有上衣共用 block()，靠围度、长度、领型拉开差别。
纸样坐标：身片原点在后中 / 前中的侧颈点高度，x 向她的左手，y 向上（衣长是负数）；袖片原点在袖山顶，y 向下为负，x > 0 是前侧。"""
from wear import *
P0 = bpose(0)[0]; HPS = P0[IDX['neck'], 1] + .007; ZC = -.012          # 侧颈点高度（跟着身体走）、肩线前后位置（第 0 帧）
BUST = P0[IDX['chest'], 1]
def torso(bust, sw, slope, ad, nw, back):
    """身片摆到人身上：腋下绕成椭圆筒，腋上收成拱到肩线"""
    def f(p):
        x, y = p[:, 0], p[:, 1]; ax = np.abs(x); sg = -1 if back else 1; shy = -slope * np.clip((ax - nw) / (sw - nw), 0, 1.6); s = np.clip((y + ad) / (ad + shy), 0, 1); a = bust / (2 * np.pi * np.sqrt((1 + .74 ** 2) / 2)); b = .74 * a; ph = np.clip(ax / (bust / 4), 0, 1.25) * np.pi / 2
        zc = np.interp(y + HPS, [.9, 1.05, 1.2, 1.35], [0, .02, .03, .012]); rx, rz = a * np.sin(ph), zc + sg * b * np.cos(ph); fz = ZC + sg * b * .95 * np.sqrt(np.clip(1 - s ** 2, 0, 1)) + (zc - ZC) * (1 - s); k = smooth(s / .5); return np.stack([np.sign(x) * (rx * (1 - k) + ax * k), HPS + y + .006, rz * (1 - k) + fz * k], 1)
    return f
def sleeve_place(d, sw, slope, hw, ln, top):
    """袖片卷成管套在胳膊上；top：袖山顶在哪"""
    sx = 1 if d == 'L' else -1; a, e, h = (P0[IDX[n + d]] for n in ('uparm', 'loarm', 'hand')); u1, u2 = norm(e - a), norm(h - e); o = np.array([sx * sw, HPS - slope, ZC]); t0 = max(0, (o - a) @ u1); le, lh = np.linalg.norm(e - a), np.linalg.norm(h - e)
    def f(p):
        t = t0 - p[:, 1]; c = np.where((t < le)[:, None], a + u1 * t[:, None], e + u2 * (t - le)[:, None]); k = smooth((t - le + .05) / .1)[:, None]; ax = norm(u1 * (1 - k) + u2 * k); up = norm(np.cross(ax, [0, 0, -sx])); fw = np.cross(up, ax) * -sx; fw = fw * np.sign(fw[:, 2:3]); w = np.interp(-p[:, 1], [0, ln], hw); ph = np.clip(p[:, 0] / w, -1, 1) * np.pi; r = w / np.pi; r = r + np.clip(.068 - r, 0, None) * smooth((t - le - lh + .03) / .05) * (t < 9)
        return c + r[:, None] * (np.cos(ph)[:, None] * up + np.sin(ph)[:, None] * fw)
    return f
def block(w, bust=.96, ln=.5, hem=None, sw=.195, slope=.048, ad=.21, nw=.072, nb=.018, nf=.08, v=False, sl=.5, cap=.10, cuff=.22, biceps=None, open=False, hemdrop=0., lap=0.):
    """加身片、袖片并缝好。open：前片对开（边名 cf，左右可再缝上）；v：V 领；lap：前中搭门宽"""
    hem = hem or bust; q, hq = bust / 4, hem / 4; T = np.array([sw, -slope]); U = np.array([q, -ad]); N = np.array([nw, 0]); H_ = np.array([hq, -ln])
    ahb = spl([T, [sw - .012, -slope - (ad - slope) * .42], [sw + .004 if q > sw + .01 else sw - .004, -slope - (ad - slope) * .74], U]); ahf = spl([T, [sw - .020, -slope - (ad - slope) * .42], [sw - .006, -slope - (ad - slope) * .76], U]); side = np.array([U, (U + H_) / 2, H_]); nkb = spl([[0, -nb], [nw * .55, -nb * .85], N]); M = lambda p: p * [-1, 1]
    nkf = spl([[0 if not lap else lap, -nf], [nw * .55, -nf * .52], [nw * .93, -nf * .12], N]) if v else spl([[0, -nf], [nw * .5, -nf * .90], [nw * .92, -nf * .45], N]); he = lambda s: spl([[0, -ln - hemdrop], [hq * .5, -ln - hemdrop * .8], [hq, -ln]])
    def full(nk, ah): return [('nkL', nk), ('shL', np.array([N, T])), ('ahL', ah), ('sdL', side), ('hemL', he(1)[::-1]), ('hemR', M(he(1))), ('sdR', M(side)[::-1]), ('ahR', M(ah)[::-1]), ('shR', M(np.array([T, N]))), ('nkR', M(nk)[::-1])]
    tb, tf = torso(bust, sw, slope, ad, nw, True), torso(bust, sw, slope, ad, nw, False); w.add('back', full(nkb, ahb), tb); w.dim = dict(bust=bust, ln=ln, hem=hem, sw=sw, slope=slope, ad=ad, nw=nw, nb=nb, nf=nf, sl=sl, cuff=cuff)
    if open:
        for d, m in (('L', lambda p: p), ('R', M)):
            h_ = he(1); h_[0, 0] = lap; nk_ = nkf.copy(); w.add('front' + d, [('nk', m(nk_)), ('sh', m(np.array([N, T]))), ('ah', m(ahf)), ('sd', m(side)), ('hem', m(h_[::-1])), ('cf', m(np.array([h_[0], nk_[0]])))], tf)
    else: w.add('front', full(nkf, ahf), tf)
    fr = lambda d: ('front' + d, '') if open else ('front', d)
    for d in 'LR':
        k, z = fr(d); w.sew('back', 'sh' + d, k, 'sh' + z); w.sew('back', 'sd' + d, k, 'sd' + z)
    if not sl: return w
    # 袖山两侧各自和袖窿等长：调袖肥
    def side_(L, sg):
        a, b = .06, .40
        for _ in range(40):
            m = (a + b) / 2; c = spl([[0, 0], [m * .33, -cap * .16], [m * .70, -cap * .70], [m, -cap]]); a, b = (m, b) if length(c) < L else (a, m)
        return c * [sg, 1], m
    cf, mf = side_(length(ahf), 1); cb, mb = side_(length(ahb), -1); cu = cuff / 2; ys = np.linspace(-cap, -sl, 12); bi = lambda m: np.stack([np.interp(ys, [-sl, -cap], [cu, m]), ys], 1)
    for d in 'LR':
        k, z = fr(d); m = (lambda p: p); w.add('sl' + d, [('capF', cf), ('unF', bi(mf)), ('cuff', np.array([[cu, -sl], [-cu, -sl]])), ('unB', (bi(mb) * [-1, 1])[::-1]), ('capB', cb[::-1])], sleeve_place(d, sw, slope, [(mf + mb) / 2, cu], sl, None)); w.sew('sl' + d, 'capF', k, 'ah' + z); w.sew('sl' + d, 'capB', 'back', 'ah' + d); w.sew('sl' + d, 'unF', 'sl' + d, 'unB')
    return w
def neck_ring(w, open=False, gap=0.):
    """领口一圈：从右前中经后中到左前中的纸样边名"""
    return ([('frontR', 'nk'), ('back', 'nkR'), ('back', 'nkL'), ('frontL', 'nk')] if open else [('front', 'nkR'), ('back', 'nkR'), ('back', 'nkL'), ('front', 'nkL')])
def ring_xyz(w, segs):
    """领口在第 0 帧的位置（右前中 → 后 → 左前中），返回折线和分段弧长"""
    L = []; cut = [0]
    for k, e in segs:
        p = resample(dict(w.P[k])[e], 24); x = w.place[k](p); c = x if (e.endswith('R') and k == 'front') or k == 'frontR' else x
        L.append(x)
    # 接成一条：每段按离上一段末点近的一头开始
    if np.linalg.norm(L[0][0] - L[1][[0, -1]], axis=1).min() < np.linalg.norm(L[0][-1] - L[1][[0, -1]], axis=1).min(): L[0] = L[0][::-1]
    for i in range(1, len(L)):
        if np.linalg.norm(L[i][-1] - L[i - 1][-1]) < np.linalg.norm(L[i][0] - L[i - 1][-1]): L[i] = L[i][::-1]
    return L
def add_collar(w, open=False, stand=.026, fall=.042, point=.070, spread=.35, segs=None, name='col', hold=.008):
    """衬衫领：领座 + 翻领，缝在领口上。point 领尖长，spread 领尖往两边撇"""
    segs = segs or neck_ring(w, open); ls = [length(dict(w.P[k])[e]) for k, e in segs]; u = np.r_[0, np.cumsum(ls)]; L = u[-1]; pts = np.vstack([q if i == 0 else q[1:] for i, q in enumerate(ring_xyz(w, segs))]); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]; s = s / s[-1] * L; at = lambda t: np.stack([np.interp(t, s, pts[:, k]) for k in range(3)], 1); nc = np.array([0, 0, -.004])
    names = ['b%d' % i for i in range(len(segs))]; bot = [(n, np.array([[u[i], 0], [u[i + 1], 0]])) for i, n in enumerate(names)]; topc = spl([[0, stand * .8], [L * .06, stand], [L * .5, stand * 1.0], [L * .94, stand], [L, stand * .8]])
    def pst(p):
        c = at(p[:, 0]); r = c - nc; r[:, 1] = 0; r = norm(r); return c + r * (.004 - .22 * p[:, 1:2]) + [0, 1, 0] * p[:, 1:2]
    w.add(name + 'S', bot + [('e1', np.array([[L, 0], topc[-1]])), ('top', topc[::-1]), ('e0', np.array([topc[0], [0, 0]]))], pst)
    # 翻领：y 从折线往外量
    ft = topc * [1, 0]; tip = lambda sg: np.array([(L + point * spread) if sg > 0 else -point * spread, point]); out = spl([tip(-1), [L * .12, fall * 1.18], [L * .3, fall * .98], [L * .5, fall], [L * .7, fall * .98], [L * .88, fall * 1.18], tip(1)])
    def pfl(p):
        t = np.clip(p[:, 0], 0, L); c = at(t); r = c - nc; r[:, 1] = 0; r = norm(r); hh = np.interp(t, topc[:, 0], topc[:, 1]); e = np.clip(p[:, 1] / .012, 0, 1); q = c + r * (.004 - .22 * hh + .012 * smooth(e) + .50 * np.clip(p[:, 1] - .01, 0, None))[:, None] + np.stack([0 * t, hh - p[:, 1] * .80, 0 * t], 1); ov = (p[:, 0] - t); q[:, 0] += ov * 1.; return q
    w.add(name + 'F', [('fold', ft), ('f1', np.array([[L, 0], tip(1)])), ('out', out[::-1]), ('f0', np.array([tip(-1), [0, 0]]))], pfl)
    for n, (k, e) in zip(names, segs): w.sew(name + 'S', n, k, e)
    w.sew(name + 'S', 'top', name + 'F', 'fold', fold=True); return w
def add_band(w, open=True, hgt=.045, segs=None, name='rb', flare=.25):
    """立着的罗纹领（飞行夹克）"""
    segs = segs or neck_ring(w, open); ls = [length(dict(w.P[k])[e]) for k, e in segs]; u = np.r_[0, np.cumsum(ls)]; L = u[-1]; pts = np.vstack([q if i == 0 else q[1:] for i, q in enumerate(ring_xyz(w, segs))]); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]; s = s / s[-1] * L; at = lambda t: np.stack([np.interp(t, s, pts[:, k]) for k in range(3)], 1); nc = np.array([0, 0, -.004]); top = spl([[.004, hgt * .35], [L * .08, hgt * .8], [L * .2, hgt], [L * .5, hgt], [L * .8, hgt], [L * .92, hgt * .8], [L - .004, hgt * .35]])
    def f(p): c = at(p[:, 0]); r = c - nc; r[:, 1] = 0; return c + norm(r) * (.006 + flare * p[:, 1:2]) + [0, .85, 0] * p[:, 1:2]
    w.add(name, [('b%d' % i, np.array([[u[i], 0], [u[i + 1], 0]])) for i in range(len(segs))] + [('e1', np.array([[L, 0], top[-1]])), ('top', top[::-1]), ('e0', np.array([top[0], [0, 0]]))], f); [w.sew(name, 'b%d' % i, k, e) for i, (k, e) in enumerate(segs)]; return w
def paint_seams(p, st=.006, c=None):
    for e in p.edges:
        if e[:2] in ('sh', 'ah', 'sd', 'ca', 'un'): p.seamline(e, st, c)
def hem_stitch(p, es, at=.018, c=None, two=False):
    for e in es:
        if e in p.edges: d, a = p.d(e); p.stitch(d, a, at, c); p.hei += .0006 * (d < at); p.stitch(d, a, at - .006, c) if two else None
def patch_piece(name, w, k, poly, h=.005, off=.004, build_under=None):
    """贴片：在裁片 k 的纸样上剪一块，按成衣表面往外浮 off 摆好。返回还没跑的 Wear（x0 是第 0 帧）和每帧的贴身位置函数"""
    q = Wear(name, h); q.add('p', poly, lambda p: np.zeros((len(p), 3))); q.build(smooth_it=0, push=False); uv = q.field(lambda _, p: p[:, 0]), q.field(lambda _, p: p[:, 1]); uv = np.stack(uv, 1); p = w.pan[k]; t, b, _ = locate(p[1], p[2], uv); v = w.map[p[0]][p[2][t]]
    def at(i, off=off): X = w.traj[i].astype(float); n = w.normals(i); return (X[v] * b[..., None]).sum(1) + norm((n[v] * b[..., None]).sum(1)) * (np.asarray(off)[:, None] if np.ndim(off) else off)
    q.x0 = at(0); t = q.tri; n = np.cross(q.x0[t[:, 1]] - q.x0[t[:, 0]], q.x0[t[:, 2]] - q.x0[t[:, 0]]); m = (w.normals(0)[v] * b[..., None]).sum(1)
    if (n * m[t].mean(1)).sum() < 0: q.pan['p'][2] = q.pan['p'][2][:, ::-1]; q.tris()
    q.at = at; q.q = uv; return q
def stick(q, off=.003):
    """贴片不单独算，整段跟着衣服走"""
    q.traj = np.zeros((NF_ + 1, q.nv, 3), np.float32)
    for i in (FIN, FI): q.traj[i] = q.at(i, off)
    return q
