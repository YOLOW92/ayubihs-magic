"""高架铁路一段（长 16 米，沿 Z 首尾相接）和一节通勤电车（长 19.7 米，原点在轨面，沿 Z）。"""
from bld import *
from vehicles import shell2, rbox, cutout, carve, soup, flip, right, left, fr_, rr_, tone, rpoly, lens
import vehicles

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
    A.proto('fence', 'prop', 'steel', [box(-4.45, 4.45, y, y + .04, -.02, .02, PAINT, 0, seed=sd(7)) for y in (.2, 1.7)] + [box(x - .015, x + .015, .1, 1.75, -.015, .015, PAINT, 0, seed=sd(7)) for x in np.linspace(-4.4, 4.4, 30)], .5, 'box', 0, mass=70)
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
    A = Asset('train_car'); A.dirt = .55; L2, W2, y0, H, fl = 9.85, 1.40, .98, 3.60, 1.13; ST_ = PANEL; g = .06; teal, org = sd(6), sd(5)
    src = shell2(rbox(-W2, W2, y0, H, -L2, L2, .2, ST_), ang=42); src = [q for q in src]; near = [q for q in src]
    dz = [1.25 + 2.5 * k for k in range(-4, 4)]; dz = [-7.4, -2.47, 2.47, 7.4]; seg = {'seg_mid': (0, 4.925), 'seg_end': (4.925, 9.86)}; out = {}
    for nm, (a_, b_) in seg.items():
        P = []
        for q in src:
            c, _ = clip(q, np.array([0, 0, 1.]), b_)
            if c is not None: c, _ = clip(c, np.array([0, 0, -1.]), -a_)
            if c is not None: P.append(c)
        B, G = [], []; dc = 2.4625 if nm == 'seg_mid' else 7.35; wins = [(.12, 1.62), (3.30, 4.80)] if nm == 'seg_mid' else [(5.05, 6.52), (8.18, 9.35)]
        for s_, pk in ((1, right), (-1, left)):
            for u, v in wins: P, a, g_, _ = cutout(P, [(u, 1.92), (v, 1.92), (v, 2.86), (u, 2.86)], 'side', pk, .09, .03); B += a; G += g_
            i_, P, f1, f2 = carve(P, rpoly([(dc - .66, fl), (dc + .66, fl), (dc + .66, 3.02), (dc - .66, 3.02)], .05), 'side', pk, .012, .06); B.append(soup(f2, RUBBER, .5)); o_ = i_
            for u, v in ((dc - .56, dc - .07), (dc + .07, dc + .56)): o_, a, g_, _ = cutout(o_, [(u, 1.88), (v, 1.88), (v, 2.84), (u, 2.84)], 'side', pk, .06, .025); B += a; G += g_
            B += [soup(o_, ST_, sd(7), 0, .035), soup(f1, RUBBER, .5, 0, .035), box(s_ * (W2 - .04), s_ * (W2 - .028), fl, 3.0, dc - .009, dc + .009, RUBBER, 0), box(s_ * (W2 - .01), s_ * (W2 + .03), fl - .05, fl - .01, dc - .7, dc + .7, GALV, 0), box(s_ * (W2 - .005), s_ * (W2 + .012), 3.06, 3.12, dc - .12, dc + .12, PLASTIC, 0, seed=sd(2))]
        if nm == 'seg_end':
            for pts, r in (([(-1.18, 1.95), (-.50, 1.95), (-.50, 2.85), (-1.18, 2.85)], .09), ([(.50, 1.95), (1.18, 1.95), (1.18, 2.85), (.50, 2.85)], .09), ([(-.26, 1.95), (.26, 1.95), (.26, 2.85), (-.26, 2.85)], .06)): P, a, g_, _ = cutout(P, pts, 'front', fr_, r, .03); B += a; G += g_
            i_, P, f1, f2 = carve(P, rpoly([(-.42, 1.02), (.42, 1.02), (.42, 3.0), (-.42, 3.0)], .05), 'front', fr_, .012, .03); B += [soup(i_ + f1 + f2, ST_, sd(6))]
            z = L2; B += [box(-1.12, -.52, 3.02, 3.26, z - .02, z + .012, PLASTIC, .01, {'+z': sub('h_led', 0, .5, .5, 1, 1.)}, seed=sd(2)), box(.52, 1.12, 3.02, 3.26, z - .02, z + .012, PLASTIC, .01, {'+z': sub('h_led', .5, .5, 1, 1, 1.)}, seed=sd(2))]
            for s_ in (-1, 1): B += lens(s_ * .92, 1.38, z - .01, .34, .17, GALV, .06, 0.) + [cyl((s_ * .85, 1.38, z + .018), (s_ * .85, 1.38, z + .028), .055, 10, PLASTIC, seed=sd(3), em=.9), cyl((s_ * .99, 1.38, z + .018), (s_ * .99, 1.38, z + .028), .055, 10, BLANK, em=.35)]
            B += [box(-.16, .16, .72, .92, z - .1, z + .16, PAINT, .02, seed=sd(5))] + [tube([(s_ * 1.28, 1.2, z + .0), (s_ * 1.28, 1.2, z + .06), (s_ * 1.28, 2.6, z + .06), (s_ * 1.28, 2.6, z)], .013, 5, GALV) for s_ in (-1, 1)]
        bands = [(.0, 1.32, None), (1.32, 1.62, teal), (1.62, 1.70, org), (1.70, 2.98, None), (2.98, 3.12, teal), (3.12, 9, None)]  # 色带
        for lo, hi, c_ in bands:
            K = []
            for q in P:
                c, _ = clip(q, np.array([0, 1., 0]), hi)
                if c is not None: c, _ = clip(c, np.array([0, -1., 0]), -lo)
                if c is not None: K.append(c)
            roofy = lo > 3; K1 = [q for q in K if not (roofy and q[:, 4].mean() > .6)]; K2 = [q for q in K if roofy and q[:, 4].mean() > .6]
            if K1: B.append(soup(K1, CAR if c_ else ST_, c_ or sd(4)))
            if K2: B.append(soup(K2, PAINT, sd(7)))
        a, b = a_, min(b_, L2 - .05); inn = W2 - .09
        B += [box(-W2 + .03, W2 - .03, fl - .16, fl, a, b, IFLOOR, 0, {'-y': PAINT}, seed=sd(6)), box(-inn, inn, 3.28, 3.31, a, b, ICEIL, 0)] + [box(s_ * .52 - .07, s_ * .52 + .07, 3.255, 3.28, a + .05, b - .05, BLANK, 0, em=1.) for s_ in (-1, 1)] + [box(-.16, .16, 3.24, 3.28, a + .2, b - .2, GALV, 0)]
        for s_ in (-1, 1):
            k = '+x' if s_ < 0 else '-x'
            for u, v in wins:
                v2 = min(v + .1, b); u2 = max(u - .1, a); B += [box(s_ * inn, s_ * (inn + .02), fl, 1.90, u2, v2, IWALL, 0), box(s_ * inn, s_ * (inn + .02), 2.88, 3.28, u2, v2, IWALL, 0), box(s_ * (inn - .46), s_ * inn, fl + .30, fl + .42, u2 + .05, v2 - .05, FABRIC, .02, seed=sd(3)), box(s_ * (inn - .09), s_ * inn, fl + .42, fl + .92, u2 + .05, v2 - .05, FABRIC, .02, seed=sd(3))]
                B += [tube([(s_ * (inn - .44), 2.98, u2 + .05), (s_ * (inn - .44), 2.98, v2 - .05)], .014, 4, GALV)] + [tube([(s_ * (inn - .44), fl, w), (s_ * (inn - .44), 3.28, w)], .016, 5, GALV, ends=False) for w in (u2 + .05, v2 - .05)]
                for w in np.arange(u2 + .25, v2 - .15, .33): B += [box(s_ * (inn - .44) - .006, s_ * (inn - .44) + .006, 2.80, 2.98, w - .015, w + .015, FABRIC, 0, seed=sd(5)), lathe([(.045, -.006), (.057, 0), (.045, .006)], (s_ * (inn - .44), 2.75, w), 'z', 8, PLASTIC, sd(0))]
                B.append(box(s_ * (inn - .012), s_ * (inn - .002), 2.93, 3.16, (u2 + v2) / 2 - .4, (u2 + v2) / 2 + .4, PLASTIC, 0, {k: sub('h_english', 0, 0, 1, 1, .3)}, seed=sd(0)))
        for c in B:
            if c.convex: c.body = True
        A.proto(nm, 'core', 'steel', B, 2.6, 'box', 0, mass=5200 if nm == 'seg_mid' else 5600); A.proto('g_' + nm, 'glass', 'glass', G, .1, 'none')
    ids = [A.put('seg_mid'), A.put('seg_end'), A.put('seg_mid', yaw=180), A.put('seg_end', yaw=180)]; gl = [A.put('g_seg_mid'), A.put('g_seg_end'), A.put('g_seg_mid', yaw=180), A.put('g_seg_end', yaw=180)]
    for i, j in zip(ids, gl): A.link(i, j, 1.)
    A.link(ids[0], ids[1], 240); A.link(ids[0], ids[2], 240); A.link(ids[2], ids[3], 240)
    wh = lambda z: [k for s_ in (-1, 1) for k in (lathe([(0, .0), (.14, .0), (.17, .02), (.36, .02), (.40, -.0), (.43, .0), (.43, .09), (.46, .095), (.46, .125), (.38, .125), (0, .11)][::1], (s_ * .565 - s_ * .055, .43, z), 'x' if s_ < 0 else np.array([-1., 0, 0]), 20, RUST) if False else cyl((s_ * .52, .43, z), (s_ * .625, .43, z), .43, 20, GALV, seed=.8, bev=.01), cyl((s_ * .49, .43, z), (s_ * .52, .43, z), .455, 20, RUST, cap=RUST))] + [cyl((-.5, .43, z), (.5, .43, z), .07, 8, RUST)]
    bg = wh(-1.05) + wh(1.05) + [box(s_ * .86, s_ * .98, .36, .60, -1.35, 1.35, PAINT, .03, seed=sd(5)) for s_ in (-1, 1)] + [box(-.86, .86, .46, .66, -.25, .25, PAINT, .02, seed=sd(5))] + [cyl((s_ * .92, .60, z), (s_ * .92, .86, z), .11, 10, RUBBER) for s_ in (-1, 1) for z in (-.32, .32)] + [box(s_ * .80, s_ * 1.02, .32, .54, z - .16, z + .16, PAINT, .02, seed=sd(5)) for s_ in (-1, 1) for z in (-1.05, 1.05)]
    A.proto('bogie', 'prop', 'steel', bg, 2., 'box', 0, mass=5200)
    for k, z in ((1, 6.85), (3, -6.85)): A.link(ids[k], A.put('bogie', (0, 0, z)), 90)
    A.proto('aircon', 'prop', 'steel', [box(-.85, .85, H - .01, H + .30, -1.3, 1.3, PAINT, .06, seed=sd(7))] + [box(-.6, .6, H + .30, H + .31, z, z + .06, RUBBER, 0) for z in np.arange(-1.1, 1.1, .16)] + [cyl((0, H + .30, z), (0, H + .33, z), .36, 14, GALV) for z in ()], .8, 'box', 0, mass=620)
    for k, z in ((0, 2.6), (2, -2.6)): A.link(ids[k], A.put('aircon', (0, 0, z)), 20)
    pt = [box(-.65, .65, H, H + .08, -.5, .5, PAINT, 0, seed=sd(5))] + [cyl((x, H + .08, z), (x, H + .22, z), .04, 8, PLASTIC, seed=sd(7)) for x in (-.5, .5) for z in (-.4, .4)] + [tube([(-.55, H + .24, z), (.55, H + .24, z)], .025, 5, GALV) for z in (-.4, .4)] + [tube([(s_ * .45, H + .24, -.4), (s_ * .3, H + .85, .75), (s_ * .35, H + 1.36, -.1)], .02, 5, GALV) for s_ in (-1, 1)] + [tube([(-.85, H + 1.24, z), (-.6, H + 1.38, z), (.6, H + 1.38, z), (.85, H + 1.24, z)], .022, 5, GALV) for z in (-.2, .0)]
    A.proto('panto', 'prop', 'steel', pt, .5, 'box', 0, mass=140); A.link(ids[1], A.put('panto', (0, 0, 7.0)), 5)
    r = np.random.default_rng(5); ub = [box(s_ * .55, s_ * 1.28, .42 + r.uniform(0, .1), .82, z, z + w, PAINT, .025, seed=sd(int(r.choice([5, 7])))) for s_ in (-1, 1) for z, w in ((-4.6, 1.5), (-2.9, 2.2), (-.5, 1.1), (.9, 1.9), (3.1, 1.4))] + [box(-.5, .5, .55, .82, -4.4, 4.4, PAINT, 0, seed=sd(5)), tube([(.2, .7, -5.8), (.2, .7, 5.8)], .04, 6, RUST)]
    A.proto('under', 'prop', 'steel', ub, 1., 'box', 0, mass=3400); iu = A.put('under'); A.link(ids[0], iu, 30); A.link(ids[2], iu, 30)
    A.lamps = [((s_ * .52, 3.2, z), .55) for s_ in (-1, 1) for z in np.arange(-9, 9.1, 1.5)]; A.lights = [dict(pos=[0, 2.6, z], color=[1, .98, .92], intensity=16, range=6) for z in (-5, 5)]; A.size = [2.8, 3.93, 19.7]; return A

if __name__ == '__main__':
    for n, f in (('rail_segment', rail_segment), ('train_car', train_car)):
        if len(sys.argv) < 2 or n in sys.argv[1:]: f().finish(6)
