"""高架加站台：st_via（一跨 16 米）、st_via_s（第 3 跨，西墙开门洞、东站台板开楼梯洞）、st_end（站台收尾 4 米，其余普通高架）、
st_bench 四联椅、st_fence 固定栅、st_endrail 站台端栏杆。原点在两线中间的地面，-X 是西站台（1 番线），沿 Z 首尾相接，缝 2 厘米。
桥墩、横梁、纵梁、桥面直接用 rail.py 的原型。东边 x = 7.47 就是隔壁楼的墙，所以东站台外柱是贴着墙的细钢柱，也给东楼梯让出地方。"""
from common import *
from rail import rail_segment
D, H, PY, EDGE, CW = 6.6, 5.45, 8.21, 3.4, 12.11          # 桥面、横梁底、站台面、站台边、接触线
WY = .50                                                  # 西墙实心部分高出站台面多少：矮，广场上才看得见电车的窗
XW, XE, ROOF = 7.36, 7.30, 11.62                          # 西、东站台板的外沿；雨棚板底（外侧）
hid = lambda c, *t: ([setattr(f, 'hide', True) for f in c.f if f.tag in t], c)[1]

def track():
    """4 米一段：道砟、六根混凝土枕、两根 50 轨带扣件"""
    tk = [prism([(-1.45, D), (1.45, D), (1.05, D + .3), (-1.05, D + .3)], 'z', -2, 2, BROKEN, seed=.9)]
    for i in range(6): z = -2 + 4 / 6 * (i + .5); tk.append(hid(prism([(-1.0, D + .24), (1.0, D + .24), (.98, D + .36), (-.98, D + .36)], 'z', z - .12, z + .12, CON, .3), 0, 2))
    for s in (-1, 1):
        x, y = s * .565, D + .36; tk += [box(x - .065, x + .065, y, y + .022, -2, 2, RUST, 0, hide='-y +z -z'), box(x - .01, x + .01, y + .022, y + .11, -2, 2, RUST, 0, hide='+y -y +z -z'), box(x - .034, x + .034, y + .11, y + .15, -2, 2, RUST, 0, {'+y': GALV}, hide='-y +z -z')]
    return tk
def corr(x0, x1, z0, z1, y, n=6, h=.07, seed=LIGHT_):
    """压型钢板：波沿 Z 排，肋沿 X 走。下面看得见波，上面（只从高处看）是平的"""
    p = (z1 - z0) / n; P = [(z0 + p * i + p * a, b * h) for i in range(n) for a, b in ((0, 0), (.34, 0), (.5, 1), (.84, 1))] + [(z1, 0)]; fs = []; o = np.array([x0, 0, z0], float)
    for (za, ha), (zb, hb) in zip(P[:-1], P[1:]): A = mk([(x0, y + ha, za), (x1, y + ha, za), (x1, y + hb, zb), (x0, y + hb, zb)]); uvbox(A, A[0, 3:6], o); fs.append(Face(A, PAINT, seed))
    A = mk([(x0, y + h + .01, z1), (x1, y + h + .01, z1), (x1, y + h + .01, z0), (x0, y + h + .01, z0)]); uvbox(A, A[0, 3:6], o); fs.append(Face(A, PANEL, sd(4))); return Comp(fs, False, True)
def lean(A):
    """桥墩、纵梁、桥面的省面版：形状、尺寸、配筋和 rail.py 一样，倒角只留看得见的棱"""
    P = A.proto; b = .37; pts = [(x, z) for x in (-b, 0, b) for z in (-b, 0, b) if x or z]
    P('footing', 'prop', 'concrete', [box(-.75, .75, -.5, .05, -.75, .75, CON, 0)], 6., 'box', 5)
    P('pier', 'column', 'concrete', [box(-.45, .45, .05, H, -.45, .45, CON, .05, {'+y': BROKEN, '-y': BROKEN}, flat='+y -y').split('y', [1.2, H - .9])] + tigerbox(.45, .45, .75, 1.55, 1), 4.5, 'box', 7, [((x, .08, z), (x, H - .02, z)) for x, z in pts], [((x, H - .02, z), (x, H + .4, z)) for x, z in pts[::2]], bar_r=.016, amp=.09)
    P('cross', 'beam', 'concrete', [box(-4.5, 4.5, H, H + .85, -.45, .45, CON, .04, {'+y': ROUGH}, flat='+y +x -x').split('x', [-3.1, 3.1])], 4., 'box', 8, [((-4.45, y, z), (4.45, y, z)) for y in (H + .1, H + .75) for z in (-.3, 0, .3)], bar_r=.016, amp=.09)
    g = lambda l: ([box(-.3, .3, H + .15, H + .85, -l / 2, l / 2, CON, .03, {'+y': ROUGH, '+z': BROKEN, '-z': BROKEN}, flat='+y +z -z')], 3.6, 'box', 7 if l > 5 else 4, [((x, y, -l / 2 + .02), (x, y, l / 2 - .02)) for x in (-.2, .2) for y in (H + .25, H + .75)], [((x, y, s * (l / 2 - .02)), (x, y, s * (l / 2 + .3))) for s in (-1, 1) for x, y in ((-.2, H + .25), (.2, H + .75))])
    P('girder', 'beam', 'concrete', *g(7.1), bar_r=.014, amp=.08); P('girder_h', 'beam', 'concrete', *g(3.55), bar_r=.014, amp=.08); m = D - .165
    P('deck', 'slab', 'concrete', [box(-1.6, 1.6, D - .3, D, -2, 2, CON, 0, {'+x': BROKEN, '-x': BROKEN, '+z': BROKEN, '-z': BROKEN}).split('z', [-1.4, 1.4])], 2.6, 'box', 6, [((x, m, -1.97), (x, m, 1.97)) for x in np.linspace(-1.4, 1.4, 7)] + [((-1.57, m, z), (1.57, m, z)) for z in np.linspace(-1.8, 1.8, 8)], amp=.06, bar_r=.01)
    P('drain', 'prop', 'plastic', [cyl((0, .1, .12), (0, H, .12), .07, 7, PLASTIC, seed=sd(7))] + [box(-.09, .09, y, y + .04, 0, .2, GALV, 0, hide='-z') for y in (1.1, 4.)], .2, 'box', 0, mass=11); P('tubelight', 'prop', 'plastic', [box(-.09, .09, 0, .08, -.62, .62, PAINT, 0, seed=LIGHT_, hide='+y'), box(-.05, .05, -.035, 0, -.58, .58, BLANK, 0, em=1., hide='+y')], .2, 'box', 0, mass=4)

def whole(c): c.thin = False; return c   # 导盲砖整块跟着最近的碎块走，不沿裂缝切：像粘在板上的真砖，也省一半顶点
def base(A, zs=(-6, -2, 2, 6)):
    lean(A); A.protos['wires'] = rail_segment().protos['wires']
    A.proto('track', 'prop', 'concrete', track(), 1.8, 'box', 5, amp=.03, mass=5200)
    for z in (-4, 4):
        for x in (-3.1, 3.1): A.put('footing', (x, 0, z), anchored=True); A.put('pier', (x, 0, z))
        A.put('cross', (0, 0, z), 0, 1)
    for x in (-3.1, 3.1): A.put('girder', (x, 0, 0), 0, 1); A.put('girder_h', (x, 0, -6.225), 0, 1); A.put('girder_h', (x, 0, 6.225), 0, 1)
    for z in zs:
        for x in (-3.2, 0, 3.2): A.put('deck', (x, 0, z), 0, 1)
        for x in (-1.9, 1.9): A.put('track', (x, 0, z), 0, 1)
    A.put('wires', (0, 0, 0), 0, 1); A.put('drain', (3.1 + .45, 0, 4), 90); A.put('drain', (-3.1 - .45, 0, -4), -90)
    for x in (-1.4, 1.4): A.put('tubelight', (x, D - .38, 0), 0, 1)
def overhead(A, X, y0=12.0):
    """架线梁：三弦桁架，两头腿立在雨棚柱顶；吊弦和绝缘子。放在 z = -4"""
    yb, yt = 12.55, 12.88; tr = [tube([(-X, yt, z), (X, yt, z)], .035, 5, GALV) for z in (-.15, .15)] + [tube([(-X, yb, 0), (X, yb, 0)], .035, 5, GALV)]; n = 8; w = 2 * X / n
    for i in range(n): x = -X + i * w; tr += [tube([(x, yb, 0), (x + w / 2, yt, s * .15), (x + w, yb, 0)], .013, 3, GALV, ends=False) for s in (-1, 1)]
    for s in (-1, 1): tr += [box(s * X - .06, s * X + .06, y0, yt + .03, -.06, .06, GALV, 0, hide='-y'), box(s * X - .14, s * X + .14, y0, y0 + .02, -.14, .14, GALV, 0)]
    for q in tr: q.body = True
    A.proto('truss', 'prop', 'steel', tr, 1.2, 'box', 2, mass=330); ins = lambda p, d: Comp(lathe([(.055, .02), (.03, .06), (.055, .10), (.02, .15)], p, d, 6, PLASTIC, sd(7)).f, False, False); hg = []
    for s in (-1, 1): x = s * 1.9; hg += [tube([(x, yb, 0), (x, CW + .20, 0)], .018, 4, GALV, ends=False), ins((x, CW + .06, 0), (0, 1, 0)), ins((x, yt + .03, 0), (0, 1, 0))]
    for q in hg: q.body = True
    A.proto('hanger', 'prop', 'steel', hg, .7, 'box', 0, mass=45); A.put('truss', (0, 0, -4), 0, 1); A.put('hanger', (0, 0, -4), 0, 1)

def slabs(A, tag, s, xo, z0=-2., z1=2., hole=None):
    """站台板一块：混凝土板，上面一层铺装，边上留出笠石的位置，黄色点状砖和内方线"""
    f = lambda a, b: (min(s * a, s * b), max(s * a, s * b)); a, b = f(EDGE, xo); c, d = f(EDGE + .40, xo); L_ = z1 - z0; e, g = f(EDGE + .80, EDGE + 1.10); p, q = f(EDGE + 1.13, EDGE + 1.23)
    C = [box(a, b, PY - .25, PY - .09, z0, z1, CON, 0, {'+y': ROUGH}), box(c, d, PY - .09, PY, z0, z1, PAVE, 0, o=(0, 0, 0), seed=sd(2), hide='-y').split('x', [s * (EDGE + 1.6)] + ([s * (xo - .5)] if xo > 6 else []))] + [whole(k) for k in tactile(e, g, z0 + .004, z1 - .004, PY)]
    C.append(card([(p, PY + .003, z1 - .02), (q, PY + .003, z1 - .02), (q, PY + .003, z0 + .02), (p, PY + .003, z0 + .02)], PLASTIC, seed=YEL)); C[-1].f[0].A[:, 9] = .3
    nb = max(3, int((b - a) / .5)); A.proto('slab_' + tag, 'slab', 'concrete', C, 2.2, 'box', 6 if b - a > 2 else 4, [((x, PY - .15, z0 + .03), (x, PY - .15, z1 - .03)) for x in np.linspace(a + .15, b - .15, nb)] + [((a + .03, PY - .15, z), (b - .03, PY - .15, z)) for z in np.linspace(z0 + .2, z1 - .2, 7)], amp=.05, bar_r=.008)
def platform(A, stair=False, zz=(-6, -2, 2, 6), posts=(-4, 4), end=False):
    P = A.proto
    P('cop', 'prop', 'concrete', [box(EDGE, EDGE + .395, PY - .09, PY + .004, -1.99, 1.99, KERB, .014, flat='+z -z +x -y', seed=sd(3), hide='-y'), card([(EDGE + .02, PY + .006, 1.96), (EDGE + .12, PY + .006, 1.96), (EDGE + .12, PY + .006, -1.96), (EDGE + .02, PY + .006, -1.96)], PLASTIC, seed=WHT), box(EDGE - .012, EDGE, PY - .085, PY - .012, -1.99, 1.99, RUBBER, 0, hide='+x +z -z')], 1.2, 'box', 3, mass=360)
    P('dwarf', 'beam', 'concrete', [box(3.95, 4.15, D, PY - .25, -2, 2, CON, 0, o=(0, PY, 0)).split('y', [D + .35])], 2.0, 'box', 5, [((4.05, y, -1.95), (4.05, y, 1.95)) for y in (D + .3, D + .9)] + [((4.05, D + .05, z), (4.05, PY - .3, z)) for z in np.linspace(-1.7, 1.7, 6)], bar_r=.008)
    slabs(A, 'w', -1, XW); slabs(A, 'e', 1, XE)
    # 西侧：混凝土外柱、挑横梁、纵梁。东侧：贴墙的 H 钢柱、钢纵梁
    b = .23; tg = tigerbox(.3, .3, .75, 1.55, 1); P('foot2', 'prop', 'concrete', [box(-.5, .5, -.4, .05, -.5, .5, CON, 0)], 6., 'box', 4)
    P('col_w', 'column', 'concrete', [box(-.3, .3, .05, PY - .75, -.3, .3, CON, .035, {'+y': BROKEN, '-y': BROKEN}, flat='+y -y').split('y', [1.2, H])] + tg, 3.6, 'box', 6, [((x, .08, z), (x, PY - .78, z)) for x in (-b, b) for z in (-b, 0, b)], [((x, PY - .78, z), (x, PY - .45, z)) for x in (-b, b) for z in (-b, b)], bar_r=.014, amp=.08)
    P('ext', 'beam', 'concrete', [box(-6.6, -4.5, H + .1, H + .85, -.3, .3, CON, .03, {'+x': BROKEN, '-x': BROKEN, '+y': ROUGH}, flat='+x -x')], 3.2, 'box', 4, [((-6.55, y, z), (-4.55, y, z)) for y in (H + .2, H + .75) for z in (-.2, .2)], bar_r=.014, amp=.08)
    gb = lambda l: ([box(-.2, .2, PY - .75, PY - .25, -l / 2, l / 2, CON, .025, {'+z': BROKEN, '-z': BROKEN, '+y': ROUGH}, flat='+z -z +y')], 2.8, 'box', 6 if l > 5 else 4, [((x, y, -l / 2 + .02), (x, y, l / 2 - .02)) for x in (-.13, .13) for y in (PY - .68, PY - .32)])
    P('pg', 'beam', 'concrete', *gb(7.98), bar_r=.012, amp=.07); P('pg_h', 'beam', 'concrete', *gb(3.98), bar_r=.012, amp=.07)
    P('foot_e', 'prop', 'concrete', [box(7.12, 7.47, -.3, .22, -.24, .24, CON, .02)], 6., 'box', 3)
    P('col_e', 'column', 'steel', [q.xf(t=(7.34, 0, 0)) for q in hsec(PY - .79, .22, .22, y0=.24)] + [box(7.16, 7.46, .22, .24, -.2, .2, PAINT, 0, seed=DARK_, hide='-y')], 3.2, 'box', 2, mass=460, bend=20)
    ib = lambda l: [box(7.23, 7.45, PY - .79, PY - .77, -l / 2, l / 2, PAINT, 0, seed=DARK_), box(7.23, 7.45, PY - .27, PY - .25, -l / 2, l / 2, PAINT, 0, seed=DARK_), box(7.33, 7.35, PY - .77, PY - .27, -l / 2, l / 2, PAINT, 0, seed=DARK_, hide='+y -y')]
    P('pe', 'beam', 'steel', ib(7.98), 2.4, 'box', 3, mass=860, bend=18); P('pe_h', 'beam', 'steel', ib(3.98), 2.4, 'box', 2, mass=430, bend=18)
    # 雨棚：方钢柱、变截面挑梁、压型板带檩条、檐口天沟、灯
    pk = [box(-.10, .10, 0, ROOF - .22 - PY, -.10, .10, PAINT, .012, seed=LIGHT_, flat='+y -y').split('y', [1.05]), box(-.19, .19, 0, .025, -.19, .19, PAINT, 0, seed=DARK_, hide='-y'), box(-.107, .107, .05, 1.05, -.107, .107, PLASTIC, 0, seed=YEL, hide='+y -y')]
    P('post', 'beam', 'steel', pk, 1.8, 'box', 2, mass=260, bend=22); P('post_e', 'beam', 'steel', [box(-.10, .10, -.25, ROOF - .22 - PY, -.10, .10, PAINT, .012, seed=LIGHT_, flat='+y -y').split('y', [1.0])], 1.8, 'box', 2, mass=250, bend=22)
    ya = ROOF - .05; P('brk', 'beam', 'steel', [prism([(3.15, ya - .10), (6.7, ya - .30), (7.46, ya - .24), (7.46, ya), (3.15, ya)], 'z', -.012, .012, PAINT, seed=LIGHT_), box(3.15, 7.46, ya - .015, ya, -.075, .075, PAINT, 0, seed=LIGHT_), prism([(3.15, ya - .115), (6.7, ya - .315), (6.7, ya - .30), (3.15, ya - .10)], 'z', -.075, .075, PAINT, seed=LIGHT_), box(6.68, 7.12, ya - .33, ya - .30, -.14, .14, PAINT, 0, seed=LIGHT_)], 1.5, 'box', 2, mass=175, bend=24)
    P('roof', 'slab', 'steel', [corr(3.12, 7.46, -1.99, 1.99, ROOF + .06)] + [box(x - .03, x + .03, ROOF - .05, ROOF + .06, -2, 2, PAINT, 0, seed=LIGHT_, hide='+y +z -z') for x in (3.6, 5.4, 7.2)] + [box(3.02, 3.12, ROOF - .08, ROOF + .16, -2, 2, PAINT, 0, seed=GREENP)], .8, 'box', 3, mass=310, bend=22)
    P('lamp', 'prop', 'plastic', battens(2.4), .2, 'box', 2, mass=7)
    # 西墙：外皮金属板带肋、里面白砖、不锈钢压顶、窗框；上面通长玻璃。东墙：半高钢板加横肋，广告灯箱
    y0, y1, y2 = PY - .8, PY + WY, PY + 2.62
    def wwall(L_):
        a = L_ / 2; c = [box(-7.47, -7.36, y0, y1, -a, a, PANEL, 0, {'+x': TILE_W, '-x': PANEL}, seed=sd(6), o=(0, y1, -a), hide='+y').split('y', [y0 + .3, y1 - .35]), box(-7.46, -7.37, PY + 1.08, PY + 1.13, -a, a, CAR, .008, seed=SILV, flat='+z -z'), box(-7.485, -7.345, y1, y1 + .05, -a, a, CAR, .008, seed=SILV, flat='+z -z -y'), box(-7.482, -7.47, y1 - .34, y1 - .20, -a, a, PAINT, 0, seed=GREENP, hide='+x +z -z'), box(-7.375, -7.355, PY, PY + .12, -a, a, KERB, 0, hide='-x +z -z')]
        for f in c[0].f:
            if f.tag == '-x':
                for v in f.A: v[9] += .16 * max(0, 1 - (v[1] - y0) / (y1 - y0)) + .04
        n = max(1, round(L_ / 2)); return c + [box(-7.45, -7.38, y1 + .05, y2, z - .025, z + .025, PAINT, 0, seed=DARK_, hide='-y +y') for z in np.linspace(-a + .025, a - .025, n + 1)] + [box(-7.45, -7.38, y2, y2 + .06, -a, a, PAINT, 0, seed=DARK_, hide='+z -z')]
    P('wall_w', 'wall', 'tile', wwall(3.98), 1.1, 'box', 5, mass=820)
    gl = lambda L_, k: [q.xf(t=(-7.415, 0, u)) for i in range(k) for u in (-L_ / 2 + L_ / k * (i + .5),) for a, b in ((y1 + .06, PY + 1.07), (PY + 1.14, y2 - .01)) for q in pane(-L_ / k / 2 + .03, L_ / k / 2 - .03, a, b, 0, ax='x')]
    P('g_w', 'glass', 'glass', gl(3.98, 2), .1, 'none')
    ew = [box(7.33, 7.41, PY - .24, PY + 2.0, 0, 3.87, PANEL, 0, seed=sd(2)).split('y', [PY + .3]), box(7.30, 7.43, PY + 2.0, PY + 2.05, 0, 3.87, PAINT, 0, seed=DARK_)] + [box(7.31, 7.33, PY + .03, PY + 2.0, z - .03, z + .03, PAINT, 0, seed=DARK_, hide='+x -y +y') for z in (.03, 1.93, 3.84)]
    P('wall_e', 'wall', 'steel', ew, .8, 'box', 3, mass=240, bend=16)
    q = lambda f: [c.xf(rot('y', -90), (7.30, PY + .62, 1.0)) for c in ad(1.76, .44 * 1.76 / 1.6 + .02, S(f, .75), fr=.03)]
    P('ad_e1', 'sign', 'plastic', q('h_english') + [c.xf(t=(0, 0, 1.87)) for c in q('h_kissa')], .4, 'box', 2, mass=38); P('ad_e2', 'sign', 'plastic', q('h_vintage') + [c.xf(t=(0, 0, 1.87)) for c in q('h_dental')], .4, 'box', 2, mass=38)
    wp = lambda f, z, w=.62, e=.75: [c.xf(rot('y', 90), (-7.36, PY - .02 + .10, z)) for c in ad(w, w * 1.64, S(f, e), t=.05) + [box(-w / 2, w / 2, 0, w * 1.64, -.012, 0, PANEL, 0, seed=sd(4), hide='+z')]]
    P('ad_w1', 'sign', 'plastic', wp('p_travel', -.5) + wp('p_movie', .5), .4, 'box', 2, mass=24); P('ad_w2', 'sign', 'plastic', wp('p_timetable', -.5, e=.5) + wp('p_map', .5, e=.5), .4, 'box', 2, mass=24)
    # 站名牌（挂在雨棚下、柱列里侧）、发车标（横挂在站台中间，两面；会变的字由 platform.ts 盖一层）、柱上的小件
    ny = PY + 2.35; hang = lambda x0, x1, z0, z1, y: [box(x - .012, x + .012, y, ROOF - .02, z - .012, z + .012, PAINT, 0, seed=DARK_, hide='+y -y') for x, z in ((x0, z0), (x1, z1))]
    def plate(s): x = s * 6.95; return [box(x - .05, x + .05, ny - .33, ny + .33, -1.24, 1.24, PAINT, .008, seed=DARK_, flat='+z -z')] + [k.xf(rot('y', 90), (x + .052, ny, 0)) for k in nameplate('r')] * (s < 0) + [k.xf(rot('y', -90), (x - .052, ny, 0)) for k in nameplate('l')] + hang(x, x, -.9, .9, ny + .33)
    P('name_w', 'sign', 'plastic', plate(-1), .4, 'box', 2, mass=46); P('name_e', 'sign', 'plastic', plate(1), .4, 'box', 2, mass=46)
    bd = lambda s: [box(s * 5.35 - .85, s * 5.35 + .85, PY + 2.3, PY + 2.82, -.09, .09, PLASTIC, 0, {'+z': sub('h_led', 0, .5, .49, 1, .55), '-z': sub('h_led', 0, .5, .49, 1, .55)}, seed=BLK_)] + hang(s * 5.35 - .6, s * 5.35 + .6, 0, 0, PY + 2.82)
    P('board_w', 'sign', 'plastic', bd(-1), .4, 'box', 2, mass=58); P('board_e', 'sign', 'plastic', bd(1), .4, 'box', 2, mass=58)
    kit = [box(-.09, .09, 1.18, 1.46, .10, .20, PLASTIC, .012, seed=sd(3), hide='-z'), lathe([(.045, .018), (0, .024)], (0, 1.32, .19), 'z', 8, PLASTIC, YEL), box(-.12, .12, 1.52, 1.76, .10, .106, PLASTIC, 0, {'+z': sub('s_signal', .53, .78, .97, .97, 0)}, seed=YEL, hide='-z'), box(-.05, .05, 2.52, 2.62, .10, .32, PAINT, 0, seed=WHT, hide='-z'), box(-.035, .035, 2.535, 2.605, .32, .35, PLASTIC, 0, seed=BLK_, hide='-z'), lathe([(.03, 0), (.10, .16), (.02, .06)], (0, 2.85, -.10), (0, -.25, -1.), 8, PLASTIC, sd(1)), box(.10, .125, .3, 2.9, -.02, .02, GALV, 0, hide='-x')]
    P('kit', 'prop', 'plastic', kit, .3, 'box', 0, mass=9)
    for s, col in ((-1, 'w'), (1, 'e')):
        R180 = 0 if s > 0 else 180; hole = stair and s > 0
        for z in posts:
            if s < 0: A.put('foot2', (-6.9, 0, z), anchored=True); A.put('col_w', (-6.9, 0, z)); A.put('ext', (0, 0, z), 0, 1)
            else: A.put('foot_e', (0, 0, z), anchored=True); A.put('col_e', (0, 0, z))
            A.put('post' if s < 0 else 'post_e', (s * (6.9 if s < 0 else 7.33), PY, z), 0, 1); A.put('brk', (0, 0, z), R180, 1)
            if s < 0: A.put('kit', (-6.9, PY, z), 90, 1)
        if len(zz) == 4: A.put('pg' if s < 0 else 'pe', (-6.9 if s < 0 else 0, 0, 0), 0, 1); [A.put('pg_h' if s < 0 else 'pe_h', (-6.9 if s < 0 else 0, 0, z), 0, 1) for z in (-6, 6)]
        else: A.put('pg_h' if s < 0 else 'pe_h', (-6.9 if s < 0 else 0, 0, zz[0]), 0, 1)
        for i, z in enumerate(zz):
            A.put('cop', (0, 0, z), R180, 1); A.put('dwarf', (0, 0, z), R180, 1)
            if hole and z > -4: A.put('slab_h', (0, 0, z), 0, 1)
            else: A.put('slab_' + col, (0, 0, z), 0, 1)
            A.put('roof', (0, 0, z), R180, 1); A.put('lamp', (s * 4.8, ROOF - .05, z), 0, 1)
            if s < 0:
                if stair and z == 6: continue
                A.put('wall_w', (0, 0, z), 0, 1); A.put('g_w', (0, 0, z), 0, 1)
                if not end and i % 2: A.put(('ad_w1', 'ad_w2')[i // 2], (0, 0, z), 0, 1)   # 另外两块墙前面留给长椅
            else:
                z0 = {-6: -7.99, -2: -3.87, 2: .0, 6: 4.12}[z]; A.put('wall_e', (0, 0, z0), 0, 1)
                if not end and not (hole and z > -4): A.put(('ad_e1', 'ad_e2')[i % 2], (0, 0, z0), 0, 1)
        if not end:
            if not hole: A.put('name_' + col, (0, 0, 0), 0, 1)
            A.put('board_' + col, (0, 0, -5.6 if hole else 2.2), 0, 1)
    overhead(A, 6.9, ROOF + .06)
    A.lamps = [((s * 4.8, ROOF - .16, z + u), 1.45) for s in (-1, 1) for z in zz for u in (-.8, .8)] + [((x, D - .5, u), .5) for x in (-1.4, 1.4) for u in (-.4, .4)]; A.light, A.cap, A.weld = 1.0, .30, True
GREENP = sd(1)
def st_via(name='st_via', stair=False):
    A = Asset(name); base(A)
    if stair:
        P = A.proto; slabs(A, 'h', 1, 4.88)
        # 楼梯上来的落脚板：洞只到 z = 5.8（世界 55.9）
        P('slab_l', 'slab', 'concrete', [box(4.89, XE, PY - .25, PY - .09, 5.8, 7.99, CON, 0, {'+y': ROUGH}), box(4.89, XE, PY - .09, PY, 5.8, 7.99, PAVE, 0, o=(0, 0, 0), seed=sd(2), hide='-y')] + tactile(4.96, 6.46, 6.1, 6.7, PY), 2.2, 'box', 5, [((x, PY - .15, 5.85), (x, PY - .15, 7.95)) for x in np.linspace(5.1, 7.1, 5)], amp=.05, bar_r=.008)
        # 楼梯和东墙之间的窄条盖板，不留空
        for nm, a_, b_ in (('slab_x', -1.99, 1.99), ('slab_z', 4.01, 5.79)): P(nm, 'slab', 'concrete', [box(6.60, XE, PY - .20, PY, a_, b_, CON, 0, {'+y': PAVE}, o=(0, 0, 0))], 2., 'box', 3, [((x, PY - .1, a_ + .05), (x, PY - .1, b_ - .05)) for x in (6.75, 7.15)], amp=.04, bar_r=.008)
        # 门洞这一段西墙：4 到 5.9 留墙，门洞两侧不锈钢框，过梁，跨缝盖板
        P('jamb', 'wall', 'steel', [box(-7.49, -7.34, PY - .02, PY + 2.30, -.06, .06, CAR, .006, seed=SILV)], 1., 'box', 2, mass=42)  # 左右各一根：做成一件的话碰撞盒会把门洞封死
        P('jamb_h', 'wall', 'steel', [box(-7.49, -7.34, PY + 2.30, PY + 2.68, 5.88, 7.99, PANEL, .006, seed=sd(6)), box(-7.335, -7.33, PY + 2.36, PY + 2.62, 6.1, 7.8, PLASTIC, 0, {'+x': sub('h_led', 0, 0, .49, .5, 0)} and {}, seed=GREEN), text('西口', .2, 0, 0, 0, seed=WHT, em=.35).xf(rot('y', 90), (-7.327, PY + 2.49, 6.6)), text('↓', .2, 0, 0, 0, seed=WHT, em=.35).xf(rot('y', 90), (-7.327, PY + 2.49, 7.3))], 1., 'box', 2, mass=106)
        P('sill', 'prop', 'steel', [box(-7.62, -7.34, PY - .25, PY + .006, 6.0, 7.87, CAR, .003, seed=SILV)], 1., 'box', 0, mass=60)
        a = 1.88; y0, y1, y2 = PY - .8, PY + WY, PY + 2.62
        P('wall_s', 'wall', 'tile', [box(-7.47, -7.36, y0, y1, 4.01, 4.01 + a, PANEL, .008, {'+x': TILE_W, '+y': GALV}, flat='+z -z', seed=sd(6), o=(0, y1, 4.)).split('y', [y0 + .3, y1 - .35]), box(-7.485, -7.345, y1, y1 + .05, 4.01, 4.01 + a, CAR, .008, seed=SILV), box(-7.482, -7.47, y1 - .34, y1 - .20, 4.01, 4.01 + a, PAINT, 0, seed=GREENP, hide='+x'), box(-7.46, -7.37, PY + 1.08, PY + 1.13, 4.01, 4.01 + a, CAR, .008, seed=SILV), box(-7.45, -7.38, y2, y2 + .06, 4.01, 4.01 + a, PAINT, 0, seed=DARK_)] + [box(-7.45, -7.38, y1 + .05, y2, z - .025, z + .025, PAINT, 0, seed=DARK_) for z in (4.04, 4.01 + a - .03)], 1.1, 'box', 4, mass=390)
        P('g_s', 'glass', 'glass', [q.xf(t=(-7.415, 0, 4.01 + a / 2)) for u, v in ((y1 + .06, PY + 1.07), (PY + 1.14, y2 - .01)) for q in pane(-a / 2 + .06, a / 2 - .06, u, v, 0, ax='x')], .1, 'none')
        # 楼梯洞三面的栏板：腰壁加玻璃，朝西的到 5.8 为止，留出上来的口
        lo = lambda l: [box(-.05, .05, PY - .26, PY + .34, -l / 2, l / 2, PANEL, .006, seed=sd(6)), box(-.03, .03, PY + 1.08, PY + 1.13, -l / 2, l / 2, CAR, .012, seed=SILV)] + [box(-.02, .02, PY + .34, PY + 1.08, z - .02, z + .02, CAR, 0, seed=SILV, hide='+y -y') for z in np.linspace(-l / 2 + .02, l / 2 - .02, max(2, round(l / 1.1) + 1))]
        lg = lambda l: [k.xf(t=(0, PY + .36, u)) for n in (max(1, round(l / 1.1)),) for i in range(n) for u in (-l / 2 + l / n * (i + .5),) for k in pane(-l / n / 2 + .04, l / n / 2 - .04, 0, .70, 0, ax='x')]
        P('para', 'wall', 'steel', lo(3.26), .9, 'box', 2, mass=120, bend=20); P('g_para', 'glass', 'glass', lg(3.26), .1, 'none'); P('para_n', 'wall', 'steel', lo(2.28), .9, 'box', 2, mass=90, bend=20); P('g_para_n', 'glass', 'glass', lg(2.28), .1, 'none')
    platform(A, stair)
    if stair:
        A.put('wall_s', (0, 0, 0), 0, 1); A.put('g_s', (0, 0, 0), 0, 1); A.put('jamb', (0, 0, 5.94), 0, 1); A.put('jamb', (0, 0, 7.93), 0, 1); A.put('jamb_h', (0, 0, 0), 0, 1); A.put('slab_l', (0, 0, 0), 0, 1); A.put('slab_x', (0, 0, -2), 0, 1); A.put('slab_x', (0, 0, 2), 0, 1); A.put('slab_z', (0, 0, 0), 0, 1); A.put('sill', (0, 0, 0), 0, 1)
        for z in (-2.3, .97, 4.24): A.put('para', (4.94, 0, z), 0, 1); A.put('g_para', (4.94, 0, z), 0, 1)
        A.put('para_n', (6.03, 0, -4.06), 90, 1); A.put('g_para_n', (6.03, 0, -4.06), 90, 1)
    A.size = [14.8, 12.95, 16.0]; A.lights = []; return A
def st_end():
    """北 4 米是站台收尾，柱在 z = -4；往南是普通高架：胸墙、电杆式架线梁"""
    A = Asset('st_end'); base(A); platform(A, False, (-6,), (-4,), True)
    A.proto('parapet', 'wall', 'concrete', [box(4.62, 4.8, D, D + 1.1, -2, 2, CON, 0, {'+z': BROKEN, '-z': BROKEN}, o=(0, D + 1.1, 0)).split('y', [D + .5]), box(4.60, 4.83, D + 1.1, D + 1.16, -2, 2, CON, 0, hide='-y')] + [tube([(4.71, D + 1.62, -2), (4.71, D + 1.62, 2)], .024, 5, GALV), tube([(4.71, D + 1.4, -2), (4.71, D + 1.4, 2)], .016, 4, GALV)] + [box(4.69, 4.73, D + 1.16, D + 1.62, z - .02, z + .02, GALV, 0, hide='+y -y') for z in (-1.5, -.5, .5, 1.5)] + [box(4.8, 4.86, D + y, D + y + .08, -2, 2, PAINT, 0, seed=sd(7), hide='-x') for y in (.12, .24)], 1.4, 'box', 6, [((4.71, y, -1.95), (4.71, y, 1.95)) for y in (D + .2, D + .6, D + .95)], bar_r=.007)
    for z in (-2, 2, 6):
        for yw in (0, 180): A.put('parapet', (0, 0, z), yw, 1)
    # 站台端：栏杆、关闭的小门、禁止入内牌，端墙挡住板下
    def endrail(s, xo): 
        a, b = sorted((s * (EDGE + .55), s * xo)); m = (a + b) / 2; return [box(a, b, PY - .25, PY + .02, -3.99, -3.93, CON, .008)] + [tube([(a, y, -3.98), (b, y, -3.98)], r, 5, PAINT, WHT) for y, r in ((PY + 1.2, .021), (PY + .15, .014))] + [tube([(x, PY, -3.98), (x, PY + 1.2, -3.98)], .012, 4, PAINT, WHT, ends=False) for x in np.linspace(a + .02, b - .02, 22)] + [box(m - .42, m + .42, PY + .62, PY + .94, -4.02, -4.0, PLASTIC, 0, seed=WHT), text('立入禁止', .17, 0, 0, 0, seed=sd(3)).xf(rot('y', 180), (m, PY + .78, -4.023))]
    A.proto('erail_w', 'prop', 'steel', endrail(-1, XW), .7, 'box', 2, mass=95); A.proto('erail_e', 'prop', 'steel', endrail(1, XE), .7, 'box', 2, mass=90); A.put('erail_w', (0, 0, 0), 0, 1); A.put('erail_e', (0, 0, 0), 0, 1)
    A.size = [14.8, 12.95, 16.0]; A.lights = []; return A

def st_bench():
    """四联椅：一根方管梁，四个塑料座壳，中间有扶手（防躺）。正面 +Z"""
    A = Asset('st_bench'); sh = []
    for i in range(4):
        x = -.72 + i * .48; c = sd(4)
        for a, b in (((-.02, .43), (.44, .385)), ((-.02, .43), (-.10, .80))):
            d = np.array([b[1] - a[1], -(b[0] - a[0])]); d = d / np.linalg.norm(d) * .014; d = d if d[1] > 0 or d[0] > 0 else -d; sh.append(prism([(a[0], a[1]), (b[0], b[1]), (b[0] + d[0], b[1] + d[1]), (a[0] + d[0], a[1] + d[1])], 'x', x - .22, x + .22, PLASTIC, c))
    fr = [box(-.96, .96, .33, .38, .12, .18, PAINT, .006, seed=DARK_)] + [box(x - .03, x + .03, .02, .33, .12, .18, PAINT, 0, seed=DARK_, hide='+y') for x in (-.7, .7)] + [box(x - .04, x + .04, 0, .02, -.14, .44, PAINT, .004, seed=DARK_) for x in (-.7, .7)] + [tube([(x, .40, .05), (x, .60, .07), (x, .60, .36), (x, .40, .38)], .012, 4, CAR, SILV, ends=False) for x in (-.96, 0, .96)]
    A.proto('seat', 'prop', 'plastic', sh, .5, 'box', 3, mass=15); A.proto('frame', 'prop', 'steel', fr, .9, 'box', 2, mass=27); a = A.put('seat', (0, 0, -.13)); b = A.put('frame', (0, 0, -.13)); A.link(a, b, 9); return A
def st_fence():
    """固定栅一段（两个车门之间，长 2.9 米），脚板压在站台上。沿 Z"""
    A = Asset('st_fence'); l = 1.45; c = [box(-.02, .02, 1.15, 1.20, -l, l, CAR, .008, seed=SILV), box(-.015, .015, .12, .16, -l, l, PAINT, 0, seed=LIGHT_, hide='+z -z')] + [box(-.022, .022, .015, 1.15, z - .022, z + .022, PAINT, 0, seed=LIGHT_, hide='+y -y') for z in (-l + .03, -.48, .48, l - .03)] + [box(-.16, .16, 0, .015, z - .06, z + .06, PAINT, 0, seed=DARK_, hide='-y') for z in (-l + .03, -.48, .48, l - .03)]
    c += [box(-.006, .006, .16, 1.13, z0, z1, PANEL, 0, {}, seed=WHT, hide='+z -z') for z0, z1 in ((-l + .06, -.51), (-.45, .45), (.51, l - .06))] + [box(-.007, .007, .92, 1.0, z0, z1, PLASTIC, 0, seed=GREEN, hide='+y -y +z -z') for z0, z1 in ((-l + .06, -.51), (-.45, .45), (.51, l - .06))]
    A.proto('fence', 'prop', 'steel', c, .7, 'box', 3, mass=74, bend=26); A.put('fence'); return A
def st_endrail():
    """路上空那一头的站台端栏杆：密立杆、禁止入内牌。沿 X，正面 +Z 朝站台里"""
    A = Asset('st_endrail'); l = 1.78; c = [tube([(-l, y, 0), (l, y, 0)], r, 6, PAINT, WHT) for y, r in ((1.30, .022), (.14, .014))] + [tube([(x, .14, 0), (x, 1.30, 0)], .011, 3, PAINT, WHT, ends=False) for x in np.linspace(-l, l, 30)] + [k for x in (-l, 0, l) for k in (box(x - .025, x + .025, .012, 1.3, -.025, .025, PAINT, 0, seed=WHT, hide='-y'), box(x - .07, x + .07, 0, .012, -.2, .2, PAINT, 0, seed=DARK_, hide='-y'))]
    c += [box(-.5, .5, .66, 1.04, .024, .034, PLASTIC, 0, {'-z': PAINT}, seed=WHT), text('立入禁止', .20, 0, .85, .036, seed=sd(3))]
    A.proto('rail', 'prop', 'steel', c, .7, 'box', 2, mass=88, bend=22); A.put('rail'); return A
def slim(A):
    """省顶点：全城一批的容量只剩约五十万，三种高架的碎块原来就要占二十万。块数、格数、露出来的钢筋减到看得过去为止"""
    for p in A.protos.values():
        if p.brk != 'vor': continue
        p.cells = 2; p.nchunk = {9: 5, 8: 5, 7: 4, 6: 4, 5: 3, 4: 3}.get(p.nchunk, p.nchunk); p.amp *= .9
        if len(p.bars) > 6: p.bars = p.bars[::3 if len(p.bars) > 12 else 2]
def group():
    L_ = [st_via(), st_via('st_via_s', True), st_end()]; [(keep_text(A), slim(A)) for A in L_]; save_group(L_)
    # 相邻两跨之间是伸缩缝：沿 Z 首尾相接的件，碰撞盒两头各缩 5 厘米（画面不变）。不缩的话一跨倒下时几百吨的块贴着邻跨磨，左右两跨跟着全塌（实测）
    for n in ('st_via', 'st_via_s', 'st_end'):
        f = os.path.join(OUT, n + '.json'); J = json.load(open(f))
        for k, p in J['protos'].items():
            if k.startswith(('deck', 'track', 'cop', 'slab', 'roof', 'dwarf', 'wall_', 'pg_h', 'pe_h', 'girder_h', 'parapet')): p['half'][2] = round(p['half'][2] - .05, 4)
        json.dump(J, open(f, 'w'), ensure_ascii=False, separators=(',', ':'))
if __name__ == '__main__':
    n = sys.argv[1:] or ['st_via', 'st_bench', 'st_fence', 'st_endrail']   # 三段高架共用 st_via.glb，写 st_via 就三个一起出
    if 'st_via' in n: group()
    for k, f in dict(st_bench=st_bench, st_fence=st_fence, st_endrail=st_endrail).items(): k in n and (lambda A: (keep_text(A), save(A)))(f())
