"""夏装三套共用的底子：短袖衬衫通用版型、束进裙腰、两种格子加纯藏青的百褶裙、安全裤、泡泡袜 / 短袜、鞋的材质。
用法见 README.md 的"夏装"一节。直接运行 = 算一遍底子并写场景 base_a / base_b / base_c（三种裙子、鞋、袜子的搭配）。"""
from kit import *
YW, HEM = 1.128, .645                 # 裙腰上沿（真正的腰线）、裙摆（膝上 12 厘米），第 0 帧的高度，含鞋底
def waist_belt(w, k, vw, gap=.0045):
    """把衬衫腰上一圈（纸样高度 vw 附近的点 k）收进裙腰：半径收到身体外 gap，高度跟着腰走，上面自然鼓出来一点"""
    y0 = bpose(0)[2][:B.nb]; m = gw('uparm', 'loarm', 'hand', *F) < .3; th = np.linspace(-np.pi, np.pi, 121); C = {}; dv = w.field(lambda n, p: p[:, 1])[k] - vw
    def at(i):
        if i not in C:
            M, b = bone_xf('spine1', i); c = M @ np.array([0, YW, .0]) + b; y = bpose(i)[2][:B.nb][m]; q = y[np.abs(y[:, 1] - c[1]) < .014]; c = np.array([(q[:, 0].min() + q[:, 0].max()) / 2, c[1], (q[:, 2].min() + q[:, 2].max()) / 2]); C[i] = (c, hull_r(q, th, c[[0, 2]]))
        return C[i]
    def f(x, i):
        if i < 6: return
        c, R = at(int(i)); g = float(smooth(np.array((i - 6) / 40))); p = x[k] - c; r = np.hypot(p[:, 0], p[:, 2]); t = np.arctan2(p[:, 0], p[:, 2]); rm = np.interp(t, th, R) + gap + (1 - g) * .10; s = np.where(r > rm, rm / np.maximum(r, 1e-6), 1); p[:, 0] *= s; p[:, 2] *= s; p[:, 1] += g * .25 * (dv - p[:, 1]); x[k] = p + c
    return f
def blouse(under, neck='open', tuck=True, h=.0058, bust=.86, hem=.75, ln=None, sl=.172, cuff=.270, blouson=.018, sw=.160, ad=.186, slope=.050, cap=.076, **k):
    """夏季短袖衬衫：小翻领、短袖口微开、宽松合身。neck='open' 第一颗扣子敞着，'closed' 扣到领口（配蝴蝶结、领带）；tuck 束进裙腰，False 时衣摆盖过裙腰"""
    nk = dict(nf=.088, v=True) if neck == 'open' else dict(nf=.058); ln = ln or (HPS - YW + (.045 if tuck else .075) + (blouson if tuck else 0))
    w = Wear('blouse', h); block(w, bust=bust, ln=ln, hem=hem if tuck else bust * .98, sw=sw, slope=slope, ad=ad, nw=.056, nb=.012, sl=sl, cap=cap, cuff=cuff, **nk); add_collar(w, stand=.023, fall=.041, point=.058, spread=.30 if neck == 'open' else .34); w.build(under=under)
    st = w.field(lambda n, p: np.full(len(p), 7. if n == 'colS' else 4.5 if n == 'colF' else 1.)); cd = edist(w, edges_named(w, 'cuff')); st += 3.5 * (cd < .024) + 2 * (np.abs(w.field(lambda n, p: p[:, 0] if n == 'front' else np.full(len(p), 9.))) < .016); rs = np.where(edist(w, {'back': ['nkL', 'nkR'], 'front': ['nkL', 'nkR'], 'colS': ['top', 'b0', 'b1', 'b2', 'b3']}) < .010, .45, 1.)
    w.thk = np.where(cd < .024, 1., .55); ex = np.where((cd < .024) | (st > 3), 0, .030); kw = {}
    I, J = w.ev('colS', 'e0'), w.ev('colS', 'e1'); n = min(len(I), len(J)); I, J = I[:n], J[::-1][:n]
    if neck != 'open': kw['springs'] = (np.stack([I, J], 1), np.full(n, .002), np.full(n, 3e3))
    if tuck: vw = -(HPS - YW) - blouson; b = w.field(lambda n, p: np.where((n in ('front', 'back')) & (p[:, 1] < vw + .010), 1., 0.)); kb = np.where(b > .99)[0]; kw['extra'] = waist_belt(w, kb, vw); w.vw = vw
    w.run(under, **{**dict(rho=.125, kc=5e4, B=1.2e-5, stiff=st, rs=rs, excess=ex, mu=.35, off=.003, thick=.0030, sub=36), **kw, **k}); return w
def folds_of(w, seed=2, amp=1.):
    """手工定的褶：{片: [(折线, 高, 半宽)]}，纸样坐标。腋下往胸口和侧腰拉的、裙腰上收拢的、袖子上斜着的几道"""
    r = np.random.RandomState(seed); q = w.dim['bust'] / 4; ad = w.dim['ad']; sw = w.dim['sw']; vw = getattr(w, 'vw', None); sl, L = w.dim['sl'], {}; j = lambda s: r.uniform(-s, s)
    for k in ('front', 'back'):
        F_ = []
        for sg in (1, -1):
            P = lambda *p: spl([[sg * (x + j(.006)), y + j(.008)] for x, y in p])
            F_ += [(P((q * .93, -ad + .006), (q * .70, -ad - .012), (q * .42, -ad - .040)), .0034, .0085), (P((q * .97, -ad - .022), (q * .78, -ad - .050), (q * .60, -ad - .088)), .0030, .0080), (P((sw * .84, -.080), (sw * .80, -.120), (sw * .86, -ad + .010)), .0030, .0080), (P((sw * .55, -.055), (sw * .50, -.110)), .0014, .0110)]
        if vw is not None:
            x = -q * .96
            while x < q * .96:
                if k == 'back' or abs(x) > .026: ln = r.uniform(.035, .085); F_.append((spl([[x, vw + .012], [x + j(.004), vw + ln * .5], [x * 1.03 + j(.012), vw + ln]]), r.uniform(.0022, .0042), r.uniform(.0050, .0075)))
                x += r.uniform(.017, .031)
        L[k] = F_
    for d in 'LR':
        P = lambda *p: spl([[x + j(.005), y + j(.005)] for x, y in p]); L['sl' + d] = [(P((s * .125, -.085), (s * .075, -.108), (s * .020, -.118)), .0026, .0085) for s in (1, -1)] + [(P((s * .135, -.110), (s * .085, -.136), (s * .040, -.142)), .0018, .0075) for s in (1, -1)] + [(P((.050, -.030), (.062, -.065), (.052, -.098)), .0022, .0090), (P((-.045, -.034), (-.060, -.070), (-.050, -.100)), .0022, .0090)]
    return {k: [(c, a * amp, b) for c, a, b in v] for k, v in L.items()}
def fold_field(w, folds):
    """每条褶：中间鼓、两边各压一道浅沟，两头渐渐没掉 → 每点往外推多少"""
    def f(k, p):
        o = np.zeros(len(p))
        for c, a, b in folds.get(k, []):
            c = resample(c, 40); t = cKDTree(c); d, i = t.query(p); s = i / 40; tp = smooth(np.minimum(s / .22 + (.55 if k in ('front', 'back') and c[0, 1] > -w.dim['ad'] - .06 else 0), (1 - s) / .45)); end = np.maximum(np.where(i == 40, d, 0), np.where(i == 0, d, 0) * .4); g = np.exp(-(d / b) ** 2) - .34 * np.exp(-((d - 1.9 * b) / (.8 * b)) ** 2); o += a * g * tp
        return o
    return w.field(f)
COTTON = (.70, .705, .70)
def paint_blouse(c=COTTON, hemw=.024, pocket=False):
    def f(p):
        cloth_noise(p, .010, 4); twill(p, .0011, .00007, 0); g = np.array(c) * .84; n = noise((p.H, p.W), 22, 11) * .6 + noise((p.H, p.W), 60, 12); p.hei += .00040 * n      # 洗过没熨死的细皱
        if p.k == 'front':
            x = np.abs(p.U); p.hei += .0010 * smooth((.0150 - x) / .0012 + .5); [p.stitch(np.abs(p.U - s * .0122), p.V, 0, g, .0024) for s in (-1, 1)]
            if pocket: q = np.array([[.040, -.150], [.040, -.232], [.0785, -.240], [.117, -.232], [.117, -.150], [.040, -.150]]) * [.92, 1]; d, a = p.dl(q); m = inside(np.stack([p.U.ravel(), p.V.ravel()], 1), q[:-1]).reshape(p.U.shape); p.hei += .0008 * smooth(np.where(m, d, -d) / .0012 + .5); p.stitch(np.where(m, d, 9), a, .0035, g, .0024); p.stitch(np.where(m, np.abs(p.V + .168), 9), p.U, 0, g, .0024)
        if p.k == 'back': d = np.abs(p.V + .080); p.hei -= .0008 * np.exp(-(d / .0015) ** 2); p.stitch(d, p.U, .005, g, .0024)
        if p.k == 'colF': d, a = p.d('out'); d1, a1 = p.d('f0'); d2, a2 = p.d('f1'); q = np.minimum(np.minimum(d, d1), d2); p.stitch(q, a + a1 + a2, .0045, g, .0024)
        if p.k[:2] == 'sl': d, a = p.d('cuff'); p.hei += .0010 * smooth((hemw - d) / .0012 + .5); p.stitch(d, a, hemw - .003, g, .0024)
        for e in p.edges:      # 合缝；袖窿只在身片一侧压线
            if e[:2] in ('sh', 'ah', 'sd', 'un'): p.seamline(e, .0050 if e[:2] != 'un' else None, g)
    return f
def blouse_items(w, c=COTTON, base='blouse', btn=True, amp=1.2, **k):
    """加褶、画贴图、钉扣子。束腰的把裙腰以下的面裁掉，不会从裙子里戳出来"""
    if getattr(w, 'vw', None) is not None:
        v = w.field(lambda n, p: p[:, 1] if n in ('front', 'back') else np.zeros(len(p))); m = (v[w.tri] > w.vw - .022).any(1)
        if not m.all(): w.tri, w.uvt, w.tpan = w.tri[m], w.uvt[m], w.tpan[m]
    if amp: z = fold_field(w, folds_of(w, amp=amp)); [w.traj.__setitem__(i, w.traj[i] + (w.normals(i) * z[:, None]).astype(np.float32)) for i in (FIN, FI)]
    it = atlas(w, paint_blouse(c, **k), base, ppm=1500, base=c, thk=w.thk); it.update(rough=.80, sheen=.06, thick=.0016, sub=1)
    if not btn: return [it]
    y1 = -w.dim['nf'] - .018; ys = [y for y in y1 - .062 * np.arange(6) if y > (w.vw + .03 if getattr(w, 'vw', None) is not None else -w.dim['ln'] + .02)]; return [it, buttons(base + 'btn', w, [('front', (0, y)) for y in ys], r=.0052, color=[.82, .81, .78], rough=.25, coat=.3)]
# ---------- 裙子花色：灰格、藏青绿格、纯藏青 ----------
def skirt_tex(k):
    if k == 'grey': return plaid('plaid_grey', lin('9a9da3'), [(.5, .30, lin('585b64'), .85), (.5, .035, lin('e4e4e2'), .9), (.30, .022, lin('2f3138'), .9), (.70, .022, lin('2f3138'), .9), (.02, .018, lin('9c3a44'), .9)])
    if k == 'green': return plaid('plaid_green', lin('27324f'), [(.5, .34, lin('24493f'), .8), (.5, .030, lin('d9d2b8'), .85), (.27, .020, lin('11172a'), .9), (.73, .020, lin('11172a'), .9), (.02, .020, lin('b9b8b2'), .75)])
    return plaid('plain_navy', lin('242c47'), [])
WAISTC = dict(grey='5f626a', green='232c45', navy='20273f')
def bottom(sh, kind='grey', name='sk', hem=HEM):
    """百褶裙：腰头在真正的腰线上"""
    return cache(name + '_skirt', lambda: run_skirt(skirt([sh], yw=YW, yh=hem, slope=.15, aline=True, fit_=.0030), [sh]))
def skirt_items(sk, kind, name): return [skirt_item(sk, skirt_tex(kind), name + '_skirt'), waistband(sk, name=name + '_waist', hgt=.032, color=list(lin(WAISTC[kind])))]
# ---------- 鞋的材质 ----------
def leather(h, rough=.52, coat=.05): return dict(color=list(lin(h)), rough=rough, coat=coat, coatr=.28, grain=[.0011, .00010, .07], spec=.45)
RUBBER = dict(rough=.78, spec=.3, grain=[.0008, .00005, .05])
def loafers(kind='brown', pre='lf_'):
    """brown 薄底棕色，black 厚底黑色。返回 (渲染件, 碰撞体)"""
    u = leather('5a3421') if kind == 'brown' else leather('17171a', .40, .14); return shoe_items(loafer(kind != 'brown'), dict(upper=u, strap=u, sole=dict(color=[.030, .022, .017] if kind == 'brown' else [.014, .014, .015], **RUBBER)), pre)
def sneakers(pre='sn_', main='e9e7e2', trim='c9ccd2'):
    P, L = sneaker(); a = leather(main, .55, .0); b = leather(trim, .60, .0); return shoe_items(P, dict(upper=a, tongue=a, toe=a, eye=b, heel=b, side=b, sole=dict(color=[.74, .73, .70], **RUBBER), lace=dict(color=[.82, .82, .80], rough=.85)), pre, L)
def loose_socks(shoe): sock_tex(); return [sock_item(w) for d in 'LR' for w in [cache('sock' + d, lambda: loose_sock(d, [shoe[d]]))]] + ankle_socks(.135, name='insock')      # 里面再垫一双短的，鞋口不露空
def ankle_socks(ytop=.185, c=(.86, .85, .83), name='anklet'): t = sock_tex(name + '_t', c, n=84, amp=.0008); return [{**sock_item(fit_sock(d, ytop, name=name)), 'tex': W + f'w_{t}_c.png', 'bump': W + f'w_{t}_h.png', 'thick': .0012} for d in 'LR'] if False else [sock_item(fit_sock(d, ytop, name=name), t) for d in 'LR']
if __name__ == '__main__' and sys.argv[1:2] == ['try']:      # 只试衬衫：summer.py try 名字 参数=值 …
    sh = cache('s_shorts', lambda: shorts(ylo=.700, yhi=YW - .045)); w = cache('try_' + sys.argv[2], lambda: blouse([sh], **{k: ((int if v.isdigit() else float)(v) if v[0] in '0123456789.' else v) for a in sys.argv[3:] for k, v in [a.split('=')]})); scene('try_' + sys.argv[2], blouse_items(w, base='try_' + sys.argv[2]) + [shorts_item(sh)])
elif __name__ == '__main__':
    which = sys.argv[1:] or ['a', 'b', 'c']; sh = cache('s_shorts', lambda: shorts(ylo=.700, yhi=YW - .045)); bl = {n: cache('s_blouse_' + n, lambda: blouse([sh], neck=n)) for n in {'a': 'closed', 'b': 'open', 'c': 'open'}[which[0]].split()} if len(which) == 1 else {n: cache('s_blouse_' + n, lambda: blouse([sh], neck=n)) for n in ('open', 'closed')}
    s = bottom(sh, name='s')
    for q, neck, sk, shoe in (('a', 'closed', 'grey', 'brown'), ('b', 'open', 'green', 'black'), ('c', 'open', 'navy', 'sneaker')):
        if q not in which: continue
        si, sc_ = sneakers() if shoe == 'sneaker' else loafers(shoe, 'lf_' + shoe); so = loose_socks(sc_) if q == 'a' else ankle_socks(); scene('base_' + q, si + blouse_items(bl[neck], base='bl_' + neck, pocket=True) + [shorts_item(sh)] + skirt_items(s, sk, 'sk_' + sk) + so, sock=.312 if q == 'a' else .185)
