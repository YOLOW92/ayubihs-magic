# 米色砖百货。一层整排橱窗和雨棚，中段大面实墙挂布幅，上面规整的横窗。正面朝西
PWd = .8; WL = BAY - PWd; TS = sd(0); SP = 1.35; ST2 = sd(5)
spandrel('sp', WL, SP, TILE_BE, TS, -.05); pier('pr', PWd, H, TILE_BE, TS, 0., 4); pier('prh', PWd / 2, H, TILE_BE, TS, 0., 3); window('wn', WL, H - SP - .035, 1, .22)
spandrel('sp2', WL, .8, TILE_BE, ST2, -.05); window('wb', WL, H - .8 - .035, 1, .22, sd(5)); pier('pr2', PWd, H, TILE_BE, ST2, 0., 4); pier('prh2', PWd / 2, H, TILE_BE, ST2, 0., 3)
bl = [box(0, BAY, 0, H, -GAP, 0, TILE_BE, .004, {'-z': IWALL}, flat='+x -x +y -y', seed=TS, o=(0, H, 0)).split('x', [1.33, 2.67]).split('y', [1.6])] + [box(x - .09, x + .09, 0, H, 0, .16, TILE_BE, .008, hide='-z', flat='+y -y', seed=TS) for x in (.5, 1.5, 2.5, 3.5)]
A.proto('blk', 'wall', 'tile', bl, 1.1, 'box', 4, rb(BAY, H, -.1, 6, 5), bar_r=.007)
BLK = lambda f, i: 3 <= f <= 5 and 1 <= i <= 5
def bay(side, i, f, d=0., k=''):
    y = F[f] - .5; u = BAY * i + PWd / 2
    if k: P('sp2', side, u, y, f, d); win('wb', side, u, y + .835, f, d)
    else: P('sp', side, u, y, f, d); win('wn', side, u, y + SP + .035, f, d)
for f in range(1, n):
    k = '2' if f < 3 else ''
    for i in range(7): P('blk', 'f', BAY * i, F[f] - .5, f) if BLK(f, i) else bay('f', i, f, 0., k)
    for i in range(8):
        if 3 <= f <= 5 and 2 <= i <= 5: continue
        h_ = i in (0, 7) or 3 <= f <= 5; P(('prh' if h_ else 'pr') + k, 'f', BAY * i + ((PWd / 4) * (1 if i in (0, 6) else -1) if h_ else 0), F[f] - .5, f)
    if f >= EXP:
        for s, c_ in (('l', 4), ('r', 4), ('b', 7)):
            for i in range(c_): bay(s, i, f, GAP)
            for i in range(c_ + 1): P('pr' if 0 < i < c_ else 'prh', s, BAY * i + (0 if 0 < i < c_ else PWd / 4 if i == 0 else -PWd / 4), F[f] - .5, f, GAP)
pier('cnr', .30, H, TILE_BE, TS, 0., 3)
for f in range(1, n): f >= EXP and [P('cnr', 'f', u, F[f] - .5, f) for u in (-.135, W + .135)]
A.proto('corn', 'wall', 'tile', [box(0, BAY, -.16, .16, 0, .34, CON, .02, flat='+x -x', hide='-z', seed=ST2), box(0, BAY, -.30, -.16, 0, .20, CON, .012, flat='+x -x', hide='-z', seed=ST2)], .9, 'box', 4, mass=640)
for f in (3, 6): [P('corn', 'f', BAY * i, F[f] - .5, f) for i in range(7)]
spandrel('para', BAY, 2.0, TILE_BE, TS, 0., GALV)
for i in range(7): P('para', 'f', BAY * i, F[n] - .5, n); P('corn', 'f', BAY * i, F[n] + 1.0, n); P('para', 'b', BAY * i, F[n] - .5, n, GAP)
for i in range(4): P('para', 'l', BAY * i, F[n] - .5, n, GAP); P('para', 'r', BAY * i, F[n] - .5, n, GAP)
roof(-6., -3., ((-1, 1), (2.5, 1), (6, 1), (9.5, 1), (2.5, -4), (6, -4)))
# 屋顶广告架
BW = 3.6; bill = [box(s_ * BW / 2 - BW / 2, s_ * BW / 2 + BW / 2, 0, BW, -.12, 0, PAINT, .01, {'+z': S(k, .8)}, flat='+x -x', hide='-x' if s_ > 0 else '+x', seed=sd(5)) for s_, k in ((-1, 's_bill_l'), (1, 's_bill_r'))] + [box(x - .03, x + .03, 0, BW, -.18, -.12, GALV, 0) for x in (-3.4, -1.7, 0, 1.7, 3.4)] + [tube([(-3.6, y, -.24), (3.6, y, -.24)], .05, 4, PAINT, sd(7)) for y in (.05, 1.85, 3.55)]
A.proto('bill', 'sign', 'steel', bill, .6, 'box', 5, mass=620); A.put('bill', (7.6, Y + 1.7, 6.4), 0, n)
A.proto('truss', 'prop', 'steel', [tube([a, b], r, 4, PAINT, sd(7)) for a, b, r in (((0, 0, -.24), (0, 5.2, -.24), .06), ((0, 0, -2.2), (0, 4.9, -.24), .055), ((0, 2.5, -.24), (0, 2.45, -1.1), .05))], 1.2, 'box', 2, mass=150, bend=12)
for x in (4.4, 6.5, 8.7, 10.8): A.put('truss', (x, Y, 6.4), 0, n)
# 布幅、竖招牌
banner('p_live', 3.6, 7.2, 'f', 4.2, 10.7, .30, 4); banner('p_travel', 3.6, 7.2, 'f', 12.2, 10.7, .30, 4); banner('p_movie', 3.6, 7.2, 'f', 20.2, 10.7, .30, 4)
sode(('v_hotel', 's_kissa', 'v_hair', 's_dental', 'v_fortune'), 'f', .6, 5.0, .02); sode(('v_manga', 's_bar', 'v_yakiniku', 's_izakaya'), 'f', W - .6, 5.0, .02)
# ---- 一层 ----
pier('pier1', .7, HS + .36, TILE_BE, ST2, .06, 4); lintel('lin', BAY, PANEL, sd(2)); canopy('can', BAY, 1.25, PANEL, sd(2)); y1 = F[0] + HS
shopfront('sh_a', 3.3, .5, sd(6)); shopfront('sh_s', 3.3, -9., sd(6), kick=.32)
for i in range(7): P('lin', 'f', BAY * i, y1, 0); P('can', 'f', BAY * i, y1, 0)
for i in range(8): P('pier1', 'f', min(max(BAY * i, .35), W - .35), F[0], 0)
for i, k in enumerate(('sh_s', 'sh_a', 'sh_s', 'sh_a', 'sh_a', 'sh_s', 'sh_s')): shop(k, 'f', BAY * i + .35)
yf = y1 + .56; fascia('h_vintage', 3.0, 'f', 6., yf + .1, .9, .9, ratio=4.); fascia('f_kissa', 5.2, 'f', 14.0, yf + .05, .9, 1.); fascia('f_drug', 5.2, 'f', 22.5, yf + .05, .9, 1., seed=sd(6))
def film(face, em=.75): A.proto('fl_' + face, 'prop', 'plastic', [box(.06, 1.54, .10, .10 + 1.48 / 4, -.245, -.237, PLASTIC, 0, {'+z': S(face, em)}, seed=sd(0), hide='-z')], .15, 'box', 1, mass=3)
for face, f, us in (('h_english', 7, (1, 2, 5)), ('h_seitai', 6, (4, 6)), ('h_dental', 8, (0, 3))):
    film(face)
    for i in us: [P('fl_' + face, 'f', BAY * i + PWd / 2 + 1.6 * k, F[f] - .5 + SP + .035, f) for k in (0, 1)]
ends('lr', EXP)
U_ = dict(桌='桌', 吧='吧', 沙='沙', 办='办公', 衣='衣', 仓='仓', 橱='橱', 店='店', 厅='厅')
for f, u_ in enumerate(('橱衣橱厅衣橱橱', '衣衣衣桌衣衣衣', '衣桌衣衣衣桌衣', '仓衣衣仓衣衣仓', '桌仓桌桌仓桌吧', '沙桌仓吧桌桌沙')): deck(f, [U_[k] for k in u_])
for f in range(3, LOW): parts(f, [('f', BAY * i) for i in ((2, 4, 6) if f % 2 == 0 else (1, 3, 5))])
LT('f', 6, 2.4, 1.8, [1, .86, .66], 60, 10); LT('f', 14, 2.4, 1.8, [1, .86, .66], 70, 11); LT('f', 22.5, 2.4, 1.8, [.95, 1, .95], 60, 10); LT('f', 14, 14, 3, [1, .9, .8], 60, 16)
A.size = [W, 37.5, D]
