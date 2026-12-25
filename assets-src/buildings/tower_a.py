# 玻璃幕墙带大屏。正面（南）和东侧临街，西、北两面贴着旁边的楼，EXP 层以上才露出来
m = 5 / 3; SCR = range(3, 6)
curtain('1', m, 1, DK, spand=BLANK); curtain('2', m, 2, DK, bev=0)
A.proto('back', 'wall', 'steel', [box(0, 2 * m, 0, H, -.16, -.02, PANEL, .006, {'-z': IWALL}, flat='+x -x', seed=DK).split('x', [m]), box(0, 2 * m, 0, .08, -GAP, -.16, GALV, 0), box(0, 2 * m, H - .5, H - .42, -GAP, -.16, GALV, 0)], .7, 'box', 3, mass=210, bend=16, cap=PANEL)
for f in range(1, LOW):
    row('1', 'f', 0, m, 12, f, skip=range(1, 11) if f in SCR else ()); row('1', 'r', 0, m, 12, f)
    if f in SCR: [P('back', 'f', m * (1 + 2 * i), F[f] - .5, f) for i in range(5)]
for f in range(LOW, n):
    for s in 'fr': row('2', s, 0, 2 * m, 6, f)
    if f >= EXP:
        for s in 'lb': row('2', s, 0, 2 * m, 6, f, GAP)
post('corner', .26, -.16, .13, PANEL, DK); post('corner2', .42, -.25, .12, PANEL, DK)
for f in range(1, n):
    P('corner', 'f', W, F[f] - .5, f); P('corner2', 'f', -.14, F[f] - .5, f); P('corner2', 'b', -.14, F[f] - .5, f, GAP if f >= EXP else 0.)
    if f >= EXP: P('corner2', 'l', -.14, F[f] - .5, f, GAP)
q = screen('f', m, 10.55, 10 * m, 5 * m, 8, 4, .46, 3, .3); A.lights.append(dict(pos=q, color=[.62, .8, 1.], intensity=150, range=26))
# 女儿墙、屋顶
A.proto('para', 'wall', 'steel', [box(0, 2 * m, 0, 1.75, -.22, 0, PANEL, .008, {'-z': PLASTER}, flat='+x -x', seed=DK).split('x', [m]), box(0, 2 * m, 1.75, 1.82, -.27, .06, PANEL, .008, flat='+x -x', seed=GR)] + [box(x - .028, x + .028, 0, 1.75, 0, .10, PANEL, 0, seed=DK, hide='-z -y +y') for x in (0, m)], .8, 'box', 4, mass=260, bend=14)
for i in range(6): [P('para', s, 2 * m * i, F[n] - .5, n, GAP if s in 'lb' else 0.) for s in 'frlb']
A.proto('para_c', 'wall', 'steel', [box(-.21, .21, 0, 1.84, -.25, .12, PANEL, .008, seed=DK)], .7, 'box', 2, mass=60, bend=14)
P('para_c', 'f', W - .08, F[n] - .5, n); P('para_c', 'f', -.14, F[n] - .5, n); P('para_c', 'b', -.14, F[n] - .5, n, GAP); P('para_c', 'l', -.14, F[n] - .5, n, GAP)
roof(-2.5, -4., ((-6.5, 5), (-3.2, 5), (.1, 5), (3.4, 5), (5.5, 1.5), (5.5, -2.), (5.5, -6)))
for x in (-8, -4.4, -.8, 2.8): A.put('louver', (x, Y, 7.4), 0, n)
for z in (6.5, 2.9, -.7, -4.3): A.put('louver', (7.8, Y, z), 90, n)
# ---- 一层 ----
G1 = sd(7); pier('pier1', .5, HS + .36, PANEL, G1, .04, 4); pier('pier1c', .62, HS + .36, PANEL, G1, .04, 4)
lintel('lin', BAY); lintel('lin_c', DP); canopy('can', BAY); canopy('can_c', DP); canopy('can_cc', DP + .85)
shopfront('sh_r', 4.3, .32, sd(4), True, post_=(('p_menu', 2.62, 1.12, .95), ('p_highball', 3.55, 1.12, .8))); shopfront('sh_a', 4.3, .5, post_=(('p_job', .2, 1.12, .8), ('p_travel', 3.6, 1.12, .9))); shopfront('sh_w', 4.3, .74, sd(0), kick=.45, post_=(('p_live', .22, 1.1, 1.0), ('p_movie', .82, 1.1, 1.0))); shopfront('sh_c', 4.83, .3, sd(5)); shutter('shut', 4.3)
y1 = F[0] + HS
for i in range(3): P('lin', 'f', BAY * i, y1, 0); P('can', 'f', BAY * i, y1, 0); P('lin', 'r', DP + BAY * i, y1, 0); P('can', 'r', DP + BAY * i, y1, 0)
P('lin_c', 'f', W - DP, y1, 0); P('lin_c', 'r', 0, y1, 0); P('can_cc', 'f', W - DP, y1, 0); P('can_c', 'r', 0, y1, 0)
for u in (BAY, 2 * BAY, 3 * BAY): P('pier1', 'f', u, F[0], 0)
P('pier1c', 'f', .10, F[0], 0); A.proto('pier1x', 'wall', 'tile', [box(-.27, .27, 0, HS + .36, -.27, .27, PANEL, .012, seed=G1).split('y', [1.6])], 1.3, 'box', 4, [((x, .03, z), (x, HS + .3, z)) for x in (-.18, .18) for z in (-.18, .18)], bar_r=.008); A.put('pier1x', (W / 2 - .23, F[0], D / 2 - .23), 0, 0)
for u in (DP, DP + BAY, DP + 2 * BAY): P('pier1', 'r', u, F[0], 0)
P('pier1', 'r', W - .25, F[0], 0)
shop('sh_r', 'f', .25); shop('sh_a', 'f', BAY + .25); shop('sh_w', 'f', 2 * BAY + .25); shop('sh_c', 'f', W - DP + .25); shop('sh_c', 'r', .52); shop('sh_a', 'r', DP + .25); shop('sh_w', 'r', DP + BAY + .25); P('shut', 'r', DP + 2 * BAY + .25, F[0], 0)
yf = y1 + .52
fascia('f_ramen', 4.3, 'f', 2.4, yf, .62, 1., seed=sd(4)); fascia('f_conbini', 6.4, 'f', 9.6, yf + .13, .62, 1., seed=sd(0)); fascia('f_kissa', 4.8, 'f', 17.0, yf + .03, .62, .9)
fascia('f_kissa', 4.4, 'r', 2.8, yf, .62, .9); fascia('h_vintage', 2.6, 'r', 12.9, yf + .07, .62, .9, ratio=4.); fascia('h_karaoke', 3.0, 'r', 17.6, yf + .1, .62, 1., ratio=4.)
sode(('v_karaoke', 's_izakaya', 's_bar', 'v_yakiniku', 's_dental', 'v_english'), 'r', 1.1, 5.0); sode(('s_seitai', 'v_manga', 's_mahjong', 'v_hair'), 'r', 18.6, 5.0)
# 楼上租户贴在玻璃上的字
def film(face, em=.8): A.proto('fl_' + face, 'prop', 'plastic', [box(.06, m - .06, 1.12, 1.12 + (m - .12) / 4, -.045, -.038, PLASTIC, 0, {'+z': S(face, em)}, seed=sd(0), hide='-z')], .15, 'box', 1, mass=3)
for face, s, f, us in (('h_kissa', 'f', 1, (0, 2, 5, 8, 11)), ('h_english', 'f', 2, (1, 4, 6, 9)), ('h_karaoke', 'r', 1, (3, 4, 7, 8)), ('h_seitai', 'r', 3, (1, 5, 9)), ('h_dental', 'r', 2, (2, 6))):
    film(face)
    for i in us: P('fl_' + face, s, m * i, F[f] - .5, f)
ends('lb', EXP)
deck(0, ('吧', '店', '店', '厅', '衣', '仓', '桌'))
for f, u_ in ((1, '桌桌吧沙沙桌桌'), (2, '办办桌衣衣桌办'), (3, '办仓办沙吧沙桌'), (4, '办办仓办桌办办'), (5, '沙办桌衣办办桌')): deck(f, [dict(桌='桌', 吧='吧', 沙='沙', 办='办公', 衣='衣', 仓='仓')[k] for k in u_])
for f in range(LOW): parts(f, [('f', BAY), ('f', 2 * BAY), ('r', DP + BAY), ('r', DP + 2 * BAY)] if f else [('f', BAY), ('r', DP + BAY), ('r', DP + 2 * BAY)])
LT('f', 2.4, 2.3, 1.6, [1, .72, .42], 45, 9); LT('f', 9.6, 2.4, 1.7, [.95, 1, .97], 80, 12); LT('f', 17, 2.3, 1.6, [1, .8, .55], 45, 9); LT('r', 1.1, 9, 1.8, [1, .55, .6], 45, 11); LT('r', 15, 3.6, 1.7, [1, .5, .75], 35, 9)
A.size = [W, 47., D]
