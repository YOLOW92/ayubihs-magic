"""高架铁路一段（长 16 米，沿 Z 首尾相接）和一节通勤电车（长 19.7 米，原点在轨面，沿 Z）。"""
from bld import *
from big import *

def rail_segment():
    A = Asset('rail_segment'); D = 6.6; ST = .3; CX = 3.1; CB = .9; PZ = (-4, 4); TX = 1.9
    A.proto('footing', 'prop', 'concrete', [box(-.75, .75, -.5, .05, -.75, .75, CON, .03)], 6., 'box', 5)
    H = D - ST - .85; b = CB / 2 - .08; pts = [(x, z) for x in (-b, 0, b) for z in (-b, 0, b) if x or z]
    from street import tiger
    q = sub('s_signal', .53, .78, .97, .97, 0).rect; tg = []
    for s_, ax in ((1, 'z'), (-1, 'z'), (1, 'x'), (-1, 'x')):
        for i in range(2):
            u0, u1 = -CB / 2 + i * CB / 2 + .02, -CB / 2 + (i + 1) * CB / 2 - .0 - (.02 if i else 0); z = CB / 2 + .004
            for j in range(2): c = card([(u0, .75 + j * .4, z), (u1, .75 + j * .4, z), (u1, 1.15 + j * .4, z), (u0, 1.15 + j * .4, z)], S(None, 0., SIGN, q)); tg.append(c.xf(rot('y', {(1, 'z'): 0, (-1, 'z'): 180, (1, 'x'): 90, (-1, 'x'): -90}[(s_, ax)])))
    A.proto('pier', 'column', 'concrete', [box(-CB / 2, CB / 2, .05, H, -CB / 2, CB / 2, CON, .05, {'+y': BROKEN, '-y': BROKEN}).split('y', [.4, 1.6, 3.2, H - .7])] + tg, 4.5, 'box', 7, [((x, .08, z), (x, H - .02, z)) for x, z in pts], [((x, H - .02, z), (x, H + .4, z)) for x, z in pts[::2]], bar_r=.016, amp=.09)
    A.proto('cross', 'beam', 'concrete', [box(-4.5, 4.5, H, H + .85, -CB / 2, CB / 2, CON, .04, {'+y': ROUGH}).split('x', [-3.6, -2.5, 0, 2.5, 3.6])], 4., 'box', 8, [((-4.45, y, z), (4.45, y, z)) for y in (H + .1, H + .75) for z in (-.3, 0, .3)], bar_r=.016, amp=.09)
    lb = lambda l: [box(-.3, .3, H + .15, H + .85, -l / 2, l / 2, CON, .03, {'+y': ROUGH, '+z': BROKEN, '-z': BROKEN}).split('z', grid3(-l / 2, l / 2, .7, False))]; br = lambda l: [((x, y, -l / 2 + .02), (x, y, l / 2 - .02)) for x in (-.2, .2) for y in (H + .25, H + .75)]; sb = lambda l: [((x, y, s_ * (l / 2 - .02)), (x, y, s_ * (l / 2 + .3))) for s_ in (-1, 1) for x, y in ((-.2, H + .25), (.2, H + .75))]
    A.proto('girder', 'beam', 'concrete', lb(7.1), 3.6, 'box', 7, br(7.1), sb(7.1), bar_r=.014, amp=.08); A.proto('girder_h', 'beam', 'concrete', lb(3.55), 3.6, 'box', 4, br(3.55), sb(3.55), bar_r=.014, amp=.08)
    SW = 3.2; m = D - ST * .55
    A.proto('deck', 'slab', 'concrete', [box(-SW / 2, SW / 2, D - ST, D, -2, 2, CON, .012, {'+x': BROKEN, '-x': BROKEN, '+z': BROKEN, '-z': BROKEN}, flat='+x -x +z -z').split('z', [-1.4, 1.4]).split('x', [0])], 2.6, 'box', 8, [((x, m, -1.97), (x, m, 1.97)) for x in np.linspace(-1.4, 1.4, 7)] + [((-1.57, m, z), (1.57, m, z)) for z in np.linspace(-1.8, 1.8, 8)], [((x, m, s_ * 1.97), (x, m, s_ * 2.12)) for x in (-1., 1.) for s_ in (-1, 1)], amp=.06, bar_r=.01)
    pp = [box(4.62, 4.8, D, D + 1.1, -2, 2, CON, .015, {'+z': BROKEN, '-z': BROKEN}, flat='+z -z', o=(0, D + 1.1, 0)).split('z', [-1.6, 0, 1.6]).split('y', [D + .8]), box(4.60, 4.83, D + 1.1, D + 1.16, -2, 2, CON, .012, flat='+z -z')] + [tube([(4.71, D + 1.62, -2), (4.71, D + 1.62, 2)], .024, 5, GALV), tube([(4.71, D + 1.4, -2), (4.71, D + 1.4, 2)], .016, 4, GALV)] + [box(4.69, 4.73, D + 1.16, D + 1.62, z - .02, z + .02, GALV, 0) for z in (-1.5, -.5, .5, 1.5)] + [box(4.8, 4.86, D + .12, D + .2, -2, 2, PAINT, 0, seed=sd(7)), box(4.8, 4.86, D + .24, D + .32, -2, 2, PAINT, 0, seed=sd(7))]
    for f in pp[0].f:
        if f.tag == '+x':
            for v in f.A: v[9] += .45 * max(0, (v[1] - D) / 1.1)
    A.proto('parapet', 'wall', 'concrete', pp, 1.4, 'box', 6, [((4.71, y, -1.95), (4.71, y, 1.95)) for y in (D + .2, D + .6, D + .95)] + [((4.71, D + .05, z), (4.71, D + 1.05, z)) for z in np.linspace(-1.7, 1.7, 7)], bar_r=.007)
    yr = D + .42; bal = prism([(-1.45, D), (1.45, D), (1.05, D + .3), (-1.05, D + .3)], 'z', -2, 2, BROKEN, seed=.9); tk = [bal]
    for i in range(6): z = -2 + 4 / 6 * (i + .5); tk.append(prism([(-1.0, D + .24), (1.0, D + .24), (.98, D + .36), (-.98, D + .36)], 'z', z - .12, z + .12, CON, .3))
    for s_ in (-1, 1):
        x = s_ * .565; R = [(-.065, 0), (.065, 0), (.02, .03), (.012, .1), (.034, .118), (.034, .15), (-.034, .15), (-.034, .118), (-.012, .1), (-.02, .03)]; y = D + .36
        tk += [box(x - .065, x + .065, y, y + .02, -2, 2, RUST, 0, flat='+z -z'), box(x - .01, x + .01, y + .02, y + .11, -2, 2, RUST, 0), box(x - .034, x + .034, y + .11, y + .15, -2, 2, RUST, .006, {'+y': GALV}, flat='+z -z')]
    A.proto('track', 'prop', 'concrete', tk, 1.8, 'box', 5, amp=.03, mass=5200); A.extra['railY'] = round(D + .51, 3); A.extra['trackX'] = TX; yr = D + .51
    ms = [box(4.36, 4.56, D, D + .1, -.2, .2, GALV, .006), box(4.38, 4.54, D + .1, 12.6, -.08, .08, GALV, .006), box(4.36, 4.56, D + .1, D + .5, -.012, .012, GALV, 0)]; A.proto('mast', 'prop', 'steel', ms, 1.6, 'box', 0, mass=310)
    tr = [tube([(-4.4, 12.25, z), (4.4, 12.25, z)], .035, 5, GALV) for z in (-.15, .15)] + [tube([(-4.4, 11.75, 0), (4.4, 11.75, 0)], .035, 5, GALV)]
    for q_ in tr: q_.body = True
    for i in range(11): x = -4.2 + i * .8; tr += [tube([(x, 11.75, 0), (x + .4, 12.25, s_ * .15), (x + .8, 11.75, 0)] if i < 10 else [(x, 11.75, 0), (x + .2, 12.25, s_ * .15)], .014, 3, GALV, ends=False) for s_ in (-1, 1)]
    A.proto('truss', 'prop', 'steel', tr, 1.2, 'box', 0, mass=240); ins = lambda p, d: Comp(lathe([(.02, 0), (.055, .03), (.03, .06), (.055, .09), (.03, .12), (.055, .15), (.02, .18)], p, d, 8, PLASTIC, sd(7)).f, False, False)
    cw = yr + 5.0; hg = []
    for s_ in (-1, 1): x = s_ * TX; hg += [tube([(x, 11.75, 0), (x, cw + .95, 0)], .02, 5, GALV), ins((x, cw + 1.02, 0), (0, 1, 0)), tube([(x, cw + .95, 0), (x + s_ * .9, cw + .35, 0), (x, cw + .08, 0)], .016, 5, GALV), tube([(x + s_ * .9, cw + .35, 0), (s_ * 4.38, cw + .5, 0)], .016, 5, GALV), ins((s_ * 4.2, cw + .49, 0), (-s_, 0, 0))]
    for q_ in hg: q_.body = True
    A.proto('hanger', 'prop', 'steel', hg, .7, 'box', 0, mass=55)
    zz = np.linspace(-8, 8, 9); ws = []
    for s_ in (-1, 1): x = s_ * TX; sag = lambda z: cw + .95 - .35 * (1 - (abs(z + 4) % 16 / 8 - 1) ** 2 if False else math.sin(math.pi * ((z + 4) % 16) / 16)); ws += [tube([(x, cw, -8), (x, cw, 8)], .008, 4, GALV), tube([(x, sag(z), z) for z in zz], .009, 4, GALV)] + [tube([(x, cw, z), (x, sag(z), z)], .004, 3, GALV, ends=False) for z in zz[:-1]]
    for q_ in ws: q_.body = True
    A.proto('wires', 'prop', 'steel', ws, .15, 'none', 0, mass=38)
    A.proto('drain', 'prop', 'plastic', [q_.xf(t=(0, .1, 0)) for q_ in pipe(H - .1, .07, sd(7))], .2, 'box', 0, mass=11)
    A.proto('limit', 'sign', 'steel', [box(-1.1, 1.1, 0, .46, 0, .03, PAINT, .006, {'+z': sub('h_street', .5, .5, 1, 1, .15)}, seed=sd(2))], .4, 'box', 0, mass=22); A.proto('tubelight', 'prop', 'plastic', [box(-.09, .09, 0, .08, -.62, .62, PAINT, .01, seed=sd(0)), box(-.05, .05, -.035, 0, -.58, .58, BLANK, .012, em=1.)], .2, 'box', 0, mass=4)
    0 and A.proto('fence', 'prop', 'steel', [box(-4.45, 4.45, y, y + .04, -.02, .02, PAINT, 0, seed=sd(7)) for y in (.2, 1.7)] + [box(x - .015, x + .015, .1, 1.75, -.015, .015, PAINT, 0, seed=sd(7)) for x in np.linspace(-4.4, 4.4, 30)], .5, 'box', 0, mass=70)
    for z in PZ:
        for x in (-CX, CX): A.put('footing', (x, 0, z), anchored=True); A.put('pier', (x, 0, z))
        A.put('cross', (0, 0, z), 0, 1)
    for x in (-CX, CX): A.put('girder', (x, 0, 0), 0, 1); A.put('girder_h', (x, 0, -6.225), 0, 1); A.put('girder_h', (x, 0, 6.225), 0, 1)
    for z in (-6, -2, 2, 6):
        for x in (-3.2, 0, 3.2): A.put('deck', (x, 0, z), 0, 1)
        A.put('parapet', (0, 0, z), 0, 1); A.put('parapet', (0, 0, z), 180, 1)
        for x in (-TX, TX): A.put('track', (x, 0, z), 0, 1)
    for yw in (0, 180): A.put('mast', (0, 0, 4 if yw else -4) if False else (0, 0, -4), yw, 1) if yw == 0 else A.put('mast', (0, 0, -4), 180, 1)
    A.put('truss', (0, 0, -4), 0, 1); A.put('hanger', (0, 0, -4), 0, 1); A.put('wires', (0, 0, 0), 0, 1)
    A.put('drain', (CX + CB / 2, 0, 4), 90); A.put('drain', (-CX - CB / 2, 0, -4), -90); A.put('limit', (4.5, H + .2, -4), 90, 1); A.put('limit', (-4.5, H + .2, 4), -90, 1)
    for x, z in ((-1.4, 0), (1.4, 0)): A.put('tubelight', (x, D - ST - .08, z), 0, 1)
    A.size = [9.72, 12.7, 16.0]; A.lights = [dict(pos=[0, D - .6, 0], color=[.9, 1, .95], intensity=45, range=11)]; return A

def train_car():
    """四截车体，切口是撕开的锯齿；车门、窗各自是一件。+Z 端亮头灯，-Z 端亮尾灯"""
    A = Asset('train_car'); A.dirt = .55; L2, W2, y0, H, fl = 9.85, 1.40, .98, 3.60, 1.13; teal, org, SV = sd(6), sd(5), sd(2); ic = .06; rg = np.random.default_rng(21); GR = sd(1)
    src = shell2(rbox(-W2, W2, y0, H, -L2, L2, .2, CAR), ang=42); trim_ = []; DZ = [-7.4, -2.47, 2.47, 7.4]; WN = [(.12, 1.62, 'w'), (3.30, 4.80, 'w'), (5.05, 6.55, 'w'), (8.22, 9.36, 'c')]; WN = WN + [(-b, -a, k) for a, b, k in WN]; G = {}; dv = [0, 0]
    for s_, pk in ((1, right), (-1, left)):
        for u, v, k in WN:
            src, a, g_ = cutw(src, [(u, 1.92), (v, 1.92), (v, 2.86), (u, 2.86)], 'side', pk, .09, .03, ic); trim_ += a
            if s_ > 0 and u in (.12, 8.22): G['g_' + k] = [c.xf(t=(0, 0, -(u + v) / 2)) for c in g_]
        for dc in DZ:
            i_, src, f1, f2 = carve(src, rpoly([(dc - .66, fl), (dc + .66, fl), (dc + .66, 3.02), (dc - .66, 3.02)], .05), 'side', pk, .012, ic); trim_ += [soup(f2, PLASTIC, BLK), box(s_ * (W2 - .01), s_ * (W2 + .03), fl - .05, fl - .01, dc - .7, dc + .7, CAR, .004, seed=SV), box(s_ * (W2 - .005), s_ * (W2 + .014), 3.07, 3.12, dc - .06, dc + .06, PLASTIC, .004, seed=sd(5), em=.05), box(s_ * (W2 - ic - .012), s_ * (W2 - ic - .002), 3.04, 3.22, dc - .50, dc + .50, PLASTIC, .003, {'-x' if s_ > 0 else '+x': sub('h_led', 0, .5, .5, 1, .8)}, seed=BLK)]
            if s_ > 0 and dc == 2.47:  # 门板往里缩 3 厘米，内外两面都有
                o_ = i_; D = []; pn = []
                for u, v in ((dc - .56, dc - .07), (dc + .07, dc + .56)): o_, a, g_ = cutw(o_, [(u, 1.88), (v, 1.88), (v, 2.84), (u, 2.84)], 'side', pk, .06, .025, .03); D += a; pn += g_
                D += [soup(o_, CAR, SV), lining(o_, .03, CAR, SV), soup(f1, PLASTIC, BLK), box(W2 - .034, W2 + .004, fl + .01, 3.0, dc - .010, dc + .010, RUBBER, 0)] + [box(W2 - .012, W2 + .004, 1.62 - .0, 1.70, dc + q - .22, dc + q + .22, CAR, 0, seed=org) for q in (-.33, .33)] + [box(W2 - .0385, W2 - .037, 1.95, 2.10, dc + q - .06, dc + q + .06, PLASTIC, 0, {'-x': sub('s_signal', .53, .78, .97, .97, 0)}, seed=WH) for q in (-.16, .16)]
                A.proto('door', 'prop', 'car', [c.xf(t=(-.032, 0, -dc)) for c in D], .8, 'box', 2, mass=95, bend=26); A.proto('g_door', 'glass', 'glass', [c.xf(t=(-.032, 0, -dc)) for c in pn], .1, 'none')
    for sg, pk, e in ((1, fr_, 'f'), (-1, rr_, 'b')):  # 车头三块窗，中间是贯通门；整片做成黑面罩
        gg = []
        for pts, r in (([(-1.18, 1.95), (-.50, 1.95), (-.50, 2.85), (-1.18, 2.85)], .09), ([(.50, 1.95), (1.18, 1.95), (1.18, 2.85), (.50, 2.85)], .09), ([(-.26, 1.95), (.26, 1.95), (.26, 2.85), (-.26, 2.85)], .06)): src, a, g_ = cutw(src, pts, 'front', pk, r, .03, ic); trim_ += a; gg += g_
        G['g_end' + e] = gg; i_, src, f1, f2 = carve(src, rpoly([(-.42, 1.02), (.42, 1.02), (.42, 3.0), (-.42, 3.0)], .05), 'front', pk, .012, .03); src += i_; trim_.append(soup(f1 + f2, RUBBER)); z = sg * L2; F = [box(-1.22, 1.22, 2.93, 3.23, L2 - .03, L2 + .012, CAR, .02, seed=sd(1)), box(-.98, .30, 2.965, 3.195, L2 + .010, L2 + .016, PLASTIC, 0, {'+z': sub('h_led', 0, .5, .5, 1, 1.)}, seed=BLK), box(.42, 1.10, 2.965, 3.195, L2 + .010, L2 + .016, PLASTIC, 0, {'+z': sub('h_led', .0, .0, .165, .5, .9)}, seed=BLK)]
        for s_ in (-1, 1):
            F += [box(s_ * .92 - .20, s_ * .92 + .20, 1.27, 1.49, L2 - .03, L2 + .012, PLASTIC, .025, seed=BLK)] + [k for i, q in enumerate((.82, 1.01)) for k in (lathe([(.076, .010), (.080, .024), (.070, .028), (.060, .008), (.030, .002)], (s_ * q, 1.38, L2), 'z', 16, CAR, SV).detail(), (lathe([(.040, .006), (.036, .018), (0, .024)], (s_ * q, 1.38, L2), 'z', 12, BLANK, .5, 1. if sg > 0 else .02) if i == 0 else lathe([(.058, .010), (.054, .024), (0, .028)], (s_ * q, 1.38, L2), 'z', 12, PLASTIC, sd(3), .95 if sg < 0 else .03)).detail())]
            F += [tube([(s_ * 1.28, 1.2, L2 + .0), (s_ * 1.28, 1.2, L2 + .06), (s_ * 1.28, 2.6, L2 + .06), (s_ * 1.28, 2.6, L2)], .013, 5, CAR, SV), tube([(s_ * .55, 1.02, L2 - .01), (s_ * .55, 1.02, L2 + .07), (s_ * 1.1, 1.02, L2 + .07), (s_ * 1.1, 1.02, L2 - .01)], .014, 5, PAINT, sd(2)), tube([(s_ * .62, 1.88, L2 + .02), (s_ * .84, 2.20, L2 + .03), (s_ * .84, 2.62, L2 + .025)], [.010, .008, .005], 4, PLASTIC, BLK)]
        F += [box(-.16, .16, .70, .94, L2 - 1.1, L2 + .14, PAINT, .02, seed=sd(5)), box(-.11, .11, .72, .92, L2 + .14, L2 + .24, RUST, .03), box(-1.05, 1.05, .52, .74, L2 - .12, L2 - .04, PAINT, .02, seed=sd(5)), tube([(.38, .90, L2 - .02), (.42, .62, L2 + .10), (.52, .55, L2 + .02)], .022, 6, RUBBER), tube([(-.38, .90, L2 - .02), (-.42, .62, L2 + .10), (-.52, .55, L2 + .02)], .022, 6, RUBBER)]
        trim_ += [c.xf(rot('y', 0 if sg > 0 else 180)) for c in F]
    inn = flip([inset(a, ic) for a in src if a[:, 1].mean() > fl - .05]); zq = np.linspace(-L2 + ic, L2 - ic, 17); W_ = W2 - ic
    fc = [mk(np.array([(-W_, fl, b), (W_, fl, b), (W_, fl, a), (-W_, fl, a)])) for a, b in zip(zq[:-1], zq[1:])]; fb = [mk(np.array([(-W2 + .03, fl - .14, a), (W2 - .03, fl - .14, a), (W2 - .03, fl - .14, b), (-W2 + .03, fl - .14, b)])) for a, b in zip(zq[:-1], zq[1:])]
    for A_ in fc + fb: uvbox(A_, A_[0, 3:6], np.zeros(3))
    J = [jag(rg, z, W2, y0, H, .10) for z in (-4.925, 0, 4.925)]; NM = ('seg_b', 'seg_mb', 'seg_ma', 'seg_a'); B = {k: [] for k in NM}; at = lambda z: NM[0 if z < -4.925 else 1 if z < 0 else 2 if z < 4.925 else 3]
    bands = [(.0, 1.32, SV), (1.32, 1.62, teal), (1.62, 1.70, org), (1.70, 2.98, SV), (2.98, 3.12, teal), (3.12, 9, SV)]; e = np.array([0, 1., 0])
    for As, lay, seed, d in ((src, None, 0, ic), (inn, PLASTIC, sd(0), 0), (fc, PLASTIC, sd(7), .13), (fb, PAINT, sd(5), 0)):
        for k, (q, fo) in zip(NM, segs(As, J, d)):
            B[k].append(soup(fo, RUST if lay is None else PAINT, sd(7)))
            if lay is not None: B[k].append(soup(q, lay, seed)); continue
            ends_ = [a for a in q if abs(newell(a[:, :3])[2]) > .8 * np.linalg.norm(newell(a[:, :3]))]; q = [a for a in q if abs(newell(a[:, :3])[2]) <= .8 * np.linalg.norm(newell(a[:, :3]))]; cl = lambda As, n, o: [y for x in As for y in (clip(x, n, o)[0],) if y is not None]; q += cl(ends_, e, 1.72) + cl(ends_, -e, -2.96); mk_ = cl(cl(ends_, -e, -1.72), e, 2.96); mk_ and B[k].append(soup(mk_, CAR, sd(1)))
            for lo, hi, c_ in bands:
                K = [y for x in q for y in (clip(x, e, hi)[0],) if y is not None]; K = [y for x in K for y in (clip(x, -e, -lo)[0],) if y is not None]; roof = [x for x in K if lo > 3 and x[:, 4].mean() > .6]; K = [x for x in K if not (lo > 3 and x[:, 4].mean() > .6)]
                if K: B[k].append(soup(K, CAR, c_))
                if roof: B[k].append(soup(roof, PAINT, sd(7)))
    for k, j, sg in (('seg_b', 0, 1), ('seg_ma', 1, -1), ('seg_a', 2, -1)): B[k] += ribs(rg, J[j], W2, H, y0, sg, .03, (1.8, 2.95))
    for c in trim_: B[at(c.pts()[:, 2].mean())].append(c)
    # 车厢里：长座椅、扶手、吊环、行李架、广告、灯带、驾驶室隔墙
    for u, v, w_ in WN:
        k = at((u + v) / 2); bb = B[k]; m = (u + v) / 2
        if w_ == 'c':
            zp = math.copysign(8.13, m); s2 = math.copysign(1, m); bb += [box(x0, x1, ya, yb, zp - .03, zp + .03, PLASTIC, .004, seed=sd(7)) for x0, x1, ya, yb in ((-W_, -.42, fl, 1.95), (.42, W_, fl, 1.95), (-W_, -1.12, 1.95, 2.8), (1.12, W_, 1.95, 2.8), (-.50, -.42, 1.95, 2.8), (.42, .50, 1.95, 2.8), (-W_, W_, 2.8, H - ic))] + [box(-.42, .42, fl, 1.9, zp - .02, zp + .02, CAR, .004, seed=SV), box(.28, .36, 1.95, 2.05, zp - .04, zp + .04, CAR, .008, seed=SV), prism([(zp + s2 * 1.55, 1.95), (zp + s2 * 1.10, 1.92), (zp + s2 * 1.0, 1.80), (zp + s2 * 1.1, fl), (zp + s2 * 1.55, fl)][::1], 'x', -1.25, -.45, PLASTIC, seed=sd(1), bev=.02), prism([(zp + s2 * 1.55, 1.95), (zp + s2 * 1.10, 1.92), (zp + s2 * 1.0, 1.80), (zp + s2 * 1.1, fl), (zp + s2 * 1.55, fl)], 'x', .45, 1.25, PLASTIC, seed=sd(1), bev=.02)]; continue
        u2, v2 = u - .10, v + .10
        for s_ in (-1, 1):
            kk = '+x' if s_ < 0 else '-x'; X = lambda a, b: (s_ * (W_ - a), s_ * (W_ - b)); n = 3
            bb += [box(*X(.46, .0), fl + .32, fl + .43, u2 + .06, v2 - .06, FABRIC, .035, seed=sd(3)), box(*X(.11, .015), fl + .44, fl + .90, u2 + .06, v2 - .06, FABRIC, .035, seed=sd(3)).xf(None), box(*X(.40, .0), fl + .06, fl + .32, u2 + .10, v2 - .10, PLASTIC, .01, seed=sd(1)), box(*X(.48, .0), fl + .28, fl + 1.02, u2 + .015, u2 + .045, PLASTIC, .012, seed=WH), box(*X(.48, .0), fl + .28, fl + 1.02, v2 - .045, v2 - .015, PLASTIC, .012, seed=WH)]
            hx = s_ * (W_ - .46); bb += [tube([(hx, fl + .3, w), (hx, 2.55, w), (s_ * (W_ - .38), 2.86, w), (s_ * (W_ - .30), H - ic, w)], .017, 7, CAR, SV, ends=False) for w in (u2 + .03, v2 - .03)] + [tube([(hx, 2.55, u2 + .03), (hx, 2.55, v2 - .03)], .015, 6, CAR, SV), tube([(s_ * (W_ - .52), 2.98, u2), (s_ * (W_ - .52), 2.98, v2)], .014, 6, CAR, SV)] + [tube([(s_ * (W_ - q), 2.90, u2 + .04), (s_ * (W_ - q), 2.90, v2 - .04)], .008, 4, CAR, SV) for q in (.06, .14, .22, .30)]
            for w in np.arange(u2 + .22, v2 - .1, .36): bb += [box(s_ * (W_ - .52) - .006, s_ * (W_ - .52) + .006, 2.78, 2.99, w - .014, w + .014, FABRIC, 0, seed=sd(5)).detail(), lathe([(.046, -.006), (.058, 0), (.046, .006)], (s_ * (W_ - .52), 2.73, w), 'z', 9, PLASTIC, WH).detail()]
            bb += [box(*X(.010, .002), 2.96, 3.18, q, q + .72, PLASTIC, 0, {kk: S(rg.choice(['h_english', 'h_dental', 'h_kissa', 'h_vintage', 'h_manga', 'h_seitai']), .12)}, seed=WH) for q in (u2 + .08, u2 + .88)]
    for a, b in ((-8.0, -5.1), (-4.7, -.2), (.2, 4.7), (5.1, 8.0)): B[at((a + b) / 2)] += [box(s_ * .52 - .08, s_ * .52 + .08, H - ic - .04, H - ic, a, b, PLASTIC, .008, {'-y': S(None, 1., BLANK, [0, 0, .16, b - a])}, seed=WH) for s_ in (-1, 1)] + [box(-.17, .17, H - ic - .03, H - ic, a, b, PLASTIC, .004, seed=sd(1))] + [box(-.22, .22, 2.96, 3.30, (a + b) / 2 - .003, (a + b) / 2 + .003, PLASTIC, 0, {'+z': sub('p_travel', 0, .05, 1, .55, .12), '-z': sub('p_movie', 0, .05, 1, .55, .12)}, seed=WH).detail()]
    ids = {}
    for k, m, cu in (('seg_mb', 5200, (0,)), ('seg_ma', 5200, (0,)), ('seg_a', 5600, (.3,)), ('seg_b', 5600, (-.3,))): A.proto(k, 'core', 'steel', B[k], 2.6, 'box', 3, mass=m, brk=crushbox((.12, .08, 1), cu, .25, .09, .32, 1.2)); ids[k] = A.put(k, floor=0)
    A.link(ids['seg_mb'], ids['seg_ma'], 240); A.link(ids['seg_ma'], ids['seg_a'], 240); A.link(ids['seg_mb'], ids['seg_b'], 240)
    for k, c in G.items(): A.proto(k, 'glass', 'glass', c, .1, 'none')
    for u, v, k in WN:
        for yw in (0, 180): A.link(ids[at((u + v) / 2)], A.put('g_' + k, (0, 0, (u + v) / 2), yw), 1.)
    A.link(ids['seg_a'], A.put('g_endf'), 1.); A.link(ids['seg_b'], A.put('g_endb'), 1.)
    for dc in DZ:
        for yw in (0, 180): i = A.put('door', (0, 0, dc), yw); A.link(ids[at(dc)], i, 12); A.link(i, A.put('g_door', (0, 0, dc), yw), 1.)
    wh = lambda z: [k for s_ in (-1, 1) for k in (lathe([(0, .0), (.14, .0), (.17, .02), (.36, .02), (.40, -.0), (.43, .0), (.43, .09), (.46, .095), (.46, .125), (.38, .125), (0, .11)][::1], (s_ * .565 - s_ * .055, .43, z), 'x' if s_ < 0 else np.array([-1., 0, 0]), 20, RUST) if False else cyl((s_ * .52, .43, z), (s_ * .625, .43, z), .43, 20, GALV, seed=.8, bev=.01), cyl((s_ * .49, .43, z), (s_ * .52, .43, z), .455, 20, RUST, cap=RUST))] + [cyl((-.5, .43, z), (.5, .43, z), .07, 8, RUST)]
    bg = wh(-1.05) + wh(1.05) + [box(s_ * .86, s_ * .98, .36, .60, -1.35, 1.35, PAINT, .03, seed=sd(5)) for s_ in (-1, 1)] + [box(-.86, .86, .46, .66, -.25, .25, PAINT, .02, seed=sd(5))] + [cyl((s_ * .92, .60, z), (s_ * .92, .86, z), .11, 10, RUBBER) for s_ in (-1, 1) for z in (-.32, .32)] + [box(s_ * .80, s_ * 1.02, .32, .54, z - .16, z + .16, PAINT, .02, seed=sd(5)) for s_ in (-1, 1) for z in (-1.05, 1.05)]
    A.proto('bogie', 'prop', 'steel', bg, 2., 'box', 2, mass=5200, bend=8)
    for k, z in (('seg_a', 6.85), ('seg_b', -6.85)): A.link(ids[k], A.put('bogie', (0, 0, z)), 90)
    A.proto('aircon', 'prop', 'steel', [box(-.85, .85, H - .01, H + .30, -1.3, 1.3, PAINT, .06, seed=sd(7))] + [box(-.6, .6, H + .30, H + .31, z, z + .06, RUBBER, 0) for z in np.arange(-1.1, 1.1, .16)] + [cyl((0, H + .30, z), (0, H + .33, z), .36, 14, GALV) for z in ()], .8, 'box', 2, mass=620, bend=16)
    for k, z in (('seg_ma', 2.6), ('seg_mb', -2.6)): A.link(ids[k], A.put('aircon', (0, 0, z)), 20)
    pt = [box(-.65, .65, H, H + .08, -.5, .5, PAINT, 0, seed=sd(5))] + [cyl((x, H + .08, z), (x, H + .22, z), .04, 8, PLASTIC, seed=sd(7)) for x in (-.5, .5) for z in (-.4, .4)] + [tube([(-.55, H + .24, z), (.55, H + .24, z)], .025, 5, GALV) for z in (-.4, .4)] + [tube([(s_ * .45, H + .24, -.4), (s_ * .3, H + .85, .75), (s_ * .35, H + 1.36, -.1)], .02, 5, GALV) for s_ in (-1, 1)] + [tube([(-.85, H + 1.24, z), (-.6, H + 1.38, z), (.6, H + 1.38, z), (.85, H + 1.24, z)], .022, 5, GALV) for z in (-.2, .0)]
    A.proto('panto', 'prop', 'steel', pt, .5, 'box', 3, mass=140, bend=40); A.link(ids['seg_a'], A.put('panto', (0, 0, 7.0)), 5)
    r = np.random.default_rng(5); ub = [box(s_ * .55, s_ * 1.28, .42 + r.uniform(0, .1), .82, z, z + w, PAINT, .025, seed=sd(int(r.choice([5, 7])))) for s_ in (-1, 1) for z, w in ((-4.6, 1.5), (-2.9, 2.2), (-.5, 1.1), (.9, 1.9), (3.1, 1.4))] + [box(-.5, .5, .55, .82, -4.4, 4.4, PAINT, 0, seed=sd(5)), tube([(.2, .7, -5.8), (.2, .7, 5.8)], .04, 6, RUST)]
    A.proto('under', 'prop', 'steel', ub, 1., 'box', 3, mass=3400, bend=10); iu = A.put('under'); A.link(ids['seg_ma'], iu, 30); A.link(ids['seg_mb'], iu, 30)
    A.light, A.cap = 1.0, .26; A.lamps = [((s_ * .52, 3.44, z), .55) for s_ in (-1, 1) for z in np.arange(-9, 9.1, 1.5)]; A.lights = [dict(pos=[0, 2.6, z], color=[1, .98, .92], intensity=16, range=6) for z in (-5, 5)] + [dict(pos=[0, 1.38, 9.95], color=[1, .95, .86], intensity=160, range=24), dict(pos=[0, 1.38, -9.95], color=[1, .08, .04], intensity=8, range=5)]; A.size = [2.8, 3.93, 19.7]; return A

if __name__ == '__main__':
    for n, f in (('rail_segment', rail_segment), ('train_car', train_car)):
        if len(sys.argv) < 2 or n in sys.argv[1:]: f().finish(6)
