"""六层杂居楼：白砖条窗、袖看板、一层拉面店、右侧外挂钢楼梯、屋顶广告架。正面 +Z。"""
from bld import *
VAR = os.environ.get('VAR', 'a'); C_ = VAR == 'c'  # c：另一套租户和立面，由 zakkyo_c.py 调用
A = Asset('zakkyo_' + VAR); TS = sd(0) if C_ else sd(1); PS = sd(7) if C_ else sd(1); n = 6
if C_: TILE_W = TILE_BE
XS = [-5.2, -.7, 3.8]; ZS = [-6.75, -2.25, 2.25, 6.75]; SX = [-5.5, -3.1, -.7, 1.7, 4.1]; SZ = [-7.05, -2.35, 2.35, 7.05]
H1F = 3.8
F = rcframe(A, xs=XS, zs=ZS, sx=SX, sz=SZ, n=n, one=not C_); H = 3.2; ZF = 7.05
if C_:  # 便利店地面用浅色
    for c in A.protos['slab_g'].comps:
        for f_ in c.f:
            if f_.lay == IFLOOR: f_.seed = sd(0)
FR = 7.2  # 正面瓷砖外皮

# ---- 外墙板（2.4 米一块）----
bars = lambda w, h: grid_bars(w, h, -.075, 5, 6)
ST = {'wall': ((0, 0), [(.38, 3.1, 1.7, .10, .55), (1.62, 3.15, .8, .07, .45), (2.05, 2.3, 1.5, .05, .35)]), 'wall_2': ((.83, .55), [(1.1, 3.15, 2.6, .13, .5), (1.32, 3.1, 1.2, .05, .5)]), 'wall_3': ((1.61, 1.3), [(.72, 1.9, 1.6, .06, .4), (2.2, 3.15, .9, .09, .55), (.18, 3.1, .5, .06, .4)])}
if C_: ST = {k: ((u + .4, v + .9), [(2.4 - x, y, l * .8, w, m * .8) for x, y, l, w, m in L_]) for k, ((u, v), L_) in ST.items()}
for k, (uo, L_) in ST.items(): A.proto(k, 'wall', 'concrete', streak(panel(2.4, H, .15, seed=PS, uo=uo), L_), 1., 'box', 6, bars(2.4, H), bar_r=.006)
WALLS = ('wall', 'wall_2', 'wall_3'); wv = lambda *k: WALLS[int(np.random.default_rng([ord(VAR), *k]).integers(3))]
fr, gl = sash(.96, 1.1); fr = [c.xf(t=(.72, 1.06, -.03)) for c in fr]; gl = [c.xf(t=(.72, 1.06, -.03)) for c in gl]
hood = [cyl((2.1, 2.4, 0), (2.1, 2.4, .1), .09, 8, PAINT, seed=sd(0)), lathe([(.09, .1), (.1, .13), (0, .175)], (2.1, 2.4, 0), 'z', 8, PAINT, sd(0))]
for q in hood: q.detail()
for k, uo, L_ in (('wall_w', (.3, .2), [(.76, 1.02, .95, .06, .6), (1.64, 1.02, .62, .05, .55), (2.1, 2.3, 1.3, .07, .6)]), ('wall_w2', (1.2, 1.1), [(.74, 1.02, .5, .05, .5), (1.66, 1.02, 1.0, .07, .6), (1.2, 1.02, .4, .10, .3), (2.1, 2.3, .7, .05, .6), (.2, 3.1, 1.5, .08, .4)])):
    A.proto(k, 'wall', 'concrete', streak(panel(2.4, H, .15, (.72, 1.68, 1.06, 2.16), seed=PS, uo=uo), L_) + [q.copy() for q in fr + hood], .9, 'box', 6, bars(2.4, H)[:2] + bars(2.4, H)[3:7], bar_r=.006)
A.proto('glass_w', 'glass', 'glass', glass_body(gl), .1, 'none')
door = [box(.78, 1.62, .16, 2.2, -.1, -.05, PAINT, .006, seed=sd(6)), box(.72, .78, .16, 2.26, -.14, .02, PAINT, 0, seed=sd(5)), box(1.62, 1.68, .16, 2.26, -.14, .02, PAINT, 0, seed=sd(5)), box(.78, 1.62, 2.2, 2.26, -.14, .02, PAINT, 0, seed=sd(5)), cyl((1.52, 1.15, -.06), (1.52, 1.15, .02), .03, 8, CAR, seed=sd(2)), box(.95, 1.45, 1.55, 1.95, -.052, -.045, CAR, 0, seed=sd(2)), box(.80, .83, .5, .62, -.05, -.035, CAR, 0, seed=sd(2)), box(.80, .83, 1.8, 1.92, -.05, -.035, CAR, 0, seed=sd(2)),
        box(1.05, 1.35, 2.45, 2.55, 0, .1, PLASTIC, .01, {'-y': S(None, 1., BLANK, [0, 0, .3, .1])}, seed=sd(0))]
A.proto('wall_d', 'wall', 'concrete', panel(2.4, H, .15, (.72, 1.68, .16, 2.26), seed=PS) + door, .9, 'box', 5, bars(2.4, H)[:2] + bars(2.4, H)[3:5], bar_r=.006)
H1 = 3.79; w1 = panel(2.4, H1, .15, seed=PS); w1[0].split('y', [.6]); A.proto('wall_1f', 'wall', 'concrete', w1 + [box(0, 2.4, 0, .45, 0, .025, CON, .01, flat='+x -x')], 1.1, 'box', 6, bars(2.4, H1), bar_r=.006)
DOORZ = 0  # 右墙里开楼梯门的那块
for f in range(n):
    y = 0 if f == 0 else F[f] - .16
    for i in range(6):  # 左墙（-X），从后到前
        z = -7.2 + 2.4 * i; w = 'wall_1f' if f == 0 else ('wall_w' if (f + i) % 3 else 'wall_w2') if i in ((1, 3) if f % 2 else (1, 4)) else wv(1, f, i); A.put(w, (-5.65, y, z), -90, f)
        if w[:6] == 'wall_w': A.put('glass_w', (-5.65, y, z), -90, f)
    for i in range(6):  # 右墙（+X），从前到后
        z = 7.2 - 2.4 * i; w = 'wall_1f' if f == 0 else 'wall_d' if i == 3 else ('wall_w' if f % 2 else 'wall_w2') if i == 1 and f != 3 else wv(2, f, i); A.put(w, (4.25, y, z), 90, f)
        if w[:6] == 'wall_w': A.put('glass_w', (4.25, y, z), 90, f)
    for i in range(4):  # 背墙
        w = 'wall_1f' if f == 0 else ('wall_w' if (f * 2 + i) % 4 else 'wall_w2') if i in (0, 2) else wv(3, f, i); A.put(w, (4.1 - 2.4 * i, y, -7.2), 180, f)
        if w[:6] == 'wall_w': A.put('glass_w', (4.1 - 2.4 * i, y, -7.2), 180, f)

# ---- 正面：瓷砖裙墙 + 条窗 ----
def tile(w, h, seed=TS, cap=False, **k):
    c = box(-w / 2, w / 2, 0, h, ZF, FR, TILE_W, .008, {'-z': IWALL, '+y': TILE_W, '-y': TILE_W}, flat='+x -x' if w > 1 else '', seed=seed, o=(-w / 2, h, 0)); c.split('x', grid3(-w / 2, w / 2, .4)).split('y', grid3(0, h, .3)); return drip([c], -w / 2, w / 2, h, .8, .35)
def zb(w, h): return [(np.array(a) + (-w / 2, 0, FR), np.array(b) + (-w / 2, 0, FR)) for a, b in grid_bars(w, h, -.08, 5, 3)]
A.proto('spandrel', 'wall', 'tile', tile(2.4, 1.6) + [box(-1.2, 1.2, 1.6, 1.63, ZF - .02, FR + .05, PAINT, .005, flat='+x -x', seed=sd(7))], 1., 'box', 6, zb(2.4, 1.6), bar_r=.007)
A.proto('parapet_f', 'wall', 'tile', tile(2.4, 1.75) + [box(-1.2, 1.2, 1.75, 1.8, ZF, FR + .04, GALV, .008, flat='+x -x')], 1., 'box', 6, zb(2.4, 1.7), bar_r=.007)
A.proto('pier', 'wall', 'tile', tile(.45, 1.57), 1., 'box', 3, [((x, .03, FR - .08), (x, 1.55, FR - .08)) for x in (-.12, .12)], bar_r=.007)
WW = 1.65 if C_ else 2.175; wf, wg = sash(WW, 1.57, .08, seed=sd(6), over=0); mv = lambda c: [q.xf(t=(-WW / 2, 0, FR - .05)) for q in c]
if not C_: A.proto('window', 'wall', 'steel', mv(wf), .5, 'box', 3, mass=32, bend=30)
A.proto('glass_f', 'glass', 'glass', glass_body(mv(wg)), .1, 'none')
WX = [-5.05 + WW * (i + .5) + (.7 * i if C_ else 0) for i in range(4)]
if C_:
    A.proto('pier_m', 'wall', 'tile', tile(.7, 1.57), 1., 'box', 3, [((x, .03, FR - .08), (x, 1.55, FR - .08)) for x in (-.25, .25)], bar_r=.007)
    RL = [q.detail() for q in [tube([(-.8, y, FR + .06), (.8, y, FR + .06)], .013, 4, PAINT, sd(7)) for y in (.12, .5)] + [tube([(x, .12, FR + .06), (x, .5, FR + .06)], .007, 3, PAINT, sd(7), ends=False) for x in np.linspace(-.70, .70, 9)] + [box(x - .012, x + .012, y - .012, y + .012, FR - .06, FR + .07, PAINT, 0, seed=sd(7)) for x in (-.79, .79) for y in (.12, .5)]]
if C_: A.proto('window', 'wall', 'steel', mv(wf) + RL, .5, 'box', 3, mass=37, bend=30)
for f in range(1, n):
    for x in (-4.3, -1.9, .5, 2.9): A.put('spandrel', (x, F[f] - .66, 0), 0, f)
    for x in (-5.275, 3.875): A.put('pier', (x, F[f] + .97, 0), 0, f)
    for x in WX: A.put('window', (x, F[f] + .97, 0), 0, f); A.put('glass_f', (x, F[f] + .97, 0), 0, f)
    if C_:
        for a, b in zip(WX[:-1], WX[1:]): A.put('pier_m', ((a + b) / 2, F[f] + .97, 0), 0, f)
for x in (-4.3, -1.9, .5, 2.9): A.put('parapet_f', (x, F[n] - .66, 0), 0, n)

# ---- 每层租户的窗内 ----
zi = FR - .058; back = lambda w, h, y=0, lay=BLANK, em=0., seed=.5: box(-w / 2, w / 2, y, y + h, zi - .012, zi - .002, lay, 0, seed=seed, em=em)
def window_film(name, parts, mat='plastic', mass=4): A.proto(name, 'prop', mat, parts, .15, mass=mass)
sf = lambda face, w, h, y, em=.75, x=0: box(x - w / 2, x + w / 2, y, y + h, zi - .008, zi, PLASTIC, 0, {'+z': S(face, em)}, seed=sd(0))
window_film('film_kissa', [sf('h_kissa', 1.96, .49, .12, .8)], 'fabric')
window_film('film_karaoke', [sf('h_karaoke', 2.02, .505, .52, .95), sf('p_karaoke', .24, .48, 1.05, .8, -.8), sf('h_karaoke', 1.56, .39, .1, .6, .1)])
window_film('film_mahjong', [sf('h_mahjong', 2.0, .5, .1, .85)])
window_film('film_dental', [sf('h_dental', 1.96, .49, .1, .75)])
if C_:
    A.protos.pop('film_kissa'); A.protos.pop('film_karaoke'); A.protos.pop('film_mahjong'); A.protos.pop('film_dental')
    window_film('film_seitai', [sf('h_seitai', 1.5, .375, .1, .85)]); window_film('film_manga', [sf('h_manga', 1.5, .375, .1, .9)])
    A.proto('lant_row', 'prop', 'fabric', [k for x in (-.55, 0, .55) for k in (lathe([(.05, -.15, WOOD, 0, sd(7)), (.10, -.12, FABRIC, .8), (.13, 0, FABRIC, 1.), (.10, .12, FABRIC, .8), (.05, .15, WOOD, 0, sd(7)), (0, .15, WOOD, 0, sd(7))], (x, 1.30, FR + .14), n=10, lay=FABRIC, seed=sd(0 if x else 2)), cyl((x, 1.45, FR + .14), (x, 1.56, FR + .14), .004, 4, GALV))] + [tube([(-.8, 1.56, FR + .14), (.8, 1.56, FR + .14)], .008, 4, RUBBER)], .1, mass=2)
plan = {1: ['lant_row'] * 4, 2: ['film_seitai', None, 'film_seitai', None], 3: [None] * 4, 4: [None, None, 'film_manga', 'film_manga'], 5: [None] * 4} if C_ else {1: ['film_kissa', 'film_kissa', None, 'film_kissa'], 2: ['film_karaoke', 'film_karaoke', 'film_karaoke', 'film_karaoke'], 3: ['film_mahjong', None, 'film_mahjong', None], 4: ['film_dental', 'film_dental', None, None], 5: [None] * 4}
for f, L_ in plan.items():
    for x, p in zip(WX, L_):
        if p: A.put(p, (x, F[f] + .97, 0), 0, f)

RM = lambda i: (i + .5) / 16  # 假室内房间号，见 docs/LOG.md
# ---- 一层店面 ----
HS = 3.14; y0 = F[0]
if C_:
    W2 = 6.8 / 3; q = dict(lay=PAINT, seed=sd(0), bev=.004); z = FR - .06
    sf_ = [box(0, .05, 0, 2.6, z - .05, z, **q), box(W2 - .05, W2, 0, 2.6, z - .05, z, **q), box(W2 / 2 - .03, W2 / 2 + .03, .1, 2.5, z - .05, z, **q), box(.05, W2 - .05, 0, .1, z - .05, z, **q), box(.05, W2 - .05, 2.5, 2.6, z - .05, z, **q), box(0, W2, 2.6, HS, z - .06, z + .02, PANEL, .006, seed=sd(6)), box(.05, W2 - .05, 1.02, 1.10, z + .001, z + .003, PLASTIC, 0, seed=sd(6))]
    sg = [k for a, b in ((.05, W2 / 2 - .03), (W2 / 2 + .03, W2 - .05)) for k in pane(a, b, .1, 2.5, z - .025, see=.965)]
    A.proto('shopfront', 'wall', 'steel', sf_, .5, 'box', 0, mass=88); A.proto('glass_shop', 'glass', 'glass', sg, .1, 'none')
else:
    W2 = 2.25; wd = sd(4); z = FR - .1; sf_, sg = [], []  # 木格子推拉门一扇半
    for x0 in (0, W2 / 2):
        a, b = x0 + .02, x0 + W2 / 2 - .02; q = dict(lay=WOOD, seed=wd, bev=.005)
        sf_ += [box(a, a + .07, .06, 2.2, z - .04, z, **q), box(b - .07, b, .06, 2.2, z - .04, z, **q), box(a + .07, b - .07, .06, .5, z - .04, z, **q), box(a + .07, b - .07, 2.1, 2.2, z - .04, z, **q)] + [box(x, x + .022, .5, 2.1, z - .03, z - .005, WOOD, 0, seed=wd) for x in np.linspace(a + .2, b - .22, 4)]
        sg += pane(a + .07, b - .07, .5, 2.1, z - .02, see=.965)
    q = dict(lay=WOOD, seed=wd, bev=.008); sf_ += [box(0, W2, 0, .06, z - .048, z + .06, **q), box(0, W2, 2.2, 2.32, z - .048, z + .06, **q), box(0, .02, .06, HS, z - .048, z + .06, **q), box(W2 - .02, W2, .06, HS, z - .048, z + .06, **q), box(0, W2, HS - .1, HS, z - .048, z + .06, **q)] + [box(x, x + .03, 2.32, HS - .1, z - .05, z, WOOD, 0, seed=wd) for x in np.linspace(.2, W2 - .2, 9)]
    sg += pane(.02, W2 - .02, 2.32, HS - .1, z - .06, see=.965)
    A.proto('shopfront', 'wall', 'wood', sf_, .5, 'box', 0, mass=95); A.proto('glass_shop', 'glass', 'glass', sg, .1, 'none')
SW = 1.85; sh = [box(0, SW, 0, 2.7, FR - .14, FR - .11, SHUTTER, 0, {'-z': GALV}, seed=sd(0)).split('x', [.9]).split('y', [.5, 1.5]), box(0, .07, 0, 2.7, FR - .17, FR - .06, GALV, .005), box(SW - .07, SW, 0, 2.7, FR - .17, FR - .06, GALV, .005), box(0, SW, 2.7, HS, FR - .3, FR - .03, PAINT, .015, seed=sd(7)), box(0, SW, 0, .05, FR - .15, FR - .09, GALV, .005), box(.3, 1.3, 1.2, 1.45, FR - .11, FR - .106, PLASTIC, 0, {'+z': S('h_forrent', .0)}, seed=sd(0))]
0 if C_ else A.proto('shutter', 'wall', 'steel', drip(sh, 0, SW, 2.7, 1.6, .3) + [q.xf(t=(-.225, 1.55, FR + .05)) for q in signbox(.4, .8, .09, 'p_highball', .9, seed=sd(7))], .7, 'box', 0, mass=78)
EW = 1.9; en = [box(0, .12, 0, HS, ZF + .001, FR - .02, TILE_W, .008, seed=TS), box(EW - .12, EW, 0, HS, ZF + .001, FR - .02, TILE_W, .008, seed=TS), box(.12, EW - .12, 2.5, HS, ZF + .001, FR - .02, TILE_W, .008, seed=TS), box(.12, EW - .12, 0, .06, ZF + .001, FR + .05, KERB, .012),
                 box(.45, 1.25, 2.47, 2.5, ZF + .01, ZF + .12, PAINT, .004, {'-y': S(None, 1., BLANK, [0, 0, .8, .3])}, seed=sd(0))] + [q.xf(t=(EW + .225, 1.55, FR + .045)) for q in signbox(.34, .56, .08, 's_directory', .9, seed=sd(7))]
for c in en[-5:]:
    for f in c.f:
        if f.lay == SIGN: u0, _, u1, _ = ATLAS['s_directory']; m = (u0 + u1) / 2; f.A[:, 6] = (f.A[:, 6] - u0) * .5 + (m if C_ else u0)
A.proto('entrance', 'wall', 'tile', en, 1., 'box', 4)
for x in ((-5.275, 3.875) if C_ else (-5.275, -.325, 3.875)):
    for y in (y0, y0 + 1.57): A.put('pier', (x, y, 0))
for x in ([-5.05 + W2 * i for i in range(3)] if C_ else (-5.05, -2.8)): A.put('shopfront', (x, y0, 0)); A.put('glass_shop', (x, y0, 0))
0 if C_ else A.put('shutter', (-.1, y0, 0)); A.put('entrance', (1.75, y0, 0))
ev = [box(-1.2, 1.2, 0, 2.6, -.1, 0, IWALL, .006, seed=sd(6)).split('y', [.3, 2.2]), box(-.95, -.05, 0, 2.1, 0, .02, CAR, .004, seed=sd(2)), box(-.5, -.49, .01, 2.09, .02, .023, RUBBER, 0), box(-1.02, .02, 2.1, 2.2, 0, .04, CAR, .004, seed=sd(3)), box(-1.02, -.95, 0, 2.1, 0, .04, CAR, .004, seed=sd(3)), box(-.05, .02, 0, 2.1, 0, .04, CAR, .004, seed=sd(3)),
      box(.14, .26, 1.0, 1.25, 0, .015, GALV, .004), box(.18, .22, 1.12, 1.16, .015, .02, BLANK, 0, em=1.)] + [box(.4 + (i % 3) * .24, .4 + (i % 3) * .24 + .23, .9 + (i // 3) * .16, .9 + (i // 3) * .16 + .15, 0, .06, CAR, 0, seed=sd(2)) for i in range(9)] + [box(.42 + (i % 3) * .24, .52 + (i % 3) * .24, 1.0 + (i // 3) * .16, 1.02 + (i // 3) * .16, .06, .062, PLASTIC, 0, seed=sd(0)) for i in range(9)] + [box(-1.2, 1.2, -.0, .012, 0, 1.75, KERB, 0).detail(), box(.5, .9, 1.5, 2.1, 0, .012, PLASTIC, 0, {'+z': S('p_live', .12)}, seed=sd(0)), box(-1.18, -1.05, .1, .75, .0, .16, PAINT, .012, seed=sd(3)).detail()]
A.proto('evwall', 'wall', 'wood', ev, .7, 'box', 4, cap=IWALL); A.put('evwall', (2.75, y0, 5.2))
if not C_:
    aw = [prism([(FR + .02, 3.3), (FR + 1.15, 2.78), (FR + 1.15, 2.76), (FR + .02, 3.28)], 'x', -2.3, 2.3, FABRIC, sd(6)).split('x', [-1.15, 0, 1.15])] + [box(-2.3 + i * .23, -2.3 + i * .23 + .225, 2.56 + .02 * (i % 2), 2.77, FR + 1.14, FR + 1.15, FABRIC, 0, seed=sd(6 if i % 2 else 4)) for i in range(20)]
    aw += [tube([(x, 3.27, FR), (x, 2.75, FR + 1.13)], .014, 5, GALV) for x in (-2.28, -1.15, 0, 1.15, 2.28)] + [tube([(-2.28, 2.75, FR + 1.13), (2.28, 2.75, FR + 1.13)], .016, 5, GALV)] + [tube([(x, 2.6, FR), (x, 2.75, FR + 1.1)], .012, 5, GALV) for x in (-2.28, 2.28)]
    
if C_:
    A.proto('fascia', 'sign', 'plastic', signbox(6.7, .72, .2, 'f_conbini', 1., seed=sd(0)), .3, mass=88); A.put('fascia', (-1.65, 3.72, FR + .12), 0, 1); A.protos['fascia'].comps += [q.xf(t=(4.35, .03, -.04) - A.protos['fascia'].c) for q in signbox(1.6, .4, .12, 'h_seitai', .9, seed=sd(0))]
else:
    A.proto('fascia', 'sign', 'plastic', signbox(4.6, .575, .22, 'f_ramen', 1., seed=sd(5)), .3, mass=60); A.put('fascia', (-2.8, 3.82, FR + .13), 0, 1)
    nr = [box(-.98 + i * .49, -.98 + i * .49 + .48, 0, .46, FR + .02 + .008 * (i % 2), FR + .026 + .008 * (i % 2), FABRIC, 0, {'+z': S(None, .25, SIGN, [ATLAS['h_noren'][0] + (ATLAS['h_noren'][2] - ATLAS['h_noren'][0]) * k for k in (0,)] and [ATLAS['h_noren'][0] + (ATLAS['h_noren'][2] - ATLAS['h_noren'][0]) * i / 4, ATLAS['h_noren'][1], ATLAS['h_noren'][0] + (ATLAS['h_noren'][2] - ATLAS['h_noren'][0]) * (i + 1) / 4, ATLAS['h_noren'][3]])}, seed=sd(3)) for i in range(4)] + [cyl((-1.1, .47, FR + .03), (1.1, .47, FR + .03), .014, 6, WOOD, seed=sd(4))]
    A.proto('awning', 'prop', 'fabric', aw + [q.xf(t=(-1.12, 1.78, 0)) for q in nr], .2, mass=40); A.put('awning', (-2.8, y0, 0))
    A.proto('lantern', 'prop', 'fabric', [lathe([(.07, -.27, WOOD, 0, sd(7)), (.1, -.27, WOOD, 0, sd(7)), (.1, -.24, FABRIC, .5), (.17, -.17, FABRIC, .85), (.2, -.03, FABRIC, 1.), (.2, .05, FABRIC, 1.), (.17, .17, FABRIC, .85), (.1, .24, WOOD, 0, sd(7)), (.1, .27, WOOD, 0, sd(7)), (0, .27, WOOD, 0, sd(7))], n=14, lay=FABRIC, seed=sd(2)), cyl((0, .27, 0), (0, .5, 0), .006, 4, GALV), lathe([(0, -.265), (.07, -.27)], n=8, lay=BLANK, em=.9)], .05, 'hull', mass=1.2)
    for x in (-5.1, -.5): A.put('lantern', (x, 2.3, FR + .5))

# ---- 袖看板 ----
sx, w = -5.1, 1.18
if C_:
    for i, k in enumerate(('izakaya', 'fortune', 'sauna')): A.proto('sode_' + k, 'sign', 'plastic', signbox(1.0, 4.0, .28, 'v_' + k, 1., seed=sd(5), ax='x', flick=k == 'sauna'), .35, mass=165); A.put('sode_' + k, (sx, 6.7 + i * 4.14, FR + .75), 0, 1 + i)
else:
    for j, ks in enumerate((('kissa', 'karaoke'), ('mahjong', 'dental'), ('english',))):  # 两块一组
        A.proto('sode_' + ks[0], 'sign', 'plastic', [q.xf(t=(0, 1.24 * m, 0)) for m, k in enumerate(ks) for q in signbox(w, w, .3, 's_' + k, 1., ax='x', flick=k == 'mahjong')], .35, chunks=4, mass=62 * len(ks)); y_ = 5.2 + j * 2.48; A.put('sode_' + ks[0], (sx, y_, FR + .85), 0, 1 + int((y_ - F[1]) / H))
    A.proto('sode_top', 'sign', 'plastic', signbox(1.0, 4.0, .3, 'v_ramen', 1., ax='x'), .35, mass=170); A.put('sode_top', (sx, 13.05, FR + .85), 0, 3)
A.proto('sode_pole', 'prop', 'steel', [box(-.04, .04, 0, 3.6, -.04, .04, GALV, .006)] + [box(-.03, .03, y, y + .06, -.26 - .0, -.04, GALV, 0) for y in (.3, 1.8, 3.3)] + [tube([(.05, -.0, .0), (.05, 3.6, .0)], .012, 5, PLASTIC, sd(1)), box(-.06, .06, 2.4, 2.55, .04, .1, PAINT, .006, seed=sd(7)), tube([(0, 3.2, .04), (0, 3.25, .5)], .009, 4, GALV)], .8, mass=48)
for y in (4.5, 8.1, 11.7): A.put('sode_pole', (sx, y, FR + .19 + .045), 0, 1 + int((y - F[1]) / H))

# ---- 右侧外挂钢楼梯：平台在 z=-1.2 附近，一层先上 0.6 米混凝土台 ----
X0, zt = 4.27, 1.2
A.proto('stair_base', 'stair', 'concrete', [box(0, 1.4, 0, .75, -1.25, 0, CON, .015), box(0, .7, 0, .5, 0, .28, CON, .012), box(0, .7, 0, .25, .28, .56, CON, .012)], 2., 'box', 4)
A.proto('flight', 'stair', 'steel', flight(), 1.4, 'box', 0, mass=135)
A.proto('land_f', 'stair', 'steel', landing(1.38, 1.2, 0, rail='+x +z', posts=0), 1.5, 'box', 0, mass=120)
A.proto('land_h', 'stair', 'steel', landing(1.38, 1.1, 0, rail='+x -z', posts=0), 1.5, 'box', 0, mass=115)
A.proto('stair_post', 'stair', 'steel', [box(1.28, 1.38, -3.2, -.13, z, z + .1, PAINT, .008, seed=sd(5)) for z in (-1.1, -.1)] + [tube([(1.33, -.2, -.05), (1.33, -3.1, -1.05)], .018, 4, PAINT, sd(5))], 1.8, 'box', 0, mass=92)
zl = zt - 1.2; RUN = 8 * .26; A.put('stair_base', (X0, 0, zt), 0, 0, True)
for f in range(n):
    y = F[1] - H + H * f
    A.put('flight', (X0, y, zl), 0, f); A.put('land_h', (X0, y + 1.6, zl - RUN), 0, f); A.put('stair_post', (X0, y + 1.6, zl - RUN), 0, f, f == 0)
    A.put('flight', (X0 + 1.38, y + 1.6, zl - RUN), 180, f); A.put('land_f', (X0, y + H, zt), 0, f + 1); A.put('stair_post', (X0, y + H, zt), 0, f, False)

# ---- 侧面、背面设备 ----
cb = lambda x: tube([(x, y, .03 + .012 * math.sin(y * 3 + x * 40)) for y in np.linspace(0, H, 4)], .012, 4, RUBBER)
for k, m in ((0, 40), (1, 78), (2, 34)): A.proto(('ac', 'ac_2', 'ac_old')[k], 'prop', 'steel', acunit(k) + [q.detail() for q in bracket()], .4, 'box', 2, mass=m)
RA = np.random.default_rng(31 + C_)
def ac(x, y, z, yaw, f, k=None):
    k = int(RA.choice([0, 0, 1, 2, 2])) if k is None else k; R = rot('y', yaw); q = np.array([x, y, z]) + R @ [RA.uniform(-.28, .28), 0, .2]; A.put(('ac', 'ac_2', 'ac_old')[k], q, yaw, f);
for f in range(1, n):  # 左墙第 0、2、5 列没有窗
    for i in (0, 2, 5) if f % 2 else (0, 2, 3):
        if RA.random() > (.38 if C_ else .28): ac(-5.65, F[f] + .35 + RA.uniform(0, .7), -7.2 + 2.4 * i + (.72 if i == 0 else 1.2), -90, f)
    for i in (1, 3):
        if RA.random() > .35: ac(4.1 - 2.4 * i - 1.2, F[f] + .35 + RA.uniform(0, .6), -7.2, 180, f)
A.proto('duct', 'prop', 'steel', duct(H) + [cb(x) for x in (.28, .31, .345)], .4, 'box', 0, mass=34); A.proto('pipe', 'prop', 'plastic', pipe(H), .2, 'box', 0, mass=7)
for f in range(1, n + 1): A.put('duct', (-5.65, F[f] - 1.0, -5.12), -90, min(f, n - 1))
A.proto('duct_fan', 'prop', 'steel', [box(-.35, .35, 0, .7, -.05, .65, GALV, .015, seed=sd(6)), cyl((0, .35, .65), (0, .35, .95), .27, 14, GALV), lathe([(.25, 0), (0, 0)], (0, .35, .951), 'z', 14, RUBBER)] + [box(-.27, .27, y, y + .012, .952, .96, GALV, 0) for y in (.15, .25, .35, .45, .55)], .5, 'box', 0, mass=60); A.put('duct_fan', (-5.65, F[n] - 1.0 + H, -5.12), -90, n)
for f in range(1, n + 1):
    for x, z, yw in ((-5.65, 6.9, -90), (-5.65, -.12, -90), (-1.0, -7.2, 180)): A.put('pipe', (x, F[f] - H - .73, z), yw, f - 1)
A.proto('meters', 'prop', 'steel', [k for i in range(3) for k in (box(-.6 + i * .42, -.6 + i * .42 + .3, .95, 1.4, .02, .16, PAINT, .015, seed=sd(6)), box(-.54 + i * .42, -.54 + i * .42 + .18, 1.18, 1.34, .16, .165, PLASTIC, 0, seed=sd(2)))] + [tube([(-.8, .1, .06), (-.8, .8, .06), (.75, .8, .06)], .02, 6, PAINT, sd(2))] + [tube([(-.45 + i * .42, .8, .06), (-.45 + i * .42, .95, .06)], .014, 5, PAINT, sd(2)) for i in range(3)] + [box(.8, 1.2, .9, 1.7, 0, .18, PAINT, .012, seed=sd(6))], .3, mass=30)
A.put('meters', (-5.65, .15, 3.6), -90, 0); A.put('meters', (2.0, .15, -7.2), 180, 0)

# ---- 室内 ----
A.proto('ceil', 'prop', 'concrete', ceiling(4.48, 4.38, seed=sd(0)), .2, 'box', 4, mass=95); PZ = 3.8
def part(name, w):
    c = [box(-w / 2, -.4, 0, 2.5, -.05, .05, IWALL, 0, seed=sd(1)).split('y', [.4, 2.1]), box(.5, w / 2, 0, 2.5, -.05, .05, IWALL, 0, seed=sd(1)).split('y', [.4, 2.1]), box(-.4, .5, 2.1, 2.5, -.05, .05, IWALL, .0, seed=sd(1)), box(-.44, -.36, 0, 2.1, -.065, .065, WOOD, 0, seed=sd(4)), box(.46, .54, 0, 2.1, -.065, .065, WOOD, 0, seed=sd(4)), box(-.44, .54, 2.1, 2.17, -.065, .065, WOOD, 0, seed=sd(4))]
    A.proto(name, 'wall', 'wood', c, .35, 'box', 4, mass=140)
part('part', 3.86)
CX, CZ = [-2.95, 1.55], [-4.5, 0, 4.5]
for f in range(n):
    yc = F[f + 1] - .16 - .5 - .045
    for x in CX:
        for z in CZ:
            A.put('ceil', (x, yc, z), 0, f)
            for lx in (-1.1, 1.1): A.lamps.append(((x + lx, yc - .06, z), 2.4 if C_ and f == 0 else 1.1))
    d = yc - F[f] - 2.52
    A.put('part', (CX[0], F[f], -2.25), 0, f); A.put('part', (CX[1], F[f], -2.25), 0, f); A.put('part', (-.7, F[f], -4.5), 90, f)
furniture(A, ('f_table', 'f_desk', 'f_shelf') + (() if C_ else ('f_counter',))); T = lambda p, x, z, f, yaw=0: A.put(p, (x, F[f], z), yaw, f)
if C_:
    r_ = np.random.default_rng(17); A.proto('gondola', 'prop', 'steel', gondola(r_), .5, 'box', 3, mass=130, bend=16); A.proto('cooler', 'prop', 'steel', coolers(r_, 4), .7, 'box', 3, mass=330, bend=12)
    till = [box(-1.1, 1.1, 0, .92, -.3, .3, PANEL, .01, {'+z': PLASTIC}, seed=sd(0)), box(-1.15, 1.15, .92, .96, -.34, .36, PLASTIC, .008, seed=sd(7)), box(-.75, -.35, .96, 1.28, -.12, .02, PLASTIC, .012, seed=sd(2)), box(.25, .65, .96, 1.28, -.12, .02, PLASTIC, .012, seed=sd(2)), box(.72, 1.1, .96, 1.42, -.2, .26, CAR, .01, {'+z': pack(9, .5)}, seed=sd(2)), box(-1.1, 1.1, .3, .75, .30, .302, PLASTIC, 0, {'+z': sub('f_conbini', .0, .1, .55, .9, .05)}, seed=sd(0)), box(-1.1, 1.1, 1.2, 2.3, -1.15, -1.12, PANEL, 0, seed=sd(0))] + goods(r_, -1.05, 1.05, 1.25, -1.1, -.95, .16) + goods(r_, -1.05, 1.05, 1.55, -1.1, -.95, .16) + goods(r_, -1.05, 1.05, 1.85, -1.1, -.95, .16)
    A.proto('till', 'prop', 'plastic', till, .5, 'box', 3, mass=95); T('gondola', -3.4, 3.55, 0, 90); T('gondola', -1.75, 3.55, 0, 90); T('cooler', -3.55, -1.55, 0); T('gondola', -3.0, 1.0, 0); T('till', .55, 4.3, 0, -90); T('f_shelf', -5.25, 4.0, 0, 90); T('f_shelf', -5.25, 2.6, 0, 90)
else: T('f_counter', -2.9, 3.6, 0); T('f_table', -4.2, 5.75, 0); T('f_table', -1.7, 5.75, 0); T('f_shelf', -4.6, 1.0, 0); T('f_table', -4.2, -.2, 0)
for x, z in ((-4.2, 5.6), (1.9, 5.6), (-4.0, .6))[:2 if C_ else 3]: T('f_table', x, z, 1)
T('f_table', 1.6, 1.2, 1) if C_ else T('f_counter', 1.6, 1.2, 1, 180)
for x, yw in ((-3.8, 0), (-1.8, 0), (1.6, 0)): C_ or T('f_table', x, 3.4, 2); T('f_table', x, 5.6, 2)
for x, z in ((-3.9, 5.2), (1.7, 5.2), (1.7, 1.2)): T('f_table', x, z, 3)
T('f_desk', 1.6, 5.2, 4); T('f_shelf', 3.6, 0, 4, -90); T('f_desk', -2.0, 1.0, 4); T('f_shelf', -2.6, -2.1, 4)
for x, z in ((-4.1, 5.0), (-1.9, 5.0), (1.8, 5.0), (-4.1, 1.0), (1.8, 1.0)): T('f_desk', x, z, 5)
T('f_shelf', -5.2, 0, 5, 90)

# ---- 屋顶 ----
Y = F[n]
pw = lambda w, h: [box(0, w, 0, h, -.15, 0, PLASTER, .012, {'-z': PLASTER}, flat='+x -x', seed=PS).split('x', grid3(0, w, .5)).split('y', [h - .3]), box(0, w, h, h + .04, -.15, .03, GALV, .006, flat='+x -x')]
A.proto('parapet', 'wall', 'concrete', drip(pw(4.8, 1.21), 0, 4.8, 1.2, 1.1, .4), 1., 'box', 6, grid_bars(4.8, 1.2, -.075, 8, 3), bar_r=.006)
for i in range(3): A.put('parapet', (-5.65, Y - .16, -7.2 + 4.8 * i), -90, n); A.put('parapet', (4.25, Y - .16, 7.2 - 4.8 * i), 90, n)
for i in range(2): A.put('parapet', (4.1 - 4.8 * i, Y - .16, -7.2), 180, n)
# 水箱
tk = [box(-1, 1, .7, 2.5, -.8, .8, PANEL, .02, seed=sd(6))] + [box(-1.02, 1.02, y, y + .035, -.82, .82, PANEL, 0, seed=sd(6)) for y in (1.28, 1.88)] + [box(x - .017, x + .017, .7, 2.5, -.82, .82, PANEL, 0, seed=sd(6)) for x in (-.5, 0, .5)] + [box(-1.02, 1.02, .7, 2.5, z - .017, z + .017, PANEL, 0, seed=sd(6)) for z in (-.27, .27)]
tk += [box(-1.05, 1.05, .56, .7, z - .05, z + .05, PAINT, 0, seed=sd(7)) for z in (-.75, 0, .75)] + [box(x - .05, x + .05, 0, .56, z - .05, z + .05, PAINT, 0, seed=sd(7)) for x in (-.95, .95) for z in (-.75, .75)] + [cyl((.5, 2.5, .3), (.5, 2.58, .3), .3, 12, PANEL, seed=sd(6)), tube([(1.0, .9, .4), (1.2, .9, .4), (1.2, .05, .4), (1.2, .05, 1.4)], .04, 7, GALV)] + [tube([(x, .1, -.86), (x, 2.6, -.86)], .015, 4, GALV) for x in (-.8, -.5)] + [tube([(-.8, y, -.86), (-.5, y, -.86)], .01, 4, GALV) for y in np.arange(.35, 2.5, .3)]
0 if C_ else A.proto('tank', 'prop', 'steel', tk, .6, 'box', 4, mass=3200, brk='vor', cap=PANEL); 0 if C_ else A.put('tank', (-3.6, Y, -4.6), 0, n)
# 楼梯间小屋
HX, HZ = (-4.9, -3.8) if C_ else (.6, -2.4)
A.put('wall_d', (HX, Y, HZ), 0, n); A.put('wall_2', (HX + 2.4, Y, HZ - 2.4), 180, n); A.put('wall', (HX, Y, HZ - 2.4), -90, n); A.put('wall_3', (HX + 2.4, Y, HZ), 90, n)
ant = [tube([(0, 0, 0), (0, 3.4, 0)], .022, 5, GALV)] + [tube([(-.5, 3.1 - .0 * i, .0), (.7, 3.1, 0)], .012, 4, GALV) for i in range(1)] + [tube([(-.45 + i * .14, 3.1, -.3 + .012 * i), (-.45 + i * .14, 3.1, .3 - .012 * i)], .005, 3, GALV) for i in range(9)] + [tube([(0, 2.2, 0), (d[0], 0, d[1])], .004, 3, GALV, ends=False) for d in ((1, 1), (-1, 1), (0, -1.3))]
A.proto('ph_roof', 'slab', 'concrete', [box(-1.35, 1.35, 0, .15, -1.35, 1.35, CON, .015, {'+y': ROOF})] + [q.xf(t=(.6, .15, 0)) for q in ant], 1.2, 'box', 5); A.put('ph_roof', (HX + 1.2, Y + 3.2, HZ - 1.2), 0, n)
# 空调和变电箱
for i, (x, z, k) in enumerate(((3.3, -1.2, 1), (3.35, -2.3, 1), (3.2, -3.5, 0), (-1.2, -5.6, 2)) if C_ else ((-4.6, .8, 0), (-3.55, .84, 0), (-2.5, .8, 1), (-1.2, .75, 2))): A.put(('ac', 'ac_2', 'ac_old')[k], (x, Y + .34, z), 90 if C_ and i < 3 else 0, n)
if C_:  # 圆水箱、晾衣架、盖着蓝布的杂物
    rt = [lathe([(0, .55), (.95, .55), (1.0, .60), (1.0, 1.95), (.93, 2.08), (.35, 2.22), (0, 2.24)], n=22, lay=PANEL, seed=sd(6))] + [lathe([(1.005, y), (1.025, y + .02), (1.005, y + .04)], n=22, lay=PANEL, seed=sd(6)) for y in (.95, 1.5)] + [box(x - .05, x + .05, 0, .55, zz - .05, zz + .05, PAINT, 0, seed=sd(7)) for x in (-.6, .6) for zz in (-.6, .6)] + [tube([(.9, .75, 0), (1.25, .75, 0), (1.25, .05, 0), (1.25, .05, 1.3)], .035, 6, PAINT, sd(7)), tube([(-.15, .3, 1.02), (-.15, 2.1, 1.04)], .014, 4, CAR, sd(2)), tube([(.15, .3, 1.02), (.15, 2.1, 1.04)], .014, 4, CAR, sd(2))] + [tube([(-.15, y, 1.02), (.15, y, 1.02)], .010, 4, CAR, sd(2)) for y in np.arange(.45, 2.1, .3)]
    A.proto('tank', 'prop', 'steel', rt, .6, 'box', 3, mass=2600, bend=18) if 'tank' not in A.protos else None; A.put('tank', (1.6, Y, -5.1), 0, n)
    q_ = np.random.default_rng(9); dry = [tube([(x, 0, zz), (x, 1.9, zz * .15), (x, 0, -zz)], .018, 6, CAR, sd(2)) for x in (-1.3, 1.3) for zz in (.5,)] + [tube([(-1.45, 1.86, d_), (1.45, 1.86, d_)], .014, 6, CAR, sd(2)) for d_ in (-.07, .07)]
    for i, (x0, w_, ln_, c_) in enumerate(((-1.15, .55, 1.0, 0), (-.5, .42, .7, 3), (.0, .6, 1.15, 4), (.72, .4, .65, 7))):
        zz = .07 if i % 2 else -.07; g_ = lambda x, y, p=i: zz + .03 * math.sin(x * 9 + p) * (1.86 - y); X = np.linspace(x0, x0 + w_, 5); Y_ = np.linspace(1.86 - ln_, 1.86, 5); sh_ = [np.array([(a, c, g_(a, c)), (b, c, g_(b, c)), (b, d_, g_(b, d_)), (a, d_, g_(a, d_))]) for a, b in zip(X[:-1], X[1:]) for c, d_ in zip(Y_[:-1], Y_[1:])]
        for q in sh_: dry += [card(q, FABRIC, None, sd(c_), both=True)]
    A.proto('laundry', 'prop', 'fabric', dry, .1, 'box', 2, mass=14, bend=40); A.put('laundry', (-2.6, Y, .6), 20, n)
    X, Z = np.linspace(-1, 1, 9), np.linspace(-.7, .7, 7); hgt = lambda i, j: 0 if i in (0, 8) or j in (0, 6) else .55 + .25 * math.sin(i * 1.3) * math.cos(j * 1.7) + q_.uniform(-.05, .05); Hq = [[hgt(i, j) for j in range(7)] for i in range(9)]; P_ = lambda i, j: np.array([X[i] * (1.08 if i in (0, 8) else 1), Hq[i][j], Z[j] * (1.08 if j in (0, 6) else 1)])
    import vehicles as V_
    tp = V_.soup(V_.smooth([np.array([P_(i, j), P_(i, j + 1), P_(i + 1, j + 1), P_(i + 1, j)]) for i in range(8) for j in range(6)], 50), PLASTIC, sd(4)); A.proto('tarp', 'prop', 'fabric', [tp, box(-.8, .8, 0, .4, -.5, .5, WOOD, 0, seed=sd(4)).detail()] + [box(x - .10, x + .10, 0, .12, z - .10, z + .10, CON, .01) for x, z in ((-1.1, .5), (1.12, -.3), (.2, .82))], .2, 'box', 0, mass=70, brk='keep'); A.put('tarp', (-3.6, Y, 3.2), 8, n)
if not C_: A.proto('cubicle', 'prop', 'steel', [box(-.9, .9, .1, 2.0, -.5, .5, PAINT, .02, seed=sd(6)), box(-.92, .92, 2.0, 2.08, -.54, .54, PAINT, .01, seed=sd(7)), box(-.85, .85, 0, .1, -.45, .45, CON, 0), box(-.02, .02, .2, 1.9, .5, .506, RUBBER, 0), box(.1, .16, 1.0, 1.2, .5, .53, GALV, .004), box(-.7, -.3, 1.4, 1.7, .5, .505, PLASTIC, 0, {'+z': S(None, 0., SIGN, [ATLAS['s_utility'][0] + .005, ATLAS['s_utility'][1] + .084, ATLAS['s_utility'][0] + .059, ATLAS['s_utility'][1] + .119])})], .7, mass=900); A.put('cubicle', (3.0, Y, .6), -90, n)
# 广告架：2:1，两块面板加三榀桁架
BW, BH = 3.6, 3.6; yb = Y + 1.45; zb_ = 6.3
spot = [tube([(0, 0, 0), (0, -.1, .3), (0, -.12, .9)], .02, 5, PAINT, sd(5)), box(-.14, .14, -.2, -.08, .84, 1.0, PAINT, .01, {'-z': S(None, 1., BLANK, [0, 0, .2, .1])}, seed=sd(5)).detail()]
bill = [box(s_ * BW / 2 - BW / 2, s_ * BW / 2 + BW / 2, 0, BH, -.12, 0, PAINT, .01, {'+z': S(k, .8)}, flat='+x -x', hide='-x' if s_ > 0 else '+x', seed=sd(5)) for s_, k in ((-1, 's_bill_l'), (1, 's_bill_r'))] + [box(x - .03, x + .03, 0, BH, -.18, -.12, GALV, 0) for x in (-3.4, -1.7, 0, 1.7, 3.4)] + [tube([(-3.6, y, -.24), (3.6, y, -.24)], .05, 4, PAINT, sd(7)) for y in (.05, 1.85, 3.55)] + [q.xf(t=(x, 0, 0)) for x in (-2.7, 0, 2.7) for q in spot]
if C_: bill[:2] = [box(-3.2, 3.2, 0, 3.2, -.12, 0, PAINT, .01, {'+z': S(None, 1., SCREEN, [0, 0, 1, 1])}, seed=sd(5)), box(-3.3, 3.3, 3.2, 3.3, -.14, .08, PAINT, .01, seed=sd(5))]
if not C_:  # 正面大牌：YOLOW92，8.6x4.3 米，挂在顶层窗前、压过女儿墙一截，开局一抬眼就是它
    BK = 4.3 / 3.6; BW = BH = 4.3; yb = Y - 2.8; zb_ = FR + .42; bx = [-3.4 * BK, -1.7 * BK, 0, 1.7 * BK, 3.4 * BK]
    bill = [box(s_ * BW / 2 - BW / 2, s_ * BW / 2 + BW / 2, 0, BH, -.12, 0, PAINT, .01, {'+z': S(k, .8)}, flat='+x -x', hide='-x' if s_ > 0 else '+x', seed=sd(5)) for s_, k in ((-1, 's_bill_l'), (1, 's_bill_r'))] + [box(x - .03, x + .03, 0, BH, -.18, -.12, GALV, 0) for x in bx] + [tube([(-BW, y, -.24), (BW, y, -.24)], .05, 4, PAINT, sd(7)) for y in (.06, BH / 2, BH - .06)]
    bill += [box(-BW - .05, BW + .05, y, y + .07, -.13, .05, PAINT, .008, seed=sd(7)).detail() for y in (-.07, BH)] + [box(x, x + .05, 0, BH, -.13, .05, PAINT, .008, seed=sd(7)).detail() for x in (-BW - .05, BW)]  # 收边的铁框
    bill += [tube([(x, .06, -.24), (x, .06, -.44)], .03, 4, GALV) for x in bx]  # 下沿顶在窗台墙上。灯箱自己亮，不装射灯：从街上仰看灯臂会挡住小字
ib = A.put('bill', (-.7, yb, zb_), 0, n) if A.proto('bill', 'sign', 'steel', bill, .6, 'box', 5, mass=620 if C_ else 780) else 0
def b_(a, b, r=.045): q = tube([a, b], r * 1.2, 4, PAINT, sd(7)); q.body = True; return q
tr = [b_((0, 0, -.24), (0, 5.0, -.24), .055), b_((0, 0, -2.2), (0, 4.6, -.24), .05), b_((0, 2.5, -.24), (0, 2.45, -1.1)), b_((0, 2.45, -1.15), (0, .02, -.24)), box(-.2, .2, 0, .06, -.45, -.05, CON, 0), box(-.2, .2, 0, .06, -2.4, -2.0, CON, 0)]
if not C_:  # 架子立在女儿墙里侧，两根横担跨过墙顶抓住大牌
    tr = [b_((0, 0, 0), (0, 1.46, 0), .055), b_((0, 0, -1.7), (0, 1.32, 0), .05), b_((0, .66, 0), (0, .66, -.85)), box(-.2, .2, 0, .06, -.2, .2, CON, 0), box(-.2, .2, 0, .06, -1.9, -1.5, CON, 0)] + [tube([(0, y, -.05), (0, y, zb_ - .24 - 6.6)], .05, 4, PAINT, sd(7)) for y in (1.21, 1.4)]
A.proto('bill_truss', 'prop', 'steel', tr, 1.2, 'box', 0, mass=150)
for x in (-4.1, -1.9, .5, 2.7):
    q = A.put('bill_truss', (x, Y, zb_ if C_ else 6.6), 0, n)
    if not C_: A.link(ib, q, 7.5)

if C_: A.lights = [dict(pos=[-1.6, 2.6, 8.6], color=[.95, 1, .97], intensity=70, range=10), dict(pos=[2.6, 2.4, 7.4], color=[.95, 1, .95], intensity=20, range=6), dict(pos=[-5.1, 7, 8.4], color=[1, .85, .7], intensity=35, range=9), dict(pos=[-5.1, 14.5, 8.4], color=[1, .7, .45], intensity=25, range=9), dict(pos=[-.7, 23, 8.2], color=[.7, .85, 1], intensity=60, range=12)]
else: A.lights = [dict(pos=[-2.65, 2.4, 8.2], color=[1, .72, .42], intensity=60, range=9), dict(pos=[2.6, 2.4, 7.4], color=[.95, 1, .95], intensity=30, range=6), dict(pos=[-5.1, 8, 8.6], color=[1, .85, .75], intensity=70, range=12), dict(pos=[-5.1, 13, 8.6], color=[1, .35, .25], intensity=45, range=10), dict(pos=[-.7, 19.8, 9.2], color=[1, .8, .4], intensity=50, range=10)]
A.size = [11.6, 25.8, 14.4]; A.finish(5)
