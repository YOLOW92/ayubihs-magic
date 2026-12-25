"""站房：北半（售票、检票）、南半（小卖部、值班室）、楼梯间、楼梯、扶梯、高架下通道、检票机、售票机、储物柜。
模块类按世界坐标写（H.w），原点在 plan.json 的 p。改尺寸先看 docs/STATION.md 第 3 到 5 节。"""
from common import *
GF, CEIL, TOP, PAR = .17, 4.2, 5.6, 6.4        # 室内地面、吊顶、屋面、女儿墙顶
XW, XE = 48.02, 59.4                            # 西、东两排柱的中心
ZN, ZS = (19.1, 26.5, 33.9), (40.4, 48.6, 56.8)
C_ = .25                                       # 柱半宽
BRIGHT, CAP = 2.0, .58                         # 烘进去的室内灯光强度和上限，留一倍给灯管自己
LITK[ICEIL] = 1.1; LITK[SIGN] = .4; LITK[PLASTIC] = .62
WHITE = [.8433, .6401, .8433, .6401]           # 图集里一处纯白：自发光比 31 层亮三成，灯管、灯箱底、大字用它
LGREY, DGREY, NAVY = sd(6), sd(1), sd(3)       # PANEL 层：浅灰、深灰、近黑
FLOOR = (PLASTIC, (sd(7), sd(7), sd(0)))

class H(Asset):
    def __init__(s, name, a=None):
        super().__init__(name); q = next(q for q in PLAN['place'] if q['a'] == (a or name)); s.o = np.array(q['p'], float)
    def w(s, name, x, y, z, yaw=0, floor=0, anc=False, R=None): return s.put(name, (x - s.o[0], y - s.o[1], z - s.o[2]), yaw, floor, anc, R)
    def lampline(s, x, y, z0, z1, I=.42, pitch=1.6):
        for k, z in enumerate(np.arange(z0 + pitch / 2, z1, pitch)):
            s.lamps.append(((x - s.o[0], y - s.o[1], z - s.o[2]), I)); k % 2 or s.lamps.append(((x - s.o[0], max(y - 3., GF + .9) - s.o[1], z - s.o[2]), I * .6))  # 地面反上来的光：吊顶、桌底、门楣里侧不会死黑
def quad(x0, x1, y, z0, z1): return [[[x0, y, z0], [x1, y, z0], [x1, y, z1]], [[x0, y, z0], [x1, y, z1], [x0, y, z1]]]
def side_(x, y0, y1, z0, z1): return [[[x, y0, z0], [x, y1, z0], [x, y1, z1]], [[x, y0, z0], [x, y1, z1], [x, y0, z1]]]
def roofs(A, *L_):
    for x0, x1, y, z0, z1 in L_: A.occ = A.occ + quad(x0 - A.o[0], x1 - A.o[0], y - A.o[1], z0 - A.o[2], z1 - A.o[2])
def indoors(A, lamps=((-1.6, -1.2), (1.6, -1.2), (-1.6, 1.4), (1.6, 1.4)), I=3., y=4.03, r=6.):
    """单独烘的小件：头上按吊顶挡住天，灯按厅里的灯带给，不然会被当成露天的，又湿又黑"""
    A.occ = A.occ + quad(-r, r, y + .12, -r, r); A.lamps += [((x, y, z), I) for x, z in lamps]
def shaft(A):
    """楼梯、扶梯单独烘时的外壳：楼梯间的墙、屋顶和灯，坐标同 st_shed"""
    o = A.o; W = lambda x: x - o[0]; Y = lambda y: y - o[1]; Z = lambda z: z - o[2]
    A.occ = A.occ + quad(W(55.9), W(59.95), Y(4.24), Z(28), Z(38.1)) + quad(W(55.9), W(59.95), Y(7.9), Z(38.1), Z(43.6)) + quad(W(55.9), W(59.95), Y(11.5), Z(43.6), Z(58.1)) + side_(W(55.94), Y(0), Y(11.5), Z(36.3), Z(58.1)) + [t[::-1] for t in side_(W(59.88), Y(0), Y(8.2), Z(36.1), Z(58.1))]
    for y, z0, z1, I in ((4.08, 28.6, 37.8, .42), (7.7, 38.4, 43.4, .75), (11.3, 44.6, 57.6, .95)): A.lampline(57.8, y, z0, z1, I)
def smooth(d, a, b): t = min(max((d - a) / (b - a), 0), 1); return t * t * (3 - 2 * t)
def segd(p, a, b): a, b, p = map(np.array, (a, b, p)); t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); return float(np.linalg.norm(p - a - t * (b - a)))

# ================= 两半共用 =================
def bumps(x0, x1, z0, z1, way=None, tile=.3, t=.006):
    """带真凸起的导盲砖：way='x' 是引导用的四道长条，不写是警示用的五乘五圆点（小棱锥）。25 米外换成平的黄板"""
    out = tactile(x0, x1, z0, z1); nx, nz = max(1, round((x1 - x0) / tile)), max(1, round((z1 - z0) / tile)); ax, az = (x1 - x0) / nx, (z1 - z0) / nz
    for i in range(nx):
        for j in range(nz):
            a, b = x0 + ax * i, z0 + az * j; fs = []; add = lambda P: fs.append(Face(mk(P), PLASTIC, YEL))
            if way:
                for k in range(4): z = b + az * (k + .5) / 4; u, v, h = a + .02, a + ax - .02, t + .005; add([(u, h, z + .008), (v, h, z + .008), (v, h, z - .008), (u, h, z - .008)]); add([(u, t, z + .015), (v, t, z + .015), (v, h, z + .008), (u, h, z + .008)]); add([(v, t, z - .015), (u, t, z - .015), (u, h, z - .008), (v, h, z - .008)])
            else:
                for q in range(25): x, z, r = a + ax * (q % 5 + .5) / 5, b + az * (q // 5 + .5) / 5, .015; c = [(x - r, t, z + r), (x + r, t, z + r), (x + r, t, z - r), (x - r, t, z - r)]; [add([c[k], c[(k + 1) % 4], (x, t + .009, z)]) for k in range(4)]
            for f in fs: uvbox(f.A, f.A[0, 3:6], np.zeros(3)); f.A[:, 9] = np.where(f.A[:, 1] > t + .001, 0., 1.)  # 凸起顶上磨亮，根部积灰，平光下也看得出
            out.append(Comp(fs, False, False))
    return out
def glow(c):
    """31 层的亮面改贴图集里的纯白，灯管才压得过被照亮的墙"""
    for k in c:
        for f in (k.f if isinstance(k, Comp) else ()):
            if f.lay == BLANK and f.A[:, 10].max() > .3: f.lay = SIGN; f.A[:, 6:8] = WHITE[:2]
    return c
def floor_(A, name, x0, x1, z0, z1, path, seed=1, t=.30, tac=()):
    """一块地面：混凝土底，上面铺 0.6 米石材，缝是真的缝。走得多的地方磨亮（脏污通道低），墙边和角落积灰"""
    r = np.random.default_rng(seed); nx, nz = round((x1 - x0) / .6), round((z1 - z0) / .6); ax, az = (x1 - x0) / nx, (z1 - z0) / nz; lay, sds = FLOOR
    c = [box(x0, x1, -t, -.003, z0, z1, CON, 0, {'+y': RUBBER})]; X, Z = (x0 + x1) / 2, (z0 + z1) / 2
    for i in range(nx):
        for j in range(nz):
            u0, u1, v0, v1 = x0 + ax * i + .003, x0 + ax * (i + 1) - .003, z0 + az * j + .003, z0 + az * (j + 1) - .003; k = card([(u0, 0, v1), (u1, 0, v1), (u1, 0, v0), (u0, 0, v0)], lay, seed=sds[int(r.integers(len(sds)))] if r.random() < .06 else sds[0])
            for v in k.f[0].A: v[9] = .10 + .55 * smooth(min(segd((v[0], v[2]), a, b) for a, b in path), .7, 2.6) + r.uniform(0, .07)
            c.append(k)
    c += list(tac); A.proto(name, 'slab', 'tile', [k.xf(t=(-X, 0, -Z)) for k in c], 5., 'box', 4, amp=.03, cells=1, cap=BROKEN); return A.w(name, X, GF, Z, anc=True)
def column(A):
    e = C_; b = e - .06; H_ = 4.9 - GF; pts = [(-b, -b), (b, -b), (b, b), (-b, b), (0, -b), (0, b), (-b, 0), (b, 0)]
    A.proto('col', 'column', 'concrete', [box(-e - .03, e + .03, 0, 1.2, -e - .03, e + .03, TILE_BE, 0, {'-y': BROKEN}, seed=sd(1)).split('y', [.25]), box(-e, e, 1.2, H_, -e, e, PLASTER, .02, {'+y': BROKEN}, hide='-y', seed=sd(0)).split('y', [2.4, 4.0]), box(-e - .034, e + .034, 0, .1, -e - .034, e + .034, KERB, 0, seed=sd(6), hide='-y +y')], 3.2, 'box', 6, [((x, .03, z), (x, H_ - .02, z)) for x, z in pts], [((x, H_ - .02, z), (x, H_ + .3, z)) for x, z in pts[:4]], bar_r=.0125, amp=.07)
def hbeam(l, h, b, ax='x', y=0.):
    a = l / 2; q = (lambda u0, u1, y0, y1, v0, v1, **k: box(u0, u1, y0, y1, v0, v1, PAINT, 0, seed=DARK_, **k)) if ax == 'x' else (lambda u0, u1, y0, y1, v0, v1, **k: box(v0, v1, y0, y1, u0, u1, PAINT, 0, seed=DARK_, **k))
    return [q(-a, a, y, y + .02, -b / 2, b / 2), q(-a, a, y + h - .02, y + h, -b / 2, b / 2), q(-a, a, y + .02, y + h - .02, -.007, .007, hide='+y -y')]
def frame(A, zs, z0, z1, x1, nx, nz, xe, e0=.01, e1=.01):
    """柱、主梁、次梁、屋面、女儿墙（西面一排）、雨棚"""
    column(A); X0 = 47.74; W = x1 - X0; z0r, z1r = z0 + e0, z1 - e1; A.proto('mb', 'beam', 'steel', hbeam(xe - XW + .54, .5, .24), 3., 'box', 3, mass=(xe - XW + .56) * 90, bend=14)
    for z in zs:
        for x in (XW, xe): A.w('col', x, GF, z)
        A.w('mb', (XW + xe) / 2, 4.9, z, floor=1)
    spans = [(max(z0r, a + .12), min(z1r, b - .12)) for a, b in zip((z0 - .12, *zs), (*zs, z1 + .12)) if b - a > 2.5]
    for i, (a, b) in enumerate(spans):
        n = 'sb' + str(round((b - a) * 10)); n in A.protos or A.proto(n, 'beam', 'steel', hbeam(b - a - .01, .3, .16, 'z'), 2., 'box', 2, mass=(b - a) * 40, bend=18)
        for x in np.linspace(XW, xe, 5 if W > 10 else 4)[1:-1]: A.w(n, x, 5.1, (a + b) / 2, floor=1)
    w, d = W / nx, (z1r - z0r) / nz; rf = [box(-w / 2 + .005, w / 2 - .005, 0, .2, -d / 2 + .005, d / 2 - .005, CON, 0, {'+y': ROOF, '-y': GALV}).split('x', [0]).split('z', [0])]
    A.proto('roof', 'slab', 'concrete', rf, 1.6, 'box', 4, [((x, .09, -d / 2 + .03), (x, .09, d / 2 - .03)) for x in np.linspace(-w / 2 + .3, w / 2 - .3, 4)], amp=.04, bar_r=.008, cells=1)
    for i in range(nx):
        for j in range(nz): A.w('roof', X0 + w * (i + .5), 5.4, z0r + d * (j + .5), floor=1)
    # 女儿墙和门楣上方的金属板，竖缝在贴图里；压顶下有雨水拖痕
    pw = (z1 - z0) / 6; h = PAR - 4.34; A.proto('para', 'wall', 'steel', streak([box(0, pw - .008, 0, h, -.12, 0, PANEL, 0, {'-z': GALV}, seed=LGREY)], [(pw * .25, h, 1.3, .14, .45), (pw * .62, h, .8, .10, .35), (pw * .9, h, 1.6, .12, .4)]) + [box(0, pw - .008, h, h + .06, -.17, .04, GALV, 0, seed=sd(6))], .8, 'box', 3, mass=210, bend=14)
    for i in range(6): A.w('para', 47.6, 4.34, z0 + pw * i + .004, -90, 1)
    canopy(A, zs, z0, z1)
    for z in np.arange(z0 + 1, z1, 2.): A.lamps += [((44.4 - A.o[0], 3.7, z - A.o[2]), .8), ((46.7 - A.o[0], 3.7, z - A.o[2]), .8), ((45.5 - A.o[0], .9, z - A.o[2]), 1.0)]
def disc(x, z, y, r, n, lay, seed, em=0.):
    """朝下的圆片：筒灯"""
    c = Comp([Face(mk([(x + r * math.cos(t), y, z + r * math.sin(t)) for t in np.arange(n) * 2 * math.pi / n], (0, -1., 0), em=em), lay, seed)], False, False); uvbox(c.f[0].A, np.array([0, -1., 0]), np.zeros(3)); c.thin = True; return c
def canopy(A, zs, z0, z1):
    """临街大雨棚：前排圆钢柱（写成 beam，见规格第 5 节），变截面挑梁，浅色铝板吊顶带筒灯，外缘一条玻璃"""
    A.proto('cbase', 'prop', 'concrete', [box(-.24, .24, -.2, .06, -.24, .24, KERB, .02, seed=sd(4))], 5., 'box', 3); A.proto('cpost', 'beam', 'steel', [cyl((0, .06, 0), (0, 3.86, 0), .11, 10, PAINT, seed=LIGHT_), cyl((0, .06, 0), (0, .10, 0), .19, 12, GALV), cyl((0, 1.05, 0), (0, 1.13, 0), .114, 10, PAINT, seed=YEL)], 2.6, 'box', 2, mass=240, bend=20)
    g = prism([(-4.35, 4.02), (-4.35, 4.16), (.62, 4.30), (.62, 3.86)][::-1], 'z', -.07, .07, PAINT, DARK_); A.proto('carm', 'beam', 'steel', [g, box(-4.35, .62, 4.29, 4.31, -.13, .13, PAINT, 0, seed=DARK_)], 2.4, 'box', 2, mass=430, bend=14)
    d = (z1 - z0) / 10
    for z in zs: a = A.w('cbase', 43.4, .15, z, anc=True); b = A.w('cpost', 43.4, .15, z); A.link(a, b, 160); A.w('carm', 47.1, 0, z, floor=1)
    dl = [k for x in (-1.2, 1.1) for k in (disc(x, 0, -.004, .10, 8, PAINT, LIGHT_), glow([disc(x, 0, -.007, .078, 8, BLANK, .5, 1.)])[0])]
    A.proto('cpan', 'slab', 'steel', [box(-1.98, 1.98, 0, .16, -d / 2 + .004, d / 2 - .004, PANEL, 0, {'+y': GALV, '-y': WOOD, '-x': PAINT}, seed=sd(3)).split('x', [0])] + dl, .8, 'box', 3, mass=230, bend=12)
    A.proto('cedge', 'beam', 'steel', [box(-.09, .09, 0, .34, -d / 2 + .004, d / 2 - .004, PANEL, 0, seed=NAVY), box(.09, .84, .26, .31, -.03, .03, PAINT, 0, seed=DARK_, hide='+x -x').detail(), box(-.094, -.09, .13, .19, -d / 2, d / 2, BLANK, 0, em=.85, hide='+x')], .8, 'box', 2, mass=85, bend=12)
    A.proto('cglass', 'glass', 'glass', [k.xf(rot('x', 90)) for k in pane(-.36, .36, -d / 2 + .05, d / 2 - .05, 0, t=.006)], .1, 'none')
    for i in range(10):
        z = z0 + d * (i + .5); A.w('cpan', 45.6, 4.32, z, floor=1); e = A.w('cedge', 42.75, 4.10, z, floor=1); q = A.w('cglass', 43.22, 4.44, z, floor=1); A.link(q, len(A.pieces) - 3, 1.)
        A.link(e, len(A.pieces) - 3, 40)
def swall(A, name, w, h, t=.12, face=TILE_W, up=IWALL, back=PLASTER, s1=sd(1), s2=sd(0), dado=2.4, mass=None, extra=()):
    """实墙：正面 +Z，左下角原点，下半砖、上半涂料"""
    b = [box(0, w - .006, 0, min(dado, h), -t, 0, face, 0, {'-z': back, '+x': ROUGH, '-x': ROUGH}, hide='+y' if h > dado else '', seed=s1).split('y', [.3, 1.3, min(dado, h) - .05]).split('x', [w / 3, w * 2 / 3]), box(0, w - .006, 0, .1, 0, .012, KERB, 0, hide='-z', seed=sd(6))]
    if h > dado: b += [box(0, w - .006, dado, h, -t, 0, up, 0, {'-z': back, '+x': ROUGH, '-x': ROUGH}, hide='-y', seed=s2).split('x', [w / 3, w * 2 / 3]), box(0, w - .006, dado - .02, dado + .02, 0, .012, CAR, 0, hide='-z', seed=SILV)]
    A.proto(name, 'wall', 'brick', b + list(extra), 1.1, 'box', 4, amp=.05, cells=1, mass=mass)
def hook(A, i, to, kn):
    """吊着的件挂到最近的屋面板（雨棚板）上，不靠旁边的吊牌"""
    p = A.pieces[i]['t']; A.link(i, min((k for k, q in enumerate(A.pieces) if q['p'] == to), key=lambda k: np.hypot(*(A.pieces[k]['t'] - p)[[0, 2]])), kn)
def ceiling_(A, x0, x1, z0, z1, nx, nz, skip=lambda x, z: False):
    """铝扣板吊顶：吊杆挂在屋面板上，每块里有一两格错位、发黄"""
    w, d = (x1 - x0) / nx, (z1 - z0) / nz; r = np.random.default_rng(8)
    for v in range(3):
        c = [box(-w / 2 + .004, w / 2 - .004, 0, .03, -d / 2 + .004, d / 2 - .004, ICEIL, 0, {'+y': GALV}, seed=sd(0)).split('x', [0]).split('z', [0])]
        for _ in range(1 + v % 2): x, z = (int(r.integers(-1, 2)) - .5) * .5, (int(r.integers(-2, 2)) + .5) * .5; c.append(card([(x - .24, -.006, z - .24), (x + .24, -.006 - .008 * v, z - .24), (x + .24, -.006 - .008 * v, z + .24), (x - .24, -.006, z + .24)], ICEIL, seed=sd(7 if v else 5)))
        c += [tube([(u * w * .3, .03, q * d * .3), (u * w * .3, 1.19, q * d * .3)], .006, 3, GALV, ends=False) for u in (-1, 1) for q in (-1, 1)]
        if v == 1: c += [cyl((.4, -.02, .9), (.4, 0, .9), .10, 9, PLASTIC, seed=WHT), lathe([(0, -.075), (.05, -.05), (.066, -.02)], (-.5, 0, -.9), n=8, lay=PLASTIC, seed=BLK_)]
        A.proto(f'ceil{v}', 'prop', 'steel', c, .3, 'box', 2, mass=48, bend=16)
    rf = [(i, q['t']) for i, q in enumerate(A.pieces) if q['p'] == 'roof']
    for i in range(nx):
        for j in range(nz):
            x, z = x0 + w * (i + .5), z0 + d * (j + .5)
            if skip(x, z): continue
            k = A.w(f'ceil{(i * 2 + j) % 3}', x, CEIL, z, floor=1); p = A.pieces[k]['t']; a = min(rf, key=lambda q: np.hypot(*(q[1] - p)[[0, 2]]))[0]; A.link(a, k, 5)
def bars(A, L_, l=3.1):
    """通长灯带，一段一件，吊在吊顶下"""
    A.proto('bar', 'prop', 'plastic', glow(battens(l, .20)), .15, 'box', 1, mass=7)
    for x, z0, z1 in L_:
        n = max(1, round((z1 - z0) / l))
        for i in range(n): A.w('bar', x, CEIL, z0 + (z1 - z0) * (i + .5) / n, floor=1)
        A.lampline(x, CEIL - .12, z0, z1)
def header(A, name, w, shut=True):
    """门楣：外包金属板，里面收着卷帘，露一截帘底和底梁；两边是卷帘导轨"""
    c = [box(0, w, 3.05, 4.34, -.40, 0, PANEL, 0, {'-y': PAINT, '-z': IWALL}, seed=LGREY).split('x', [w / 2])]
    if shut: c += [box(.05, w - .05, 2.80, 3.05, -.215, -.185, SHUTTER, 0, seed=sd(2), hide='+y'), box(.05, w - .05, 2.73, 2.80, -.235, -.165, GALV, 0)] + [box(a, a + .05, 0, 3.05, -.25, -.15, GALV, 0, hide='+y -y').detail() for a in (0, w - .05)]
    A.proto(name, 'wall', 'steel', c, .9, 'box', 3, mass=70 * w, bend=12)
def screenwall(A, name, w, post_=(), h=3.05, m=None):
    """落地玻璃隔断：正面 +Z，左下原点"""
    z = -.18; q = dict(lay=PAINT, bev=0, seed=DARK_); n = m or max(1, round(w / 1.3)); X = np.linspace(0, w, n + 1); f = [box(0, w, 0, .14, z - .05, z + .05, **q), box(0, w, h - .07, h, z - .05, z + .05, **q), box(0, w, 2.2, 2.26, z - .04, z + .04, **q)] + [box(max(0, x - .03), min(w, x + .03), .14, h - .07, z - .04, z + .04, hide='+y -y', **q) for x in X]; g = []
    for a, b in zip(X[:-1], X[1:]): g += pane(a + .035, b - .035, .14, 2.2, z) + pane(a + .035, b - .035, 2.26, h - .07, z)
    f += [box(x, x + u, y, y + u * 2, z - .012, z - .006, PLASTIC, 0, {'+z': S(k, .3)}, seed=WHT, hide='+x -x +y -y').detail() for k, x, y, u in post_]
    A.proto(name, 'wall', 'steel', f, .5, 'box', 3, mass=60 * w, bend=20); A.proto(name + '_g', 'glass', 'glass', g, .1, 'none')
def pair(A, name, x, y, z, yaw=0, floor=0): a = A.w(name, x, y, z, yaw, floor); A.link(a, A.w(name + '_g', x, y, z, yaw, floor), 1.); return a
def hang(w, h, t, front, back=None, rod=.6, seed=BLK_):
    """吊牌：中心原点，正面 +Z。front、back 是贴在面上的零件"""
    c = [box(-w / 2, w / 2, -h / 2, h / 2, -t / 2, t / 2, PLASTIC, .006, seed=seed)] + list(front) + [tube([(u * w * .38, h / 2, 0), (u * w * .38, h / 2 + rod, 0)], .012, 5, PAINT, DARK_, ends=False) for u in (-1, 1)]
    return c + [k.xf(rot('y', 180)) for k in (back or ())]
def panel_(w, h, z, seed, em=.5, x=0., y=0., lay=BLANK):
    if lay == BLANK and seed == sd(0) and em > .3: return card([(x - w / 2, y - h / 2, z), (x + w / 2, y - h / 2, z), (x + w / 2, y + h / 2, z), (x - w / 2, y + h / 2, z)], S(None, em * .85, SIGN, WHITE))
    return card([(x - w / 2, y - h / 2, z), (x + w / 2, y - h / 2, z), (x + w / 2, y + h / 2, z), (x - w / 2, y + h / 2, z)], lay, seed=seed, em=em)
def poster(A, face, w=.62, em=.55, h=None): n = 'ad_' + face; n in A.protos or A.proto(n, 'sign', 'plastic', ad(w, h or w * 1.9, face, em), .3, 'box', 1, mass=11); return n

# ================= 北半 =================
PATH = [((47, 30.2), (53, 31.6)), ((47, 22.8), (53, 30.6)), ((54.3, 31.6), (57.2, 35.6)), ((54.3, 32.5), (59.9, 33.2)), ((50.4, 23.), (55.2, 22.5)), ((49.8, 33.), (50.6, 47.8)), ((47., 44.6), (51, 44.6))]
def st_hall_n():
    A = H('st_hall_n'); z0, z1 = 18.1, 38.1
    T = {(0, 2): bumps(47.62, 51.52, 32.45, 32.75, 'x'), (1, 2): bumps(51.8, 52.4, 32.3, 32.9), (2, 3): bumps(56.2, 58.1, 35.4, 36.0)}
    X = (47.62, 51.72, 55.82, 59.88); Z = np.linspace(z0 + .01, z1 - .01, 5)
    for i in range(3):
        for j in range(4): floor_(A, f'fl{i}{j}', X[i], X[i + 1], Z[j], Z[j + 1], PATH, 20 + i * 4 + j, tac=T.get((i, j), ()))
    frame(A, ZN, z0, z1, 59.9, 4, 5, XE, e0=.13)
    # 西面：两个敞口门洞，南边半跨是玻璃隔断
    header(A, 'hd', 6.86); header(A, 'hd_c', 3.92, False)
    A.w('hd', 47.64, GF - .17, ZN[0] + .27, -90, 1); A.w('hd', 47.64, 0, ZN[1] + .27, -90, 1); A.w('hd_c', 47.64, 0, ZN[2] + .27, -90, 1)
    screenwall(A, 'gw', 3.90, (('p_map', .3, .95, .75), ('p_timetable', 1.65, .95, .75), ('p_travel', 2.95, .95, .75)), 2.87, 3); pair(A, 'gw', 47.64, GF, ZN[2] + .27, -90)
    swall(A, 'pier', .70, 4.15, .44, TILE_BE, PANEL, TILE_BE, sd(1), LGREY, 1.2); A.w('pier', 47.62, GF, z0 + .01, -90)
    # 北面：下半砖，上半一条高窗，把厅里的光漏出去
    w = 12.2 / 4; q = dict(lay=PAINT, bev=0, seed=DARK_); op = (.12, w - .12, 2.25, 3.65); b = panel(w - .008, 4.16, .14, op, TILE_W, TILE_W, seed=sd(4), bev=0) + [box(op[0], op[1], y, y + .05, -.10, -.02, **q) for y in (op[2], op[3] - .05)] + [box(x - .025, x + .025, op[2] + .05, op[3] - .05, -.10, -.02, hide='+y -y', **q) for x in np.linspace(op[0] + .025, op[1] - .025, 4)]
    A.proto('nw', 'wall', 'brick', b, 1.1, 'box', 4, amp=.05, cells=1); A.proto('nw_g', 'glass', 'glass', pane(op[0] + .03, op[1] - .03, op[2] + .05, op[3] - .05, -.06), .1, 'none')
    for i in range(4): pair(A, 'nw', 59.88 - w * i, GF, z0 + .004, 180)
    A.proto('para_n', 'wall', 'steel', [box(0, w - .008, 0, PAR - 4.34, -.12, 0, PANEL, 0, {'-z': GALV}, seed=LGREY), box(0, w - .008, PAR - 4.34, PAR - 4.28, -.17, .04, GALV, 0, seed=sd(6))], .8, 'box', 3, mass=190, bend=14)
    for i in range(4): A.w('para_n', 59.88 - w * i, 4.34, z0 + .002, 180, 1)
    # 东面：贴着高架，中间开口通付费通道
    # 朝高架底下的一面用抹灰：金属板没有漫反射，桥底下照不到天，会是一片死黑
    swall(A, 'ew', 3.12, 4.15, s2=sd(0)); [A.w('ew', 59.78, GF, z0 + .02 + 3.12 * i, -90) for i in range(3)]; swall(A, 'ew3', 3.12, 4.15, s2=sd(0)); A.w('ew3', 59.78, GF, z0 + .02 + 3.12 * 3, -90); swall(A, 'ew2', 1.96, 4.15); A.w('ew2', 59.78, GF, 36.1, -90)
    A.proto('eh', 'wall', 'steel', [box(0, 5.4, 2.95, 4.32, -.12, 0, PANEL, 0, {'+z': IWALL}, seed=LGREY).split('x', [1.8, 3.6]).split('y', [3.3])], .9, 'box', 3, mass=420, bend=10); A.w('eh', 59.78, 0, 30.68, -90, 1)
    # 售票机后墙、付费区北隔墙、玻璃栏、有人窗口
    swall(A, 'tw', 3.28, 4.02, face=PANEL, s1=sd(6), dado=2.1); [A.w('tw', 56.42, GF, 18.27 + 3.28 * i, -90) for i in range(3)]
    swall(A, 'pw', 3.24, 4.02, back=TILE_W); A.w('pw', 56.54, GF, 28.26)
    g = dict(lay=CAR, bev=0, seed=SILV); A.proto('fence', 'wall', 'steel', [box(0, 1.83, y, y + .05, -.025, .025, **g) for y in (.06, 1.85)] + [box(x, x + .05, 0, 1.9, -.03, .03, **g) for x in (0, 1.78)], .4, 'box', 2, mass=38); A.proto('fence_g', 'glass', 'glass', pane(.05, 1.78, .11, 1.85, 0, .006), .1, 'none')
    for i in range(2): pair(A, 'fence', 52.72 + 1.85 * i, GF, 28.22)
    for nm, L_, n in (('bw', 2.60, 2), ('bn', 3.26, 3)):
        XX = np.linspace(0, L_, n + 1); A.proto(nm, 'wall', 'steel', [box(0, L_, 0, 1.0, -.08, 0, PANEL, 0, seed=sd(6)), box(-.02, L_, 1.0, 1.04, -.30, .10, KERB, 0, seed=sd(0)), box(0, L_, 2.30, 2.72, -.10, .02, PAINT, 0, seed=sd(1)), box(0, L_, .1, .16, 0, .004, PLASTIC, 0, seed=GREEN, hide='-z')] + [box(max(0, x - .025), min(L_, x + .025), 1.04, 2.30, -.065, -.015, hide='+y -y', **g) for x in XX] + ([text('改札', .26, L_ / 2, 2.51, .024, BLANK, .5, .8)] if nm == 'bw' else [text('精算所', .2, L_ / 2, 2.51, .024, BLANK, .5, .8)]), .6, 'box', 3, mass=75 * L_, bend=16)
        A.proto(nm + '_g', 'glass', 'glass', [k for a, b in zip(XX[:-1], XX[1:]) for k in pane(a + .03, b - .03, 1.04 if b < L_ - .1 or nm == 'bn' and 0 else 1.28, 2.30, -.04)], .1, 'none')
    pair(A, 'bw', 52.6, GF, 35.46, -90); pair(A, 'bn', 55.88, GF, 35.46, 180); swall(A, 'be', 2.58, 2.72, .06, IWALL, dado=9, extra=[box(.5, 1.5, 1.35, 1.72, 0, .012, PLASTIC, 0, seed=YEL, hide='-z'), text('足元注意', .20, 1.0, 1.535, .014, PLASTIC, BLK_)]); A.w('be', 55.92, GF, 38.05, 90)
    A.proto('desk', 'prop', 'wood', [box(-.9, .9, .70, .74, -.32, .32, PANEL, 0, seed=sd(6)), box(-.88, -.5, 0, .70, -.3, .3, PAINT, 0, seed=sd(7)), box(.5, .88, 0, .70, -.3, .3, PAINT, 0, seed=sd(7))] + [k for x in (-.35, .3) for k in (box(x - .26, x + .26, .86, 1.18, -.12, -.09, PLASTIC, 0, {'+z': sub('p_timetable', .05, .05, .95, .45, .3)}, seed=BLK_), box(x - .03, x + .03, .74, .88, -.13, -.09, PLASTIC, 0, seed=BLK_))] + [box(-.2, .2, .44, .5, .6, 1.0, FABRIC, 0, seed=sd(5)), box(-.2, .2, .55, 1.0, .98, 1.03, FABRIC, 0, seed=sd(5)), cyl((0, 0, .8), (0, .44, .8), .03, 6, PAINT, seed=DARK_)], .5, 'box', 3, mass=70); A.w('desk', 54.2, GF, 36.3, 0)
    ceiling_(A, 48.06, 59.78, 18.26, 38.08, 4, 5); bars(A, ((50.5, 18.5, 37.9), (55.0, 18.5, 37.9), (58.1, 28.6, 37.8))); A.lampline(50.4, 4.08, 38.3, 45, .42); A.lampline(62.4, 3.0, 32.8, 35.6, 1.)
    # 标识：检票口上方两段方向牌、三块信息屏、售票口横条和运价图
    for k, s_, c_ in ((0, '1番のりば 月見台方面', sd(6)), (1, '2番のりば 東桜木方面', sd(4))):
        A.proto(f'dir{k}', 'sign', 'plastic', hang(3.40, .46, .16, [panel_(3.30, .40, .083, sd(0), .8), box(-1.65, 1.65, -.20, -.15, .083, .086, PLASTIC, 0, seed=c_, em=.35, hide='-z'), text(s_, .27, 0, .025, .087, PLASTIC, BLK_)], None, 1.15), .4, 'box', 2, mass=46); hook(A, A.w(f'dir{k}', 53.3, 2.80, 30.15 + 3.5 * k, -90, 1), 'roof', 8)
    # 发车屏：这里只有黑壳和绿、蓝色条，字由 hall.ts 贴上去，和站台的发车标同一张画布，时刻跟着电车走
    for k, c_ in (('led_a', GREEN), ('led_b', sd(4))): A.proto(k, 'sign', 'plastic', hang(1.90, .68, .14, [box(-.95, .95, -.34, -.31, .07, .075, PLASTIC, 0, seed=c_, em=.4, hide='-z')], None, .59), .4, 'box', 2, mass=30)
    for k, z in (('led_a', 29.9), ('led_b', 32.0), ('led_a', 34.1)): hook(A, A.w(k, 51.2, 3.27, z, -90, 1), 'roof', 6)
    A.proto('fare', 'sign', 'plastic', faremap(), .4, 'box', 2, mass=62); A.w('fare', 56.41, 2.25, 22.5, -90)
    A.proto('kippu', 'sign', 'plastic', [box(-2.6, 2.6, 0, .42, 0, .09, PAINT, .006, seed=sd(1), hide='-z'), text('きっぷうりば', .30, -1.2, .21, .092, BLANK, .5, .85), text('Tickets', .20, .9, .20, .092, BLANK, .5, .7)], .4, 'box', 2, mass=24); A.w('kippu', 56.41, 3.55, 22.5, -90)
    for f, x, z, yw in (('p_travel', 56.41, 26.2, -90), ('p_live', 56.41, 27.3, -90), ('p_movie', 57.4, 28.27, 0), ('p_travel', 58.6, 28.27, 0), ('p_map', XW + .29, ZN[1], 90), ('p_timetable', XW + .29, ZN[2], 90)): A.w(poster(A, f, .50 if f in ('p_map', 'p_timetable') else .66), x, GF + 1.0, z, yw)
    A.proto('hydrant', 'prop', 'steel', [box(-.33, .33, 0, 1.25, 0, .2, PAINT, .008, seed=sd(3), hide='-z'), box(-.28, .28, .1, .75, .2, .206, PAINT, 0, seed=sd(6), hide='-z'), cyl((0, 1.0, .2), (0, 1.0, .26), .06, 12, BLANK, em=.0), lathe([(.055, 0), (.045, .035), (0, .05)], (0, 1.12, .2), 'z', 10, PLASTIC, sd(3), .9)], .7, 'box', 2, mass=55); A.w('hydrant', 59.1, GF, 28.27)
    A.proto('exit', 'sign', 'plastic', [box(-.28, .28, -.14, .14, -.035, .035, PLASTIC, .004, seed=WHT), card([(-.13, -.12, .037), (.13, -.12, .037), (.13, .12, .037), (-.13, .12, .037)], sub('s_signal', .03, .535, .22, .73, .8))], .3, 'box', 1, mass=5)
    for z in (22.8, 30.2): A.w('exit', 48.1, 3.6, z, 90, 1)
    # 站名横额：立在雨棚前沿上，从路口一路看得见
    sg = [box(-3.7, 3.7, 0, 1.12, -.14, .10, PAINT, .01, seed=DARK_), panel_(7.3, 1.02, .103, sd(0), .85, 0, .56), box(-3.65, 3.65, .05, .13, .103, .107, PLASTIC, 0, seed=GREEN, em=.3, hide='-z'), text('霞ヶ原駅', .66, -.80, .64, .108, PLASTIC, BLK_, align='r'), text('西口', .66, -.35, .64, .108, PLASTIC, BLK_, align='l'), text('Kasumigahara Sta.', .20, 3.50, .75, .108, PLASTIC, BLK_, align='r'), text('West Exit', .20, 3.50, .46, .108, PLASTIC, BLK_, align='r')] + [tube([(x, .9, -.14), (x, 0, -.75)], .025, 5, PAINT, DARK_, ends=False) for x in (-3, 0, 3)]
    A.proto('name', 'sign', 'steel', sg, .7, 'box', 2, mass=260, bend=14); i = A.w('name', 42.9, 4.46, 30.2, -90, 1); [A.link(i, k, 14) for k, q in enumerate(A.pieces) if q['p'] == 'cedge' and abs(q['t'][2] + A.o[2] - 30.2) < 3.5]
    roofs(A, (47.6, 59.9, 4.3, 38.12, 50.), (59.92, 75., 3.2, 30.6, 37.6)); under(A, (22.8, 30.2)); rooftop(A, ((55.2, 22.), (55.2, 25.5), (51.5, 34.5)))
    A.size = [17.3, 6.46, 20.]; return A
def under(A, zs):
    """雨棚下的出入口吊牌，两面都有字"""
    f = [panel_(2.5, .40, .083, sd(0), .8), text('西口', .32, -.55, .0, .087, PLASTIC, BLK_), text('West Exit', .20, .45, .0, .087, PLASTIC, BLK_)]; A.proto('west', 'sign', 'plastic', hang(2.56, .46, .16, f, f, .36), .4, 'box', 2, mass=36)
    for z in zs: hook(A, A.w('west', 46.3, 3.62, z, -90, 1), 'cpan', 7)
def rooftop(A, L_):
    A.proto('ac', 'prop', 'steel', [box(-.50, .50, .10, 1.35, -.36, .36, PAINT, 0, seed=sd(6)), box(-.46, .46, 0, .10, -.30, .30, GALV, 0, hide='-y +y')] + [k.xf(rot('x', 180), (0, 1.352, 0)) for k in (disc(0, 0, 0, .30, 12, PLASTIC, BLK_), disc(0, 0, -.02, .09, 8, PAINT, LIGHT_))], .8, 'box', 2, mass=95, bend=16)
    for x, z in L_: A.w('ac', x, TOP, z, -90, 1); A.w('ac', x + .0, TOP, z + 1.1, -90, 1)
def faremap():
    """运价图：灯箱板上的线路折线、站点和票价，全是平面色块"""
    c = [box(-2.5, 2.5, 0, 1.22, 0, .07, CAR, .006, seed=SILV, hide='-z'), panel_(4.9, 1.14, .072, sd(0), .75, 0, .61)]; r = np.random.default_rng(4)
    def line(P, s_, w=.032):
        for (x0, y0), (x1, y1) in zip(P[:-1], P[1:]): d = unit([x1 - x0, y1 - y0, 0]) * w / 2; n = np.array([-d[1], d[0], 0]); a, b = np.array([x0, y0, .074]) - d, np.array([x1, y1, .074]) + d; c.append(card([a - n, b - n, b + n, a + n], PLASTIC, seed=s_, em=.18))
    def stops(P, n, fare):
        P = np.array(P); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
        for i, t in enumerate(np.linspace(s[0], s[-1], n)):
            x, y = np.interp(t, s, P[:, 0]), np.interp(t, s, P[:, 1]); c.append(panel_(.052, .052, .076, BLK_, 0, x, y, PLASTIC)); c.append(panel_(.036, .036, .077, sd(0), .5, x, y)); f = fare + 10 * int(abs(i - n / 2) * 3); c.append(text(str(f), .065, x, y - .085, .076, PLASTIC, BLK_)) if i % 3 == 0 else None
    M = [(-2.2, .35), (-1.5, .35), (-1.1, .60), (1.2, .60), (1.6, .85), (2.2, .85)]; line(M, sd(6)); B = [(-1.9, .95), (-.6, .95), (-.2, .60)]; line(B, sd(3)); Q = [(.3, .60), (.7, .25), (2.1, .25)]; line(Q, sd(4)); stops(M, 15, 150); stops(B, 6, 170); stops(Q, 7, 160)
    c += [panel_(.62, .15, .078, sd(3), .3, .1, .78, PLASTIC), text('霞ヶ原', .12, .1, .78, .080, BLANK, .5, .8), text('月見台', .10, -2.1, .52, .078, PLASTIC, BLK_), text('東桜木', .10, 2.1, 1.0, .078, PLASTIC, BLK_)]; return c

# ================= 南半 =================
def st_hall_s():
    A = H('st_hall_s'); z0, z1 = 38.1, 58.1; X = (47.62, 51.75, 55.90); Z = np.linspace(z0 + .01, z1 - .01, 5); T = {(0, 1): bumps(47.62, 48.52, 44.45, 44.75, 'x')}
    for i in range(2):
        for j in range(4): floor_(A, f'fl{i}{j}', X[i], X[i + 1], Z[j], Z[j + 1], PATH, 40 + i * 4 + j, tac=T.get((i, j), ()))
    frame(A, ZS, z0, z1, 55.92, 3, 5, 55.6, e1=.13); W = 55.92 - 47.62
    header(A, 'hd_a', 2.02, False); A.w('hd_a', 47.64, 0, z0 + .01, -90, 1); header(A, 'hd', 7.66); A.w('hd', 47.64, 0, ZS[0] + .27, -90, 1); header(A, 'hd_k', 7.66, False); A.w('hd_k', 47.64, 0, ZS[1] + .27, -90, 1); header(A, 'hd_z', 1.0, False); A.w('hd_z', 47.64, 0, ZS[2] + .29, -90, 1)
    screenwall(A, 'gw', 2.0, (('p_travel', .3, .95, .75), ('p_movie', 1.2, .95, .6)), 2.87, 2); pair(A, 'gw', 47.64, GF, z0 + .02, -90)
    screenwall(A, 'kw', 5.5, (('p_highball', .25, 1.0, .5), ('p_job', 4.7, 1.0, .5)), 2.87, 4); pair(A, 'kw', 47.64, GF, ZS[1] + .27, -90)
    swall(A, 'pier', 1.0, 4.15, .44, TILE_BE, PANEL, TILE_BE, sd(1), LGREY, 1.2); A.w('pier', 47.62, GF, ZS[2] + .29, -90)
    w = W / 3; swall(A, 'sw', w, 4.15, .14, TILE_W, PANEL, TILE_W, sd(4), LGREY, 2.8); [A.w('sw', 47.64 + w * i, GF, z1 - .004) for i in range(3)]
    A.proto('para_s', 'wall', 'steel', [box(0, w - .008, 0, PAR - 4.34, -.12, 0, PANEL, 0, {'-z': GALV}, seed=LGREY), box(0, w - .008, PAR - 4.34, PAR - 4.28, -.17, .04, GALV, 0, seed=sd(6))], .8, 'box', 3, mass=180, bend=14); [A.w('para_s', 47.64 + w * i, 4.34, z1 - .002, 0, 1) for i in range(3)]
    # 值班室：朝厅里一面墙，带窗和门；北墙接有人窗口
    L_ = 3.45; op = (.5, 2.0, 1.0, 2.2); g = dict(lay=CAR, bev=0, seed=SILV)
    A.proto('ow', 'wall', 'brick', panel(L_ - .006, 4.02, .12, op, TILE_W, IWALL, seed=sd(1), bev=0) + [box(op[0], op[1], y, y + .04, -.09, -.03, **g) for y in (op[2], op[3] - .04)] + [box(x - .02, x + .02, op[2] + .04, op[3] - .04, -.09, -.03, hide='+y -y', **g) for x in (op[0] + .02, 1.25, op[1] - .02)] + [box(0, L_ - .006, 0, .1, 0, .012, KERB, 0, hide='-z', seed=sd(6))], 1.1, 'box', 4, amp=.05, cells=1); A.proto('ow_g', 'glass', 'glass', pane(op[0] + .04, op[1] - .04, op[2] + .04, op[3] - .04, -.06), .1, 'none'); swall(A, 'ob', L_, 4.02)
    pair(A, 'ow', 52.6, GF, z0 + .16, -90); A.w('ob', 52.6, GF, z0 + .16 + L_, -90); A.w('ob', 52.6, GF, z0 + .16 + 2 * L_, -90); swall(A, 'on', 3.28, 4.02, back=TILE_W); A.w('on', 55.90, GF, z0 + .03, 180); swall(A, 'om', 3.2, 4.02, .1, IWALL, dado=9); A.w('om', 52.72, GF, z0 + .16 + L_)
    A.proto('door', 'prop', 'steel', [box(-.46, .46, 0, 2.1, 0, .045, PAINT, 0, seed=sd(6), hide='-z'), box(-.54, -.46, 0, 2.18, 0, .07, PAINT, 0, seed=sd(7)), box(.46, .54, 0, 2.18, 0, .07, PAINT, 0, seed=sd(7)), box(-.46, .46, 2.1, 2.18, 0, .07, PAINT, 0, seed=sd(7)), box(.32, .42, .98, 1.02, .045, .09, CAR, 0, seed=SILV), text('関係者以外立入禁止', .085, 0, 1.5, .047, PLASTIC, sd(3))], .5, 'box', 2, mass=52, bend=24); A.w('door', 52.6, GF, z0 + 3.0, -90)
    A.proto('odesk', 'prop', 'wood', [box(-.7, .7, .70, .74, -.35, .35, PANEL, 0, seed=sd(6)), box(-.68, -.3, 0, .70, -.3, .3, PAINT, 0, seed=sd(7)), box(.62, .68, 0, .70, -.3, .3, PAINT, 0, seed=sd(7)), box(-.1, .45, .86, 1.2, -.12, -.09, PLASTIC, 0, {'+z': sub('p_timetable', .05, .05, .95, .45, .3)}, seed=BLK_), box(-.2, .2, .44, .5, .55, .95, FABRIC, 0, seed=sd(5)), box(-.2, .2, .55, 1.0, .93, .98, FABRIC, 0, seed=sd(5)), cyl((0, 0, .75), (0, .44, .75), .03, 6, PAINT, seed=DARK_)], .5, 'box', 3, mass=48); A.w('odesk', 54.0, GF, 39.1, 0); A.w('odesk', 54.6, GF, 41.0, 180)
    A.proto('cab', 'prop', 'steel', [box(-.45, .45, 0, 1.8, -.25, .25, PAINT, 0, seed=sd(7)), box(-.005, .005, .05, 1.75, .25, .253, RUBBER, 0, hide='-z')] + [box(x, x + .02, .85, 1.0, .25, .27, CAR, 0, seed=SILV) for x in (-.06, .04)], .5, 'box', 2, mass=60, bend=16); A.w('cab', 55.3, GF, 40.6 + .0, -90)
    # 候车一角：海报、寻找、时刻表
    for f, z in (('p_timetable', 42.3), ('p_map', 43.4), ('p_travel', 45.3), ('p_live', 46.3), ('p_movie', 47.3)): A.w(poster(A, f, .66), 52.59, GF + 1.0, z, -90)
    # 小卖部：门头、玻璃、货架、冷柜、柜台
    zk = 48.86; A.proto('kf', 'sign', 'plastic', signbox(7.0, .62, .18, 'f_conbini', .8, seed=sd(7)), .5, 'box', 3, mass=90); A.w('kf', 52.0, 3.12, zk + .05, 180)
    A.proto('kh', 'wall', 'steel', [box(0, 7.5, 2.75, 4.02, -.12, 0, PANEL, 0, seed=LGREY)], .8, 'box', 3, mass=360, bend=10); A.w('kh', 55.86, GF - .17 + .17, zk + .14, 180, 1)
    screenwall(A, 'ks', 2.55, (('p_job', .2, 1.0, .5),), 2.75, 2); pair(A, 'ks', 55.86, GF, zk + .0, 180); pair(A, 'ks', 50.86, GF, zk + .0, 180)
    [(swall(A, 'kb' + 'ab'[i], 3.75, 4.02, .1, TILE_W, PLASTER, PANEL, dado=2.2), A.w('kb' + 'ab'[i], 48.32 + 3.75 * i, GF, 54.62)) for i in range(2)]
    r = np.random.default_rng(17); A.proto('gondola', 'prop', 'steel', shelf(r), .5, 'box', 2, mass=110, bend=16); [A.w('gondola', x, GF, z, 90) for x in (50.0, 51.9) for z in (51.2,)]
    A.proto('cooler', 'prop', 'steel', cooler(r), .7, 'box', 2, mass=240, bend=12); [A.w('cooler', 49.55 + 2.26 * i, GF, 53.88, 180) for i in range(2)]
    A.proto('kcount', 'prop', 'wood', [box(-1.1, 1.1, 0, .92, -.3, .3, WOOD, 0, {'+z': PANEL}, seed=sd(0)), box(-1.15, 1.15, .92, .96, -.34, .34, PANEL, 0, seed=sd(6)), box(.3, .72, .96, 1.25, -.15, .15, PLASTIC, .01, seed=BLK_), box(-.95, -.35, .96, 1.40, -.2, .2, CAR, 0, {'+z': sub('p_menu', .05, .2, .95, .6, .5)}, seed=SILV), box(-.2, .15, .96, 1.06, .05, .25, PLASTIC, 0, {'+y': sub('p_vend_b', 0, 0, 1, .3, 0)}, seed=WHT)], .5, 'box', 3, mass=95); A.w('kcount', 54.5, GF, 51.3, -90)
    A.proto('mag', 'prop', 'steel', magrack(), .4, 'box', 2, mass=34, bend=18); A.w('mag', 49.2, GF, zk - .28, 180)
    ceiling_(A, 48.06, 55.88, 38.14, 57.96, 3, 6); bars(A, ((50.3, 38.3, 48.6), (54.0, 38.3, 57.8), (50.8, 49.1, 57.8))); A.lampline(50.4, 4.08, 30, 37.9, .42)
    A.proto('fire', 'wall', 'steel', [box(0, 4.0, 3.72, 4.2, -.28, 0, PAINT, .006, seed=sd(6)), box(.05, 3.95, 3.66, 3.72, -.18, -.10, SHUTTER, 0, seed=sd(2)), box(0, .06, 0, 3.72, -.20, -.08, CAR, 0, seed=SILV).detail(), box(3.94, 4.0, 0, 3.72, -.20, -.08, CAR, 0, seed=SILV).detail()], .8, 'box', 2, mass=210, bend=10); A.w('fire', 48.45, GF - .17, z0 + .30)
    roofs(A, (47.6, 59.9, 4.3, 26., 38.08), (55.96, 59.9, 7.9, 38.1, 58.)); under(A, (44.6,)); rooftop(A, ((52., 43.),)); A.size = [13.3, 6.46, 20.]; return A
def shelf(r, L_=2.2):
    """小卖部货架：两面四层。商品是一排排盒子，正面取包装图"""
    c = [box(-L_ / 2, L_ / 2, 0, .12, -.38, .38, PAINT, 0, seed=WHT, hide='-y'), box(-L_ / 2, L_ / 2, .12, 1.40, -.012, .012, PANEL, 0, seed=WHT, hide='-y')]
    for sg in (1, -1):
        R = rot('y', 0 if sg > 0 else 180)
        for y, dd in ((.12, .38), (.46, .33), (.80, .30), (1.12, .27)):
            b = [box(-L_ / 2, L_ / 2, y - .02, y, .012, dd, PAINT, 0, seed=WHT, hide='-z'), box(-L_ / 2, L_ / 2, y - .03, y + .008, dd, dd + .005, PLASTIC, 0, {'+z': sub('h_vend', 0, .55, .5, 1, 0)}, seed=WHT, hide='-z -y')]; x = -L_ / 2 + .02
            while x < L_ / 2 - .16:
                w = r.uniform(.18, .40); h = r.uniform(.14, .27)
                if r.random() > .07: b.append(box(x, x + w - .01, y, y + h, .04, dd - .02 - r.choice([0, 0, .06]), PLASTIC, 0, {'+z': label(r)}, seed=sd(int(r.integers(8))), hide='-y -z'))
                x += w
            c += [k.xf(R) for k in b]
    return c
def cooler(r, w=2.2):
    """冷柜：玻璃门里亮着的饮料墙，每层一张整排标签"""
    c = [box(-w / 2, w / 2, 0, 2.1, -.62, -.56, PANEL, 0, seed=WHT, em=.15), box(-w / 2, w / 2, 0, .22, -.56, 0, PAINT, 0, seed=sd(7)), box(-w / 2, w / 2, 1.95, 2.2, -.56, .02, PAINT, 0, seed=sd(0))]; n = 3
    for i in range(n + 1): x = -w / 2 + w * i / n; c.append(box(x - .02, x + .02, .22, 1.95, -.05, .01, CAR, 0, seed=BLK_, hide='+y -y')); c.append(box(x - .012, x + .012, .22, 1.95, -.08, -.06, BLANK, 0, em=.9, hide='+y -y'))
    for y in (.24, .58, .92, 1.26, 1.60):
        c.append(box(-w / 2, w / 2, y - .012, y, -.55, -.10, PAINT, 0, seed=WHT, em=.1, hide='-z')); x = -w / 2 + .04
        while x < w / 2 - .1: m = int(r.integers(2, 4)); h = r.choice([.18, .24]); c.append(box(x, x + .07 * m - .012, y, y + h, -.24, -.14, PLASTIC, 0, {'+z': pack(int(r.integers(15)), .4)}, seed=sd(int(r.choice([0, 2, 5, 6]))), hide='-y -z', em=.15)); x += .07 * m
    return c
def magrack():
    c = [box(-.8, .8, 0, .3, -.2, .2, PAINT, 0, seed=sd(7)), box(-.8, .8, .3, 1.5, -.2, -.17, PAINT, 0, seed=sd(7))]; F = ('p_live', 'p_movie', 'p_travel', 'p_hair', 'p_job', 'p_estate', 'p_highball', 'p_karaoke')
    for j in range(3):
        for i in range(6): x = -.75 + i * .255; y = .34 + j * .38; z = .12 - j * .1; c.append(card([(x, y, z), (x + .21, y, z), (x + .21, y + .29, z - .07), (x, y + .29, z - .07)], sub(F[(i * 3 + j * 5) % 8], .0, .0, 1, .7, .0)))
        c.append(box(-.8, .8, .30 + j * .38, .34 + j * .38, -.17, .16 - j * .1, PAINT, 0, seed=sd(7)))
    return c

# ================= 楼梯间（站名墙、站钟） =================
def st_shed():
    A = H('st_shed'); XA, XB, ZL, ZM, ZH = 55.94, 59.88, 38.12, 43.6, 58.08; YL, YH = 7.9, 11.5; pw = (ZH - ZM) / 4; pn = (ZM - ZL) / 2
    A.proto('base', 'prop', 'concrete', [box(-.3, .3, -.3, .02, -.3, .3, CON, 0)], 5., 'box', 3); A.proto('col', 'column', 'steel', hsec(YH - GF, .2, .2, .012, .018), 3., 'box', 3, mass=560, bend=16); A.proto('bm', 'beam', 'steel', hbeam(XB - XA - .2, .3, .16), 2., 'box', 2, mass=170, bend=14)
    for z in (ZM + .15, 50.9, ZH - .16):
        for x in (XA + .24, XB - .14): a = A.w('base', x, GF - .02, z, anc=True); b = A.w('col', x, GF, z); A.link(a, b, 400)
        A.w('bm', (XA + XB) / 2 + .05, YH - .3, z, floor=1)
    def wall(name, w, y0, y1, seed, op=None, inn=IWALL, marks=()):
        h = y1 - y0; q = dict(lay=PAINT, bev=0, seed=DARK_); c = [box(0, w - .008, 0, h, -.10, 0, PANEL, 0, {'-z': inn}, seed=seed).split('x', [w * .2, w * .8])] if not op else panel(w - .008, h, .10, (op[0], op[1], op[2] - y0, op[3] - y0), PANEL, inn, seed=seed, bev=0)
        c = streak(c, marks)
        if op: a, b, ya, yb = op[0], op[1], op[2] - y0, op[3] - y0; c = c + [box(a, b, y, y + .05, -.08, .0, **q) for y in (ya, yb - .05)] + [box(max(a, x - .025), min(b, x + .025), ya + .05, yb - .05, -.08, 0, hide='+y -y', **q) for x in np.linspace(a, b, 4)]; A.proto(name + '_g', 'glass', 'glass', pane(a + .02, b - .02, ya + .04, yb - .04, -.05), .1, 'none')
        A.proto(name, 'wall', 'steel', c, .8, 'box', 3, mass=32 * w * h, bend=12)
    wall('w_lo', pw, GF, TOP, LGREY); wall('w_ln', pn, GF, TOP, LGREY); wall('w_up', pw, TOP, YH, DGREY, (.0 + .15, pw - .15, 6.62, 7.62)); wall('w_un', pn, TOP, YL, DGREY); wall('w_md', pw, TOP, 8.1, LGREY); wall('w_so', XB - XA, GF, TOP, LGREY, marks=[(1., 5.4, 2.5, .15, .4), (2.8, 5.4, 1.6, .12, .4)]); wall('w_su', XB - XA, TOP, YH, DGREY, (.6, 3.3, 8.9, 10.6)); wall('w_st', XB - XA, YL, YH, DGREY); wall('w_no', XB - XA, 4.3, YL, DGREY)
    up = []
    for i in range(4):
        z = ZM + pw * i; A.w('w_lo', XA, GF, z, -90); up.append(pair(A, 'w_up', XA, TOP, z, -90, 1)); A.w('w_lo', XB, GF, z + pw - .008, 90); A.w('w_md', XB, TOP, z + pw - .008, 90, 1)
    for i in range(2): z = ZL + pn * i; A.w('w_ln', XA, GF, z, -90); A.w('w_un', XA, TOP, z, -90, 1); A.w('w_ln', XB, GF, z + pn - .008, 90); A.w('w_un', XB, TOP, z + pn - .008, 90, 1)
    A.w('w_so', XA + .004, GF, ZH); pair(A, 'w_su', XA + .004, TOP, ZH, 0, 1); A.w('w_st', XB - .004, YL, ZM, 180, 1); A.w('w_no', XB - .004, 4.3, ZL, 180, 1)
    rf = lambda n, d: A.proto(n, 'slab', 'steel', [box(-(XB - XA) / 2 - .06, (XB - XA) / 2 + .06, 0, .14, -d / 2 + .004, d / 2 - .004, PANEL, 0, {'+y': ROOF, '-y': ICEIL}, seed=DGREY)], .9, 'box', 3, mass=60 * d * 4, bend=8); rf('rf_h', pw); rf('rf_l', pn); X = (XA + XB) / 2
    for i in range(4): A.w('rf_h', X, YH, ZM + pw * (i + .5), floor=1)
    for i in range(2): A.w('rf_l', X, YL, ZL + pn * (i + .5) - .01, floor=1)
    # 楼上平台：楼梯、扶梯到这里，往东走进站台侧墙的门洞
    d0, d1 = 55.93, 58.0; A.proto('land', 'slab', 'concrete', [box(XA + .11 - X, XB - X, -.2, -.003, d0 - 57, d1 - 57, CON, 0, {'-y': PLASTER})] + [card([(x0 - X, 0, z1_ - 57), (x1 - X, 0, z1_ - 57), (x1 - X, 0, z0_ - 57), (x0 - X, 0, z0_ - 57)], KERB, seed=sd(0)) for x0, x1 in ((XA + .12, 57.2), (57.21, 58.5), (58.51, XB)) for z0_, z1_ in ((d0, 56.96), (56.97, d1))] + tactile(56.2 - X, 58.1 - X, 56.2 - 57, 56.8 - 57, .001), 1.7, 'box', 5, [((x, -.1, -1.0), (x, -.1, .95)) for x in np.linspace(-1.7, 1.7, 7)], amp=.04, bar_r=.008); A.w('land', X, 8.21, 57)
    A.proto('lb', 'beam', 'steel', hbeam(XB - XA - .12, .25, .16), 2., 'box', 2, mass=150, bend=14); A.w('lb', X + .05, 7.76, d0 + .12); A.w('lb', X + .05, 7.76, d1 - .22)
    A.proto('bar', 'prop', 'plastic', glow(battens(2.4, .20)), .15, 'box', 1, mass=6)
    for z in (46., 49., 52., 55.): A.w('bar', 57.3, YH, z, floor=1); A.lampline(57.3, YH - .5, z - 1.4, z + 1.4, .9)
    for z in (39.6, 42.2): A.w('bar', 57.3, YL, z, floor=1); A.lampline(57.3, YL - .2, z - 1.2, z + 1.2, .7)
    wr = (55.9 - ZM - .2) / 4; A.proto('w_rl', 'wall', 'steel', [box(0, wr - .008, 0, 1.25, -.06, 0, PANEL, 0, {'-z': IWALL}, seed=LGREY).split('x', [wr / 3, wr * 2 / 3]).split('y', [.4]), box(0, wr - .008, 1.25, 1.29, -.08, .02, CAR, 0, seed=SILV)], .7, 'box', 2, mass=70, bend=14); [A.w('w_rl', XB - .02, 8.1, ZM + .2 + wr * (i + 1) - .008, 90, 1) for i in range(4)]
    # 站名：四个立体字，各自一件，会单个砸下来
    zc = 52.05; ho = text3('霞ヶ原駅', 2.2, .16, 0, 0, 0, em=1., gap=.10); glow(ho); y = 10.02
    for i, c in enumerate(ho):
        P = c.pts(); bk = [box(x - .04, x + .04, P[:, 1].min() + .1, P[:, 1].max() - .1, -.06, 0, PAINT, 0, seed=DARK_, hide='+y -y').detail() for x in np.linspace(P[:, 0].min() + .25, P[:, 0].max() - .25, 2)]; A.proto(f'ji{i}', 'sign', 'steel', [c] + bk, .5, 'box', 2, mass=(70, 34, 60, 70)[i], bend=20)
        k = A.w(f'ji{i}', XA - .07, y, zc, -90, 1); z = A.pieces[k]['t'][2] + A.o[2]; A.link(k, up[int(np.clip((z - ZM) / pw, 0, 3))], 6)
    # 站钟：指针两件由 hall.ts 按 now 转
    zc = 45.45; f = [cyl((0, 0, -.02), (0, 0, .10), .95, 28, PAINT, seed=DARK_, cap=PAINT), lathe([(.90, .10), (.90, .105), (0, .105)], n=28, axis='z', lay=BLANK, em=.85), lathe([(.95, .10), (.95, .14), (.90, .14), (.90, .10)], n=28, axis='z', lay=PAINT, seed=DARK_)]
    for i in range(12): a = math.radians(30 * i); l = .16 if i % 3 == 0 else .09; f.append(card([(-.022, .84 - l, .108), (.022, .84 - l, .108), (.022, .84, .108), (-.022, .84, .108)], PLASTIC, seed=BLK_).xf(rot('z', -30 * i)))
    A.proto('clock', 'sign', 'steel', f, .6, 'box', 2, mass=85, bend=16); k = A.w('clock', XA - .02, 10.02, zc, -90, 1); A.link(k, up[0], 9)
    for n, l, w, dz, fl, a in (('hand_h', .50, .075, .115, 20, 18.7 * 30), ('hand_m', .76, .05, .122, 21, 42 * 6)):
        A.proto(n, 'prop', 'plastic', [prism([(-w / 2, -.12), (w / 2, -.12), (w * .32, l), (-w * .32, l)], 'z', 0, .006, PLASTIC, BLK_)], .1, 'none', 0, mass=.6); h = A.w(n, XA - .02 - dz, 10.02, zc, floor=fl, R=rot('y', -90) @ rot('z', -(a % 360))); A.link(k, h, 2)
    A.extra['clock'] = [round(XA - .02 - A.o[0], 3), 10.02, round(zc - A.o[2], 3)]
    roofs(A, (47., 59.9, 4.26, 18., 38.1), (59.95, 64.1, 11.4, 43.6, 58.1)); A.lampline(58., 4.08, 30, 37.8, .42); A.size = [4.1, 11.7, 20.]; return A

# ================= 楼梯、扶梯 =================
RISE, TREAD = 8.04 / 52, .33; ANG = math.degrees(math.atan2(RISE, TREAD))
def slope(A, name, comps, ang, *a, **k):
    """斜件按自己的斜板坐标建模，返回摆放用的旋转；碰撞盒才是贴着坡面的薄板"""
    R = rot('x', -ang); o = []
    def flat(c): o.append(c.xf(R.T)) if isinstance(c, Comp) else [flat(q) for q in c]
    flat(comps); A.proto(name, *a[:2], o, *a[2:], **k); return R
def flight_(n, w, first=False):
    """n 级：踏面花岗石，鼻线一条深色防滑条，头尾两级用黄的"""
    L_, h = n * TREAD, n * RISE; c = [prism([(0, 0), (0, -.20), (L_, h - .20), (L_, h)], 'x', -w / 2, w / 2, PLASTER, sd(0), cap=PLASTER)]
    for i in range(n):
        z, y = i * TREAD, i * RISE; t = prism([(z, y - .002), (z, y + RISE), (z + TREAD, y + RISE)], 'x', -w / 2, w / 2, KERB, sd(0))
        for f in t.f: nn = newell(f.A[:, :3]); f.hide = bool(nn[1] < -1e-4 or abs(unit(nn)[0]) > .9)
        c += [t, card([(-w / 2, y + RISE + .002, z + .055), (w / 2, y + RISE + .002, z + .055), (w / 2, y + RISE + .002, z + .01), (-w / 2, y + RISE + .002, z + .01)], RUBBER if not (first and i == 0) else PLASTIC, seed=YEL)]
    for f in c[0].f:
        if newell(f.A[:, :3])[1] > .01: f.hide = True
    return c
def stairs(name, w, wall):
    A = H(name); Z0 = 36.3; LND = (55.9 - Z0 - 49 * TREAD) / 2; x = A.o[0]; clad = w < 2
    R = slope(A, 'fa', flight_(8, w - .1), ANG, 'slab', 'concrete', 1.7, 'box', 4, amp=.04, cells=2); slope(A, 'fb', flight_(9, w - .1), ANG, 'slab', 'concrete', 1.7, 'box', 4, amp=.04, cells=2)
    def side(n, k):
        """侧板加双层扶手；高架下那座外侧封成栏板"""
        L_, h = n * TREAD, n * RISE; X = k * (w / 2 - .025); top = 1.05 if clad else .30; c = [prism([(-.0, -.24), (L_, h - .24), (L_, h + top), (-.0, top)], 'x', X - .025, X + .025, PANEL, seed=LGREY if clad else sd(2))]
        for hh, r in ((.85, .019), (.65, .017)): c.append(tube([(X - k * .08, hh + RISE * .5, 0), (X - k * .08, h + hh + RISE * .5, L_)], r, 6, CAR, SILV))
        c += [tube([(X - k * .08, i * RISE * 2.5 + .84, i * TREAD * 2.5 + .1), (X, i * RISE * 2.5 + (.8 if clad else .28), i * TREAD * 2.5 + .1)], .010, 4, CAR, SILV, ends=False) for i in range(int(n / 2.5) + 1)]; return c
    for n, nm in ((8, 'a'), (9, 'b')):
        for k in (-1, 1): slope(A, f's{nm}{k + 1}', side(n, k), ANG, 'prop', 'steel', .6, 'box', 2, mass=26 * n * .4, bend=16)
    Lt = LND + TREAD; A.proto('lnd', 'slab', 'concrete', [box(-w / 2 + .05, w / 2 - .05, -.2, 0, 0, Lt, KERB, 0, {'-y': PLASTER, '+x': PLASTER, '-x': PLASTER, '-z': BROKEN, '+z': BROKEN}, seed=sd(0))] + [card([(-w / 2 + .05, .002, a + .3), (w / 2 - .05, .002, a + .3), (w / 2 - .05, .002, a), (-w / 2 + .05, .002, a)], PLASTIC, seed=YEL) for a in (Lt - .62,)], 1.7, 'box', 4, amp=.04, cells=2)
    A.proto('lside', 'prop', 'steel', [box(-.025, .025, -.24, 1.05 if clad else .30, 0, Lt, PANEL, 0, seed=LGREY if clad else sd(2)), tube([(-.08, .85 + RISE * .5, 0), (-.08, .85 + RISE * .5, Lt)], .019, 6, CAR, SILV), tube([(-.08, .65 + RISE * .5, 0), (-.08, .65 + RISE * .5, Lt)], .017, 6, CAR, SILV)], .6, 'box', 2, mass=30)
    A.proto('foot', 'prop', 'concrete', [box(-w / 2 + .06, w / 2 - .06, -.32, -.03, -.05, .5, CON, 0)], 5., 'box', 2); z, y = Z0, GF; a = A.w('foot', x, y, z, anc=True); last = a
    for n1, n2, land in (('a', 'b', 1), ('a', 'b', 2), ('b', 'b', 0)):
        for nm in (n1, n2):
            n = 8 if nm == 'a' else 9; i = A.w('f' + nm, x, y, z, R=R); A.link(last, i, 260); last = i
            for k in (-1, 1): s_ = A.w(f's{nm}{k + 1}', x, y, z, R=R); A.link(i, s_, 9)
            y += n * RISE; z += n * TREAD
        if land:
            z -= TREAD; i = A.w('lnd', x, y, z); A.link(last, i, 260); last = i; H_ = y - .2 - GF; A.proto(f'post{land}', 'beam', 'steel', hsec(H_, .14, .14, .01, .012), 2., 'box', 2, mass=H_ * 32, bend=16); land == 1 and A.proto('pb', 'prop', 'concrete', [box(-.2, .2, -.3, .01, -.2, .2, CON, 0)], 5., 'box', 2)
            for k in (-1, 1): s_ = A.w('lside', x + k * (w / 2 - .025), y, z, 180 if False else 0) if k > 0 else A.w('lside', x + k * (w / 2 - .025), y, z + Lt, 180); A.link(i, s_, 9)
            for k in (-1, 1): b = A.w('pb', x + k * (w / 2 - .3), GF - .02, z + Lt / 2, anc=True); p = A.w(f'post{land}', x + k * (w / 2 - .3), GF, z + Lt / 2); A.link(b, p, 200); A.link(p, i, 260)
            z += Lt
    A.size = [w, 9.2, 19.8]; return A
def st_stair(): A = stairs('st_stair', 2.26, True); shaft(A); return A
def st_stair_e():
    A = stairs('st_stair_e', 1.64, False); o = A.o; A.occ = quad(70.9 - o[0], 74.8 - o[0], 7.9 - o[1], 30.1 - o[2], 50.0 - o[2]) + quad(70.9 - o[0], 74.8 - o[0], 11.4 - o[1], 40. - o[2], 58. - o[2]); roofs(A, (59.9, 75., 3.2, 30.6, 37.6)); A.lampline(73.2, 2.95, 33.3, 37.3, .75); A.lampline(70.2, 2.95, 32.5, 35.7, .75); A.lampline(71.6, 11.2, 47., 57., .8); return A
def st_escal():
    """扶梯：停着的。桁架、踏步、不锈钢侧板、黑扶手带、上下机房盖和梳齿板"""
    A = H('st_escal'); x = A.o[0]; Z0, Z1 = 36.4, 56.0; Y0, Y1 = GF, 8.21; run = (Y1 - Y0) / math.tan(math.radians(30)); za = 39.0; zb = za + run; W = .80; G = lambda *a, **k: box(*a, **k)
    n = round((zb - za) / .4); L_ = (zb - za) / 2; h = (Y1 - Y0) / 2; tr = lambda z, d: [card([(-.5, 0, z + d), (.5, 0, z + d), (.5, 0, z), (-.5, 0, z)], SHUTTER, [[0, 0], [0, 10], [d * 12, 10], [d * 12, 0]], seed=sd(5))]
    def steps():
        c = [prism([(0, -.15), (0, -1.0), (L_, h - 1.0), (L_, h - .15)], 'x', -W + .06, W - .06, PANEL, LGREY)]; m = int(round(L_ / .4)); dz, dy = L_ / m, h / m
        for i in range(m):
            z, y = i * dz, i * dy; c += [k.xf(t=(0, y + dy * .5, 0)) for k in tr(z, dz)] + [card([(.5, y - dy * .5, z), (-.5, y - dy * .5, z), (-.5, y + dy * .5, z), (.5, y + dy * .5, z)][::1], SHUTTER, [[0, 0], [10, 0], [10, 1], [0, 1]], seed=sd(5)), card([(-.5, y + dy * .5 + .003, z + .03), (.5, y + dy * .5 + .003, z + .03), (.5, y + dy * .5 + .003, z), (-.5, y + dy * .5 + .003, z)], PLASTIC, seed=YEL)]
        return c
    R = slope(A, 'run', steps(), 30, 'slab', 'steel', 2., 'box', 3, mass=2600, bend=7)
    def sides(k): return [prism([(0, .0), (L_, h), (L_, h + .86), (0, .86)], 'x', k * .52, k * .60, CAR, SILV), prism([(0, -.15), (L_, h - .15), (L_, h + .02), (0, .02)], 'x', k * .5, k * .78, CAR, SILV), prism([(0, .86), (L_, h + .86), (L_, h + .93), (0, .93)], 'x', k * .515, k * .605, RUBBER, sd(0), bev=.0)]
    for k in (-1, 1): slope(A, f'bal{k + 1}', sides(k), 30, 'wall', 'steel', .7, 'box', 3, mass=190, bend=14)
    def flat_(l, d):
        c = [G(-W + .06, W - .06, -.9, -.01, 0, l, PANEL, 0, seed=LGREY), G(-W + .04, W - .04, -.01, .0, *((0, l - 1.2) if d > 0 else (1.2, l)), CAR, 0, seed=SILV)] + [card([(-.5, .001, b), (.5, .001, b), (.5, .001, a), (-.5, .001, a)], SHUTTER, [[0, 0], [0, 10], [14, 10], [14, 0]], seed=sd(5)) for a, b in ((l - 1.2, l) if d > 0 else (0, 1.2),)] + [card([(-.5, .003, b), (.5, .003, b), (.5, .003, a), (-.5, .003, a)], PLASTIC, seed=YEL) for a, b in ((l - 1.24, l - 1.20) if d > 0 else (1.2, 1.24),)]; return c
    def fside(l, d, k):
        """水平段栏板，端头是半圆，扶手带绕回去"""
        a0 = 1.0; e = lambda z: z if d > 0 else l - z; P = [(e(a0 + .43 - .43 * math.cos(t)), .43 + .43 * math.sin(t)) for t in np.linspace(0, math.pi / 2, 5)]; poly = [(e(a0), .0)] + [(z, y) for z, y in P] + [(e(l), .86), (e(l), 0)]; poly = poly if d > 0 else poly[::-1]; q = []
        q += [prism(poly, 'x', k * .52, k * .60, CAR, SILV), box(k * .5, k * .78, -.01, .02, *sorted((e(a0 - .1), e(l))), CAR, 0, seed=SILV)] + [tube([(k * .56, y, z) for z, y in [(e(a0 + .5), .03), (e(a0 + .04), .08)] + [(e(a0 + .43 - .47 * math.cos(t)), .43 + .47 * math.sin(t)) for t in np.linspace(.0, math.pi / 2, 5)] + [(e(l), .90)]], .04, 6, RUBBER, sd(0))]
        return q
    lb, lt = za - Z0, Z1 - zb; A.proto('pit', 'prop', 'steel', flat_(lb, 1), 3., 'box', 2, mass=1500, bend=6); A.proto('head', 'slab', 'steel', flat_(lt, -1), 2., 'box', 2, mass=1500, bend=6); [(A.proto(f'pitb{k + 1}', 'wall', 'steel', fside(lb, 1, k), .7, 'box', 2, mass=75, bend=14), A.proto(f'headb{k + 1}', 'wall', 'steel', fside(lt, -1, k), .7, 'box', 2, mass=75, bend=14)) for k in (-1, 1)]  # 左右各一件：并成一件的话碰撞盒会把中间的踏板也封死
    a = A.w('pit', x, Y0, Z0, anc=True); [A.w(f'pitb{k + 1}', x, Y0, Z0) for k in (-1, 1)]; r1 = A.w('run', x, Y0, za, R=R); r2 = A.w('run', x, Y0 + h, za + L_, R=R); b = A.w('head', x, Y1, zb); [A.w(f'headb{k + 1}', x, Y1, zb) for k in (-1, 1)]; A.link(a, r1, 420); A.link(r1, r2, 420); A.link(r2, b, 420)
    for i, r_ in ((0, r1), (1, r2)):
        for k in (-1, 1): s_ = A.w(f'bal{k + 1}', x, Y0 + h * i, za + L_ * i, R=R); A.link(r_, s_, 22)
    H_ = Y1 - .9 - GF; A.proto('leg', 'beam', 'steel', [k for s_ in (-1, 1) for k in [c.xf(t=(s_ * .6, 0, 0)) for c in hsec(H_, .16, .16, .01, .014)]] + [box(-.6, .6, H_ - .2, H_ - .02, -.05, .05, PAINT, 0, seed=DARK_)], 2.2, 'box', 2, mass=460, bend=14); A.proto('pb', 'prop', 'concrete', [box(-.75, .75, -.3, .01, -.25, .25, CON, 0)], 5., 'box', 2); p = A.w('pb', x, GF - .02, 54.6, anc=True); q = A.w('leg', x, GF, 54.6); A.link(p, q, 300); A.link(q, b, 420)
    A.proto('stop', 'prop', 'plastic', [box(-.42, .42, .10, .98, -.02, .02, PLASTIC, .006, seed=YEL)] + [box(u * .36 - .03, u * .36 + .03, 0, .1, -.2, .2, PLASTIC, 0, seed=BLK_) for u in (-1, 1)] + [panel_(.72, .5, .0225, WHT, 0, 0, .62, PLASTIC), text('調整中', .20, 0, .70, .024, PLASTIC, sd(3)), text('← のりば', .13, 0, .48, .024, PLASTIC, BLK_)], .3, 'box', 2, mass=9); k = A.w('stop', x, GF, Z0 + .42, 180); A.link(a, k, .8)
    shaft(A); A.size = [1.6, 9.2, 19.7]; return A

# ================= 高架下通道 =================
def st_pass():
    A = H('st_pass'); x0, x1, z0, z1 = 59.92, 74.86, 30.62, 37.58; X = np.linspace(x0, x1, 5); P = [((59.9, 33.2), (73.3, 34.2)), ((73.2, 34.), (73.2, 38.))]
    for i in range(4): floor_(A, f'fl{i}', X[i] if i else 59.885, X[i + 1], z0 - .1, z1 + .1, P, 60 + i, tac=tactile(72.42, 74.04, 35.4, 36.0) if i == 3 else ())
    w = (x1 - x0) / 5; swall(A, 'pw', w, 2.95, .1, TILE_W, IWALL, PLASTER, dado=2.4); [A.w('pw', x0 + w * i, GF, z0) for i in range(5)]; [A.w('pw', x0 + w * (i + 1), GF, z1, 180) for i in range(4)]
    swall(A, 'pe', 3.42, 2.95, .1, TILE_W, IWALL, PANEL, dado=2.4); [A.w('pe', x1 - .0, GF, z0 + .05 + 3.42 * i, -90) for i in range(2)]
    cw = (x1 - x0) / 6; A.proto('ceil', 'prop', 'steel', [box(-cw / 2 + .004, cw / 2 - .004, 0, .05, -1.79, 1.79, ICEIL, 0, {'+y': GALV}, seed=sd(0)).split('x', [0])], .4, 'box', 2, mass=70, bend=14)
    for i in range(6):
        for z in (z0 + 1.69, z1 - 1.69): A.w('ceil', x0 + cw * (i + .5), GF + 2.95, z, floor=1)
    A.proto('bm', 'beam', 'steel', hbeam(z1 - z0 + .1, .2, .12, 'z'), 1.4, 'box', 2, mass=160, bend=14)
    for x in np.linspace(x0 + .2, x1 - .2, 5): A.w('bm', x, GF + 3.0, (z0 + z1) / 2, floor=1)
    A.proto('bar', 'prop', 'plastic', glow(battens(1.3, .20, 'x')), .15, 'box', 1, mass=4)
    for i in range(6): A.w('bar', x0 + cw * (i + .5), GF + 2.95, (z0 + z1) / 2 - .0, floor=1); A.lampline(x0 + cw * (i + .5), 2.95, 33.3, 34.9, .75, .8)
    for f, x, s_ in (('p_travel', 61.6, 0), ('p_live', 63.6, 1), ('p_movie', 66.4, 0), ('p_estate', 68.0, 1), ('p_travel', 69.6, 0), ('p_map', 71.2, 1)): A.w(poster(A, f, .72), x, GF + .85, z0 + .002 if not s_ else z1 - .002, 180 * s_)
    A.proto('pdir', 'sign', 'plastic', hang(2.5, .42, .14, [panel_(2.44, .36, .073, sd(0), .5), text('→ 2番のりば', .24, 0, .0, .077, PLASTIC, BLK_)], None, .12), .4, 'box', 1, mass=24); A.w('pdir', 60.6, GF + 2.55, 34.1, -90, 1)
    A.proto('pipe', 'prop', 'steel', [tube([(-3.7, 0, 0), (3.7, 0, 0)], .06, 8, PAINT, sd(6)), tube([(-3.7, .02, .16), (3.7, .02, .16)], .035, 6, GALV)] + [box(x - .02, x + .02, -.08, .14, -.08, .24, GALV, 0) for x in (-3, 0, 3)], .4, 'box', 2, mass=60, bend=18); [A.w('pipe', x, GF + 3.32, z0 + .35, floor=1) for x in (63.7, 71.1)]
    A.lampline(58., 4.08, 30, 37.8, .42); roofs(A, (47., 59.9, 4.3, 18., 38.1), (72.3, 74.8, 7.9, 37.6, 52.)); A.size = [15., 3.6, 7.2]; return A

# ================= 机器 =================
def st_gate():
    """自动检票机。+Z 是出站端，两头都有 IC 读卡面；挡板平时收着"""
    A = Asset('st_gate'); w = .10; b = [box(-w, w, .06, .90, -.82, .82, PANEL, .02, {'+y': PLASTIC}, seed=sd(6)), box(-w + .015, w - .015, 0, .06, -.80, .80, RUBBER, 0, hide='-y'), prism([(-.85, .72), (-.85, .90), (-.60, 1.0), (-.32, 1.0), (-.24, .90)][::-1], 'x', -w, w, PLASTIC, sd(1), bev=0), prism([(.85, .72), (.24, .90), (.32, 1.0), (.60, 1.0), (.85, .90)], 'x', -w, w, PLASTIC, sd(1), bev=0), box(-w - .003, w + .003, .55, .60, -.70, .70, PLASTIC, 0, seed=GREEN, hide='+y -y')]
    for s_ in (-1, 1):
        a = np.array([0, 1.0 - .003, 0]); q = [(-.075, 0, .10), (.075, 0, .10), (.075, 0, -.10), (-.075, 0, -.10)]; T = rot('x', s_ * 21.8); mid = np.array([0, .952, s_ * .725]); nrm = T @ np.array([0, 1., 0])
        b += [card([mid + nrm * .004 + T @ np.array(p) for p in q], PLASTIC, seed=BLK_), card([mid + nrm * .006 + T @ (np.array(p) * .72) for p in q], BLANK, seed=sd(6), em=.7).seed(.5) if False else card([mid + nrm * .006 + T @ (np.array(p) * .70) for p in q], PLASTIC, seed=sd(4), em=.7), box(-.05, .05, .905, .912, s_ * .05, s_ * .16, PLASTIC, 0, seed=BLK_, hide='-y')]
        e = card([(-.06, .60, .823), (.06, .60, .823), (.06, .72, .823), (-.06, .72, .823)], PLASTIC, seed=GREEN if s_ < 0 else sd(3), em=.95); b.append(e if s_ > 0 else e.xf(rot('y', 180)))
    for k in b: k.detail()
    hull = box(-.065, .065, 0, 1.0, -.82, .82, PANEL, 0, hide='+x -x +y -y +z -z'); b.append(hull)  # 碰撞盒比机身窄 7 厘米：通道 0.55 米，主角胶囊直径 0.60，不让这一点就过不去
    A.proto('body', 'prop', 'steel', b, 2.4, 'box', 3, mass=210, bend=12); i = A.put('body'); A.proto('flap', 'prop', 'plastic', [prism([(w, .44), (w + .035, .44), (w + .06, .50), (w + .06, .82), (w + .035, .88), (w, .88)], 'z', .28, .335, PLASTIC, GREEN)], .2, 'none', 1, mass=2)
    for yw in (0, 180): A.link(i, A.put('flap', (0, 0, 0), yw), 1.5)
    A.proto('head', 'prop', 'plastic', [box(-.09, .09, .905, .96, -.16, .16, PLASTIC, .01, seed=BLK_), panel_(.14, .03, .163, sd(0), .8, 0, .93)], .3, 'box', 1, mass=4); A.link(i, A.put('head'), 3); indoors(A); A.size = [.2, 1.0, 1.7]; return A
def st_ticket():
    """售票机：斜面触摸屏、投币口、出票口、上方号码灯"""
    A = Asset('st_ticket'); w = .372; b = [box(-w, w, 0, 1.02, -.30, .29, PANEL, .012, seed=sd(6)), box(-w, w, 1.02, 1.90, -.30, .02, PANEL, .012, seed=sd(6)), prism([(.02, 1.02), (.29, 1.02), (.02, 1.10)], 'x', -w, w, PANEL, sd(6)), box(-w + .02, w - .02, .10, .88, .29, .296, PANEL, 0, seed=sd(4), hide='-z'), box(-w, w, 0, .08, .29, .294, RUBBER, 0, hide='-z'), box(.05, .33, 1.13, 1.28, .02, .05, CAR, .004, seed=SILV, hide='-z'), box(.09, .16, 1.17, 1.24, .05, .054, PLASTIC, 0, seed=BLK_, hide='-z'), box(.20, .30, 1.19, 1.21, .05, .054, PLASTIC, 0, seed=BLK_, hide='-z'), box(-.33, .0, 1.12, 1.20, .02, .045, PLASTIC, 0, seed=BLK_, hide='-z'), box(-.10, .10, .90, .99, .29, .31, PLASTIC, 0, seed=BLK_, hide='-z')]
    A.proto('body', 'prop', 'steel', b, 2., 'box', 3, mass=320, bend=12); i = A.put('body')
    s_ = [box(-.31, .31, 1.32, 1.70, .02, .035, PLASTIC, 0, seed=BLK_, hide='-z'), panel_(.58, .34, .037, sd(0), .5, 0, 1.51), panel_(.58, .05, .039, GREEN, .5, 0, 1.655, PLASTIC)] + [panel_(.085, .052, .039, sd(4) if (x + y) % 3 else sd(5), .5, -.23 + x * .115, 1.58 - y * .075, PLASTIC) for x in range(5) for y in range(4)]
    A.proto('screen', 'prop', 'plastic', s_, .2, 'box', 2, mass=9); A.link(i, A.put('screen'), 6); A.proto('lamp', 'sign', 'plastic', [box(-.30, .30, 1.74, 1.86, .02, .06, PLASTIC, .004, {'+z': BLANK}, seed=WHT), panel_(.56, .09, .062, sd(4), .8, 0, 1.80, PLASTIC), text('きっぷ', .08, -.1, 1.80, .064, BLANK, .5, .9)], .2, 'box', 1, mass=3); A.link(i, A.put('lamp'), 3); indoors(A, ((-1.6, 1.4), (0, 1.6), (1.6, 1.4))); A.size = [.75, 1.9, .62]; return A
def st_locker():
    """投币储物柜：三列，下大上小，有几格插着钥匙"""
    A = Asset('st_locker'); r = np.random.default_rng(3); b = [box(-.5, .5, .08, 1.85, -.30, .27, PAINT, 0, seed=sd(7)), box(-.48, .48, 0, .08, -.28, .25, RUBBER, 0, hide='-y +y')]
    d = []
    for i in range(3):
        for y0, y1 in ((.10, .82), (.84, 1.32), (1.34, 1.80)) if i < 2 else ((.10, .50), (.52, .92), (.94, 1.36), (1.38, 1.80)):
            x = -.488 + i * .327; d += [box(x, x + .318, y0, y1, .27, .295, PAINT, 0, seed=sd(6), hide='-z'), box(x + .245, x + .30, (y0 + y1) / 2 - .06, (y0 + y1) / 2 + .06, .295, .305, CAR, 0, seed=SILV, hide='-z')]
            if r.random() < .65: d.append(box(x + .26, x + .285, (y0 + y1) / 2 - .02, (y0 + y1) / 2 + .02, .305, .335, PLASTIC, 0, seed=sd(5), hide='-z'))
    A.proto('body', 'prop', 'steel', b, 1.6, 'box', 3, mass=170, bend=12); A.proto('doors', 'prop', 'steel', d, .6, 'box', 3, mass=45, bend=20); i = A.put('body'); A.link(i, A.put('doors'), 15); indoors(A, ((-1.6, 1.6), (0, 1.8), (1.6, 1.6))); A.size = [1., 1.85, .6]; return A

def floorlow(p):
    """远处的地面：石材并成三乘三大块，颜色取最近的原顶点，缝不画"""
    c = p.comps[0]; T = np.concatenate([f.A for k in p.comps[1:] for f in k.f if f.lay == FLOOR[0] and f.seed != YEL]); y = T[0, 1]; o = [f.copy() for f in c.f if f.tag != '+y'] + [f.copy() for k in p.comps[1:] for f in k.f if f.lay == PLASTIC and f.seed == YEL and np.linalg.norm(newell(f.A[:, :3])) > .02]
    gx, gz = np.linspace(T[:, 0].min(), T[:, 0].max(), 4), np.linspace(T[:, 2].min(), T[:, 2].max(), 4)
    for a, b in zip(gx[:-1], gx[1:]):
        for d, e in zip(gz[:-1], gz[1:]):
            A = mk([(a, y, e), (b, y, e), (b, y, d), (a, y, d)]); uvbox(A, A[0, 3:6], np.zeros(3))
            for v in A: v[8:12] = T[int(np.argmin((T[:, 0] - v[0]) ** 2 + (T[:, 2] - v[2]) ** 2)), 8:12]
            o.append(Face(A, FLOOR[0], sd(7)))
    return o
def goodslow(p):
    """远处的货架：大件照旧，商品只留正面"""
    o = []
    for c in p.comps: P = c.pts(); big = np.ptp(P, 0).max() > 1.2; o += [f.copy() for f in c.f if not f.hide and (big or f.lay == SIGN)]
    return o
if __name__ == '__main__':
    F = dict(st_hall_n=st_hall_n, st_hall_s=st_hall_s, st_shed=st_shed, st_stair=st_stair, st_stair_e=st_stair_e, st_escal=st_escal, st_pass=st_pass, st_gate=st_gate, st_ticket=st_ticket, st_locker=st_locker)
    for n in sys.argv[1:] or F:
        A = F[n](); A.light, A.cap, A.dirt = BRIGHT, CAP, .75; keep_text(A)
        for p in A.protos.values():
            if p.name[:2] == 'fl' and p.name[2:].isdigit(): p.lowf = floorlow
            elif p.name in ('gondola', 'cooler', 'mag'): p.lowf = goodslow
            elif p.name == 'clock': p.lowf = lambda p: [f.copy() for c in p.comps[:2] for f in c.f if not f.hide]  # 减面会把圆盘啃成月牙
        save(A, floors=(0, 1, 20, 21) if n == 'st_shed' else (0, 1))
        if n in ('st_hall_n', 'st_hall_s'):  # 南北两半之间是伸缩缝：碰撞盒沿 Z 两头各缩 5 厘米（画面不变），不缩的话北半一塌，屋面磨着把南半 159 件里的 140 件也拖倒【node 测，缩后 10 件】
            f = os.path.join(OUT, n + '.json'); J = json.load(open(f))
            for k, ax in dict(roof=2, para=0, cpan=2, cedge=2, sb41=2, hd_c=0, hd_a=0, gw=0).items():
                if k in J['protos']: J['protos'][k]['half'][ax] = round(J['protos'][k]['half'][ax] - .05, 4)
            json.dump(J, open(f, 'w'), ensure_ascii=False, separators=(',', ':'))
