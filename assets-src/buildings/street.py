"""街道物件：路灯、红绿灯、护栏、电线杆、贩卖机、垃圾袋、自行车、路锥、花坛、招牌、电话亭、配电箱、站牌、标志。
原点在脚下地面，正面 +Z（路灯、电线杆的 +Z 朝车道）。带 anchored 底座的立着，没有的整件可掀。"""
from big import *
BREAK.update(steel=2, plastic=3, wood=3, fabric=2, car=1)  # 没写 chunks 的件默认断成几块
GP = sd(1); GY = sd(7); DG = sd(5); WH_ = sd(0); BE = sd(6)
def foot(A, x, z, r=.22, name='foot', d=.35):
    if name not in A.protos: A.proto(name, 'prop', 'concrete', [cyl((0, -d, 0), (0, .015, 0), r, 10, CON)], 4.)
    return A.put(name, (x, 0, z), anchored=True)
def bolts(r, n=4, y=.02): return [cyl((r * math.cos(a), y, r * math.sin(a)), (r * math.cos(a), y + .03, r * math.sin(a)), .014, 6, GALV) for a in np.arange(n) * 2 * math.pi / n + .78]

# ---------- 曲面小工具 ----------
def spl(pts, n=6):
    """过点的光滑曲线（Catmull-Rom），每段 n 份"""
    P = np.array(pts, float); P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); o = []
    for i in range(1, len(P) - 2):
        a, b, c, d = P[i - 1:i + 3]
        for t in np.arange(n) / n: o.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(o + [P[-2]])
def sloft(st, n=12, lay=PAINT, seed=.5, e=.75, ang=50, axis='z'):
    """沿 Z 放样的曲面壳。st = [(x, y, z, 半宽, 半高)]，截面是超椭圆，两端收口"""
    pw = lambda c: math.copysign(abs(c) ** e, c); th = np.arange(n) * 2 * math.pi / n + math.pi / n; R_ = [np.array([(x + hw * pw(math.cos(t)), y + hh * pw(math.sin(t)), z) for t in th]) for x, y, z, hw, hh in st]; fs = []
    for a, b in zip(R_[:-1], R_[1:]):
        for j in range(n): k = (j + 1) % n; fs.append(np.array([a[j], a[k], b[k], b[j]]))
    for r, s_ in ((R_[0], 1), (R_[-1], -1)): m = r.mean(0); fs += [np.array([r[j], r[(j + 1) % n], m]) for j in range(n)]
    C_ = np.array([(x, y, z) for x, y, z, _, _ in st]); o = np.argsort(C_[:, 2]); f = lambda c: np.array([np.interp(c[2], C_[o, 2], C_[o, 0]), np.interp(c[2], C_[o, 2], C_[o, 1]), np.clip(c[2], C_[:, 2].min() + 1e-3, C_[:, 2].max() - 1e-3)]); c = soup(smooth(orient(fs, f), ang), lay, seed)
    for q in c.f: q.A[:, 6:8] *= .2
    return c
LEAF_HI = [True]  # 盆栽摆在眼前，叶子一片 8 个三角；花坛多，一片 4 个
def leaf(p, d, up, L_, w, lay, seed):
    """一片叶子：沿中脉折一下、叶尖下垂，两面都有。每片 8 个三角"""
    d = unit(d); s_ = unit(np.cross(d, up)); n = np.cross(s_, d); t = p + d * L_ - n * L_ * .20; q0 = lambda k, a, sg: p + d * L_ * k + s_ * w * a * sg + n * (w * a * .42 - L_ * .20 * k * k); l, l2, r, r2 = q0(.28, .92, 1), q0(.68, .78, 1), q0(.28, .92, -1), q0(.68, .78, -1); fs = []; u = unit(n + np.array([0, .4, 0]))
    for T in ([p, t, l2, l], [p, r, r2, t]) if LEAF_HI[0] else ([p, t, (l + l2) / 2 + s_ * w * .12], [p, (r + r2) / 2 - s_ * w * .12, t]):
        A = mk(np.array(T)); nn = A[0, 3:6]; nn = nn if nn @ n > 0 else -nn; A = A if newell(A[:, :3]) @ n > 0 else A[::-1].copy(); A[:, 3:6] = unit(nn * .6 + u * .4); A[:, 6:8] = [[0, 0], [.03, 0], [.03, .03], [0, .03]][:len(A)]; B = A[::-1].copy(); B[:, 3:6] *= -1; fs += [Face(A, lay, seed, 'dry'), Face(B, lay, seed, 'dry')]
    return fs
GREEN = [(FABRIC, sd(1, .3)), (FABRIC, sd(1, .9)), (PLASTIC, sd(6, .1)), (PLASTIC, sd(6, .5)), (PLASTIC, sd(6, .95)), (PAINT, sd(1, .9))]
def shrub(r, base, H, spread, n1=5, n2=4, leaves=7, L_=.06, r0=.012, trunk=.35, wid=.36):
    """灌木：主干 → 分枝 → 细枝，叶子只长在细枝上、互生，朝外朝上"""
    base = np.array(base, float); wood, lf = [], []; top = base + (r.uniform(-.03, .03), H, r.uniform(-.03, .03)); mid = base + (top - base) * .5 + r.normal(size=3) * .02; wood.append(tube(spl([base, mid, top], 3), np.linspace(r0, r0 * .3, 7), 5, WOOD, sd(4)))
    P0 = spl([base, mid, top], 8)
    for i in range(n1):
        t = trunk + (1 - trunk) * (i + r.uniform(.1, .7)) / n1; p = P0[int(t * (len(P0) - 1))]; a = i * 2.4 + r.uniform(-.5, .5); out = np.array([math.cos(a), 0, math.sin(a)]); ln = spread * (1.15 - .55 * t) * r.uniform(.75, 1.15); up_ = r.uniform(.5, 1.1); q1 = p + out * ln * .55 + (0, ln * .45 * up_, 0); q2 = p + out * ln * .9 + (0, ln * 1.0 * up_, 0); B = spl([p, q1, q2], 2); wood.append(tube(B, np.linspace(r0 * .5, r0 * .18, len(B)), 3, WOOD, sd(4), ends=False))
        for j in range(n2):
            u = .22 + .78 * (j + r.uniform(0, .6)) / n2; s0 = B[min(len(B) - 1, int(u * (len(B) - 1)))]; da = unit(out * r.uniform(.5, 1) + np.array([-out[2], 0, out[0]]) * r.uniform(.3, .9) * (1 if j % 2 else -1) + (0, r.uniform(-.1, .9), 0)); tl = spread * r.uniform(.35, .6); s1 = s0 + da * tl + (0, -.05 * tl, 0); wood.append(tube([s0, s1], [r0 * .22, r0 * .10], 3, WOOD, sd(4), ends=False))
            for k in range(leaves):
                q = s0 + (s1 - s0) * (k + .8) / leaves; side = np.cross(da, (0, 1, 0)); dr = unit(da * .55 + unit(side) * (1 if k % 2 else -1) * r.uniform(.5, 1.) + (0, r.uniform(-.15, .45), 0)) if k < leaves - 1 else da; ly, se = GREEN[int(r.integers(len(GREEN)))] if r.random() > .05 else (FABRIC, sd(6, r.random())); lf += leaf(q, dr, unit(np.array([r.normal() * .35, 1, r.normal() * .35])), L_ * r.uniform(.7, 1.2), L_ * wid * r.uniform(.8, 1.1), ly, se)
    return wood + [Comp(lf, False, False)]

def drink(x, y, z, bottle, r, em=.5, n=12, k=None, seed=None):
    """样品饮料：铝罐或塑料瓶，标签绕瓶身半圈一张"""
    k = pack(int(r.integers(15)) if k is None else k, em).rect; R_, h = (.0325, .205) if bottle else (.033, r.choice([.122, .168])); cap = sd(int(r.choice([0, 3, 4, 6]))); liq = sd(int(r.choice([0, 5, 7, 2, 6])))
    P = [(0, 0), (R_, .003), (R_, h * .30), (R_, h * .74), (.0135, h * .90), (.0155, h * .93), (.0155, h), (0, h)] if bottle else [(0, 0), (.029, 0), (R_, .010), (R_, h - .012), (.027, h), (.025, h - .003), (0, h - .003)]
    lab = 2 if bottle else 2; out = []
    for q in range(len(P) - 1):
        c = lathe([P[q], P[q + 1]], (x, y, z), n=n, lay=PLASTIC if bottle else CAR, seed=(cap if q >= 5 else liq) if bottle else sd(2), em=em * .8)
        if q == lab:
            for i, f in enumerate(c.f):
                if len(f.A) < 4: continue
                f.lay = SIGN; u0 = (i * 2 / n + .5) % 1; f.A[:, 6] = [k[0] + (k[2] - k[0]) * u for u in (u0, u0 + 2 / n, u0 + 2 / n, u0)]; f.A[:, 7] = [k[3], k[3], k[1], k[1]]; f.A[:, 10] = em
        out.append(c)
    return out
def front_only(cs): return [Comp([f for c in cs for f in c.f if f.A[:, 5].mean() > -.35], False, False)]
def vending(name='vending', c=sd(3), rs=5, hot0=6):
    """三层真样品，里面藏着罐子，砸开会滚出来"""
    A = Asset(name); w, h, d = .5, 1.83, .36; g = dict(seed=c); r = np.random.default_rng(rs)
    lo = [box(-w, w, .08, .92, -d, .20, PAINT, .02, flat='+y', **g).split('y', [.4]), box(-.47, .47, .0, .08, -.3, .28, PAINT, 0, seed=DG)] + [box(s_ * (w - .02), s_ * (w + .002), .5 + i * .05, .515 + i * .05, -.2, .02, PLASTIC, 0, seed=sd(2)) for s_ in (-1, 1) for i in range(5)] + [box(-.42, .42, .14, .62, .16, .205, RUBBER, 0)]
    up = [box(-w, w, .92, h, -d, .20, PAINT, .02, flat='-y', **g).split('y', [1.4])] + [box(x - .02, x + .02, .95, 1.5, -d - .01, -d, RUBBER, 0) for x in (-.3, -.1, .1, .3)] + [box(-.42, .42, 1.55, 1.75, -d - .004, -d, PLASTIC, 0, {'-z': sub('p_recycle', 0, .55, 1, .95, 0)}, seed=WH_)]
    A.proto('body', 'prop', 'steel', lo + up, .8, 'box', 2, mass=205, groups=[lo, up])
    fz = .36; y0, y1 = .76, 1.73; fr = [box(-w, w, .69, y0, .20, fz, PAINT, .008, **g), box(-w, w, y1, h, .20, fz, PAINT, .015, **g), card([(-w + .06, y1 + .022, fz + .002), (w - .06, y1 + .022, fz + .002), (w - .06, h - .022, fz + .002), (-w + .06, h - .022, fz + .002)], sub('h_vend', 0, 0, .5, .48, .5)), box(-w, -w + .05, y0, y1, .20, fz, PAINT, .008, flat='+y -y', **g), box(w - .05, w, y0, y1, .20, fz, PAINT, .008, flat='+y -y', **g), box(-w + .05, w - .05, y0, y1,   .20, .215, BLANK, 0, em=1.)]; mid = []
    for k in range(3):  # 三层样品：搁板、价签条、按钮
        yy = y0 + .055 + k * .315; mid.append(box(-w + .05, w - .05, yy - .055, yy, .215, .325, PLASTIC, .003, seed=sd(1), em=.12)); n = 9; q = 0
        for i in range(n):
            if q == 0: q = int(r.integers(1, 3)); bt = r.random() < (.75 if k else .35); pk = int(r.integers(15)); st = r.bit_generator.state
            r2 = np.random.default_rng(); r2.bit_generator.state = st; x = -.40 + i * .1; mid += front_only(drink(x, yy + .001, .27, bt, r2, em=.36, k=pk)); q -= 1; hot = k == 0 and i >= hot0; pr = int(r.choice([0, 1, 2])) if not hot else 3; mid += [box(x - .017, x + .017, yy - .049, yy - .033, .325, .331, PLASTIC, .002, seed=sd(3 if hot else 4), em=.7), card([(x - .022, yy - .027, .3258), (x + .022, yy - .027, .3258), (x + .022, yy - .006, .3258), (x - .022, yy - .006, .3258)], sub('h_vend', .008 + pr * .0825, .58, .084 + pr * .0825, .94, .5))]
    mid.append(box(-.44, .44, y1 - .012, y1, .215, .24, BLANK, 0, em=1.)); fz2 = fz - .02
    low = [box(-w, w, .12, .69, .20, fz2, PAINT, .012, **g), box(-.36, .2, .19, .44, fz2, fz2 + .012, PLASTIC, .008, seed=sd(2)), box(-.32, .16, .21, .42, fz2 + .012, fz2 + .017, PLASTIC, .006, seed=sd(1)), box(-.31, .15, .385, .398, fz2 + .017, fz2 + .032, PLASTIC, .004, seed=sd(2)), box(.26, .44, .34, .665, fz2, fz2 + .014, PAINT, .008, seed=GY), box(.285, .415, .565, .645, fz2 + .014, fz2 + .018, PLASTIC, .002, seed=sd(2)), card([(.295, .580, fz2 + .0185), (.405, .580, fz2 + .0185), (.405, .635, fz2 + .0185), (.295, .635, fz2 + .0185)], sub('h_vend', .012, .58, .078, .94, .35)), box(.295, .355, .500, .515, fz2 + .014, fz2 + .020, RUBBER, 0), cyl((.39, .505, fz2 + .014), (.39, .505, fz2 + .032), .014, 10, CAR, seed=sd(2)), box(.285, .345, .37, .47, fz2 + .014, fz2 + .022, PLASTIC, .003, {'+z': pack(5, .2)}, seed=sd(2)), box(.36, .42, .40, .46, fz2 + .014, fz2 + .026, PLASTIC, .004, seed=sd(4)),
           lathe([(.055, 0), (.058, .006), (.045, .008), (.040, -.012), (0, -.014)], (.35, .24, fz2), 'z', 12, CAR, sd(2)).detail(), box(-.42, -.12, .52, .62, fz2, fz2 + .002, PLASTIC, 0, {'+z': sub('h_street', .01, .53, .49, .97, .0)}, seed=WH_), box(.02, .14, .50, .62, fz2, fz2 + .002, PLASTIC, 0, {'+z': sub('s_roadsigns', .012, .012, .488, .488, .0)}, seed=WH_), cyl((.46, 1.0, fz), (.46, 1.0, fz + .012), .016, 10, CAR, seed=sd(2)), box(.44, .47, .85, .95, fz, fz + .012, PLASTIC, .004, seed=sd(2))]
    A.proto('door', 'prop', 'steel', fr + mid + low, .5, 'box', 3, mass=62, groups=[fr, mid, low]); A.put('body'); A.put('door'); ib = 0
    A.proto('g_front', 'glass', 'glass', pane(-w + .05, w - .05, y0, y1, fz - .008), .1, 'none'); A.put('g_front')
    A.proto('can', 'prop', 'steel', [k.detail() if i else k for i, k in enumerate(drink(0, -.06, 0, False, np.random.default_rng(3), 0., 10, 6))], .05, 'hull', 0, mass=.38, brk='keep'); A.protos['can'].comps[0].body = True
    for i, (x, y, z) in enumerate(((-.3, .5, -.1), (-.12, .55, 0), (.05, .45, -.12), (.2, .6, .02), (.32, .5, -.15), (-.2, .3, .0), (.1, .28, -.05))): j = A.put('can', (x, y, z), R=rot('z', 90) @ rot('x', i * 50)); A.link(0, j, 1.5)
    A.lights = [dict(pos=[0, 1.3, .9], color=[.92, .97, 1], intensity=10, range=4)]; return A

BAGS = None
FILM = lambda i: (i + .985) / 8   # 塑料层的种子小数大于 .97 = 半透的薄膜：COLOR_0.g 当"里面的东西贴得多紧"用（渲染 material.ts 认这个）
def film(name, sdc, both=False, y0=0.):
    """布料模拟出来的袋子（assets-src/skyline/bag_sim.py 写的 bags.npz）。每个顶点带法线和贴紧程度"""
    global BAGS
    if BAGS is None: BAGS = np.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bags.npz'))
    V, N, F, C = (BAGS[f'{name}_{k}'].astype(float) for k in 'vnfc'); F = F.astype(int); F = F[(V[F][:, :, 1] > -.012).all(1)] if name.endswith('_t') else F; V = V.copy(); V[:, 1] -= V[F][:, :, 1].min() - y0; fs = []   # 破袋上撕下来的小片掉没了，不要
    G = np.zeros_like(V); g_ = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); [np.add.at(G, F[:, k], g_) for k in range(3)]; G /= np.linalg.norm(G, axis=1, keepdims=True) + 1e-12; G *= np.sign((G * N).sum(1, keepdims=True) + 1e-9); N = G * .7 + N * .3; N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9   # 减面后的网格自己的法线为主，细网格的褶皱掺一点
    for t in F:
        P = V[t]
        if np.linalg.norm(newell(P)) < 1e-9: continue
        w = np.arctan2(P[:, 0], P[:, 2]); w = np.where(w < w.max() - math.pi, w + 2 * math.pi, w)
        A = mk(P, N[t]); g = newell(P); A = A if g @ N[t].sum(0) > 0 else A[::-1].copy(); o = slice(None) if g @ N[t].sum(0) > 0 else slice(None, None, -1); A[:, 6] = w[o] * .28; A[:, 7] = -P[o, 1] + .35 * np.hypot(P[o, 0], P[o, 2]); k = C[t][o];   # 绕着袋子展开，花纹才连得上
        A[:, 9] = k * .8; fs.append(Face(A, PLASTIC, sdc, 'film'))
        if both: B = A[::-1].copy(); B[:, 3:6] *= -1; fs.append(Face(B, PLASTIC, sdc, 'film'))
    c = Comp(fs, False); return c
def wad(r, R_, lay=FABRIC, seed=sd(0)):
    """团成一团的纸、塑料膜"""
    n, m = 9, 6; P = np.array([[R_ * (1 + r.uniform(-.28, .18)) * np.array([math.sin(math.pi * i / m) * math.cos(2 * math.pi * (j + .5 * (i % 2)) / n), .82 * math.cos(math.pi * i / m), math.sin(math.pi * i / m) * math.sin(2 * math.pi * (j + .5 * (i % 2)) / n)]) for j in range(n)] for i in range(m + 1)]); P[0] = P[0].mean(0); P[-1] = P[-1].mean(0); fs = []
    for i in range(m):
        for j in range(n):
            k = (j + 1) % n
            for T in ([P[i, j], P[i, k], P[i + 1, j]], [P[i, k], P[i + 1, k], P[i + 1, j]]):
                T = np.array(T); g = newell(T)
                if np.linalg.norm(g) > 1e-7: fs.append(T if g @ T.mean(0) > 0 else T[::-1])
    return soup(smooth(fs, 24), lay, seed)
def spill(name, seed, sdc):
    """重击就破：瘪下去的破袋子，加漏出来的纸盒、塑料瓶、铝罐、便当盒、团成球的纸"""
    def brk(p, _):
        r = np.random.default_rng(seed); c0 = p.c; put = lambda comps, t, R=None, box=1.: seal(p, [f for c in comps for f in (c.xf(R if R is not None else np.eye(3), np.array(t) - c0)).f], box); h0 = p.half[1] * 2
        put([film(name + '_t', sdc, True)], (0, .002, 0), None, .82)
        w, h, d = r.uniform(.09, .13), r.uniform(.05, .08), r.uniform(.07, .1); k = sd(4 if r.random() < .6 else 6, r.uniform(.2, .8)); bx = [box(-w, w, -h, h, -d, d, FABRIC, .004, {'+z': pack(int(r.integers(12, 20)), 0.)}, seed=k), card([(-w, h, d), (w, h, d), (w * .9, h + .05, d + .07), (-w * .9, h + .05, d + .07)], FABRIC, None, k, both=True), card([(-w, h + .0012, -.022), (w, h + .0012, -.022), (w, h + .0012, .022), (-w, h + .0012, .022)][::-1], PLASTIC, None, sd(2))]
        put(bx, (-.08, h0 * .42, .05), rot('y', r.uniform(0, 180)) @ rot('x', r.uniform(-30, 30)), .9)
        for i, (b, x, y, z) in enumerate(((True, .10, .30, -.04), (True, .02, .45, -.10), (False, .12, .5, .06))): put([q.xf(None, (0, -.09 if b else -.06, 0)) for q in drink(0, 0, 0, b, r, em=0., n=9)], (x, h0 * y, z), rot('z', r.uniform(40, 140)) @ rot('y', r.uniform(0, 360)), .95)
        put([box(-.105, .105, -.022, .022, -.075, .075, PLASTIC, .006, {'+y': pack(int(r.integers(15)), 0.)}, seed=sd(5)), box(-.108, .108, .016, .021, -.078, .078, PLASTIC, 0, seed=sd(0))], (-.10, h0 * .5, -.09), rot('x', r.uniform(-50, 50)) @ rot('z', r.uniform(-60, 60)), .9)
        for i in range(3): put([wad(r, r.uniform(.035, .062), *((FABRIC, sd(0, .3 + .2 * i)) if i < 2 else (PLASTIC, sd(0))))], (r.uniform(-.12, .12), h0 * r.uniform(.25, .7), r.uniform(-.12, .12)), None, .9)
        ms = [.35, .5, .06, .05, .04, .12, .02, .02, .015]; tot = sum(ms)
        for c, m in zip(p.chunks, ms): c['vol'] = m / tot
    return brk
def trash():
    A = Asset('trash'); sp = [('bag_a', FILM(0), 3), ('bag_b', FILM(7), 8), ('bag_c', FILM(2), 13)]
    for n, k, s_ in sp:
        A.proto(n, 'prop', 'plastic', [film(n, k)], .5, 'hull', 9, mass=4.5, brk=spill(n, s_, k)); pr = A.protos[n]
        pr.lowf = lambda p, n=n, k=k: [f for f in film(n + '_l', k).xf(None, -p.c).f]
    r = np.random.default_rng(3); cb = []; y = 0
    for i in range(8):  # 压扁的纸箱：两层面纸夹瓦楞，摞得不齐
        h = r.uniform(.010, .022); t, u, a = r.uniform(-.03, .03), r.uniform(-.03, .03), r.uniform(-5, 5); w, dd = r.uniform(.28, .36), r.uniform(.22, .27); s_ = sd(4 if r.random() < .75 else 6, r.uniform(.1, .9)); cb += [k.xf(rot('y', a), (t, y, u)) for k in (box(-w, w, 0, h, -dd, dd, FABRIC, 0, {'+x': SHUTTER, '-x': SHUTTER}, seed=s_), box(-w, w, h, h + .0015, -.004, .004, PLASTIC, 0, seed=sd(2)))]; y += h + .003
    cb += [card([(-.12, y + .0005, .16), (.12, y + .0005, .16), (.12, y + .0005, .04), (-.12, y + .0005, .04)], pack(18, 0.)), tube([(-.37, y * .4, 0), (-.365, y + .004, .0), (.365, y + .004, .0), (.37, y * .4, 0)], .004, 4, PLASTIC, WH_), tube([(0, y * .4, -.28), (0, y + .004, -.272), (0, y + .004, .272), (0, y * .4, .28)], .004, 4, PLASTIC, WH_)]
    A.proto('cardboard', 'prop', 'wood', cb, .15, 'box', 3, mass=6, cap=FABRIC); A.protos['cardboard'].cells = 1
    # 每袋各是一个物体（split_trash 另写成单件资产），所以彼此不能叠进去；一袋搁在纸箱上
    for n, x, z, yw in (('bag_a', -.56, .06, 10), ('bag_b', 0, 0, 80), ('bag_c', -.28, -.50, 200), ('bag_a', .56, -.08, 140), ('bag_b', .26, -.56, 30), ('bag_c', -.82, -.42, 300)): A.put(n, (x, 0, z), yw)
    bake0 = A.bake
    def bake(**k):   # 烘完把同一点在各个三角形上的遮蔽抹平，不然一片片三角形明暗不一
        bake0(**k)
        for n in ('bag_a', 'bag_b', 'bag_c'):
            fs = A.protos[n].faces(); V = np.concatenate([f.A for f in fs]); _, inv = np.unique(np.round(V[:, :3], 4), axis=0, return_inverse=True); inv = inv.reshape(-1); cnt = np.bincount(inv); M = np.stack([np.bincount(inv, V[:, c]) / cnt for c in (8, 9, 11)], 1)[inv]; o = 0
            for f in fs: f.A[:, [8, 9, 11]] = M[o:o + len(f.A)]; o += len(f.A)
    A.bake = bake
    A.put('bag_a', (.05, .168, .62), 250); A.put('cardboard', (.02, 0, .62), 12); return A
def split_trash():
    """把 trash.json 里的四种件各写一份单件资产，共用 trash.glb：trash_a、trash_b、trash_c、trash_box"""
    d = os.environ.get('CITY_OUT') or os.path.join(ROOT, 'public/assets/city'); J = json.load(open(os.path.join(d, 'trash.json')))
    for p, n in (('bag_a', 'trash_a'), ('bag_b', 'trash_b'), ('bag_c', 'trash_c'), ('cardboard', 'trash_box')): h = J['protos'][p]['half']; json.dump(dict(name=n, glb='trash.glb', size=[round(2 * x, 4) for x in h], protos={p: J['protos'][p]}, pieces=[dict(p=p, t=[0, h[1], 0], floor=0)], links=[]), open(os.path.join(d, n + '.json'), 'w'), separators=(',', ':'))

def bicycle():
    A = Asset('bicycle'); fr = sd(4); R_ = .33; wb = .55; AL = lambda pts, r, n=6: tube(pts, r, n, CAR, sd(2))
    def whl():
        t = [lathe([(R_ - .034, -.016), (R_ - .012, -.021), (R_, -.006), (R_, .006), (R_ - .012, .021), (R_ - .034, .016)], (0, R_, 0), 'x', 24, RUBBER), lathe([(R_ - .034, .016), (R_ - .050, .009), (R_ - .050, -.009), (R_ - .034, -.016)], (0, R_, 0), 'x', 24, CAR, sd(2)), cyl((-.045, R_, 0), (.045, R_, 0), .018, 8, CAR, seed=sd(2))]
        for i in range(16): a = i * 2 * math.pi / 16; s_ = (-1) ** i; t.append(tube([(.03 * s_, R_ + .02 * math.sin(a + .9), .02 * math.cos(a + .9)), (0, R_ + (R_ - .045) * math.sin(a), (R_ - .045) * math.cos(a))], .0016, 3, CAR, sd(2), ends=False))
        t.append(box(-.008, .008, R_ + .20, R_ + .26, -.012, .012, PLASTIC, .003, seed=sd(5)))
        for q in t: q.body = True
        return t
    T = lambda pts, r, lay=PAINT, s_=fr, n=8: tube(pts, r, n, lay, s_); fender = lambda a0, a1, zc: [Comp([f for f in lathe([(R_ + .018, -.030), (R_ + .031, -.012), (R_ + .031, .012), (R_ + .018, .030)], (0, R_, zc), 'x', 32, CAR, sd(2)).f if a0 < math.degrees(math.atan2(f.A[:, 1].mean() - R_, f.A[:, 2].mean() - zc)) % 360 < a1], False, False)]
    A.proto('wheel', 'prop', 'steel', whl(), .4, 'box', 1, mass=1.6, bend=35)
    hd = np.array([0, .82, .40]); bb = np.array([0, .29, -.08]); st = np.array([0, .72, -.22]); ra = np.array([0, R_, -wb]); fa = np.array([0, R_, wb]); hb = lambda s_: spl([hd + (0, .2, -.05), hd + (s_ * .10, .205, -.03), hd + (s_ * .20, .235, -.07), hd + (s_ * .255, .22, -.16), hd + (s_ * .272, .20, -.27)], 4)
    f = [T(spl([hd, (0, .55, .22), (0, .34, .03), bb], 4), .021), T([bb, st + (0, .04, -.02)], .016), T([hd + (0, .07, -.02), hd - (0, .1, -.03)], .021)] + [T([bb + (s_ * .03, 0, 0), ra + (s_ * .06, 0, 0)], .009, n=5) for s_ in (-1, 1)] + [T([st, ra + (s_ * .06, 0, 0)], .008, n=5) for s_ in (-1, 1)]
    f += [AL([hd - (0, .1, -.03), fa + (0, .37, -.06), fa + (s_ * .05, .2, -.02), fa + (s_ * .05, 0, 0)], .012) for s_ in (-1, 1)] + [AL([hd, hd + (0, .2, -.06)], .012)] + [AL(hb(s_), .011, 7) for s_ in (-1, 1)] + [T([hb(s_)[-5], hb(s_)[-1] - (0, .004, .03)], .017, RUBBER, .5) for s_ in (-1, 1)] + [AL(spl([hb(s_)[-6] + (-s_ * .01, -.01, .02), hb(s_)[-4] + (-s_ * .03, -.02, .04), hb(s_)[-2] + (-s_ * .035, -.035, .03)], 3), .005, 4) for s_ in (-1, 1)]
    f += [T(spl([hb(s_)[-6] + (0, -.01, .03), hd + (s_ * .08, .10, .12), hd + (0, -.08, .06)], 4), .003, RUBBER, .5, 4) for s_ in (-1, 1)] + [lathe([(.022, 0), (.026, .010), (.018, .022), (0, .026)], hb(1)[-8] + (0, .012, 0), n=8, lay=CAR, seed=sd(2))]
    f += [AL([st, st + (0, .16, -.03)], .013), sloft([(0, .895, -.40, .085, .024), (0, .905, -.37, .105, .036), (0, .900, -.31, .095, .036), (0, .900, -.24, .045, .026), (0, .895, -.16, .022, .018), (0, .888, -.13, .012, .010)], 10, RUBBER, .5, .8, 60)] + [lathe([(.022, 0), (.022, .05)], (s_ * .05, .84, -.37), n=6, lay=CAR, seed=sd(2)) for s_ in (-1, 1)]
    f += fender(35, 190, wb) + fender(-10 % 360, 361, -wb) + fender(0, 196, -wb) + [sloft([(.062, .36, -.62, .010, .014), (.062, .36, -.58, .012, .045), (.062, .33, -.30, .012, .075), (.062, .30, -.02, .012, .105), (.062, .29, .02, .010, .06)], 8, PAINT, fr, .9, 60), cyl((.05, .29, -.08), (.058, .29, -.08), .085, 18, CAR, seed=sd(2))] + [AL([(s_ * .06, .29, -.08), (s_ * .1, .29 + s_ * .02, -.08), (s_ * .1, .29 - s_ * .16, -.08 + s_ * .02)], .008, 5) for s_ in (-1, 1)] + [box(s_ * .1 + s_ * .005, s_ * .1 + s_ * .085, .28 - s_ * .16, .3 - s_ * .16, -.1 + s_ * .02, -.04 + s_ * .02, RUBBER, .004) for s_ in (-1, 1)]
    bz, by = .62, .74; f += [box(-.17, .17, by - .005, by, bz - .13, bz + .13, CAR, 0, seed=sd(2))] + [AL([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), (x0, y, z0)], .005, 4) for y, x0, x1, z0, z1 in ((by, -.15, .15, bz - .11, bz + .11), (by + .12, -.17, .17, bz - .13, bz + .13), (by + .24, -.19, .19, bz - .15, bz + .16))]
    f += [tube([(x, by, z0), (x * 1.2, by + .24, z1)], .0025, 3, CAR, sd(2), ends=False) for x in np.linspace(-.15, .15, 9) for z0, z1 in ((bz - .11, bz - .15), (bz + .11, bz + .16))] + [tube([(s_ * .15, by, z), (s_ * .19, by + .24, z * 1.04 - .02)], .0025, 3, CAR, sd(2), ends=False) for s_ in (-1, 1) for z in np.linspace(bz - .08, bz + .08, 5)] + [AL([(s_ * .08, by, bz - .06), fa + (s_ * .055, .02, .0)], .006, 5) for s_ in (-1, 1)]
    zr = -wb - (R_ + .031) * math.cos(math.radians(14)); yr = R_ + (R_ + .031) * math.sin(math.radians(14)); f += [AL([ra + (s_ * .06, 0, 0), ra + (s_ * .07, .40, -.05)], .006, 5) for s_ in (-1, 1)] + [AL([(s_ * .07, R_ + .40, -wb - .24), (s_ * .07, R_ + .40, -wb + .20), (0, .74, -.24)], .006, 5) for s_ in (-1, 1)] + [AL([(-.07, R_ + .40, z), (.07, R_ + .40, z)], .005, 4) for z in (-wb - .24, -wb - .1, -wb + .05, -wb + .18)] + [AL([ra + (-.07, 0, 0), (-.13, .015, -wb - .16)], .009, 5), box(-.022, .022, yr - .02, yr + .035, zr - .026, zr - .004, PLASTIC, .005, seed=sd(3)), box(-.010, .010, yr - .03, yr + .01, zr - .006, zr + .010, CAR, 0, seed=sd(2)), lathe([(0, -.02), (.018, -.02), (.030, .02), (.033, .035), (.028, .037), (.020, .020), (0, .016)], (0, .62, wb + .07), 'z', 12, CAR, sd(2)), AL([(0, .62, wb + .05), (0, .66, wb - .04)], .006, 5), box(-.05, .05, .52, .60, -.262, -.254, PLASTIC, .003, {'-z': pack(25, 0.)}, seed=WH_)]
    for q in f: q.body = True
    def tint(s2):   # 换一种车架漆
        o = [q.copy() for q in f]
        for q in o:
            q.body = True
            for x in q.f: x.seed = s2 if x.lay == PAINT and abs(x.seed - fr) < 1e-6 else x.seed
        return o
    fb, fc = tint(sd(3)), tint(sd(0)); A.proto('frame', 'prop', 'steel', f, .6, 'box', 2, mass=15, bend=22); A.proto('frame_b', 'prop', 'steel', fb, .6, 'box', 2, mass=15, bend=22); A.proto('frame_c', 'prop', 'steel', fc, .6, 'box', 2, mass=15, bend=22); A.alias = [('bicycle' + k, {'frame': 'frame' + k}) for k in ('_b', '_c')]; A.put('frame'); A.put('wheel', (0, 0, wb)); A.put('wheel', (0, 0, -wb)); return A

def planter():
    LEAF_HI[0] = False
    A = Asset('planter'); w, d, h = .8, .28, .5; t = .07; k = dict(lay=CON, bev=.018)
    P = [box(-w, w, 0, h, d - t, d, **k).split('x', [-.3, .3]).split('y', [.18]), box(-w, w, 0, h, -d, -d + t, **k).split('x', [-.3, .3]).split('y', [.18]), box(-w, -w + t, 0, h, -d + t, d - t, **k), box(w - t, w, 0, h, -d + t, d - t, **k), box(-w + t, w - t, .02, .08, -d + t, d - t, CON, 0), box(-w - .012, w + .012, h - .09, h - .02, d, d + .012, CON, .005).detail(), box(-w - .012, w + .012, h - .09, h - .02, -d - .012, -d, CON, .005).detail()]
    A.proto('pot', 'prop', 'concrete', P, .9, 'box', 7, amp=.02); r = np.random.default_rng(6); so = box(-w + t, w - t, .08, h - .05, -d + t, d - t, SOIL, .0).split('x', [0]); pl = []
    for i, x in enumerate(np.linspace(-.60, .60, 6)): pl += shrub(r, (x, h - .06, r.uniform(-.05, .05)), r.uniform(.22, .36), r.uniform(.17, .22), 7, 4, 5, .062, .008, .06, .40)
    A.proto('plant', 'prop', 'soil', [so] + pl, .2, 'box', 4, mass=95, cap=SOIL); A.put('pot'); A.put('plant'); return A
def pots():
    LEAF_HI[0] = True
    """店门口一排盆栽：两株高的、一株大的、两盆矮的"""
    A = Asset('pots'); r = np.random.default_rng(8)
    def pot(R_, H_, c, pl): return [lathe([(0, .0), (R_ * .72, 0), (R_ * .97, H_ * .82), (R_ * 1.06, H_ * .84), (R_ * 1.08, H_ + .012), (R_ * 1.02, H_ + .02), (R_ * .92, H_ + .012), (R_ * .88, H_ - .03), (0, H_ - .025)], n=18, lay=PLASTIC, seed=c), lathe([(R_ * .88, H_ - .028), (0, H_ - .018)], n=10, lay=SOIL).detail()] + [q.detail() for q in pl]
    A.proto('pot_a', 'prop', 'plastic', pot(.15, .26, sd(7), shrub(r, (0, .23, 0), .66, .22, 11, 4, 5, .072, .012, .20, .30)), .15, 'hull', 0, mass=9, brk='keep')
    lo_ = [q for i in range(5) for q in shrub(r, (.05 * math.cos(i * 1.26), .14, .05 * math.sin(i * 1.26)), r.uniform(.10, .16), .09, 3, 2, 4, .042, .005, .1, .42)]; fl = []
    for i in range(16): a, q = r.uniform(0, 6.28), r.uniform(.03, .13); p = np.array([q * math.cos(a), .14 + r.uniform(.10, .19), q * math.sin(a)]); fl += [f for k in range(5) for f in leaf(p, np.array([math.cos(k * 1.257), .35, math.sin(k * 1.257)]), np.array([0, 1., 0]), .020, .008, PLASTIC, sd(3 if i % 3 else 5))][:]
    A.proto('pot_b', 'prop', 'plastic', pot(.13, .16, sd(2), lo_ + [Comp(fl, False, False)]), .15, 'hull', 0, mass=4, brk='keep'); A.proto('pot_c', 'prop', 'plastic', pot(.19, .34, sd(3), shrub(r, (0, .31, 0), .78, .30, 12, 4, 6, .084, .015, .18, .32)), .15, 'hull', 0, mass=14, brk='keep')
    for n, x, z, yw in (('pot_c', -.62, 0, 0), ('pot_b', -.24, .06, 40), ('pot_a', .1, -.02, 100), ('pot_b', .42, .05, 200), ('pot_a', .76, .0, 250)): A.put(n, (x, 0, z), yw)
    return A

def scooter():
    """配送小摩托：曲面护腿板、挡泥板、侧盖，灯碗加罩，后货架上绑着箱子"""
    A = Asset('scooter'); c, dk = sd(5), sd(2); R_ = .215; wb = .62; wr = -.56; AL = lambda pts, r, n=7: tube(pts, r, n, CAR, sd(2)); K = lambda pts, r, n=7: tube(pts, r, n, PAINT, sd(5)); P = lambda *a, **k: sloft(*a, **{**dict(lay=CAR, seed=c), **k})
    def whl():
        t = [lathe([(R_ - .072, -.032), (R_ - .022, -.046), (R_ - .004, -.026), (R_, -.010), (R_, .010), (R_ - .004, .026), (R_ - .022, .046), (R_ - .072, .032)], (0, R_, 0), 'x', 22, RUBBER), lathe([(R_ - .072, .032), (R_ - .082, .030), (R_ - .088, .010), (.07, .014), (.055, .034), (0, .036)], (0, R_, 0), 'x', 20, CAR, sd(2)), lathe([(0, -.036), (.055, -.034), (.07, -.014), (R_ - .088, -.010), (R_ - .082, -.030), (R_ - .072, -.032)], (0, R_, 0), 'x', 20, CAR, sd(2))] + [box(-.012, .016, R_ - .020, R_ + .020, .055, R_ - .085, CAR, .006, seed=sd(2)).xf(None, (0, -R_, 0)).xf(rot('x', a), (0, R_, 0)) for a in range(0, 360, 72)]
        for q in t: q.body = True
        return t
    A.proto('wheel', 'prop', 'plastic', whl(), .5, 'box', 0, mass=5, brk='keep')
    # 护腿板：弯的薄壳；中间前面板；脚踏板
    sh = []; ys_ = np.linspace(.27, .98, 7)
    def pt(y, u, d): t = (y - .27) / .71; w = .155 + .055 * math.sin(math.pi * min(1, t * 1.05)) - .05 * t ** 3; return np.array([u * w, y, .40 - .10 * t - .05 * u * u + d + .02 * math.sin(math.pi * t)])
    us = np.linspace(-1, 1, 7)
    for d, fl_ in ((.0, False), (-.022, True)):
        for y0, y1 in zip(ys_[:-1], ys_[1:]):
            for a, b in zip(us[:-1], us[1:]): q = np.array([pt(y0, a, d), pt(y0, b, d), pt(y1, b, d), pt(y1, a, d)]); sh.append(q[::-1] if fl_ else q)
    ed = [(pt(ys_[0], u, 0), pt(ys_[0], u, -.022)) for u in us] + [(pt(y, 1, 0), pt(y, 1, -.022)) for y in ys_[1:]] + [(pt(ys_[-1], u, 0), pt(ys_[-1], u, -.022)) for u in us[::-1][1:]] + [(pt(y, -1, 0), pt(y, -1, -.022)) for y in ys_[::-1][1:]]; sh += [np.array([a[0], a[1], b[1], b[0]]) for a, b in zip(ed[:-1], ed[1:])]
    f = [soup(smooth(sh, 40), CAR, c), P([(0, .34, .475, .02, .03), (0, .40, .47, .055, .07), (0, .62, .44, .075, .20), (0, .74, .40, .070, .24), (0, .78, .345, .05, .20)], 12), sloft([(0, .275, .37, .10, .025), (0, .27, .30, .165, .032), (0, .265, 0, .16, .032), (0, .27, -.20, .13, .035)], 12, PLASTIC, dk, .5)] + [box(-.12, .12, .300, .306, z, z + .012, RUBBER, 0) for z in np.linspace(-.14, .27, 9)]
    # 前挡泥板、后车身、座垫
    f += [Comp([q for q in lathe([(R_ + .025, -.066), (R_ + .045, -.040), (R_ + .052, 0), (R_ + .045, .040), (R_ + .025, .066)], (0, R_, wb), 'x', 28, CAR, c).f if 22 < math.degrees(math.atan2(q.A[:, 1].mean() - R_, q.A[:, 2].mean() - wb)) % 360 < 172], False)]; f.append(Comp([Face((lambda B: (B.__setitem__((slice(None), slice(3, 6)), -B[:, 3:6]), B)[1])(q.A[::-1].copy()), PLASTIC, dk) for q in f[-1].f], False))
    f += [P([(0, .44, -.14, .10, .10), (0, .52, -.20, .125, .17), (0, .56, -.38, .145, .18), (0, .60, -.58, .150, .15), (0, .64, -.74, .125, .10), (0, .66, -.84, .07, .05)], 12, e=.62), sloft([(0, .735, -.10, .08, .025), (0, .755, -.16, .125, .045), (0, .765, -.34, .145, .050), (0, .785, -.44, .145, .052), (0, .800, -.60, .130, .050), (0, .795, -.68, .09, .035)], 10, FABRIC, sd(5), .6, 60), tube([(-.135, .742, -.18), (-.148, .755, -.40), (-.132, .782, -.62)], .004, 4, PLASTIC, sd(7)), tube([(.135, .742, -.18), (.148, .755, -.40), (.132, .782, -.62)], .004, 4, PLASTIC, sd(7))] + [sloft([(s_ * .146, .55, -.30, .004, .02), (s_ * .150, .56, -.38, .008, .07), (s_ * .153, .59, -.56, .008, .06), (s_ * .145, .62, -.70, .004, .02)], 8, PLASTIC, dk) for s_ in (-1, 1)]
    # 车把、整流罩、灯碗
    f += [P([(0, 1.02, .425, .075, .070), (0, 1.02, .40, .098, .088), (0, 1.03, .33, .11, .085), (0, 1.045, .25, .075, .05)], 14, e=.7), lathe([(.078, -.004), (.082, .012), (.074, .018), (.066, .010), (.036, -.012), (0, -.014)], (0, 1.02, .425), 'z', 18, CAR, sd(2)).detail(), lathe([(.030, -.012), (.028, .004), (0, .012)], (0, 1.02, .425), 'z', 10, BLANK, .5, .0).detail(), sloft([(0, 1.09, .27, .05, .012), (0, 1.105, .31, .065, .018), (0, 1.10, .35, .05, .012)], 10, PLASTIC, dk)] + [AL(spl([(s_ * .06, 1.045, .30), (s_ * .20, 1.055, .29), (s_ * .33, 1.045, .22)], 4), .011) for s_ in (-1, 1)] + [tube([(s_ * .24, 1.053, .27), (s_ * .345, 1.043, .212)], .017, 8, RUBBER) for s_ in (-1, 1)] + [AL(spl([(s_ * .20, 1.045, .30), (s_ * .27, 1.04, .30), (s_ * .34, 1.03, .265)], 3), .005, 4) for s_ in (-1, 1)] + [pillow(s_ * .135, .985, .40, .030, .024, .030, PLASTIC, sd(5), .8, 10, 6) for s_ in (-1, 1)]
    f += [tube(spl([(s_ * .17, 1.05, .29), (s_ * .22, 1.15, .28), (s_ * .245, 1.235, .265)], 3), .006, 5, PLASTIC, dk) for s_ in (-1, 1)] + [pillow(s_ * .255, 1.285, .265, .068, .048, .018, PLASTIC, dk, .75, 14, 6) for s_ in (-1, 1)] + [pillow(s_ * .255, 1.285, .255, .060, .041, .012, CAR, sd(2), .75, 12, 4) for s_ in (-1, 1)]
    # 前叉、发动机、排气、货架
    f += [K([(0, .98, .33), (0, .66, .43), (0, .50, .47)], .022)] + [K([(s_ * .066, .52, .47), (s_ * .070, R_, wb)], .018) for s_ in (-1, 1)] + [K([(-.066, .52, .47), (.066, .52, .47)], .020), sloft([(-.03, .30, -.24, .05, .06), (-.03, .30, -.30, .10, .10), (-.03, .28, -.44, .11, .10), (-.06, .24, -.60, .07, .055), (-.07, .22, -.66, .04, .035)], 12, PAINT, sd(7), .7), tube(spl([(.05, .28, -.28), (.13, .18, -.34), (.145, .20, -.52)], 4), .016, 7, CAR, sd(2)), sloft([(.150, .20, -.50, .026, .026), (.150, .205, -.54, .046, .046), (.150, .24, -.82, .050, .050), (.150, .25, -.86, .030, .030)], 12, CAR, sd(3), 1.), K([(-.10, .22, -.30), (-.18, .012, -.36)], .011)]
    f += [K([(s_ * .10, .60, -.66), (s_ * .13, .795, -.72), (s_ * .13, .800, -1.02)], .010) for s_ in (-1, 1)] + [K([(-.13, .798, z), (.13, .798, z)], .008) for z in (-.72, -.86, -1.0)] + [K([(s_ * .12, .56, -.72), (s_ * .13, .795, -.98)], .008) for s_ in (-1, 1)]
    f += [box(-.085, .085, .56, .625, -.885, -.850, PLASTIC, .010, seed=sd(3), em=.05), pillow(-.115, .60, -.83, .028, .022, .028, PLASTIC, sd(5), .8, 10, 6), pillow(.115, .60, -.83, .028, .022, .028, PLASTIC, sd(5), .8, 10, 6), sloft([(0, .53, -.80, .07, .012), (0, .50, -.90, .075, .010), (0, .40, -1.0, .075, .008)], 8, PLASTIC, dk), box(-.090, .090, .40, .515, -.985, -.980, PLASTIC, .002, {'-z': sub('h_plates', .256, .02, .494, .48, .05)}, seed=WH_).xf(rot('x', 0), (0, .0, -.012))]
    for q in f: q.body = True
    A.proto('frame', 'prop', 'steel', f, .7, 'hull', 2, mass=74, bend=18); bx = [box(-.21, .21, .815, 1.2, -1.03, -.61, PLASTIC, .035, seed=WH_), box(-.216, .216, 1.2, 1.245, -1.036, -.604, PLASTIC, .016, seed=sd(3)), box(-.06, .06, 1.17, 1.215, -1.050, -1.034, PLASTIC, .006, seed=dk).detail(), box(-.21, .21, .812, .83, -1.036, -.604, PLASTIC, .006, seed=dk).detail()] + [box(s_ * .2101, s_ * .2115, .90, 1.10, -.98, -.66, PLASTIC, 0, {'+x': sub('h_noren', .35, 0, 1, 1, 0), '-x': sub('h_noren', .35, 0, 1, 1, 0)}, seed=WH_) for s_ in (-1, 1)] + [box(-.15, .15, .92, 1.08, -1.0318, -1.0305, PLASTIC, 0, {'-z': sub('h_noren', .35, 0, 1, 1, 0)}, seed=WH_)]
    A.proto('box', 'prop', 'plastic', bx, .3, 'box', 3, mass=6); A.put('frame'); A.put('box'); A.put('wheel', (0, 0, wb)); A.put('wheel', (0, 0, wr)); return A

def lamp():
    A = Asset('lamp'); foot(A, 0, 0, .24)
    A.proto('pole', 'column', 'steel', [cyl((0, .015, 0), (0, .035, 0), .19, 12, PAINT, seed=GP), lathe([(.0, .03), (.13, .03), (.13, .75), (.115, .8), (.082, .84), (.078, 4.0), (.055, 8.1), (0, 8.1)], n=12, lay=PAINT, seed=GP), box(-.05, .05, .25, .6, .122, .136, PAINT, .004, seed=GP)] + bolts(.16), 2.6, 'hull', 3, mass=165, bend=20)
    ph = np.linspace(0, math.pi / 2, 5); arm = [(0, 7.75 + .45 * math.sin(t), .45 * (1 - math.cos(t))) for t in ph] + [(0, 8.24, 1.5)]
    A.link(1, 2, 25.); A.proto('head', 'prop', 'steel', [tube([(0, 7.6, 0)] + arm, .036, 7, PAINT, GP), box(-.14, .14, 8.19, 8.27, 1.35, 2.05, PAINT, .025, {'-y': PAINT}, seed=GP), box(-.11, .11, 8.182, 8.19, 1.45, 2.0, BLANK, 0, {'-y': S(None, 1., BLANK, [0, 0, .2, .5])}, seed=.1), box(-.05, .05, 8.27, 8.3, 1.4, 1.6, PAINT, .01, seed=GP)], .8, 'box', mass=16)
    A.proto('banner', 'prop', 'fabric', [tube([(0, 5.6, -.07), (0, 5.6, -.62)], .012, 5, PAINT, GP), tube([(0, 4.55, -.07), (0, 4.55, -.62)], .012, 5, PAINT, GP), box(-.004, .004, 4.57, 5.58, -.6, -.1, FABRIC, 0, {'+x': sub('p_travel', 0, 0, 1, 1, .0), '-x': sub('p_travel', 0, 0, 1, 1, .0)}, seed=WH_)], .1, mass=2)
    A.put('pole'); A.put('head'); A.put('banner'); A.lights = [dict(pos=[0, 8.15, 1.72], color=[1, .86, .68], intensity=90, range=16)]; return A

def signal(name, sx):
    A = Asset(name); foot(A, 0, 0, .26)
    A.proto('pole', 'column', 'steel', [cyl((0, .015, 0), (0, .04, 0), .22, 12, PAINT, seed=BE), lathe([(.095, .04), (.092, 3.), (.075, 6.3), (.05, 6.34), (0, 6.35)], n=12, lay=PAINT, seed=BE), box(-.13, .13, 1.35, 1.95, .08, .3, PAINT, .015, seed=BE), box(-.07, .07, .95, 1.2, .08, .17, PLASTIC, .012, {'+z': sub('s_signal', .53, .54, .97, .72, 0)}, seed=sd(5)), cyl((0, 1.0, .17), (0, 1.0, .185), .022, 8, PLASTIC, seed=sd(3))] + bolts(.18), 2.6, 'hull', 3, mass=190, bend=20)
    X = lambda v: v * sx; cx = 3.3; L_ = [cx - .43, cx, cx + .43] if sx > 0 else [-cx - .43, -cx, -cx + .43]; yh = 5.35
    vis = lambda x, y, z, r, d: [Comp([f for f in tube([(x, y, z), (x, y, z + d)], r, 12, PAINT, DG, ends=False).f if f.A[:, 1].mean() > y - r * .35], False, False)]
    arm = [tube([(0, 5.95, 0), (X(1.2), 5.93, 0), (X(4.0), 5.78, 0)], [.045, .042, .034], 7, PAINT, BE), tube([(X(.05), 5.3, 0), (X(1.3), 5.9, 0)], .024, 6, PAINT, BE), box(-.12, .12, 5.8, 6.05, -.1, .1, PAINT, .01, seed=BE)] + [box(x - .02, x + .02, yh + .2, 5.84, -.02, .02, PAINT, 0, seed=BE) for x in (X(cx - .35), X(cx + .35))]
    a = sorted((X(cx - .68), X(cx + .68))); arm += [box(a[0], a[1], yh - .23, yh + .23, -.06, .06, PAINT, .03, seed=DG)]
    for j, x in enumerate(L_): arm.append(lathe([(.165, .06), (.165, .075), (.15, .08)], (x, yh, 0), 'z', 14, PAINT, DG)); arm.append(disc(x, yh, .078, .15, sub('s_signal', .01 + .25 * j, .26, .25 + .25 * j, .5, 0))); arm += vis(x, yh, .07, .162, .16)
    c = X(1.75); arm += [box(c - .8, c + .8, 5.3, 5.66, -.02, .02, PAINT, .006, {'+z': sub('h_street', 0, 0, .5, .5, .12)}, seed=sd(7))] + [box(x - .012, x + .012, 5.66, 5.92, -.012, .012, GALV, 0) for x in (c - .5, c + .5)]
    A.proto('arm', 'prop', 'steel', arm, 1.1, 'box', 3, mass=48, bend=30)
    p = [box(-.19, .19, 2.42, 3.18, .13, .31, PAINT, .02, seed=DG), box(-.03, .03, 2.5, 2.56, .05, .14, PAINT, 0, seed=BE), box(-.03, .03, 3.04, 3.1, .05, .14, PAINT, 0, seed=BE)]
    for y, u in ((2.62, .01), (2.98, .26)): p += [box(-.13, .13, y - .13, y + .13, .31, .316, PLASTIC, 0, {'+z': sub('s_signal', u + .01, .76, u + .23, .98, 0)}, seed=sd(2)), box(-.16, .16, y + .14, y + .15, .31, .43, PAINT, 0, seed=DG), box(-.165, -.155, y - .13, y + .15, .31, .4, PAINT, 0, seed=DG), box(.155, .165, y - .13, y + .15, .31, .4, PAINT, 0, seed=DG)]
    A.proto('ped', 'prop', 'steel', p, .7, 'box', mass=11); A.put('pole'); A.put('arm'); A.put('ped')
    A.lights = [dict(pos=[L_[0], yh, .085], color=[.1, 1, .75], intensity=0, range=8), dict(pos=[L_[1], yh, .085], color=[1, .7, .1], intensity=0, range=8), dict(pos=[L_[2], yh, .085], color=[1, .15, .08], intensity=0, range=8), dict(pos=[0, 2.62, .32], color=[.1, 1, .75], intensity=0, range=5), dict(pos=[0, 2.98, .32], color=[1, .15, .08], intensity=0, range=5)]; A.extra['lampR'] = .148; return A
def disc(x, y, z, r, face, n=14):
    t = np.arange(n) * 2 * math.pi / n; P = np.stack([x + r * np.cos(t), y + r * np.sin(t), np.full(n, z)], 1); a = face.rect; A = mk(P, em=face.em); A[:, 6] = a[0] + (a[2] - a[0]) * (.5 + .5 * np.cos(t)); A[:, 7] = a[1] + (a[3] - a[1]) * (.5 - .5 * np.sin(t)); return Comp([Face(A, SIGN, .5)], False, False)

def guardrail():
    A = Asset('guardrail', [2.0, 1.0, .12]); [foot(A, x, 0, .11, d=.4) for x in (-.5, .5)]; R = [tube([(x, .015, 0), (x, .8, 0)], .032, 8, PAINT, GP) for x in (-.5, .5)]
    R += [tube([(-.97, .82, 0), (.97, .82, 0)], .03, 8, PAINT, GP), tube([(-.97, .3, 0), (.97, .3, 0)], .017, 6, PAINT, GP), tube([(-.97, .58, 0), (.97, .58, 0)], .017, 6, PAINT, GP)] + [tube([(x, .3, 0), (x, .82, 0)], .009, 4, PAINT, GP, ends=False) for x in np.linspace(-.84, .84, 13) if min(abs(x - .5), abs(x + .5)) > .05]
    R += [lathe([(.0, 0), (.06, 0), (.055, .02), (.034, .03)], (x, .012, 0), n=10, lay=PAINT, seed=GP) for x in (-.5, .5)]
    for q in R: q.body = True
    A.proto('fence', 'prop', 'steel', R, .8, 'box', mass=24); A.put('fence'); return A

def tiger(r, y0=.6, y1=1.8, m=4):
    """电杆根部的虎纹带"""
    q = sub('s_signal', .53, .78, .97, .97, 0).rect; out = []
    for k in range(m):
        a, b = y0 + (y1 - y0) * k / m, y0 + (y1 - y0) * (k + 1) / m; c = lathe([(r(a) + .005, a), (r(b) + .005, b)], n=14, lay=SIGN)
        for i, f in enumerate(c.f): u0, u1 = (i % 7) / 7, (i % 7 + 1) / 7; f.A[:, 6] = [q[0] + (q[2] - q[0]) * u for u in (u0, u1, u1, u0)]; f.A[:, 7] = [q[3], q[3], q[1], q[1]]
        c.thin = True; out.append(c.detail())
    return out
def utility_pole():
    A = Asset('utility_pole'); foot(A, 0, 0, .3, d=.6); H_ = [0.015, 4.2, 8.4, 12.4]; r = lambda y: .175 - .0062 * y
    for i, nm in enumerate(('low', 'mid', 'top')):
        a, b = H_[i], H_[i + 1]; c = [cyl((0, a, 0), (0, b, 0), r(a), 14, CON, r1=r(b), cap=BROKEN).split('y', [a + .5, (a + b) / 2])]; bars = [((r(b) * .62 * math.cos(t), a + .02, r(b) * .62 * math.sin(t)), (r(b) * .62 * math.cos(t), b - .02, r(b) * .62 * math.sin(t))) for t in np.arange(6) * math.pi / 3]; ex = []
        if i == 0: ex = tiger(r) + [box(-.11, .11, 2.1, 2.42, r(2.2) - .02, r(2.2) + .005, PLASTIC, 0, {'+z': sub('s_utility', .53, .67, .95, .95, 0)}, seed=WH_).detail()]
        ex += [tube([(s_ * r(y), y, 0), (s_ * (r(y) + .13), y, 0)], .009, 4, GALV) for k, y in enumerate(np.arange(max(a, 2.6) + .2, b, .45)) for s_ in ((-1) ** k,)]
        A.proto(nm, 'column', 'concrete', c + ex, 2.2, 'hull', 5, bars, [((x, b - .04, z), (x, b + .12, z)) for (x, _, z) in [bars[0][1], bars[2][1], bars[4][1]]] if i < 2 else [], bar_r=.007, amp=.04, mass=[640, 480, 300][i], cells=4); A.put(nm)
    ins = lambda x, y, z: lathe([(.012, y - .06), (.02, y), (.05, y + .01), (.045, y + .04), (.028, y + .05), (.045, y + .07), (.03, y + .1), (0, y + .11)], (x, 0, z), n=8, lay=PLASTIC, seed=WH_)
    arm = lambda y, l: [box(-.04 + .13, .04 + .13, y - .04, y + .04, -l, l, GALV, .006), tube([(.13, y - .02, l * .6), (.05, y - .5, 0)], .014, 4, GALV), tube([(.13, y - .02, -l * .6), (.05, y - .5, 0)], .014, 4, GALV), box(-.12, .12, y - .05, y - .01, -.14, .14, GALV, 0)] + [ins(.13, y + .1, z) for z in (-l * .9, -l * .1, l * .75)]
    A.proto('arm_a', 'prop', 'steel', arm(11.7, .95), .9, mass=26); A.proto('arm_b', 'prop', 'steel', arm(10.6, .8) + [box(.05, .3, 9.5, 9.9, -.12, .12, PAINT, .01, seed=GY)], .9, mass=34); A.put('arm_a'); A.put('arm_b')
    tr = [lathe([(0, 8.3), (.26, 8.3), (.27, 8.33), (.27, 9.1), (.25, 9.16), (0, 9.2)], (0, 0, .52), n=16, lay=PAINT, seed=GY)] + [box(x - .012, x + .012, 8.4, 9.05, .5 + .26, .5 + .33, PAINT, 0, seed=GY) for x in np.linspace(-.12, .12, 5)] + [ins(x, 9.24, .52) for x in (-.13, .13)] + [box(-.05, .05, y, y + .06, .1, .3, GALV, 0) for y in (8.45, 8.95)] + [tube([(-.13, 9.34, .52), (-.3, 9.6, .4), (.1, 10.5, .2)], .008, 4, RUBBER), tube([(.13, 9.34, .52), (.4, 9.3, .3), (.35, 8.5, .05), (.2, 7.2, 0)], .01, 4, RUBBER)]
    A.proto('trafo', 'prop', 'steel', tr, .8, 'hull', mass=290); A.put('trafo')
    A.proto('box', 'prop', 'plastic', [box(-.6, .6, 6.6, 6.82, -.32, -.18, RUBBER, .03), tube([(-1.4, 6.7, -.25), (1.4, 6.72, -.25)], .03, 6, RUBBER), tube([(-.4, 6.78, -.25), (0, 7.1, -.2), (.5, 6.75, -.25)], .012, 4, RUBBER), box(-.04, .04, 6.66, 6.74, -.19, -.1, GALV, 0)], .3, mass=12); A.put('box')
    A.extra['wires'] = [[.13, 11.92, z] for z in (-.855, -.095, .7125)] + [[.13, 10.82, z] for z in (-.72, -.08, .6)] + [[0, 6.71, -.25]]; return A

def cone():
    A = Asset('cone'); rd = sd(3); A.proto('cone', 'prop', 'plastic', [box(-.19, .19, 0, .035, -.19, .19, PLASTIC, .012, seed=rd), lathe([(.145, .035), (.14, .06), (.108, .25), (.1, .3, PLASTIC, 0, WH_), (.083, .4), (.066, .5, PLASTIC, 0, WH_), (.055, .565), (.032, .69), (.02, .7), (0, .7)], n=18, lay=PLASTIC, seed=rd)], .3, 'hull', mass=1.6); A.put('cone'); return A

def stand_sign():
    A = Asset('stand_sign')   # 面板换五家店，同一个 GLB
    for k, c in (('', 'p_stand'), ('_b', 'p_hair'), ('_c', 'p_karaoke'), ('_d', 'p_highball'), ('_e', 'p_izakaya')): A.proto('box' + k, 'sign', 'plastic', [q.xf(t=(0, .72, 0)) for q in signbox(.5, 1.0, .2, c, 1. if k != '_e' else .7, PAINT, DG)], .25, 'box', mass=13)
    A.alias = [('stand_sign' + k, {'box': 'box' + k}) for k in ('_b', '_c', '_d', '_e')]
    A.proto('base', 'prop', 'steel', [box(-.27, .27, .07, .12, -.2, .2, PAINT, .01, seed=DG), box(-.2, .2, .12, .22, -.04, .04, PAINT, 0, seed=DG)] + [cyl((x - .015, .035, z), (x + .015, .035, z), .035, 10, RUBBER) for x in (-.23, .23) for z in (-.16, .16)] + [box(x - .02, x + .02, .03, .07, z - .01, z + .01, GALV, 0) for x in (-.23, .23) for z in (-.16, .16)] + [tube([(.2, .1, -.2), (.35, .012, -.3), (.6, .01, -.7)], .008, 4, RUBBER)], .5, 'box', mass=15); A.put('box'); A.put('base'); A.lights = [dict(pos=[0, .8, .6], color=[1, .75, .6], intensity=8, range=3.5)]; return A

def phone_booth():
    A = Asset('phone_booth'); w = .46; h = 2.25; g = sd(7); A.proto('base', 'prop', 'concrete', [box(-w - .05, w + .05, -.2, .08, -w - .05, w + .05, CON, .015)], 3., 'box', 4); A.put('base', anchored=True)
    p = [box(x, x + .05, .08, h, z, z + .05, CAR, .006, seed=sd(2)) for x in (-w, w - .05) for z in (-w, w - .05)] + [box(-w + .05, w - .05, y, y + .05, z, z + .04, CAR, 0, seed=sd(2)) for y in (.08, .95, h - .05) for z in (-w,)] + [box(x, x + .04, y, y + .05, -w + .05, w - .05, CAR, 0, seed=sd(2)) for y in (.08, .95, h - .05) for x in (-w, w - .04)]
    A.proto('frame', 'prop', 'steel', p, .8, 'box', mass=85); A.proto('roof', 'sign', 'steel', [box(-w - .06, w + .06, h, h + .22, -w - .06, w + .06, PAINT, .03, {'+z': sub('s_utility', 0, .02, 1, .3, .85), '-z': sub('s_utility', 0, .02, 1, .3, .85), '+x': sub('s_utility', 0, .02, 1, .3, .85), '-x': sub('s_utility', 0, .02, 1, .3, .85)}, seed=GP), box(-.3, .3, h - .012, h, -.12, .12, PLASTIC, 0, {'-y': S(None, 1., BLANK, [0, 0, .6, .2])}, seed=WH_)], .6, 'box', mass=32)
    A.proto('door', 'prop', 'steel', [box(-w + .055, -w + .095, .1, h - .06, w - .035, w, CAR, .004, seed=sd(2)), box(w - .095, w - .055, .1, h - .06, w - .035, w, CAR, .004, seed=sd(2))] + [box(-w + .095, w - .095, y, y + .05, w - .035, w, CAR, 0, seed=sd(2)) for y in (.1, .95, h - .11)] + [tube([(w - .12, .98, w), (w - .12, .98, w + .05), (w - .12, 1.3, w + .05), (w - .12, 1.3, w)], .01, 5, CAR, sd(2))], .4, 'box', mass=18)
    ph = [box(-.17, .17, 1.0, 1.46, -w + .08, -w + .3, PLASTIC, .025, seed=sd(6)), box(-.05, .14, 1.12, 1.3, -w + .3, -w + .305, CAR, .0, seed=sd(2)), box(-.12, .12, 1.36, 1.42, -w + .3, -w + .304, BLANK, 0, em=.5), box(-.15, -.09, 1.06, 1.4, -w + .3, -w + .36, PLASTIC, .02, seed=sd(6)), tube([(-.12, 1.08, -w + .33), (-.2, .9, -w + .32), (0, .95, -w + .3), (.05, 1.02, -w + .28)], .008, 5, CAR, sd(2)), box(-.35, .35, .93, .97, -w + .06, -w + .4, CAR, .008, seed=sd(2)), box(.2, .33, .97, 1.16, -w + .1, -w + .2, WOOD, .004, seed=sd(3))]
    A.proto('phone', 'prop', 'plastic', ph, .4, 'box', mass=17)
    for n in ('frame', 'roof', 'door', 'phone'): A.put(n)
    for n, x, z, ax in (('g_back', 0, -w + .02, 'z'), ('g_left', -w + .02, 0, 'x'), ('g_right', w - .02, 0, 'x'), ('g_door', 0, w - .018, 'z')): A.proto(n, 'glass', 'glass', [c.xf(None, (x, 0, z)) for c in pane(-w + .05, w - .05, .13, h - .05, 0, ax=ax)], .1, 'none'); A.put(n)
    A.proto('sticker', 'prop', 'plastic', [box(-.16, .16, 1.42, 1.58, w - .017, w - .016, PLASTIC, 0, {'+z': sub('s_utility', 0, .02, 1, .3, .1), '-z': sub('s_utility', 0, .02, 1, .3, .1)}, seed=WH_)], .05, 'none', 0, mass=.03, brk='keep'); A.link(A.put('sticker'), len(A.pieces) - 2, .5)
    A.lights = [dict(pos=[0, 2.1, 0], color=[.9, 1, .95], intensity=10, range=3.5)]; return A

def dist_box():
    A = Asset('dist_box'); A.proto('base', 'prop', 'concrete', [box(-.6, .6, -.2, .12, -.27, .27, CON, .015)], 3., 'box', 4); A.put('base', anchored=True)
    A.proto('cab', 'prop', 'steel', [box(-.56, .56, .12, 1.45, -.23, .23, PAINT, .015, seed=BE).split('y', [.5]), box(-.6, .6, 1.45, 1.5, -.27, .27, PAINT, .012, seed=BE)], .9, 'box', mass=165); A.put('cab')
    for i in (0, 1):
        x = -.54 + i * .545; A.proto(f'door{i}', 'prop', 'steel', [box(x, x + .535, .16, 1.42, .232, .25, PAINT, .006, seed=BE)] + [box(x + .1, x + .43, .3 + j * .035, .31 + j * .035, .25, .262, PAINT, 0, seed=BE) for j in range(6)] + [box(x + (.44 if i == 0 else .06), x + (.48 if i == 0 else .1), .8, .95, .25, .275, GALV, .004), box(x + .14, x + .4, 1.0, 1.17, .2505, .253, PLASTIC, 0, {'+z': sub('s_utility', .05, .67, .47, .95, 0) if i else sub('p_live', 0, .1, 1, .9, 0)}, seed=WH_)], .4, 'box', mass=17); A.put(f'door{i}')
    return A

def bus_stop():
    A = Asset('bus_stop'); A.proto('base', 'prop', 'concrete', [cyl((0, 0, 0), (0, .16, 0), .3, 16, CON, bev=.02)], 1.5, 'box', 4); A.put('base')
    p = [tube([(0, .16, -.02), (0, 2.75, -.02)], .03, 8, GALV), box(-.24, .24, .95, 1.75, 0, .05, PAINT, .008, {'+z': sub('p_timetable', 0, 0, 1, .84, .0)}, seed=WH_), box(-.26, .26, .93, 1.77, -.012, 0, GALV, .004)]
    for q in p: q.body = True
    A.proto('post', 'prop', 'steel', p, .8, 'box', mass=19); A.put('post'); r = .28
    A.proto('disc', 'sign', 'steel', [cyl((0, 2.42, -.0), (0, 2.42, .03), r, 24, PAINT, seed=WH_), disc(0, 2.42, .031, r, S('s_busstop', .25), 24), disc(0, 2.42, .031, r, S('s_busstop', .25), 24).xf(rot('y', 180), (0, 0, .03))], .3, 'box', mass=5); A.put('disc')
    pf = spl([(.215, .395), (.19, .425), (.08, .412), (-.08, .408), (-.165, .440), (-.205, .54), (-.225, .68), (-.245, .82)], 2); bn = []  # 一次压出来的塑料座壳，中间略凹、边上翻
    for i in range(3):
        x0 = .60 + i * .52; us = np.linspace(0, 1, 7); tg = np.gradient(pf, axis=0); nm = np.stack([-tg[:, 1], tg[:, 0]], 1) / np.linalg.norm(tg, axis=1)[:, None]; nm = nm * np.sign(nm[len(pf) // 3, 1] or 1); pt = lambda u, k, t: (lambda o: np.array([x0 + .48 * u, pf[k][1] + nm[k][1] * o, pf[k][0] + nm[k][0] * o]))(.035 * (2 * u - 1) ** 4 - t); Q = []
        for k in range(len(pf) - 1):
            for u, v in zip(us[:-1], us[1:]): Q += [np.array([pt(u, k, 0), pt(v, k, 0), pt(v, k + 1, 0), pt(u, k + 1, 0)]), np.array([pt(u, k + 1, .012), pt(v, k + 1, .012), pt(v, k, .012), pt(u, k, .012)])]
        ed = [(u, 0) for u in us] + [(1, k) for k in range(1, len(pf))] + [(u, len(pf) - 1) for u in us[::-1][1:]] + [(0, k) for k in range(len(pf) - 1)[::-1]]; Q += [np.array([pt(*a_, .012), pt(*b_, .012), pt(*b_, 0), pt(*a_, 0)]) for a_, b_ in zip(ed[:-1], ed[1:])]
        bn += [soup(smooth(Q, 45), PLASTIC, sd(4)), box(x0 + .14, x0 + .34, .37, .40, -.10, .10, PAINT, .004, seed=DG)] + [cyl((x0 + .24 + q, .411, .0), (x0 + .24 + q, .417, .0), .011, 6, CAR, seed=sd(2)).detail() for q in (-.07, .07)]
    leg = [k for x in (.80, 2.00) for k in (tube(spl([(x, .02, .20), (x, .10, .13), (x, .35, .02)], 4), .020, 7, PAINT, DG), tube(spl([(x, .02, -.24), (x, .10, -.15), (x, .35, -.02)], 4), .020, 7, PAINT, DG), box(x - .03, x + .03, 0, .02, .17, .24, RUBBER, .004), box(x - .03, x + .03, 0, .02, -.28, -.21, RUBBER, .004))]
    up = lambda f: f.A[:, 1].mean() > .445 and f.A[:, 2].mean() < -.1; seat = [Comp([f for f in c.f if not up(f)], c.convex, c.body) for c in bn]; back = [Comp([f for f in c.f if up(f)], False, c.body) for c in bn]   # 椅面和靠背分成两件：碰撞盒各归各，东西才放得上椅面
    A.proto('bench', 'prop', 'plastic', [c for c in seat if c.f] + [box(.55, 2.18, .33, .37, -.03, .03, PAINT, .006, seed=DG)] + leg, .5, 'box', 3, mass=30); A.put('bench'); A.proto('back', 'prop', 'plastic', [c for c in back if c.f], .5, 'box', 3, mass=8); A.link(A.put('back'), 3, 3.); return A

def road_sign():
    A = Asset('road_sign'); foot(A, 0, 0, .13); p = [tube([(0, .015, 0), (0, 3.2, 0)], .03, 8, PAINT, WH_)]
    for q in p: q.body = True
    A.proto('post', 'prop', 'steel', p, .9, 'box', mass=14); A.put('post')
    for n, y, u, v in (('no_park', 2.85, 0, 0), ('limit', 2.2, .5, 0)): A.proto(n, 'sign', 'steel', [cyl((0, y, .035), (0, y, .045), .3, 20, GALV), disc(0, y, .0455, .3, sub('s_roadsigns', u + .012, v + .012, u + .488, v + .488, .0), 20), box(-.04, .04, y - .03, y + .03, -.0, .035, GALV, 0)], .3, 'box', mass=3); A.put(n)
    return A

def crates():
    """店门口的啤酒箱、酒瓶、折叠水桶"""
    A = Asset('crates'); Y, R_, B = sd(5), sd(3), sd(4)
    def crate(c, bt):
        w, d, h = .22, .175, .30; k = [box(-w, w, 0, .02, -d, d, PLASTIC, .004, seed=c)]
        for s_ in (-1, 1): k += [box(-w, w, y0, y1, s_ * d, s_ * (d - .014), PLASTIC, .004, seed=c) for y0, y1 in ((.02, .11), (.21, h))] + [box(s_ * w, s_ * (w - .014), y0, y1, -d + .014, d - .014, PLASTIC, 0, seed=c) for y0, y1 in ((.02, .13), (.20, h))] + [box(x - .012, x + .012, .11, .21, s_ * d, s_ * (d - .012), PLASTIC, 0, seed=c) for x in (-.208, -.07, .07, .208)] + [box(s_ * w, s_ * (w - .012), .13, .20, z - .012, z + .012, PLASTIC, 0, seed=c) for z in (-.15, .15)]
        for i in range(5):
            for j in range(4):
                if (i * 7 + j * 3 + bt) % 5 < bt: x, z = -.17 + i * .085, -.128 + j * .085; k.append(lathe([(.031, .022), (.031, .18), (.013, .235), (.013, .285), (0, .287)], (x, 0, z), n=5, lay=PLASTIC, seed=sd(6 if (i + j) % 2 else 2)))
        return k
    A.proto('crate_y', 'prop', 'plastic', crate(Y, 4), .3, 'box', mass=11); A.proto('crate_r', 'prop', 'plastic', crate(R_, 2), .3, 'box', mass=6)
    for n, x, y, z, yw in (('crate_y', -.25, 0, 0, 4), ('crate_y', -.24, .302, .01, -3), ('crate_r', -.26, .604, 0, 6), ('crate_r', .26, 0, .02, 92), ('crate_y', .25, .302, .01, 88)): A.put(n, (x, y, z), yw)
    keg = lathe([(0, .02), (.17, .02), (.175, .05), (.19, .07), (.19, .12), (.175, .14), (.175, .34), (.19, .36), (.19, .41), (.175, .43), (.17, .5), (.14, .5), (.13, .46), (.03, .47), (.03, .5), (0, .5)], n=20, lay=CAR, seed=sd(2)); A.proto('keg', 'prop', 'steel', [keg], .8, 'hull', mass=14); A.put('keg', (.72, 0, -.02)); A.put('keg', (.70, .485, .0), 30)
    A.proto('bucket', 'prop', 'plastic', [lathe([(0, .01), (.10, .0), (.14, .26), (.15, .265), (.15, .28), (.135, .28), (.098, .02), (0, .02)], n=16, lay=PLASTIC, seed=B), tube([(-.145, .27, 0), (-.1, .14, .1), (.1, .14, .1), (.145, .27, 0)], .003, 3, GALV), tube([(.05, .02, 0), (-.12, 1.15, -.06)], .011, 6, WOOD, sd(1))], .2, 'hull', mass=1.6); A.put('bucket', (-.72, 0, .12), 20); return A

def nobori():
    """布旗：注水底座加旗杆"""
    A = Asset('nobori'); A.proto('base', 'prop', 'plastic', [cyl((0, 0, 0), (0, .11, 0), .19, 16, PLASTIC, seed=sd(0), bev=.02), cyl((0, .11, 0), (0, .2, 0), .035, 8, PLASTIC, seed=sd(0))], .4, 'box', mass=13); A.put('base'); P = [tube([(0, .12, 0), (0, 2.45, 0)], .013, 6, PLASTIC, sd(0)), tube([(0, 2.38, 0), (.56, 2.38, 0)], .008, 5, PLASTIC, sd(0))]
    n = 8   # 布面换六家店
    for k, cn in (('', 'v_ramen'), ('_b', 'v_izakaya'), ('_c', 'v_karaoke'), ('_d', 'v_yakiniku'), ('_e', 'v_drug'), ('_f', 'v_fortune')):
        a = ATLAS[cn]; ys_ = np.linspace(.5, 2.36, n + 1); xs_ = np.linspace(.02, .54, 4); g = lambda x, y: .035 * math.sin(y * 4.2 + x * 5) * (x / .54); fs = []
        for i in range(n):
            for j in range(3):
                q = [(xs_[j], ys_[i]), (xs_[j + 1], ys_[i]), (xs_[j + 1], ys_[i + 1]), (xs_[j], ys_[i + 1])]; N = []
                for x, y in q: e = .01; N.append(unit([-(g(x + e, y) - g(x - e, y)) / (2 * e), -(g(x, y + e) - g(x, y - e)) / (2 * e), 1]))
                U = [[a[0] + (a[2] - a[0]) * (x - .02) / .52, a[3] - (a[3] - a[1]) * (y - .5) / 1.86] for x, y in q]; F = mk([(x, y, g(x, y)) for x, y in q], np.array(N), U, .05); fs.append(Face(F, SIGN, .5)); B = F[::-1].copy(); B[:, 3:6] *= -1; fs.append(Face(B, SIGN, .5))
        cl = Comp(fs, False)
        A.proto('flag' + k, 'prop', 'fabric', [q.copy() for q in P] + [cl], .1, 'box', mass=1.1)
    A.alias = [('nobori' + k, {'flag': 'flag' + k}) for k in ('_b', '_c', '_d', '_e', '_f')]; A.put('flag'); return A

def postbox():
    """虚构邮筒：红色立式双投口"""
    A = Asset('postbox'); rd = sd(3); A.proto('foot', 'prop', 'concrete', [box(-.24, .24, -.25, .06, -.2, .2, CON, .012)], 3., 'box', 3); A.put('foot', anchored=True)
    b = [box(-.1, .1, .06, .62, -.09, .09, PAINT, .012, seed=rd), box(-.3, .3, .62, 1.32, -.23, .23, PAINT, .03, seed=rd), box(-.32, .32, 1.32, 1.37, -.25, .25, PAINT, .012, seed=rd), box(-.24, -.02, 1.14, 1.19, .228, .24, RUBBER, 0), box(.02, .24, 1.14, 1.19, .228, .24, RUBBER, 0), box(-.25, -.01, 1.19, 1.215, .23, .27, PAINT, .004, seed=rd), box(.01, .25, 1.19, 1.215, .23, .27, PAINT, .004, seed=rd), box(-.22, .22, .72, 1.02, .23, .238, PAINT, .004, seed=rd), box(-.17, .17, .80, .905, .238, .241, PLASTIC, 0, {'+z': sub('p_timetable', .0, .845, 1, 1, 0)}, seed=WH_), cyl((.18, .87, .238), (.18, .87, .25), .016, 8, GALV)]
    A.proto('body', 'prop', 'steel', b, 1., 'box', mass=58); A.put('body'); return A

def recycle_bin():
    """贩卖机旁的瓶罐回收箱"""
    A = Asset('recycle_bin'); g = [box(-.29, .29, .02, 1.05, -.27, .27, PLASTIC, .03, {'+z': PLASTIC}, seed=sd(4)), box(-.30, .30, 1.05, 1.1, -.28, .28, PLASTIC, .015, seed=sd(1)), box(-.24, .24, .16, .98, .272, .275, PLASTIC, 0, {'+z': sub('p_recycle', 0, 0, 1, .96, 0)}, seed=WH_)]
    g += [lathe([(.075, 0), (.082, .012), (.068, .016), (.066, .0)], (x, .72, .276), 'z', 14, PLASTIC, sd(1)) for x in (-.115, .115)] + [box(x - .03, x + .03, 0, .02, z - .03, z + .03, RUBBER, 0) for x in (-.24, .24) for z in (-.22, .22)]
    A.proto('bin', 'prop', 'plastic', g, .3, 'box', mass=12); A.put('bin')
    can = [lathe([(0, 0), (.028, 0), (.033, .008), (.033, .108), (.026, .12), (0, .118)], n=10, lay=PAINT, seed=sd(3))]; A.proto('can', 'prop', 'steel', can, .05, 'hull', mass=.05); A.put('can', (.1, 1.1, .05)); A.put('can', (-.38, .033, .2), R=rot('z', 90) @ rot('x', 25)); A.put('can', (-.12, 1.1, -.08)); return A

def bollard():
    A = Asset('bollard'); foot(A, 0, 0, .1, d=.35); P = lathe([(.0, .015), (.057, .015), (.057, .60), (.0575, .60, PLASTIC, 0, WH_), (.0575, .68, PLASTIC, 0, WH_), (.057, .68), (.057, .80), (.045, .84), (0, .85)], n=14, lay=PAINT, seed=GP); P.body = True; A.proto('post', 'prop', 'steel', [P], 1.6, 'box', mass=11); A.put('post'); return A

if __name__ == '__main__':
    F_ = dict(lamp=lamp, signal=lambda: signal('signal', 1), signal_l=lambda: signal('signal_l', -1), guardrail=guardrail, utility_pole=utility_pole, vending=vending, vending_b=lambda: vending('vending_b', sd(0), 9, 9), trash=trash, bicycle=bicycle, cone=cone, planter=planter, stand_sign=stand_sign, phone_booth=phone_booth, dist_box=dist_box, bus_stop=bus_stop, road_sign=road_sign, crates=crates, pots=pots, nobori=nobori, postbox=postbox, recycle_bin=recycle_bin, bollard=bollard, scooter=scooter)
    for n in sys.argv[1:] or F_: F_[n]().finish(3); n == 'trash' and split_trash()
