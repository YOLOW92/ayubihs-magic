"""站前广场：约定点铜像、地铁口、报刊亭、吸烟区、公交和出租车候车棚、导览牌、花坛、灯柱、监控杆、石凳。
原点在脚下地面，正面 +Z。生成：assets-src/station/build.sh plaza [资产名...]。字除 common 的字表外另有 plaza_glyphs.json（同一字体，同一脚本）。"""
import os; os.environ.setdefault("OMP_NUM_THREADS", "2")  # sim 上几组人抢核，线程多了反而互相等
from common import *
from street import shrub, leaf, spl, foot, bolts, disc, LEAF_HI
import kit
_lod = kit.lod
def lod(p):
    """远处版：贴片（字、海报）原样留着，减面会把笔画减没；别的照旧"""
    al, th = p.comps, [c for c in p.comps if c.thin]
    if not th: return _lod(p)
    p.comps = [c for c in al if not c.thin]; low = _lod(p) or [f.copy() for f in p.faces()]; p.comps = al; return low + [f.copy() for c in th for f in c.f]
kit.lod = lod
GLYPH.update(json.load(open(os.path.join(HERE, 'plaza_glyphs.json')))); LEAF_HI[0] = False
DG, WH_, CREAM = sd(5), sd(0), sd(6)
def gpane(x0, x1, y0, y1, z, t=.005, k=.70, ax='z', R=None, at=(0, 0, 0)):
    """看得穿、又有反光的玻璃：两面各一片，b 是透过率"""
    c = pane(x0, x1, y0, y1, z, t) + [card([(x0, y0, z + t), (x1, y0, z + t), (x1, y1, z + t), (x0, y1, z + t)], BLANK, em=k), card([(x1, y0, z - t), (x0, y0, z - t), (x0, y1, z - t), (x1, y1, z - t)], BLANK, em=k)]
    R = R if R is not None else rot('y', 90) if ax == 'x' else None; return [q.xf(R, at) for q in c]
def post(h, s=.05, lay=PAINT, seed=DG, y0=0., plate=.09, cut=.3):
    c = [box(-s, s, y0, h, -s, s, lay, 0, seed=seed, hide='-y').split('y', [y0 + cut])]
    return c + ([box(-plate, plate, y0, y0 + .014, -plate, plate, GALV, 0, hide='-y')] + [box(x - .011, x + .011, y0 + .014, y0 + .030, z - .011, z + .011, GALV, 0, hide='-y').detail() for x in (-plate * .74, plate * .74) for z in (-plate * .74, plate * .74)] if plate else [])

def st_statue():
    import deer
    A = Asset('st_statue'); A.dirt = .9; g = sd(0); d = sd(6)
    A.proto('foot', 'prop', 'concrete', [cyl((0, -.35, 0), (0, .0, 0), 1.0, 16, CON)], 5., 'box', 4); A.put('foot', anchored=True)
    tn = math.tan(math.pi / 8); tz = lambda a, b, e=.002: [(-a * tn + e, a), (-b * tn + e, b), (b * tn - e, b), (a * tn - e, a)]; A.proto('seat', 'prop', 'concrete', [prism(tz(.70, 1.12), 'y', 0, .372, KERB, g).split('y', [.12]), prism(tz(.66, 1.25), 'y', .375, .455, KERB, sd(1), bev=.010)], 1.6, 'box', 3, amp=.02); A.size = [2.52, 2.65, 2.52]  # 八角石凳，每边一块
    for k in range(8): A.put('seat', (0, 0, 0), 45 * k, anchored=True)
    A.proto('drum', 'column', 'concrete', [cyl((0, 0, 0), (0, .36, 0), .60, 20, KERB, seed=d), cyl((0, .36, 0), (0, .775, 0), .585, 20, KERB, r1=.565, seed=d)], 3.2, 'box', 6, amp=.03); A.put('drum', anchored=True)
    top = [cyl((0, .775, 0), (0, .85, 0), .64, 20, KERB, seed=g, bev=.012)]; r = np.random.default_rng(4)
    for i in range(7):  # 有人放的硬币
        a, q = r.uniform(0, 6.28), r.uniform(.44, .58); x, z = q * math.sin(a), q * math.cos(a); t = np.arange(8) * math.pi / 4 + r.uniform(0, 1); P = [(x + .0125 * math.cos(u), .8535, z - .0125 * math.sin(u)) for u in t]; top.append(Comp([Face(mk(P), GALV if i % 3 else PAINT, sd(int(r.integers(8))) if i % 3 else sd(2))], False, False))
    A.proto('cap', 'slab', 'concrete', top, 1.8, 'box', 4, amp=.02); A.put('cap')
    pl = [box(-.27, .27, .50, .70, .572, .596, PANEL, .006, seed=sd(5)), text('電車を聴く鹿', .068, 0, .612, .5975, PAINT, sd(2)), box(-.20, .20, .555, .558, .596, .598, PAINT, 0, seed=sd(2)).detail(), text('西口', .032, 0, .533, .5975, PAINT, sd(2), gap=.02)] + [box(x - .006, x + .006, y - .006, y + .006, .596, .601, PAINT, 0, seed=sd(2), hide='-z').detail() for x in (-.25, .25) for y in (.52, .68)]
    A.proto('plaque', 'sign', 'steel', pl, .5, 'box', 1, mass=9); A.put('plaque', yaw=60)
    D = deer.parts(); mass = dict(hind=150, fore=130, head=46, antl=5, antr=5); ids = {}
    for k, fs in D.items():
        c = Comp(fs, False, True); A.proto(k, 'prop', 'steel', [c], 1.8 if k in ('hind', 'fore') else .9 if k == 'head' else .5, 'box', 2 if k in ('hind', 'fore') else 1, mass=mass[k], bend=16); ids[k] = A.put(k, (0, .85, -.0))
    cp = next(i for i, q in enumerate(A.pieces) if q['p'] == 'cap'); A.link(cp, ids['hind'], 55); A.link(cp, ids['fore'], 55); A.link(ids['hind'], ids['fore'], 150); A.link(ids['fore'], ids['head'], 45); A.link(ids['head'], ids['antl'], 6); A.link(ids['head'], ids['antr'], 6); return A

def st_subway():
    """正面 +Z 是下去的口。洞：x ±1.25，z -3.0 到 3.4（和 plan.json 的 clear.ground 对应）。15 级，踢面 0.155、踏面 0.33"""
    A = Asset('st_subway'); X0, ZN, UP, RUN, N = 1.10, 3.25, .155, .33, 15; YB = -UP * N; ZB = ZN - RUN * (N - 1); w = sd(0)
    L_ = 6.4 / 3; g = {'+x': ROUGH, '-x': TILE_W, '+z': ROUGH, '-z': ROUGH, '-y': ROUGH}  # 右侧井壁，左侧转 180 度用同一件
    sl = unit([0, RUN, -UP]); so = float(sl @ (0, 0, ZN)) + .004  # 踏步鼻线的斜面：井壁沿它切开，线以下埋着的部分发黑，不许渗到线以上
    def well(k, s_):
        z0, z1 = .2 + (k - 1.5) * L_, .2 + (k - .5) * L_; c = [box(X0, 1.25, YB - .16, -.02, z0 + .001, z1 - .001, TILE_W, 0, g, seed=w, hide='+x')]
        for q in c: f = [k_ for k_ in q.f if k_.tag == '-x']; q.f = [k_ for k_ in q.f if k_.tag != '-x'] + splitf(splitf(splitf(f, sl, [so]), np.array([0, 1., 0]), [YB + .002, -1.85, -1.4, -.95, -.5]), np.array([0, 0, 1.]), [z0 + (z1 - z0) / 3, z1 - (z1 - z0) / 3])  # 格线对齐，明暗才接得上
        if k == 0: c.append(box(X0 - .006, X0, YB, YB + .12, max(z0, -2.88), min(z1, ZB), TILE_BR, 0, hide='+x', seed=sd(7)))
        return c if s_ > 0 else [q.xf(sc=np.array([-1., 1, 1])) for q in c]
    for k in range(3):
        for n_, s_ in (('r', 1), ('l', -1)): A.proto(f'well{k}{n_}', 'wall', 'concrete', well(k, s_), 4., 'box', 4); A.put(f'well{k}{n_}', anchored=True)
    A.proto('kerb', 'prop', 'concrete', [box(1.05, 1.44, -.02, .17, -L_ / 2 + .003, L_ / 2 - .003, KERB, .014).split('z', [0])], 3., 'box', 3)
    for i in range(3):
        z = .2 + (i - 1) * L_
        for yw in (0, 180): A.put('kerb', (0, 0, z), yw, 0, True)
    e = panel(2 * X0, -YB + .15, .12, (.34, 1.86, 0, 2.02), CON, TILE_W, sd(0), 0); A.proto('endw', 'wall', 'concrete', [c.xf(rot('y', 180), (X0, YB, -3.0)) for c in e], 4., 'box', 5); A.put('endw', anchored=True)
    A.proto('kerb_e', 'prop', 'concrete', [box(-1.44, 1.44, -.02, .17, -3.28, -2.86, KERB, .014).split('x', [0])], 3., 'box', 3); A.put('kerb_e', anchored=True)
    sh = [box(-.77, .77, YB + .01, YB + 2.06, -2.965, -2.945, SHUTTER, 0, seed=sd(2)), box(-.77, .77, YB + .01, YB + .09, -2.945, -2.925, GALV, .004), box(-.80, -.76, YB, YB + 2.02, -2.98, -2.90, GALV, 0), box(.76, .80, YB, YB + 2.02, -2.98, -2.90, GALV, 0), box(-.30, .30, YB + 1.05, YB + 1.32, -2.945, -2.938, PLASTIC, 0, seed=WHT), text('立入禁止', .105, 0, YB + 1.185, -2.937, PLASTIC, sd(3))]
    A.proto('shutter', 'prop', 'steel', sh, .7, 'box', 3, mass=70); A.put('shutter')
    A.proto('landing', 'slab', 'concrete', [box(-X0, X0, YB - .16, YB, -3.0, ZB, IFLOOR, 0, {'+y': KERB}, seed=sd(6)).split('x', [0])] + [c for c in tactile(-X0 + .1, X0 - .1, ZB - .92, ZB - .32, YB)], 4., 'box', 4); A.put('landing', anchored=True)
    R = rot('x', -math.degrees(math.atan2(UP, RUN)))
    for k, (a, b) in enumerate(((0, 8), (8, N - 1))):
        c = []; th = .16
        for i in range(a, b):
            zf, y = ZN - RUN * i, -UP * (i + 1); c.append(prism([(zf, y), (zf - RUN, y), (zf, y + UP)][::1] if False else [(zf, y + UP - .001), (zf, y), (zf - RUN, y)], 'x', -X0 + .004, X0 - .004, KERB, sd(i % 3)))  # 踢面加踏面
            c += [box(-X0 + .02, X0 - .02, y - .001 + UP - .002 + .004, y + UP + .004, zf, zf + .045, PLASTIC, 0, seed=YEL if i in (0, N - 2) else sd(2), hide='-y').detail()]
        z0, z1 = ZN - RUN * a, ZN - RUN * b; y0, y1 = -UP * a, -UP * b; c.append(prism([(z0, y0), (z1, y1), (z1, y1 - th), (z0, y0 - th)], 'x', -X0 + .004, X0 - .004, CON)); A.proto(f'flight{k}', 'stair', 'concrete', [q.xf(R.T) for q in c], 4., 'box', 5); A.put(f'flight{k}', anchored=True, R=R)
    A.proto('sill', 'slab', 'concrete', [box(-X0, X0, -.16, -.001, ZN, 3.40, KERB, 0, seed=sd(6))], 4., 'box', 3); A.put('sill', anchored=True)
    for s in (1, -1): A.proto(f'rail{"lr"[s > 0]}', 'prop', 'steel', handrail((s * 1.0, 0, ZN), (s * 1.0, YB, ZB), wall=(s * .10, 0), ext=.35), .5, 'box', mass=22); A.put(f'rail{"lr"[s > 0]}')
    # —— 地上：柱、梁、玻璃
    H, PX, PZ = 2.46, 1.24, (3.28, 1.19, -.90, -2.99); A.proto('post', 'column', 'steel', post(H, .045, PAINT, DG, .17), 1.5, 'box', 2, bend=18)
    for z in PZ:
        for x in (-PX, PX): A.put('post', (x, 0, z))
    A.proto('beam', 'beam', 'steel', [box(-.05, .05, H, H + .13, -3.26, 3.62, PAINT, 0, seed=DG).split('z', [0]), box(.05, .09, H + .02, H + .10, -3.30, 3.62, GALV, 0, hide='-x')], 1.4, 'box', 3, bend=18); A.put('beam', (PX, 0, 0), floor=1); A.put('beam', (-PX, 0, 0), 180, 1) if False else A.put('beam', (-PX, 0, .36), 180, 1)
    A.proto('cross', 'beam', 'steel', [box(-PX + .05, PX - .05, H + .03, H + .12, -.03, .03, PAINT, 0, seed=DG)], 1.1, 'box', 2, bend=18)
    for z in PZ: A.put('cross', (0, 0, z), floor=1)
    P_ = 2.27; tilt = rot('x', 90)  # 顶上的夹胶玻璃，铝压条
    A.proto('g_roof', 'glass', 'glass', gpane(-1.36, 1.36, -P_ / 2 + .02, P_ / 2 - .02, 0, .008, .86, R=rot('x', -90)), .1, 'none'); A.proto('bar', 'prop', 'steel', [box(-1.40, 1.40, H + .13, H + .165, -.03, .03, CAR, 0, seed=SILV)], .4, 'box', 1, mass=5)
    for i in range(3): A.put('g_roof', (0, H + .148, 2.42 - i * P_), floor=1)
    for z in (3.56, 1.285, -.985, -3.25): A.put('bar', (0, 0, z), floor=1)
    W_ = 2.09 - .10
    A.proto('rails', 'prop', 'steel', [box(-W_ / 2, W_ / 2, y, y + .04, -.022, .022, PAINT, 0, seed=DG, hide='+x -x') for y in (.26, 1.94)], .5, 'box', 1, mass=11); A.proto('g_side', 'glass', 'glass', gpane(-W_ / 2, W_ / 2, .30, 1.94, 0, .005, .93), .1, 'none')
    for i in range(3):
        for x in (-PX, PX): z = (PZ[i] + PZ[i + 1]) / 2; A.put('rails', (x, 0, z), 90); A.put('g_side', (x, 0, z), 90)
    A.proto('back', 'wall', 'steel', [box(-1.19, 1.19, .172, H, -3.02, -2.97, PANEL, .004, seed=sd(4)).split('y', [1.2]).split('x', [0])] + [k.xf(t=(x, .62, -2.97)) for x, f in ((-.62, 'p_travel'), (.62, 'p_movie')) for k in ad(.74, 1.44, f, .55, .06)] + [card([(-.5, 0, 0), (.5, 0, 0), (.5, 1, 0), (-.5, 1, 0)], sub('p_map', 0, .09, 1, .55, .3)).xf(rot('y', 180), (0, 1.0, -3.024))], .8, 'box', 2, mass=85, bend=14); A.put('back')
    fc = [box(-1.36, 1.36, H + .17, H + .62, 3.40, 3.62, PAINT, .010, seed=sd(4)), text('地下鉄', .27, -.52, H + .405, 3.622, BLANK, .5, 1., gap=.03), box(.30, .76, H + .22, H + .57, 3.62, 3.626, PLASTIC, 0, seed=YEL, em=.35).detail(), text('A2', .27, .53, H + .405, 3.628, PLASTIC, BLK_), box(.86, 1.26, H + .22, H + .57, 3.62, 3.626, PLASTIC, 0, seed=WHT, em=.35).detail(), text('↓', .26, 1.06, H + .405, 3.628, PLASTIC, BLK_)] + [box(x - .02, x + .02, H + .10, H + .20, 3.46, 3.56, GALV, 0) for x in (-1.1, 1.1)]
    A.proto('sign', 'sign', 'steel', fc, .6, 'box', 1, mass=58); A.put('sign', floor=1); A.proto('tube', 'prop', 'plastic', [q.xf(t=(0, H + .03, 0)) for q in battens(1.5, .14)], .2, 'box', 1, mass=4); [A.put('tube', (0, 0, z), floor=1) for z in (2.1, -.2)]
    A.proto('tube_w', 'prop', 'plastic', [q.xf(t=(0, YB + 2.26, -2.55)) for q in battens(1.3, .14, 'x')] + [box(-.65, .65, YB + 2.26, YB + 2.32, -2.90, -2.5, PAINT, 0, seed=LIGHT_)], .2, 'box', 1, mass=5); A.put('tube_w')
    for k, (s, f) in enumerate(((1, 'p_live'), (-1, 'p_travel'))): A.proto(f'ad{k}', 'prop', 'plastic', [q.xf(rot('y', -90 * s), (s * X0, YB + .75, -2.05)) for q in ad(.62, 1.1, f, .5, .04)], .3, 'box', 1, mass=9); A.put(f'ad{k}')
    A.lamps = [((0, 2.36, z), 1.1) for z in (2.6, 1.6, .3, -.7)] + [((0, YB + 2.05, -2.5), 1.0), ((0, YB + 2.05, -1.9), .6)]; A.cap = .34; base = A.bake
    def bake(**k):
        """井壁内侧的明暗按离踏步的高度算：海报、扶手贴得近，逐点射线会把整格算成全黑"""
        base(**k)
        for nm, p in A.protos.items():
            if not nm.startswith('well'): continue
            n = np.array([-1. if nm[-1] == 'r' else 1., 0, 0])
            for f in p.comps[0].f:
                if f.tag != '-x': continue
                W3 = f.A[:, :3] + p.c; h = W3[:, 1] - np.clip((W3[:, 2] - ZN) * UP / RUN, YB, 0); up_ = np.maximum(h, 0); li = np.zeros(len(W3))
                for c, I in A.lamps: d = np.array(c) - W3; q = np.linalg.norm(d, axis=1); li += I * (np.clip(d @ n / q, 0, 1) * .7 + .3) / (1.2 + q * q)
                f.A[:, 8] = np.where(h < -.03, .30, np.clip(.50 + .42 * up_ / .8, 0, .92)); f.A[:, 9] = .10 + .26 * np.exp(-up_ / .20); f.A[:, 10] = np.clip(li * .7, 0, A.cap); f.A[:, 11] = np.clip(.22 + W3[:, 1] * .12, .03, .22)
    A.bake = bake; return A

def st_kiosk():
    """报刊亭：开着，里头有灯。正面 +Z 是柜台"""
    A = Asset('st_kiosk'); r = np.random.default_rng(12); GR = sd(1); H = 2.30; bx, zb, zf = 1.60, -.95, .62; P = lambda n, *a, **k: A.proto(n, *a, **k)
    P('plinth', 'slab', 'concrete', [box(-bx - .06, bx + .06, -.25, .10, zb - .06, zf + .20, CON, .015, {'+y': IFLOOR}, seed=sd(6)).split('x', [0])], 4., 'box', 4); A.put('plinth', anchored=True)
    P('post', 'column', 'steel', [box(-.04, .04, .10, H, -.04, .04, PAINT, 0, seed=GR).split('y', [.5])], 1.3, 'box', 2, bend=20); [A.put('post', (x, 0, z)) for x in (-bx + .04, bx - .04) for z in (zb + .04, zf - .04)]
    P('ring_x', 'beam', 'steel', [box(-bx, bx, H, H + .08, -.04, .04, PAINT, 0, seed=GR)], 1.1, 'box', 2, bend=16); [A.put('ring_x', (0, 0, z), floor=1) for z in (zb + .04, zf - .04)]
    P('ring_z', 'beam', 'steel', [box(-.04, .04, H, H + .08, zb + .08, zf - .08, PAINT, 0, seed=GR)], 1.1, 'box', 2, bend=16); [A.put('ring_z', (x, 0, 0), floor=1) for x in (-bx + .04, bx - .04)]
    w3 = (2 * bx - .16) / 3
    def skin(w, extra=()):  # 竖槽铁皮，外面 +Z；下沿一道锈、一道水泥溅
        c = [box(-w / 2, w / 2, .12, H, -.035, .0, PAINT, 0, {'-z': IWALL}, seed=CREAM).split('y', [.32, .9]).split('x', [0]), box(-w / 2, w / 2, .12, .22, 0, .012, PAINT, .004, seed=GR), box(-w / 2, w / 2, .98, 1.04, 0, .014, PAINT, .004, seed=GR)] + [box(x - .006, x + .006, .22, H, 0, .009, PAINT, 0, seed=CREAM, hide='-z') for x in np.linspace(-w / 2 + .12, w / 2 - .12, max(3, int(w / .26)))]
        for f in c[0].f:
            if f.tag == '+z':
                for v in f.A: v[9] += .40 * max(0, 1 - (v[1] - .12) / .5)
        return c + list(extra)
    flyers = [k.xf(None, (x, y, .016)) for x, y, s_ in ((-.22, 1.12, 'p_live'), (.22, 1.10, 'p_job'))  for k in (card([(-.18, 0, .003), (.18, 0, .003), (.18, .52, .003), (-.18, .52, .003)], S(s_, .0)),)]
    P('back_a', 'wall', 'steel', skin(w3, flyers), .7, 'box', 2, mass=30, bend=16); P('back_b', 'wall', 'steel', skin(w3, [box(-.25, .25, 1.75, 2.05, 0, .05, GALV, .004)] + [box(-.22, .22, 1.78 + .045 * i, 1.80 + .045 * i, .05, .062, GALV, 0) for i in range(5)] + [box(.10, .34, 1.12, 1.50, 0, .12, PAINT, 0, seed=sd(7)), tube([(.22, 1.12, .06), (.22, .2, .06), (.22, .12, .02)], .012, 5, PLASTIC, sd(1))]), .7, 'box', 2, mass=34, bend=16); P('back_c', 'wall', 'steel', skin(w3, [q for q in ad(.62, 1.10, 'p_travel', .60, .06)] and [q.xf(t=(0, 1.08, .01)) for q in ad(.62, 1.10, 'p_travel', .60, .06)]), .7, 'box', 2, mass=38, bend=16)
    for n, x in (('back_a', w3), ('back_b', 0), ('back_c', -w3)): A.put(n, (x, 0, zb), 180)
    ws = zf - zb - .16; P('side_a', 'wall', 'steel', skin(ws, [q.xf(t=(0, 1.10, .01)) for q in ad(.74, 1.06, 'p_movie', .62, .07)]), .7, 'box', 2, mass=36, bend=16); P('side_b', 'wall', 'steel', skin(ws, [q.xf(t=(-.30, 1.12, .012)) for q in [box(-.25, .25, 0, .74, 0, .004, PLASTIC, 0, {'+z': S('p_highball', 0.)}, seed=WHT, hide='-z')]] + [q.xf(t=(.30, 1.10, .012)) for q in [box(-.25, .25, 0, .74, 0, .004, PLASTIC, 0, {'+z': S('p_estate', 0.)}, seed=WHT, hide='-z')]]), .7, 'box', 2, mass=33, bend=16)
    zm = (zb + zf) / 2; A.put('side_a', (-bx, 0, zm), -90); A.put('side_b', (bx, 0, zm), 90)
    P('counter', 'prop', 'wood', [box(-bx + .09, bx - .09, .10, .86, zf - .36, zf - .04, PAINT, .006, seed=GR), box(-bx + .04, bx - .04, .86, .90, zf - .44, zf + .02, WOOD, .008, seed=sd(4))], .7, 'box', 3, mass=85); A.put('counter')
    # 柜台前三级斜架，一排排封面
    cov = [('p_movie', 0, 0, 1, .52), ('p_live', 0, .05, 1, .62), ('p_hair', 0, 0, 1, .6), ('p_travel', 0, 0, 1, .6), ('p_job', 0, 0, 1, .6), ('p_karaoke', 0, 0, 1, .5), ('p_highball', 0, 0, 1, .6), ('p_izakaya', 0, 0, 1, .6), ('p_estate', 0, 0, 1, .55), ('p_menu', 0, 0, 1, .5), ('p_movie', 0, .4, 1, 1), ('p_live', 0, .4, 1, 1), ('p_travel', 0, .45, 1, 1)]
    def rack(w, k):
        c = [box(-w / 2, -w / 2 + .02, .02, .84, 0, .36, WOOD, 0, seed=sd(4)), box(w / 2 - .02, w / 2, .02, .84, 0, .36, WOOD, 0, seed=sd(4))]
        for j in range(3):
            y, z = .10 + j * .25, .34 - j * .11; c += [box(-w / 2 + .02, w / 2 - .02, y - .02, y, z - .09, z + .02, WOOD, 0, seed=sd(4)), box(-w / 2 + .02, w / 2 - .02, y, y + .04, z + .008, z + .02, WOOD, 0, seed=sd(4)), box(-w / 2 + .02, w / 2 - .02, y, y + .30, z - .10, z - .095, WOOD, 0, seed=sd(4))]; x = -w / 2 + .03
            while x < w / 2 - .17:
                ww = min(r.choice([.15, .18, .20]), w / 2 - .03 - x); n, a, b, cc, dd = cov[int(r.integers(len(cov)))]; hh = ww * r.uniform(1.28, 1.42); tl = r.uniform(-.004, .004); zz = z - .02 - r.uniform(0, .02)
                if r.random() > .07: c += [card([(x, y, zz), (x + ww - .008, y, zz + tl), (x + ww - .008, y + hh, zz - .055 + tl), (x, y + hh, zz - .055)], sub(n, a, b, cc, dd, .05)), card([(x, y + hh, zz - .055), (x + ww - .008, y + hh, zz - .055 + tl), (x + ww - .008, y + hh, zz - .070), (x, y + hh, zz - .070)], PLASTIC, seed=WHT)]
                x += ww
        return c
    for k, x in enumerate((-1.0, 0., 1.0)): P(f'rack{k}', 'prop', 'wood', rack(.98, k), .35, 'box', 2, mass=34); A.link(A.put(f'rack{k}', (x, .08, zf - .03)), next(i for i, q in enumerate(A.pieces) if q['p'] == 'counter'), 2.)
    A.link  # 架子和柜台只搭着
    cs = [box(-.55, -.18, .90, 1.10, zf - .38, zf - .16, PLASTIC, .012, seed=sd(2)), box(-.52, -.21, 1.10, 1.24, zf - .30, zf - .27, PLASTIC, .006, seed=sd(1)), box(.10, .46, .90, .93, zf - .30, zf - .08, PLASTIC, .006, seed=sd(4))] + goods(r, .55, 1.40, .90, zf - .30, zf - .06, .16, 1, .06, (.05, .11)); P('till', 'prop', 'plastic', cs, .3, 'box', 2, mass=14); A.put('till')
    sh = [box(-bx + .10, bx - .10, y - .02, y, zb + .04, zb + .30, WOOD, 0, seed=sd(4)) for y in (1.06, 1.42, 1.78)]
    for y in (1.06, 1.42, 1.78): sh += goods(r, -bx + .12, bx - .12, y, zb + .06, zb + .28, .26, 1, .10, (.13, .24))
    P('shelf', 'prop', 'wood', sh, .4, 'box', 3, mass=70); A.put('shelf')
    P('roof', 'slab', 'steel', [box(-bx - .20, bx + .20, H + .08, H + .16, zb - .18, zf + .42, PAINT, .012, {'-y': ICEIL, '+y': ROOF}, seed=GR).split('x', [0]), box(-bx - .20, bx + .20, H + .16, H + .19, zb - .18, zb - .14, GALV, 0), box(-.35, .35, H + .16, H + .40, zb + .2, zb + .75, GALV, .01)], .9, 'box', 3, mass=180, bend=12); A.put('roof', floor=1)
    P('lamp', 'prop', 'plastic', [q.xf(t=(0, H + .075, -.05)) for q in battens(2.3, .16, 'x')], .2, 'box', 1, mass=5); A.put('lamp', floor=1)
    fs = [box(-bx - .16, bx + .16, H + .165, H + .53, zf + .22, zf + .40, PAINT, .008, seed=GR), box(-bx - .10, bx + .10, H + .20, H + .495, zf + .40, zf + .404, BLANK, 0, {'+z': S(None, .62, BLANK, [0, 0, 3, .3])}, seed=.5), text('新聞・雑誌', .235, -.55, H + .345, zf + .4055, PLASTIC, GREEN), text('タクシーのりば →', .10, 1.02, H + .345, zf + .4055, PLASTIC, BLK_, sx=.92)]; P('fascia', 'sign', 'steel', fs, .5, 'box', 2, mass=42); A.put('fascia', floor=1)
    sd_ = [box(-.50, .50, H + .165, H + .50, 0, .10, PAINT, .008, seed=GR), box(-.46, .46, H + .20, H + .465, .10, .104, BLANK, 0, {'+z': S(None, .5, BLANK, [0, 0, 1, .3])}, seed=.5), text('新聞', .23, 0, H + .335, .1055, PLASTIC, GREEN)]; P('blade', 'sign', 'steel', sd_, .4, 'box', 1, mass=14); A.put('blade', (-bx - .06, 0, zm + .1), -90, 1)
    aw = []; n = 12
    for i in range(n):
        a, b = -bx - .14 + (2 * bx + .28) * i / n, -bx - .14 + (2 * bx + .28) * (i + 1) / n; s_ = sd(2 if i % 2 else 4); y0, z0, y1, z1 = H + .10, zf + .20, H - .24, zf + .98; q = [(a, y1, z1), (b, y1, z1), (b, y0, z0), (a, y0, z0)]; aw += [card(q, FABRIC, seed=s_, both=True), card([(a, y1 - .16, z1 + .004), (b, y1 - .16, z1 + .004), (b, y1, z1), (a, y1, z1)], FABRIC, seed=s_, both=True)]
    fr = [tube([(x, H + .06, zf + .20), (x, H - .245, zf + .975)], .011, 5, GALV) for x in (-bx - .10, bx + .10)] + [tube([(-bx - .13, H - .245, zf + .975), (bx + .13, H - .245, zf + .975)], .012, 5, GALV)]
    for q in fr: q.body = True
    P('awning', 'prop', 'fabric', fr + aw, .25, 'box', 2, mass=13); A.put('awning', floor=1)
    st = [tube([(x, 0, z), (x, .60, z)], .008, 3, GALV, ends=False) for x in (-.24, .24) for z in (-.13, .13)] + [tube([(-.24, y, -.13), (.24, y, -.13), (.24, y, .13), (-.24, y, .13), (-.24, y, -.13)], .006, 3, GALV, ends=False) for y in (.14, .60)] + [cyl((x, .12, z), (x + r.uniform(-.02, .02), .12 + r.uniform(.40, .55), z - .02), .030, 5, FABRIC, seed=sd(4), cap=FABRIC).detail() for x in np.linspace(-.18, .18, 5) for z in (-.07, .06) if r.random() > .2]; P('papers', 'prop', 'steel', st, .3, 'box', 2, mass=9); A.put('papers', (-1.98, 0, .30), -78)
    A.lamps = [((x, H - .06, z), .95) for x in (-1.0, 0, 1.0) for z in (-.15,)] + [((x, H + .0, zf + .55), .5) for x in (-.9, .9)]; A.cap = .42; return A

def st_smoke():
    """吸烟区：乳白板围起来，东侧（+X）留口，里头两只烟灰柱。板上「喫煙所」"""
    A = Asset('st_smoke'); hx, hz = 2.15, 2.85; Hh = 2.12; r = np.random.default_rng(5)
    A.proto('post', 'column', 'steel', post(Hh, .035, CAR, SILV, 0, .075), 1.3, 'box', 2, bend=22)
    def pan(w, sign=False):
        c = [box(-w / 2, w / 2, y, y + .045, -.02, .02, CAR, 0, seed=SILV, hide='+x -x') for y in (.14, 2.03)] + [box(-w / 2, w / 2, .185, .62, -.008, .008, PANEL, 0, seed=sd(4), hide='+x -x').split('x', [0]), box(-w / 2, w / 2, .62, .64, -.014, .014, CAR, 0, seed=SILV, hide='+x -x'), box(-w / 2, w / 2, .64, 2.03, -.006, .006, PLASTIC, 0, seed=WHT, hide='+x -x', em=.055).split('y', [1.3])]
        if sign: c += [box(-.40, .40, 1.32, 1.72, .008, .014, PLASTIC, 0, seed=GREEN, hide='-z'), text('喫煙所', .22, 0, 1.52, .0155, PLASTIC, WHT, .08, gap=.01)]
        return c
    wx, wz = 2 * hx / 3 - .07, 2 * hz / 4 - .07; xs = np.linspace(-hx, hx, 4); zs = np.linspace(-hz, hz, 5)
    for n, w, s in (('pan_x', wx, False), ('pan_z', wz, False), ('pan_zs', wz, True)): A.proto(n, 'wall', 'plastic', pan(w, s), .4, 'box', 3, mass=17)
    for i, x in enumerate(xs):
        for z in (-hz, hz): A.put('post', (x, 0, z), anchored=True)
    for z in zs[1:-1]: A.put('post', (-hx, 0, z), anchored=True); A.put('post', (hx, 0, z), anchored=True)
    for i in range(3): A.put('pan_x', ((xs[i] + xs[i + 1]) / 2, 0, hz)); A.put('pan_x', ((xs[i] + xs[i + 1]) / 2, 0, -hz), 180)
    for j in range(4):
        z = (zs[j] + zs[j + 1]) / 2; A.put('pan_zs' if j == 1 else 'pan_z', (-hx, 0, z), -90)
        if j != 2: A.put('pan_zs' if j == 1 else 'pan_z', (hx, 0, z), 90)
    ash = [cyl((0, 0, 0), (0, .03, 0), .19, 10, PAINT, seed=DG), lathe([(.13, .03), (.13, .87), (.155, .89), (.155, .93), (.11, .90), (0, .90)], n=10, lay=CAR, seed=SILV), box(-.10, .10, .40, .66, .128, .134, PLASTIC, 0, seed=WHT, hide='-z')] + [box(-.03, .03, .901, .908, -.004, .004, PLASTIC, 0, seed=WHT, hide='-y').detail().xf(rot('y', a), (x, 0, z)) for x, z, a in ((-.05, .02, 20), (.04, -.04, 75), (.01, .06, 130))]
    A.proto('ash', 'prop', 'steel', ash, .5, 'box', 2, mass=24); A.put('ash', (-.55, 0, -1.0)); A.put('ash', (-.45, 0, 1.1), 70)
    A.proto('lean', 'prop', 'steel', [tube([(x, 0, 0), (x, .80, 0)], .022, 6, CAR, SILV) for x in (-.7, .7)] + [box(-.85, .85, .80, .84, -.06, .06, WOOD, .008, seed=sd(4))], .6, 'box', 1, mass=18); A.put('lean', (-1.75, 0, 0), 90)
    A.proto('beam', 'beam', 'steel', [box(-hx, hx, Hh, Hh + .05, -.03, .03, CAR, 0, seed=SILV)] + [q.xf(t=(0, Hh, 0)) for q in battens(1.3, .12, 'x')], .8, 'box', 2, bend=20, mass=22); A.put('beam', (0, 0, 0), floor=1); A.lamps = [((x, 2.05, 0), .8) for x in (-.6, .6)]; A.cap = .3; return A

def st_map():
    """站前导览牌：左边地图，右边公交时刻和告示"""
    A = Asset('st_map'); [foot(A, x, 0, .14, d=.4) for x in (-.98, .98)]; A.proto('post', 'column', 'steel', [box(-.045, .045, .015, 2.16, -.045, .045, CAR, .006, seed=SILV), box(-.09, .09, .015, .03, -.09, .09, GALV, 0)], 1.4, 'box', 2, bend=18); [A.put('post', (x, 0, 0)) for x in (-.98, .98)]
    f = lambda n, x0, x1, y0, y1, u0, v0, u1, v1, e=.42: card([(x0, y0, .062), (x1, y0, .062), (x1, y1, .062), (x0, y1, .062)], sub(n, u0, v0, u1, v1, e))
    p = [box(-.93, .93, .72, 2.12, -.05, .055, CAR, .006, seed=SILV).split('y', [1.4]), box(-.91, .91, .74, 1.86, .055, .058, PLASTIC, 0, seed=WHT, hide='-z', em=.10), box(-.93, .93, 1.88, 2.12, .055, .062, PAINT, 0, seed=sd(4), hide='-z'), text('周辺案内図', .15, -.40, 2.0, .064, BLANK, .5, .9, gap=.015), f('p_map', -.88, -.22, .77, 1.84, 0, .085, 1, .895), f('p_timetable', -.15, .37, 1.07, 1.84, 0, 0, 1, .74), f('p_travel', .43, .88, .94, 1.84, 0, 0, 1, 1), f('p_live', -.15, -.01, .77, 1.02, 0, .05, 1, .95), f('p_job', .02, .16, .77, 1.02, 0, .05, 1, .95), f('p_estate', .19, .33, .77, 1.02, 0, .05, 1, .95)]
    p += [k.xf(rot('y', 180), (x, .80, -.05)) for x, n in ((-.42, 'p_travel'), (.42, 'p_movie')) for k in ad(.72, 1.24, n, .28, .03)]; A.proto('panel', 'sign', 'steel', p, .8, 'box', 2, mass=95, bend=14); A.put('panel'); return A

def roof_(w, d, y, t=.07, seed=DG): return [box(-w / 2, w / 2, y, y + t, -d / 2, d / 2, PAINT, 0, {'-y': PANEL, '+y': ROOF}, seed=seed).split('x', [0]), box(-w / 2 - .01, w / 2 + .01, y - .02, y + t + .03, d / 2, d / 2 + .03, CAR, 0, seed=SILV), box(-w / 2 - .01, w / 2 + .01, y + t, y + t + .03, -d / 2, -d / 2 + .03, CAR, 0, seed=SILV)]
def st_taxi():
    """出租车候车棚：两根柱、单坡顶、檐口灯箱"""
    A = Asset('st_taxi'); w = 3.2; H = 2.38; [foot(A, x, -.38, .15, d=.45) for x in (-1.25, 1.25)]; A.proto('post', 'column', 'steel', post(H + .015, .05, PAINT, DG, .015), 1.5, 'box', 2, bend=18); [A.put('post', (x, 0, -.38)) for x in (-1.25, 1.25)]
    A.proto('arm', 'beam', 'steel', [prism([(-.52, H), (.52, H + .07), (.52, H + .10), (-.52, H + .13)], 'x', -.03, .03, PAINT, DG)], 1.2, 'box', 2, bend=14); [A.put('arm', (x, 0, 0), floor=1) for x in (-1.25, 1.25)]
    A.proto('roof', 'slab', 'steel', roof_(w, 1.16, H + .13), .9, 'box', 3, mass=125, bend=12); A.put('roof', floor=1)
    A.proto('sign', 'sign', 'plastic', [box(-1.12, 1.12, H + .10, H + .36, .56, .64, PAINT, .006, seed=DG), box(-1.08, 1.08, H + .13, H + .33, .64, .644, BLANK, 0, {'+z': S(None, .75, BLANK, [0, 0, 2, .2])}, seed=.5), text('タクシーのりば', .165, .16, H + .232, .646, PLASTIC, BLK_, gap=.01), card([(-1.05, H + .14, .646), (-.68, H + .14, .646), (-.68, H + .32, .646), (-1.05, H + .32, .646)], sub('h_taxi', .0, .0, .5, 1, .8))], .4, 'box', 1, mass=22); A.put('sign', floor=1)
    A.proto('rails', 'prop', 'steel', [box(-1.2, 1.2, y, y + .04, -.40, -.36, PAINT, 0, seed=DG, hide='+x -x') for y in (.36, 1.96)], .5, 'box', 1, mass=12); A.put('rails'); A.proto('g_back', 'glass', 'glass', gpane(-1.2, 1.2, .40, 1.96, -.38, .005, .93), .1, 'none'); A.put('g_back')
    A.proto('tube', 'prop', 'plastic', [q.xf(t=(0, H + .13, 0)) for q in battens(1.5, .12, 'x')], .2, 'box', 1, mass=4); A.put('tube', floor=1); A.proto('perch', 'prop', 'steel', [tube([(-1.2, .70, -.20), (1.2, .70, -.20)], .030, 8, CAR, SILV)] + [tube([(x, .70, -.20), (x, .66, -.38)], .014, 5, CAR, SILV) for x in (-1.0, 1.0)], .5, 'box', 1, mass=14); [setattr(c, 'body', True) for c in A.protos['perch'].comps]; A.put('perch'); A.lamps = [((x, H, 0), .8) for x in (-.6, .6)]; A.cap = .3; return A

def st_shelter():
    """公交候车棚：后墙玻璃、一头是灯箱广告、一条横档长凳"""
    A = Asset('st_shelter'); w = 4.1; H = 2.34; X = (-1.9, 0, 1.9); [foot(A, x, -.42, .15, d=.45) for x in X]; A.proto('post', 'column', 'steel', post(H + .015, .045, PAINT, DG, .015), 1.5, 'box', 2, bend=18); [A.put('post', (x, 0, -.42)) for x in X]
    A.proto('arm', 'beam', 'steel', [prism([(-.50, H), (.55, H + .06), (.55, H + .09), (-.50, H + .12)], 'x', -.028, .028, PAINT, DG)], 1.2, 'box', 2, bend=14); [A.put('arm', (x, 0, 0), floor=1) for x in X]
    A.proto('roof', 'slab', 'steel', roof_(w, 1.12, H + .12), .9, 'box', 3, mass=150, bend=12); A.put('roof', floor=1); g = 1.9 - .09
    A.proto('rails', 'prop', 'steel', [box(-g / 2, g / 2, y, y + .04, -.44, -.40, PAINT, 0, seed=DG, hide='+x -x') for y in (.30, 1.98)], .5, 'box', 1, mass=9); A.proto('g_back', 'glass', 'glass', gpane(-g / 2, g / 2, .34, 1.98, -.42, .005, .93), .1, 'none'); [(A.put('rails', (x, 0, 0)), A.put('g_back', (x, 0, 0))) for x in (-.95, .95)]
    A.proto('ad', 'sign', 'steel', [box(-.42, .42, .16, 2.14, -.09, .09, PAINT, .012, seed=DG)] + [k.xf(rot('y', a), (0, 0, 0)) for a, n in ((0, 'p_travel'), (180, 'p_movie')) for k in (box(-.37, .37, .34, 2.06, .085, .094, BLANK, 0, {'+z': S(n, .95)}, seed=.5),)] + [box(-.30, -.22, 0, .16, -.05, .05, GALV, 0), box(.22, .30, 0, .16, -.05, .05, GALV, 0)], .8, 'box', 2, mass=88, bend=14); A.put('ad', (1.90, 0, .12), 90)
    b = [box(-1.05, 1.05, .40, .435, z, z + .10, WOOD, 0, seed=sd(4)) for z in (-.30, -.18, -.06)] + [k for x in (-.8, .8) for k in (box(x - .02, x + .02, .36, .40, -.32, .06, PAINT, 0, seed=DG), tube([(x, .37, -.13), (x, .02, -.13)], .024, 5, PAINT, DG, ends=False), box(x - .07, x + .07, 0, .02, -.20, -.06, PAINT, 0, seed=DG))] + [tube([(x, .43, -.28), (x, .62, -.26), (x, .62, .02), (x, .43, .04)], .012, 5, CAR, SILV) for x in (0,)]
    A.proto('bench', 'prop', 'wood', b, .5, 'box', 3, mass=36); A.put('bench', (-.45, 0, 0)); A.proto('time', 'sign', 'steel', [box(-.30, .30, 1.0, 1.72, -.405, -.375, CAR, .004, seed=SILV), card([(-.27, 1.03, -.373), (.27, 1.03, -.373), (.27, 1.69, -.373), (-.27, 1.69, -.373)], sub('p_timetable', 0, 0, 1, .62, .30))], .3, 'box', 1, mass=5); A.put('time', (.95, 0, 0))
    A.proto('tube', 'prop', 'plastic', [q.xf(t=(0, H + .12, 0)) for q in battens(1.9, .12, 'x')], .2, 'box', 1, mass=4); A.put('tube', floor=1); A.lamps = [((x, H, 0), .8) for x in (-1., .0, 1.)]; A.cap = .3; return A

def hedge(r, w, d, h, leaves=150):
    """灌木丛的实体：一团暗的枝叶底，零星几片叶子。外面真正的叶子由 plaza.ts 借街区绿篱的实例画（会摇、会烧枯），这一件被掀走时跟着收掉"""
    nu, nv = 7, 4; g = lambda u, v: (lambda b: np.array([w / 2 * u, h * (1 - abs(u) ** 4) ** .5 * (1 - abs(v) ** 4) ** .5 * b, d / 2 * v]))(.78 + .36 * noise(np.array([u * 3.3 + 5 + w, v * 2.6, 1.]), 1.7)); us, vs = np.sin(np.linspace(-1, 1, nu + 1) * math.pi / 2), np.sin(np.linspace(-1, 1, nv + 1) * math.pi / 2); P = [[g(u, v) for v in vs] for u in us]; fs = []; N = lambda p: unit(np.array([p[0] / (w / 2) ** 2, max(.0, p[1]) / h ** 2 * .8 + .05, p[2] / (d / 2) ** 2]))
    for i in range(nu):
        for j in range(nv): q = np.array([P[i][j], P[i][j + 1], P[i + 1][j + 1], P[i + 1][j]]) * (.90, .86, .90); A = mk(q, np.array([N(p) for p in q])); A[:, 6:8] = q[:, [0, 2]] * .8; A[:, 8] = .3; A[:, 9] = .5; fs.append(Face(A, PLASTIC, sd(6, .05)))
    fs.append(Face(mk([(-w * .33, .02, -d * .33), (w * .33, .02, -d * .33), (w * .33, .02, d * .33), (-w * .33, .02, d * .33)]), SOIL, .5, None, True)); c = Comp(fs, False, True); lf = []; G_ = [(PLASTIC, sd(6, .1)), (PLASTIC, sd(6, .5)), (PLASTIC, sd(6, .9)), (PAINT, sd(1, .9)), (PAINT, sd(1, .5)), (FABRIC, sd(1, .9))]
    for k in range(leaves):  # 黄金角铺满，叶尖朝外下垂
        a, q_ = k * 2.399963, math.sqrt((k + .5) / leaves); u, v = q_ * math.cos(a), q_ * math.sin(a); u, v = math.copysign(abs(u) ** .8, u), math.copysign(abs(v) ** .8, v); u, v = np.clip([u, v], -.98, .98); p = g(u, v) * (.94, .96, .94); n = N(p); o = unit(np.array([p[0], -.10, p[2]]) + r.normal(size=3) * .22); t = unit(o - n * (o @ n) + n * r.uniform(.15, .75)); s_ = unit(np.cross(t, n)); L_, W_ = r.uniform(.13, .20), r.uniform(.030, .044); q = p - t * L_ * .25; m = q + t * L_ * .45 + n * .014; P4 = [q, m + s_ * W_, q + t * L_ - n * .02, m - s_ * W_]; A = mk(P4); nn = A[0, 3:6]
        if nn @ n < 0: P4 = P4[::-1]; A = mk(P4)
        A[:, 3:6] = unit(n * .45 + A[0, 3:6] * .6 + np.array([0, .2, 0])); A[:, 6:8] = [[0, 0], [.03, 0], [.03, .03], [0, .03]]; ly, se = G_[int(r.integers(len(G_)))] if r.random() > .05 else (FABRIC, sd(6, .5)); lf.append(Face(A, ly, se, 'dry'))
    half = lambda q, sg: Comp([f for f in q if (f.A[:, 0].mean() >= 0) == sg], False, True); return [[half(fs, k), Comp([f for f in lf if (f.A[:, 0].mean() >= 0) == k], False, False)] for k in (False, True)]  # 左右两半，断开时各成一块
def st_bed():
    """矮花坛：花岗石边能坐，里面修剪过的杜鹃，前沿一排三色堇"""
    A = Asset('st_bed'); r = np.random.default_rng(9); A.aofab = .22
    A.proto('kerb', 'prop', 'concrete', [box(-1.245, 1.245, -.10, .42, .78, 1.0, KERB, .016, hide='-y', flat='+x -x').split('y', [.12])], 1.5, 'box', 5, amp=.02); A.proto('end', 'prop', 'concrete', [box(-.775, .775, -.10, .42, 2.28, 2.5, KERB, .016, hide='-y', flat='+x -x').split('y', [.12])], 1.5, 'box', 4, amp=.02)
    for x in (-1.25, 1.25): A.put('kerb', (x, 0, 0), anchored=True); A.put('kerb', (x, 0, 0), 180, anchored=True)
    A.put('end', yaw=90, anchored=True); A.put('end', yaw=-90, anchored=True)
    A.proto('soil', 'prop', 'soil', [box(-2.28, 2.28, .0, .34, -.78, .78, SOIL, 0, hide='+x -x +z -z -y').split('x', [-.8, .8])], 1.2, 'box', 5, amp=.03); A.put('soil', anchored=True)
    fl = []
    for i in range(20):
        x, z = -2.1 + 4.2 * (i + r.uniform(-.3, .3)) / 19, .64 + r.uniform(-.07, .07); y = .345 + r.uniform(.05, .09); a = r.uniform(0, 6.28); c_ = [(PLASTIC, sd(5)), (CAR, sd(0)), (FABRIC, sd(3)), (CAR, sd(5))][int(r.integers(4))]; t = r.uniform(.030, .040); up_ = unit(np.array([r.normal() * .3, 1, .5])); e1 = unit(np.cross(up_, (1, 0, .2))); e2 = np.cross(up_, e1); fl.append(Face(mk([np.array([x, y, z]) + t * (e1 * math.cos(a + q) + e2 * math.sin(a + q)) for q in np.arange(5) * 1.2566]), c_[0], c_[1], 'dry')) if True else 0
        for q in (0, 3.0): d_ = np.array([math.cos(a + q), .25, math.sin(a + q)]); p = np.array([x, .345, z]); s_ = unit(np.cross(d_, (0, 1, 0))) * .018; A_ = mk([p, p + d_ * .035 + s_, p + d_ * .075, p + d_ * .035 - s_]); A_ = A_ if A_[0, 4] > 0 else mk([p, p + d_ * .035 - s_, p + d_ * .075, p + d_ * .035 + s_]); A_[:, 6:8] = 0; fl.append(Face(A_, PLASTIC, sd(6, .3), 'dry'))
    A.proto('flowers', 'prop', 'soil', [box(-2.2, 2.2, .33, .342, .56, .74, SOIL, 0), Comp(fl, False, False)], .1, 'box', 2, mass=6, cap=SOIL); A.put('flowers')
    hg = [[c.xf(t=(0, .30, -.12)) for c in q] for q in hedge(r, 1.46, 1.10, .24, 34)]; A.proto('hedge', 'prop', 'soil', hg, .25, 'box', 2, mass=48, cap=SOIL, groups=hg)
    for k, x in enumerate((-1.48, 0, 1.48)): A.put('hedge', (x, 0, 0), 0)
    return A

def st_lamp():
    A = Asset('st_lamp'); foot(A, 0, 0, .20, d=.5); A.proto('pole', 'column', 'steel', [cyl((0, .015, 0), (0, .035, 0), .15, 8, PAINT, seed=DG), lathe([(.075, .035), (.075, .62), (.060, .66), (.048, 4.05), (0, 4.05)], n=8, lay=PAINT, seed=DG), box(-.035, .035, .22, .50, .066, .080, PAINT, 0, seed=DG, hide='-z')], 2.2, 'hull', 3, mass=62, bend=20); A.put('pole')
    A.proto('head', 'prop', 'steel', [lathe([(.05, 4.03), (.13, 4.08), (.135, 4.10, BLANK, .92, .5), (.145, 4.42, PAINT, 0, DG), (.30, 4.45), (.30, 4.48), (0, 4.57)], n=10, lay=PAINT, seed=DG)] + [box(-.006 + .138 * math.sin(a), .006 + .138 * math.sin(a), 4.08, 4.44, -.006 + .138 * math.cos(a), .006 + .138 * math.cos(a), PAINT, 0, seed=DG, hide='+y -y').detail() for a in np.arange(4) * math.pi / 2 + .78], .5, 'hull', 2, mass=13); A.put('head'); A.link(1, 2, 14.); return A
def st_cctv():
    A = Asset('st_cctv'); foot(A, 0, 0, .20, d=.6); A.proto('pole', 'column', 'steel', [cyl((0, .015, 0), (0, .035, 0), .15, 10, GALV), lathe([(.068, .035), (.062, 2.6), (.050, 5.1), (0, 5.14)], n=10, lay=GALV), box(-.15, .15, 1.45, 1.95, .055, .20, PAINT, .010, seed=sd(6)), box(-.012, .012, 1.66, 1.74, .20, .215, GALV, 0, hide='-z'), tube([(.09, 1.45, .12), (.09, .9, .10), (.05, .02, .07)], .012, 4, PLASTIC, sd(1), ends=False)], 2.2, 'hull', 3, mass=70, bend=20); A.put('pole')
    cam = lambda x, a, t: [k.xf(rot('y', a) @ rot('x', t), (x, 4.72, .0)) for k in (cyl((0, 0, -.12), (0, 0, .14), .045, 8, PLASTIC, seed=WHT), cyl((0, 0, .14), (0, 0, .145), .034, 8, PLASTIC, seed=BLK_), box(-.055, .055, .040, .052, -.14, .20, PLASTIC, 0, seed=WHT))] + [cyl((x, 4.75, 0), (x, 4.90, 0), .012, 6, GALV)]
    A.proto('arm', 'prop', 'steel', [tube([(-.68, 4.90, 0), (.68, 4.90, 0)], .022, 6, GALV), box(-.08, .08, 4.84, 4.96, -.07, .07, GALV, .006)] + cam(-.60, -38, 22) + cam(.60, 52, 24) + [lathe([(.075, 0), (.075, -.06, PLASTIC, 0, sd(1)), (.066, -.10, PLASTIC, 0, BLK_), (.04, -.13, PLASTIC, 0, BLK_), (0, -.14, PLASTIC, 0, BLK_)][::-1], (0, 4.84, .11), n=10, lay=PLASTIC, seed=WHT)], .5, 'box', 2, mass=12, bend=24); A.put('arm'); A.link(1, 2, 5.)
    A.proto('plate', 'sign', 'steel', [box(-.17, .17, 2.30, 2.72, .060, .068, PLASTIC, .003, {'+z': sub('p_recycle', .03, .78, .97, .98, .04)}, seed=WHT)], .3, 'box', 1, mass=1.6); A.put('plate'); return A
def st_seat():
    A = Asset('st_seat'); A.proto('leg', 'prop', 'concrete', [box(-.72, -.50, -.08, .36, -.17, .17, KERB, .012, seed=sd(6), hide='-y +y'), box(.50, .72, -.08, .36, -.17, .17, KERB, .012, seed=sd(6), hide='-y +y')], 2., 'box', 2, brk=None); A.put('leg', anchored=True)
    A.proto('top', 'slab', 'concrete', [box(-.90, .90, .36, .45, -.25, .25, KERB, .014, seed=sd(0)).split('x', [-.3, .3])] + [tube([(x, .45, -.14), (x, .60, -.12), (x, .60, .12), (x, .45, .14)], .013, 6, CAR, SILV) for x in (-.30, .30)], 1.4, 'box', 4, amp=.02); A.put('top'); A.link(0, 1, 9.); return A
if __name__ == '__main__': run(dict(st_statue=st_statue, st_subway=st_subway, st_kiosk=st_kiosk, st_smoke=st_smoke, st_map=st_map, st_taxi=st_taxi, st_shelter=st_shelter, st_bed=st_bed, st_lamp=st_lamp, st_cctv=st_cctv, st_seat=st_seat))
