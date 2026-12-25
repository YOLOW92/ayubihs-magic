# 褐砖格子窗（左 20 米）加白横线的玻璃体（右 10 米，靠路口一侧）。正面朝东
G0 = 20.; PWd = .9; WL = BAY - PWd; m = 5 / 3; TS = sd(4); SP = 1.35
spandrel('sp', WL, SP, TILE_BR, TS, -.06); pier('pr', PWd, H, TILE_BR, TS, 0., 4, .14); pier('prh', PWd / 2, H, TILE_BR, TS, 0., 3); window('wn', WL, H - SP - .035, 2, .20)
curtain('g', m, 1, sd(7), .05, GAP + .12, .30, spand=BLANK); curtain('h', m, 2, sd(7), .05, GAP + .12, .30, spand=BLANK, bev=0)
pier('blk', BAY, H, TILE_BR, TS, 0., 4); LEDF = (4, 5)
def bay(side, i, f, d=0.):
    y = F[f] - .5; u = BAY * i + PWd / 2; P('sp', side, u, y, f, d); win('wn', side, u, y + SP + .035, f, d)
for f in range(1, n):
    for i in range(4): bay('f', i, f) if f not in LEDF or i in (0, 3) else P('blk', 'f', BAY * (i + .5), F[f] - .5, f)
    for i in range(5):
        if f in LEDF and i == 2: continue
        h_ = i in (0, 4) or f in LEDF; P('prh' if h_ else 'pr', 'f', BAY * i + ((PWd / 4) * (1 if i in (0, 3) else -1) if h_ else 0), F[f] - .5, f)
    if f < LOW: row('g', 'f', G0, m, 6, f, .12)
    else: row('h', 'f', G0, 2 * m, 3, f, .12)
    if f >= EXP:
        row('h', 'r', 0, 2 * m, 3, f, GAP + .12)
        for i in (2, 3): bay('r', i, f, GAP)
        for s, k in (('l', 4), ('b', 6)):
            for i in range(k): bay(s, i, f, GAP)
        for s, L_ in (('r', (10.225, 15, 19.775)), ('l', (.225, 5, 10, 15, 19.775)), ('b', (.225, 5, 10, 15, 20, 25, 29.775))):
            for u in L_: P('pr' if u == round(u) else 'prh', s, u, F[f] - .5, f, GAP)
post('cp', .22, -.36, .24, PANEL, sd(7)); post('cq', .40, -.25, .02, PANEL, sd(7))
for f in range(1, n): P('cp', 'f', G0 - .02, F[f] - .5, f); P('cp', 'f', W + .02, F[f] - .5, f, .0); f >= EXP and (P('cq', 'f', W + .2, F[f] - .5, f), P('cq', 'f', -.16, F[f] - .5, f))
q = screen('f', 5., 13.7, 10., 5., 4, 2, .46, 4, .8); A.lights.append(dict(pos=q, color=[.7, .82, 1.], intensity=90, range=20))
# 女儿墙
spandrel('para', BAY, 1.7, TILE_BR, TS, 0., GALV); A.proto('para_g', 'wall', 'steel', [box(0, BAY, 0, 1.55, -.22, .12, PANEL, .01, {'-z': PLASTER}, flat='+x -x', seed=WH_).split('x', [BAY / 2])], .8, 'box', 4, mass=300, bend=14)
for i in range(6): P('para' if i < 4 else 'para_g', 'f', BAY * i, F[n] - .5, n); P('para', 'b', BAY * i, F[n] - .5, n, GAP)
for i in range(4): P('para', 'l', BAY * i, F[n] - .5, n, GAP); P('para_g' if i < 2 else 'para', 'r', BAY * i, F[n] - .5, n, GAP)
roof(-6., -4., ((-1, 1), (2.5, 1), (6, 1), (9.5, 1), (2.5, -4), (6, -4), (-11.5, 1.5)))
for x in (3, 6.6, 10.2): A.put('louver', (x, Y, 6.8), 0, n)
# ---- 一层 ----
G1 = sd(4); pier('pier1', .7, HS + .36, TILE_W, G1, .03, 4); lintel('lin', BAY, PANEL, sd(5)); canopy('can', BAY, .8, PANEL, sd(5)); y1 = F[0] + HS
shopfront('sh_a', 4.3, .5, post_=(('p_hair', .22, 1.12, .9), ('p_live', 3.55, 1.12, .9))); shopfront('sh_w', 4.3, .3, sd(0), kick=.4, post_=(('p_travel', 3.55, 1.1, 1.0),)); shopfront('sh_r', 4.3, .7, sd(4), True, post_=(('p_menu', .22, 1.12, .95), ('p_izakaya', .85, 1.12, .95))); shutter('shut', 4.3)
for i in range(6): P('lin', 'f', BAY * i, y1, 0); P('can', 'f', BAY * i, y1, 0)
for i in range(7): P('pier1', 'f', min(max(BAY * i, .35), W - .35), F[0], 0)
for i, k in enumerate(('shut', 'sh_r', 'sh_a', 'sh_w', 'sh_a', 'sh_w')): P(k, 'f', BAY * i + .35, F[0], 0); k != 'shut' and P(k + '_g', 'f', BAY * i + .35, F[0], 0)
yf = y1 + .52; fascia('f_ramen', 4.3, 'f', 7.5, yf, .58, 1., seed=sd(4)); fascia('f_drug', 7.2, 'f', 16.7, yf + .17, .58, 1., seed=sd(6)); fascia('h_vintage', 3.0, 'f', 22.5, yf + .1, .58, .9, ratio=4.); fascia('f_kissa', 4.4, 'f', 27.4, yf, .58, .95)
sode(('v_izakaya', 's_karaoke', 'v_sauna', 's_english'), 'f', .75, 5.0, .02); sode(('v_drug', 's_seitai', 'v_billiard', 's_mahjong', 'v_meeting'), 'f', 19.5, 5.0, .02)
def film(face, em=.8): A.proto('fl_' + face, 'prop', 'plastic', [box(.05, 1.30, .12, .12 + 1.25 / 4, -.225, -.217, PLASTIC, 0, {'+z': S(face, em)}, seed=sd(0), hide='-z')], .15, 'box', 1, mass=3)
for face, f, us in (('h_mahjong', 1, (0, 1)), ('h_manga', 2, (0, 2, 3)), ('h_dental', 3, (1, 2)), ('h_english', 6, (0, 1, 2, 3))):
    film(face)
    for i in us: [P('fl_' + face, 'f', BAY * i + PWd / 2 + 1.37 * k, F[f] - .5 + SP + .035, f) for k in ((0, 1, 2) if f != 3 else (0, 2))]
ends('lr', EXP)
U_ = dict(桌='桌', 吧='吧', 沙='沙', 办='办公', 衣='衣', 仓='仓', 橱='橱', 店='店', 厅='厅')
for f, u_ in enumerate(('仓吧店厅衣桌', '沙沙桌仓桌桌', '桌衣桌仓衣衣', '办办仓办桌沙', '办仓仓办办办', '办办办仓办桌')): deck(f, [U_[k] for k in u_])
for f in range(LOW): parts(f, [('f', BAY * i) for i in ((1, 2, 4, 5) if f % 2 == 0 else (1, 3, 4))])
LT('f', 7.5, 2.3, 1.6, [1, .72, .42], 45, 9); LT('f', 17.5, 2.4, 1.7, [.92, 1, .97], 90, 12); LT('f', 27, 2.3, 1.6, [1, .8, .55], 45, 9); LT('f', 19.5, 9, 1.8, [.8, 1, .85], 40, 11)
A.size = [W, 41., D]
