"""围住路口的三栋大楼。用法：python3 tower.py tower_a|tower_b|tower_c
a 深色玻璃幕墙带大屏（路口正北，正面和东侧临街）；b 褐砖格子窗加白横线玻璃体（西南）；c 米色砖百货（东北）。
做法：整栋都是能碎能塌的真结构。临街一进深（5.6 米）是条板、柱、边梁、吊顶、隔墙、家具；后面是柱网、满铺楼板、剪力墙井筒（楼梯和电梯）、侧墙背墙，用隔墙分成房间（back）；外皮挂在最外面。
只有贴地那层地板钉死。floor 小于 100 是外皮和真实层号的板、剪力墙、侧背墙；100 加层号是平时被外皮挡住的室内（外皮完好时画面可以不画），临街柱梁一层写 0。
柱的 kind 是 column、剪力墙是 core：结构模块按每层柱群判断整楼塌不塌。LOW 层以下家具摆得满，往上越来越稀。"""
from bld import *
NAME = sys.argv[1]; T_ = NAME[-1]; A = Asset(NAME); R_ = np.random.default_rng(ord(T_) * 7)
W, D, n, BAY, NB = dict(a=(20., 20., 14, 4.8, 3), b=(30., 20., 12, 5., 6), c=(28., 16., 11, 4., 7))[T_]
LOW, DP, H, H1 = 6, 5.6, 3.2, 3.8; F = [.15, .15 + H1] + [.15 + H1 + H * (i + 1) for i in range(n)]; EXP = dict(a=8, b=8, c=9)[T_]  # EXP 层以上，侧面和背面高过旁边的楼，露在外面
SIDE = {'f': (0, lambda u, y, d: (-W / 2 + u, y, D / 2 + d)), 'r': (90, lambda u, y, d: (W / 2 + d, y, D / 2 - u)), 'l': (-90, lambda u, y, d: (-W / 2 - d, y, -D / 2 + u)), 'b': (180, lambda u, y, d: (W / 2 - u, y, -D / 2 - d))}
def P(name, side, u, y, f, d=0., yaw=0, anc=False):
    """在某一面墙的局部坐标里摆：u 沿墙向右（从外面看），y 高，d 向外"""
    w, fn = SIDE[side]; return A.put(name, fn(u, y, d), w + yaw, f, anc)
IN = lambda f: f if f == 0 else 100 + f
DK, GR, WH_, BZ = sd(3), sd(1), sd(0), sd(5)
q_ = lambda lay, seed, bev=0.: dict(lay=lay, seed=seed, bev=bev)
def rb(w, h, z, nx=4, ny=4, x0=0.): return [(np.array(a) + (x0, 0, 0), np.array(b) + (x0, 0, 0)) for a, b in grid_bars(w, h, z, nx, ny)]

# ================= 主体 =================
LITK[ICEIL] = 1.; LITK[IWALL] = .8; A.cap = .30
ST_ = .18; CT = (IWALL, sd({'a': 2, 'b': 1, 'c': 7}[T_])); BL = {'a': CON, 'b': CON, 'c': PLASTER}[T_]
two = T_ == 'a'   # 东侧也临街
def onwall(x0, x1, z, r):
    """墙上的东西：白板、告示、钟、挂机空调、配电箱、消火栓"""
    c = []; x = x0 + .7 + r.random()
    while x < x1 - 1.6:
        k = r.random(); b = lambda a, w, y0, y1, d, lay, sd_, f=None, **q: box(x + a, x + a + w, y0, y1, z, z + d, lay, 0, f, seed=sd(sd_), hide='-z', **q)
        if k < .22: c += [b(0, 1.7, .95, 1.95, .025, PANEL, 0), b(.05, .9, .93, .95, .06, PAINT, 7), card([(x + 1.0, 1.35, z + .027), (x + 1.45, 1.35, z + .027), (x + 1.45, 1.85, z + .027), (x + 1.0, 1.85, z + .027)], S('p_timetable', .06))]; w = 1.9
        elif k < .52:
            w = 0.
            for q in r.permutation(['p_job', 'p_travel', 'p_live', 'p_movie', 'p_recycle', 'p_hair'])[:int(r.integers(1, 4))]: h = r.uniform(.5, .85); y = 1.2 + r.uniform(0, .25); c.append(card([(x + w, y, z + .004), (x + w + h * .68, y, z + .004), (x + w + h * .68, y + h, z + .004), (x + w, y + h, z + .004)], S(str(q), .07))); w += h * .68 + r.uniform(.05, .3)
        elif k < .68: c += [b(0, .82, 2.12, 2.42, .21, PLASTIC, 0), b(.04, .74, 2.11, 2.13, .22, PLASTIC, 2)]; w = .9
        elif k < .80: c += [b(0, .52, 1.05, 1.78, .12, PAINT, 7), b(.2, .1, 1.78, 2.44, .05, PLASTIC, 0)]; w = .6
        elif k < .90: c += [b(0, .75, .55, 1.65, .05, PAINT, 0), b(.3, .16, 1.72, 1.84, .07, CAR, 2, em=.5)]; w = .9
        else: c += [cyl((x + .16, 2.05, z), (x + .16, 2.05, z + .04), .16, 10, PLASTIC, seed=sd(0)), cyl((x + .16, 2.05, z + .04), (x + .16, 2.05, z + .045), .14, 8, PLASTIC, seed=sd(7))]; w = .4
        x += w + r.uniform(.8, 3.2)
    for q in c: q.detail()
    return c
STR.update({('column', 'core'): (3000, 300, 1500), ('core', 'stair'): (300, 40, 160)})
XS = dict(a=(-9.69, -5.097, -.503, 4.09), b=(-14.69, -8.814, -2.938, 2.938, 8.814, 14.69), c=(-13.69, -8.214, -2.738, 2.738, 8.214, 13.69))[T_]  # 后区柱网
ZS = dict(a=(4.09, -.503, -5.097, -9.69), b=(4.09, -.503, -5.097, -9.69), c=(2.09, -2.8, -7.69))[T_]
ZB = D / 2 - 5.91; TX = np.linspace(-W / 2, 4.09 if two else W / 2, len(XS)); TZ = np.linspace(ZB, -D / 2, len(ZS))  # 后区楼板的分缝，和柱中线最多差 .2
HOLE = dict(a=(1, 1), b=(2, 1), c=(2, 0))[T_]; hx0, hx1, hz1, hz0 = TX[HOLE[0]], TX[HOLE[0] + 1], TZ[HOLE[1]], TZ[HOLE[1] + 1]  # 井筒占的那一格
SH_ = lambda f: H1 if f == 0 else H  # 层高
def services(w, d, t):
    """吊顶里的东西：一条镀锌风管（一节一节，带法兰和支管）、红色消防管带喷头、一束电线管、吊杆。挂在板底，跟着板一起断、一起掉"""
    c = []; r = np.random.default_rng(int(w * 100)); zd = -d * .62; y = -t - .10; k = max(2, round(w / 1.6)); X = np.linspace(.02, w - .02, k + 1); T = lambda P, q, n, lay, se: tube(P, q, n, lay, se, ends=False)
    for a, b in zip(X[:-1], X[1:]): c += [box(a, b, y - .30, y, zd - .24, zd + .24, GALV, 0, hide='-x +x', seed=sd(int(r.integers(8)))), box(b - .02, b, y - .325, y + .025, zd - .265, zd + .265, GALV, 0, hide='+y')] + [card([((a + b) / 2 - .012, y - .32, z), ((a + b) / 2 + .012, y - .32, z), ((a + b) / 2 + .012, -t, z), ((a + b) / 2 - .012, -t, z)], GALV, both=True) for z in (zd - .27, zd + .26)]
    zp = -d * .22; c += [T([(a, -t - .16, zp), (b, -t - .16, zp)], .038, 5, PAINT, sd(3)) for a, b in zip(X[:-1], X[1:])] + [T([(x, -t - .16, zp), (x, -t - .30, zp)], .016, 3, PAINT, sd(3)) for x in X[1:-1]]
    for i in range(1): zc = -d * .34 - i * .06; c.append(T([(.02, -t - .03, zc), (w * .5, -t - .05, zc - .04), (w - .02, -t - .03, zc - .05)], .016, 3, PLASTIC, sd(int(r.integers(8)))))
    c.append(T([(w * .7, y - .15, zd + .24), (w * .72, y - .22, zd + .5), (w * .74, y - .38, zd + .72)], .10, 6, PAINT, sd(2)))  # 软管接风口
    for q in c:
        q.convex = False; q.detail()
        for f in q.f: f.tag = 'svc'
    return c
def slab(name, w, d, top, t=ST_, bot=CON, chunks=4, seed=sd(4), svc=False, tough=1.6, ed=BROKEN, bars=True):
    """楼板：u 0..w，z 0..-d，顶面 y=0"""
    c = box(0, w, -t, 0, -d, 0, CON, .01, {'+y': top, '-y': bot, '+x': ed, '-x': ed, '-z': ed}, flat='+x -x +z -z', seed=seed).split('x', [w / 2]).split('z', [-d / 2]); m = -t * .55
    big = d > 4; ex = services(w, d, t) if svc else []; st = [((x, m, z), (x, m, z + s_ * .13)) for x in (.4, w - .4) for z, s_ in ((-.03, 1), (-d + .03, -1))] if big and bars else []
    A.proto(name, 'slab', 'concrete', [c] + ex, tough, 'box', chunks, [((x, m, -d + .03), (x, m, -.03)) for x in np.linspace(.3, w - .3, (5 if big else 6) if bars else 0)] + [((.03, m, z), (w - .03, m, z)) for z in np.linspace(-d + .25, -.25, 4 if bars else 0)], st, amp=.04, bar_r=.008, cells=3 if bars else 2)
GAP = .27; D2 = (DP - GAP) / 2; DI = 5.91 - GAP - D2; FL_ = sd({'a': 4, 'b': 1, 'c': 0}[T_])  # 临街两排条板：外条 D2，内条 DI（一直铺到后区第一排柱中线）
RUN = [('f', BAY * i) for i in range(NB)] + ([('r', DP + BAY * i) for i in range(NB)] if two else [])
KS = ('', 'g', 'r')  # 楼板三种：标准层、贴地（厚 .3）、屋面
def slabs(name, w, d, **k): slab(name, w, d, IFLOOR, seed=FL_, **k); slab(name + 'g', w, d, IFLOOR, .3, seed=sd(6), bars=False, **dict(k, chunks=4)); slab(name + 'r', w, d, ROOF, **k)
slabs('slab', BAY, D2); slabs('slab_i', BAY, DI); slab('slab_iv', BAY, DI, IFLOOR, seed=FL_, svc=True); slabs('slab_b', TX[1] - TX[0], TZ[0] - TZ[1], chunks=7, tough=1.7)
if two: slabs('slab_c', DP - GAP, D2); slabs('slab_k', W / 2 - GAP - ZB, D2); slabs('slab_n', BAY - .31, DI)  # 转角外块、转角内块、正面挨着转角那格的内条
for f in range(n + 1):
    q = KS[1 if f == 0 else 2 if f == n else 0]; an = f == 0
    for i, (s, u) in enumerate(RUN):
        P('slab' + q, s, u, F[f], f, -GAP, anc=an); P('slab_n' + q if two and i == NB - 1 else 'slab_iv' if 0 < f < 5 else 'slab_i' + q, s, u, F[f], f, -GAP - D2, anc=an)
    if two: P('slab_c' + q, 'f', W - DP, F[f], f, -GAP, anc=an); P('slab_k' + q, 'f', W / 2 + ZB, F[f], f, -GAP - D2, anc=an)
    for i in range(len(TX) - 1):
        for j in range(len(TZ) - 1): (i, j) == HOLE and 0 < f < n or A.put('slab_b' + q, (TX[i], F[f], TZ[j]), 0, f, an)
R_.random((n - LOW) * NB)  # 亮哪几扇窗跟着这个随机数走：空抽几个，窗户和以前逐扇相同

# 柱、梁
CW_ = .62; bm = .5
def column(name, hh, tough):
    e = CW_ / 2; b = e - .07; c = box(-e, e, 0, hh, -e, e, CON, .02, {'+y': BROKEN, '-y': BROKEN}, flat='+y -y').split('y', [.3, hh - .5]); pts = [(-b, -b), (b, -b), (b, b), (-b, b), (0, b), (0, -b)]
    A.proto(name, 'column', 'concrete', [c], tough, 'box', 5, [((x, .02, z), (x, hh - .02, z)) for x, z in pts], bar_r=.0125, amp=.07)
column('col_1f', H1 - ST_ - .001, 3.2); column('col', H - ST_ - .001, 3.)
def beam(name, ln):
    c = box(-ln / 2, ln / 2, 0, bm, -.17, .17, CON, .015, {'+x': BROKEN, '-x': BROKEN, '+y': ROUGH}, flat='+y').split('x', grid3(-ln / 2, ln / 2, .6, False)); A.proto(name, 'beam', 'concrete', [c], 2.4, 'box', 4, [((-ln / 2 + .02, y, v), (ln / 2 - .02, y, v)) for y in (.06, bm - .06) for v in (-.11, .11)], amp=.06)
CD = -.98; beam('beam', BAY - CW_); beam('beam_e', BAY - CW_ * 1.5 - .05); COLS = [('f', BAY * i) for i in range(1 if two else 0, NB + 1)] + ([('r', DP + BAY * i) for i in range(NB)] if two else [])
COLS = [(s, min(max(u, CW_ / 2 + .05), W - CW_ / 2 - .05)) for s, u in COLS]
if two: COLS = [('f', .36)] + COLS + [('f', W + CD), ('r', D - CW_ / 2 - .05)]; beam('beam_c', DP + CD - CW_)
beam('beam_b', XS[1] - XS[0] - CW_)
for f in range(n):
    for s, u in COLS: P('col_1f' if f == 0 else 'col', s, u, F[f], IN(f), CD)
    for s, u in RUN:
        a = u == 0 or (s == 'f' and u + BAY > W - .1 or s == 'r' and u + BAY > D - .1); P('beam_e' if a else 'beam', s, u + BAY / 2 + (0 if not a else (CW_ / 4 + .025) * (1 if u == 0 else -1)), F[f + 1] - ST_ - bm, IN(f), CD)
    if two: P('beam_c', 'f', W - DP + (DP + CD) / 2, F[f + 1] - ST_ - bm, IN(f), CD); P('beam_c', 'r', DP - (DP + CD) / 2, F[f + 1] - ST_ - bm, IN(f), CD)
    for j, z in enumerate(ZS):
        for x in XS: A.put('col_1f' if f == 0 else 'col', (x, F[f], z), 0, 100 + f)
        for i in range(len(XS) - 1): i == HOLE[0] and j in (HOLE[1], HOLE[1] + 1) or A.put('beam_b', ((XS[i] + XS[i + 1]) / 2, F[f + 1] - ST_ - bm, z), 0, 100 + f)

# ================= 井筒：剪力墙、楼梯、电梯 =================
TW = .2; bare = lambda c, y: [setattr(q, 'lay', ROUGH) for q in c.f if q.lay == IWALL and q.A[:, 1].mean() > y]  # 吊顶以上没刷过漆
def around(x0, x1, h, z0, z1, holes, top=2.1):
    """主角碰撞用：带门洞的墙拆成门垛和门楣。holes [(中心, 宽)]，没有洞返回 None（用整件外框）。门框让出两厘米，好走"""
    if not holes: return None
    o, x = [], x0
    for m, q in sorted(holes): o += [(x, m - q / 2 + .04, 0, h, z0, z1), (m - q / 2 + .04, m + q / 2 - .04, top, h, z0, z1)]; x = m + q / 2 - .04
    return o + [(x, x1, 0, h, z0, z1)]
def shear(name, w, hh, doors=(), out=IWALL, inn=CON):
    """剪力墙：x 居中，外脸 z=0，厚度向 -Z。doors [(中心, 宽, 电梯门?)]，洞高 2.1"""
    h = hh - .001; fc = {'+z': out, '-z': inn, '+x': BROKEN, '-x': BROKEN, '+y': BROKEN, '-y': BROKEN}; c = []; x = -w / 2; ex = []; k = dict(lay=CON, bev=0, faces=fc, seed=CT[1])
    for m, q, el in list(doors) + [(w / 2 + 9, 18, 0)]:
        c.append(box(x, min(m - q / 2, w / 2), 0, h, -TW, 0, **k).split('y', [.5, 2.1, hh - .75])); x = m + q / 2
        if m > w / 2: break
        c.append(box(m - q / 2, x, 2.1, h, -TW, 0, **k).split('y', [hh - .75])); ex += [box(a, a + .06, 0, 2.16, -TW - .01, .015, CAR if el else PAINT, 0, seed=sd(3 if el else 7)).detail() for a in (m - q / 2, x - .06)] + [box(m - q / 2 + .06, x - .06, 2.1, 2.16, -TW - .01, .015, CAR if el else PAINT, 0, seed=sd(3 if el else 7)).detail()]
        if el: ex += [box(m + a, m + b, .01, 2.1, -.09, -.06, CAR, 0, seed=sd(2)).detail() for a, b in ((-q / 2 + .06, -.004), (.004, q / 2 - .06))]
    for q in c: bare(q.split('x', np.arange(-w / 2 + 1.2, w / 2 - .4, 1.4)), hh - .7)
    y1 = 2.2 if doors else .13; bars = [((v, y1 if any(abs(v - m) < q / 2 + .05 for m, q, _ in doors) else .1, z), (v, h - .1, z)) for z in (-TW / 2 - .02,) for v in np.linspace(-w / 2 + .15, w / 2 - .15, 6)] + [((-w / 2 + .05, y, -TW / 2), (w / 2 - .05, y, -TW / 2)) for y in np.linspace(y1, h - .15, 2 if doors else 4)]
    A.proto(name, 'core', 'concrete', c + ex, 2.6, 'box', 6, bars, bar_r=.009, amp=.05, cells=2).solid = around(-w / 2, w / 2, h, -TW, 0, [(m, q) for m, q, el in doors if not el])  # 电梯门画的是关着的，不留洞
mx = (hx0 + hx1) / 2; hmz = (hz0 + hz1) / 2; SX0, SX1 = hx0 + TW, mx - TW / 2; SW, SD = SX1 - SX0, hz1 - hz0 - 2 * TW; lx, lz = XS[HOLE[0] + 1] - XS[HOLE[0]] - CW_, ZS[HOLE[1]] - ZS[HOLE[1] + 1] - CW_
cx_, cz_ = (XS[HOLE[0]] + XS[HOLE[0] + 1]) / 2, (ZS[HOLE[1]] + ZS[HOLE[1] + 1]) / 2; LX = (mx + TW / 2 + hx1 - TW) / 2; LAND = 1.1
def stairs(name, hh):
    """一层一件的双跑梯段：左边一跑上到后墙的半层平台，右边一跑折回来，接住上一层门口的踏板。原点在左前角的本层楼面"""
    w = min(1.15, (SW - .12) / 2); up = hh / 2; k = round(up / .2 - .01); run = (SD - 2 * LAND - .02) / k; L_ = k * run
    A.proto(name, 'stair', 'steel', [[q.xf(t=(.01, 0, -LAND)) for q in flight(w, up, k, run)], [q.xf(rot('y', 180), (SW - .01, up, -LAND - L_)) for q in flight(w, up, k, run)], [q.xf(t=(.01, hh, -.01)) for q in landing(SW - .02, LAND - .01, 0, rail='', posts=0)] + [box(SW / 2 - .3, SW / 2 + .3, hh - .17, hh - .13, -.62, -.50, PLASTIC, 0, {'-y': S(None, 1., BLANK, [0, 0, .6, .12])}, seed=sd(0), hide='+y').detail()]], 1., 'box', 3, mass=380).solid = \
        [(.01 + a, .01 + a + w, y0 + up / k * (i + 1) - .1, y0 + up / k * (i + 1), *((-LAND - run * (i + 1), -LAND - run * i) if not a else (-LAND - L_ + run * i, -LAND - L_ + run * (i + 1)))) for a, y0 in ((0, 0), (SW - .02 - w, up)) for i in range(k)] + [(.01, SW - .01, hh - .13, hh, -LAND, -.01)]  # 一级一个盒子，主角踩着走
for q, hh in (('0', H1), ('', H)):
    shear('core_d' + q, lx, hh, ((SX0 + SW / 2 - cx_, .9, 0), (LX - cx_, 1., 1))); shear('core_x' + q, lx, hh); shear('core_m' + q, SD, hh, out=ROUGH); stairs('stair' + q, hh)
    if abs(lx - lz) > .005: shear('core_z' + q, lz, hh)
A.proto('landing', 'stair', 'steel', landing(SW - .02, LAND - .01, 0, rail='-z', posts=0), 1., 'box', 1, mass=130)
for f in range(n):
    q = '0' if f == 0 else ''; z_ = ('core_z' if abs(lx - lz) > .005 else 'core_x') + q; A.put('core_d' + q, (cx_, F[f], hz1), 0, f); A.put('core_x' + q, (cx_, F[f], hz0), 180, f); A.put(z_, (hx0, F[f], cz_), -90, f); A.put(z_, (hx1, F[f], cz_), 90, f); A.put('core_m' + q, (mx + TW / 2, F[f], hmz), 90, f)
    if f < n - 1: A.put('stair' + q, (SX0, F[f], hz1 - TW), 0, 100 + f); A.put('landing', (SX0 + .01, F[f] + SH_(f) / 2, hz0 + TW + LAND - .01), 0, 100 + f); A.lamps.append(((SX0 + SW / 2, F[f + 1] - .24, hz1 - TW - .56), .5))  # 顶层上面是满铺的屋面，没有梯段
cw_ = min(1.9, SW - .3) / 2; cab = dict(lay=PANEL, bev=0, seed=sd(0)); A.proto('lift', 'prop', 'steel', [box(-cw_, cw_, 0, .08, -1.8, 0, IFLOOR, 0, {'-y': GALV}, seed=sd(6)), box(-cw_, cw_, 2.3, 2.42, -1.8, 0, GALV, 0, {'-y': S(None, .5, BLANK, [0, 0, 1, 1])}), box(-cw_, cw_, .08, 2.3, -1.8, -1.76, **cab, faces={'-z': GALV})] + [box(s_ * cw_, s_ * (cw_ - .04), .08, 2.3, -1.76, 0, **cab, faces={'+x' if s_ > 0 else '-x': GALV}) for s_ in (-1, 1)] + [tube([(-cw_ + .1, .9, -1.7), (cw_ - .1, .9, -1.7)], .02, 5, CAR, sd(2))], .8, 'box', 3, mass=650, bend=10); A.put('lift', (LX, F[0], hz1 - TW - .04), 0, 100)

# ================= 侧墙、背墙、临街屋子的后墙 =================
def yard(name, w, hh, lk): A.proto(name, 'wall', 'concrete', streak(panel(w, hh, .14, ext=BL, seed=sd(5)), lk), 1.2, 'box', 3, rb(w, hh, -.07, 5, 3), bar_r=.007)
gw, gm = D - DP + .14, dict(a=3, b=3, c=2)[T_]; gw /= gm; ru = DP if two else 0.; rm_ = dict(a=3, b=5, c=5)[T_]; rw = (W - ru) / rm_
for q, hh in (('0', H1), ('', H), ('t', H - .5)): yard('gab' + q, gw, hh, [(gw * .3, hh - .1, 2.2, .12, .45)]); yard('rear' + q, rw, hh, [(rw * .62, hh - .1, 2.6, .15, .5), (rw * .2, hh - .1, 1.3, .08, .35)])
for f in range(EXP):
    q = '0' if f == 0 else 't' if f == EXP - 1 else ''  # 上面那圈外皮从楼面下 .5 米开始，最高一层墙矮半米让开
    for s in ('l',) if two else ('l', 'r'):
        for k in range(gm): P('gab' + q, s, (-.14 if s == 'l' else DP) + gw * k, F[f], f, .14)
    for k in range(rm_): P('rear' + q, 'b', ru + rw * k, F[f], f, .14)
FWW = XS[1] - XS[0] - CW_
def fwall(name, hh, on=(), holes=()):
    """临街屋子和后区之间的墙，嵌在后区第一排柱子中间，前脸 z=0。on 挂在墙上的东西，跟着墙一起碎；holes [(中心, 宽)] 门洞高 2.1"""
    w = FWW; k = dict(lay=IWALL, bev=0, seed=CT[1]); c = []; ex = []; x = -w / 2; sk = lambda a, b: box(a, b, 0, .1, 0, .012, PLASTIC, 0, seed=sd(2), hide='-z -y +x -x').detail()
    for m, q in list(holes) + [(w / 2 + 9, 18)]:
        b = min(m - q / 2, w / 2); c.append(box(x, b, 0, hh, -.1, 0, **k).split('y', [.5, hh - .52])); ex.append(sk(x + .01, b - .01)); x = m + q / 2
        if m > w / 2: break
        c.append(box(b, x, 2.1, hh, -.1, 0, **k).split('y', [hh - .52])); ex += [box(a, a + .06, 0, 2.1, -.115, .015, WOOD, 0, seed=sd(4)) for a in (b, x - .06)] + [box(b + .06, x - .06, 2.04, 2.1, -.115, .015, WOOD, 0, seed=sd(4))]
    for q in c: q.split('x', np.arange(-w / 2 + 1.2, w / 2 - .5, 1.4))
    for q in c: bare(q, hh - .52)
    A.proto(name, 'wall', 'wood', c + ex + list(on), .35, 'box', 3, mass=260, cap=IWALL).solid = around(-w / 2, w / 2, hh, -.1, 0, holes)
FW = [('f', (XS[i] + XS[i + 1]) / 2 + W / 2) for i in range(len(XS) - 1)] + ([('r', D / 2 - (ZS[i] + ZS[i + 1]) / 2) for i in range(len(ZS) - 1)] if two else []); fwall('fw0', H1 - ST_); fwall('fw', H - ST_)

# ================= 窗后的假室内：谁租了哪几格 =================
RID = {'a': (2, 8, 4, 9, 7, 5, 13), 'b': (4, 2, 6, 9, 5, 8), 'c': (2, 7, 4, 5, 6, 13)}[T_]
def rooms(cnt, f, wide=1):
    """每格一个房间号；None = 交给着色器随机（多半黑着）。低层亮得多"""
    out = []; p = .78 if f < 3 else .62 if f < LOW else .30
    while len(out) < cnt: k = int(RID[int(R_.integers(len(RID)))]) if R_.random() < p else None; out += [k] * max(1, int(R_.integers(2, 5)) // wide)
    return out[:cnt]
def lit(nm, make, k):
    """带房间号的玻璃，用到才建"""
    h = int(R_.integers(3)); q = f'{nm}r{k}{"abc"[h]}'
    if q not in A.protos: A.proto(q, 'glass', 'glass', glass_body(make((k + .5) / 16)), TG[h], 'none')
    return q
MK = {}; TG = (.12, .2, .45)  # 玻璃有硬有软：近处全碎，远处零零落落剩三分之一，不会一炮把整面楼震光
# ================= 幕墙 =================
def bk_(c): c.back = True; return c
def curtain(tag, m, k, seed, cap=.10, back=GAP, band=0, spand=BLANK, bev=.006, yv=.95):
    """一格幕墙：竖挺、横挺。m 模数，k 几格连成一件。y=0 在楼面下 0.5 米"""
    w = m * k; c = []
    for i in range(k): x = i * m; c += [bk_(box(x - .032, x + .032, 0, H, -back if i == 0 else -.14, .0, PANEL, 0, {'-z': GALV}, seed=seed, hide='+y -y')), box(x - .028, x + .028, 0, H, .0, cap, PANEL, bev, seed=seed, hide='+y -y -z', flat='+y -y')]
    for y in (0, yv): c.append(box(.032, w - .032, y, y + .055, -.12, .022, PANEL, bev * .6, seed=seed, hide='+x -x', flat='+x -x'))
    if band: c.append(box(0, w, -.04, .30, .0, band, PANEL, .012, seed=WH_, hide='-z', flat='+x -x'))
    A.proto('cw' + tag, 'wall', 'steel', c, .5, 'box', 1, mass=26 * k + 12, bend=22); z = -.05
    def gl(nm, y0, y1, lay, s_, tough): A.proto(nm, 'glass', 'glass', glass_body([card([(i * m + .032, y0, z), (i * m + m - .032, y0, z), (i * m + m - .032, y1, z), (i * m + .032, y1, z)], lay, seed=s_) for i in range(k)]), tough, 'none')
    for j in range(3): gl(f'gv{tag}{j}', yv + .055, H, ROOM, .2 + .23 * j, TG[j])
    MK['gv' + tag] = lambda b: [card([(i * m + .032, yv + .055, z), (i * m + m - .032, yv + .055, z), (i * m + m - .032, H, z), (i * m + .032, H, z)], ROOM, seed=.35, em=b) for i in range(k)]; MK[tag] = k
    gl('gs' + tag, .055, yv, spand, .4, .19)
def row(tag, side, u0, m, cnt, f, d=0., skip=()):
    y = F[f] - .5; rm = rooms(cnt, f, MK[tag])
    for i in range(cnt):
        if i in skip: continue
        u = u0 + m * i; P('cw' + tag, side, u, y, f, d); P(f'gv{tag}{int(R_.integers(3))}' if rm[i] is None else lit('gv' + tag, MK['gv' + tag], rm[i]), side, u, y, f, d); P('gs' + tag, side, u, y, f, d)
def post(name, w, z0, z1, lay, seed, h=H): A.proto(name, 'wall', 'steel', [box(-w / 2, w / 2, 0, h, z0, z1, lay, .008, seed=seed, hide='+y -y', flat='+y -y')], .7, 'box', 2, mass=60, bend=18)

# ================= 贴砖墙 =================
def spandrel(name, w, h, lay, seed, d=0., cop=PAINT, stain=.35):
    c = box(0, w, 0, h, -GAP, d, lay, .006, {'-z': IWALL, '+x': lay, '-x': lay, '+y': lay, '-y': lay}, flat='+x -x', seed=seed, o=(0, h, 0)); c.split('x', grid3(0, w, .5)).split('y', [h * .5, h - .3]); drip([c], 0, w, h, .8, stain)
    A.proto(name, 'wall', 'tile', [c, box(0, w, h, h + .035, -GAP, d + .05, cop, .005, flat='+x -x', seed=sd(7))], 1., 'box', 4, rb(w, h, d - .09, 5, 3), bar_r=.007)
def pier(name, w, h, lay, seed, d=0., ch=4, rib=0): A.proto(name, 'wall', 'tile', [box(-w / 2, w / 2, 0, h, -GAP, d, lay, .008, {'-z': IWALL}, seed=seed, o=(-w / 2, h, 0), hide='', flat='+y -y').split('y', [h / 2])] + [box(-rib / 2, rib / 2, 0, h, d, d + rib, lay, .008, seed=seed, hide='-z', flat='+y -y')][:1 if rib else 0], 1.1, 'box', ch, [((x, .03, d - .09), (x, h - .03, d - .09)) for x in (-w / 2 + .1, w / 2 - .1)], bar_r=.008)
def window(name, w, h, mull, rec, seed=sd(5)):
    b, g = sash(w, h, .08, .05, PANEL, seed, .06, False, mull, 0); mv = lambda c: [q.xf(t=(0, 0, -rec)) for q in c]; A.proto(name, 'wall', 'steel', mv(b), .5, 'box', 1, mass=48, bend=24)
    for j in range(3):
        k = [q.copy() for q in g]; [q.seed(.15 + .3 * j) for q in k]; A.proto(f'{name}_g{j}', 'glass', 'glass', glass_body(mv(k)), TG[j], 'none')
    def make(b_):
        k = [q.copy() for q in g]
        for q in k:
            for v in q.f: v.A[:, 10] = b_
        return mv(k)
    MK[name] = make
TEN = {}
def win(name, side, u, y, f, d=0.):
    P(name, side, u, y, f, d); key = (side, f); TEN.setdefault(key, []); L_ = TEN[key]; L_ or L_.extend(rooms(12, f, 2)); k = L_.pop(0); P(f'{name}_g{int(R_.integers(3))}' if k is None else lit(name + '_g', MK[name], k), side, u, y, f, d)

# ================= 大屏 =================
def screen(side, u0, y0, w, h, nx, ny, d, f0, seed):
    """LED 屏：一块块箱体，背后是钢架和线缆。箱体碎了就黑"""
    pw, ph = w / nx, h / ny; g = .006
    for i in range(nx):
        for j in range(ny):
            r = [i / nx, 1 - (j + 1) / ny, (i + 1) / nx, 1 - j / ny]; c = box(g, pw - g, g, ph - g, -.09, 0, PLASTIC, 0, {'+z': S(None, 1., SCREEN, r), '-z': GALV}, seed=sd(2))
            for q in c.f:
                if q.tag == '+z': q.seed = seed
            c.split('x', [pw / 2]).split('y', [ph / 2]); bk = [box(pw * a - .14, pw * a + .14, ph * .5 - .2, ph * .5 + .2, -.14, -.09, PLASTIC, 0, seed=sd(2), hide='+z').detail() for a in (.28, .72)] + [tube([(pw * .28, ph * .5 - .2, -.12), (pw * .4, ph * .2, -.17), (pw * .5, ph * .02, -.13)], .012, 4, RUBBER)]
            A.proto(f'led{i}_{j}', 'sign', 'plastic', [c] + bk, .65, 'box', 4, mass=46, brk='vor', cap=PLASTIC, amp=.02, cells=2); P(f'led{i}_{j}', side, u0 + pw * i, y0 + ph * j, f0 + int(ph * j / H), d)
    rl = 2 * ph
    if 'rib' not in A.protos: A.proto('rib', 'prop', 'steel', [box(-.04, .04, 0, rl, -d + .015, -.10, PAINT, .006, seed=sd(7)), box(-.10, .10, .0, .012, -d + .015, -.10, PAINT, 0, seed=sd(7))] + [box(-pw / 2, pw / 2, y - .025, y + .025, -.18, -.13, GALV, 0) for y in (ph * .12, ph * .88, ph * 1.12, ph * 1.88)] + [tube([(.07, 0, -.2), (.09, rl * .3, -.21), (.06, rl * .7, -.2), (.08, rl, -.21)], .014, 4, RUBBER), tube([(-.08, 0, -.2), (-.07, rl * .5, -.22), (-.09, rl, -.2)], .010, 4, RUBBER)], 1.1, 'box', 1, mass=70, bend=14)
    for i in range(nx + 1):
        for j in range(ny // 2): P('rib', side, u0 + pw * i, y0 + rl * j, f0 + int(rl * j / H), d)
    A.proto('rim_h', 'wall', 'steel', [box(0, 2 * pw, 0, .22, -d + .02, .06, PANEL, .012, {'-z': GALV, '-y': GALV}, seed=DK, flat='+x -x')], .8, 'box', 1, mass=66, bend=12); A.proto('rim_v', 'wall', 'steel', [box(0, .22, 0, rl, -d + .02, .06, PANEL, .012, {'-z': GALV}, seed=DK, flat='+y -y')], .8, 'box', 2, mass=66, bend=12)
    for i in range(nx // 2): P('rim_h', side, u0 + 2 * pw * i, y0 - .22, f0, d); P('rim_h', side, u0 + 2 * pw * i, y0 + h, f0 + int(h / H), d)
    for j in range(ny // 2): P('rim_v', side, u0 - .22, y0 + rl * j, f0 + int(rl * j / H), d); P('rim_v', side, u0 + w, y0 + rl * j, f0 + int(rl * j / H), d)
    c = np.array(SIDE[side][1](u0 + w / 2, y0 + h / 2, d + 3.)); return [round(float(v), 2) for v in c]

# ================= 一层 =================
HS = 2.95; SEE = .965  # 店面玻璃的透过率，其余是反光
def shopfront(name, w, door=.5, seed=sd(5), wood=False, kick=.12, post_=()):
    """落地店面：两侧框、门头横挺、一对自动门、两边固定扇"""
    z = -.10; lay = WOOD if wood else PAINT; q = q_(lay, seed, .005); dw = 1.0; c0 = w * door; fr = [box(0, .06, 0, HS, z - .07, z, **q), box(w - .06, w, 0, HS, z - .07, z, **q), box(.06, w - .06, HS - .08, HS, z - .07, z, **q), box(.06, w - .06, 2.25, 2.34, z - .08, z + .02, **q)]; g = pane(.06, w - .06, 2.34, HS - .08, z - .035, see=SEE)
    nod = door < 0
    for a, b in ((.06, w - .06),) if nod else ((.06, c0 - dw), (c0 + dw, w - .06)):
        if b - a < .3: continue
        m = max(1, round((b - a) / 1.5)); X = np.linspace(a, b, m + 1); fr.append(box(a, b, 0, kick, z - .07, z, **q))
        for x0, x1 in zip(X[:-1], X[1:]): fr.append(box(x1 - .025, x1 + .025, kick, 2.25, z - .07, z, **q)); g += pane(x0 + .03, x1 - .025, kick, 2.25, z - .035, see=SEE)
    for s_ in () if nod else (-1, 1): a, b = sorted((c0 + s_ * .01, c0 + s_ * dw)); fr += [box(a, a + .045, .015, 2.25, z - .13, z - .09, **q), box(b - .045, b, .015, 2.25, z - .13, z - .09, **q), box(a + .045, b - .045, .015, .09, z - .13, z - .09, **q), tube([(c0 + s_ * .09, .95, z - .085), (c0 + s_ * .09, .97, z - .04), (c0 + s_ * .09, 1.35, z - .04), (c0 + s_ * .09, 1.37, z - .085)], .012, 5, CAR, sd(2))]; g += pane(a + .045, b - .045, .09, 2.25, z - .11, see=SEE)
    if not nod: fr += [box(c0 - .16, c0 + .16, 2.36, 2.44, z - .02, z + .06, PLASTIC, .01, seed=sd(2)), box(c0 - dw, c0 + dw, 0, .012, z - .1, z + .85, RUBBER, 0, hide='-y')]
    fc = lambda x0, x1, y0, y1, S_, dz=0.: box(x0, x1, y0, y1, z - .040, z - .034 + dz, PLASTIC, 0, {'+z': S_}, seed=sd(0), hide='-z +x -x +y -y').detail()  # 贴在玻璃里侧：防撞条、海报
    fr += [fc(a + .1, b - .1, 1.02, 1.05, PLASTIC) for a, b in ((.06, w - .06),) for a, b in (((a, b),) if nod else ((a, c0 - dw), (c0 + dw, b))) if b - a > .5] + ([] if nod else [box(c0 + s_ * .08, c0 + s_ * .92, 1.02, 1.05, z - .118, z - .112, PLASTIC, 0, seed=sd(0), hide='-z +x -x +y -y').detail() for s_ in (-1, 1)])
    fr += [fc(x, x + h_ / 2, y, y + h_, S(k, .12)) for k, x, y, h_ in post_]
    A.proto(name, 'wall', 'wood' if wood else 'steel', fr, .5, 'box', 3, mass=130, bend=20); A.proto(name + '_g', 'glass', 'glass', g, .1, 'none')
def shop(name, side, u, y=F[0]): P(name, side, u, y, 0); P(name + '_g', side, u, y, 0)
def shutter(name, w): A.proto(name, 'wall', 'steel', drip([box(.06, w - .06, 0, HS - .3, -.16, -.13, SHUTTER, 0, {'-z': GALV}, seed=sd(2)).split('x', [w / 3, w * .66]).split('y', [.6, 1.7]), box(0, .08, 0, HS, -.2, -.08, GALV, .005), box(w - .08, w, 0, HS, -.2, -.08, GALV, .005), box(0, w, HS - .3, HS, -.32, -.06, PAINT, .015, seed=sd(7)), box(.06, w - .06, 0, .06, -.18, -.11, GALV, .004), box(w * .35, w * .35 + 1.4, 1.2, 1.55, -.13, -.126, PLASTIC, 0, {'+z': S('h_forrent', 0.)}, seed=sd(0))], 0, w, HS - .3, 1.7, .4), .7, 'box', 3, mass=120, bend=16)
def canopy(name, w, d=.85, lay=PANEL, seed=DK, warm=True): A.proto(name, 'slab', 'steel', [box(0, w, 0, .14, -.02, d, lay, .012, {'+y': GALV, '-z': GALV}, flat='+x -x', seed=seed).split('x', [w / 2]), box(0, w, .14, .20, d - .05, d, lay, .006, flat='+x -x', seed=seed)] + [cyl((x, -.012, d * .55), (x, 0, d * .55), .075, 7, PAINT, seed=sd(0)) for x in np.linspace(w * .125, w * .875, 4)] + [cyl((x, -.014, d * .55), (x, -.0121, d * .55), .058, 7, BLANK, em=1.) for x in np.linspace(w * .125, w * .875, 4)], .6, 'box', 3, mass=170, bend=9)
def fascia(face, w, side, u, y, d, em=1., t=.16, seed=sd(5), ratio=8., flick=False, f=0):
    nm = 'fs_' + face + (str(int(w * 10)) if 'fs_' + face in A.protos else ''); A.proto(nm, 'sign', 'plastic', signbox(w, w / ratio, t, face, em, seed=seed, flick=flick), .5, mass=26 + 9 * w); P(nm, side, u, y, f, d + t / 2)
def sode(faces, side, u, y0, d=.16, w=1.1, f=1):
    """袖看板一串，外加挂它的钢架"""
    y = y0
    if 'sode_pole' not in A.protos: A.proto('sode_pole', 'prop', 'steel', [box(-.045, .045, 0, 3.9, .06, .15, GALV, .006)] + [box(-.035, .035, yy, yy + .07, 0, .06, GALV, 0) for yy in (.25, 1.9, 3.5)] + [tube([(.06, 0, .1), (.06, 3.9, .1)], .012, 5, PLASTIC, sd(1))], .8, 'box', 2, mass=52, bend=16)
    for k in faces:
        h = w * 4 if k[0] == 'v' else w; nm = 'so_' + k
        if nm not in A.protos: A.proto(nm, 'sign', 'plastic', signbox(w, h, .28, k, 1., seed=sd(5), ax='x', flick=R_.random() < .15), .55, chunks=4 if h > 2 else 2, mass=40 * h)
        P(nm, side, u, y + h / 2, f + int((y - F[1]) / H), d + .05 + w / 2); y += h + .06
    yy = y0 - .1
    while yy < y - 1.: P('sode_pole', side, u, yy, f + int((yy - F[1]) / H), 0.); yy += 3.92
def banner(face, w, h, side, u, y, d, f, em=.32, mat='fabric'):
    """墙面大幅广告：布面绷在框上，上下有射灯"""
    c = [box(0, w, 0, h, -.05, 0, FABRIC, 0, {'+z': S(face, em)}, seed=sd(0)).split('x', [w / 2]).split('y', [h / 3, h * 2 / 3])] + [box(-.05, w + .05, y_, y_ + .07, -.09, .02, GALV, .006) for y_ in (-.07, h)] + [box(x, x + .07, 0, h, -.09, .02, GALV, .006, flat='+y -y') for x in (-.07, w)] + [k for x in np.linspace(w * .2, w * .8, 2) for k in (tube([(x, h + .05, -.05), (x, h + .25, .2), (x, h + .2, .75)], .018, 5, PAINT, sd(5)), box(x - .13, x + .13, h + .08, h + .2, .66, .84, PAINT, .01, {'-y': S(None, 1., BLANK, [0, 0, .2, .1])}, seed=sd(5)).detail())]
    A.proto('ban_' + face, 'sign', mat, c, .3, 'box', 6, mass=70, brk='vor', cap=FABRIC, amp=.02); P('ban_' + face, side, u, y, f, d)

# ================= 室内 =================
def slim(cs, d_, drop):
    """小零件丢掉平时看不见的面：对角线小于 d_ 的盒子去掉 drop 里的朝向"""
    for c in cs:
        if isinstance(c, list): slim(c, d_, drop); continue
        P = c.pts()
        if float(np.linalg.norm(np.ptp(P, axis=0))) < d_: c.f = [f for f in c.f if not any(f.A[0, 3:6] @ DIRS[k] > .9 for k in drop)] or c.f
    return cs
def ceilp(name, w, d): A.proto(name, 'prop', 'concrete', [q.xf(t=(w / 2, 0, -d / 2)) for q in ceiling(w - .02, d, ((-w * .25, .1), (w * .25, .1)), seed=sd(0))], .34, 'box', 2, mass=95)
CE = DP - GAP - .02; ceilp('ceil', BAY, CE)
if two: ceilp('ceil_c', CE, CE)
furniture(A, ('f_shelf', 'f_counter', 'f_sofa')); slim(A.protos['f_counter'].comps, .5, ('-y',)); slim(A.protos['f_shelf'].comps, .5, ('-y', '-z'))
def seat(x, z, a, s=sd({'a': 2, 'b': 4, 'c': 7}[T_])): R = rot('y', a); return [k.xf(R, (x, 0, z)) for k in [box(-.2, .2, .42, .46, -.2, .2, FABRIC, 0, seed=s), box(-.19, .19, .50, .86, -.215, -.18, FABRIC, 0, seed=s)] + [box(u * .18 - .012, u * .18 + .012, 0, .86 if b < 0 else .42, b * .18 - .014, b * .18 + .014, PAINT, 0, seed=sd(5), hide='+y -y') for u in (-1, 1) for b in (-1, 1)]]
G_ = [[box(-.6, .6, .69, .72, -.375, .375, WOOD, .006, seed=sd(4)), cyl((0, .02, 0), (0, .69, 0), .035, 6, PAINT, seed=sd(5)), box(-.24, .24, 0, .02, -.24, .24, PAINT, 0, seed=sd(5), hide='-y'), box(-.42, -.36, .72, .84, .06, .12, PLASTIC, 0, seed=sd(2), hide='-y'), box(.30, .52, .72, .73, -.2, .1, PLASTIC, 0, seed=sd(0), hide='-y')], seat(-.3, .62, 180), seat(.3, .62, 172), seat(-.32, -.62, 6), seat(.3, -.60, 0)]
slim(G_, .9, ('-y',)); A.proto('f_table', 'prop', 'wood', G_, .5, 'box', 2, mass=34, groups=[G_[:3], G_[3:]])
r_ = np.random.default_rng(17)
A.proto('gondola', 'prop', 'steel', slim(gondola(r_, 2.0), .4, ('-y',)), .5, 'box', 3, mass=120, bend=16); A.proto('cooler', 'prop', 'steel', slim(slim(coolers(r_, 3), .4, ('-y', '-z')), .12, ('+x', '-x')), .7, 'box', 2, mass=260, bend=12)
def rack(L_=1.5):
    """衣架"""
    c = [tube([(x, 0, -.24), (x, 0, .24)], .014, 5, CAR, sd(2)) for x in (-L_ / 2, L_ / 2)] + [tube([(-L_ / 2, 0, 0), (-L_ / 2, 1.45, 0), (L_ / 2, 1.45, 0), (L_ / 2, 0, 0)], .014, 5, CAR, sd(2))]; x = -L_ / 2 + .08
    while x < L_ / 2 - .08:
        s_ = sd(int(r_.choice([1, 2, 3, 4, 5, 6, 7]))); h = r_.uniform(.55, .95); k = int(r_.integers(2, 4)); w = r_.uniform(.36, .46)
        for i in range(k):
            if x < L_ / 2 - .08: c.append(prism([(-w / 2, 1.33), (-w * .55, 1.36 - h), (w * .55, 1.36 - h), (w / 2, 1.33)][::-1], 'x', x, x + .035, FABRIC, s_)); c[-1].f = [f for f in c[-1].f if abs(f.A[0, 4]) < .8]; x += .052
        x += .04
    return c
RK = rack(); [q.detail() for q in RK]; A.proto('rack', 'prop', 'fabric', RK, .3, 'box', 1, mass=30, bend=18)
def display():
    c = [box(-.7, .7, .0, .72, -.4, .4, WOOD, .01, seed=sd(6)), box(-.76, .76, .72, .77, -.46, .46, WOOD, .008, seed=sd(0))]
    for i in range(4):
        for j in range(2):
            s_ = sd(int(r_.choice([1, 2, 3, 4, 6, 7]))); y = .77
            for _ in range(int(r_.integers(2, 5))): c.append(box(-.62 + i * .33, -.62 + i * .33 + .26, y, y + .035, -.36 + j * .38, -.36 + j * .38 + .30, FABRIC, 0, seed=s_, hide='-y')); y += .036
    return c
A.proto('display', 'prop', 'wood', slim(display(), .6, ('-y',)), .4, 'box', 2, mass=60)
def cluster():
    """四张办公桌一组，屏幕、椅子、抽屉"""
    c = []
    for sx in (-.62, .62):
        for sz in (-1, 1):
            R = rot('y', 0 if sz > 0 else 180); g = [box(-.6, .6, .69, .72, .02, .72, PANEL, 0, seed=sd(6)), box(.28, .58, .04, .68, .10, .68, PAINT, 0, seed=sd(7), hide='+y'), box(-.27, .27, .84, 1.18, .16, .185, PLASTIC, 0, {'+z': S(None, .16, SIGN, sub('p_timetable', .1, .1, .5, .4).rect)}, seed=sd(2)), box(-.03, .03, .72, .86, .14, .165, PLASTIC, 0, seed=sd(2)), box(-.2, .2, .72, .735, .36, .50, PLASTIC, 0, seed=sd(2)), box(.32, .52, .72, .72 + r_.uniform(.03, .22), .2, .46, PLASTIC, 0, seed=sd(int(r_.choice([0, 7, 4])))), box(-.22, .22, .42, .48, .92, 1.34, FABRIC, 0, seed=sd(5)), box(-.2, .2, .52, 1.0, 1.30, 1.36, FABRIC, 0, seed=sd(5)), cyl((0, .1, 1.12), (0, .42, 1.12), .03, 6, PLASTIC, seed=sd(2)), box(-.26, .26, .03, .08, 1.09, 1.15, PLASTIC, 0, seed=sd(2)), box(-.03, .03, .03, .08, .86, 1.38, PLASTIC, 0, seed=sd(2))]; c.append([k.xf(R, (sx, 0, 0)) for k in g])
    c.append([box(-1.22, 1.22, .72, 1.06, -.012, .012, FABRIC, 0, seed=sd(7))]); return c
cl = slim(slim(cluster(), .9, ('-y',)), .3, ('-z',)); A.proto('cluster', 'prop', 'wood', cl, .5, 'box', 2, mass=160, groups=[cl[:2] + cl[4:], cl[2:4]])
def partition(name, L_, door=True, seed=sd(1), hh=2.5):
    x = L_ * .62; c = [box(0, x - .45, 0, hh, -.05, .05, IWALL, 0, seed=seed).split('x', [L_ * .3]).split('y', [.4, 2.]), box(x + .45, L_, 0, hh, -.05, .05, IWALL, 0, seed=seed).split('y', [.4, 2.]), box(x - .45, x + .45, 2.1, hh, -.05, .05, IWALL, 0, seed=seed)] + [box(a, a + .07, 0, 2.1, -.065, .065, WOOD, 0, seed=sd(4)) for a in (x - .45, x + .38)] + [box(x - .45, x + .45, 2.1, 2.17, -.065, .065, WOOD, 0, seed=sd(4))] if door else [box(0, L_, 0, hh, -.05, .05, IWALL, 0, seed=seed).split('x', [L_ / 3, L_ * .66]).split('y', [.4, 2.])]
    A.proto(name, 'wall', 'wood', c, .35, 'box', 3, mass=170, cap=IWALL).solid = around(0, L_, hh, -.05, .05, [(x, .9)] if door else ())
PL_ = DP - GAP - CW_ - .75; partition('part', PL_ + .35); partition('part_s', PL_ + .35, False, sd(3)); A.proto('part_w', 'wall', 'wood', [box(0, PL_ + .35, 0, 2.7, -.05, .05, IWALL, 0, {'+z': WOOD, '-z': WOOD}, seed=sd(4)).split('x', [1.4, 2.8]).split('y', [.95, 2.])], .35, 'box', 4, mass=190, cap=WOOD)
drs = [box(-.5, .5, 0, 2.15, 0, .05, PAINT, 0, seed=sd(7)), box(-.58, -.5, 0, 2.23, 0, .08, PAINT, 0, seed=sd(5)), box(.5, .58, 0, 2.23, 0, .08, PAINT, 0, seed=sd(5)), box(-.5, .5, 2.15, 2.23, 0, .08, PAINT, 0, seed=sd(5)), box(.30, .42, 1.0, 1.03, .05, .09, CAR, 0, seed=sd(2), hide='-z'), box(-.22, .22, 2.32, 2.5, 0, .06, PLASTIC, 0, {'+z': S(None, 1., BLANK, [0, 0, .4, .2])}, seed=sd(6))]
A.proto('door', 'prop', 'steel', drs, .5, 'box', 1, mass=48, bend=24)
evd = [box(-1.15, 1.15, 0, 2.5, 0, .05, KERB, .008, seed=sd(6))] + [k for s_ in (-1, 1) for k in (box(s_ * .58 - .46, s_ * .58 - .005, 0, 2.1, .05, .065, CAR, .004, seed=sd(2)), box(s_ * .58 + .005, s_ * .58 + .46, 0, 2.1, .05, .065, CAR, .004, seed=sd(2)), box(s_ * .58 - .5, s_ * .58 + .5, 2.12, 2.2, .05, .09, CAR, .004, seed=sd(3)), box(s_ * .58 - .12, s_ * .58 + .12, 2.27, 2.37, .05, .07, PLASTIC, 0, {'+z': S(None, .8, BLANK, [0, 0, .2, .1])}, seed=sd(2)))] + [box(-.04, .04, 1., 1.2, .05, .065, GALV, .003)]
A.proto('evd', 'prop', 'steel', evd, .7, 'box', 3, mass=220, brk='vor', cap=BROKEN)
A.proto('case', 'prop', 'wood', [box(-.9, .9, 0, .5, -.25, .25, WOOD, .008, seed=sd(6)), box(-.86, .86, .5, .515, -.22, .22, FABRIC, 0, seed=sd(4))] + [k for x, c_ in ((-.55, 2), (0, 6), (.55, 3)) for k in (box(x - .17, x + .17, .515, .515 + .28, -.09, .09, CAR, .03, seed=sd(int(c_) if c_ != 6 else 5)), tube([(x - .09, .79, 0), (x - .07, .93, 0), (x + .07, .93, 0), (x + .09, .79, 0)], .008, 4, RUBBER))], .4, 'box', 3, mass=45)

def folded(x0, x1, y, z0, z1):
    c = []; x = x0
    while x < x1 - .24: n_ = int(r_.integers(2, 5)); c.append(box(x, x + .24, y, y + .04 * n_, z0, z1, FABRIC, 0, seed=sd(int(r_.choice([1, 2, 3, 4, 5, 6, 7]))), hide='-y -z')); x += .29
    return c
def bottles(x0, x1, y, z0):
    c = []; x = x0
    while x < x1: h = r_.uniform(.2, .32); r = r_.uniform(.034, .045); c.append(prism([(x + r * math.cos(t), z0 + r * math.sin(t)) for t in np.arange(5) * 1.2566], 'y', y, y + h, CAR, sd(int(r_.choice([1, 5, 6, 3, 7]))))); x += r_.uniform(.10, .17)
    return c
bwW = BAY - .5; hw = bwW / 2
BW_ = {'吧': ('bw_w', [box(-hw, hw, 0, 2.75, 0, .05, WOOD, 0, seed=sd(4)).split('x', [-hw / 3, hw / 3]).split('y', [1., 2.]), box(-hw, hw, 1.42, 1.45, .05, .28, WOOD, 0, seed=sd(7)), box(-hw, hw, 1.85, 1.88, .05, .28, WOOD, 0, seed=sd(7))] + bottles(-hw + .1, hw - .1, 1.45, .16) + bottles(-hw + .1, hw - .1, 1.88, .16) + [card([(x, 2.2, .055), (x + .22, 2.2, .055), (x + .22, 2.64, .055), (x, 2.64, .055)], S('p_izakaya', .12)) for x in np.arange(-hw + .3, hw - .4, .62)]),
      '桌': ('bw_b', [box(-hw, hw, 0, 2.75, 0, .06, BRICK, 0, seed=sd(5)).split('x', [-hw / 3, hw / 3]).split('y', [1., 2.]), box(-hw, hw, 0, .95, .06, .09, WOOD, 0, seed=sd(7)).split('x', [0]), card([(-.9, 1.25, .075), (-.25, 1.25, .075), (-.25, 2.45, .075), (-.9, 2.45, .075)], S('p_menu', .14)), card([(.5, 1.35, .075), (1.05, 1.35, .075), (1.05, 2.4, .075), (.5, 2.4, .075)], S('p_travel', .14))]),
      '衣': ('bw_s', [box(-hw, hw, 0, 2.6, 0, .03, WOOD, 0, seed=sd(6)).split('x', [0]).split('y', [1.3])] + [box(-hw, hw, y, y + .03, .03, .38, WOOD, 0, seed=sd(6)) for y in (.1, .52, .94, 1.36, 1.78, 2.2)] + [box(x - .015, x + .015, .1, 2.23, .03, .38, WOOD, 0, seed=sd(6)) for x in np.linspace(-hw, hw, 5)] + [k for y in (.13, .55, .97, 1.39, 1.81) for a, b in zip(np.linspace(-hw, hw, 5)[:-1], np.linspace(-hw, hw, 5)[1:]) for k in folded(a + .06, b - .04, y, .06, .34)][::2] + [box(-hw, hw, 2.42, 2.46, .03, .30, PAINT, 0, {'-y': S(None, .7, BLANK, [0, 0, 1, .2])}, seed=sd(0))])}
BW_['店'] = ('bw_c', [box(-hw, hw, 0, 2.8, 0, .04, PANEL, 0, seed=sd(0)).split('x', [-hw / 3, hw / 3]).split('y', [1.4])] + [box(-hw, hw, y, y + h_, .04, .046, PLASTIC, 0, seed=sd(c_)) for y, h_, c_ in ((2.42, .07, 6), (2.50, .07, 0), (2.58, .07, 3))] + [card([(x, 1.2, .045), (x + .4, 1.2, .045), (x + .4, 2.0, .045), (x, 2.0, .045)], S(q, .2)) for x, q in ((-hw + .08, 'p_job'), (hw - .5, 'p_recycle'))]); BW_['橱'] = BW_['衣']; BW_['沙'] = BW_['桌']
for k in dict.fromkeys(v[0] for v in BW_.values()): c_ = next(v[1] for v in BW_.values() if v[0] == k); A.proto(k, 'prop', 'wood', slim(c_, .4, ('-y',)), .5, 'box', 4, mass=190)
LM = {'吧': 1.3, '桌': 1.3, '店': 1.7, '衣': 1.6, '橱': 1.5, '厅': 1.2, '沙': 1.1, '仓': .5, '办公': 1.2, '空': .5}
def deck(f, use):
    """一层的吊顶、家具。use 每一间给一种用途"""
    yc = F[f + 1] - ST_ - bm - .05; B = [(s, u, BAY) for s, u in RUN] + ([('f', W - DP, DP - GAP)] if two else [])
    for (s, u, w), k in zip(B, use):
        P('ceil' if w == BAY else 'ceil_c', s, u, yc, IN(f), -GAP)
        for a in (.25, .75): t = SIDE[s][1](u + w * a, yc - .07, -GAP - CE / 2 + .1); A.lamps.append((t, LM[k] * (1. if f == 0 else .62)))
        X = lambda p, a, d, yaw=0: P(p, s, u + a, F[f], IN(f), d, yaw)
        m = w / 2
        if k == '办公': X('cluster', m, -2.9, 90); R_.random() < .3 and X('f_shelf', m + (1.4 if w == BAY else .4), -DP + .22)
        elif k == '桌': X('f_table', *((m - 1., -1.9) if BAY > 4.5 else (m - .9, -2.25))); X('f_table', m + .9, -3.2, 90)
        elif k == '吧': X('f_counter', m, -3.7); X('f_table', m - .82, -1.75, 90)
        elif k == '衣': X('rack', m - 1.1, -1.8); X('rack', m + .9, -1.9, 12); X('display', m, -3.5)
        elif k == '店': X('gondola', m - .95, -2.8, 90); X('gondola', m + .85, -2.8, 90); T_ == 'a' and (X('cooler', m, -DP + .68) if u > BAY * 1.5 else X('f_shelf', m, -DP + .24))
        elif k == '橱': X('case', m - .7, -.95, 5); X('rack', m + .9, -2.6); X('display', m - .6, -3.0)
        elif k == '厅': X('evd', m, -DP + .0); X('f_sofa', m - 1.2, -2.6, 90)
        elif k == '沙': X('f_sofa', m - .6, -3.9); X('f_table', m, -2.2, 90)
        elif k == '仓': X('f_shelf', m + .3, -3.8)
        if f == 0 and k in BW_ or f in (1, 2) and k in ('吧', '衣'): X(BW_[k][0], m, -DP)
        elif k != '厅' and f and R_.random() < .5:
            v = m - 1.2 + .3 * R_.random(); X('door', v, -DP) if w == BAY else P('part', 'r', DP, F[f], IN(f), CD - CW_ / 2 - .02, 90)  # 转角那间背后没有墙，门不能凭空立着：换成带门洞的隔墙
st_ = [box(x, x + w_, y, y + h_, z, z + .38, FABRIC, 0, seed=sd(c_), hide='-y') for x, y, z, w_, h_, c_ in ((-.8, 0, -.2, .5, .34, 4), (-.26, 0, -.25, .55, .4, 6), (-.72, .34, -.2, .46, .3, 4), (.42, 0, -.1, .4, .3, 0), (-.2, .4, -.18, .42, .3, 7))] + [box(.9, 1.35, 0, 1.05, -.25, .3, PAINT, 0, seed=sd(7), hide='-y')]
A.proto('stack', 'prop', 'wood', st_, .3, 'box', 3, mass=42, brk='g', groups=[[q] for q in st_[::2]] + [st_[1::2]])
def udesk():
    """靠窗一张桌：屏幕背对街、键盘、文件、转椅、桌下柜"""
    return [box(-.7, .7, .69, .72, -.34, .34, WOOD, 0, seed=sd(6)), box(.30, .66, .03, .68, -.30, .28, PAINT, 0, seed=sd(7), hide='+y'), box(-.68, -.65, 0, .69, -.32, .32, PAINT, 0, seed=sd(7)), box(-.38, .20, .86, 1.20, .12, .145, PLASTIC, 0, {'-z': S(None, .16, SIGN, sub('p_timetable', .1, .1, .5, .4).rect)}, seed=sd(2)), box(-.12, -.06, .72, .90, .15, .17, PLASTIC, 0, seed=sd(2)), box(-.32, .14, .72, .735, -.22, -.08, PLASTIC, 0, seed=sd(2)), box(.36, .60, .72, .86, -.05, .26, PLASTIC, 0, seed=sd(0)), box(.30, .52, .72, .78, -.30, -.10, PLASTIC, 0, seed=sd(4)),
            [box(-.32, .14, .42, .48, -.92, -.48, FABRIC, 0, seed=sd(5)), box(-.30, .12, .54, 1.02, -.96, -.90, FABRIC, 0, seed=sd(5)), cyl((-.09, .09, -.70), (-.09, .42, -.70), .028, 6, PLASTIC, seed=sd(2)), box(-.36, .18, .03, .07, -.73, -.67, PLASTIC, 0, seed=sd(2)), box(-.12, -.06, .03, .07, -.97, -.43, PLASTIC, 0, seed=sd(2))]]
UD_ = slim(udesk(), .7, ('-y',)); A.proto('desk_u', 'prop', 'wood', UD_, .4, 'box', 2, mass=38, brk='g', groups=[UD_[:-1], UD_[-1]])
def ucab():
    """一排铁皮柜，上面堆着纸箱和文件夹"""
    c = [k for i in range(4) for k in (box(-.9 + i * .45, -.45 + i * .45, 0, 1.05 if i < 2 else 1.75, -.40, 0, PAINT, 0, seed=sd(7 if i % 3 else 0), hide='-y -z'), card([(-.86 + i * .45, .50, .002), (-.49 + i * .45, .50, .002), (-.49 + i * .45, .52, .002), (-.86 + i * .45, .52, .002)], PLASTIC, seed=sd(2)), box(-.62 + i * .45, -.56 + i * .45, .60, .68, 0, .015, CAR, 0, seed=sd(2), hide='-z +x -x -y'))]
    x = -.86
    while x < -.1: h = r_.uniform(.22, .31); w = r_.uniform(.10, .24); c.append(box(x, x + w, 1.05, 1.05 + h, -.32, -.06, PLASTIC, 0, seed=sd(int(r_.choice([0, 2, 3, 5, 6]))), hide='-y -z')); x += w + (.004 if r_.random() < .7 else .12)
    return c + [box(.08, .44, 1.75, 2.02, -.36, -.04, FABRIC, 0, seed=sd(4), hide='-y'), box(.50, .84, 1.75, 1.96, -.34, -.05, FABRIC, 0, seed=sd(6), hide='-y')]
A.proto('cab_u', 'prop', 'steel', ucab(), .4, 'box', 2, mass=95, bend=10)
def upper():
    """LOW 层往上是没租出去的空屋：只有柱、板、后墙和灯，每层一道隔墙、靠窗一件杂物。平时被外皮挡住，省构件、省塌落时的三角形。用自己的随机数，不碰 R_"""
    r = np.random.default_rng(ord(T_) * 13); W_ = [q for q in RUN if q[1] > 0 and q != ('r', DP)]
    for f in range(LOW, n):
        for s, u in RUN + [('f', W - DP)] * two: q = (u + BAY / 2, F[f + 1] - ST_ - .40); P('lampb', s, *q, 100 + f, -GAP - CE / 2); A.lamps.append((SIDE[s][1](q[0], q[1] - .06, -GAP - CE / 2), .75))
        k = str(r.choice(['stack', 'desk_u', 'stack', 'cab_u'])); s, u = RUN[int(r.integers(len(RUN)))]; P(k, s, u + BAY / 2 + r.uniform(-.5, .5), F[f], 100 + f, -.66 if k == 'desk_u' else -1.3, float(r.integers(-6, 7))); parts(f, [W_[int(r.integers(len(W_)))]])
def parts(f, L_):
    for i, (s, u) in enumerate(L_):
        k = 'part_w' if f == 0 else 'part' if (i + f) % 2 else 'part_s'; P(k, s, u, F[f], IN(f), CD - CW_ / 2 - .02, 90)

# ================= 屋顶 =================
Y = F[n]
def acbox(): return [box(-1.3, 1.3, .3, 1.75, -.8, .8, PANEL, .02, seed=sd(6)).split('y', [1.])] + [box(-1.2, 1.2, .45 + i * .15, .53 + i * .15, .8, .815, PANEL, 0, seed=sd(1), hide='-z') for i in range(7)] + [k for x in (-.65, .65) for k in (lathe([(.52, 0), (.52, .12), (.46, .13), (.44, .02), (0, .02)], (x, 1.75, 0), n=8, lay=PAINT, seed=sd(7)),)] + [box(x - .06, x + .06, 0, .3, -.8, .8, GALV, 0) for x in (-1.1, 1.1)]
def louver(L_=3.2, hh=2.5): return [box(x - .05, x + .05, 0, hh, -.05, .05, GALV, 0) for x in (0, L_ / 2, L_)] + [box(-.02, L_ + .02, .25 + i * .37, .53 + i * .37, .05, .075, PANEL, 0, seed=sd(7)) for i in range(6)]
def roof(w_, z_, ls):
    A.proto('acbox', 'prop', 'steel', acbox(), .6, 'box', 3, mass=420, bend=14); A.proto('louver', 'prop', 'steel', louver(), .6, 'box', 3, mass=130, bend=18)
    hk = dict(lay=PLASTER, bev=.015, seed=sd(6)); hb = lambda L_: [box(-L_ / 2, L_ / 2, 0, 3.42, -.15, 0, **hk, faces={'-z': ROUGH}, flat='+x -x +y').split('y', [.6, 2.6]).split('x', [0])]
    A.proto('hut_x', 'wall', 'concrete', hb(6.4), 1.2, 'box', 4, [tuple(np.array(e) - (3.2, 0, 0) for e in q) for q in rb(6.4, 3.42, -.075, 5, 3)], bar_r=.007); A.proto('hut_s', 'wall', 'concrete', hb(4.5), 1.2, 'box', 3, [tuple(np.array(e) - (2.25, 0, 0) for e in q) for q in rb(4.5, 3.42, -.075, 4, 3)], bar_r=.007); slab('slab_h', 6.4, 4.8, ROOF, seed=sd(6), ed=PLASTER, chunks=5)
    A.put('hut_x', (w_, Y, z_ + 2.4), 0, n); A.put('hut_x', (w_, Y, z_ - 2.4), 180, n); A.put('hut_s', (w_ - 3.2, Y, z_), -90, n); A.put('hut_s', (w_ + 3.2, Y, z_), 90, n); A.put('slab_h', (w_ - 3.2, Y + 3.6, z_ + 2.4), 0, n); A.put('door', (w_ + 1.6, Y, z_ + 2.4), 0, n)
    for x, z in ls: A.put('acbox', (x, Y, z), 0, n)
    A.proto('mast', 'prop', 'steel', [tube([(0, 0, 0), (0, 7.5, 0)], .05, 6, PAINT, sd(3)), lathe([(.05, 7.5), (.09, 7.52), (.09, 7.68), (0, 7.74)], n=8, lay=BLANK, seed=.3, em=0.)] + [tube([(0, 5, 0), (d[0], 0, d[1])], .008, 3, GALV, ends=False) for d in ((1.6, 1), (-1.6, 1), (0, -1.8))], .8, 'box', 2, mass=60, bend=14); A.put('mast', (w_ - 1.4, Y + 3.6, z_), 0, n)

LT = lambda s, u, y, d, col, k, rg: A.lights.append(dict(pos=[round(float(v), 2) for v in SIDE[s][1](u, y, d)], color=col, intensity=k, range=rg)); A.lights = []
A.proto('blind', 'wall', 'concrete', [q for q in streak(panel(DP - GAP - .02, H, .2, ext=BL, seed=sd(5)), [(3.4, 3.1, 2.6, .14, .5)])], 1.2, 'box', 3, rb(DP - GAP, H, -.1, 6, 5), bar_r=.006)
A.proto('blind0', 'wall', 'concrete', panel(DP - GAP - .02, H1, .2, ext=BL, seed=sd(5)), 1.2, 'box', 3, rb(DP - GAP, H1, -.1, 6, 5), bar_r=.006)
def lintel(name, w, lay=PANEL, seed=DK): A.proto(name, 'wall', 'steel', [box(0, w, 0, .36, -GAP, -.02, lay, .004, {'-z': GALV, '+y': GALV, '-y': GALV}, flat='+x -x', seed=seed)], .7, 'box', 2, mass=70, bend=12)
def ends(sides, to):
    """临街那一进深两头的山墙"""
    for f in range(0, to):
        for s in sides: P('blind0' if f == 0 else 'blind', s, D - DP if s == 'l' else GAP + .01, F[f], f, .2)

exec(compile(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), NAME + '.py')).read(), NAME + '.py', 'exec'))
if os.environ.get('COUNT'): print(len(A.pieces), len(A.protos))

# ================= 后区的房间 =================
def mtab():
    """会议桌带六把椅子"""
    ch = lambda x, a: [k.xf(rot('y', a), (x, 0, .95 if a else -.95)) for k in (box(-.22, .22, .42, .47, -.21, .21, FABRIC, 0, seed=sd(5)), box(-.20, .20, .53, .94, -.24, -.19, FABRIC, 0, seed=sd(5)), box(-.03, .03, .03, .42, -.03, .03, PLASTIC, 0, seed=sd(2), hide='+y -y'), box(-.21, .21, .0, .03, -.21, .21, PLASTIC, 0, seed=sd(2), hide='-y'))]
    t = [box(-1.2, 1.2, .70, .74, -.55, .55, WOOD, .006, seed=sd(4))] + [box(x - .03, x + .03, 0, .70, -.42, .42, PAINT, 0, seed=sd(5), hide='+y -y') for x in (-.9, .9)] + [box(x, x + .3, .74, .75, z, z + .21, PLASTIC, 0, seed=sd(s_), hide='-y') for x, z, s_ in ((-.9, .22, 2), (-.12, -.45, 0), (.55, .24, 0), (.6, -.44, 2))] + [box(-.05, .13, .74, .80, .05, .18, PLASTIC, 0, seed=sd(2), hide='-y')]
    return [t, [ch(x, 0) for x in (-.76, .02, .78)], [ch(x, 180) for x in (-.8, 0, .74)]]
def wcs():
    """厕所：两个隔间加一段洗手台，背靠墙（z=0），朝 +Z"""
    P_ = dict(lay=PANEL, bev=0, seed=sd(6)); o = lambda c, x: [k.xf(t=(x - 1.7, 0, 0)) for k in c]
    st = lambda op: [box(0, .03, .1, 2., .02, 1.35, **P_), box(.03, .18, .1, 2., 1.32, 1.35, **P_), box(.80, .95, .1, 2., 1.32, 1.35, **P_), box(-.31, .31, .12, 1.96, -.012, .012, **dict(P_, seed=sd(1))).xf(rot('y', op), (.49 - .31 * (1 - math.cos(math.radians(op))), 0, 1.335 - .31 * math.sin(math.radians(op)))),
        box(.30, .68, .38, .80, .02, .20, PLASTIC, 0, seed=sd(0)), lathe([(.12, 0), (.13, .2), (.20, .38), (.20, .42), (.0, .425)], (.49, 0, .42), n=8, lay=PLASTIC, seed=sd(0)), box(.33, .65, .43, .80, .20, .24, PLASTIC, 0, seed=sd(0))]
    ba = [box(0, 1.45, .74, .84, .0, .52, PANEL, 0, seed=sd(0)), box(.04, 1.41, .30, .74, .0, .44, PAINT, 0, seed=sd(7), hide='+y'), box(.05, 1.40, 1.05, 1.9, .0, .02, CAR, 0, seed=sd(0), hide='-z')] + [k for x in (.38, 1.07) for k in (box(x - .2, x + .2, .84, .846, .12, .44, PLASTIC, 0, seed=sd(1), hide='-y'), box(x - .015, x + .015, .84, 1.0, .06, .18, CAR, 0, seed=sd(2), hide='-y'))]
    return [o(st(0), 0), o(st(38), .95), o([box(0, .03, .1, 2., .02, 1.35, **P_)], 1.9) + o(ba, 1.95)]
MT_, WC_ = mtab(), wcs(); A.proto('mtab', 'prop', 'wood', MT_, .5, 'box', 3, mass=120, brk='g', groups=MT_); A.proto('wcs', 'prop', 'wood', WC_, .5, 'box', 3, mass=200, brk='g', groups=WC_)
HB = 2.46; cw_b, cd_b = TX[1] - TX[0] - .02, TZ[0] - TZ[1] - .02; A.proto('ceil_b', 'prop', 'concrete', ceiling(cw_b, cd_b, ((0, 0),), seed=sd(0)), .34, 'box', 2, mass=95)
A.proto('lampb', 'prop', 'steel', [box(-.62, .62, 0, .05, -.05, .05, PAINT, 0, {'-y': S(None, 1., BLANK, [0, 0, 1.2, .1])}, seed=sd(0))] + [box(x - .006, x + .006, .05, .40, -.006, .006, GALV, 0, hide='+y -y') for x in (-.45, .45)], .3, 'box', 1, mass=4, bend=20)  # 没吊顶的屋子：板底挂一根日光灯
LXP, LZP = XS[1] - XS[0] - CW_, ZS[0] - ZS[1] - CW_; partition('bp_s', LXP, False, CT[1], HB); partition('bp_d', LXP, True, CT[1], HB); ZP = '' if abs(LXP - LZP) < .005 else 'z'
if ZP: partition('bp_sz', LZP, False, CT[1], HB); partition('bp_dz', LZP, True, CT[1], HB)
# 每层的用途：先前排从左到右，再下一排，跳过井筒那格。办公 会议 机房 仓库 厕所 卖场 空着 走廊
PLAN = dict(a=('会廊办办办仓厕机', '办廊会办会仓厕办', '仓廊空仓仓空厕机', '仓廊仓仓机仓厕仓'), b=('办办廊会办办仓仓办会仓厕机办', '会办廊办办仓办办仓办机厕仓会', '仓仓廊空仓空仓仓空仓机厕仓仓', '仓仓廊空仓空仓仓空仓机厕仓仓'), c=('办会办办仓厕廊机办', '仓空办仓仓厕廊仓空', '', '仓仓仓仓仓厕廊机仓'))[T_]
def plan(f): return PLAN[3] if f == 0 else ('卖卖卖卖仓厕廊仓仓' if f < 6 else PLAN[f % 2]) if T_ == 'c' else PLAN[(f - 1) % 3]
def back():
    """后区一层层摆：隔墙、吊顶、灯、家具。一到三楼摆得像样，四到六楼减半，再往上没租出去：只隔出走廊，一层两件杂物"""
    r = np.random.default_rng(ord(T_) * 29); nx, nz = len(XS) - 1, len(ZS) - 1; cs = [(i, j) for j in range(nz) for i in range(nx) if (i, j) != HOLE]
    for f in range(n):
        q_ = 1. if f < 3 else .4; use = dict(zip(cs, plan(f))); y = F[f]; fl = 100 + f; par = {c: c for c in cs}
        if f >= LOW: use = {c: '廊' if use[c] == '廊' else '空' for c in cs}; few_ = [c for c in cs if use[c] == '空']; few_ = [few_[k] for k in r.permutation(len(few_))[:2]]
        def root(c):
            while par[c] != c: c = par[c]
            return c
        E_ = [(c, d) for c in cs for d in ((c[0] + 1, c[1]), (c[0], c[1] + 1)) if d in use]; wall = {}
        for c, d in E_:
            if use[c] == use[d]: par[root(c)] = root(d)
        for c, d in sorted((e for e in E_ if use[e[0]] != use[e[1]]), key=lambda e: (0 if '廊' in use[e[0]] + use[e[1]] else 2 if '厕' in use[e[0]] + use[e[1]] else 1, e)):  # 挨着走廊的都开门；别处只在还走不通的时候开
            dr = f < LOW and '廊' in (use[c], use[d]) or root(c) != root(d); par[root(c)] = root(d); wall[c, d] = wall[d, c] = dr; k = 'bp_d' if dr else 'bp_s'
            if c[1] == d[1]: A.put(k + ZP, (XS[d[0]], y, ZS[c[1]] - CW_ / 2), 90, fl)
            else: A.put(k, (XS[c[0]] + CW_ / 2, y, ZS[d[1]]), 0, fl)
        for c in cs:
            i, j = c; u = use[c]; cx, cz = (XS[i] + XS[i + 1]) / 2, (ZS[j] + ZS[j + 1]) / 2
            fx = {'l': -W / 2 if i == 0 else hx1 if (i - 1, j) == HOLE else XS[i] + .05, 'r': (W / 2 - DP - .1 if two else W / 2) if i == nx - 1 else hx0 if (i + 1, j) == HOLE else XS[i + 1] - .05, 'f': D / 2 - DP - .1 if j == 0 else hz0 if (i, j - 1) == HOLE else ZS[j] - .05, 'b': -D / 2 if j == nz - 1 else hz1 if (i, j + 1) == HOLE else ZS[j + 1] + .05}
            nb = dict(l=(i - 1, j), r=(i + 1, j), f=(i, j - 1), b=(i, j + 1)); free = [s for s in 'brlf' if nb[s] not in use or wall.get((c, nb[s])) is False]; order = [free[k] for k in r.permutation(len(free))]
            if c == (HOLE[0], HOLE[1] - 1) and 'b' in order: order.remove('b')  # 井筒的门前面不摆东西
            def lean(p, s, dist, o=0.):
                yaw = dict(b=0, f=180, l=90, r=-90)[s]; A.put(p, (cx + o, y, fx[s] + dist * (1 if s == 'b' else -1)) if s in 'bf' else (fx[s] + dist * (1 if s == 'l' else -1), y, cz + o), yaw, fl)
            def against(p, dist, pr=1.): order and r.random() < pr and lean(p, order.pop(0), dist, float(r.uniform(-.5, .5)) if p == 'f_shelf' else 0.)
            mid = lambda p, x=0., z=0., yaw=0.: A.put(p, (cx + x, y, cz + z), yaw, fl)
            if u in '仓机空':
                if u != '空' or f < LOW or (i + j + f) % 2: A.put('lampb', (cx, F[f + 1] - ST_ - .40, cz), 0, fl); A.lamps.append(((cx, F[f + 1] - ST_ - .46, cz), .75))
            else: A.put('ceil_b', ((TX[i] + TX[i + 1]) / 2, y + (HB + .01), (TZ[j] + TZ[j + 1]) / 2), 0, fl); A.lamps.append((((TX[i] + TX[i + 1]) / 2, y + HB - .06, (TZ[j] + TZ[j + 1]) / 2), .75))
            if f >= LOW:
                if c in few_: k = r.random(); mid('stack', float(r.uniform(-1.2, 1.2)), float(r.uniform(-.9, .9)), float(r.integers(-30, 31))) if k < .5 else against('f_shelf' if k < .75 else 'cab_u', .19 if k < .75 else .42)
            elif u == '办': mid('cluster', yaw=90. if XS[1] - XS[0] < 5. else 0.); against('cab_u' if r.random() < .5 else 'f_shelf', .42, q_)
            elif u == '会': mid('mtab', yaw=0. if r.random() < .6 else 90.)
            elif u == '机': against('cab_u', .42); against('cab_u', .42, q_)
            elif u == '仓': against('f_shelf', .19, .4 + .6 * q_); against('f_shelf', .19, q_); r.random() < q_ and mid('stack', float(r.uniform(-.9, .9)), float(r.uniform(-.7, .7)), float(r.integers(-20, 21)))
            elif u == '厕': s = 'b' if 'b' in order or not order else order[0]; lean('wcs', s, .01)
            elif u == '卖': mid('rack', -1.1, .5, 90.); mid('rack', 1.2, .7); f < 3 and mid('display', .2, -.9)
            elif u == '空' and r.random() < .5: mid('stack', float(r.uniform(-1.2, 1.2)), float(r.uniform(-.9, .9)), float(r.integers(-30, 31)))
upper(); back()
FO = {}; rf = np.random.default_rng(ord(T_) * 31)
for k, hh in (('fw_a', H - ST_), ('fw_b', H - ST_), ('fw0_a', H1 - ST_)):
    for _ in range(40):  # 每种至少挂两样东西
        on = onwall(-FWW / 2, FWW / 2, 0., rf)
        if len(on) >= 3: break
    fwall(k, hh, on); FO[k] = [(P_[:, 0].min(), P_[:, 0].max(), P_[:, 1].min(), P_[:, 1].max()) for P_ in (q.pts() for q in on)]
DO = ((SX0 + SW / 2 - cx_, 1.), (LX - cx_, 1.1)) if HOLE[1] == 0 else ((0., 1.),); fwall('fw_d', H - ST_, holes=DO)  # 井筒那一跨开门洞：c 的井筒就贴在后面，洞对着楼梯门和电梯门；a、b 通走廊
def fronts():
    """临街屋子的后墙：墙上挂的东西不许和靠墙的家具、假门、隔墙叠在一起，叠了就换一种，都不行就用素墙"""
    for f in range(n):
        for i, (s, u) in enumerate(FW):
            yw, fn = SIDE[s]; o = np.array(fn(u, F[f], -DP)); ex, ez = rot('y', yw) @ (1, 0, 0), rot('y', yw) @ (0, 0, 1); ob = []
            for q in A.pieces:
                if q['floor'] != IN(f) or q['p'].startswith(('ceil', 'beam', 'col', 'fw')) or A.protos[q['p']].kind not in ('prop', 'wall'): continue
                h = np.abs(q['R']) @ A.protos[q['p']].half; c = q['t'] - o; a, z = c @ ex, c @ ez; ha, hz = np.abs(ex) @ h, np.abs(ez) @ h
                if z - hz < .3 and z + hz > .0 and abs(a) - ha < FWW / 2: ob.append((a - ha, a + ha, c[1] - h[1], c[1] + h[1], q))
            hit = lambda R: [q for q in ob if any(q[0] < b + .03 and q[1] > a - .03 and q[2] < d and q[3] > c_ for a, b, c_, d in R)]; k = 'fw0' if f == 0 else 'fw'
            if f and s == 'f' and i == HOLE[0] and all(q[4]['p'] in ('door', 'f_shelf') for q in hit([(m - w / 2, m + w / 2, 0, 2.1) for m, w in DO])):
                for q in hit([(m - w / 2, m + w / 2, 0, 2.1) for m, w in DO]): A.pieces[:] = [v for v in A.pieces if v is not q[4]]
                k = 'fw_d'
            else:
                v = ['fw0_a'] if f == 0 else ['fw_a', 'fw_b'] if rf.random() < .5 else ['fw_b', 'fw_a']; v = [x for x in v if not hit(FO[x])]
                if v and (f < LOW or rf.random() < .2): k = v[0]
            P(k, s, u, F[f], IN(f), -DP)
fronts()
def front(p):
    """外皮的远处版：只留朝外的面和凸出来那些条的侧面；实墙再留一张朝里的，不然从破口看进去，对面的外皮是透的"""
    out = []; o = p.c[2]; back = (0, None)  # 外皮件的外表面在 z=0
    for c in p.comps:
        if getattr(c, 'back', False) or c.thin: continue
        P = c.pts(); d = float(np.linalg.norm(P.max(0) - P.min(0)))
        if d < .3 or not (c.convex and all(f.tag in DIRS or isinstance(f.tag, tuple) for f in c.f if not f.hide)): continue
        for f in lodbox(c):
            n_ = f.A[0, 3:6]; zm = f.A[:, 2].max() + o; ar = float(np.linalg.norm(newell(f.A[:, :3])))
            if n_[2] > .5 or zm > .03 and (abs(n_[0]) > .9 or ar > .05 and abs(n_[1]) > .9): out.append(f)
            elif n_[2] < -.5 and ar > back[0] and p.name.startswith(('sp', 'pr', 'blk', 'back', 'cnr')): back = (ar, f)
    return out + [back[1]] * (back[1] is not None) or None
for k, q in A.protos.items():
    if q.kind == 'wall' and k.startswith(('cw', 'sp', 'pr', 'wn', 'wb', 'post', 'cor', 'cp', 'cq', 'cnr', 'back', 'blk', 'lin')): q.lowf = front
def few(cut, side=.5):
    """屋顶机器、大屏钢架的远处版：大件照旧，小件只留正面"""
    def f_(p):
        out = []
        for c in p.comps:
            P = c.pts(); d = float(np.linalg.norm(P.max(0) - P.min(0)))
            if d < cut or c.thin or not (c.convex and all(f.tag in DIRS or isinstance(f.tag, tuple) for f in c.f if not f.hide)): continue
            out += [f for f in lodbox(c) if d > 1. or abs(f.A[0, 5]) > side]
        return out or None
    return f_
for k, v in (('rib', few(1.)), ('acbox', few(.9))):
    if k in A.protos: A.protos[k].lowf = v
def spare(p):
    """家具的远处版：从最大的面挑起，三角形不超过近处的四分之一。塌楼时屋里全露出来，靠它守住总数"""
    n0 = sum(len(f.A) - 2 for f in p.faces()); L_ = []
    for c in p.comps: L_ += lodbox(c) if c.convex and all(f.tag in DIRS or isinstance(f.tag, tuple) for f in c.f if not f.hide) else [f.copy() for f in c.f if not f.hide]
    L_.sort(key=lambda f: -float(np.linalg.norm(newell(f.A[:, :3]))) * (.1 if f.A[0, 4] < -.9 else 1)); out = []; left = int(n0 * .245)
    for f in L_:
        k = len(f.A) - 2
        if k <= left: out.append(f); left -= k
    return out
SEEN = {q['p'] for q in A.pieces if q['floor'] >= 100}
for k, q in A.protos.items():
    if q.kind in ('prop', 'stair') and k in SEEN and not k.startswith(('ceil', 'lift')) and sum(len(f.A) - 2 for f in q.faces()) >= 40 and np.linalg.norm(np.ptp(np.concatenate([c.pts() for c in q.comps]), axis=0)) >= 1.: q.lowf = spare
def far_v(p): return [f for c in p.comps for f in (lodbox(c) if c.convex else [q.copy() for q in c.f if not q.hide] if float(np.linalg.norm(np.ptp(c.pts(), axis=0))) > .8 and len(c.f) < 7 else [])]
A.protos['slab_iv'].lowf = far_v
for k in ('ceil', 'ceil_c', 'ceil_b'):
    if k in A.protos: A.protos[k].lowf = lambda p: [f for c in p.comps for f in lodbox(c) if abs(f.A[0, 4]) > .9]  # 吊顶的远处版：只留上下两面，边只有 3.5 厘米厚
u_ = {q['p'] for q in A.pieces}; [A.protos.pop(k) for k in list(A.protos) if k not in u_]
A.small = A.weld = True; A.aofab = .2; A.finish(ord(T_))
