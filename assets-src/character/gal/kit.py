"""三套共用的零件：白衬衫、格子布、蝴蝶结、领带、绳子和徽章。"""
from shoes import *; from people import *
def edist(w, spec):
    """每点到指定裁片边的距离。spec = {片名: [边名…]}"""
    def f(k, p):
        if not spec.get(k): return np.full(len(p), 9.)
        q = np.vstack([resample(np.array(c), max(4, int(length(np.array(c)) / .003))) for e, c in w.P[k] if e in spec[k]]); return cKDTree(q).query(p)[0]
    d = np.full(w.nv, 9.)
    for k, p in w.pan.items(): np.minimum.at(d, w.map[p[0]], f(k, p[1]))
    return d
def edges_named(w, *pre): return {k: [e for e, _ in w.P[k] if e.startswith(pre)] for k in w.P}
def yv(w, i=0): return w.traj[i][:, 1] if w.traj is not None else w.x0[:, 1]
# ---------- 白衬衫 ----------
def shirt(under, h=.0075, bust=.95, **k):
    w = Wear('shirt', h); block(w, bust=bust, ln=.47, hem=.90, sw=.180, slope=.054, ad=.205, nw=.066, nb=.014, nf=.072, sl=.530, cap=.110, cuff=.205); add_collar(w, stand=.027, fall=.046, point=.074, spread=.32); w.build(under=under)
    st = w.field(lambda k, p: np.full(len(p), 9. if k == 'colS' else 5. if k == 'colF' else 1.)); st += 4 * (edist(w, edges_named(w, 'cuff')) < .055); rs = np.where(edist(w, {'back': ['nkL', 'nkR'], 'front': ['nkL', 'nkR'], 'colS': ['top', 'b0', 'b1', 'b2', 'b3']}) < .010, .45, 1.)
    if 'gapB' in k: pass
    I, J = w.ev('colS', 'e0'), w.ev('colS', 'e1'); n = min(len(I), len(J)); I, J = I[:n], J[::-1][:n]; T = [np.stack([I, J], 1)]      # 领座前面扣上
    w.run(under, rho=.13, B=3.2e-5, stiff=st, rs=rs, springs=(T[0], np.full(n, .002), np.full(n, 3e3)), mu=.35, off=.003, thick=.005); return w
WHITE = (.80, .80, .79)
def paint_shirt(c=WHITE):
    def f(p):
        cloth_noise(p, .012, 4); twill(p, .0013, .00008, 0); g = np.array(c) * .82
        if p.k == 'front':      # 明门襟
            x = np.abs(p.U); p.hei += .0010 * smooth((.0155 - x) / .0012 + .5); [p.stitch(np.abs(p.U - s * .0125), p.V, 0, g, .0024) for s in (-1, 1)]
        if p.k == 'back': d = np.abs(p.V + .085); p.hei -= .0008 * np.exp(-(d / .0015) ** 2); p.stitch(d, p.U, .005, g, .0024)
        if p.k == 'colF': d, a = p.d('out'); d1, a1 = p.d('f0'); d2, a2 = p.d('f1'); q = np.minimum(np.minimum(d, d1), d2); p.stitch(q, a + a1 + a2, .0050, g, .0024)
        if p.k[:2] == 'sl': d, a = p.d('cuff'); p.hei += .0008 * smooth((.055 - d) / .0012 + .5); [p.stitch(d, a, s, g, .0024) for s in (.005, .050)]
        paint_seams(p, .0055, g)
    return f
def shirt_items(w, c=WHITE, base='shirt'):
    it = atlas(w, paint_shirt(c), base, ppm=1500, base=c); it.update(rough=.78, sheen=.08, thick=.0009, sub=1); bt = buttons(base + 'btn', w, [('front', (0, y)) for y in (-.100, -.175, -.25, -.325)] + [('sl' + d, (.022, -.49)) for d in 'LR'], r=.0055, color=[.82, .81, .78], rough=.25, coat=.3); return [it, bt]
# ---------- 格子 ----------
def plaid(name, ground, bars, n=1536, per=WP):
    """斜纹织的格子：bars = [(中心, 宽, 颜色, 盖住多少)]，中心和宽按一个循环 0..1；经纬同一套。水洗棉毛混纺，纱线一根根交错"""
    u = (np.arange(n) + .5) / n; C = np.ones((n, 3), np.float32) * np.array(ground, np.float32)
    for c, w, col, a in bars: d = np.abs((u - c + .5) % 1 - .5); m = np.clip((w / 2 - d) * n / 2 + .5, 0, 1)[:, None] * a; C = C * (1 - m) + np.array(col) * m
    k = per / n; t = .0011 / k; ij = np.arange(n); I, J = np.meshgrid(ij, ij); rep = round(n / t); s = np.sin(2 * np.pi * rep * (I + J) / n); m = np.clip(s * 1.3 * .5 + .5, 0, 1)[..., None]; img = C[None, :] * m + C[:, None] * (1 - m); nz = noise((n, n), 1.2, 3); img = img * (1 + .05 * nz[..., None]) * (.93 + .07 * s[..., None]); save_tex(name, img, (.00016 * s + .00004 * nz).astype(np.float32)); return name
# ---------- 蝴蝶结 / 领带 ----------
def knot_frame(w, q, out=.010, k='front'):
    """领结挂在衣服上某一点：返回 fn(帧) → (原点, 3x3：列 = 她的左、上、外)"""
    C = {}
    def f(i):
        if i not in C: x, n = w.panel_x(k, i, np.array([q], float)); z = norm(n[0] * [1, .55, 1]); a = norm(np.cross([0, 1, 0], z)); C[i] = (x[0] + z * out, np.stack([a, np.cross(z, a), z], 1))
        return C[i]
    return f
def ribbon_sim(name, pieces, kf, under, h=.005, **k):
    """pieces = [(名, 轮廓, 摆放(局部坐标), 钉住(纸样点→bool))]"""
    w = Wear(name, h); o, M = kf(0)
    for n, e, pl, _ in pieces: w.add(n, e, lambda p, pl=pl: pl(p) @ M.T + o)
    w.build(smooth_it=0, push=False); pf = {n: g for n, _, _, g in pieces}; pin = np.where(w.field(lambda kk, p: pf[kk](p).astype(float)) > .5)[0]; loc = (w.x0[pin] - o) @ M; w.run(under, pins=(pin, lambda i: loc @ kf(i)[1].T + kf(i)[0]), **{**dict(rho=.22, B=9e-5, thick=.0035, off=.0025, ramp=.1, mu=.3), **k}); return w
rect = lambda x0, x1, y0, y1: [('b', np.array([[x0, y0], [x1, y0]])), ('r', np.array([[x1, y0], [x1, y1]])), ('t', np.array([[x1, y1], [x0, y1]])), ('l', np.array([[x0, y1], [x0, y0]]))]
def blob(kf, r, n=2.6, crease=.10, y=0., z=0., taper=0., seed=0):
    """结：裹紧的小布包，竖向几道褶。r = 半宽、半高、半厚"""
    u, v = np.meshgrid(np.linspace(-np.pi, np.pi, 49), np.linspace(-np.pi / 2, np.pi / 2, 25)); e = 2 / n; sg = lambda a: np.sign(a) * np.abs(a) ** e; X = sg(np.cos(v)) * sg(np.sin(u)); Y_ = sg(np.sin(v)); Zz = sg(np.cos(v)) * sg(np.cos(u)); q = 1 + crease * (np.sin(X * 9 + Y_ * 1.6 + seed) * .5 + .3 * np.sin(X * 17 - Y_ * 2 + 1)) * np.clip(Zz, 0, 1); wd = 1 + taper * Y_ + .10 * Y_ ** 2; p = np.stack([X * r[0] * wd, Y_ * r[1] + y, Zz * r[2] * q + z], 2).reshape(-1, 3); I = np.arange(49 * 25).reshape(25, 49); f = np.stack([I[:-1, :-1], I[:-1, 1:], I[1:, 1:], I[1:, :-1]], 2).reshape(-1, 4); return tuple(p @ kf(i)[1].T + kf(i)[0] for i in (FIN, FI)), f
def bow(under, w, q=(0, -.116), L=.106, H=.074, tail=.150, col=(.20, .012, .02), name='bow', out=.013):
    kf = knot_frame(w, q, out); P = []
    for sg, d in ((1, 'L'), (-1, 'R')):
        def pl(p, sg=sg): s = np.clip(p[:, 0] / (2 * L), 0, 1); a = np.sin(np.pi * s); g = .20 + .80 * np.clip(a, 0, 1) ** .8; v = p[:, 1] * g; return np.stack([sg * (.006 + (L * .88) * a ** .85), v * (1 + .1 * a) + .010 * a, np.cos(np.pi * s) * (.004 + .016 * a) + .0035 * np.sin(p[:, 1] / H * 14 + 1) * (1 - a) + .002], 1)
        P.append(('loop' + d, rect(0, 2 * L, -H / 2, H / 2), pl, lambda p: (p[:, 0] < .013) | (p[:, 0] > 2 * L - .013)))
        def pt(p, sg=sg): t = -p[:, 1] / tail; g = np.interp(t, [0, .25, 1], [.35, .8, 1]); x = p[:, 0] * g; return np.stack([sg * (.010 + t * tail * .62) + x, -.004 - t * tail * .93, .006 + .004 * np.sin(x * 160) * (1 - t) + .030 * t], 1)
        P.append(('tail' + d, [('t', np.array([[-.017, 0], [.017, 0]])), ('r', np.array([[.017, 0], [.024, -tail - sg * .010]])), ('b', np.array([[.024, -tail - sg * .010], [-.024, -tail + sg * .010]])), ('l', np.array([[-.024, -tail + sg * .010], [-.017, 0]]))], pt, lambda p: p[:, 1] > -.008))
    b = ribbon_sim(name, P, kf, under, h=.0045, B=3.5e-3, rho=.15, mu=.5); c = np.array(col)
    def paint(p): cloth_noise(p, .03); p.hei += .00010 * np.sin(2 * np.pi * p.U / .0012); q = p.near('t', 'b') if p.k[:4] == 'loop' else p.near('l', 'r', 'b'); d_ = np.exp(-((q - .0032) / .0008) ** 2); p.hei -= .0005 * d_; p.col *= (1 - .25 * d_)[..., None]
    it = atlas(b, paint, name, ppm=2000, base=c, width=1024); it.update(rough=.42, sheen=.3, thick=.0009, sub=1); xs, f = blob(kf, (.014, .016, .012), crease=.16); kn = still(name + 'k', xs, f, color=(c * .95).tolist(), rough=.42, sheen=.3, sub=1); return [it, kn], b, kf
def neck_strap(w, kf, col, name, w0=.0065, rough=.45):
    """领下露出来的两小段带子：从领尖底下斜到结上"""
    xs = []
    for i in (FIN, FI):
        o, M = kf(i); L = []
        for sg in (1, -1): a, n = w.panel_x('front', i, np.array([[sg * .043, -.066], [sg * .031, -.083], [sg * .016, -.101]])); p = np.vstack([a + n * [[-.002], [.001], [.002]], o + M @ np.array([sg * .006, 0, -.002])]); L.append(tube(spl(p), w0, 12, up=n.mean(0), flat=.22))
        X_, f = join(L); xs.append(X_)
    return still(name, xs, f, color=list(col), rough=rough, sheen=.3, sub=1)
def tie(under, w, q=(0, -.103), ln=.36, wd=.072, name='tie', stripes=None, base=(.02, .03, .09), out=.012):
    """松领带：结拉低，大片在前、小片在后"""
    kf = knot_frame(w, q, out); P = []
    for n, L, w1, z, x0 in (('blade', ln, wd / 2, .006, 0), ('under', ln * .82, wd * .29, .0, .004)):
        out_ = [('t', np.array([[-.012, 0], [.012, 0]])), ('r', spl([[.012, 0], [w1 * .62, -L * .35], [w1, -L * .93]])), ('b', np.array([[w1, -L * .93], [0, -L], [-w1, -L * .93]])), ('l', spl([[-w1, -L * .93], [-w1 * .62, -L * .35], [-.012, 0]]))]; P.append((n, out_, lambda p, z=z, x0=x0: np.stack([p[:, 0] + x0, p[:, 1] - .012, z + 0 * p[:, 0] + .003 - .10 * np.abs(p[:, 0])], 1), lambda p: p[:, 1] > -.010))
    b = ribbon_sim(name, P, kf, under, h=.006, rho=.40, B=7e-4, mu=.3)
    def paint(p):
        for per, off, wd_, c in stripes or []: m = np.abs(((p.U * .8 + p.V * .8 + off) / per) % 1 - .5) * per; p.mix(np.clip((wd_ / 2 - m) / .0005 + .5, 0, 1), c)
        cloth_noise(p, .03); p.hei += .00016 * np.sin(2 * np.pi * (p.U * .8 + p.V * .8) / .0011)
    it = atlas(b, paint, name, ppm=2000, base=base, width=512); it.update(rough=.5, sheen=.35, thick=.0022, sub=1); xs, f = blob(kf, (.0165, .021, .012), n=3.4, crease=.05, taper=.26, y=.004); kn = still(name + 'k', xs, f, color=list(base), rough=.5, sheen=.35, sub=1); return [it, kn], b, kf
def cord(name, pts, r=.0022, **k):
    """一组绳：pts(帧) → [折线…]"""
    xs = []
    for i in (FIN, FI): X_, f = join([tube(resample(spl(p), 40), r, 8) for p in pts(i)]); xs.append(X_)
    return still(name, xs, f, **{**dict(color=[.8, .8, .78], rough=.8, sub=1), **k})
def cache(name, fn):
    """KEEPW 里点名的件直接用上次的结果（改贴图、改外层时省时间）"""
    import pickle; p = W + 'c_' + name + '.pkl'
    if name in os.environ.get('KEEPW', '').split(',') and os.path.exists(p): return pickle.load(open(p, 'rb'))
    r = fn(); s = r
    for o in (r if isinstance(r, (list, tuple)) else [r]):
        if hasattr(o, 'place'): o.place = {}
        if hasattr(o, 'pin'): del o.pin
        if hasattr(o, 'nrm'): return r
    pickle.dump(r, open(p, 'wb')); return s
