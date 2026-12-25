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
        if q < 1e-4 or th > 2.97: out.append(b); continue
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

def tone(acc, As, paint, P2, yt, yb=None, bk=.06):
    """上漆：yt 以下用第二色；yb(z)+bk 以下是黑色塑料裙边"""
    if not As: return
    hi, lo, sk = [], [], []
    for A in As:
        if yb is not None:
            n = np.array([0, 1., 0]); y = float(yb(np.clip(A[:, 2].mean(), -2.6, 2.6))) + bk; p, _ = clip(A, n, y); A, _ = clip(A, -n, -y)
            if p is not None: sk.append(p)
            if A is None: continue
        if yt is None or P2 == paint: hi.append(A); continue
        a, _ = clip(A, np.array([0, -1., 0]), -yt); b, _ = clip(A, np.array([0, 1., 0]), yt)
        if a is not None: hi.append(a)
        if b is not None: lo.append(b)
    for L_, ly, s_ in ((hi, CAR, paint), (lo, CAR, P2), (sk, PLASTIC, sd(2))):
        if L_: acc.append(soup(L_, ly, s_))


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
    k = [f.A for c in out for f in c.f if len(c.f) == 1]; B = [a.copy() for a in k]
    for a in B: a[:, :3] -= a[:, 3:6] * .015
    out.append(soup(flip(B), RUBBER)); return low, out  # 最后一件是轮罩朝里的一面
def lens(x, y, z, w, h, lay, seed, em, s_=1, d=.03): return [box(x - w / 2 - .015, x + w / 2 + .015, y - h / 2 - .015, y + h / 2 + .015, z - s_ * .02, z + s_ * .008, RUBBER, 0), box(x - w / 2, x + w / 2, y - h / 2, y + h / 2, z, z + s_ * d, lay, .008, seed=seed, em=em)]
def platebox(z, y, idx, s_=1, x=0): u, v = (idx % 4) * .25, (idx // 4) * .5; return [c.xf(rot('y', 0 if s_ > 0 else 180), (x, 0, z)) for c in (box(-.165, .165, y - .0825, y + .0825, 0, .012, PLASTIC, 0, {'+z': sub('h_plates', u + .006, v + .02, u + .244, v + .48, .02 if s_ > 0 else .25)}, seed=sd(0)), box(-.18, .18, y - .095, y + .095, -.01, 0, RUBBER, 0))]

if __name__ == '__main__':
    import cars, big
    only = sys.argv[1:]; T = {**{n: (lambda n=n: cars.make(n)) for n in cars.SETS}, **big.SETS}
    for n, f in T.items():
        if not only or n in only: f().finish(4)
