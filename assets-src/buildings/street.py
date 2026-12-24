"""街道物件：路灯、红绿灯、护栏、电线杆、贩卖机、垃圾袋、自行车、路锥、花坛、招牌、电话亭、配电箱、站牌、标志。
原点在脚下地面，正面 +Z（路灯、电线杆的 +Z 朝车道）。带 anchored 底座的立着，没有的整件可掀。"""
from bld import *
GP = sd(1); GY = sd(7); DG = sd(5); WH_ = sd(0); BE = sd(6)
def foot(A, x, z, r=.22, name='foot', d=.35):
    if name not in A.protos: A.proto(name, 'prop', 'concrete', [cyl((0, -d, 0), (0, .015, 0), r, 10, CON)], 4.)
    return A.put(name, (x, 0, z), anchored=True)
def bolts(r, n=4, y=.02): return [cyl((r * math.cos(a), y, r * math.sin(a)), (r * math.cos(a), y + .03, r * math.sin(a)), .014, 6, GALV) for a in np.arange(n) * 2 * math.pi / n + .78]

def lamp():
    A = Asset('lamp'); foot(A, 0, 0, .24)
    A.proto('pole', 'column', 'steel', [cyl((0, .015, 0), (0, .035, 0), .19, 12, PAINT, seed=GP), lathe([(.0, .03), (.13, .03), (.13, .75), (.115, .8), (.082, .84), (.078, 4.0), (.055, 8.1), (0, 8.1)], n=12, lay=PAINT, seed=GP), box(-.05, .05, .25, .6, .122, .136, PAINT, .004, seed=GP)] + bolts(.16), 2.6, 'hull', mass=165)
    ph = np.linspace(0, math.pi / 2, 5); arm = [(0, 7.75 + .45 * math.sin(t), .45 * (1 - math.cos(t))) for t in ph] + [(0, 8.24, 1.5)]
    A.link(1, 2, 25.); A.proto('head', 'prop', 'steel', [tube([(0, 7.6, 0)] + arm, .036, 7, PAINT, GP), box(-.14, .14, 8.19, 8.27, 1.35, 2.05, PAINT, .025, {'-y': PAINT}, seed=GP), box(-.11, .11, 8.182, 8.19, 1.45, 2.0, BLANK, 0, {'-y': S(None, 1., BLANK, [0, 0, .2, .5])}, seed=.1), box(-.05, .05, 8.27, 8.3, 1.4, 1.6, PAINT, .01, seed=GP)], .8, 'box', mass=16)
    A.proto('banner', 'prop', 'fabric', [tube([(0, 5.6, -.07), (0, 5.6, -.62)], .012, 5, PAINT, GP), tube([(0, 4.55, -.07), (0, 4.55, -.62)], .012, 5, PAINT, GP), box(-.004, .004, 4.57, 5.58, -.6, -.1, FABRIC, 0, {'+x': sub('p_travel', 0, 0, 1, 1, .0), '-x': sub('p_travel', 0, 0, 1, 1, .0)}, seed=WH_)], .1, mass=2)
    A.put('pole'); A.put('head'); A.put('banner'); A.lights = [dict(pos=[0, 8.15, 1.72], color=[1, .86, .68], intensity=90, range=16)]; return A

def signal(name, sx):
    A = Asset(name); foot(A, 0, 0, .26)
    A.proto('pole', 'column', 'steel', [cyl((0, .015, 0), (0, .04, 0), .22, 12, PAINT, seed=BE), lathe([(.095, .04), (.092, 3.), (.075, 6.3), (.05, 6.34), (0, 6.35)], n=12, lay=PAINT, seed=BE), box(-.13, .13, 1.35, 1.95, .08, .3, PAINT, .015, seed=BE), box(-.07, .07, .95, 1.2, .08, .17, PLASTIC, .012, {'+z': sub('s_signal', .53, .54, .97, .72, 0)}, seed=sd(5)), cyl((0, 1.0, .17), (0, 1.0, .185), .022, 8, PLASTIC, seed=sd(3))] + bolts(.18), 2.6, 'hull', mass=190)
    X = lambda v: v * sx; cx = 3.3; L_ = [cx - .43, cx, cx + .43] if sx > 0 else [-cx - .43, -cx, -cx + .43]; yh = 5.35
    vis = lambda x, y, z, r, d: [Comp([f for f in tube([(x, y, z), (x, y, z + d)], r, 12, PAINT, DG, ends=False).f if f.A[:, 1].mean() > y - r * .35], False, False)]
    arm = [tube([(0, 5.95, 0), (X(1.2), 5.93, 0), (X(4.0), 5.78, 0)], [.045, .042, .034], 7, PAINT, BE), tube([(X(.05), 5.3, 0), (X(1.3), 5.9, 0)], .024, 6, PAINT, BE), box(-.12, .12, 5.8, 6.05, -.1, .1, PAINT, .01, seed=BE)] + [box(x - .02, x + .02, yh + .2, 5.84, -.02, .02, PAINT, 0, seed=BE) for x in (X(cx - .35), X(cx + .35))]
    a = sorted((X(cx - .68), X(cx + .68))); arm += [box(a[0], a[1], yh - .23, yh + .23, -.06, .06, PAINT, .03, seed=DG)]
    for j, x in enumerate(L_): arm.append(lathe([(.165, .06), (.165, .075), (.15, .08)], (x, yh, 0), 'z', 14, PAINT, DG)); arm.append(disc(x, yh, .078, .15, sub('s_signal', .01 + .25 * j, .26, .25 + .25 * j, .5, 0))); arm += vis(x, yh, .07, .162, .16)
    c = X(1.75); arm += [box(c - .8, c + .8, 5.3, 5.66, -.02, .02, PAINT, .006, {'+z': sub('h_street', 0, 0, .5, .5, .12)}, seed=sd(7))] + [box(x - .012, x + .012, 5.66, 5.92, -.012, .012, GALV, 0) for x in (c - .5, c + .5)]
    A.proto('arm', 'prop', 'steel', arm, 1.1, 'box', mass=48)
    p = [box(-.19, .19, 2.42, 3.18, .13, .31, PAINT, .02, seed=DG), box(-.03, .03, 2.5, 2.56, .05, .14, PAINT, 0, seed=BE), box(-.03, .03, 3.04, 3.1, .05, .14, PAINT, 0, seed=BE)]
    for y, u in ((2.62, .01), (2.98, .26)): p += [box(-.13, .13, y - .13, y + .13, .31, .316, PLASTIC, 0, {'+z': sub('s_signal', u + .01, .76, u + .23, .98, 0)}, seed=sd(2)), box(-.16, .16, y + .14, y + .15, .31, .43, PAINT, 0, seed=DG), box(-.165, -.155, y - .13, y + .15, .31, .4, PAINT, 0, seed=DG), box(.155, .165, y - .13, y + .15, .31, .4, PAINT, 0, seed=DG)]
    A.proto('ped', 'prop', 'steel', p, .7, 'box', mass=11); A.put('pole'); A.put('arm'); A.put('ped')
    A.lights = [dict(pos=[L_[0], yh, .085], color=[.1, 1, .75], intensity=0, range=8), dict(pos=[L_[1], yh, .085], color=[1, .7, .1], intensity=0, range=8), dict(pos=[L_[2], yh, .085], color=[1, .15, .08], intensity=0, range=8), dict(pos=[0, 2.62, .32], color=[.1, 1, .75], intensity=0, range=5), dict(pos=[0, 2.98, .32], color=[1, .15, .08], intensity=0, range=5)]; A.extra['lampR'] = .148; return A
def disc(x, y, z, r, face, n=14):
    t = np.arange(n) * 2 * math.pi / n; P = np.stack([x + r * np.cos(t), y + r * np.sin(t), np.full(n, z)], 1); a = face.rect; A = mk(P, em=face.em); A[:, 6] = a[0] + (a[2] - a[0]) * (.5 + .5 * np.cos(t)); A[:, 7] = a[1] + (a[3] - a[1]) * (.5 - .5 * np.sin(t)); return Comp([Face(A, SIGN, .5)], False, False)

def guardrail():
    A = Asset('guardrail', [2.0, 1.0, .12]); [foot(A, x, 0, .11, d=.4) for x in (-.5, .5)]; R = [tube([(x, .015, 0), (x, .8, 0)], .032, 8, PAINT, GP) for x in (-.5, .5)]
    R += [tube([(-.97, .82, 0), (.97, .82, 0)], .03, 8, PAINT, GP), tube([(-.97, .3, 0), (.97, .3, 0)], .017, 6, PAINT, GP), tube([(-.97, .58, 0), (.97, .58, 0)], .017, 6, PAINT, GP)] + [tube([(x, .3, 0), (x, .82, 0)], .009, 4, PAINT, GP, ends=False) for x in np.linspace(-.84, .84, 13) if min(abs(x - .5), abs(x + .5)) > .05]
    R += [lathe([(.0, 0), (.06, 0), (.055, .02), (.034, .03)], (x, .012, 0), n=10, lay=PAINT, seed=GP) for x in (-.5, .5)]
    for q in R: q.body = True
    A.proto('fence', 'prop', 'steel', R, .8, 'box', mass=24); A.put('fence'); return A

def tiger(r, y0=.6, y1=1.8, m=4):
    """电杆根部的虎纹带"""
    q = sub('s_signal', .53, .78, .97, .97, 0).rect; out = []
    for k in range(m):
        a, b = y0 + (y1 - y0) * k / m, y0 + (y1 - y0) * (k + 1) / m; c = lathe([(r(a) + .005, a), (r(b) + .005, b)], n=14, lay=SIGN)
        for i, f in enumerate(c.f): u0, u1 = (i % 7) / 7, (i % 7 + 1) / 7; f.A[:, 6] = [q[0] + (q[2] - q[0]) * u for u in (u0, u1, u1, u0)]; f.A[:, 7] = [q[3], q[3], q[1], q[1]]
        c.thin = True; out.append(c.detail())
    return out
def utility_pole():
    A = Asset('utility_pole'); foot(A, 0, 0, .3, d=.6); H_ = [0.015, 4.2, 8.4, 12.4]; r = lambda y: .175 - .0062 * y
    for i, nm in enumerate(('low', 'mid', 'top')):
        a, b = H_[i], H_[i + 1]; c = [cyl((0, a, 0), (0, b, 0), r(a), 14, CON, r1=r(b), cap=BROKEN).split('y', [a + .5, (a + b) / 2])]; bars = [((r(b) * .62 * math.cos(t), a + .02, r(b) * .62 * math.sin(t)), (r(b) * .62 * math.cos(t), b - .02, r(b) * .62 * math.sin(t))) for t in np.arange(6) * math.pi / 3]; ex = []
        if i == 0: ex = tiger(r) + [box(-.11, .11, 2.1, 2.42, r(2.2) - .02, r(2.2) + .005, PLASTIC, 0, {'+z': sub('s_utility', .53, .67, .95, .95, 0)}, seed=WH_).detail()]
        ex += [tube([(s_ * r(y), y, 0), (s_ * (r(y) + .13), y, 0)], .009, 4, GALV) for k, y in enumerate(np.arange(max(a, 2.6) + .2, b, .45)) for s_ in ((-1) ** k,)]
        A.proto(nm, 'column', 'concrete', c + ex, 2.2, 'hull', 5, bars, [((x, b - .04, z), (x, b + .12, z)) for (x, _, z) in [bars[0][1], bars[2][1], bars[4][1]]] if i < 2 else [], bar_r=.007, amp=.04, mass=[640, 480, 300][i], cells=4); A.put(nm)
    ins = lambda x, y, z: lathe([(.012, y - .06), (.02, y), (.05, y + .01), (.045, y + .04), (.028, y + .05), (.045, y + .07), (.03, y + .1), (0, y + .11)], (x, 0, z), n=8, lay=PLASTIC, seed=WH_)
    arm = lambda y, l: [box(-.04 + .13, .04 + .13, y - .04, y + .04, -l, l, GALV, .006), tube([(.13, y - .02, l * .6), (.05, y - .5, 0)], .014, 4, GALV), tube([(.13, y - .02, -l * .6), (.05, y - .5, 0)], .014, 4, GALV), box(-.12, .12, y - .05, y - .01, -.14, .14, GALV, 0)] + [ins(.13, y + .1, z) for z in (-l * .9, -l * .1, l * .75)]
    A.proto('arm_a', 'prop', 'steel', arm(11.7, .95), .9, mass=26); A.proto('arm_b', 'prop', 'steel', arm(10.6, .8) + [box(.05, .3, 9.5, 9.9, -.12, .12, PAINT, .01, seed=GY)], .9, mass=34); A.put('arm_a'); A.put('arm_b')
    tr = [lathe([(0, 8.3), (.26, 8.3), (.27, 8.33), (.27, 9.1), (.25, 9.16), (0, 9.2)], (0, 0, .52), n=16, lay=PAINT, seed=GY)] + [box(x - .012, x + .012, 8.4, 9.05, .5 + .26, .5 + .33, PAINT, 0, seed=GY) for x in np.linspace(-.12, .12, 5)] + [ins(x, 9.24, .52) for x in (-.13, .13)] + [box(-.05, .05, y, y + .06, .1, .3, GALV, 0) for y in (8.45, 8.95)] + [tube([(-.13, 9.34, .52), (-.3, 9.6, .4), (.1, 10.5, .2)], .008, 4, RUBBER), tube([(.13, 9.34, .52), (.4, 9.3, .3), (.35, 8.5, .05), (.2, 7.2, 0)], .01, 4, RUBBER)]
    A.proto('trafo', 'prop', 'steel', tr, .8, 'hull', mass=290); A.put('trafo')
    A.proto('box', 'prop', 'plastic', [box(-.6, .6, 6.6, 6.82, -.32, -.18, RUBBER, .03), tube([(-1.4, 6.7, -.25), (1.4, 6.72, -.25)], .03, 6, RUBBER), tube([(-.4, 6.78, -.25), (0, 7.1, -.2), (.5, 6.75, -.25)], .012, 4, RUBBER), box(-.04, .04, 6.66, 6.74, -.19, -.1, GALV, 0)], .3, mass=12); A.put('box')
    A.extra['wires'] = [[.13, 11.92, z] for z in (-.855, -.095, .7125)] + [[.13, 10.82, z] for z in (-.72, -.08, .6)] + [[0, 6.71, -.25]]; return A

def drink(x, y, z, bottle, r, em=.5, n=9):
    """样品饮料：铝罐或塑料瓶，标签从图集裁一块绕一圈"""
    k = label(r, em).rect; R_, h = (.0325, .205) if bottle else (.033, r.choice([.122, .168])); cap = sd(int(r.choice([0, 3, 4, 6]))); liq = sd(int(r.choice([0, 5, 7, 2, 6])))
    P = [(0, 0), (.028, 0), (R_, .006), (R_, h * .30), (R_, h * .72), (.0135, h * .90), (.0135, h * .93), (.0155, h * .93), (.0155, h), (0, h)] if bottle else [(0, 0), (.028, 0), (R_, .008), (R_, h - .012), (.027, h), (.027, h + .003), (.025, h - .003), (0, h - .003)]
    lab = 3 if bottle else 2; out = []
    for q in range(len(P) - 1):
        c = lathe([P[q], P[q + 1]], (x, y, z), n=n, lay=PLASTIC if bottle else CAR, seed=(cap if q >= 6 else liq) if bottle else sd(2), em=em * .8)
        if q == lab:
            for i, f in enumerate(c.f): f.lay = SIGN; u0, u1 = k[0] + (k[2] - k[0]) * ((i * 2 / n) % 1), k[0] + (k[2] - k[0]) * min(1, ((i * 2 / n) % 1) + 2 / n); f.A[:, 6] = [u0, u1, u1, u0]; f.A[:, 7] = [k[3], k[3], k[1], k[1]]; f.A[:, 10] = em
        out.append(c)
    return [Comp([f for c in out for f in c.f if f.A[:, 5].mean() > -.35], False, False)]
def vending(name='vending', c=sd(3), face='p_vend_a', rs=5):
    A = Asset(name); w, h, d = .5, 1.83, .36; g = dict(seed=c); r = np.random.default_rng(rs)
    A.proto('body', 'prop', 'steel', [box(-w, w, .08, h, -d, .20, PAINT, .02, **g).split('y', [.4, 1.4]), box(-.47, .47, .0, .08, -.3, .28, PAINT, 0, seed=DG)] + [box(x - .02, x + .02, .3, 1.5, -d - .01, -d, RUBBER, 0) for x in (-.3, -.1, .1, .3)] + [box(s_ * (w - .02), s_ * (w + .002), .5 + i * .05, .515 + i * .05, -.2, .02, RUBBER, 0) for s_ in (-1, 1) for i in range(5)], .8, 'box', mass=230)
    fz = .36; y0, y1 = .76, 1.73; Dm = [box(-w, w, .69, y0, .20, fz, PAINT, .008, **g), box(-w, w, y1, h, .20, fz, PAINT, .015, {'+z': sub('h_vend', 0, 0, 1, .5, .55)}, **g), box(-w, -w + .05, y0, y1, .20, fz, PAINT, .008, flat='+y -y', **g), box(w - .05, w, y0, y1, .20, fz, PAINT, .008, flat='+y -y', **g), box(-w + .05, w - .05, y0, y1, .20, .215, BLANK, 0, em=.8)]
    for k in range(3):  # 三层样品：搁板、价签条、按钮
        yy = y0 + .055 + k * .315; Dm += [box(-w + .05, w - .05, yy - .055, yy, .215, .325, PLASTIC, .003, {'+z': PLASTIC}, seed=sd(1), em=.12), card([(-w + .06, yy - .024, .3255), (w - .06, yy - .024, .3255), (w - .06, yy - .003, .3255), (-w + .06, yy - .003, .3255)], sub(face, .02, .035 + .24 * k + .196, .98, .035 + .24 * k + .216, .55))]
        n = 9; pairs = 0; bt = None
        for i in range(n):
            if pairs == 0: pairs = int(r.integers(1, 3)); bt = r.random() < (.75 if k else .35); st = r.bit_generator.state
            r2 = np.random.default_rng(); r2.bit_generator.state = st; x = -.40 + i * .1; Dm += drink(x, yy + .001, .27, bt, r2); pairs -= 1; hot = k == 0 and i > 5; Dm.append(box(x - .017, x + .017, yy - .047, yy - .030, .325, .331, PLASTIC, 0, seed=sd(3 if hot else 4), em=.75))
    Dm += [box(-.44, .44, y1 - .012, y1, .215, .24, BLANK, 0, em=1.), box(-w, w, .12, .69, .20, fz - .02, PAINT, .012, **g), box(-.36, .2, .19, .44, fz - .02, fz - .005, RUBBER, .01), box(-.32, .16, .21, .42, fz - .005, fz + .002, PLASTIC, .006, seed=sd(2)), box(-.30, .14, .395, .402, fz + .002, fz + .012, PLASTIC, .002, seed=sd(1)), box(.26, .44, .34, .665, fz - .02, fz, PAINT, .006, seed=GY), box(.285, .415, .55, .645, fz, fz + .004, PLASTIC, .002, seed=sd(2)), card([(.295, .585, fz + .0045), (.405, .585, fz + .0045), (.405, .637, fz + .0045), (.295, .637, fz + .0045)], sub('h_led', .30, .05, .52, .45, .9)), box(.30, .36, .49, .505, fz, fz + .006, RUBBER, 0), box(.37, .41, .47, .52, fz, fz + .012, GALV, .004), box(.285, .345, .37, .45, fz, fz + .003, PLASTIC, 0, {'+z': label(r, .08)}, seed=WH_), box(.28, .42, .19, .29, fz - .02, fz - .004, GALV, .006), box(-.42, -.12, .52, .62, fz - .021, fz - .017, PLASTIC, 0, {'+z': sub('h_street', .01, .53, .49, .97, .0)}, seed=WH_), box(.02, .16, .50, .64, fz - .021, fz - .017, PLASTIC, 0, {'+z': sub('s_busstop', .12, .14, .88, .88, .0)}, seed=WH_), cyl((.46, 1.0, fz), (.46, 1.0, fz + .012), .016, 10, GALV)]
    A.proto('door', 'prop', 'steel', Dm, .5, 'box', mass=65); A.put('body'); A.put('door'); A.lights = [dict(pos=[0, 1.3, .9], color=[.92, .97, 1], intensity=10, range=4)]; return A

def bag(r, sx, sy, sz, seed, lay=PLASTIC):
    """垃圾袋：揉皱的球，底部压平，顶上扎口"""
    q = np.random.default_rng(seed); nu, nv = 18, 11; D = q.normal(size=(16, 3)); D /= np.linalg.norm(D, axis=1, keepdims=True); am = q.uniform(.015, .05, 16); P = np.zeros((nv + 1, nu, 3))
    for i in range(nv + 1):
        for j in range(nu):
            t = math.pi * i / nv; p_ = 2 * math.pi * j / nu + .2 * i; v = np.array([math.sin(t) * math.cos(p_), -math.cos(t), math.sin(t) * math.sin(p_)]); k = 1 + sum(a * math.sin(9 * (v @ d) + n_) for n_, (a, d) in enumerate(zip(am, D))); pl = 1 + .035 * math.sin(p_ * 11 + i * .7) * math.sin(t) ** .5 * (.4 + max(0, -math.cos(t)) * 0 + max(0, math.cos(math.pi - t))); v = v * k * pl; P[i, j] = v * (sx, sy, sz)
    P[:, :, 1] = np.where(P[:, :, 1] < -sy * .55, -sy * .55 + (P[:, :, 1] + sy * .55) * .15, P[:, :, 1]); P[:, :, 1] -= P[:, :, 1].min(); P *= r; top = P[-1].mean(0)
    fs = [];
    for i in range(nv):
        for j in range(nu):
            k = (j + 1) % nu; Q = [P[i, j], P[i + 1, j], P[i + 1, k], P[i, k]]
            if i == 0: Q = [P[0].mean(0), Q[1], Q[2]]
            elif i == nv - 1: Q = [Q[0], top, Q[3]]
            fs.append(Q)
    fs = [np.array(f) for f in fs]; N = {}; key = lambda p: tuple(np.round(p, 4))
    for f in fs:
        n = newell(f)
        for p in f: N[key(p)] = N.get(key(p), 0) + n
    out = []
    for f in fs: A = mk(f, np.array([unit(N[key(p)]) * .75 + unit(newell(f)) * .25 for p in f])); A[:, 3:6] /= np.linalg.norm(A[:, 3:6], axis=1, keepdims=True); uvbox(A, unit(newell(f)), np.zeros(3)); out.append(Face(A, lay, .5))
    c = Comp(out, False); kn = lathe([(.045, -.01), (.02, .025), (.016, .04), (.034, .075), (.05, .1), (0, .104)], top - (0, .012, 0), n=9, lay=lay); return [c, Comp(kn.f, False)]
def trash():
    A = Asset('trash'); sp = [('bag_a', .27, 1.15, 1., 1., 3, sd(0)), ('bag_b', .25, 1.2, .85, 1.05, 8, sd(1)), ('bag_c', .24, 1., 1.05, 1., 13, sd(2))]
    for n, r, a, b, c, s_, k in sp: A.proto(n, 'prop', 'plastic', [q.seed(k) for q in bag(r, a, b, c, s_)], .15, 'hull', mass=4.5)
    r = np.random.default_rng(3); cb = []; y = 0
    for i in range(7): h = r.uniform(.015, .035); t = r.uniform(-.02, .02); cb.append(box(-.36 + t, .36 + t, y, y + h, -.26, .26, WOOD, .003, seed=sd(int(r.choice([0, 3]))))); y += h + .002
    cb += [box(-.365, .365, y, y + .003, -.01, .01, PLASTIC, 0, seed=WH_), box(-.01, .01, y, y + .003, -.265, .265, PLASTIC, 0, seed=WH_)]
    A.proto('cardboard', 'prop', 'wood', cb, .15, 'box', mass=6)
    for n, x, z, yw in (('bag_a', -.42, 0, 10), ('bag_b', .12, .1, 80), ('bag_c', -.12, -.42, 200), ('bag_a', .55, -.28, 140), ('bag_b', -.6, -.45, 30), ('bag_c', .62, .3, 300)): A.put(n, (x, 0, z), yw)
    A.put('bag_a', (-.12, .34, -.12), 250); A.put('cardboard', (.05, 0, .62), 12); return A

def bicycle():
    A = Asset('bicycle'); fr = sd(4); R_ = .33; wb = .55
    def wheel():
        t = [lathe([(R_ - .034, -.016), (R_ - .012, -.021), (R_, -.008), (R_, .008), (R_ - .012, .021), (R_ - .034, .016)], (0, R_, 0), 'x', 24, RUBBER), lathe([(R_ - .034, .016), (R_ - .05, .009), (R_ - .05, -.009), (R_ - .034, -.016)], (0, R_, 0), 'x', 24, GALV), cyl((-.045, R_, 0), (.045, R_, 0), .02, 8, GALV)]
        for i in range(14): a = i * 2 * math.pi / 14; s_ = (-1) ** i; t.append(tube([(.03 * s_, R_ + .02 * math.sin(a + .9), .02 * math.cos(a + .9)), (0, R_ + (R_ - .045) * math.sin(a), (R_ - .045) * math.cos(a))], .0018, 3, GALV, ends=False))
        for q in t: q.body = True
        return t
    T = lambda pts, r, lay=PAINT, s_=fr, n=6: tube(pts, r, n, lay, s_); fender = lambda a0, a1, zc: [Comp([f for f in lathe([(R_ + .018, -.028), (R_ + .03, 0), (R_ + .018, .028)], (0, R_, zc), 'x', 28, GALV).f if a0 < math.degrees(math.atan2(f.A[:, 1].mean() - R_, f.A[:, 2].mean() - zc)) % 360 < a1], False, False)]
    A.proto('wheel', 'prop', 'steel', wheel(), .4, 'box', mass=1.6)
    hd = np.array([0, .82, .40]); bb = np.array([0, .29, -.08]); st = np.array([0, .72, -.22]); ra = np.array([0, R_, -wb]); fa = np.array([0, R_, wb])
    f = [T([hd, (0, .55, .22), (0, .33, .02), bb], .021), T([bb, st + (0, .04, -.02)], .016), T([hd + (0, .07, -.02), hd - (0, .1, -.03)], .021)] + [T([bb + (s_ * .03, 0, 0), ra + (s_ * .06, 0, 0)], .009) for s_ in (-1, 1)] + [T([st, ra + (s_ * .06, 0, 0)], .008) for s_ in (-1, 1)]
    f += [T([hd - (0, .1, -.03), fa + (0, .37, -.06), fa + (s_ * .05, .2, -.02), fa + (s_ * .05, 0, 0)], .012, GALV, .5) for s_ in (-1, 1)] + [T([hd, hd + (0, .2, -.06)], .012, GALV, .5), T([hd + (-.27, .2, -.28), hd + (-.24, .24, -.12), hd + (0, .2, -.05), hd + (.24, .24, -.12), hd + (.27, .2, -.28)], .011, GALV, .5)] + [T([hd + (s_ * .27, .2, -.28), hd + (s_ * .272, .197, -.17)], .017, RUBBER, .5) for s_ in (-1, 1)]
    f += [T([st, st + (0, .16, -.03)], .013, GALV, .5), lathe([(.0, 0), (.09, .01), (.1, .05), (.06, .08), (0, .085)], st + (0, .16, -.07), n=10, lay=RUBBER).xf(sc=np.array([1, 1, 1.]), t=(0, 0, 0)), T([st + (0, .2, -.02), st + (0, .2, .13)], [.05, .02], RUBBER, .5)]
    f += fender(35, 190, wb) + fender(-10 % 360, 361, -wb) + fender(0, 170, -wb) + [box(.045, .06, .2, .36, -.6, .0, PAINT, .006, seed=fr), cyl((.05, .29, -.08), (.075, .29, -.08), .085, 14, GALV)] + [T([(s_ * .06, .29, -.08), (s_ * .1, .29 + s_ * .02, -.08), (s_ * .1, .29 - s_ * .16, -.08 + s_ * .02)], .008, GALV, .5, 5) for s_ in (-1, 1)] + [box(s_ * .1 - .04, s_ * .1 + .04, .28 - s_ * .16, .3 - s_ * .16, -.1 + s_ * .02, -.04 + s_ * .02, RUBBER, 0) for s_ in (-1, 1)]
    bz, by = .62, .74; f += [box(-.17, .17, by - .005, by, bz - .13, bz + .13, GALV, 0)] + [T([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), (x0, y, z0)], .005, GALV, .5, 4) for y, x0, x1, z0, z1 in ((by, -.15, .15, bz - .11, bz + .11), (by + .12, -.17, .17, bz - .13, bz + .13), (by + .24, -.19, .19, bz - .15, bz + .16))]
    f += [tube([(x, by, z0), (x * 1.2, by + .24, z1)], .0025, 3, GALV, ends=False) for x in np.linspace(-.15, .15, 9) for z0, z1 in ((bz - .11, bz - .15), (bz + .11, bz + .16))] + [tube([(s_ * .15, by, z), (s_ * .19, by + .24, z * 1.04 - .02)], .0025, 3, GALV, ends=False) for s_ in (-1, 1) for z in np.linspace(bz - .08, bz + .08, 5)]
    f += [T([ra + (0, .36, 0), ra + (0, .4, -.18), ra + (0, .4, .2)], .007, GALV, .5, 4), box(-.07, .07, R_ + .39, R_ + .4, -wb - .2, -wb + .18, GALV, 0), T([ra + (.07, 0, 0), (.12, .02, -wb - .14)], .009, GALV, .5, 5), box(-.02, .02, .52, .57, -wb - .37, -wb - .35, PLASTIC, .004, seed=sd(3)), lathe([(0, 0), (.03, .01), (.035, .06), (0, .065)], (0, .62, wb + .09), 'z', 8, GALV)]
    for q in f: q.body = True
    A.proto('frame', 'prop', 'steel', f, .6, 'box', mass=15); A.put('frame'); A.put('wheel', (0, 0, wb)); A.put('wheel', (0, 0, -wb)); return A

def cone():
    A = Asset('cone'); rd = sd(3); A.proto('cone', 'prop', 'plastic', [box(-.19, .19, 0, .035, -.19, .19, PLASTIC, .012, seed=rd), lathe([(.145, .035), (.14, .06), (.108, .25), (.1, .3, PLASTIC, 0, WH_), (.083, .4), (.066, .5, PLASTIC, 0, WH_), (.055, .565), (.032, .69), (.02, .7), (0, .7)], n=18, lay=PLASTIC, seed=rd)], .3, 'hull', mass=1.6); A.put('cone'); return A

def planter():
    A = Asset('planter'); w, d, h = .8, .28, .5; t = .07; k = dict(lay=KERB, bev=.012); T = lambda c: c
    P = [box(-w, w, 0, h, d - t, d, **k), box(-w, w, 0, h, -d, -d + t, **k), box(-w, -w + t, 0, h, -d + t, d - t, hide='', **k), box(w - t, w, 0, h, -d + t, d - t, **k), box(-w + t, w - t, .02, .08, -d + t, d - t, KERB, 0)]
    A.proto('pot', 'prop', 'concrete', P, .9, 'box', 7, amp=.02); r = np.random.default_rng(6); lv = []
    for i in range(620):
        u, v = r.uniform(-1, 1), r.uniform(-1, 1); th_ = r.uniform(0, 2 * math.pi); cx = np.round(r.uniform(-2, 2)) * .32; hh = r.random() ** .6; rad = .2 * math.sqrt(max(0, 1 - (hh * 1.1 - .35) ** 2)); p = np.array([cx + rad * math.cos(th_) * r.uniform(.6, 1), h - .06 + hh * .42, rad * math.sin(th_) * r.uniform(.6, 1.05)]); n = unit([math.cos(th_), .5 + hh, math.sin(th_)]); a, b, _ = frame_of(unit(n + r.normal(size=3) * .55)); s_ = r.uniform(.025, .05); a, b = a * math.cos(th_) + b * math.sin(th_), b * math.cos(th_) - a * math.sin(th_)
        c = card([p - a * s_, p - b * s_ * .5, p + a * s_, p + b * s_ * .5], FABRIC, [[0, 0], [.05, 0], [.05, .05], [0, .05]], seed=sd(1, r.random()), both=True)
        for f in c.f: f.A[:, 3:6] = n; f.tag = 'dry'
        lv.append(c)
    A.proto('plant', 'prop', 'soil', [box(-w + t, w - t, .08, h - .05, -d + t, d - t, SOIL, .0).split('x', [0])] + lv + [tube([(x, h - .06, 0), (x + .02, h + .2, .01)], .012, 4, WOOD, sd(4)) for x in np.arange(-2, 3) * .32], .2, 'box', 4, mass=95); A.put('pot'); A.put('plant'); return A

def stand_sign():
    A = Asset('stand_sign'); b = signbox(.5, 1.0, .2, 'p_stand', 1., PAINT, DG); A.proto('box', 'sign', 'plastic', [q.xf(t=(0, .72, 0)) for q in b], .25, 'box', mass=13)
    A.proto('base', 'prop', 'steel', [box(-.27, .27, .07, .12, -.2, .2, PAINT, .01, seed=DG), box(-.2, .2, .12, .22, -.04, .04, PAINT, 0, seed=DG)] + [cyl((x - .015, .035, z), (x + .015, .035, z), .035, 10, RUBBER) for x in (-.23, .23) for z in (-.16, .16)] + [box(x - .02, x + .02, .03, .07, z - .01, z + .01, GALV, 0) for x in (-.23, .23) for z in (-.16, .16)] + [tube([(.2, .1, -.2), (.35, .012, -.3), (.6, .01, -.7)], .008, 4, RUBBER)], .5, 'box', mass=15); A.put('box'); A.put('base'); A.lights = [dict(pos=[0, .8, .6], color=[1, .75, .6], intensity=8, range=3.5)]; return A

def phone_booth():
    A = Asset('phone_booth'); w = .46; h = 2.25; g = sd(7); A.proto('base', 'prop', 'concrete', [box(-w - .05, w + .05, -.2, .08, -w - .05, w + .05, CON, .015)], 3., 'box', 4); A.put('base', anchored=True)
    p = [box(x, x + .05, .08, h, z, z + .05, GALV, .006) for x in (-w, w - .05) for z in (-w, w - .05)] + [box(-w + .05, w - .05, y, y + .05, z, z + .04, GALV, 0) for y in (.08, .95, h - .05) for z in (-w,)] + [box(x, x + .04, y, y + .05, -w + .05, w - .05, GALV, 0) for y in (.08, .95, h - .05) for x in (-w, w - .04)]
    A.proto('frame', 'prop', 'steel', p, .8, 'box', mass=85); A.proto('roof', 'sign', 'steel', [box(-w - .06, w + .06, h, h + .22, -w - .06, w + .06, PAINT, .03, {'+z': sub('s_utility', 0, .02, 1, .3, .85), '-z': sub('s_utility', 0, .02, 1, .3, .85), '+x': sub('s_utility', 0, .02, 1, .3, .85), '-x': sub('s_utility', 0, .02, 1, .3, .85)}, seed=GP), box(-.3, .3, h - .012, h, -.12, .12, PLASTIC, 0, {'-y': S(None, 1., BLANK, [0, 0, .6, .2])}, seed=WH_)], .6, 'box', mass=32)
    A.proto('door', 'prop', 'steel', [box(-w + .055, -w + .095, .1, h - .06, w - .035, w, GALV, .004), box(w - .095, w - .055, .1, h - .06, w - .035, w, GALV, .004)] + [box(-w + .095, w - .095, y, y + .05, w - .035, w, GALV, 0) for y in (.1, .95, h - .11)] + [tube([(w - .12, .98, w), (w - .12, .98, w + .05), (w - .12, 1.3, w + .05), (w - .12, 1.3, w)], .01, 5, GALV)], .4, 'box', mass=18)
    ph = [box(-.17, .17, 1.0, 1.46, -w + .08, -w + .3, PLASTIC, .025, seed=sd(6)), box(-.05, .14, 1.12, 1.3, -w + .3, -w + .305, GALV, .0), box(-.12, .12, 1.36, 1.42, -w + .3, -w + .304, BLANK, 0, em=.5), box(-.15, -.09, 1.06, 1.4, -w + .3, -w + .36, PLASTIC, .02, seed=sd(6)), tube([(-.12, 1.08, -w + .33), (-.2, .9, -w + .32), (0, .95, -w + .3), (.05, 1.02, -w + .28)], .008, 5, GALV), box(-.35, .35, .93, .97, -w + .06, -w + .4, GALV, .008), box(.2, .33, .97, 1.16, -w + .1, -w + .2, WOOD, .004, seed=sd(3))]
    A.proto('phone', 'prop', 'plastic', ph, .4, 'box', mass=17)
    for n in ('frame', 'roof', 'door', 'phone'): A.put(n)
    A.lights = [dict(pos=[0, 2.1, 0], color=[.9, 1, .95], intensity=10, range=3.5)]; return A

def dist_box():
    A = Asset('dist_box'); A.proto('base', 'prop', 'concrete', [box(-.6, .6, -.2, .12, -.27, .27, CON, .015)], 3., 'box', 4); A.put('base', anchored=True)
    A.proto('cab', 'prop', 'steel', [box(-.56, .56, .12, 1.45, -.23, .23, PAINT, .015, seed=BE).split('y', [.5]), box(-.6, .6, 1.45, 1.5, -.27, .27, PAINT, .012, seed=BE)], .9, 'box', mass=165); A.put('cab')
    for i in (0, 1):
        x = -.54 + i * .545; A.proto(f'door{i}', 'prop', 'steel', [box(x, x + .535, .16, 1.42, .232, .25, PAINT, .006, seed=BE)] + [box(x + .1, x + .43, .3 + j * .035, .31 + j * .035, .25, .262, PAINT, 0, seed=BE) for j in range(6)] + [box(x + (.44 if i == 0 else .06), x + (.48 if i == 0 else .1), .8, .95, .25, .275, GALV, .004), box(x + .14, x + .4, 1.0, 1.17, .2505, .253, PLASTIC, 0, {'+z': sub('s_utility', .05, .67, .47, .95, 0) if i else sub('p_live', 0, .1, 1, .9, 0)}, seed=WH_)], .4, 'box', mass=17); A.put(f'door{i}')
    return A

def bus_stop():
    A = Asset('bus_stop'); A.proto('base', 'prop', 'concrete', [cyl((0, 0, 0), (0, .16, 0), .3, 16, CON, bev=.02)], 1.5, 'box', 4); A.put('base')
    p = [tube([(0, .16, -.02), (0, 2.75, -.02)], .03, 8, GALV), box(-.24, .24, .95, 1.75, 0, .05, PAINT, .008, {'+z': sub('p_timetable', 0, 0, 1, .84, .0)}, seed=WH_), box(-.26, .26, .93, 1.77, -.012, 0, GALV, .004)]
    for q in p: q.body = True
    A.proto('post', 'prop', 'steel', p, .8, 'box', mass=19); A.put('post'); r = .28
    A.proto('disc', 'sign', 'steel', [cyl((0, 2.42, -.0), (0, 2.42, .03), r, 24, PAINT, seed=WH_), disc(0, 2.42, .031, r, S('s_busstop', .25), 24), disc(0, 2.42, .031, r, S('s_busstop', .25), 24).xf(rot('y', 180), (0, 0, .03))], .3, 'box', mass=5); A.put('disc')
    A.proto('bench', 'prop', 'plastic', [box(.6 + i * .52, 1.08 + i * .52, .4, .44, -.2, .2, PLASTIC, .015, seed=sd(4)) for i in range(3)] + [box(.6 + i * .52, 1.08 + i * .52, .46, .8, -.24, -.2, PLASTIC, .015, seed=sd(4)).xf(t=(0, 0, 0)) for i in range(3)] + [box(.55, 2.18, .34, .4, -.03, .03, PAINT, .006, seed=DG)] + [box(x, x + .05, 0, .34, z, z + .05, PAINT, 0, seed=DG) for x in (.75, 1.95) for z in (-.2, .15)] + [box(x, x + .05, .3, .34, -.2, .2, PAINT, 0, seed=DG) for x in (.75, 1.95)], .5, 'box', mass=38); A.put('bench'); return A

def road_sign():
    A = Asset('road_sign'); foot(A, 0, 0, .13); p = [tube([(0, .015, 0), (0, 3.2, 0)], .03, 8, PAINT, WH_)]
    for q in p: q.body = True
    A.proto('post', 'prop', 'steel', p, .9, 'box', mass=14); A.put('post')
    for n, y, u, v in (('no_park', 2.85, 0, 0), ('limit', 2.2, .5, 0)): A.proto(n, 'sign', 'steel', [cyl((0, y, .035), (0, y, .045), .3, 20, GALV), disc(0, y, .0455, .3, sub('s_roadsigns', u + .012, v + .012, u + .488, v + .488, .0), 20), box(-.04, .04, y - .03, y + .03, -.0, .035, GALV, 0)], .3, 'box', mass=3); A.put(n)
    return A

def crates():
    """店门口的啤酒箱、酒瓶、折叠水桶"""
    A = Asset('crates'); Y, R_, B = sd(5), sd(3), sd(4)
    def crate(c, bt):
        w, d, h = .22, .175, .30; k = [box(-w, w, 0, .02, -d, d, PLASTIC, .004, seed=c)]
        for s_ in (-1, 1): k += [box(-w, w, y0, y1, s_ * d, s_ * (d - .014), PLASTIC, .004, seed=c) for y0, y1 in ((.02, .11), (.21, h))] + [box(s_ * w, s_ * (w - .014), y0, y1, -d + .014, d - .014, PLASTIC, 0, seed=c) for y0, y1 in ((.02, .13), (.20, h))] + [box(x - .012, x + .012, .11, .21, s_ * d, s_ * (d - .012), PLASTIC, 0, seed=c) for x in (-.208, -.07, .07, .208)] + [box(s_ * w, s_ * (w - .012), .13, .20, z - .012, z + .012, PLASTIC, 0, seed=c) for z in (-.15, .15)]
        for i in range(5):
            for j in range(4):
                if (i * 7 + j * 3 + bt) % 5 < bt: x, z = -.17 + i * .085, -.128 + j * .085; k.append(lathe([(.031, .022), (.031, .18), (.013, .235), (.013, .285), (0, .287)], (x, 0, z), n=5, lay=PLASTIC, seed=sd(6 if (i + j) % 2 else 2)))
        return k
    A.proto('crate_y', 'prop', 'plastic', crate(Y, 4), .3, 'box', mass=11); A.proto('crate_r', 'prop', 'plastic', crate(R_, 2), .3, 'box', mass=6)
    for n, x, y, z, yw in (('crate_y', -.25, 0, 0, 4), ('crate_y', -.24, .302, .01, -3), ('crate_r', -.26, .604, 0, 6), ('crate_r', .26, 0, .02, 92), ('crate_y', .25, .302, .01, 88)): A.put(n, (x, y, z), yw)
    keg = lathe([(0, .02), (.17, .02), (.175, .05), (.19, .07), (.19, .12), (.175, .14), (.175, .34), (.19, .36), (.19, .41), (.175, .43), (.17, .5), (.14, .5), (.13, .46), (.03, .47), (.03, .5), (0, .5)], n=16, lay=GALV); A.proto('keg', 'prop', 'steel', [keg], .8, 'hull', mass=14); A.put('keg', (.72, 0, -.02)); A.put('keg', (.70, .485, .0), 30)
    A.proto('bucket', 'prop', 'plastic', [lathe([(0, .01), (.10, .0), (.14, .26), (.15, .265), (.15, .28), (.135, .28), (.098, .02), (0, .02)], n=16, lay=PLASTIC, seed=B), tube([(-.145, .27, 0), (-.1, .14, .1), (.1, .14, .1), (.145, .27, 0)], .003, 3, GALV), tube([(.05, .02, 0), (-.12, 1.15, -.06)], .011, 6, WOOD, sd(1))], .2, 'hull', mass=1.6); A.put('bucket', (-.72, 0, .12), 20); return A

def pots():
    """店门口一排小盆栽"""
    A = Asset('pots'); r = np.random.default_rng(8)
    def pot(R_, H_, c, leaf, kind):
        k = [lathe([(0, .0), (R_ * .72, 0), (R_, H_), (R_ * 1.06, H_), (R_ * 1.06, H_ + .02), (R_ * .9, H_ + .02), (R_ * .86, H_ - .02), (0, H_ - .02)], n=14, lay=PLASTIC, seed=c)]; k.append(lathe([(R_ * .86, H_ - .015), (0, H_ - .008)], n=10, lay=SOIL)); L_ = []
        for i in range(300 if kind else 150):
            a = r.uniform(0, 2 * math.pi); 
            if kind == 1: h = H_ + r.uniform(.05, .75); q = R_ * (.4 + 1.3 * math.sin(min(1, (h - H_) / .75) * math.pi * .85)) * r.uniform(.4, 1); sz = .05 * r.uniform(.7, 1.15)
            else: h = H_ + r.uniform(0, .22); q = R_ * 1.25 * r.uniform(.1, 1); sz = .032
            p = np.array([q * math.cos(a), h, q * math.sin(a)]); n = unit([math.cos(a), .7, math.sin(a)]); u, v, _ = frame_of(unit(n + r.normal(size=3) * .5)); w = card([p - u * sz, p - v * sz * .33, p + u * sz, p + v * sz * .33], FABRIC, [[0, 0], [.05, 0], [.05, .05], [0, .05]], seed=sd(leaf if kind or i % 5 else 2, r.random()), both=True)
            for f in w.f: f.A[:, 3:6] = n; f.tag = 'dry'
            L_.append(w)
        if kind == 1: L_ += [tube([(0, H_, 0), (.02, H_ + .3, .01), (-.02, H_ + .62, 0)], .012, 5, WOOD, sd(4))]
        return k + L_
    A.proto('pot_a', 'prop', 'plastic', pot(.15, .26, sd(7), 1, 1), .15, 'hull', mass=9); A.proto('pot_b', 'prop', 'plastic', pot(.13, .16, sd(2), 1, 0), .15, 'hull', mass=4); A.proto('pot_c', 'prop', 'plastic', pot(.19, .34, sd(3), 1, 1), .15, 'hull', mass=14)
    for n, x, z, yw in (('pot_c', -.62, 0, 0), ('pot_b', -.24, .06, 40), ('pot_a', .1, -.02, 100), ('pot_b', .42, .05, 200), ('pot_a', .76, .0, 250)): A.put(n, (x, 0, z), yw)
    return A

def nobori():
    """布旗：注水底座加旗杆"""
    A = Asset('nobori'); A.proto('base', 'prop', 'plastic', [cyl((0, 0, 0), (0, .11, 0), .19, 16, PLASTIC, seed=sd(0), bev=.02), cyl((0, .11, 0), (0, .2, 0), .035, 8, PLASTIC, seed=sd(0))], .4, 'box', mass=13); A.put('base'); P = [tube([(0, .12, 0), (0, 2.45, 0)], .013, 6, PLASTIC, sd(0)), tube([(0, 2.38, 0), (.56, 2.38, 0)], .008, 5, PLASTIC, sd(0))]
    n = 8
    for s_ in (0,):
        a = ATLAS['v_ramen']; ys_ = np.linspace(.5, 2.36, n + 1); xs_ = np.linspace(.02, .54, 4); g = lambda x, y: .035 * math.sin(y * 4.2 + x * 5) * (x / .54); fs = []
        for i in range(n):
            for j in range(3):
                q = [(xs_[j], ys_[i]), (xs_[j + 1], ys_[i]), (xs_[j + 1], ys_[i + 1]), (xs_[j], ys_[i + 1])]; N = []
                for x, y in q: e = .01; N.append(unit([-(g(x + e, y) - g(x - e, y)) / (2 * e), -(g(x, y + e) - g(x, y - e)) / (2 * e), 1]))
                U = [[a[0] + (a[2] - a[0]) * (x - .02) / .52, a[3] - (a[3] - a[1]) * (y - .5) / 1.86] for x, y in q]; F = mk([(x, y, g(x, y)) for x, y in q], np.array(N), U, .05); fs.append(Face(F, SIGN, .5)); B = F[::-1].copy(); B[:, 3:6] *= -1; fs.append(Face(B, SIGN, .5))
        cl = Comp(fs, False)
    A.proto('flag', 'prop', 'fabric', P + [cl], .1, 'box', mass=1.1); A.put('flag'); return A

def postbox():
    """虚构邮筒：红色立式双投口"""
    A = Asset('postbox'); rd = sd(3); A.proto('foot', 'prop', 'concrete', [box(-.24, .24, -.25, .06, -.2, .2, CON, .012)], 3., 'box', 3); A.put('foot', anchored=True)
    b = [box(-.1, .1, .06, .62, -.09, .09, PAINT, .012, seed=rd), box(-.3, .3, .62, 1.32, -.23, .23, PAINT, .03, seed=rd), box(-.32, .32, 1.32, 1.37, -.25, .25, PAINT, .012, seed=rd), box(-.24, -.02, 1.14, 1.19, .228, .24, RUBBER, 0), box(.02, .24, 1.14, 1.19, .228, .24, RUBBER, 0), box(-.25, -.01, 1.19, 1.215, .23, .27, PAINT, .004, seed=rd), box(.01, .25, 1.19, 1.215, .23, .27, PAINT, .004, seed=rd), box(-.22, .22, .72, 1.02, .23, .238, PAINT, .004, seed=rd), box(-.16, .16, .80, .96, .238, .241, PLASTIC, 0, {'+z': sub('p_timetable', .02, .13, .98, .42, 0)}, seed=WH_), cyl((.18, .87, .238), (.18, .87, .25), .016, 8, GALV)]
    A.proto('body', 'prop', 'steel', b, 1., 'box', mass=58); A.put('body'); return A

def recycle_bin():
    """贩卖机旁的瓶罐回收箱"""
    A = Asset('recycle_bin'); g = [box(-.29, .29, .02, 1.05, -.27, .27, PLASTIC, .03, {'+z': PLASTIC}, seed=sd(4)), box(-.30, .30, 1.05, 1.1, -.28, .28, PLASTIC, .015, seed=sd(1)), box(-.24, .24, .16, .98, .272, .275, PLASTIC, 0, {'+z': sub('p_recycle', 0, 0, 1, .96, 0)}, seed=WH_)]
    g += [lathe([(.075, 0), (.082, .012), (.068, .016), (.066, .0)], (x, .72, .276), 'z', 14, PLASTIC, sd(1)) for x in (-.115, .115)] + [box(x - .03, x + .03, 0, .02, z - .03, z + .03, RUBBER, 0) for x in (-.24, .24) for z in (-.22, .22)]
    A.proto('bin', 'prop', 'plastic', g, .3, 'box', mass=12); A.put('bin')
    can = [lathe([(0, 0), (.028, 0), (.033, .008), (.033, .108), (.026, .12), (0, .118)], n=10, lay=PAINT, seed=sd(3))]; A.proto('can', 'prop', 'steel', can, .05, 'hull', mass=.05); A.put('can', (.1, 1.1, .05)); A.put('can', (-.38, .033, .2), R=rot('z', 90) @ rot('x', 25)); A.put('can', (-.12, 1.1, -.08)); return A

def bollard():
    A = Asset('bollard'); foot(A, 0, 0, .1, d=.35); P = lathe([(.0, .015), (.057, .015), (.057, .60), (.0575, .60, PLASTIC, 0, WH_), (.0575, .68, PLASTIC, 0, WH_), (.057, .68), (.057, .80), (.045, .84), (0, .85)], n=14, lay=PAINT, seed=GP); P.body = True; A.proto('post', 'prop', 'steel', [P], 1.6, 'box', mass=11); A.put('post'); return A

def scooter():
    """配送小摩托，后座带箱"""
    A = Asset('scooter'); c, dk = sd(3), sd(2); R_ = .215; wb = .62
    def whl(): 
        t = [lathe([(R_ - .07, -.035), (R_ - .02, -.045), (R_, -.02), (R_, .02), (R_ - .02, .045), (R_ - .07, .035)], (0, R_, 0), 'x', 18, RUBBER), lathe([(0, .03), (.05, .03), (.06, .012), (R_ - .085, .016), (R_ - .07, .035)][::-1], (0, R_, 0), 'x', 14, GALV), lathe([(R_ - .07, -.035), (R_ - .085, -.016), (.06, -.012), (.05, -.03), (0, -.03)], (0, R_, 0), 'x', 14, GALV)]
        for q in t: q.body = True
        return t
    A.proto('wheel', 'prop', 'plastic', whl(), .5, 'box', mass=5)
    T = lambda pts, r, lay=PAINT, s_=sd(5), n=7: tube(pts, r, n, lay, s_)
    f = [box(-.15, .15, .24, .30, -.18, .28, PLASTIC, .015, seed=dk), prism([(.26, .27), (.36, .30), (.44, .80), (.40, .98), (.34, .98)], 'x', -.17, .17, PAINT, seed=c, bev=.02), prism([(-.70, .42), (-.18, .30), (-.10, .66), (-.62, .74), (-.78, .62)], 'x', -.15, .15, PAINT, seed=c, bev=.025), box(-.14, .14, .70, .80, -.62, -.08, FABRIC, .035, seed=sd(5)),
         prism([(.40, .42), (.62, .46), (.80, .40), (.74, .50), (.60, .54), (.42, .50)], 'x', -.07, .07, PAINT, seed=c, bev=.012)]
    f += [T([(s_ * .075, R_, wb), (s_ * .075, .55, wb - .14), (0, .72, wb - .2)], .017, GALV, .5) for s_ in (-1, 1)] + [T([(0, .70, wb - .2), (0, 1.02, wb - .30)], .02), T([(-.32, 1.04, .22), (-.18, 1.06, .30), (.18, 1.06, .30), (.32, 1.04, .22)], .012, GALV, .5)] + [T([(s_ * .32, 1.04, .22), (s_ * .24, 1.05, .265)], .018, RUBBER, .5) for s_ in (-1, 1)]
    f += [box(-.12, .12, .92, 1.08, .32, .42, PAINT, .03, seed=c), lathe([(.07, 0), (.06, .02), (0, .03)], (0, 1.0, .42), 'z', 14, BLANK, .5, .0), box(-.05, .05, .60, .68, -.80, -.77, PLASTIC, .01, seed=sd(3)), box(-.085, .085, .36, .48, -.83, -.82, PLASTIC, 0, {'-z': sub('h_plates', .256, .02, .494, .48, .05)}, seed=WH_)] + [T([(s_ * .2, 1.06, .29), (s_ * .24, 1.24, .27)], .006, RUBBER, .5, 4) for s_ in (-1, 1)] + [box(s_ * .24 - .06, s_ * .24 + .06, 1.22, 1.31, .26, .28, PLASTIC, .012, {'-z': GALV}, seed=dk) for s_ in (-1, 1)]
    f += [box(-.12, .10, .16, .34, -.72, -.28, PAINT, .03, seed=sd(5)), T([(.13, .20, -.45), (.14, .22, -.75), (.14, .28, -.95)], [.028, .04, .036], GALV, .5), T([(-.1, .22, -.30), (-.18, .01, -.36)], .011)]
    for q in f: q.body = True
    A.proto('frame', 'prop', 'steel', f, .7, 'hull', mass=74); A.proto('box', 'prop', 'plastic', [box(-.21, .21, .80, 1.2, -1.02, -.60, PLASTIC, .03, {'-z': PLASTIC}, seed=WH_), box(-.215, .215, 1.2, 1.235, -1.03, -.59, PLASTIC, .012, seed=sd(3))] + [box(s_ * .2101, s_ * .2115, .88, 1.10, -.98, -.64, PLASTIC, 0, {'+x': sub('h_noren', .35, 0, 1, 1, 0), '-x': sub('h_noren', .35, 0, 1, 1, 0)}, seed=WH_) for s_ in (-1, 1)], .3, 'box', mass=6)
    A.put('frame'); A.put('box'); A.put('wheel', (0, 0, wb)); A.put('wheel', (0, 0, -.56)); return A

if __name__ == '__main__':
    for A in (lamp(), signal('signal', 1), signal('signal_l', -1), guardrail(), utility_pole(), vending(), vending('vending_b', sd(0), 'p_vend_b', 9), trash(), bicycle(), cone(), planter(), stand_sign(), phone_booth(), dist_box(), bus_stop(), road_sign(), crates(), pots(), nobori(), postbox(), recycle_bin(), bollard(), scooter()): A.finish(3)
