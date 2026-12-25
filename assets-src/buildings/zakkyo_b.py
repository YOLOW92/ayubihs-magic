"""八层铅笔楼：深棕小口砖、铜色金属板凸窗、右前圆角，一层药妆店。正面 +Z。"""
from bld import *
A = Asset('zakkyo_b'); TS = sd(0); n = 8; H = 3.2; PW = sd(5); DK = sd(3); PLS = sd(6)
XS = [-3., 3.]; ZS = [-5.1, -1.7, 1.7, 5.1]; SX = [-3.3, -1.1, 1.1, 3.3]; SZ = [-5.4, -1.8, 1.8, 5.4]
F = rcframe(A, xs=XS, zs=ZS, sx=SX, sz=SZ, n=n); ZF = 5.4; FR = 5.55; BZ = 6.05; BX = -2.05; CR = .65

# ---- 侧墙 2.775 x 4，后墙 2.2 x 3（外挂 ALC 板，竖缝）----
W = 2.775; hood = [cyl((2.4, 2.4, 0), (2.4, 2.4, .1), .09, 8, PAINT, seed=sd(0)), lathe([(.09, .1), (.1, .13), (0, .175)], (2.4, 2.4, 0), 'z', 8, PAINT, sd(0))]
for q in hood: q.detail()
br = lambda w, h=H: grid_bars(w, h, -.075, 5, 6)
for k, uo, L_ in (('wall', (0, 0), [(.5, 3.1, 1.9, .09, .5), (2.2, 3.15, .7, .08, .45)]), ('wall_2', (.9, .7), [(1.3, 3.1, 2.5, .12, .5), (1.62, 3.1, .9, .05, .45), (2.6, 2.9, 1.2, .05, .4)]), ('wall_3', (1.7, 1.5), [(.3, 3.1, .6, .07, .5), (1.9, 2.2, 1.8, .06, .4)])): A.proto(k, 'wall', 'concrete', streak(panel(W, H, .15, seed=PLS, flat='', uo=uo), L_), 1., 'box', 6, br(W), bar_r=.006)
wv = lambda *k: ('wall', 'wall_2', 'wall_3')[int(np.random.default_rng([98, *k]).integers(3))]
fr, gl = sash(.8, 1.); mv = lambda c: [q.xf(t=(1., 1.1, -.03)) for q in c]
A.proto('wall_w', 'wall', 'concrete', panel(W, H, .15, (1., 1.8, 1.1, 2.1), seed=PLS, flat='', uo=(.4, .3)) + mv(fr) + hood, .9, 'box', 6, br(W)[:2] + br(W)[3:7], bar_r=.006)
A.proto('glass_w', 'glass', 'glass', glass_body(mv(gl)), .1, 'none')
A.proto('wall_t', 'wall', 'tile', panel(W, H, .15, ext=TILE_BR, seed=TS, bev=.004), 1.1, 'box', 6, br(W), bar_r=.006)
A.proto('wall_b', 'wall', 'concrete', streak(panel(2.2, H, .15, seed=PLS, flat='', uo=(.2, .9)), [(.6, 3.1, 1.4, .10, .5), (1.8, 3.1, .6, .06, .4)]), 1., 'box', 5, br(2.2), bar_r=.006)
A.proto('wall_b2', 'wall', 'concrete', streak(panel(2.2, H, .15, seed=PLS, flat='', uo=(1.3, .1)), [(1.2, 3.1, 2.4, .12, .5), (.25, 2.6, .9, .05, .4)]), 1., 'box', 5, br(2.2), bar_r=.006)
H1 = 3.79; A.proto('wall_1f', 'wall', 'concrete', [q.split('y', [.6]) for q in panel(W, H1, .15, seed=PLS, flat='')], 1.1, 'box', 6, br(W, H1), bar_r=.006)
A.proto('wall_b1', 'wall', 'concrete', panel(2.2, H1, .15, seed=PLS, flat=''), 1.1, 'box', 5, br(2.2, H1), bar_r=.006)
for f in range(n):
    y = 0 if f == 0 else F[f] - .16
    for i in range(4):
        z = -5.55 + W * i; w = 'wall_1f' if f == 0 else 'wall_t' if i == 3 else 'wall_w' if (i + f) % 3 == 0 else wv(1, f, i); A.put(w, (-3.45, y, z), -90, f)
        if w == 'wall_w': A.put('glass_w', (-3.45, y, z), -90, f)
        z = 5.55 - W * i; w = 'wall_1f' if f == 0 else 'wall_t' if i == 0 else 'wall_w' if i == 2 else wv(2, f, i); A.put(w, (3.45, y, z), 90, f)
        if w == 'wall_w': A.put('glass_w', (3.45, y, z), 90, f)
    for i in range(3): A.put('wall_b1' if f == 0 else ('wall_b', 'wall_b2')[(f * 2 + i * i) % 3 > 0], (3.3 - 2.2 * i, y, -5.55), 180, f)

# ---- 正面左侧砖墙，每层一个小方窗 ----
PWD = BX + 3.3; fr2, gl2 = sash(.5, .9, seed=sd(6), mull=0); m2 = lambda c: [q.xf(t=(.4, 1.0, -.03)) for q in c]
A.proto('front_t', 'wall', 'tile', panel(PWD, H, .15, (.4, .9, 1.0, 1.9), ext=TILE_BR, seed=TS, bev=.004, flat='') + m2(fr2), 1.1, 'box', 5, br(PWD)[:1] + br(PWD)[5:7], bar_r=.006)
A.proto('glass_t', 'glass', 'glass', glass_body(m2(gl2)), .1, 'none')
# ---- 凸窗：金属板裙带 + 落地窗，右端圆角 ----
SH, WH = 1.0, 2.2; bw = (3.45 - CR - BX) / 2; yS = -.5  # 裙带从楼面下 0.5 到上 0.5
def band(w, h, back=ROUGH):
    c = box(0, w, 0, h, BZ - .1, BZ, PANEL, .004, {'-z': GALV}, seed=PW).split('y', [h * .75]); g = [box(0, w, yy, yy + .03, BZ, BZ + .035, PANEL, .006, flat='+x -x', seed=DK) for yy in (0, h - .03)]
    return drip([c], 0, w, h, h, .35) + g + [box(0, w, h - .06, h, ZF + .02, BZ - .1, PANEL, 0, {'+y': WOOD}, seed=PW), box(0, w, 0, .05, ZF + .02, BZ - .1, PANEL, 0, seed=PW)]
A.proto('band', 'wall', 'steel', band(bw, SH), .8, 'box', 4, mass=165)
cc = (3.45 - CR, ZF); fan = lambda y0, y1, lay, s_: [k for k in arc(*cc, .02, CR - .1, 0, 90, 5, y0, y1, lay, s_)]
A.proto('band_c', 'wall', 'steel', arc(*cc, CR - .1, CR, 0, 90, 5, 0, SH, PANEL, PW, GALV, [SH * .75]) + arc(*cc, CR, CR + .035, 0, 90, 5, 0, .03, PANEL, DK) + arc(*cc, CR, CR + .035, 0, 90, 5, SH - .03, SH, PANEL, DK) + fan(SH - .06, SH, PANEL, PW) + fan(0, .05, PANEL, PW), .8, 'box', 3, mass=95)
wf, wg = sash(bw, WH, .09, .05, PANEL, DK, 0, False, 1); mw = lambda c: [q.xf(t=(0, 0, BZ - .02)) for q in c]
fin = [box(-.03, .03, 0, WH, BZ - .02, BZ + .16, PANEL, .008, seed=DK), box(.05, bw - .05, WH * .74, WH * .74 + .045, BZ - .07, BZ - .03, PANEL, 0, seed=DK)]
A.proto('bay', 'wall', 'steel', mw(wf) + fin, .5, 'box', 0, mass=58); A.proto('glass_bay', 'glass', 'glass', glass_body(mw(wg)), .1, 'none')
D_ = lambda t: np.array([math.sin(t), 0, math.cos(t)]); th = np.radians(np.linspace(0, 90, 6)); C_ = np.array([cc[0], 0, cc[1]]); rp = CR - .05
A.proto('bay_c', 'wall', 'steel', [cyl(C_ + D_(t) * rp, C_ + D_(t) * rp + (0, WH, 0), .032, 6, PANEL, seed=DK) for t in th] + arc(*cc, rp - .03, rp + .03, 0, 90, 5, 0, .05, PANEL, DK) + arc(*cc, rp - .03, rp + .03, 0, 90, 5, WH - .05, WH, PANEL, DK), .5, 'box', 0, mass=46)
gc = []
for i in range(5):
    a, b = C_ + D_(th[i]) * rp, C_ + D_(th[i + 1]) * rp; k = card([a + (0, .05, 0), b + (0, .05, 0), b + (0, WH - .05, 0), a + (0, WH - .05, 0)], ROOM)
    for f in k.f:
        for v in f.A: d = unit(v[:3] * (1, 0, 1) - C_); v[3:6] = d if v[3:6] @ d > 0 else -d
    gc.append(k)
A.proto('glass_c', 'glass', 'glass', glass_body(gc), .1, 'none')
A.proto('bay_end', 'wall', 'steel', [box(0, .1, 0, H, ZF + .155, BZ, PANEL, .006, {'+x': IWALL}, seed=PW).split('y', [.9])], .8, 'box', 3, mass=70)
for f in range(1, n):
    y = F[f] + yS; A.put('front_t', (-3.3, F[f] - .16, FR), 0, f); A.put('glass_t', (-3.3, F[f] - .16, FR), 0, f)
    for i in (0, 1):
        A.put('band', (BX + bw * i, y, 0), 0, f); A.put('bay', (BX + bw * i, y + SH, 0), 0, f); A.put('glass_bay', (BX + bw * i, y + SH, 0), 0, f)
    A.put('band_c', (0, y, 0), 0, f); A.put('bay_c', (0, y + SH, 0), 0, f); A.put('glass_c', (0, y + SH, 0), 0, f); A.put('bay_end', (BX - .1, y, 0), 0, f)
y = F[n] + yS
for i in (0, 1): A.put('band', (BX + bw * i, y, 0), 0, n); A.put('band', (BX + bw * i, y + SH, 0), 0, n)
A.put('band_c', (0, y, 0), 0, n); A.put('band_c', (0, y + SH, 0), 0, n)

# ---- 窗内 ----
zi = BZ - .026
def film(name, parts, mat='plastic', mass=4): A.proto(name, 'prop', mat, parts, .15, mass=mass)
sf = lambda face, w, h, x, y, em: box(x - w / 2, x + w / 2, y, y + h, zi - .008, zi, PLASTIC, 0, {'+z': S(face, em)}, seed=sd(0))
film('film_manga', [sf('h_manga', 2.28, .57, bw / 2, .2, .95)]); film('film_seitai', [sf('h_seitai', 2.2, .55, bw / 2, .12, .8)]); film('film_vintage', [sf('h_vintage', 2.0, .5, bw / 2, 1.55, .9)])
for f, (a, b) in {1: ('film_vintage', 'film_vintage'), 2: ('film_seitai', None), 4: ('film_manga', 'film_manga')}.items():
    for i, k in enumerate((a, b)):
        if k: A.put(k, (BX + bw * i, F[f] + yS + SH, 0), 0, f)

# ---- 一层药妆 ----
y0 = F[0]; HS = 3.45 - y0 - .0; SWD = 5.35; z = FR - .06
A.proto('pier_1f', 'wall', 'tile', [box(-.35, .35, 0, 3.64, ZF, FR, TILE_BR, .006, {'-z': IWALL, '+x': TILE_BR, '-x': TILE_BR}, seed=TS).split('y', [.4, 2.])], 1.3, 'box', 4, [((x, .03, FR - .08), (x, HS - .03, FR - .08)) for x in (-.22, .22)], bar_r=.008)
q = dict(lay=PAINT, seed=sd(7), bev=.004); sw = SWD / 4; sf_, sg = [], []
for i in range(1, 4):  # 最左一格是通电梯厅的门洞
    a, b = i * sw, (i + 1) * sw; o = .05 if i in (1, 2) else 0
    sf_ += [box(a, a + .05, 0, 2.5, z - .05 - o, z - o, **q), box(b - .05, b, 0, 2.5, z - .05 - o, z - o, **q), box(a + .05, b - .05, 0, .09, z - .05 - o, z - o, **q), box(a + .05, b - .05, 2.42, 2.5, z - .05 - o, z - o, **q)]; sg += pane(a + .05, b - .05, .09, 2.42, z - .025 - o, see=.965)
EN = [box(.02, .12, 0, 2.5, z - .12, z, **q), box(sw - .10, sw, 0, 2.5, z - .12, z, **q), box(.12, sw - .10, 2.38, 2.5, z - .12, z, **q), box(.12, sw - .10, -.0, .014, z - .10, z + .55, RUBBER, 0), box(.35, sw - .32, 2.34, 2.38, z - .09, z - .02, PAINT, .004, {'-y': S(None, 1., BLANK, [0, 0, .6, .1])}, seed=sd(0)), box(.13, .16, .0, 2.36, z - 1.12, z - .12, CAR, .004, seed=sd(2)), box(.155, .175, .95, 1.25, z - .92, z - .86, CAR, .006, seed=sd(2))]
sf_ += EN + [box(0, SWD, 2.5, 2.62, z - .09, z + .06, **q), box(0, SWD, 2.62, HS, z - .05, z + .02, PANEL, .006, seed=sd(6)), box(0, .56, HS, 3.64, ZF, FR, TILE_BR, 0, seed=TS), box(sw * 1.7, sw * 2.3, 2.52, 2.6, z + .06, z + .1, PLASTIC, .008, seed=sd(2)), box(sw + .1, sw * 2 - .1, 1.0, 1.25, z - .072, z - .07, PLASTIC, 0, {'+z': sub('f_drug', .02, .16, .52, .84, .3)}, seed=sd(0))]
A.proto('shopfront', 'wall', 'steel', sf_, .5, 'box', 0, mass=210); A.proto('glass_shop', 'glass', 'glass', sg, .1, 'none')
A.proto('fascia', 'sign', 'plastic', signbox(5.3, .66, .2, 'f_drug', 1., seed=sd(6)), .3, mass=75)
A.proto('soffit', 'slab', 'steel', [box(0, 4.85, 0, .05, ZF, BZ - .02, PANEL, .006, flat='+x', seed=sd(6))] + [k.xf(t=(-BX, 0, 0)) for k in fan(0, .05, PANEL, sd(6))] + [cyl((x, -.012, ZF + .35), (x, 0, ZF + .35), .07, 10, PAINT, seed=sd(0), em=0.) for x in (.6, 1.9, 3.2, 4.5)] + [cyl((x, -.014, ZF + .35), (x, -.0121, ZF + .35), .055, 10, BLANK, em=1.) for x in (.6, 1.9, 3.2, 4.5)], .5, 'box', 0, mass=85)
A.put('pier_1f', (-2.95, y0, 0)); A.put('pier_1f', (3.1, y0, 0)) ; A.put('shopfront', (-2.6, y0, 0)); A.put('glass_shop', (-2.6, y0, 0)); A.put('fascia', (.05, y0 + 2.94, FR + .11)); A.put('soffit', (BX, F[1] + yS - .05, 0), 0, 1)
# 门口货架：洗衣液、纸巾
r = np.random.default_rng(4); rk = [box(-.6, .6, y, y + .02, -.2, .2, GALV, 0) for y in (.12, .45, .78)] + [box(x, x + .02, 0, 1.25, zz, zz + .02, GALV, 0) for x in (-.6, .58) for zz in (-.2, .18)] + [box(-.6, .6, 1.02, 1.25, .19, .2, PLASTIC, 0, {'+z': sub('f_drug', .52, .2, .82, .8, .12)}, seed=sd(0))]
for y in (.14, .47, .80):
    x = -.57
    while x < .5: w = r.uniform(.09, .22); rk.append(box(x, x + w, y, y + r.uniform(.14, .27), -.17, .17, PLASTIC, .01, {'+z': label(r, .02)}, seed=sd(int(r.choice([0, 3, 4, 5, 6]))))); x += w + .01
A.proto('rack', 'prop', 'plastic', rk, .3, mass=26)
for x in (-.62, 1.75): A.put('rack', (x, y0, FR + .35))

# ---- 袖看板：左侧砖墙一溜到顶 ----
for i, k in enumerate(('drug', 'hair', 'billiard', 'manga', 'yakiniku')): A.proto('sode_' + k, 'sign', 'plastic', signbox(.86, 3.44, .26, 'v_' + k, 1., seed=sd(i % 2 * 6), ax='x', flick=k == 'billiard'), .35, mass=120); A.put('sode_' + k, (-2.95, 6.4 + 3.56 * i, FR + .62), 0, 1 + int((6.4 + 3.56 * i - F[1]) / H))
A.proto('sode_pole', 'prop', 'steel', [box(-.04, .04, 0, 3.56, -.04, .04, GALV, .006)] + [box(-.03, .03, y, y + .06, -.14, -.04, GALV, 0) for y in (.3, 1.8, 3.2)], .8, mass=48)
for i in range(5): A.put('sode_pole', (-2.95, 4.62 + 3.56 * i, FR + .145), 0, 1 + int((4.62 + 3.56 * i - F[1]) / H))

# ---- 设备 ----
for k, m in ((0, 40), (1, 78), (2, 34)): A.proto(('ac', 'ac_2', 'ac_old')[k], 'prop', 'steel', acunit(k) + [q.detail() for q in bracket()], .4, 'box', 2, mass=m)
A.proto('pipe', 'prop', 'plastic', pipe(H), .2, 'box', 0, mass=7)
RA = np.random.default_rng(77)
def ac(x, y, z, yaw, f): RA.random() > .24 and A.put(('ac', 'ac', 'ac_2', 'ac_old', 'ac_old')[int(RA.integers(5))], np.array([x, y + RA.uniform(-.05, .55), z]) + rot('y', yaw) @ [RA.uniform(-.25, .25), 0, .2], yaw, f)
for f in range(1, n):
    for i in (0, 2): ac(3.3 - 2.2 * i - 1.1, F[f] + .4, -5.55, 180, f)
    if f % 2: ac(-3.45, F[f] + .5, -5.55 + W * 1.5, -90, f)
    else: ac(3.45, F[f] + .4, 5.55 - W * 1.5, 90, f)
for f in range(1, n + 1):
    for x, z, yw in ((-3.45, 2.6, -90), (3.45, -5.3, 90), (0.05, -5.55, 180)): A.put('pipe', (x, F[f] - H - .73, z), yw, f - 1)
A.proto('duct', 'prop', 'steel', duct(H, .32), .4, 'box', 0, mass=30)
for f in range(2, n + 1): A.put('duct', (3.45, F[f] - 1.4, -.42), 90, min(f, n - 1))

# ---- 室内：吊顶、隔墙、电梯井 ----
A.proto('ceil', 'prop', 'concrete', ceiling(5.38, 3.28, ((-1.6, 0), (0, 0), (1.6, 0)), seed=sd(0)), .2, 'box', 5, mass=90)
for f in range(n):
    yc = F[f + 1] - .16 - .5 - .045
    for z_ in (-3.4, 0, 3.4):
        A.put('ceil', (0, yc, z_), 0, f)
        for lx in (-1.6, 0, 1.6): A.lamps.append(((lx, yc - .06, z_), .8))
wd = sd(4); pt = [box(-2.68, 1.2, 0, 2.5, -.05, .05, IWALL, .004, seed=sd(3)).split('x', [-.7]).split('y', [.4, 2.1]), box(2.1, 2.68, 0, 2.5, -.05, .05, IWALL, .004, seed=sd(3)), box(1.2, 2.1, 2.1, 2.5, -.05, .05, IWALL, 0, seed=sd(3)), box(1.16, 1.24, 0, 2.1, -.065, .065, WOOD, 0, seed=wd), box(2.06, 2.14, 0, 2.1, -.065, .065, WOOD, 0, seed=wd), box(1.16, 2.14, 2.1, 2.17, -.065, .065, WOOD, 0, seed=wd)]
A.proto('part', 'wall', 'wood', pt, .35, 'box', 4, mass=190)
cw = [box(0, 2.0, 0, 3.04, -.1, .1, IWALL, .01, seed=sd(6)).split('y', [.3, 2.4])]; cd = [box(0, .5, 0, 3.04, -.1, .1, IWALL, .01, flat='+x', seed=sd(6)).split('y', [2.1]), box(1.5, 2.0, 0, 3.04, -.1, .1, IWALL, .01, flat='-x', seed=sd(6)).split('y', [2.1]), box(.5, 1.5, 2.1, 3.04, -.1, .1, IWALL, .0, seed=sd(6)), box(.5, 1.5, 0, 2.1, .02, .05, GALV, .004), box(.995, 1.005, .01, 2.09, .05, .052, RUBBER, 0), box(1.62, 1.72, 1., 1.2, .1, .115, GALV, .003)]
A.proto('core', 'core', 'concrete', cw, 2.2, 'box', 5, grid_bars(2., 3.04, 0, 6, 6)); A.proto('core_d', 'core', 'concrete', cd, 2., 'box', 5, grid_bars(2., 3.04, 0, 6, 0)[:1])
# 一层电梯厅：从门洞一直通到电梯门，左墙一排信箱
hw = [box(-.05, .05, 0, 3.07, -2.05, 2.05, IWALL, .006, flat='+z -z', seed=sd(6)).split('y', [.3, 2.4]).split('z', [0]), box(-.062, .062, 0, .10, -2.05, 2.05, PLASTIC, 0, seed=sd(2))]; A.proto('hall', 'wall', 'wood', hw, .35, 'box', 4, mass=160, cap=IWALL)
for z_ in (3.30, -.80): A.put('hall', (-2.6 + sw + .03, F[0], z_), 0, 0)
mb = [box(0, .06, .85 + (i // 2) * .17, 1.01 + (i // 2) * .17, (i % 2) * .30 - .30, (i % 2) * .30 - .01, CAR, .003, seed=sd(2)) for i in range(8)] + [box(.06, .063, .95 + (i // 2) * .17, .965 + (i // 2) * .17, (i % 2) * .30 - .24, (i % 2) * .30 - .07, PLASTIC, 0, seed=sd(2)) for i in range(8)] + [box(0, .012, 1.65, 2.2, -.30, .06, PLASTIC, 0, {'+x': S('p_live', .10)}, seed=sd(0))]; A.proto('mail', 'prop', 'steel', mb, .3, 'box', 2, mass=14); A.put('mail', (-3.28, F[0], 3.4), 0, 0)
for f in range(n):
    A.put('core_d', (-2.68, F[f], -3.0), 0, f); A.put('core', (-.58, F[f], -2.9), 90, f)
for f in range(1, n): A.put('part', (0, F[f], -1.7), 0, f)
furniture(A, ('f_table', 'f_desk', 'f_shelf', 'f_counter')); T = lambda p, x, z, f, yaw=0: A.put(p, (x, F[f], z), yaw, f)
for x in (-.45, .85, 2.15): T('f_shelf', x, 1.0, 0); T('f_shelf', x, 3.2, 0)
T('f_shelf', -.2, -1.2, 0); T('f_shelf', 1.1, -1.2, 0); T('f_desk', 2.2, -.4, 0, 180)
for f, L_ in {1: (('f_shelf', -2.4, 1.6, 90), ('f_shelf', 0, -1.4, 0), ('f_table', 1.2, 3.4, 0)), 2: (('f_table', -1.5, 3.6, 0), ('f_table', 1.4, 3.6, 0)), 3: (('f_table', -1.4, 3.2, 0), ('f_table', 1.4, 1.0, 0)), 4: (('f_shelf', -2.4, 2.2, 90), ('f_shelf', -.4, 1.6, 90), ('f_shelf', 1.6, 2.2, 90)), 5: (('f_counter', 0, 1.6, 0), ('f_table', 1.6, 4.0, 0)), 6: (('f_desk', -1.4, 3.8, 0), ('f_desk', 1.2, 3.8, 0)), 7: (('f_desk', -1.4, 2.8, 0), ('f_table', 1.2, 3.4, 0))}.items():
    for k in L_: T(k[0], k[1], k[2], f, k[3])

# ---- 屋顶 ----
Y = F[n]; pp = lambda w: drip([box(0, w, 0, 1.16, -.15, 0, PLASTER, .012, {'+x': BROKEN, '-x': BROKEN}, seed=PLS).split('x', grid3(0, w, .5)).split('y', [.85])], 0, w, 1.15, 1., .4) + [box(0, w, 1.16, 1.2, -.15, .03, GALV, .006, flat='+x -x')]
A.proto('parapet', 'wall', 'concrete', pp(W), 1., 'box', 5, grid_bars(W, 1.1, -.075, 6, 3), bar_r=.006)
for i in range(4): A.put('parapet', (-3.45, Y - .16, -5.55 + W * i), -90, n); A.put('parapet', (3.45, Y - .16, 5.55 - W * i), 90, n)
A.put('parapet', (3.3, Y - .16, -5.55), 180, n); A.put('parapet', (3.3 - W, Y - .16, -5.55), 180, n)
A.put('front_t', (-3.3, Y - .16, FR), 0, n)
lv = [box(x - .04, x + .04, 0, 2.4, -.04, .04, GALV, 0) for x in (-1.6, 0, 1.6)] + [box(-1.65, 1.65, -.06, .06, -.01, .01, PANEL, 0, seed=PW).xf(rot('x', -35), (0, .25 + i * .15, .06)) for i in range(15)]
A.proto('louver', 'prop', 'steel', lv, .6, 'box', 0, mass=110)
A.put('louver', (1.4, Y, 1.2), 0, n); A.put('louver', (1.4, Y, -3.2), 180, n); A.put('louver', (-.3, Y, -1.0), -90, n)
tk = [lathe([(0, .5), (.75, .5), (.8, .55), (.8, 2.2), (.74, 2.32), (.3, 2.45), (0, 2.47)], n=18, lay=GALV)] + [box(x - .05, x + .05, 0, .5, zz - .05, zz + .05, PAINT, 0, seed=sd(7)) for x in (-.5, .5) for zz in (-.5, .5)] + [tube([(.7, .7, 0), (1., .7, 0), (1., .05, 0), (1., .05, .9)], .035, 6, GALV)] + [lathe([(.81, y), (.825, y + .02), (.81, y + .04)], n=18, lay=GALV) for y in (1.0, 1.6)]
A.proto('tank', 'prop', 'steel', tk, .6, 'box', 0, mass=1400); A.put('tank', (-2.1, Y, -4.), 0, n)
for x, z, k in ((.4, -.6, 'ac_2'), (1.45, -.6, 'ac_2'), (2.45, -.62, 'ac'), (.5, -2.0, 'ac'), (1.6, -1.95, 'ac_old')): A.put(k, (x, Y + .34, z), 0, n)

A.lights = [dict(pos=[0, 2.6, 7.2], color=[.92, 1, .97], intensity=90, range=11), dict(pos=[-2.95, 6.5, 7.2], color=[.85, 1, .9], intensity=40, range=9), dict(pos=[-2.95, 13.5, 7.2], color=[1, .75, .5], intensity=35, range=9), dict(pos=[-2.95, 18, 7.2], color=[1, .9, .4], intensity=45, range=9)]
A.size = [6.9, 29.5, 12.1]; A.finish(9)
