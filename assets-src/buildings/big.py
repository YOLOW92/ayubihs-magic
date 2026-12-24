"""箱式小货车和路线公交。外壳里外两层皮，窗口门口有厚度，分段口是撕开的锯齿边，里面看得见钢骨。车头 +Z"""
from cars import *

def clearpane(gi, ring_=(), lay=BLANK):
    """看得穿的玻璃：只留四边一圈深色釉边，板面本身不画，但盒子按整块算，碎的时候照样出玻璃碴"""
    h = soup(gi, BLANK, .5, 0, .006)
    for f in h.f: f.hide = True
    return [h] + ([soup(ring_, lay, .5, 0, .002)] if len(ring_) else [])
def cutw(src, poly, view, pk, r=.05, rim_=.03, d=.05, edge=PLASTIC, seed=BLK):
    """开窗：窗框一圈黑边归玻璃，洞口侧壁有 d 深。返回 (剩余, 件, 玻璃件)"""
    P = rpoly(poly, r, 3); blk, src, _, _ = carve(src, P, view, pk, 0); c = np.array(poly, float); m = c.mean(0); inner = rpoly([p + unit(m - p) * rim_ * 1.4 for p in c], r * .8, 3); gi, fr0, _, fo = carve(blk, inner, view, pk, 0, d); return src, [soup(fo, edge, seed)], clearpane(gi, fr0)

# ---------- 撕开的分段口 ----------
def jagline(r, z0, amp, us): return [(u, z0 + r.uniform(-amp, amp)) for u in us]
def jag(r, z0, W, y0, y1, amp=.15, ny=7, nx=6):
    """一圈锯齿：右侧、左侧按高度，顶和地板按横向；转角处首尾相同"""
    yy = np.linspace(y0, y1, ny); xx = np.linspace(-W, W, nx); R_, L_ = jagline(r, z0, amp, yy), jagline(r, z0, amp, yy); T = [(xx[0], L_[-1][1])] + jagline(r, z0, amp, xx[1:-1]) + [(xx[-1], R_[-1][1])]; e = 9.
    return dict(r=[(-e, R_[0][1])] + R_ + [(e, R_[-1][1])], l=[(-e, L_[0][1])] + L_ + [(e, L_[-1][1])], t=[(-e, T[0][1])] + T + [(e, T[-1][1])], z=(z0 - amp, z0 + amp))
def jagcut(As, J, d=0.):
    """按锯齿线切成后、前两份，切口沿法线折进去 d 封边。返回 (后, 前, 后封边, 前封边)"""
    lo, hi, fl_, fh = [], [], [], []
    for A in As:
        z = A[:, 2]
        if z.max() <= J['z'][0]: lo.append(A); continue
        if z.min() >= J['z'][1]: hi.append(A); continue
        n = newell(A[:, :3]); top = abs(unit(n)[1]) > .7; ax = 0 if top else 1; brk = J['t' if top else 'r' if A[:, 0].mean() > 0 else 'l']; e = np.zeros(3); e[ax] = 1
        for (u0, z0), (u1, z1) in zip(brk[:-1], brk[1:]):
            p, _ = clip(A, e, u1)
            if p is not None: p, _ = clip(p, -e, -u0)
            if p is None: continue
            nn = np.zeros(3); nn[2] = u1 - u0; nn[ax] = -(z1 - z0); nn = unit(nn); o = nn[ax] * u0 + nn[2] * z0
            for q, L_, F, sg in ((clip(p, nn, o)[0], lo, fl_, 1), (clip(p, -nn, -o)[0], hi, fh, -1)):
                if q is None: continue
                L_.append(q)
                if d:
                    for i in range(len(q)):
                        a, b = q[i], q[(i + 1) % len(q)]
                        if abs(a[:3] @ nn - o) < 1e-5 and abs(b[:3] @ nn - o) < 1e-5 and np.linalg.norm(a[:3] - b[:3]) > 1e-4: Q = np.array([b[:3], a[:3], a[:3] - a[3:6] * d, b[:3] - b[3:6] * d]); F.append(mk(Q))
    return lo, hi, fl_, fh
def segs(As, Js, d=0.):
    """依次切成 len(Js)+1 段（从后往前），每段 (面, 封边)"""
    out = []; rest = As; pre = []
    for J in Js: lo, rest, a, b = jagcut(rest, J, d); out.append((lo, pre + a)); pre = b
    return out + [(rest, pre)]
def ribs(r, J, W, H, y0, sg, inn=.024, win=(1.3, 2.42)):
    """切口处伸出的弯钢骨，好的时候藏在两层皮中间"""
    out = []
    for s_, k in ((1, 'r'), (-1, 'l')):
        for u, z in J[k][1:-1]:
            if y0 + .1 < u < H - .3 and not (win[0] < u < win[1]): l = r.uniform(.10, .26); x = s_ * (W - inn); out.append(tube([(x, u, z - sg * .30), (x, u + .01, z - sg * .02), (x, u + r.uniform(-.03, .03), z + sg * l * .6), (x, u + r.uniform(-.07, .07), z + sg * l)], .009, 4, RUST))
    for u, z in J['t'][2:-2]: l = r.uniform(.10, .26); out.append(tube([(u, H - inn, z - sg * .30), (u, H - inn, z - sg * .02), (u + r.uniform(-.06, .06), H - inn, z + sg * l)], .010, 4, RUST))
    return out
def crushbox(n=(0, 0, 1), cuts=(0,), belt=None, amp=.07, sink=.12, wl=.9):
    """车厢类的碎块：先揉瘪，再按几个平面切开"""
    def fn(p, r):
        fs = dicef([f.copy() for c in p.comps for f in c.f if not f.hide], .42); H = p.half; a, b = field(p, r, amp, wl), field(p, r, amp * .3, wl * .3); s0 = r.uniform(.5, 1, 3)
        def D(P):
            Q = P + a(P) + b(P); u = np.clip((P[:, 1] + H[1] * .1) / (H[1] * 1.1), 0, 1); Q[:, 1] -= sink * u * u * (1 + .5 * np.sin(P[:, 2] * 1.6 + s0[0] * 6)); Q[:, 0] += .4 * sink * u * math.copysign(1, s0[1] - .75); return Q
        nn = unit(np.array(n, float)); parts = [fs]
        for c in cuts:
            q = parts.pop(); parts += [[Face(A, f.lay, f.seed, f.tag) for f in q for A in (clip(f.A, nn, c)[0],) if A is not None], [Face(A, f.lay, f.seed, f.tag) for f in q for A in (clip(f.A, -nn, -c)[0],) if A is not None]]
        if belt is not None:
            q = parts; parts = []; e = np.array([0, 1., 0]); lo = [x for k in q for x in k]; parts = [[Face(A, f.lay, f.seed, f.tag) for f in k for A in (clip(f.A, e, belt)[0],) if A is not None] for k in q] + [[Face(A, f.lay, f.seed, f.tag) for f in lo for A in (clip(f.A, -e, -belt)[0],) if A is not None]]
        for k in parts:
            if k: seal(p, deform(k, D), .88)
    return fn
def rectlamp(x, y, w, h): return [(x - w / 2, y - h / 2), (x + w / 2, y - h / 2), (x + w / 2, y + h / 2), (x - w / 2, y + h / 2)]
def taillamp(x, y, z, w, h, zones, s_=-1):
    """方尾灯：黑壳、按格分色的灯罩、亮格里有竖纹。zones = [(占比, 种子, 发光)]，从上到下"""
    out = [box(x - w / 2 - .012, x + w / 2 + .012, y - h / 2 - .012, y + h / 2 + .012, z - .02, z + .025, PLASTIC, .006, seed=BLK)]; y1 = y + h / 2; zz = z - .02
    for k, q, e in zones:
        y0 = y1 - h * k; out.append(box(x - w / 2, x + w / 2, y0 + .004, y1 - .004, zz - .014, zz + .001, PLASTIC, .007, seed=q, em=e * .35))
        if e > .3: out += [box(x - w / 2 + w * (i + .5) / 5 - w * .07, x - w / 2 + w * (i + .5) / 5 + w * .07, y0 + .014, y1 - .014, zz - .0155, zz - .013, PLASTIC, 0, seed=q, em=e) for i in range(5)]
        y1 = y0
    return out
def mirrorbox(x, y, z, w, h, seed=BLK): return [pillow(x, y, z, w / 2, h / 2, .045, PLASTIC, seed, .5, 12, 6), pillow(x, y, z - .032, w / 2 - .012, h / 2 - .012, .018, CAR, SILV, .4, 10, 4)]

def van(name='car_van', paint=sd(0), openl=False, plate=6):
    """平头小货车，铝合金货箱。测试显卡.7 W1.7 H2.35"""
    A = Asset(name); A.dirt = .55; L2, W2 = 2.35, .85; wf, wr_ = 1.62, -.98; body = []; zb = .72
    cab = shell2(rbox(-W2, W2, .42, 1.98, zb, L2, .16, CAR), ang=45); lean = lambda y: -.22 * max(0, y - 1.05)
    for a in cab: f = a[:, 2] > 1.6; a[f, 2] += np.array([lean(y) for y in a[f, 1]]) * np.clip((a[f, 2] - 1.6) / .5, 0, 1)
    inner = lambda As: lining(As, .035, PLASTIC, sd(7), thin=1); cab, ar = arches(cab, [wf], .40, W2); body += ar; G = {}
    cab, a, _, gi = cutout(cab, [(-.76, 1.08), (.76, 1.08), (.70, 1.80), (-.70, 1.80)], 'front', fr_, .08, .03, d=.035); G['ws'] = [soup(gi, BLANK, .5, 0, .010)]; body += a; parts = {}
    front = lambda A: A[0, 5] > .3 and A[:, 1].mean() < 1.1
    for s_ in (1, -1):  # 灯：方形腔体，外侧一格橙色转向灯
        cab, k = headlamp(cab, rectlamp(s_ * .60, .775, .34, .17), [(s_ * .54, .775, .045)], [], front, .05, .03); body += k; body += [box(s_ * .60 - .165, s_ * .60 + .165, .592, .655, L2 - .02, L2 + .004, PLASTIC, .004, seed=BLK), box(s_ * .60 - .155, s_ * .60 + .155, .600, .647, L2 - .01, L2 + .014, PLASTIC, .008, seed=sd(5), em=.05)]
    i_, cab, _, fo = carve(cab, rpoly(rectlamp(0, .79, .84, .14), .02), 'front', front, 0, .04); sf = Surf(i_, 'front'); body += [soup(i_, RUBBER, .5, 0, .038, 'gap'), soup(fo, PLASTIC, BLK)] + [box(-.41, .41, y - .008, y + .008, sf(0, y)[0][2] - .03, sf(0, y)[0][2] - .002, PLASTIC, .003, seed=sd(1)) for y in (.75, .79, .83)] + [lathe([(.045, -.02), (.047, 0), (.035, .006), (0, .004)], (0, .80, sf(0, .8)[0][2]), 'z', 16, CAR, SILV).detail()]
    for s_, pk, sd_ in ((1, right, 'l'), (-1, left, 'r')):
        cab, a, _, gi = cutout(cab, [(2.02, 1.10), (1.90, 1.74), (1.02, 1.74), (1.02, 1.10)], 'side', pk, .06, .025, d=.035); G['f' + sd_] = [soup(gi, BLANK, .5, 0, .010)]
        dp = rpoly([(2.0, .62), (2.12, 1.0), (1.97, 1.82), (.93, 1.82), (.93, .50), (1.2, .50)], .06); i_, cab, f1, f2 = carve(cab, dp, 'side', pk, .007, .03); D = a; tone(D, i_, paint, paint, None); D += [soup(f1, RUBBER, tag='gap'), inner(i_)]; body.append(soup(f2, RUBBER, tag='gap'))
        D += [box(s_ * (W2 + .012), s_ * (W2 + .032), .985, 1.010, 1.02, 1.20, PLASTIC, .008, seed=BLK).detail(), box(s_ * (W2 - .01), s_ * (W2 + .014), .975, 1.022, 1.05, 1.16, PLASTIC, .004, seed=BLK).detail(), box(s_ * (W2 - .10), s_ * (W2 - .035), .90, .935, 1.05, 1.55, PLASTIC, .012, seed=BLK).detail(), tube([(s_ * (W2 - .02), 1.55, 1.98), (s_ * (W2 + .12), 1.56, 2.05), (s_ * (W2 + .12), 1.15, 2.05), (s_ * (W2 - .02), 1.12, 2.02)], .012, 5, PLASTIC, BLK)] + mirrorbox(s_ * (W2 + .14), 1.36, 2.055, .18, .33); parts['door_f' + sd_] = D
    tone(body, cab, paint, paint, None); body.append(inner(cab))
    sg = Surf([f.A for c in G['ws'] for f in c.f], 'front'); body += [tube([p + n * .012 for p, n in (sg(x0 + .5 * t, 1.115 + .03 * t) for t in (0, .5, 1))], .006, 4, RUBBER) for x0 in (-.62, .05)] + [tube([(x0 + .02, 1.055, L2 + .012), (x0 + .25, sg(x0 + .25, 1.13)[0][1], sg(x0 + .25, 1.13)[0][2] + .022)], [.010, .006], 5, PLASTIC, BLK) for x0 in (-.62, .05)]
    bf = [box(-W2 + .01, W2 - .01, .30, .54, L2 - .16, L2 + .06, PLASTIC, .04, seed=sd(1)), box(-.42, .42, .33, .43, L2 + .055, L2 + .062, RUBBER, 0)] + [box(-.40, .40, y, y + .012, L2 + .060, L2 + .070, PLASTIC, .002, seed=BLK) for y in (.35, .38, .41)] + plate_(L2 + .078, .475, 1, plate) + [k for s_ in (1, -1) for k in (lathe([(.055, 0), (.055, .008), (.045, .010), (.040, -.004), (0, -.002)], (s_ * .62, .42, L2 + .058), 'z', 14, PLASTIC, BLK).detail(),)]
    dz = 1.98; body += [box(-W2 + .05, W2 - .05, .62, .66, zb + .04, 2.12, RUBBER, 0), box(-W2 + .06, W2 - .06, .42, .62, zb + .04, wf - .42, RUBBER, 0), prism([(2.2, 1.09), (dz + .02, 1.10), (dz - .07, 1.02), (dz - .06, .86), (dz + .04, .76), (2.2, .76)], 'x', -W2 + .05, W2 - .05, PLASTIC, seed=BLK, bev=.012), box(-.52, -.24, .98, 1.06, dz - .072, dz - .06, PLASTIC, 0, {'-z': S(None, .10, BLANK, [0, 0, .24, .1])}, seed=BLK), box(-.12, .12, .90, 1.02, dz - .078, dz - .05, PLASTIC, .004, seed=sd(1))] + steering(-.38, 1.05, dz - .16, .185)
    for x in (-.4, .38): body += chair(x, 1.25, .66, sd(7))
    fr = [box(x - .04, x + .04, .46, .60, -2.2, wf + .3, PAINT, 0, seed=sd(5)) for x in (-.35, .35)] + [box(-.5, .5, .36, .5, -.35, .25, PAINT, .02, seed=sd(5)), cyl((-.55, .48, .1), (-.55, .48, .6), .12, 12, CAR, seed=DARK), box(-.62, .62, .25, .33, wr_ - .05, wr_ + .05, PAINT, 0, seed=sd(5)), cyl((-.1, .29, wr_), (.12, .29, wr_), .11, 10, PAINT, seed=sd(5)), tube([(.42, .40, .5), (.44, .38, -.3), (.44, .42, -1.6), (.50, .38, -2.2)], .026, 6, RUST), box(.40, .60, .34, .50, .62, 1.05, PAINT, .02, seed=sd(5))]
    A.proto('cab', 'core', 'car', body, 2., 'hull', 3, mass=900, brk=crushbox((0, 0, 1), (.15,), .28, .05, .20, .7)); ib = A.put('cab'); A.proto('chassis', 'prop', 'steel', fr, 1.8, 'box', 2, mass=210, bend=14); ic = A.put('chassis'); A.link(ib, ic, 60); iv = {}; pv = R = None
    for k, c in parts.items():
        A.proto(k, 'prop', 'car', c, .5, 'hull', 1, mass=28, bend=32)
        if openl and k == 'door_fr': R = rot('y', 60); pv = np.array([-W2 + .03, 0, 2.05]); iv[k] = A.put(k, pv - R @ pv, R=R)
        else: iv[k] = A.put(k)
        A.link(ib, iv[k], 9)
    for k, c in G.items(): A.proto('g_' + k, 'glass', 'glass', c, .1, 'none'); d = 'door_' + k; i = A.put('g_' + k, pv - R @ pv, R=R) if openl and k == 'fr' else A.put('g_' + k); A.link(iv.get(d, ib), i, 1.)
    A.proto('bumper_f', 'prop', 'plastic', bf, .4, 'box', 2, mass=14, brk='bend', bend=24, cap=PLASTIC); A.link(ib, A.put('bumper_f'), 5)
    # 货箱：铝板波纹、包角、里面胶合板衬、后门
    x, y0, y1, z0, z1 = .86, .74, 2.36, -2.32, .62; wl = sd(0); cc = lambda s_, y: [box(s_ * (x - .045), s_ * (x + .022), y - .05, y + .05, zz - .03, zz + .03, CAR, .006, seed=SILV).detail() for zz in (z0 + .03, z1 - .03)]
    sd_p = lambda s_: [box(s_ * x, s_ * (x - .035), y0, y1, z0, z1, PANEL, .006, {'-x' if s_ > 0 else '+x': WOOD}, seed=wl).split('y', [1.1]).split('z', [-.85])] + [box(s_ * x, s_ * (x + .010), y0 + .06, y1 - .06, z, z + .022, PANEL, .003, seed=wl) for z in np.arange(z0 + .12, z1 - .06, .147)] + [box(s_ * (x - .01), s_ * (x + .02), y0 - .02, y0 + .05, z0, z1, CAR, .006, seed=SILV), box(s_ * (x - .01), s_ * (x + .02), y1 - .05, y1 + .02, z0, z1, CAR, .006, seed=SILV)] + cc(s_, y0 + .03) + cc(s_, y1 - .03) + [box(s_ * (x + .018), s_ * (x + .024), y0 + .005, y0 + .035, z, z + .06, PLASTIC, .002, seed=sd(5), em=.02).detail() for z in (-1.9, -.4)]
    A.proto('side_l', 'wall', 'steel', sd_p(1) + [box(x + .0115, x + .0125, 1.42, 1.86, -1.75, .01, PLASTIC, 0, {'+x': sub('h_noren', 0, 0, 1, 1, .0)}, seed=sd(0))], .6, 'box', 3, mass=75, bend=20, cap=PANEL); A.proto('side_r', 'wall', 'steel', sd_p(-1) + [box(-x - .0125, -x - .0115, 1.42, 1.86, -1.75, .01, PLASTIC, 0, {'-x': sub('h_noren', 0, 0, 1, 1, .0)}, seed=sd(0))], .6, 'box', 3, mass=75, bend=20, cap=PANEL)
    A.proto('roof', 'wall', 'steel', [box(-x + .04, x - .04, y1 - .04, y1, z0, z1, PANEL, .006, seed=wl).split('z', [-.85])] + [box(-x + .04, x - .04, y1, y1 + .01, z, z + .04, PANEL, 0, seed=wl) for z in np.arange(z0 + .3, z1, .5)], .6, 'box', 2, mass=60, bend=22, cap=PANEL)
    A.proto('front_w', 'wall', 'steel', [box(-x + .04, x - .04, y0, y1 - .04, z1 - .04, z1, PANEL, .006, {'-z': WOOD}, seed=wl)], .6, 'box', 2, mass=40, bend=18, cap=PANEL); A.proto('floor', 'wall', 'steel', [box(-x + .04, x - .04, y0 - .10, y0, z0, z1, WOOD, .006, {'-y': PAINT}, seed=sd(6)).split('z', [-.85])] + [box(s_ * .46 - .07, s_ * .46 + .07, .60, .62, -2.2, -2.0, PAINT, 0) for s_ in (-1, 1)] + [box(-x + .02, x - .02, y0 - .16, y0 - .10, z, z + .05, PAINT, 0, seed=sd(5)) for z in (-2.2, -1.5, -.4, .3)], .9, 'box', 3, mass=120, bend=8, brk='vor', cap=WOOD)
    rd = lambda s_: [box(s_ * .01, s_ * (x - .04), y0, y1 - .04, z0 - .03, z0, PANEL, .006, {'+z': WOOD}, seed=wl)] + [tube([(s_ * .11, y0 + .02, z0 - .048), (s_ * .11, y1 - .08, z0 - .048)], .011, 6, CAR, SILV), box(s_ * .06, s_ * .18, 1.05, 1.09, z0 - .066, z0 - .045, CAR, .004, seed=SILV)] + [box(s_ * .085, s_ * .135, y, y + .04, z0 - .060, z0 - .03, CAR, .003, seed=SILV) for y in (.82, 1.5, 2.15)] + [box(s_ * (x - .10), s_ * (x - .0), y, y + .06, z0 - .042, z0 - .028, CAR, .003, seed=SILV) for y in (.95, 1.5, 2.05)]
    A.proto('rear_l', 'prop', 'steel', rd(1), .4, 'box', 2, mass=26, bend=24, cap=PANEL); A.proto('rear_r', 'prop', 'steel', rd(-1), .4, 'box', 2, mass=26, bend=24, cap=PANEL)
    A.proto('goods', 'prop', 'wood', [box(-.5, .0, .75, 1.2, -1.6, -1.0, FABRIC, .004, seed=sd(4)), box(.08, .6, .75, 1.1, -1.7, -1.15, FABRIC, .004, seed=sd(4)), box(-.42, .05, 1.2, 1.55, -1.55, -1.05, FABRIC, .004, seed=sd(6)), box(-.7, -.2, .75, 1.3, -.7, -.1, FABRIC, .004, seed=sd(4))], .2, 'box', 0, mass=60, brk='g')
    gd = A.protos['goods']; gd.groups = [[c] for c in gd.comps]; gd.nchunk = 4
    tl = [box(-.8, .8, .44, .54, z0 - .02, z0 + .04, PAINT, .01, seed=sd(5))] + plate_(z0 - .040, .64, -1, plate)
    for s_ in (1, -1): tl += taillamp(s_ * .66, .63, z0 - .004, .30, .12, [(.42, sd(3), .95), (.30, sd(5), .03), (.28, sd(0), 0)]) + [box(s_ * .72 - .12, s_ * .72 + .12, .12, .42, wr_ - .42, wr_ - .41, RUBBER, 0)]
    A.proto('tail', 'prop', 'plastic', tl, .5, 'box', 2, mass=16, brk='bend', bend=16, cap=PLASTIC); ids = {k: A.put(k) for k in ('side_l', 'side_r', 'roof', 'front_w', 'floor', 'rear_l', 'rear_r', 'tail', 'goods')}; A.link(ic, ids['floor'], 40); A.link(ids['floor'], ids['tail'], 6); A.link(ids['floor'], ids['goods'], 1.5)
    A.proto('wheel', 'prop', 'plastic', wheel(.33, .18, .56, steel=True), .8, 'hull', 0, mass=18, brk='keep')
    for s_ in (1, -1):
        for zc in (wf, wr_): A.link(ib if zc > 0 else ic, A.put('wheel', (s_ * .73, .33, zc), 0 if s_ > 0 else 180), 30)
    A.lights = [dict(pos=[s_ * .54, .775, 2.42], color=[1, .93, .82], intensity=200, range=20) for s_ in (1, -1)] + [dict(pos=[s_ * .62, .66, -2.42], color=[1, .08, .04], intensity=5, range=4) for s_ in (1, -1)]; return A

def bus():
    """路线公交，前门上车。L10.5 W2.49 H3.05"""
    A = Asset('bus'); A.dirt = .5; L2, W2, H, y0 = 5.25, 1.245, 3.02, .32; cream, red = sd(7), sd(5); wz = [3.0, -2.35]; r = .47; rg = np.random.default_rng(12); fl = .62; ic = .045
    src = shell2(rbox(-W2, W2, y0, H, -L2, L2, .26, CAR), ang=42)
    for a in src: f = a[:, 2] > 4.6; a[f, 2] -= np.clip(a[f, 1] - 1.3, 0, 2) * .09 * np.clip((a[f, 2] - 4.6) / .5, 0, 1)
    src, ar = arches(src, wz, .56, W2, .36); trim_, G, pane = list(ar), {}, lambda k, g_: G.setdefault(k, []).extend(g_)
    ext = lambda P, view, pk, k, **q: (lambda t: (trim_.extend(t[1]), pane(k, t[2]), t[0])[2])(cutw(src, P, view, pk, **q))
    src = ext([(-1.1, 1.02), (1.1, 1.02), (1.08, 2.36), (-1.08, 2.36)], 'front', fr_, 'ws', r=.1, rim_=.045); src = ext([(-.95, 1.55), (.95, 1.55), (.93, 2.40), (-.93, 2.40)], 'front', rr_, 'rw', r=.1, rim_=.04)
    # 左侧（+X）朝人行道，开两道门；右侧全是窗。日本靠左行驶
    wl = [(-4.75, -3.45), (-3.35, -2.05), (-1.95, -.95), (1.05, 2.35), (2.45, 3.55)]; wr2 = [(-4.75, -3.45), (-3.35, -2.05), (-1.95, -.65), (-.55, .75), (.85, 2.15), (2.25, 3.4)]
    for k, s_, pk, ws in (('l', 1, right, wl), ('r', -1, left, wr2)):
        for i, (a_, b_) in enumerate(ws):
            src = ext([(a_, 1.38), (b_, 1.38), (b_, 2.34), (a_, 2.34)], 'side', pk, f's{k}{0 if b_ < -1.4 else 1 if i > 0 else 0}{"" if b_ < -1.4 or a_ > -1.4 else "m"}', r=.07, rim_=.03); trim_ += [box(s_ * (W2 - .034), s_ * (W2 - .008), 2.00, 2.03, a_ + .03, b_ - .03, CAR, .004, seed=DARK), box(s_ * (W2 - .034), s_ * (W2 - .008), 2.03, 2.31, (a_ + b_) / 2 - .012, (a_ + b_) / 2 + .012, CAR, .004, seed=DARK)]  # 上半截是推拉小窗
    src = ext([(4.0, 1.2), (4.85, 1.2), (4.78, 2.3), (4.0, 2.34)], 'side', left, 'srf', r=.07, rim_=.03); Dq = {}
    for nm, (a_, b_) in dict(door_m=(-.8, .75), door_f=(3.72, 4.72)).items():
        i_, src, f1, f2 = carve(src, rpoly([(a_, .38), (b_, .38), (b_, 2.42), (a_, 2.42)], .05), 'side', right, .01, .05); trim_.append(soup(f2, RUBBER, .5)); D = []; mid = (a_ + b_) / 2; o_ = i_; pn = []
        for u, v in ((a_ + .06, mid - .04), (mid + .04, b_ - .06)): o_, a, g_ = cutw(o_, [(u, .62), (v, .62), (v, 2.3), (u, 2.3)], 'side', right, .06, .03, .035); D += a; pn += g_
        G[nm] = pn; D += [soup(o_, CAR, DARK), lining(o_, .034, CAR, DARK), soup(f1, RUBBER, .5), box(W2 - .040, W2 + .010, .42, 2.38, mid - .014, mid + .014, RUBBER, 0)] + [tube([(W2 - .05, .95, q), (W2 - .10, .97, q), (W2 - .10, 1.75, q), (W2 - .05, 1.77, q)], .013, 5, CAR, sd(5)) for q in (mid - .12, mid + .12)]; Dq[nm] = D
    # 内外两层皮、地板、顶板，一起按锯齿切成后、中、前三段
    skin = lambda lay, seed: soup(flip([inset(a, ic) for a in src if a[:, 1].mean() > fl - .25]), lay, seed); inn = flip([inset(a, ic) for a in src]); lo_, up_ = [], []
    for a in inn:
        p, _ = clip(a, np.array([0, 1., 0]), 1.36); q, _ = clip(a, np.array([0, -1., 0]), -1.36); p is not None and lo_.append(p); q is not None and up_.append(q)
    xa = W2 - .37; fb_ = []
    def plate3(x0, x1, z0, z1, y, up=True): n = max(1, int((z1 - z0) / 1.2)); q = np.linspace(z0, z1, n + 1); return [mk(np.array([(x0, y, b), (x1, y, b), (x1, y, a), (x0, y, a)] if up else [(x0, y, a), (x1, y, a), (x1, y, b), (x0, y, b)], float)) for a, b in zip(q[:-1], q[1:])]
    zone = [(-5.0, wz[1] - .60, W2 - ic), (wz[1] - .60, wz[1] + .60, xa), (wz[1] + .60, wz[0] - .60, W2 - ic), (wz[0] - .60, wz[0] + .60, xa), (wz[0] + .60, 5.02, W2 - ic)]; top = [q for a, b, w in zone for q in plate3(-w, w, a, b, fl)]; bot = [q for a, b, w in zone for q in plate3(-w + .02, w - .02, a, b, fl - .07, False)]
    for A_ in top + bot: uvbox(A_, A_[0, 3:6], np.zeros(3))
    box_ = [q for s_ in (1, -1) for zc in wz for q in (mk(np.array([(s_ * xa, 1.04, zc - .6), (s_ * xa, 1.04, zc + .6), (s_ * (W2 - ic), 1.04, zc + .6), (s_ * (W2 - ic), 1.04, zc - .6)])[::s_]), mk(np.array([(s_ * xa, fl, zc - .6), (s_ * xa, fl, zc + .6), (s_ * xa, 1.04, zc + .6), (s_ * xa, 1.04, zc - .6)])[::s_]), mk(np.array([(s_ * (W2 - ic), fl, zc + .6), (s_ * (W2 - ic), 1.04, zc + .6), (s_ * xa, 1.04, zc + .6), (s_ * xa, fl, zc + .6)])[::s_]), mk(np.array([(s_ * xa, fl, zc - .6), (s_ * xa, 1.04, zc - .6), (s_ * (W2 - ic), 1.04, zc - .6), (s_ * (W2 - ic), fl, zc - .6)])[::s_]))]
    for A_ in box_: uvbox(A_, A_[0, 3:6], np.zeros(3))
    J = [jag(rg, -1.40, W2, y0, H), jag(rg, 3.62, W2, y0, H)]; NM = ('tail', 'mid', 'nose'); B = {k: [] for k in NM}; ends = ((None, J[0]), (J[0], J[1]), (J[1], None))
    for As, lay, seed, d in ((src, None, 0, ic), (lo_, PLASTIC, sd(1), 0), (up_, PLASTIC, sd(0), 0), (top, IFLOOR, sd(2), .07), (bot, RUBBER, .5, 0), (box_, IFLOOR, sd(6), 0)):
        for k, (q, fo) in zip(NM, segs(As, J, d)):
            if lay is None: hi = [a for a in q if a[:, 1].mean() > 2.55]; tone(B[k], hi, cream, cream, None); tone(B[k], [a for a in q if a[:, 1].mean() <= 2.55], cream, red, .98, lambda z: y0, .07)
            else: B[k].append(soup(q, lay, seed))
            B[k].append(soup(fo, RUST if lay is None else PAINT, sd(7)))
    B['tail'] += ribs(rg, J[0], W2, H, .75, 1); B['mid'] += ribs(rg, J[1], W2, H, 1.0, 1); at = lambda z: 'nose' if z > 3.62 else 'mid' if z > -1.4 else 'tail'
    for c in trim_: B[at(c.pts()[:, 2].mean())].append(c)
    # 顶灯、扶手、座椅、吊环、广告
    for a_, b_ in ((-4.8, -1.75), (-1.05, 3.25), (3.95, 4.7)): B[at((a_ + b_) / 2)] += [box(s_ * .55 - .07, s_ * .55 + .07, H - ic - .035, H - ic, a_, b_, PLASTIC, .006, {'-y': S(None, 1., BLANK, [0, 0, .14, b_ - a_])}, seed=sd(0)) for s_ in (-1, 1)] + [tube([(s_ * .60, 2.36, a_), (s_ * .60, 2.36, b_)], .014, 5, CAR, SILV) for s_ in (-1, 1)] + [box(s_ * (W2 - .075), s_ * (W2 - .065), 2.46, 2.72, q, q + .62, PLASTIC, 0, {'-x' if s_ > 0 else '+x': S(rg.choice(['h_english', 'h_seitai', 'h_dental', 'h_kissa', 'h_manga']), .10)}, seed=WH) for s_ in (-1, 1) for q in np.arange(a_ + .1, b_ - .6, .8)]
    for z in np.arange(-4.55, 3.4, .84):
        for s_ in (-1, 1):
            if s_ > 0 and (-1.15 < z < 1.1): continue
            k = at(z); hi = any(abs(z - q) < .75 for q in wz); yb_ = 1.04 if hi else fl; R = rot('x', -8); c = sd(3); x = s_ * .84
            B[k] += [pillow(x, yb_ + (.30 if hi else .43), z + .02, .235, .05, .22, FABRIC, c, .5, 8, 4), pillow(x, yb_ + (.62 if hi else .75), z - .20, .23, .30, .045, FABRIC, c, .5, 8, 5, R), box(x - .19, x + .19, yb_, yb_ + (.26 if hi else .39), z - .13, z + .15, PLASTIC, .01, seed=BLK, hide='-y'), tube([(x - .20, yb_ + (.88 if hi else 1.01), z - .235), (x - .17, yb_ + (.95 if hi else 1.07), z - .245), (x + .17, yb_ + (.95 if hi else 1.07), z - .245), (x + .20, yb_ + (.88 if hi else 1.01), z - .235)], .013, 5, CAR, sd(5))]
            if int(round(z / .84)) % 2 == 0: B[k] += [tube([(s_ * .60, fl, z - .24), (s_ * .60, H - ic, z - .24)], .016, 6, PAINT, sd(2), ends=False), box(s_ * .60 - .03, s_ * .60 + .03, 1.36, 1.44, z - .275, z - .225, PLASTIC, .01, {'+z': PLASTIC}, seed=sd(5)).detail()]
            B[k] += [lathe([(.045, -.006), (.057, 0), (.045, .006)], (s_ * .60, 2.12, z + .1), 'z', 8, PLASTIC, WH).detail(), box(s_ * .60 - .006, s_ * .60 + .006, 2.17, 2.35, z + .085, z + .115, FABRIC, 0, seed=sd(5)).detail()]
    # 车头、车尾
    nz, tz = L2, -L2; n_, t_ = B['nose'], B['tail']; slope = lambda y: -max(0, y - 1.3) * .09; fp = lambda A: A[0, 5] > .3
    n_ += [box(-.95, .95, 2.50, 2.84, nz + slope(2.6) - .06, nz + slope(2.6) + .012, PLASTIC, .01, {'+z': sub('h_led', .0, 0, .75, .5, 1.)}, seed=BLK), box(-.60, .60, .47, .56, nz - .01, nz + .010, RUBBER, 0), box(-.42, .42, .84, .90, nz - .02, nz + .008, PLASTIC, .003, seed=BLK)] + plate_(nz + .034, .73, 1, 10) + [box(-.95, .95, 1.055, 1.09, nz - .02, nz + .010, PLASTIC, .005, seed=BLK)]
    for s_ in (1, -1):
        x = s_ * .93; n_ += [box(x - .19, x + .19, .53, .86, nz - .02, nz + .006, PLASTIC, .012, seed=BLK), box(x - .17, x + .17, .55, .61, nz, nz + .016, PLASTIC, .006, seed=sd(5), em=.06)] + [k for i, q in enumerate((x - .085, x + .085)) for k in (lathe([(.075, .006), (.080, .020), (.070, .024), (.060, .002), (.030, -.004)], (q, .74, nz), 'z', 16, CAR, SILV).detail(), lathe([(.036, .0), (.034, .012), (.018, .020), (0, .021)], (q, .74, nz), 'z', 12, BLANK, .5, 1. if i == (s_ > 0) else .05).detail())]
        n_ += [tube([(s_ * 1.0, 2.62, nz - .16), (s_ * 1.12, 2.66, nz + .10), (s_ * 1.18, 2.52, nz + .19)], .018, 6, PLASTIC, BLK)] + mirrorbox(s_ * 1.18, 2.20, nz + .20, .22, .42)
    for x in (-.95, .02): n_ += [tube([(x, 1.075, nz + .03), (x + .42, 1.33, nz + .015)], [.014, .008], 5, PLASTIC, BLK), tube([(x + .05, 1.22, nz + .010), (x + .42, 1.33, nz + .006), (x + .80, 1.45, nz - .006)], .008, 4, RUBBER)]
    t_ += [box(-.55, .55, 2.52, 2.78, tz - .012, tz + .03, PLASTIC, .01, {'-z': sub('h_led', .0, 0, .75, .5, 1.)}, seed=BLK), box(-.85, .85, .78, 1.32, tz - .014, tz + .02, PLASTIC, .012, seed=sd(1))] + [box(-.8, .8, y, y + .035, tz - .028, tz - .012, PLASTIC, .003, seed=BLK) for y in np.arange(.83, 1.27, .062)] + plate_(tz - .034, .62, -1, 10) + [box(-1.1, 1.1, .32, .44, tz - .05, tz + .05, PLASTIC, .02, seed=BLK), tube([(-.7, .30, tz + .4), (-.7, .30, tz - .06)], .045, 10, CAR, DARK, ends=False), tube([(-.7, .30, tz - .058), (-.7, .30, tz + .3)], .038, 8, RUBBER)]
    for s_ in (1, -1): t_ += taillamp(s_ * 1.03, 1.10, tz + .012, .17, .46, [(.30, sd(5), .04), (.26, sd(3), .9), (.22, sd(3), .06), (.22, sd(0), 0)])
    B['mid'] += [box(W2 - .03, W2 + .008, 2.42, 2.64, 1.1, 2.3, PLASTIC, .004, {'+x': sub('h_led', 0, 0, .75, .5, .9)}, seed=BLK)]; n_ += chair(-.62, 4.32, .86, sd(5)) + [box(-.90, -.34, fl, .86, 4.05, 4.6, IFLOOR, .01, seed=sd(6)), prism([(5.12, 1.02), (4.86, 1.05), (4.78, .98), (4.80, .80), (4.92, .66), (5.12, .66)], 'x', -W2 + .06, W2 - .08, PLASTIC, seed=BLK, bev=.015), box(-.82, -.42, 1.0, 1.06, 4.775, 4.79, PLASTIC, 0, {'-z': S(None, .12, BLANK, [0, 0, .4, .06])}, seed=BLK), box(.42, .62, fl, 1.55, 4.42, 4.66, PLASTIC, .025, seed=sd(5)), box(.46, .58, 1.42, 1.50, 4.408, 4.42, PLASTIC, 0, {'-z': S(None, .5, BLANK, [0, 0, .1, .1])}, seed=BLK), box(-1.15, -.10, fl, 1.9, 3.92, 3.945, PLASTIC, .004, seed=sd(1))] + steering(-.62, 1.16, 4.66, .215)
    # 底盘：避开轮拱
    for k, z0, z1 in (('tail', -5.05, wz[1] - .62), ('mid', -1.05, wz[0] - .62), ('nose', wz[0] + .92, 4.95)): B[k].append(box(-W2 + .06, W2 - .06, .26, fl - .07, z0, z1, RUBBER, 0))
    for k, zc in (('tail', wz[1]), ('mid', wz[0])): B[k] += [box(-.62, .62, .34, fl - .07, zc - .62, zc + .62, RUBBER, 0), cyl((-.86, r, zc), (.86, r, zc), .075, 8, PAINT, seed=sd(5))]
    B['mid'] += [cyl((-.95, .40, .3), (-.95, .40, 1.5), .16, 10, PAINT, seed=sd(5))]; ids = {}
    for k, m, cu in (('mid', 3900, (.1,)), ('nose', 2300, ()), ('tail', 3300, (0,))): A.proto(k, 'core', 'car', B[k], 2.4, 'box', 3, mass=m, brk=crushbox((.1, .1, 1), cu, .15, .09, .30, 1.1)); ids[k] = A.put(k)
    A.link(ids['mid'], ids['nose'], 60); A.link(ids['mid'], ids['tail'], 60)
    A.proto('roofbox', 'prop', 'steel', [box(-.75, .75, H - .005, H + .2, -1.1, .9, CAR, .06, seed=cream).split('z', [-.1])] + [box(-.6, .6, H + .2, H + .206, z, z + .05, PLASTIC, 0, seed=BLK) for z in np.arange(-.9, .7, .12)], .6, 'box', 2, mass=190, bend=16); A.link(ids['mid'], A.put('roofbox'), 12)
    for k, c in Dq.items(): A.proto(k, 'prop', 'car', c, .5, 'box', 1, mass=48, bend=30); ids[k] = A.put(k); A.link(ids['nose' if k == 'door_f' else 'mid'], ids[k], 8)
    for k, c in G.items():
        A.proto('g_' + k, 'glass', 'glass', c, .1, 'none'); p = A.protos['g_' + k]; own = k if k in ids else at(p.c[2]); A.link(ids[own], A.put('g_' + k), 1.)
    A.proto('wheel', 'prop', 'plastic', wheel(r, .28, .62, steel=True, seed=WH), 1., 'hull', 0, mass=68, brk='keep')
    for s_ in (1, -1):
        for zc in wz: A.link(ids['mid' if zc > 0 else 'tail'], A.put('wheel', (s_ * (W2 - .16), r, zc), 0 if s_ > 0 else 180), 45)
    A.light, A.cap = 1.0, .26; A.lamps = [((s_ * .55, 2.86, z), .5) for s_ in (-1, 1) for z in np.arange(-4.5, 4.8, 1.5)]
    A.lights = [dict(pos=[s_ * .92, .74, L2 + .05], color=[1, .93, .82], intensity=220, range=24) for s_ in (1, -1)] + [dict(pos=[0, 2.2, 0], color=[1, .96, .88], intensity=18, range=6)] + [dict(pos=[s_ * 1.03, 1.1, -L2 - .1], color=[1, .08, .04], intensity=6, range=4) for s_ in (1, -1)]; return A
WH = sd(0)
SETS = dict(car_van=lambda: van(), car_van_b=lambda: van('car_van_b', sd(4), plate=11), car_van_open=lambda: (lambda A: (setattr(A, 'share', 'car_van'), A)[1])(van('car_van_open', sd(0), True)), bus=bus)
if __name__ == '__main__':
    for n in sys.argv[1:] or SETS: SETS[n]().finish(4)
