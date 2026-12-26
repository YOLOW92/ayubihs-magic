"""参考图那一套的上身（夏季版）：白色短袖衬衫放在裙子外面（下摆微弧、两侧小开衩、腰侧收省）、翻折袖口、胸口小袋和盾形刺绣章、松松打的藏青细斜条领带。
拼整套时：from ref_top import *；sh = low_shorts(); sk = low_skirt(sh); w = top_shirt(sh, sk)（衬衫罩在裙子外面，要先有裙子）；items = low_items(sh, sk) + top_items(w, sk)。
直接运行 = 算一遍并写场景 ref_top（下身接 ref_low）；KEEPW=rl_shorts,rl_skirt,rt_shirt,rt_tie 用上次的结果。"""
from ref_low import *
import people as _pp
NF, SL, CUFF = .084, .150, .232                            # V 口深、袖长（从袖山顶量）、袖口围
DOWN, SLIT = .122, .030                                    # 衣长：平铺时裙腰上沿往下多少（侧缝处，前后中再低 1.2 厘米；穿上被胸背撑掉三厘米多，实际盖过裙腰 8 到 10 厘米）、两侧开衩
CLOTH = (.80, .795, .775); RUNK = {}
BADGE = (.088, -.131)                                      # 胸章中心（前片纸样坐标，她的左胸）
POCKET = (.054, .112, -.156, -.226)                        # 口袋：左、右、上、下
# ---------- 衬衫 ----------
def neck_surf():
    """假人头的表面点和朝外的法线（网格自己的绕向是朝里的，直接拿来用会把领子往脖子里拽——后领口那个洞就是这么来的）"""
    v, t = _pp._sdf_head(); n = vnormals(v, t); c = v.mean(0); return v, n * np.sign((n * (v - c)).sum())
def neck_col():
    """假人头的脖子也当碰撞体，领子不会陷进去"""
    v, n = neck_surf(); y = P0[IDX['neck'], 1]; k = np.where((v[:, 1] > y + .013) & (v[:, 1] < y + .075))[0]; k = k[np.unique(np.round(v[k] / .005).astype(int), axis=0, return_index=True)[1]]; T = np.zeros((NF_ + 1, len(k), 3), np.float32); M_ = []
    for i in range(NF_ + 1): M, b = bone_xf('head', i); T[i] = (v[k] + n[k] * .0025) @ M.T + b; M_.append(M)
    q = Still('neck', np.zeros((0, 3), int), T); q.nrm = lambda i: n[k] @ M_[i].T; q.normals = q.nrm; return q
def collar_out(w, gap=.009):
    """翻领起步就放在衣身外面"""
    k = np.unique(w.map[w.pan['colF'][0]]); k = np.setdiff1d(k, w.ev('colF', 'fold')); b = np.unique(np.r_[w.map[w.pan['front'][0]], w.map[w.pan['back'][0]]]); n = vnormals(w.x0, w.tri[np.isin(w.tpan, ('front', 'back'))])[b]; tr = cKDTree(w.x0[b])
    for _ in range(12): i = tr.query(w.x0[k])[1]; h = ((w.x0[k] - w.x0[b][i]) * n[i]).sum(1); w.x0[k] += n[i] * np.clip(gap - h, 0, .02)[:, None] * .7
def over_skirt(sk):
    """裙子给衬衫当碰撞体：外褶面，再往外让出腰头和布厚"""
    s = skirt_shell(sk); y = s.traj[0][:, 1]; up = np.where(y > YW - .036, .0040, .0020)[:, None].astype(np.float32); n0 = s.nrm; s.traj = np.stack([s.traj[i] + n0(i).astype(np.float32) * up for i in range(NF_ + 1)]); N = {}
    def nrm(i):
        if i not in N:
            if len(N) > 6: N.pop(next(iter(N)))
            N[i] = n0(i)
        return N[i]
    s.nrm = nrm; s.normals = nrm; return s
def ring_len(sk, y):
    """裙子外圈在高度 y 的周长（第 0 帧）"""
    q = sk.traj[0]; q = q[np.abs(q[:, 1] - y) < .006]; return ConvexHull(q[:, [0, 2]]).area
def shape_side(w, wg, yw):
    """侧缝收腰：腋下 → 腰 → 下摆一条平顺的弧；最下面 SLIT 一截单独成一条边不缝，就是开衩"""
    d = w.dim; q, hq = d['bust'] / 4, d['hem'] / 4; c = resample(spl([[q, -d['ad']], [q - .35 * (q - wg / 4), -d['ad'] - .30 * (-yw - d['ad'])], [wg / 4, yw], [hq - .10 * (hq - wg / 4), -d['ln'] + .016], [hq, -d['ln']]]), 80); i = int(np.argmin(np.abs(c[:, 1] + d['ln'] - SLIT)))
    for k in ('front', 'back'):
        E = []
        for e, p in w.P[k]:
            if e == 'sdL': E += [('sdL', c[:i + 1]), ('svL', c[i:])]
            elif e == 'sdR': m = c * [-1, 1]; E += [('svR', m[i:][::-1]), ('sdR', m[:i + 1][::-1])]
            else: E.append((e, np.stack([p[:, 0], np.minimum(p[:, 1], -d['ln'] - 2. * (-d['ln'] - p[:, 1]))], 1) if e[:3] == 'hem' and k == 'front' else p))      # 前片中间再长一点，胸口把布撑走以后前后还是平的
        w.P[k] = E
PULL = 5.5                                                 # 前片胸口以下往里落的力（米每秒方）
DART = dict(front=(.074, .0290, (-.190, -.285, -.385)), back=(.062, .0220, (-.150, -.285, -.385)))      # 省：离中线多远、腰上收掉多少、上尖 / 腰 / 下尖的高度
def darts(w):
    """前后腰各两道真的省：算布时纸样在省线两边往中间收，画贴图仍用原纸样"""
    U = w.uvt.copy()
    for k, (x0, a, (y0, y1, y2)) in DART.items(): m = w.tpan == k; q = U[m]; x, y = q[..., 0], q[..., 1]; D = a * np.interp(y, [y2, y1, y0], [.10, 1, 0]); D = np.where(y > y1, a * smooth((y0 - y) / (y0 - y1)), D); q[..., 0] = x - np.sign(x) * D * smooth((np.abs(x) - x0 + .020) / .040); U[m] = q
    return U
def top_shirt(under, sk, h=.0056):
    def f():
        ln = HPS - YW + DOWN; g0, g1 = ring_len(sk, YW - .006), ring_len(sk, YW - DOWN); print('裙腰外圈 %.3f 下摆处裙子 %.3f' % (g0, g1), flush=True); w = Wear('rt_shirt', h); block(w, bust=.895, ln=ln, hem=g1 + .028, sw=.148, slope=.047, ad=.176, nw=.055, nb=.013, nf=NF, v=True, sl=SL, cap=.092, cuff=CUFF, hemdrop=.012); shape_side(w, g0 + .160, -(HPS - YW) + .012)
        add_collar(w, stand=.023, fall=.042, point=.064, spread=.36); fl = w.place['colF']
        def lift(p): q = fl(p); d = (q - [0, 0, -.004]) * [1, 0, 1]; e = np.clip(p[:, 1:2] - .008, 0, None); return q + norm(d) * .55 * e + np.array([0, .42, 0]) * e      # 翻领先撑开，再自己落到肩背上，不会被压进衬衫里
        sc = over_skirt(sk); w.place['colF'] = lift; w.build(under=[under, sc]); collar_out(w); cd = edist(w, edges_named(w, 'cuff')); fx = np.abs(w.field(lambda n, p: p[:, 0] if n == 'front' else np.full(len(p), 9.))); hd = edist(w, edges_named(w, 'hem', 'sv'))
        st = w.field(lambda n, p: np.full(len(p), 7. if n == 'colS' else 5. if n == 'colF' else 1.)) + 5 * (cd < .024) + 2 * (fx < .016) + 1.5 * (hd < .012); rs = np.where(edist(w, {'back': ['nkL', 'nkR'], 'front': ['nkL', 'nkR'], 'colS': ['top', 'b0', 'b1', 'b2', 'b3']}) < .010, .45, 1.)
        w.thk = np.where(cd < .022, .7, .55); ex = np.where((cd < .024) | (st > 3) | (hd < .012), 0, .016)
        uv = w.uvt; w.uvt = darts(w)
        # wind：前片胸口以下轻轻往身上贴的一点力，不然胸口撑出去的斜面会一路支到下摆，侧面看像个喇叭
        w.run([under, sc, neck_col()], rho=.20, kc=3e3, B=4.0e-6, stiff=st, rs=rs, excess=ex, mu=.30, off=.003, thick=.0030, sub=36, damp=5., **RUNK, wind=lambda x, t: np.stack([0 * x[:, 0], 0 * x[:, 0], -PULL * smooth((1.25 - x[:, 1]) / .07) * smooth((x[:, 2] - .02) / .04)], 1)); w.uvt = uv; return w
    return cache('rt_shirt', f)
def paint_top(c=CLOTH):
    base = paint_blouse(c, hemw=.022)
    def f(p):
        base(p); twill(p, .0011, -.00005, 0); g = np.array(c) * .86
        if p.k in ('front', 'back'):      # 前后腰各两道省；下摆和开衩压线
            y0, y1, y2, x0 = (.195, .285, .372, .062) if p.k == 'back' else (.232, .290, .368, .074)
            for s in (-1, 1): d = np.abs(p.U - s * x0); a = smooth((-p.V - y0) / .04) * smooth((y2 + .012 + p.V) / .02); p.hei -= .0009 * a * np.exp(-(d / .0020) ** 2); p.col *= (1 - .13 * a * np.exp(-(d / .0016) ** 2))[..., None]
            d = p.near('hemL', 'hemR', 'svL', 'svR'); d = np.where(p.V > -(HPS - YW + DOWN) + SLIT + .0015, 9., d); p.hei += .0006 * smooth((.0095 - d) / .0010 + .5); e = [p.d(q) for q in ('hemL', 'hemR', 'svL', 'svR')]; j = np.argmin([q[0] for q in e], 0); p.stitch(d, np.choose(j, [q[1] for q in e]), .0085, g, .0024)
    return f
def plain(c=CLOTH, lines=()):
    """贴片的布面：同一块薄棉布，沿边压线。lines = [(边名, 距离)…]"""
    def f(p):
        cloth_noise(p, .010, 4); twill(p, .0011, .00002, 0); p.hei += .00025 * noise((p.H, p.W), 24, 7); g = np.array(c) * .84
        for e, at in lines: d, a = p.d(e); p.stitch(d, a, at, g, .0024)
    return f
def patch(w, name, k, poly, off, paint, h=.004, ppm=3200, edge=0., flat=False, **it):
    """钉在成衣上的一小片（袖口翻边、口袋、胸章）：边上 edge 米内贴着布，往里浮到 off"""
    q = patch_piece(name, w, k, poly, h); d = np.min([edist(q, {'p': [e]}) for e, _ in poly], 0) if edge else None; stick(q, off if d is None else off * (.45 + .55 * smooth(d / edge)))
    if flat:      # 硬挺的小章：表面拟合成一张平顺的二次曲面
        u = (q.q - q.q.mean(0)) / .015; A = np.stack([u[:, 0] ** 0, u[:, 0], u[:, 1], u[:, 0] ** 2, u[:, 0] * u[:, 1], u[:, 1] ** 2], 1)
        for i in (FIN, FI): q.traj[i] = A @ np.linalg.lstsq(A, q.traj[i].astype(float), rcond=None)[0]
    r = atlas(q, paint, name, ppm=ppm, base=it.pop('base', CLOTH), width=1024); r.update(**{**dict(rough=.80, sheen=.06, thick=.0010, sub=1), **it}); return r
def turnups(w, hgt=.022):
    """袖口往外翻折的一道边"""
    L = []
    for d in 'LR':
        E = dict(w.P['sl' + d]); un = lambda e, y: (lambda c: np.interp(y, *c[np.argsort(c[:, 1])][:, ::-1].T))(np.asarray(E[e])); y0, y1 = -SL, -SL + hgt; a0, a1, b0, b1 = un('unF', y0), un('unF', y1), un('unB', y0), un('unB', y1)
        L.append(patch(w, 'rt_cuff' + d, 'sl' + d, [('b', np.array([[b0, y0], [a0, y0]])), ('r', np.array([[a0, y0], [a1, y1]])), ('t', np.array([[a1, y1], [b1, y1]])), ('l', np.array([[b1, y1], [b0, y0]]))], .0017, plain(lines=[('t', .0030)]), thick=.0014))
    return L
def pocket(w):
    x0, x1, y1, y0 = POCKET; m = (x0 + x1) / 2; return patch(w, 'rt_pocket', 'front', [('t', np.array([[x1, y1], [x0, y1]])), ('l', np.array([[x0, y1], [x0, y0]])), ('b', np.array([[x0, y0], [m, y0 - .008], [x1, y0]])), ('r', np.array([[x1, y0], [x1, y1]]))], .0019, plain(lines=[('l', .0028), ('b', .0028), ('r', .0028), ('t', .0150)]), edge=.006, thick=.0009)
# ---------- 胸章：盾形，藏青底、金边、一颗四角星和一道波浪，下面一条 YOLOW92 ----------
def shield(s=1., W_=.0125, H_=.0158):
    r = spl([[W_, .60 * H_], [W_ * .98, -.10 * H_], [W_ * .62, -.68 * H_], [0, -H_]]); t = spl([[-W_, .60 * H_], [-W_ * .52, .80 * H_], [0, H_], [W_ * .52, .80 * H_], [W_, .60 * H_]]); return np.vstack([r, (r * [-1, 1])[::-1][1:], t[1:-1]]) * s
def badge(w):
    c = np.array(BADGE); o = shield(); n = len(o); poly = [('a', o[:n // 3 + 1] + c), ('b', o[n // 3:2 * n // 3 + 1] + c), ('c', np.vstack([o[2 * n // 3:], o[:1]]) + c)]; GOLD, NV, IV = lin('c8a052'), lin('18213e'), lin('ece6d4')
    def paint(p):
        X, Y = p.U - c[0], p.V - c[1]; e, a = p.dl(np.vstack([o, o[:1]]) + c); fill = .5 + .5 * np.sin(2 * np.pi * (X + .35 * Y) / .00055); p.hei += .00010 * fill; p.col *= (.88 + .12 * fill)[..., None]; thr = .5 + .5 * np.sin(2 * np.pi * a / .00060)
        def sat(m, col, h=.0005): p.mix(m, col); p.col *= (1 - .22 * m * (1 - thr))[..., None]; p.hei += h * m * (.7 + .3 * thr)
        px = 1 / p.ppm; on = lambda d, r: np.clip((r - d) / px + .5, 0, 1); sat(on(np.abs(e - .0008), .0009), GOLD, .0007); sat(on(np.abs(e - .0027), .00022), IV, .0002)
        x, y = np.abs(X) / .0050, np.abs(Y - .0052) / .0062; sat(np.clip((1 - (np.maximum(x, 1e-6) ** .62 + np.maximum(y, 1e-6) ** .62)) * 9, 0, 1), GOLD)      # 四角星
        for k in (0, 1): sat(on(np.abs(Y + .0088 + .0016 * k - .0007 * np.sin(X / .0052 * 2 * np.pi + .6)), .00036) * (e > .0032), IV, .0003)
        sat(on(np.abs(Y + .0030), .0024) * (e > .0016), IV, .0003); s = []; x_ = 0; best = np.full(p.U.shape, 9.)
        for ch in 'YOLOW92':
            g = STROKE[ch]; ww = max(q[0] for l in g for q in l); s += [[(q[0] + x_, q[1]) for q in l] for l in g]; x_ += ww + .30
        h = min(.0031, .0186 / (x_ - .30))
        for l in s: best = np.minimum(best, p.dl((np.array(l) - [(x_ - .30) / 2, .5]) * h + c + [0, -.0030])[0])
        sat(on(best, .00023), NV, .0003)
    return patch(w, 'rt_badge', 'front', poly, .0019, paint, h=.0014, ppm=20000, flat=True, base=NV, thick=.0009, rough=.55, sheen=.3)
# ---------- 领带：松松地打，结拉到第一颗扣子下面 ----------
TIEQ, TIEL, TIEW = (.0015, -NF - .016), .205, .062      # 结的位置（前片纸样）、大片从结往下多长、最宽处
SWAY = dict(hang=1., side=0., lift=0.)                   # 跑的时候改：往下坠的比例、尾端往侧面飘多少、尾端离开衣服多少（米）
def tie_frame(w, roll=3.):
    """结的坐标系：原点就在衬衫表面上，三列 = 她的左、上、外（贴着领口那块布的平均朝向）"""
    C = {}
    def f(i):
        if i not in C:
            q = np.array(TIEQ) + np.array([[0, 0], [.012, -.002], [-.012, -.002], [.010, -.016], [-.010, -.016], [0, -.024]]); x, n = w.panel_x('front', i, q); z = norm(n.mean(0)); up = norm(x[0] - x[5]); a = norm(np.cross(up, z)); C[i] = (x[0], np.stack([a, np.cross(z, a), z], 1) @ rot([0, 0, 1], roll))
        return C[i]
    return f
def tie_line(w, i, kf, y0=.010, c=.0022):
    """领带中线在结的坐标系里怎么走：贴着衬衫最高的地方垂下来，凹进去的地方绷直一点但不离开超过几毫米。返回 (弧长 → 往下多少、往外多少、往侧面多少)"""
    o, M = kf(i); S = (w.traj[i][np.unique(w.map[w.pan['front'][0]])].astype(float) - o) @ M; S = S[(S[:, 2] > -.10) & (np.abs(S[:, 0]) < .09)]; yd = np.arange(y0, y0 + TIEL + .03, .002); L = TIEL; sd = SWAY['side'] * ((yd - y0) / L) ** 1.7 * L; E = np.full(len(yd), np.nan)
    for k, y in enumerate(yd):
        hw = np.interp((y - y0) / L, [0, .35, .86, 1], [.0125, .0216, .031, .012]) + .003; m = (np.abs(-S[:, 1] - y) < .0045) & (np.abs(S[:, 0] - sd[k]) < hw)
        if m.any(): E[k] = (S[m, 2] + .04 * np.abs(S[m, 0] - sd[k])).max()
    ok = np.isfinite(E); E = np.interp(yd, yd[ok], E[ok]); E = gaussian_filter(E, 1.5, mode='nearest') + c; d = M.T @ np.array([0, -1., 0]); g = d[2] / max(-d[1], .3) * SWAY['hang']; Z = E.copy(); Z[0] = max(Z[0], .0030)
    for k in range(1, len(yd)): Z[k] = max(Z[k], Z[k - 1] + g * .002)
    H = ConvexHull(np.vstack([np.stack([yd, Z], 1), [[yd[0], Z.min() - 1], [yd[-1], Z.min() - 1]]])).vertices; H = np.sort(H[H < len(yd)]); Z = np.interp(yd, yd[H], Z[H]); u = np.clip((yd - y0) / L, 0, 1); Z = np.maximum(np.minimum(Z, E + .0016 + SWAY['lift'] * u ** 1.5), E); Z = gaussian_filter(Z, 4, mode='nearest') + SWAY['lift'] * .06 * np.sin(u * 5.5) * u; s = np.r_[0, np.cumsum(np.sqrt(np.diff(yd) ** 2 + np.diff(Z) ** 2 + np.diff(sd) ** 2))]
    return lambda t: (np.interp(t, s, yd), np.interp(t, s, Z), np.interp(t, s, sd))
def top_tie(w):
    """大片在前、小片藏在后面。不算布：两片都沿 tie_line 直接从结底下接出来，贴着门襟垂下。要在 finish(w) 之后调用"""
    b = Wear('rt_tie', .0045); kf = tie_frame(w); o, M = kf(0) if w.traj is not None else (0, np.eye(3))
    for n, L, w1, w0 in (('blade', TIEL, TIEW / 2, .0125), ('under', TIEL * .78, .0140, .0085)):
        b.add(n, [('t', np.array([[-w0, 0], [w0, 0]])), ('r', spl([[w0, 0], [w1 * .60 + .003 * (n == 'blade'), -L * .35], [w1, -L * .86]])), ('b', np.array([[w1, -L * .86], [0, -L], [-w1, -L * .86]])), ('l', spl([[-w1, -L * .86], [-w1 * .60 - .003 * (n == 'blade'), -L * .35], [-w0, 0]]))], lambda p: np.stack([p[:, 0], p[:, 1], 0 * p[:, 0] + .02], 1) @ M.T + o)
    b.build(smooth_it=0, push=False); b.traj = {}
    for i in (FIN, FI):
        o, M = kf(i); ln = tie_line(w, i, kf); q = np.zeros((b.nv, 3))
        for n in ('blade', 'under'):
            p = b.pan[n][1]; t = np.clip(-p[:, 1], 0, None); y, z, x = ln(t); r = t / TIEL; bl = n == 'blade'; q[b.map[b.pan[n][0]]] = np.stack([p[:, 0] + x, -y, z + (.0026 if bl else 0.) - .035 * np.abs(p[:, 0]) - (.0026 * np.exp(-(p[:, 0] / .0042) ** 2) * (1 - np.clip(r * 2.2, 0, 1)) ** 2 if bl else 0)], 1)
        b.traj[i] = (q @ M.T + o).astype(np.float32)
    return b
RIB, LINE = lin('1b2546'), lin('d9d6cc')
def stripes(a, b, per=.0205):
    """斜条：每 per 米一根白细线，两边各一道更暗的藏青"""
    q = (a * .74 + b * .67) % per - per / 2; return np.clip((.00080 - np.abs(q)) / .0003 + .5, 0, 1), np.clip((.0011 - np.abs(np.abs(q) - .0044)) / .0004 + .5, 0, 1) * .55
def knot(n=97, m=49):
    """领带结：上宽下窄的扁梯形，正面平、两侧压薄（塞进领尖底下），两道斜褶是绕的那一圈叠出来的。返回 (点（结的坐标系）, 面, 贴图坐标)"""
    u, v = np.meshgrid(np.linspace(-np.pi, np.pi, n), np.linspace(0, 1, m)); e = 2 / 2.5; sg = lambda a, e: np.sign(a) * np.abs(a) ** e; X, Z = sg(np.sin(u), e), sg(np.cos(u), e); cap = np.clip(1 - np.abs(2 * v - 1) ** 7, 0, 1) ** (1 / 2.6); hw = np.interp(v, [0, .5, 1], [.0116, .0150, .0192]) * (.80 + .20 * cap); dp = np.interp(v, [0, .5, 1], [.0056, .0078, .0068]) * cap
    x = X * hw; y = -.0160 + .0365 * v - .0016 * (x / .017) ** 2 * (2 * v - 1) + .0012 * x / .017; f = np.clip(Z, 0, 1) ** .5; z = Z * dp
    for c, s_, k, a in ((-.0062, .42, 1, .0011), (.0074, -.30, -1, .0008)):      # 斜褶：一侧高一侧低的一道叠边
        d = x - c - s_ * (y - .001); z = z + f * a * (smooth(k * d / .0022 + .5) - .5 - 1.1 * np.exp(-(d / .0009) ** 2)) * np.exp(-np.maximum(k * d, 0) / .010)
    z = z + f * .00035 * np.sin((x * .8 + y * .35) / .0021 + 1.) * np.sin(np.pi * v); I = np.arange(n * m).reshape(m, n); F_ = np.stack([I[:-1, :-1], I[:-1, 1:], I[1:, 1:], I[1:, :-1]], 2).reshape(-1, 4); return np.stack([x, y, z + .0050], 2).reshape(-1, 3), F_, np.stack([(u.ravel() + np.pi) / 2 / np.pi, v.ravel()], 1)
def tie_items(w, b):
    kf = tie_frame(w)
    def paint(p):
        m, d = stripes(p.U, p.V); p.mix(d, lin('0e1530')); p.mix(m, LINE); cloth_noise(p, .03); p.hei += .00010 * np.sin(2 * np.pi * (p.U + p.V) / .0010); e = p.near('l', 'r', 'b'); p.hei -= .0005 * np.exp(-(e / .0016) ** 2); p.col *= (1 - .15 * np.exp(-(e / .0014) ** 2))[..., None]
    it = atlas(b, paint, 'rt_tie', ppm=3500, base=RIB, width=1024); it.update(rough=.62, sheen=.25, thick=.0016, sub=1); kv, f, vt = knot(); xs = [kv @ kf(i)[1].T + kf(i)[0] for i in (FIN, FI)]; yy, xx = np.mgrid[0:512, 0:1024]; X, Y_ = (xx / 1024 - .5) * .080, yy / 512 * .0365; m, d = stripes(X * .5 - .0035, -Y_ * 1.15 - X * .25, .0190); C = np.ones((512, 1024, 3)) * RIB; tw = np.sin(2 * np.pi * (X + Y_) / .0010); cs = sum(np.exp(-((X - c - s_ * (Y_ - .017)) / .0011) ** 2) for c, s_ in ((-.0062, .42), (.0074, -.30))); C = C * (1 - d[..., None]) + lin('0e1530') * d[..., None]; C = (C * (1 - m[..., None]) + LINE * m[..., None]) * (.94 + .06 * tw[..., None]) * (1 - .45 * np.clip(cs, 0, 1))[..., None]; save_tex('rt_knot', C.astype(np.float32), (.00004 * tw).astype(np.float32))
    k = still('rt_knot', xs, f, color=list(RIB), rough=.62, sheen=.08, sub=1, extra=dict(vt=vt, ft=f), uv='vt', tex=W + 'w_rt_knot_c.png', bump=W + 'w_rt_knot_h.png', bumpd=BD)
    ys = []      # 绕脖子那圈：从领子底下斜下来到结上
    for i in (FIN, FI):
        o, M = kf(i); L = []
        for sg in (1, -1): a, n = w.panel_x('front', i, np.array([[sg * .040, -.030], [sg * .031, -.050], [sg * .020, -.072]])); q = np.vstack([a + n * [[.0006], [.0010], [.0014]], o + M @ np.array([sg * .0085, .0080, .0022])]); L.append(tube(spl(q), .0085, 12, up=n.mean(0), flat=.10))
        x, ff = join(L); ys.append(x)
    return [it, k, still('rt_strap', ys, ff, color=list(RIB), rough=.62, sheen=.25, sub=1)]
# ---------- 合起来 ----------
def creases(w):
    """手工定的褶：腋下和袖子用通用那套，再加侧腰横着挤出来的几道、下摆往上散的几道软褶"""
    F_ = folds_of(w, seed=5, amp=1.25); r = np.random.RandomState(4); j = lambda s: r.uniform(-s, s); wy = -(HPS - YW)
    for k in ('front', 'back'):
        for sg in (1, -1):
            for x0, y0, x1, y1, a, b in ((.170, wy + .040, .098, wy + .058, .0026, .0070), (.168, wy + .012, .110, wy + .004, .0024, .0065), (.172, wy - .016, .120, wy - .030, .0018, .0070), (.190, -.215, .120, -.236, .0024, .0085)): F_[k].append((spl([[sg * x0, y0 + j(.006)], [sg * (x0 + x1) / 2 + j(.006), (y0 + y1) / 2 + .004 + j(.004)], [sg * (x1 + j(.012)), y1 + j(.006)]]), a, b))
            for x in ((.045, .112, .158) if k == 'front' else (.030, .095, .150)): x = x + j(.008); F_[k].append((spl([[sg * x, -w.dim['ln'] + .001], [sg * (x - .003), -w.dim['ln'] + .035], [sg * (x - .008 + j(.004)), -w.dim['ln'] + r.uniform(.060, .085)]]), r.uniform(.0018, .0030), r.uniform(.0095, .0130)))
    return F_
def finish(w, sk=None):
    """只做一次：压上手工定的褶，再把领子推到脖子外面、下摆推到裙子外面"""
    if getattr(w, 'done', False): return w
    z = fold_field(w, creases(w)); v, n = neck_surf(); j = v[:, 1] > P0[IDX['neck'], 1] + .016; v, n = v[j], n[j]; kc = np.unique(np.r_[w.map[w.pan['colS'][0]], w.map[w.pan['colF'][0]]]); yy = w.field(lambda k, p: p[:, 1] if k in ('front', 'back') else np.zeros(len(p))); kh = np.where(yy < -(HPS - YW) + .03)[0]; sc = over_skirt(sk) if sk is not None else None; kf_ = np.where(w.field(lambda k, p: p[:, 1] if k == 'colF' else np.full(len(p), -1.)) > .012)[0]; kb_ = np.unique(np.r_[w.map[w.pan['front'][0]], w.map[w.pan['back'][0]]])
    A_ = lap(w.tri, w.nv); ki = np.setdiff1d(kf_, np.concatenate([w.ev('colF', e) for e in w.edges['colF']]))
    def out(x, k, p, m, g):
        for _ in range(4):
            j = cKDTree(p).query(x[k])[1]; e = np.clip(g - ((x[k] - p[j]) * m[j]).sum(1), 0, .02) * (np.linalg.norm(x[k] - p[j], axis=1) < .03); x[k] += m[j] * e[:, None]
        return float(e.max())
    for i in (FIN, FI):
        x = w.traj[i].astype(float) + w.normals(i) * z[:, None]; M, b = bone_xf('head', i); yb = bpose(i)[2][:B.nb]; out(x, np.arange(len(x)), yb, vnormals(yb, B.tri), .0012); a = out(x, kc, v @ M.T + b, n @ M.T, .0035); c = out(x, kh, sc.traj[i].astype(float), sc.nrm(i), .0025) if sc else 0; nb_ = vnormals(x, w.tri[np.isin(w.tpan, ('front', 'back'))]); out(x, kf_, x[kb_].copy(), nb_[kb_], .0030)
        for _ in range(16): x[ki] += .5 * (A_ @ x - x)[ki]      # 翻领被肩头顶出的小鼓包抹平，边线不动
        out(x, kf_, x[kb_].copy(), nb_[kb_], .0018); w.traj[i] = x.astype(np.float32); print('第 %d 帧 领子离脖子、下摆离裙子还差 %.4f %.4f' % (i, a, c), flush=True)
    w.done = True; return w
def top_items(w, sk=None):
    finish(w, sk); b = top_tie(w); it = atlas(w, paint_top(), 'rt_shirt', ppm=1500, base=CLOTH, thk=w.thk); it.update(rough=.80, sheen=.06, thick=.0014, sub=1); ys = [y for y in -NF - .012 - .060 * np.arange(7) if y > -w.dim['ln'] + .030]
    return [it, buttons('rt_btn', w, [('front', (0, y)) for y in ys], r=.0050, color=[.84, .83, .80], rough=.22, coat=.35)] + turnups(w) + [pocket(w), badge(w)] + tie_items(w, b)
if __name__ == '__main__':
    y0 = bpose(0)[2][:B.nb]; m = gw('uparm', 'loarm', 'hand', *F) < .3; g = lambda y: ConvexHull(y0[m][np.abs(y0[m][:, 1] - y) < .006][:, [0, 2]]).area; print('侧颈 %.3f 腋 肩关节 %s 胸围 %.3f 腰围 %.3f' % (HPS, P0[IDX['uparmL']].round(3), max(g(y) for y in np.arange(1.20, 1.36, .01)), min(g(y) for y in np.arange(1.06, 1.16, .01))), flush=True)
    sh = low_shorts(); sk = low_skirt(sh); w = top_shirt(sh, sk); [print('第', i, '帧 前中各高度 z（厘米）衬衫 / 裙子', [(round(float(y), 2), round(float(max(X[(np.abs(X[:, 0] - X[:, 0].mean()) < .02) & (np.abs(X[:, 1] - y) < .012)][:, 2], default=0)) * 100, 1), round(float(max(S[(np.abs(S[:, 0] - X[:, 0].mean()) < .02) & (np.abs(S[:, 1] - y) < .012)][:, 2], default=0)) * 100, 1)) for y in np.arange(1.03, 1.30, .03)], flush=True) for i in (FIN, FI) for X, S in [(w.traj[i], sk.traj[i])]]; sys.argv[1:] == ['sim'] and sys.exit(); scene('ref_top', low_items(sh, sk) + top_items(w, sk), sock=SOCK)
