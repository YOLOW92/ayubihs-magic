"""车辆：先做光滑车身曲面，再按侧视、前视的多边形切出门缝、车窗、灯，缝边折进去 2 厘米。车头 +Z，原点在地面中心。
整车没有固定件，是一个动体；门、盖、保险杠、轮子各自是一件，受力够大就掉。"""
from bld import *

# ---------- 曲面 ----------
def ring(w, zf, zr, rf, rr, bf, br, ns=16, nc=6, nf=8, bulge=0.):
    """俯视轮廓：半宽 w，前端 zf 后端 zr，圆角 rf/rr，前后弓形 bf/br。从右后开始沿 +X 侧向前，绕一圈。点数固定，便于上下放样"""
    P = []; a, b = zr + rr, zf - rf
    for i in range(ns): t = i / (ns - 1); P.append((w + bulge * math.sin(math.pi * t), a + (b - a) * t))
    for i in range(1, nc): t = math.pi / 2 * i / nc; P.append((w - rf + rf * math.cos(t), b + rf * math.sin(t)))
    for i in range(nf + 1): x = (w - rf) * (1 - 2 * i / nf); P.append((x, zf + bf * (1 - (x / max(w - rf, 1e-6)) ** 2)))
    for i in range(1, nc): t = math.pi / 2 * (1 - i / nc); P.append((-(w - rf + rf * math.cos(t)), b + rf * math.sin(t)))
    for i in range(ns): t = i / (ns - 1); P.append((-(w + bulge * math.sin(math.pi * t)), b + (a - b) * t))
    for i in range(1, nc): t = math.pi / 2 * i / nc; P.append((-(w - rr + rr * math.cos(t)), a - rr * math.sin(t)))
    for i in range(nf + 1): x = -(w - rr) * (1 - 2 * i / nf); P.append((x, zr - br * (1 - (x / max(w - rr, 1e-6)) ** 2)))
    for i in range(1, nc): t = math.pi / 2 * (1 - i / nc); P.append((w - rr + rr * math.cos(t), a - rr * math.sin(t)))
    return np.array(P)
def shell(levels, cap=None, m=8, bottom=False):
    """levels = [(俯视轮廓, y 数组或函数 y(z))]；cap(x,z,x边,y边) 给顶面高度"""
    R = []
    for o, y in levels: R.append(np.array([(x, y(z) if callable(y) else y, z) for x, z in o]))
    n = len(R[0]); fs = []
    for k in range(len(R) - 1):
        for j in range(n): i = (j + 1) % n; fs.append([R[k][j], R[k][i], R[k + 1][i], R[k + 1][j]])
    fs = [np.array(f)[::-1] for f in fs]
    if cap is not None:
        T = R[-1]; h = n  # 按 z 配对左右点：右侧索引 j 对左侧
        half = half_pairs(T); G = []
        for a, b in half:
            A, B = T[a], T[b]; G.append([A + (B - A) * t for t in np.linspace(0, 1, m + 1)])
        for g in G:
            for p in g: d = min(float(np.sqrt(((T[:, [0, 2]] - p[[0, 2]]) ** 2).sum(1).min())), .4) / .4; p[1] += cap * (1 - (1 - d) ** 2)
        for i in range(len(G) - 1):
            for k in range(m): fs.append(np.array([G[i][k], G[i][k + 1], G[i + 1][k + 1], G[i + 1][k]])[::1])
    return fs
PAIR = {}
def half_pairs(T, ns=16, nc=6, nf=8):
    n = len(T); mid_f = ns + nc - 1 + nf // 2; mid_r = ns * 2 + (nc - 1) * 3 + nf + 1 + nf // 2
    out = []; a, b = mid_r, mid_r
    while True:
        out.append((a % n, b % n))
        if a % n == mid_f: break
        a += 1; b -= 1
    return out
def orient(fs, c):
    """统一朝外（对凸壳够用）"""
    out = []
    for f in fs:
        nn = newell(f)
        if np.linalg.norm(nn) < 1e-8: continue
        out.append(f if nn @ (f.mean(0) - c(f.mean(0))) > 0 else f[::-1])
    return out
def smooth(fs, ang=32):
    """按折角阈值算平滑法线 → 面数组列表"""
    key = lambda p: tuple(np.round(p, 4)); V = {}; N = [newell(f) for f in fs]; U = [unit(n) for n in N]
    for i, f in enumerate(fs):
        for p in f: V.setdefault(key(p), []).append(i)
    ct = math.cos(math.radians(ang)); out = []
    for i, f in enumerate(fs):
        ns_ = [unit(sum((N[j] for j in set(V[key(p)]) if U[j] @ U[i] > ct), np.zeros(3))) for p in f]; A = mk(f, np.array(ns_)); uvbox(A, U[i], np.zeros(3)); out.append(A)
    return out

# ---------- 切割 ----------
def rpoly(P, r, n=4):
    """凸多边形圆角；r 可以每角不同"""
    P = [np.array(p, float) for p in P]; k = len(P); r = np.broadcast_to(r, k); out = []
    for i in range(k):
        a, b, c = P[i - 1], P[i], P[(i + 1) % k]; u, v = unit(a - b), unit(c - b); th = math.acos(np.clip(u @ v, -1, 1)); d = min(r[i] / math.tan(th / 2), .45 * min(np.linalg.norm(a - b), np.linalg.norm(c - b))); q = d * math.tan(th / 2)
        if q < 1e-4: out.append(b); continue
        o = b + unit(u + v) * q / math.sin(th / 2); s0, s1 = b + u * d, b + v * d; a0 = math.atan2(*(s0 - o)[::-1]); da = (math.atan2(*(s1 - o)[::-1]) - a0 + math.pi) % (2 * math.pi) - math.pi; out += [o + q * np.array([math.cos(a0 + da * t), math.sin(a0 + da * t)]) for t in np.linspace(0, 1, n + 1)]
    Q = np.array(out); ar = sum(Q[i][0] * Q[(i + 1) % len(Q)][1] - Q[(i + 1) % len(Q)][0] * Q[i][1] for i in range(len(Q))); return Q if ar > 0 else Q[::-1]
def circ2(c, r, n=20): t = np.arange(n) * 2 * math.pi / n; return np.stack([c[0] + r * np.cos(t), c[1] + r * np.sin(t)], 1)
AX = {'side': (2, 1), 'front': (0, 1), 'top': (0, 2)}
def planes(poly, view, off=0.):
    a, b = AX[view]; L_ = []
    for i in range(len(poly)):
        p, q = poly[i], poly[(i + 1) % len(poly)]; d = q - p; l = np.linalg.norm(d)
        if l < 1e-7: continue
        n3 = np.zeros(3); n3[a], n3[b] = d[1] / l, -d[0] / l; L_.append((n3, n3[a] * p[0] + n3[b] * p[1] + off))
    return L_
def carve(fs, poly, view, pick, gap=0., flange=.02):
    """按投影多边形切。pick(A) 选参与的面。返回 (内, 外, 内侧折边, 外侧折边)"""
    P0, P1 = planes(poly, view, -gap / 2), planes(poly, view, gap / 2); ins, out, fi, fo = [], [], [], []
    def rim(A, PL, acc, sg):
        k = len(A)
        for i in range(k):
            a, b = A[i], A[(i + 1) % k]
            for n, o in PL:
                if abs(a[:3] @ n - o) < 1e-5 and abs(b[:3] @ n - o) < 1e-5:
                    if np.linalg.norm(a[:3] - b[:3]) < 1e-5: break
                    da, db = a[3:6] * flange, b[3:6] * flange; q = np.array([b[:3], a[:3], a[:3] - da, b[:3] - db]); F = mk(q); F[:, 6:8] = 0; F[:, 6] = [0, .05, .05, 0]; acc.append(F); break
    for A in fs:
        if not pick(A): out.append(A); continue
        c = A
        for n, o in P0:
            c, _ = clip(c, n, o)
            if c is None: break
        if c is not None: ins.append(c); rim(c, P0, fi, 1)
        r = A; probe = A
        for n, o in P1:
            probe, _ = clip(probe, n, o)
            if probe is None: break
        if probe is None: out.append(A); continue
        act = []  # 只用真正围住交集的边去切，免得碎成渣
        for n, o in P1:
            d = np.abs(probe[:, :3] @ n - o) < 1e-5
            if (d & np.roll(d, -1)).any(): act.append((n, o))
        for n, o in act:
            a, _ = clip(r, -n, -o); b, _ = clip(r, n, o)
            if a is not None: out.append(a); rim(a, [(n, o)], fo, -1)
            r = b
            if r is None: break
    return ins, out, fi, fo
def onpoly(F, poly, view, tol=.02): return F
right = lambda A: A[:, 0].mean() > .25 and A[0, 3:6][0] > .2 or A[:, 3].mean() > .3
left = lambda A: A[:, 3].mean() < -.3
fr_ = lambda A: A[:, 5].mean() > .25
rr_ = lambda A: A[:, 5].mean() < -.25
upf = lambda A: A[:, 4].mean() > .5
def soup(As, lay, seed=.5, em=0., inset=0., tag=None):
    fs = []
    for A in As:
        B = A.copy(); B[:, :3] -= B[:, 3:6] * inset; B[:, 10] = em; fs.append(Face(B, lay, seed, tag))
    c = Comp(fs, False); c.body = True; return c
def flip(As):
    o = []
    for A in As: B = A[::-1].copy(); B[:, 3:6] *= -1; o.append(B)
    return o
def mirror(cs): return [c.xf(sc=np.array([-1., 1, 1])) for c in cs]

def wheel(r=.31, w=.19, rim=.62, spokes=7, steel=False, seed=sd(0)):
    """轮子：轴沿 X，外侧 +X，中心原点"""
    h = w / 2; q = r * rim; t = [lathe([(q, -h * .92), (r * .9, -h), (r, -h * .6), (r, h * .6), (r * .955, h * .9), (r * .86, h), (q * 1.02, h * .92)], axis='x', n=22, lay=RUBBER), lathe([(q * 1.02, h * .92), (q * .94, h * .84), (q * .92, h * .0), (q * .92, -h * .9)], axis='x', n=22, lay=GALV)]
    t += [lathe([(q * .92, -h * .3), (0, -h * .3)][::-1], axis='x', n=11, lay=RUBBER), lathe([(q * .74, -h * .05), (q * .74, 0), (0, 0)], axis='x', n=14, lay=GALV)]
    for c in t[2:3]:
        for f in c.f: f.A = f.A[::-1].copy(); f.A[:, 3:6] *= -1
    if steel: t.pop(); t += [lathe([(q * .93, h * .3), (q * .8, h * .42), (q * .45, h * .2), (q * .3, h * .55), (0, h * .6)], axis='x', n=20, lay=PAINT, seed=seed)] + [cyl((h * .3, q * .62 * math.cos(a), q * .62 * math.sin(a)), (h * .36, q * .62 * math.cos(a), q * .62 * math.sin(a)), q * .1, 7, RUBBER) for a in np.arange(8) * math.pi / 4]
    else:
        for i in range(spokes):
            a = i * 2 * math.pi / spokes; c = prism([(-q * .10, q * .12), (q * .10, q * .12), (q * .13, q * .95), (-q * .13, q * .95)], 'x', h * .45, h * .78, GALV, seed=.06).xf(rot('x', math.degrees(a))); t.append(c.detail())
        t += [lathe([(q * .24, h * .4), (q * .22, h * .82), (q * .1, h * .88), (0, h * .88)], axis='x', n=12, lay=GALV)]
    t += [cyl((h * .8, q * .16 * math.cos(a), q * .16 * math.sin(a)), (h * .92, q * .16 * math.cos(a), q * .16 * math.sin(a)), .011, 6, GALV) for a in np.arange(5) * 2 * math.pi / 5]
    for c in t[:2]: c.body = True
    for c in t[2:]: c.body = False
    return t

def seat(x, z, w=.5, c=sd(5), y=.28):
    return [k.xf(t=(x, y, z)) for k in (box(-w / 2, w / 2, 0, .2, -.25, .27, FABRIC, .04, seed=c), box(-w / 2, w / 2, .02, .62, -.07, .07, FABRIC, .04, seed=c).xf(rot('x', -14), (0, .13, -.27)), box(-.13, .13, 0, .18, -.05, .05, FABRIC, .03, seed=c).xf(t=(0, .76, -.41)))]

def passenger(name, sp, paint, trim=None, plate=(0, 0), variant='', openl=False, extra=None):
    """三厢轿车和方盒出租车共用。sp 是尺寸表"""
    A = Asset(name); A.dirt = .45; g = sp; L2 = g['L'] / 2; W2 = g['W'] / 2; wb = g['wb'] / 2; wr = g['wr']; ys = lambda z: float(np.interp(z, *g['belt'])); yb = lambda z: float(np.interp(z, [-L2, -wb - .5, wb + .45, L2], [.32, .2, .19, .25])); H = g['H']
    # 下车身
    lv = []; fz = [(0, -.10, -.10, -.06), (.13, -.018, -.035, -.01), (.30, .0, -.0, .0), (.52, .004, -.004, .0), (.72, -.004, -.03, -.012), (.86, -.018, -.06, -.03), (.95, -.042, -.10, -.055), (1., -.075, -.15, -.09)]
    for t, dw, df, dr in fz: lv.append((ring(W2 + dw, L2 + df - g['bf'], -L2 - dr + g['br'], g['rf'], g['rr'], g['bf'], g['br'], bulge=.012), (lambda t: lambda z: yb(z) + (ys(z) - yb(z)) * t)(t)))
    crown = g['crown']
    low = smooth(orient(shell(lv, crown), lambda c: np.array([0, .55, np.clip(c[2], -L2 + .7, L2 - .7)])), 38)
    # 上车身（座舱）
    q = g['cab']; cl = []; top = q['roof']
    for t, k in ((-.02, 0), (.0, 0), (.3, .012), (.6, .014), (.84, .004), (.93, -.012), (.98, -.045), (1., -.09)):
        f = lambda a, b: a + (b - a) * min(t, .9) / .9; w = f(q['wb'], q['wt']) + (k if t < .9 else 0) + (-.0 if t < .93 else (-.02 if t < .97 else -.06 if t < .99 else -.11)); e = 0 if t < .93 else .01 if t < .97 else .05 if t < .99 else .11
        cl.append((ring(w, f(q['fb'], q['ft']) - e - f(q['bow'], q['bow'] * .6), f(q['rb'], q['rt']) + e + f(q['rbow'], q['rbow'] * .6), f(q['cr'], q['cr'] * .75), f(q['cr2'], q['cr2'] * .75), f(q['bow'], q['bow'] * .6), f(q['rbow'], q['rbow'] * .6)), (lambda t: lambda z: ys(np.clip(z, q['rb'], q['fb'])) - .02 + (top - ys(np.clip(z, q['rb'], q['fb'])) + .02) * t)(t)))
    cab = smooth(orient(shell(cl, .05), lambda c: np.array([0, 1.0, np.clip(c[2], q['rt'] + .3, q['ft'] - .3)])), 38)
    lin = [flipA for flipA in flip([(lambda B: (B.__setitem__((slice(None), slice(0, 3)), B[:, :3] - B[:, 3:6] * .035), B)[1])(a.copy()) for a in smooth(orient(shell(lv[::2] + lv[-1:]), lambda c: np.array([0, .55, np.clip(c[2], -L2 + .7, L2 - .7)])), 50)])]
    body, glass_, parts = [], {}, {}; P2 = trim if trim is not None else paint; yt = g.get('two', None)
    # 轮拱
    for s_, pk in ((1, right), (-1, left)):
        for zc in (wb, -wb):
            c = circ2((zc, wr + .01), wr + .052, 22); _, low, _, fo = carve(low, c, 'side', pk, 0, .05); body.append(soup(fo, RUBBER, tag='gap'))
            _, lin, _, _ = carve(lin, circ2((zc, wr + .01), wr + .06, 14), 'side', lambda A, s_=s_: A[:, 3].mean() * s_ < -.3)
            th = np.radians(np.linspace(-12, 192, 13)); R_ = wr + .055; pr = [(zc + R_ * math.cos(a), wr + .01 + R_ * math.sin(a)) for a in th]; x0, x1 = s_ * (W2 - .03), s_ * (W2 - .27)
            for i in range(12): Q = [(x0, pr[i][1], pr[i][0]), (x0, pr[i + 1][1], pr[i + 1][0]), (x1, pr[i + 1][1], pr[i + 1][0]), (x1, pr[i][1], pr[i][0])]; Q = Q if s_ < 0 else Q[::-1]; body.append(card(Q, RUBBER)); body[-1].f[0].tag = 'gap'
            Q = [(x1, y, z) for z, y in pr]; body.append(Comp([Face(mk(Q if (newell(np.array(Q)) @ (s_, 0, 0)) > 0 else Q[::-1]), RUBBER)], False, False))
    # 车窗（先切玻璃再切门，缝才会贯通）
    def window(src, poly, view, pk, key, em=0.):
        ins, src, fi, fo = carve(src, poly, view, pk, 0, .012); ring_ = rpoly(poly, 0, 0) if False else poly
        glass_.setdefault(key, []).append(soup(ins, BLANK, .5, 0, .006)); return src, fo
    def shrink(poly, d): c = poly.mean(0); return np.array([p + unit(c - p) * d for p in poly])
    doors = g['doors']; cabA = cab; seals = []
    for s_, pk, sd_ in ((1, right, 'l'), (-1, left, 'r')):
        for k, wp in g['wins'].items():
            poly = rpoly(wp, .045); blk, cabA, _, _ = carve(cabA, poly, 'side', pk, 0); inner = rpoly([np.array(p) for p in shrink(np.array(wp), .024)], .035); gi, fr0, _, fo = carve(blk, inner, 'side', pk, 0, .012); seals += [('side', s_, k, fr0, fo)]; glass_.setdefault(k + sd_ if k != 'q' else 'q' + sd_, []).extend([soup(gi, BLANK, .5, 0, .006)])
    for nm, key, pk in (('ws', 'ws', fr_), ('rw', 'rw', rr_)):
        poly = rpoly(g[nm], .07); blk, cabA, _, _ = carve(cabA, poly, 'front', pk, 0); inner = rpoly(shrink(np.array(g[nm], float), .035), .06); gi, fr0, _, fo = carve(blk, inner, 'front', pk, 0, .012); body += [soup(fr0, RUBBER, .5), soup(fo, RUBBER, .5)]; glass_[key] = [soup(gi, BLANK, .5, 0, .005)]
    # 灯、格栅、保险杠
    fb, rb = [], []
    def lamp_(src, poly, view, pk, lay, seed, em, r=.03, d=.012):
        ins, src, fi, fo = carve(src, rpoly(poly, r), view, pk, 0, d); return src, [soup(ins, lay, seed, em, d), soup(fo, RUBBER, .5)]
    for s_ in (1, -1):
        mir = lambda P: [(s_ * x, y) for x, y in P]
        low, c = lamp_(low, mir(g['hl']), 'front', lambda A, s_=s_: A[:, 5].mean() > .12 and A[:, 0].mean() * s_ > 0 and A[:, 1].mean() > .4 and A[:, 2].mean() > L2 - .75, PLASTIC, sd(1), 0.); fb += c
        low, c = lamp_(low, mir(g['tl']), 'front', lambda A, s_=s_: A[:, 5].mean() < -.12 and A[:, 0].mean() * s_ > 0 and A[:, 2].mean() < -L2 + .6, PLASTIC, sd(3), .07); rb += c
    for P in g['grille']: low, c = lamp_(low, P, 'front', lambda A: A[:, 5].mean() > .3 and A[:, 2].mean() > L2 - .6, PLASTIC, sd(2), 0., .03, .03); fb += c
    def hit(x, y, s_=1):
        """沿 Z 打到车头或车尾曲面的点和法线"""
        best = None
        for a in low_all:
            if a[:, 5].mean() * s_ < .15 or not (a[:, 0].min() - .002 <= x <= a[:, 0].max() + .002 and a[:, 1].min() - .002 <= y <= a[:, 1].max() + .002): continue
            for i in range(1, len(a) - 1):
                t = a[[0, i, i + 1]]; M = np.array([t[1, :2] - t[0, :2], t[2, :2] - t[0, :2]]).T
                if abs(np.linalg.det(M)) < 1e-9: continue
                u, v = np.linalg.solve(M, np.array([x, y]) - t[0, :2])
                if u < -.02 or v < -.02 or u + v > 1.02: continue
                z = t[0, 2] + u * (t[1, 2] - t[0, 2]) + v * (t[2, 2] - t[0, 2])
                if best is None or z * s_ > best[0] * s_: best = (z, unit(t[0, 3:6] + u * (t[1, 3:6] - t[0, 3:6]) + v * (t[2, 3:6] - t[0, 3:6])))
        return best or (s_ * (L2 - .1), np.array([0, 0, 1. * s_]))
    zat = lambda x, y, s_=1: hit(x, y, s_)[0]
    def patch(poly, s_, lay, seed, em, up=.003):
        """把前视投影多边形贴在灯面上，跟着曲面走"""
        out = []; PL = planes(rpoly(poly, 0) if len(poly) < 8 else np.array(poly), 'front')
        for c in (fb if s_ > 0 else rb):
            for f in c.f:
                if f.A[:, 5].mean() * s_ < .1 or f.lay != PLASTIC: continue
                A = f.A
                for n, o in PL:
                    A, _ = clip(A, n, o)
                    if A is None: break
                if A is not None: out.append(A)
        return [soup(out, lay, seed, em, -up).detail()] if out else []
    def ribbon(x0, x1, y0, y1, s_, lay, seed, em, n=5):
        out = []; xs = np.linspace(x0, x1, n + 1); p = lambda x, y: (lambda h: np.array([x, y, h[0]]) + h[1] * .004)(hit(x, y, s_))
        for a, b in zip(xs[:-1], xs[1:]): Q = np.array([p(a, y0), p(b, y0), p(b, y1), p(a, y1)]); Q = Q if newell(Q)[2] * s_ > 0 else Q[::-1]; out.append(card(Q, lay, None, seed, em))
        return out
    low_all = low + [f.A for c in fb + rb for f in c.f]
    # 门缝：同一多边形切下车身、座舱、内衬
    openings = {}
    for s_, pk, sd_ in ((1, right, 'l'), (-1, left, 'r')):
        for k, dp in doors.items():
            # 内衬切成互相搭接，门缝不透光
            poly = rpoly(dp, [.05] * len(dp)); a, low, f1, f2 = carve(low, poly, 'side', pk, .006, .022); b, cabA, f3, f4 = carve(cabA, poly, 'side', pk, .006, .022); c, lin, _, _ = carve(lin, poly, 'side', lambda A, s_=s_: A[:, 3].mean() * s_ < -.3, -.03); D = [soup(c, PLASTIC, sd(2))]
            tone(D, a, paint, P2, yt); tone(D, b, paint, P2, yt); D.append(soup(f1 + f3, RUBBER, tag='gap')); body.append(soup(f2 + f4, RUBBER, tag='gap')); parts['door_' + k + sd_] = D
    for v, s_, k, fr0, fo in seals:
        sd_ = 'l' if s_ > 0 else 'r'; (parts['door_' + k + sd_] if k in doors else body).extend([soup(fr0, RUBBER, .5), soup(fo, RUBBER, .5)])
    # 机盖、后盖
    hp = rpoly(g['hood'], .06); a, low, f1, f2 = carve(low, hp, 'top', upf, .007, .02); parts['hood'] = [soup(a, CAR, paint), soup(f1, RUBBER, tag='gap'), soup(flip([(lambda B: (B.__setitem__((slice(None), slice(0, 3)), B[:, :3] - np.array([0, .03, 0])), B)[1])(x.copy()) for x in a]), RUBBER)]; body.append(soup(f2, RUBBER, tag='gap')); body.append(box(-W2 + .2, W2 - .2, .35, ys(L2 - .5) - .06, wb - .45, L2 - .35, RUBBER, 0))
    if 'trunk' in g: tp = rpoly(g['trunk'], .06); a, low, f1, f2 = carve(low, tp, 'top', upf, .007, .02); parts['trunk'] = [soup(a, CAR, paint), soup(f1, RUBBER, tag='gap'), soup(flip([(lambda B: (B.__setitem__((slice(None), slice(0, 3)), B[:, :3] - np.array([0, .03, 0])), B)[1])(x.copy()) for x in a]), RUBBER)]; body.append(soup(f2, RUBBER, tag='gap'))
    # 保险杠：前后端下半截
    fr0, rest = [], []
    for A_ in low:
        z = A_[:, 2].mean(); y = A_[:, 1].mean()
        a, _ = clip(A_, np.array([0, 0, -1.]), -(wb + wr + .1)); 
        if a is not None:
            b, _ = clip(a, np.array([0, 1., 0]), g['bump']); c, _ = clip(a, np.array([0, -1., 0]), -g['bump'] - .004)
            if b is not None: fr0.append(b)
            if c is not None: rest.append(c)
        d, _ = clip(A_, np.array([0, 0, 1.]), wb + wr + .096)
        if d is None: continue
        a, _ = clip(d, np.array([0, 0, 1.]), -(wb + wr + .12))
        if a is not None:
            b, _ = clip(a, np.array([0, 1., 0]), g['bumpr']); c, _ = clip(a, np.array([0, -1., 0]), -g['bumpr'] - .004)
            if b is not None: rb_acc.append(b) if False else rest_r.append(b) if False else rearb.append(b)
            if c is not None: rest.append(c)
        d, _ = clip(d, np.array([0, 0, -1.]), wb + wr + .116)
        if d is not None: rest.append(d)
    tone(body, rest, paint, P2, yt); tone(body, cabA, paint, P2, yt); body.append(soup(lin, RUBBER, .5)); fbp, rbp = [], []; tone(fbp, fr0, paint, P2, yt); tone(rbp, rearb, paint, P2, yt); rearb.clear()
    for c in fb: (fbp if c.pts()[:, 1].mean() < g['bump'] - .02 else body).append(c)
    for c in rb: (rbp if c.pts()[:, 1].mean() < g['bumpr'] - .02 else body).append(c)
    # 灯芯、饰条、车牌
    for s_ in (1, -1):
        for x, y, r in g['bulb']: body += patch(circ2((s_ * x, y), r * 1.25, 14), 1, GALV, .06, 0., .003) + patch(circ2((s_ * x, y), r * .9, 14), 1, BLANK, .5, 1., .006)
        for x0, x1, y0, y1 in g['drl']: a, b = sorted((s_ * x0, s_ * x1)); body += patch([(a, y0), (b, y0), (b, y1), (a, y1)], 1, BLANK, .5, .9)
        for x0, x1, y0, y1 in g['tll']: a, b = sorted((s_ * x0, s_ * x1)); body += patch([(a, y0), (b, y0), (b, y1), (a, y1)], -1, PLASTIC, sd(3), 1.)
    for y in g['slats']: z = zat(0, y); w = g['slw']; n = 8; xs = np.linspace(-w, w, n + 1); body.append(tube([(x, y, zat(x, y) - .02) for x in xs], .008, 4, GALV))
    def plate_(z, y, s_, idx): u, v = (idx % 4) * .25, (idx // 4) * .5; k = [box(-.165, .165, y - .0825, y + .0825, -.012, .0, PLASTIC, 0, {'+z': sub('h_plates', u + .006, v + .02, u + .244, v + .48, .02 if s_ > 0 else .25)}, seed=sd(0)), box(-.18, .18, y - .095, y + .095, -.02, -.012, RUBBER, 0)]; return [c.xf(rot('y', 0 if s_ > 0 else 180), (0, 0, z)) for c in k]
    fbp += plate_(zat(0, g['pf']) + .022, g['pf'], 1, plate[0]); (rbp if g['pr'] < g['bumpr'] else parts.get('trunk', body) if False else body).extend(plate_(zat(0, g['pr'], -1) - .022, g['pr'], -1, plate[0]))
    # 门把手、后视镜、雨刷
    for s_, sd_ in ((1, 'l'), (-1, 'r')):
        for k, (z, y) in g['handles'].items(): x = max([abs(a[:, 0]).max() for c in parts['door_' + k + sd_] for f in c.f for a in [f.A] if f.lay == CAR and a[:, 2].min() - .05 < z < a[:, 2].max() + .05 and a[:, 1].min() - .03 < y < a[:, 1].max() + .03] or [W2]); parts['door_' + k + sd_].append(box(s_ * (x - .005), s_ * (x + .028), y - .013, y + .013, z - .09, z + .09, CAR, .009, seed=paint).detail())
        mz, my = g['mirror']; mx = g['mx']; M = [box(s_ * mx, s_ * (mx + .2), my, my + .13, mz - .05, mz + .06, CAR, .03, {'-z': GALV}, seed=paint).detail(), tube([(s_ * (mx - .07), my + .0, mz + .02), (s_ * (mx + .04), my + .04, mz)], .018, 6, RUBBER)]; parts['door_f' + sd_] += M
    wz = g['cab']['fb']; yc = ys(wz) + .03
    for x in (-.5, .1): body.append(tube([(x, yc - .005, wz + .02), (x + .28, yc + .055, wz - .06), (x + .58, yc + .035, wz - .02)], .007, 4, RUBBER))
    # 内饰和底盘
    fl = .24; body += [box(-W2 + .1, W2 - .1, fl - .05, fl, -L2 + .35, wb - wr - .1, RUBBER, 0), box(-W2 + .28, W2 - .28, .17, fl - .05, -L2 + .3, L2 - .35, RUBBER, 0)]; dz = g['cab']['fb'] - .42; body += [box(-W2 + .12, W2 - .12, .55, ys(dz) - .0, dz - .02, dz + .3, PLASTIC, .04, seed=sd(2)), lathe([(.17, -.012), (.186, 0), (.17, .012), (.158, 0), (.17, -.012)], (-.36, ys(dz) - .06, dz - .16), unit([0, .42, -1]), 18, PLASTIC, sd(2)).detail(), box(-.42, -.30, ys(dz) - .1, ys(dz) - .03, dz - .16, dz - .02, PLASTIC, 0, seed=sd(2))]
    for x in (-.36, .36): body += seat(x, g['seats'][0], .5, sd(5), fl + .02)
    b2 = seat(0, g['seats'][1], W2 * 2 - .42, sd(5), fl + .04); body += b2[:2] + ([b2[2].xf(t=(s_ * .36, 0, 0)) for s_ in (-1, 1)] if g['H'] > 1.6 else [])
    if openl: pass
    # 登记
    lk = {}; add = lambda n, kind, mat, cs, t, m, col='box': (A.proto(n, kind, mat, cs, t, col, 0, mass=m), lk.__setitem__(n, A.put(n)))
    add('body', 'core', 'car', body, 2.2, g['mass'], 'hull')
    for k, c in parts.items():
        nm = {'hood': 18, 'trunk': 16}.get(k, 26); hx = None
        if openl and k == 'door_fr':
            z0 = max(p[0] for p in doors['f']); R = rot('y', 62 * (1 if False else -1) * -1); pv = np.array([-W2 + .03, 0, z0 - .01]); A.proto(k, 'prop', 'car', c, .5, 'hull', 0, mass=nm); lk[k] = A.put(k, pv - R @ pv, R=R)
        else: add(k, 'prop', 'car', c, .5, nm, 'hull')
    add('bumper_f', 'prop', 'plastic', fbp, .4, 9, 'hull'); add('bumper_r', 'prop', 'plastic', rbp, .4, 8, 'hull')
    A.proto('wheel', 'prop', 'plastic', wheel(wr, g['ww'], g.get('rim', .64), steel=g.get('steelw', False)), .8, 'hull', 0, mass=17)
    for s_ in (1, -1):
        for zc in (wb, -wb): i = A.put('wheel', (s_ * (W2 - g['ww'] / 2 - .02), wr, zc), 0 if s_ > 0 else 180); A.link(lk['body'], i, 28)
    for k, c in glass_.items():
        door = 'door_' + k if 'door_' + k in lk else 'body'; A.proto('g_' + k, 'glass', 'glass', c, .1, 'none')
        if openl and door == 'door_fr': i = A.put('g_' + k, pv - R @ pv, R=R)
        else: i = A.put('g_' + k)
        A.link(lk[door], i, 1.)
    for k in parts: A.link(lk['body'], lk[k], 9 if 'door' in k else 6)
    A.link(lk['body'], lk['bumper_f'], 4); A.link(lk['body'], lk['bumper_r'], 4)
    A.lights = [dict(pos=[s_ * g['bulb'][0][0], g['bulb'][0][1], L2 + .02], color=[1, .93, .82], intensity=200, range=22) for s_ in (1, -1)] + [dict(pos=[s_ * g['tll'][0][0], g['tll'][0][2], -L2 - .05], color=[1, .08, .04], intensity=6, range=4) for s_ in (1, -1)]
    if extra: extra(A, lk, g, body)
    A.nolinks = True; return A
rearb = []
def tone(acc, As, paint, P2, yt):
    """双色漆：yt 以下用第二色"""
    if yt is None or P2 == paint: acc.append(soup(As, CAR, paint)) if As else None; return
    hi, lo = [], []
    for A in As:
        a, _ = clip(A, np.array([0, -1., 0]), -yt); b, _ = clip(A, np.array([0, 1., 0]), yt)
        if a is not None: hi.append(a)
        if b is not None: lo.append(b)
    if hi: acc.append(soup(hi, CAR, paint))
    if lo: acc.append(soup(lo, CAR, P2))

SEDAN = dict(L=4.56, W=1.74, H=1.45, wb=2.66, wr=.315, ww=.2, rf=.42, rr=.36, bf=.1, br=.06, crown=.045, mass=880,
  belt=([-2.28, -2.0, -1.5, -.6, .5, 1.0, 1.7, 2.1, 2.28], [.93, .985, 1.0, .965, .925, .90, .81, .735, .69]),
  cab=dict(wb=.80, wt=.60, fb=1.16, ft=.28, rb=-1.72, rt=-.92, bow=.16, rbow=.10, cr=.22, cr2=.24, roof=1.40),
  wins=dict(f=[(.60, .975), (.14, 1.345), (-.40, 1.36), (-.40, .985)], b=[(-.50, .985), (-.50, 1.36), (-.86, 1.335), (-1.20, 1.13), (-1.20, 1.01)]),
  ws=[(-.665, .97), (.665, .97), (.52, 1.365), (-.52, 1.365)], rw=[(-.62, 1.06), (.62, 1.06), (.49, 1.35), (-.49, 1.35)],
  doors=dict(f=[(.86, .26), (.90, .86), (.66, .965), (.13, 1.378), (-.45, 1.392), (-.45, .26)], b=[(-.46, .26), (-.46, 1.392), (-.88, 1.368), (-1.26, 1.145), (-1.30, .82), (-1.0, .26)]),
  hl=[(.50, .60), (.90, .64), (.90, .755), (.52, .70)], tl=[(.44, .74), (.90, .70), (.90, .90), (.44, .88)], bulb=[(.60, .655, .034), (.70, .672, .03)], drl=[(.52, .76, .612, .622)], tll=[(.47, .74, .80, .825)],
  grille=[[(-.42, .55), (.42, .55), (.47, .67), (-.47, .67)], [(-.62, .30), (.62, .30), (.56, .43), (-.56, .43)]], slats=(.58, .61, .64), slw=.42, hood=[(-.70, 1.10), (.70, 1.10), (.60, 1.9), (.45, 2.06), (-.45, 2.06), (-.60, 1.9)], trunk=[(-.62, -1.84), (.62, -1.84), (.60, -2.10), (-.60, -2.10)],
  bump=.565, bumpr=.62, pf=.49, pr=.70, handles=dict(f=(-.30, .83), b=(-1.12, .85)), mirror=(.60, .955), mx=.80, seats=(.05, -.80))
TAXI = dict(L=4.42, W=1.70, H=1.76, wb=2.75, wr=.315, ww=.185, rf=.36, rr=.24, bf=.09, br=.04, crown=.05, mass=1020, rim=.62,
  belt=([-2.21, -2.0, -1.5, -.6, .5, 1.05, 1.7, 2.05, 2.21], [1.02, 1.045, 1.05, 1.03, 1.0, .985, .90, .82, .77]),
  cab=dict(wb=.79, wt=.665, fb=1.42, ft=.62, rb=-2.14, rt=-1.86, bow=.14, rbow=.05, cr=.2, cr2=.16, roof=1.71),
  wins=dict(f=[(.98, 1.055), (.42, 1.60), (.02, 1.63), (.02, 1.06)], b=[(-.08, 1.06), (-.08, 1.63), (-1.02, 1.63), (-1.02, 1.07)], q=[(-1.14, 1.09), (-1.14, 1.61), (-1.72, 1.57), (-1.80, 1.10)]),
  ws=[(-.68, 1.05), (.68, 1.05), (.58, 1.655), (-.58, 1.655)], rw=[(-.62, 1.13), (.62, 1.13), (.55, 1.61), (-.55, 1.61)],
  doors=dict(f=[(1.02, .28), (1.06, .93), (.94, 1.10), (.42, 1.645), (-.02, 1.665), (-.02, .28)], b=[(-.03, .28), (-.03, 1.665), (-1.08, 1.665), (-1.08, .72), (-.94, .28)]),
  hl=[(.46, .66), (.88, .68), (.88, .82), (.50, .79)], tl=[(.60, .74), (.90, .74), (.90, 1.0), (.66, 1.0)], bulb=[(.60, .73, .042)], drl=[(.70, .78, .70, .775)], tll=[(.69, .79, .78, .95)],
  grille=[[(-.40, .62), (.40, .62), (.43, .77), (-.43, .77)], [(-.60, .32), (.60, .32), (.56, .45), (-.56, .45)]], slats=(.65, .685, .72, .75), slw=.39, hood=[(-.70, 1.36), (.70, 1.36), (.60, 1.78), (.46, 1.92), (-.46, 1.92), (-.60, 1.78)],
  bump=.60, bumpr=.64, pf=.53, pr=.86, handles=dict(f=(.13, .93), b=(-.92, .93)), mirror=(.98, 1.05), mx=.79, seats=(.38, -.98), two=.80)
def scaled(g, sx, sy, sz, **kw):
    """按三个方向缩放尺寸表，派生轻自动车、厢式车"""
    o = dict(g); f = lambda P, a, b: [(p[0] * a, p[1] * b) for p in P]
    for k, (a, b) in dict(hl=(sx, sy), tl=(sx, sy), ws=(sx, sy), rw=(sx, sy), hood=(sx, sz)).items(): o[k] = f(g[k], a, b)
    if 'trunk' in g: o['trunk'] = f(g['trunk'], sx, sz)
    o['doors'] = {k: f(P, sz, sy) for k, P in g['doors'].items()}; o['wins'] = {k: f(P, sz, sy) for k, P in g['wins'].items()}; o['grille'] = [f(P, sx, sy) for P in g['grille']]; o['belt'] = ([z * sz for z in g['belt'][0]], [y * sy for y in g['belt'][1]]); c = g['cab']; o['cab'] = {k: v * (sx if k in ('wb', 'wt', 'cr', 'cr2') else sy if k == 'roof' else sz) for k, v in c.items()}
    o['bulb'] = [(x * sx, y * sy, r * min(sx, 1)) for x, y, r in g['bulb']]; o['drl'] = [(a * sx, b * sx, c_ * sy, d * sy) for a, b, c_, d in g['drl']]; o['tll'] = [(a * sx, b * sx, c_ * sy, d * sy) for a, b, c_, d in g['tll']]; o['slats'] = tuple(y * sy for y in g['slats']); o['slw'] = g['slw'] * sx; o['handles'] = {k: (z * sz, y * sy) for k, (z, y) in g['handles'].items()}; o['mirror'] = (g['mirror'][0] * sz, g['mirror'][1] * sy); o['mx'] = g['mx'] * sx; o['seats'] = tuple(z * sz for z in g['seats'])
    for k, a in dict(L=sz, W=sx, H=sy, wb=sz, bump=sy, bumpr=sy, pf=sy, pr=sy, rf=sx, rr=sx, bf=sz, br=sz).items(): o[k] = g[k] * a
    o['mass'] = g['mass'] * sx * sy * sz; o.update(kw); return o
KEI = scaled(TAXI, .868, .945, .768, wr=.275, ww=.155, rim=.60, steelw=True); KEI.pop('two')
MINI = scaled(TAXI, 1.02, 1.05, 1.075, wr=.325, ww=.205); MINI.pop('two')
def taxi_extra(A, lk, g, body):
    a = [box(-.23, .23, 0, .2, -.08, .08, PLASTIC, .03, {'+z': sub('h_taxi', .01, .04, .49, .96, 1.), '-z': sub('h_taxi', .01, .04, .49, .96, 1.)}, seed=sd(0)), box(-.3, .3, -.02, .012, -.1, .1, PLASTIC, .008, seed=sd(2))]; A.proto('rooflamp', 'sign', 'plastic', a, .2, 'box', mass=3); i = A.put('rooflamp', (0, 1.775, .12)); A.link(lk['body'], i, 3)
    d = lambda s_: [card([(-.32, 0, 0), (.32, 0, 0), (.32, .13, 0), (-.32, .13, 0)], sub('h_taxi', .52, .05, .98, .45, 0)).xf(rot('y', 90 * s_), (s_ * (g['W'] / 2 + .019), .60, -.52))]
    A.proto('livery', 'sign', 'plastic', d(1) + d(-1) + [box(-.1, .1, 1.13, 1.2, 1.0, 1.02, PLASTIC, 0, {'+z': sub('h_taxi', .535, .51, .745, .93, 1.)}, seed=sd(2))], .1, 'none', mass=.1); i = A.put('livery'); A.link(lk['body'], i, 1)


def rbox(x0, x1, y0, y1, z0, z1, r, lay, seed=.5, n=3, faces=None, em=0.):
    """竖边圆角的方壳：俯视圆角矩形 + 顶边倒圆，做驾驶室和公交车身。返回面数组"""
    w = (x1 - x0) / 2; cx = (x0 + x1) / 2
    def rg(d): return ring(w - d, z1 - d, z0 + d, r, r, .0, .0, 10, 4, 4)
    lv = [(rg(.03), y0), (rg(0), y0 + .05), (rg(0), (y0 + y1) / 2), (rg(0), y1 - r * .8), (rg(r * .12), y1 - r * .4), (rg(r * .42), y1 - r * .1), (rg(r * .8), y1)]
    return lv
def shell2(lv, crown=.02, ang=40, c0=None, ns=10, nc=4, nf=4):
    R = [np.array([(x, y(z) if callable(y) else y, z) for x, z in o]) for o, y in lv]; n = len(R[0]); fs = []
    for k in range(len(R) - 1):
        for j in range(n): i = (j + 1) % n; fs.append(np.array([R[k + 1][j], R[k + 1][i], R[k][i], R[k][j]]))
    T = R[-1]; G = []
    for a, b in half_pairs(T, ns, nc, nf): G.append([T[a] + (T[b] - T[a]) * t for t in np.linspace(0, 1, 5)])
    for i in range(len(G) - 1):
        for k in range(4): fs.append(np.array([G[i][k], G[i][k + 1], G[i + 1][k + 1], G[i + 1][k]]))
    ctr = T.mean(0); lo = R[0].mean(0); return smooth(orient(fs, c0 or (lambda c: np.array([0, (ctr[1] + lo[1]) / 2, np.clip(c[2], T[:, 2].min() + .5, T[:, 2].max() - .5)]))), ang)
def cutout(src, poly, view, pk, r=.05, rim_=.02, em=0., gl=True, d=.012):
    """开窗：黑胶条加玻璃。返回 (剩余, 胶条件, 玻璃件)"""
    P = rpoly(poly, r); blk, src, _, _ = carve(src, P, view, pk, 0); c = np.array(poly, float); m = c.mean(0); inner = rpoly([p + unit(m - p) * rim_ * 1.4 for p in c], r * .8); gi, fr0, _, fo = carve(blk, inner, view, pk, 0, d)
    return src, [soup(fr0, RUBBER, .5), soup(fo, RUBBER, .5)], [soup(gi, BLANK, .5, 0, .006)], gi
def arches(low, zs, r, W2, ins=.3):
    out = []
    for s_, pk in ((1, right), (-1, left)):
        for zc in zs:
            _, low, _, fo = carve(low, circ2((zc, r - .05), r, 18), 'side', pk, 0, .05); out.append(soup(fo, RUBBER, tag='gap')); th = np.radians(np.linspace(-5, 185, 11)); pr = [(zc + r * math.cos(a), r - .05 + r * math.sin(a)) for a in th]; x0, x1 = s_ * (W2 - .02), s_ * (W2 - ins)
            for i in range(10): Q = [(x0, pr[i][1], pr[i][0]), (x0, pr[i + 1][1], pr[i + 1][0]), (x1, pr[i + 1][1], pr[i + 1][0]), (x1, pr[i][1], pr[i][0])]; out.append(card(Q if s_ < 0 else Q[::-1], RUBBER)); out[-1].f[0].tag = 'gap'
            Q = [(x1, y, z) for z, y in pr]; out.append(Comp([Face(mk(Q if newell(np.array(Q)) @ (s_, 0, 0) > 0 else Q[::-1]), RUBBER)], False, False))
    return low, out
def lens(x, y, z, w, h, lay, seed, em, s_=1, d=.03): return [box(x - w / 2 - .015, x + w / 2 + .015, y - h / 2 - .015, y + h / 2 + .015, z - s_ * .02, z + s_ * .008, RUBBER, 0), box(x - w / 2, x + w / 2, y - h / 2, y + h / 2, z, z + s_ * d, lay, .008, seed=seed, em=em)]
def platebox(z, y, idx, s_=1, x=0): u, v = (idx % 4) * .25, (idx // 4) * .5; return [c.xf(rot('y', 0 if s_ > 0 else 180), (x, 0, z)) for c in (box(-.165, .165, y - .0825, y + .0825, 0, .012, PLASTIC, 0, {'+z': sub('h_plates', u + .006, v + .02, u + .244, v + .48, .02 if s_ > 0 else .25)}, seed=sd(0)), box(-.18, .18, y - .095, y + .095, -.01, 0, RUBBER, 0))]

def van(name='car_van', paint=sd(0), openl=False):
    """平头小货车，铝合金货箱。测试显卡.7 W1.7 H2.35"""
    A = Asset(name); A.dirt = .55; L2, W2 = 2.35, .85; wf, wr_, r = 1.62, -.98, .33; pt = []; body = []; zb = .72  # zb 驾驶室后壁
    cab = shell2(rbox(-W2, W2, .42, 1.98, zb, L2, .16, CAR), ang=45); lean = lambda y: -.22 * max(0, y - 1.05) ** 1.0
    for a in cab: f = a[:, 2] > 1.6; a[f, 2] += np.array([lean(y) for y in a[f, 1]]) * np.clip((a[f, 2] - 1.6) / .5, 0, 1)
    cab, ar = arches(cab, [wf], .40, W2); body += ar; G = {}
    cab, a, G['ws'], _ = cutout(cab, [(-.76, 1.08), (.76, 1.08), (.70, 1.80), (-.70, 1.80)], 'front', fr_, .08, .03); body += a; parts = {}
    for s_, pk, sd_ in ((1, right, 'l'), (-1, left, 'r')):
        cab, a, g_, _ = cutout(cab, [(2.02, 1.10), (1.90, 1.74), (1.02, 1.74), (1.02, 1.10)], 'side', pk, .06, .025); G['f' + sd_] = g_
        dp = rpoly([(2.0, .62), (2.12, 1.0), (1.97, 1.82), (.93, 1.82), (.93, .50), (1.2, .50)], .06); i_, cab, f1, f2 = carve(cab, dp, 'side', pk, .007, .03); D = a; tone(D, i_, paint, paint, None); D.append(soup(f1, RUBBER, tag='gap')); body.append(soup(f2, RUBBER, tag='gap')); D += [soup(flip([(lambda B: (B.__setitem__((slice(None), slice(0, 3)), B[:, :3] - B[:, 3:6] * .05), B)[1])(q.copy()) for q in i_ if q[:, 1].max() < 1.12]), PLASTIC, sd(1)), box(s_ * (W2 - .004), s_ * (W2 + .022), 1.0, 1.03, 1.02, 1.2, PLASTIC, .008, seed=sd(2)).detail(), box(s_ * (W2 + .06), s_ * (W2 + .22), 1.2, 1.52, 2.02, 2.08, PLASTIC, .02, {'-z': GALV}, seed=sd(2)).detail(), tube([(s_ * (W2 - .02), 1.55, 1.98), (s_ * (W2 + .12), 1.56, 2.05), (s_ * (W2 + .12), 1.15, 2.05), (s_ * (W2 - .02), 1.12, 2.02)], .012, 5, PLASTIC, sd(2))]; parts['door_f' + sd_] = D
    tone(body, cab, paint, paint, None); zf = lambda x, y: L2 + lean(y)
    for s_ in (1, -1): body += lens(s_ * .62, .78, L2 - .005, .30, .17, GALV, .06, 0.); body.append(cyl((s_ * .58, .78, L2 + .02), (s_ * .58, .78, L2 + .034), .06, 12, BLANK, em=1.)); body += lens(s_ * .62, .62, L2 - .005, .26, .06, PLASTIC, sd(5), .35)
    body += [box(-.42, .42, .72, .86, L2 - .012, L2 + .012, PLASTIC, .01, seed=sd(2))] + [box(-.40, .40, y, y + .012, L2 + .012, L2 + .022, GALV, 0) for y in (.75, .79, .83)] + [tube([(x, 1.10, L2 + .03 + lean(1.1)), (x + .5, 1.13, L2 + .03 + lean(1.1))], .008, 4, RUBBER) for x in (-.62, .05)]
    bf = [box(-W2 + .01, W2 - .01, .30, .54, L2 - .16, L2 + .06, PLASTIC, .04, seed=sd(1)), box(-.4, .4, .33, .42, L2 + .055, L2 + .062, RUBBER, 0)] + platebox(L2 + .062, .47, 3)
    body += [box(-W2 + .06, W2 - .06, .5, 1.0, zb + .04, 1.0, RUBBER, 0), box(-W2 + .06, W2 - .06, .55, 1.06, 2.0, 2.2, PLASTIC, .04, seed=sd(2)), lathe([(.19, -.012), (.206, 0), (.19, .012), (.178, 0), (.19, -.012)], (-.38, 1.12, 1.82), unit([0, .8, -.6]), 18, PLASTIC, sd(2)).detail()]
    for x in (-.4, .38): body += seat(x, 1.22, .5, sd(7), .72)
    body += [box(x - .04, x + .04, .46, .60, -2.2, wf + .3, PAINT, 0, seed=sd(5)) for x in (-.35, .35)] + [box(-.5, .5, .36, .5, -.35, .25, PAINT, .02, seed=sd(5)).xf(t=(.0, 0, 0)), cyl((-.55, .48, .1), (-.55, .48, .6), .12, 10, GALV), box(-.62, .62, .25, .33, wr_ - .05, wr_ + .05, PAINT, 0, seed=sd(5))]
    A.proto('cab', 'core', 'car', body, 2., 'hull', 0, mass=980); ib = A.put('cab'); iv = {}
    for k, c in parts.items():
        if openl and k == 'door_fr': R = rot('y', 60); pv = np.array([-W2 + .03, 0, 2.05]); A.proto(k, 'prop', 'car', c, .5, 'hull', 0, mass=28); iv[k] = A.put(k, pv - R @ pv, R=R)
        else: A.proto(k, 'prop', 'car', c, .5, 'hull', 0, mass=28); iv[k] = A.put(k)
        A.link(ib, iv[k], 9)
    for k, c in G.items():
        A.proto('g_' + k, 'glass', 'glass', c, .1, 'none'); d = 'door_' + k; i = A.put('g_' + k, pv - R @ pv, R=R) if openl and k == 'fr' else A.put('g_' + k); A.link(iv.get(d, ib), i, 1.)
    A.proto('bumper_f', 'prop', 'plastic', bf, .4, 'box', 0, mass=14); A.link(ib, A.put('bumper_f'), 5)
    # 货箱：铝板波纹、包角、后门
    x, y0, y1, z0, z1 = .86, .74, 2.36, -2.32, .62; wl = sd(0); sd_p = lambda s_: [box(s_ * x, s_ * (x - .04), y0, y1, z0, z1, PANEL, .006, seed=wl).split('y', [1.1])] + [box(s_ * x, s_ * (x + .012), y0 + .06, y1 - .06, z, z + .03, PANEL, 0, seed=wl) for z in np.arange(z0 + .16, z1 - .1, .19)] + [box(s_ * (x - .01), s_ * (x + .02), y0 - .02, y0 + .05, z0, z1, GALV, .006), box(s_ * (x - .01), s_ * (x + .02), y1 - .05, y1 + .02, z0, z1, GALV, .006)]
    A.proto('side_l', 'wall', 'steel', sd_p(1) + [box(x + .0125, x + .0135, 1.45, 1.95, -1.55, .15, PLASTIC, 0, {'+x': S('h_parking', 0.) if False else sub('h_noren', 0, 0, 1, 1, .0)}, seed=sd(0))], .6, 'box', 0, mass=75); A.proto('side_r', 'wall', 'steel', sd_p(-1), .6, 'box', 0, mass=75)
    A.proto('roof', 'wall', 'steel', [box(-x + .04, x - .04, y1 - .04, y1, z0, z1, PANEL, .006, seed=wl)] + [box(-x + .04, x - .04, y1, y1 + .01, z, z + .04, PANEL, 0, seed=wl) for z in np.arange(z0 + .3, z1, .5)], .6, 'box', 0, mass=60)
    A.proto('front_w', 'wall', 'steel', [box(-x + .04, x - .04, y0, y1 - .04, z1 - .04, z1, PANEL, .006, seed=wl)], .6, 'box', 0, mass=40); A.proto('floor', 'wall', 'steel', [box(-x + .04, x - .04, y0 - .12, y0, z0, z1, WOOD, .006, {'-y': PAINT}, seed=sd(6))] + [box(s_ * .46 - .07, s_ * .46 + .07, .60, .62, -2.2, -2.0, PAINT, 0) for s_ in (-1, 1)], .9, 'box', 0, mass=120)
    rd = lambda s_: [box(s_ * .01, s_ * (x - .04), y0, y1 - .04, z0 - .03, z0, PANEL, .006, seed=wl), box(s_ * .10, s_ * .125, y0 + .02, y1 - .08, z0 - .06, z0 - .035, GALV, 0), box(s_ * .06, s_ * .18, 1.05, 1.09, z0 - .075, z0 - .05, GALV, .004)] + [box(s_ * (x - .06), s_ * (x - .0), y, y + .08, z0 - .045, z0 - .02, GALV, 0) for y in (.95, 1.5, 2.05)]
    A.proto('rear_l', 'prop', 'steel', rd(1), .4, 'box', 0, mass=26); A.proto('rear_r', 'prop', 'steel', rd(-1), .4, 'box', 0, mass=26)
    tl = [box(-.8, .8, .44, .54, z0 - .02, z0 + .04, PAINT, .01, seed=sd(5))] + platebox(z0 - .024, .64, 7, -1)
    for s_ in (1, -1): tl += lens(s_ * .66, .63, z0 - .01, .28, .10, PLASTIC, sd(3), .3, -1) + [box(s_ * .60 - .05, s_ * .60 + .05, .60, .66, z0 - .043, z0 - .041, PLASTIC, 0, seed=sd(3), em=1.)]
    A.proto('tail', 'prop', 'plastic', tl, .5, 'box', 0, mass=16); ids = {k: A.put(k) for k in ('side_l', 'side_r', 'roof', 'front_w', 'floor', 'rear_l', 'rear_r', 'tail')}; A.link(ib, ids['floor'], 40); A.link(ids['floor'], ids['tail'], 6)
    A.proto('wheel', 'prop', 'plastic', wheel(.33, .18, .56, steel=True), .8, 'hull', 0, mass=18)
    for s_ in (1, -1):
        for zc in (wf, wr_): A.link(ib if zc > 0 else ids['floor'], A.put('wheel', (s_ * .73, .33, zc), 0 if s_ > 0 else 180), 30)
    A.lights = [dict(pos=[s_ * .58, .78, 2.42], color=[1, .93, .82], intensity=200, range=20) for s_ in (1, -1)] + [dict(pos=[s_ * .62, .63, -2.42], color=[1, .08, .04], intensity=5, range=4) for s_ in (1, -1)]; return A

def bus():
    """路线公交，前门上车。L10.5 W2.49 H3.05"""
    A = Asset('bus'); A.dirt = .5; L2, W2, H, y0 = 5.25, 1.245, 3.02, .32; cream, red = sd(7), sd(5); wz = [3.0, -2.35]; r = .47
    lv = rbox(-W2, W2, y0, H, -L2, L2, .26, CAR); src = shell2(lv, ang=42)
    for a in src: f = a[:, 2] > 4.6; a[f, 2] -= np.clip(a[f, 1] - 1.3, 0, 2) * .09 * np.clip((a[f, 2] - 4.6) / .5, 0, 1)
    src, ar = arches(src, wz, .56, W2, .36); extra_, G = ar, {'ws': []}; pane = lambda k, g_: G.setdefault(k, []).extend(g_)
    src, a, g_, _ = cutout(src, [(-1.1, 1.02), (1.1, 1.02), (1.08, 2.36), (-1.08, 2.36)], 'front', fr_, .1, .035); extra_ += a; pane('ws', g_)
    src, a, g_, _ = cutout(src, [(-.95, 1.55), (.95, 1.55), (.93, 2.40), (-.93, 2.40)], 'front', rr_, .1, .035); extra_ += a; pane('rw', g_)
    # 左侧（+X）朝人行道，开两道门；右侧全是窗。日本靠左行驶
    wins = [(-4.75, -3.45), (-3.35, -2.05), (-1.95, -.95)]; winl = [(1.05, 2.35), (2.45, 3.55)]; winr = [(-4.75, -3.45), (-3.35, -2.05), (-1.95, -.65), (-.55, .75), (.85, 2.15), (2.25, 3.4)]; Dq = {}
    for k, (s_, pk, ws) in {'l': (1, right, wins + winl), 'r': (-1, left, winr)}.items():
        for i, (a_, b_) in enumerate(ws): src, a, g_, _ = cutout(src, [(a_, 1.38), (b_, 1.38), (b_, 2.34), (a_, 2.34)], 'side', pk, .07, .03); extra_ += a; pane('s' + k + str(min(i // 3, 1)), g_)
    src, a, g_, _ = cutout(src, [(4.0, 1.2), (4.85, 1.2), (4.78, 2.3), (4.0, 2.34)], 'side', left, .07, .03); extra_ += a; pane('sr1', g_)
    for nm, (a_, b_) in dict(door_m=(-.8, .75), door_f=(3.72, 4.72)).items():
        i_, src, f1, f2 = carve(src, rpoly([(a_, .38), (b_, .38), (b_, 2.42), (a_, 2.42)], .05), 'side', right, .01, .05); extra_.append(soup(f2, RUBBER, .5)); D = []; mid = (a_ + b_) / 2; o_ = i_
        for u, v in ((a_ + .06, mid - .04), (mid + .04, b_ - .06)): o_, a, g_, _ = cutout(o_, [(u, .62), (v, .62), (v, 2.3), (u, 2.3)], 'side', right, .06, .03); D += a; pane(nm, g_)
        D += [soup(o_, CAR, sd(2)), soup(f1, RUBBER, .5), box(W2 - .012, W2 + .012, .42, 2.38, mid - .012, mid + .012, RUBBER, 0)]; Dq[nm] = D
    # 三段车体：前、中、后，前后围各带灯
    seg = {'nose': (3.62, 9), 'mid': (-1.4, 3.62), 'tail': (-9, -1.4)}; B = {}
    for k, (a_, b_) in seg.items():
        part_ = []
        for q in src:
            c, _ = clip(q, np.array([0, 0, 1.]), b_)
            if c is not None: c, _ = clip(c, np.array([0, 0, -1.]), -a_)
            if c is not None: part_.append(c)
        hi = [q for q in part_ if q[:, 1].mean() > 2.55]; lo = [q for q in part_ if q[:, 1].mean() <= 2.55]; B[k] = []; tone(B[k], hi, cream, cream, None); tone(B[k], lo, cream, red, .98)
    for c in extra_:
        z = c.pts()[:, 2].mean(); B['nose' if z > 3.62 else 'mid' if z > -1.4 else 'tail'].append(c)
    nz, tz = L2, -L2; n_, t_ = B['nose'], B['tail']; slope = lambda y: -max(0, y - 1.3) * .09
    n_ += [box(-.95, .95, 2.50, 2.84, nz + slope(2.6) - .06, nz + slope(2.6) + .012, PLASTIC, .01, {'+z': sub('h_led', .0, 0, .75, .5, 1.)}, seed=sd(2)), box(-.62, .62, .5, .62, nz - .01, nz + .012, RUBBER, 0)] + platebox(nz + .012, .72, 5)
    for s_ in (1, -1): n_ += lens(s_ * .92, .74, nz - .03, .34, .20, GALV, .06, 0.); n_ += [cyl((s_ * x, .74, nz), (s_ * x, .74, nz + .008), .065, 12, BLANK, em=1.) for x in (.86, 1.0)]; n_ += lens(s_ * .92, .58, nz - .03, .3, .06, PLASTIC, sd(5), .4); n_ += [tube([(s_ * 1.0, 2.55, nz - .1), (s_ * 1.18, 2.58, nz + .16), (s_ * 1.18, 2.3, nz + .2)], .016, 5, PLASTIC, sd(2)), box(s_ * 1.18 - .1, s_ * 1.18 + .1, 1.96, 2.32, nz + .17, nz + .23, PLASTIC, .025, {'-z': GALV}, seed=sd(2)).detail()]
    n_ += [tube([(x, 1.05, nz + .012), (x + .75, 1.5, nz + .0)], .01, 4, RUBBER) for x in (-.95, .02)]
    t_ += [box(-.55, .55, 2.52, 2.78, tz - .012, tz + .03, PLASTIC, .01, {'-z': sub('h_led', .0, 0, .75, .5, 1.)}, seed=sd(2)), box(-.85, .85, .78, 1.32, tz - .012, tz + .01, PLASTIC, .01, seed=sd(2))] + [box(-.8, .8, y, y + .02, tz - .025, tz - .012, PAINT, 0, seed=sd(5)) for y in np.arange(.84, 1.28, .07)] + platebox(tz - .01, .62, 5, -1)
    for s_ in (1, -1):
        for y, q, e in ((1.24, sd(5), .3), (1.10, sd(3), .35), (.96, sd(3), 1.)): t_ += lens(s_ * 1.06, y, tz + .015, .15, .11, PLASTIC, q, e, -1)
    # 腰线、侧面目的地牌、内饰
    fl = .52; C_ = dict(mid=(-1.4, 3.62), nose=(3.62, 4.95), tail=(-5.0, -1.4))
    for k, (a_, b_) in C_.items():
        bb = B[k]; bb += [box(-W2 + .05, W2 - .05, fl - .06, fl, a_, b_, IFLOOR, 0, {'-y': RUBBER}, seed=sd(6)), box(-W2 + .12, W2 - .12, 2.58, 2.60, a_, b_, ICEIL, 0)] + [box(s_ * .55 - .06, s_ * .55 + .06, 2.565, 2.58, a_ + .1, b_ - .1, BLANK, 0, em=.9) for s_ in (-1, 1)] + [box(s_ * (W2 - .06), s_ * (W2 - .035), fl, 1.36, a_, b_, IWALL, 0, {'+x' if s_ > 0 else '-x': RUBBER}, seed=sd(2)) for s_ in ((-1,) if k == 'mid' else (-1, 1))]
        for z in np.arange(a_ + .5, b_ - .3, .82):
            for s_ in (-1, 1):
                if k == 'nose' or (s_ > 0 and -1.0 < z < 1.0): continue
                bb += [box(s_ * .86 - .24, s_ * .86 + .24, .94, 1.0, z - .22, z + .22, FABRIC, 0, seed=sd(3)), box(s_ * .86 - .24, s_ * .86 + .24, 1.0, 1.55, z - .26, z - .19, FABRIC, 0, seed=sd(3)), box(s_ * .86 - .2, s_ * .86 + .2, fl, .94, z - .2, z + .2, RUBBER, 0)]
                bb.append(tube([(s_ * .60, fl, z - .24), (s_ * .60, 2.58, z - .24)], .014, 4, PAINT, sd(2), ends=False))
    B['mid'] += [box(-W2 + .055, W2 - .055, .28, fl - .06, -1.4, 2.4, RUBBER, 0), box(W2 - .03, W2 + .008, 2.42, 2.64, 1.1, 2.3, PLASTIC, 0, {'+x': sub('h_led', 0, 0, .75, .5, .9)}, seed=sd(2))]; B['tail'] += [box(-W2 + .4, W2 - .4, .3, fl - .06, -5.0, -1.4, RUBBER, 0)]; B['nose'] += seat(-.62, 4.3, .5, sd(5), .75) + [box(-1.1, 1.05, .55, 1.0, 4.86, 5.08, PLASTIC, .04, seed=sd(2)), lathe([(.21, -.014), (.23, 0), (.21, .014), (.196, 0), (.21, -.014)], (-.62, 1.12, 4.78), unit([0, .85, -.5]), 18, PLASTIC, sd(2)).detail()]
    for zz in (-1.6, .2, 1.6, 2.8): B['mid' if zz > -1.4 else 'tail'].append(tube([(-W2 + .5, 2.2, zz), (-W2 + .5, 2.2, zz + 1.0)], .013, 4, GALV))
    ids = {}
    for k, m in (('mid', 3900), ('nose', 2300), ('tail', 3300)): A.proto(k, 'core', 'car', B[k], 2.4, 'box', 0, mass=m); ids[k] = A.put(k)
    A.link(ids['mid'], ids['nose'], 60); A.link(ids['mid'], ids['tail'], 60)
    A.proto('roofbox', 'prop', 'steel', [box(-.75, .75, H - .005, H + .2, -1.1, .9, CAR, .06, seed=cream)] + [box(-.6, .6, H + .2, H + .206, z, z + .05, PAINT, 0, seed=sd(5)) for z in np.arange(-.9, .7, .12)], .6, 'box', 0, mass=190); A.link(ids['mid'], A.put('roofbox'), 12)
    for k, c in Dq.items(): A.proto(k, 'prop', 'car', c, .5, 'box', 0, mass=48); ids[k] = A.put(k); A.link(ids['nose' if k == 'door_f' else 'mid'], ids[k], 8)
    own = dict(ws='nose', rw='tail', sl0='tail', sl1='mid', sr0='tail', sr1='mid', door_m='door_m', door_f='door_f')
    for k in ('ws', 'rw'): A.proto('g_' + k, 'glass', 'glass', G[k], .1, 'none'); A.link(ids[own[k]], A.put('g_' + k), 1.)  # 侧窗敞着，看得见亮的车厢
    A.proto('wheel', 'prop', 'plastic', wheel(r, .28, .62, steel=True, seed=sd(7)), 1., 'hull', 0, mass=68)
    for s_ in (1, -1):
        for zc in wz: A.link(ids['mid' if zc > 0 else 'tail'], A.put('wheel', (s_ * (W2 - .16), r, zc), 0 if s_ > 0 else 180), 45)
    A.light, A.cap = 2.6, .85; A.lamps = [((s_ * .55, 2.5, z), .5) for s_ in (-1, 1) for z in np.arange(-4.5, 4.8, 1.5)]
    A.lights = [dict(pos=[s_ * .92, .74, L2 + .05], color=[1, .93, .82], intensity=220, range=24) for s_ in (1, -1)] + [dict(pos=[0, 2.2, 0], color=[1, .96, .88], intensity=18, range=6)] + [dict(pos=[s_ * 1.06, 1.0, -L2 - .1], color=[1, .08, .04], intensity=6, range=4) for s_ in (1, -1)]; return A

if __name__ == '__main__':
    only = sys.argv[1:]; J = [('car_sedan', SEDAN, sd(2), None, (0, 0), False, None), ('car_sedan_b', SEDAN, sd(0), None, (1, 0), False, None), ('car_sedan_c', SEDAN, sd(4), None, (4, 0), False, None), ('car_sedan_open', SEDAN, sd(3), None, (6, 0), True, None), ('car_taxi', TAXI, sd(7), sd(5), (2, 0), False, taxi_extra), ('car_taxi_open', TAXI, sd(7), sd(5), (5, 0), True, taxi_extra), ('car_taxi_b', TAXI, sd(6), None, (2, 0), False, taxi_extra), ('car_kei', KEI, sd(7), None, (7, 0), False, None), ('car_kei_b', KEI, sd(4), None, (3, 0), False, None), ('car_minivan', MINI, sd(1), None, (4, 0), False, None)]
    for n, g, c, t, p, o, e in J:
        if only and n not in only: continue
        A = passenger(n, g, c, t, p, '', o, e); A.finish(4)
    for n, f in (('car_van', lambda: van()), ('car_van_b', lambda: van('car_van_b', sd(4))), ('car_van_open', lambda: van('car_van_open', sd(0), True)), ('bus', bus)):
        if not only or n in only: f().finish(4)
