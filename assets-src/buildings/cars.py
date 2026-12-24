"""乘用车：轿车、方盒出租车、轻自动车、厢式车。车身放样成光滑曲面，再按投影多边形切出缝、窗、灯；灯和格栅是凹进去的真腔体，座舱掏空带内饰。
车头 +Z，原点在地面中心。整车没有固定件，是一个动体；受力够大时门、盖、保险杠、轮子各自掉，车身碎成压瘪的四截。"""
from scipy.interpolate import PchipInterpolator
from vehicles import *
SILV, DARK, BLK = sd(2), sd(3), sd(2)  # CAR 银、CAR 深灰、PLASTIC 黑

class Surf:
    """曲面取点：沿某个轴从外往里打，返回最外侧的点和法线"""
    def __init__(s, As, view):
        T, N = [], []
        for a in As:
            for i in range(1, len(a) - 1): T.append(a[[0, i, i + 1], :3]); N.append(a[[0, i, i + 1], 3:6])
        s.T, s.N, (s.a, s.b) = np.array(T), np.array(N), AX[view]; s.c = 3 - s.a - s.b; p = s.T[:, :, [s.a, s.b]]; e1, e2 = p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]; s.p0, s.e1, s.e2 = p[:, 0], e1, e2; s.det = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]
    def __call__(s, u, v, sg=1):
        d = np.array([u, v]) - s.p0; ok = np.abs(s.det) > 1e-9; dt = np.where(ok, s.det, 1); x = (d[:, 0] * s.e2[:, 1] - d[:, 1] * s.e2[:, 0]) / dt; y = (s.e1[:, 0] * d[:, 1] - s.e1[:, 1] * d[:, 0]) / dt
        for tol in (.002, .05, .4):
            m = np.where(ok & (x > -tol) & (y > -tol) & (x + y < 1 + tol))[0]
            if len(m): break
        else: i, j = np.unravel_index(np.argmin(((s.T[:, :, [s.a, s.b]] - (u, v)) ** 2).sum(2)), (len(s.T), 3)); q = s.T[i, j].copy(); q[s.a], q[s.b] = u, v; return q, unit(s.N[i, j])
        w = np.stack([1 - x[m] - y[m], x[m], y[m]], 1); P = np.einsum('ij,ijk->ik', w, s.T[m]); k = int(np.argmax(P[:, s.c] * sg)); q = P[k].copy(); q[s.a], q[s.b] = u, v; return q, unit(w[k] @ s.N[m[k]])

def lining(As, d, lay, seed=.5, tag=None, thin=.42):
    """内衬：外壳往里偏一层、法线朝里；面减到四成多"""
    c = soup(flip([inset(a, d) for a in As]), lay, seed, tag=tag); n = sum(len(f.A) - 2 for f in c.f)
    if n > 160 and thin < 1: c.f = decim(c.f, int(n * thin), 3.)
    for f in c.f: f.tag = tag
    return c
def inset(a, d): b = a.copy(); b[:, :3] -= b[:, 3:6] * d; return b
def dice(As, step, view='front'):
    """按投影网格细分，给发光留渐变"""
    for ax in AX[view]:
        n = np.zeros(3); n[ax] = 1; lo = min(a[:, ax].min() for a in As); hi = max(a[:, ax].max() for a in As); k = max(1, int(round((hi - lo) / step)))
        for c in np.linspace(lo, hi, k + 1)[1:-1]:
            o = []
            for a in As:
                p, ch = clip(a, n, c); q, _ = clip(a, -n, -c)
                o += [a] if p is None or q is None or not ch else [p, q]
            As = o
    return As
def glow(c, fn):
    for f in c.f:
        for v in f.A: v[10] = fn(v[0], v[1], v[2])
    return c
def pillow(x, y, z, sx, sy, sz, lay=FABRIC, seed=sd(5), e=.55, nu=8, nv=4, R=None):
    """圆角软垫（超椭球），原点在中心"""
    pw = lambda c: math.copysign(abs(c) ** e, c); P = [[np.array([sx * pw(math.cos(v)) * pw(math.cos(u)), sy * pw(math.sin(v)), sz * pw(math.cos(v)) * pw(math.sin(u))]) for u in np.arange(nu) * 2 * math.pi / nu + math.pi / nu] for v in np.linspace(-math.pi / 2, math.pi / 2, nv + 1)]; fs = []
    for i in range(nv):
        for j in range(nu):
            k = (j + 1) % nu; q = [P[i][j], P[i + 1][j], P[i + 1][k], P[i][k]]; fs.append(np.array([q[1], q[2], q[3]] if i == 0 else [q[0], q[1], q[3]] if i == nv - 1 else q))
    c = soup(smooth(orient(fs, lambda c: np.zeros(3)), 62), lay, seed).detail(); [f.A.__setitem__((slice(None), slice(6, 8)), f.A[:, 6:8] * .25) for f in c.f if lay != FABRIC]; return c.xf(R, (x, y, z))
def chair(x, z, y, s=sd(5), w=.25, head=True):
    """前排座椅：坐垫、靠背两侧翼、头枕、滑轨"""
    R = rot('x', -16); up = lambda v: np.array([x, y + .20, z - .24]) + R @ np.array(v, float); at = lambda c, v: c.xf(None, up(v)); k = [pillow(x, y + .15, z + .02, w * .8, .075, .25, seed=s), pillow(x - w * .82, y + .16, z, .05, .09, .24, seed=s, nu=8, nv=4), pillow(x + w * .82, y + .16, z, .05, .09, .24, seed=s, nu=8, nv=4)]
    k += [pillow(*up((0, .29, 0)), w * .78, .30, .065, seed=s, R=R), pillow(*up((-w * .84, .26, .03)), .05, .27, .075, seed=s, R=R, nu=8, nv=4), pillow(*up((w * .84, .26, .03)), .05, .27, .075, seed=s, R=R, nu=8, nv=4), box(x - w * .8, x + w * .8, y, y + .09, z - .22, z + .22, PLASTIC, 0, seed=BLK, hide='-y')]
    if head: k += [pillow(*up((0, .69, .01)), .125, .085, .05, seed=s, R=R, nu=8, nv=4)] + [tube([up((q, .56, 0)), up((q, .64, .0))], .007, 4, CAR, SILV) for q in (-.05, .05)]
    return k
def bench(z, y, w, s=sd(5), high=False, hr=.66):
    R = rot('x', -20); up = lambda v: np.array([0, y + .20, z - .24]) + R @ np.array(v, float); k = [pillow(q * w * .5, y + .14, z + .02, w * .5, .085, .25, seed=s, nu=10) for q in (-1, 1)] + [pillow(*up((q * w * .5, .29, 0)), w * .5, .30, .075, seed=s, R=R, nu=10) for q in (-1, 1)] + [box(-w, w, y - .02, y + .1, z - .2, z + .2, PLASTIC, 0, seed=BLK)]
    if high: k += [pillow(*up((q * w * .55, hr, .01)), .12, .065, .05, seed=s, R=R, nu=8, nv=4) for q in (-1, 1)]
    return k
def torus(c, ax, R, r, lay, seed, n=20, m=6):
    a, b, d = frame_of(unit(ax)); c = np.asarray(c, float); return tube([c + R * (a * math.cos(t) + b * math.sin(t)) for t in np.linspace(0, 2 * math.pi, n + 1)], r, m, lay, seed, ends=False).detail()
def steering(x, y, z, R=.18):
    ax = unit([0, .48, -.88]); a, b, d = frame_of(ax); c = np.array([x, y, z]); k = [torus(c, ax, R, .013, PLASTIC, BLK), lathe([(.062, -.03), (.066, .0), (.05, .018), (0, .022)], c, ax, 12, PLASTIC, BLK).detail(), tube([c - ax * .03, c - ax * .30], .022, 6, PLASTIC, BLK)]
    return k + [tube([c + v * .05, c + v * (R - .005)], [.018, .011], 5, PLASTIC, BLK) for v in (a, -a, -b if b[1] > 0 else b)]

# ---------- 轮子 ----------
def wheel(r=.315, w=.2, rim=.64, spokes=10, steel=False, seed=SILV, n=26):
    """轴沿 X，外侧 +X，中心原点。胎面三道沟、胎肩、胎侧凸圈；铝轮是带锥度内凹的双辐，铁轮是冲压盘加盖"""
    h = w / 2; q = r * rim; g = h * .5; d_ = .007
    tr = [(q, -h * .9), (r * .955, -h * .93), (r * .992, -h * .74)] + [(r, -.10 * h), (r - d_, -.04 * h), (r - d_, .04 * h), (r, .10 * h)] + [(r * .992, h * .74), (r * .955, h * .93), (r * .84, h * 1.01), (q * 1.03, h * .93)]
    t = [lathe(tr, axis='x', n=n, lay=RUBBER, crease=.8), lathe([(q * 1.03, h * .93), (q * .985, h * 1.0), (q * .945, h * .82), (q * .93, -h * .9)], axis='x', n=n, lay=CAR, seed=seed, crease=.7)]
    back = lathe([(0, -h * .35), (q * .93, -h * .35)], axis='x', n=14, lay=RUBBER, seed=.5); t.append(back)
    for f in back.f:
        if f.A[0, 3] < 0: f.A = f.A[::-1].copy(); f.A[:, 3:6] *= -1
    if steel:
        t += [lathe([(q * .94, h * .30), (q * .84, h * .42), (q * .70, h * .20), (q * .52, h * .46), (q * .34, h * .50), (q * .30, h * .66), (q * .1, h * .72), (0, h * .72)], axis='x', n=24, lay=CAR, seed=seed, crease=.6)] + [cyl((h * .24, q * .7 * math.cos(a), q * .7 * math.sin(a)), (h * .285, q * .7 * math.cos(a), q * .7 * math.sin(a)), q * .085, 8, RUBBER) for a in np.arange(8) * math.pi / 4]
        t += [cyl((h * .44, q * .43 * math.cos(a), q * .43 * math.sin(a)), (h * .60, q * .43 * math.cos(a), q * .43 * math.sin(a)), .011, 6, CAR, seed=DARK) for a in np.arange(5) * 2 * math.pi / 5]
    else:
        t += [lathe([(q * .72, -h * .1), (q * .72, 0), (q * .22, 0), (q * .22, h * .3)], axis='x', n=20, lay=CAR, seed=DARK), box(-h * .3, h * .22, q * .38, q * .78, -q * .5, -q * .12, CAR, .015, seed=sd(5)).detail()]
        for i in range(spokes):  # 两根一组，毂处并拢、辋处分开，中段内凹
            sg = 1 if i % 2 else -1; off = lambda y: sg * np.interp(y, [q * .2, q * .96], [q * .06, q * .25]); S_ = []
            for rr, x, hw, th in ((q * .20, h * .62, q * .055, h * .34), (q * .56, h * .50, q * .048, h * .26), (q * .955, h * .82, q * .07, h * .30)): k = off(rr); S_.append([(x - th, rr, k - hw * 1.15), (x, rr, k - hw * .7), (x, rr, k + hw * .7), (x - th, rr, k + hw * 1.15)])
            fs = [np.array([S_[j][m], S_[j][m + 1], S_[j + 1][m + 1], S_[j + 1][m]]) for j in range(2) for m in range(3)]
            t.append(soup(smooth(orient(fs, lambda c, o=off: np.array([h * .3, c[1], o(c[1])])), 30), CAR, seed).xf(rot('x', (i // 2) * 720 / spokes)))
        t += [lathe([(q * .25, h * .38), (q * .235, h * .66), (q * .19, h * .72), (q * .11, h * .70), (q * .10, h * .78), (0, h * .80)], axis='x', n=16, lay=CAR, seed=seed)]
        t += [cyl((h * .66, q * .165 * math.cos(a), q * .165 * math.sin(a)), (h * .76, q * .165 * math.cos(a), q * .165 * math.sin(a)), .010, 6, CAR, seed=DARK) for a in np.arange(5) * 2 * math.pi / 5 + .3]
    t.append(tube([(h * .8, q * .9, 0), (h * .98, q * .86, 0)], .004, 4, RUBBER))
    for c in t: c.body = False
    t[0].body = True; return t

def headlamp(low, poly, bs, drl, pick, dep=.055, r_=.022, chrome=SILV, em=1.):
    """大灯：灯面退进去成腔体，反光底随灯泡渐亮，投射筒加导光条。返回 (剩余面, 零件)"""
    hl = rpoly(poly, r_); i_, low, _, fo = carve(low, hl, 'front', pick, 0, dep); bk = dice(i_, .05); sf = Surf(bk, 'front'); near = lambda x, y, z: max(math.exp(-(((x - bx) ** 2 + (y - by) ** 2) / (r * 1.9) ** 2)) for bx, by, r in bs)
    fb = [glow(soup(bk, CAR, chrome, 0, dep - .003), lambda x, y, z: em * (.02 + .42 * near(x, y, z))), glow(soup(fo, CAR, DARK), lambda x, y, z: em * .10 * near(x, y, z))]
    for bx, by, r in bs: p, _ = sf(bx, by); p = p - (0, 0, dep + .007); fb += [lathe([(r * 1.32, .0), (r * 1.36, .020), (r * 1.22, .030), (r * 1.06, .022)], p, 'z', 14, CAR, SILV).detail(), lathe([(r * 1.06, .016, BLANK, .55 * em, .5), (r * .8, .026, BLANK, em, .5), (0, .034, BLANK, em, .5)], p, 'z', 14, BLANK, .5, em).detail()]
    for x0, x1, y0, y1 in drl: fb.append(tube([sf(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)[0] - (0, 0, .030) for t in np.linspace(0, 1, 6)], .0065, 5, BLANK, .5, .75 * em))
    fb.append(tube([sf(*p)[0] - (0, 0, .004) for p in np.vstack([hl, hl[:1]])], .0035, 4, CAR, SILV, ends=False)); return low, fb

# ---------- 车身 ----------
def grp_smooth(fs, ids, ang):
    """分组算平滑法线：组之间是硬棱（腰线）"""
    out = [None] * len(fs)
    for g in sorted(set(ids)):
        k = [i for i in range(len(fs)) if ids[i] == g]
        for i, a in zip(k, smooth([fs[i] for i in k], ang)): out[i] = a
    return out
def loft(lv, crease=(), cap=None, ts=None, ns=16, nc=6, nf=8):
    """levels 放样，返回 (面, 组号)。cap(x,z,d) 给顶面隆起，d 是离边的归一距离"""
    R = [np.array([(x, y(z) if callable(y) else y, z) for x, z in o]) for o, y in lv]; n = len(R[0]); fs, ids, g = [], [], 0
    for k in range(len(R) - 1):
        g += k in crease
        for j in range(n): i = (j + 1) % n; fs.append(np.array([R[k + 1][j], R[k + 1][i], R[k][i], R[k][j]])); ids.append(g)
    if cap is not None:
        T = R[-1]; G = []; E0 = T[:, [0, 2]]; E1 = np.roll(E0, -1, 0) - E0; el = (E1 ** 2).sum(1) + 1e-12
        def edge(p): t = np.clip(((p - E0) * E1).sum(1) / el, 0, 1); return float(np.sqrt(((E0 + E1 * t[:, None] - p) ** 2).sum(1)).min())
        for a, b in half_pairs(T, ns, nc, nf):
            row = [T[a] + (T[b] - T[a]) * t for t in ts]
            for p in row: p[1] += cap(p[0], p[2], min(edge(p[[0, 2]]), .4) / .4)
            G.append(row)
        for q in (G[1], G[-2]): z0 = (T[half_pairs(T, ns, nc, nf)[0 if q is G[1] else -1][0]]); fs.append(np.array([q[0], q[-1], z0])); ids.append(g)
        G = G[1:-1]  # 首尾一行缩成一点，单独补三角，不然鼻尖上有碎面
        for i in range(len(G) - 1):
            for k in range(len(ts) - 1): fs.append(np.array([G[i][k], G[i][k + 1], G[i + 1][k + 1], G[i + 1][k]])); ids.append(g)
    return fs, ids
def orient2(fs, ids, c):
    o, q = [], []
    for f, i in zip(fs, ids):
        nn = newell(f)
        if np.linalg.norm(nn) < 1e-8: continue
        m = f.mean(0); o.append(f if nn @ (m - c(m)) > 0 else f[::-1]); q.append(i)
    return o, q
def nx(As, s_): return np.array([a[:, 3].mean() * s_ for a in As])
def seamline(sf, pts, view, sg, wd=.004, up=.0012, lay=RUBBER):
    """画在曲面上的细缝（油箱盖、雨刷盖），不切几何"""
    Q = []; m = len(pts); c = np.mean(pts, 0)
    for i in range(m):
        a, b = np.array(pts[i], float), np.array(pts[(i + 1) % m], float); n = unit(np.array([b[1] - a[1], a[0] - b[0]])) * wd / 2; P = []
        for q in (a - n, b - n, b + n, a + n): p, nn = sf(*q, sg); P.append(p + nn * up)
        P = np.array(P); ax = 3 - sum(AX[view]); Q.append(card(P if newell(P)[ax] * sg > 0 else P[::-1], lay))
        Q[-1].f[0].tag = 'gap'
    return Q

def passenger(name, g, paint, P2=None, plate=0, openl=False, extra=None):
    A = Asset(name); A.dirt = .45; A.aofab = .34; L2 = g['L'] / 2; W2 = g['W'] / 2; wb = g['wb'] / 2; wr = g['wr']; H = g['H']; q = g['cab']; P2 = paint if P2 is None else P2; yt = g.get('two')
    ys = PchipInterpolator(*g['belt']); yb = PchipInterpolator([-L2 - .3, -L2, -wb - .5, wb + .45, L2, L2 + .3], [.33, .32, .20, .19, .24, .25]); cz = lambda z: np.clip(z, -L2, L2)
    body, G, parts = [], {}, {}; plast = lambda As, s_=BLK, **k: soup(As, PLASTIC, s_, **k)
    # 下车身：门槛内收、门板微凹、肩线一道硬棱、上沿收圆
    fz = [(0, -.13, -.14, -.09), (.05, -.055, -.065, -.04), (.13, -.026, -.028, -.016), (.30, -.008, -.006, -.002), (.52, -.004, .0, .0), (.70, .004, -.006, -.004), (.785, .010, -.014, -.010), (.83, -.004, -.026, -.020), (.92, -.026, -.056, -.044), (.97, -.052, -.090, -.070), (1., -.092, -.14, -.105)]
    rg = lambda dw, df, dr: ring(W2 + dw, L2 + df - g['bf'], -L2 - dr + g['br'], g['rf'], g['rr'], g['bf'], g['br'], 19, 5, 8, bulge=.012)
    lv = [(rg(dw, df, dr), (lambda t: lambda z: yb(cz(z)) + (ys(cz(z)) - yb(cz(z))) * t)(t)) for t, dw, df, dr in fz]
    half = [0, .04, .11, .20, .26, .5]; ts = half + [1 - t for t in half[-2::-1]]; ridge = g.get('ridge', .016)
    crown = lambda x, z, d: g['crown'] * (1 - (1 - d) ** 2) + ridge * np.interp(abs(x) / W2, [.40, .52, .9], [0, 1, 1]) * (z > q['fb'] - .1) * min(1, d * 4) * np.interp(z, [q['fb'], q['fb'] + .5, L2 - .15], [1, 1, .1])
    fs, ids = loft(lv, (7,), crown, ts, 19, 5, 8); fs, ids = orient2(fs, ids, lambda c: np.array([0, .55, np.clip(c[2], -L2 + .7, L2 - .7)])); low = grp_smooth(fs, ids, 40)
    # 座舱壳
    cl = []; top = q['roof']
    for t, k in ((-.03, 0), (.0, 0), (.3, .010), (.62, .012), (.86, .003), (.94, -.012), (.985, -.040), (1., -.085)):
        f = lambda a, b: a + (b - a) * min(t, .9) / .9; e = 0 if t < .94 else .012 if t < .98 else .045 if t < .99 else .10
        cl.append((ring(f(q['wb'], q['wt']) + k, f(q['fb'], q['ft']) - e - f(q['bow'], q['bow'] * .7), f(q['rb'], q['rt']) + e + f(q['rbow'], q['rbow'] * .7), q['cr'], q['cr2'], f(q['bow'], q['bow'] * .7), f(q['rbow'], q['rbow'] * .7), 14, 5, 6), (lambda t: lambda z: ys(np.clip(z, q['rb'], q['fb'])) - .015 + (top - ys(np.clip(z, q['rb'], q['fb'])) + .015) * t)(t)))
    fs, ids = loft(cl, (), lambda x, z, d: .05 * (1 - (1 - d) ** 2), [0, .06, .18, .34, .5, .66, .82, .94, 1], 14, 5, 6); fs, _ = orient2(fs, ids, lambda c: np.array([0, 1.0, np.clip(c[2], q['rt'] + .3, q['ft'] - .3)])); cab = smooth(fs, 40)
    # 内板：下车身往里偏一层
    lin = flip([inset(a, .04) for a in smooth(orient(shell([lv[i] for i in (1, 3, 5, 7, 9)]), lambda c: np.array([0, .55, np.clip(c[2], -L2 + .7, L2 - .7)])), 50)])
    # 轮拱：切洞、内衬、外翻的唇边
    side = {s_: Surf([a for a in low if a[:, 3].mean() * s_ > .25], 'side') for s_ in (1, -1)}; ra = wr + .045; yc = wr + .012
    for s_, pk in ((1, right), (-1, left)):
        for zc in (wb, -wb):
            c = circ2((zc, yc), ra, 32); _, low, _, fo = carve(low, c, 'side', pk, 0, .05); body.append(soup(fo, RUBBER, tag='gap')); _, lin, _, _ = carve(lin, circ2((zc, yc), ra + .01, 18), 'side', lambda A, s_=s_: A[:, 3].mean() * s_ < -.3)
            th = np.radians(np.linspace(-14, 194, 19)); pr = [(zc + ra * math.cos(a), yc + ra * math.sin(a)) for a in th]; x0, x1 = s_ * (W2 - .03), s_ * (W2 - .29)
            for i in range(18): Q = [(x0, pr[i][1], pr[i][0]), (x0, pr[i + 1][1], pr[i + 1][0]), (x1, pr[i + 1][1], pr[i + 1][0]), (x1, pr[i][1], pr[i][0])]; body.append(card(Q if s_ < 0 else Q[::-1], RUBBER)); body[-1].f[0].tag = 'gap'
            Q = [(x1, y, z) for z, y in pr]; body.append(Comp([Face(mk(Q if (newell(np.array(Q)) @ (s_, 0, 0)) > 0 else Q[::-1]), RUBBER)], False, False))
            g2 = body[-19:]; body.append(soup(flip([inset(f.A, .015) for c_ in g2 for f in c_.f]), FABRIC, sd(5)))  # 轮罩朝车里的一面
            th = np.radians(np.linspace(-9, 189, 19)); at = lambda r, up: [(lambda p, n: p + np.array([s_ * up, 0, 0]))(*side[s_](zc + r * math.cos(a), max(yc + r * math.sin(a), .20), s_)) for a in th]; R0, R1, R2 = at(ra + .034, .0005), at(ra + .012, .010), at(ra - .002, .007); R3 = [p - np.array([s_ * .03, 0, 0]) for p in R2]; lip = []
            for a, b in ((R0, R1), (R1, R2), (R2, R3)): lip += [np.array([a[i], a[i + 1], b[i + 1], b[i]]) for i in range(18)]
            lip = [f if (newell(f) @ (s_, 0, 0) > 0 if i < 36 else newell(f) @ (0, yc - f[:, 1].mean(), zc - f[:, 2].mean()) > 0) else f[::-1] for i, f in enumerate(lip)]; tone(body, smooth(lip, 45), paint, P2, yt)
    pside = {s_: (lambda A, s_=s_: A[:, 0].mean() * s_ > .3) for s_ in (1, -1)}
    # 座舱口：掏空顶板，露出里面；窗台内沿和门内板
    zr, zf = q['rb'] + g.get('shelf', .30), q['fb'] - .14; a_ = q['wb'] - .055; topf = lambda A: A[0, 4] > .3 and A[:, 1].mean() > .6
    ins, low, _, _ = carve(low, np.array([(-a_ - .05, q['rb'] + .02), (a_ + .05, q['rb'] + .02), (a_ + .05, zf - .06), (a_ - .08, zf + .10), (-a_ + .08, zf + .10), (-a_ - .05, zf - .06)]), 'top', topf)
    _, sill, _, _ = carve(ins, np.array([(-a_, zr), (a_, zr), (a_, zf - .10), (a_ - .1, zf), (-a_ + .1, zf), (-a_, zf - .10)]), 'top', topf); fl = g.get('floor', .26); arch_ = lambda z: min(abs(z - wb), abs(z + wb)) < ra + .10; fz_ = lambda z: yc + ra + .035 if arch_(z) else fl; zz = np.linspace(zr, zf - .10, 13); trim = []
    for s_ in (1, -1):
        for z0, z1 in zip(zz[:-1], zz[1:]):
            for f0, f1, x0, x1 in ((0, .42, 0, .012), (.42, .48, .012, -.02), (.48, 1, -.02, -.01)):
                b0 = fz_((z0 + z1) / 2); yy = lambda z, f, b0=b0: ys(z) + .005 - (ys(z) - b0) * f; Q = np.array([(s_ * (a_ + x0), yy(z0, f0), z0), (s_ * (a_ + x0), yy(z1, f0), z1), (s_ * (a_ + x1), yy(z1, f1), z1), (s_ * (a_ + x1), yy(z0, f1), z0)]); trim.append(mk(Q if newell(Q)[0] * s_ < 0 else Q[::-1]))
    for A_ in trim: uvbox(A_, A_[0, 3:6], np.zeros(3))
    # 侧窗：整条黑色窗区里开玻璃
    seals = []; dlo = {}
    for s_, pk, sd_ in ((1, right, 'l'), (-1, left, 'r')):
        d, cab, _, _ = carve(cab, rpoly(g['dlo'], .06), 'side', pk, 0)
        for k, wp in g['wins'].items(): gi, d, _, fo = carve(d, rpoly(wp, .04), 'side', pk, 0, .016); seals.append((s_, k, fo)); G[k + sd_] = [soup(gi, BLANK, .5, 0, .010)]
        dlo[s_] = d
    for key, pk in (('ws', fr_), ('rw', rr_)):
        P = np.array(g[key], float); blk, cab, _, _ = carve(cab, rpoly(P, .08), 'front', pk, 0); c = P.mean(0); inner = rpoly([p + unit(c - p) * .032 for p in P], .06); gi, fr0, _, fo = carve(blk, inner, 'front', pk, 0, .012); body += [soup(fr0, RUBBER), soup(fo, RUBBER)]; G[key] = [soup(gi, BLANK, .5, 0, .008)]
    # 雨刷盖板（黑），连同风挡下沿那条
    wy = min(p[1] for p in g['ws']) + .012; n_ = np.array([0, 1., 0]); fcab = [a for a in cab if a[0, 5] > .2]; cab = [a for a in cab if a[0, 5] <= .2] + [b for a in fcab for b in (clip(a, -n_, -wy)[0],) if b is not None]; body.append(plast([b for a in fcab for b in (clip(a, n_, wy)[0],) if b is not None]))
    ck, low, _, fo = carve(low, np.array([(-a_ + .02, zf - .02), (a_ - .02, zf - .02), (a_ - .06, g['hoodz'][0] - .006), (-a_ + .06, g['hoodz'][0] - .006)]), 'top', topf, 0, .008); body += [plast(ck), plast(fo)]
    # ---- 灯 ----
    fb, rb = [], []
    for s_ in (1, -1):
        mir = lambda P: np.array([(s_ * x, y) for x, y in P])[::s_]
        low, k = headlamp(low, mir(g['hl']), [(s_ * x, y, r) for x, y, r in g['bulb']], [(s_ * x0, s_ * x1, y0, y1) for x0, x1, y0, y1 in g['drl']], lambda A: A[0, 5] > .05 and A[:, 0].mean() * s_ > .2 and A[:, 2].mean() > L2 - .8); fb += k
        tl = rpoly(mir(g['tl']), .022); i_, low, _, fo = carve(low, tl, 'front', lambda A: A[0, 5] < -.05 and A[:, 0].mean() * s_ > .2 and A[:, 2].mean() < -L2 + .8, 0, .016); tx = dice(i_, .045); ty0, ty1 = g['tzone']  # ty0..ty1 之间是白色倒车灯和橙色转向灯
        sf = Surf(tx, 'front'); tb = g['tll']; hot = lambda x, y, z: max(1. if a - .004 < s_ * x < b + .004 and c - .004 < y < d + .004 else .8 * math.exp(-((max(a - s_ * x, s_ * x - b, 0) ** 2 + max(c - y, y - d, 0) ** 2) / .035 ** 2)) for a, b, c, d in tb)
        xm = np.mean([p[0] for p in g['tl']]) - .02; cutp = lambda As, n, o: [b for a in As for b in (clip(a, np.array(n, float), o)[0],) if b is not None]; red = cutp(tx, (0, 1, 0), ty0 - .003) + cutp(tx, (0, -1, 0), -ty1 - .003); oth = cutp(cutp(tx, (0, -1, 0), -ty0 - .003), (0, 1, 0), ty1 - .003); rb += [glow(soup(red, PLASTIC, sd(3), 0, .010), lambda x, y, z: .012 + .34 * hot(x, y, z)), soup(cutp(oth, (-s_, 0, 0), -xm - .003), PLASTIC, sd(5), .006, .010), soup(cutp(oth, (s_, 0, 0), xm - .003), PLASTIC, sd(0), 0, .010), soup(i_, PLASTIC, BLK, 0, .015), soup(fo, PLASTIC, BLK)]
        for a, b, c, d in tb: n = max(4, int((b - a) / .03)); rb += [tube([sf(s_ * (a + (b - a) * t), (c + d) / 2, -1)[0] + (0, 0, .0085) for t in np.linspace(0, 1, 6)], (d - c) * .32, 5, PLASTIC, sd(3), .95)] if b - a > d - c else [tube([sf(s_ * (a + b) / 2, c + (d - c) * t, -1)[0] + (0, 0, .0085) for t in np.linspace(0, 1, 5)], (b - a) * .26, 5, PLASTIC, sd(3), .95)]
        rb.append(tube([sf(*p, -1)[0] + (0, 0, .001) for p in np.vstack([tl, tl[:1]])], .003, 4, PLASTIC, BLK, ends=False))
    # 格栅：先切一圈亮框，再切进去一个黑腔，横条跟着弧面
    for gi_, (P, n, frame) in enumerate(g['grille']):
        P = np.array(P, float); m = P.mean(0); pk = lambda A: A[0, 5] > .2 and A[:, 2].mean() > L2 - .6; out = rpoly([p + unit(p - m) * .018 for p in P], .035); r_, low, _, fo0 = carve(low, out, 'front', pk, 0, .004); i_, r_, _, fo = carve(r_, rpoly(P, .025), 'front', pk, 0, .05); sf = Surf(i_, 'front'); fb += [soup(r_, CAR, SILV if frame else 0.) if frame else plast(r_), soup(i_, RUBBER, .5, 0, .048, 'gap'), plast(fo)]
        y0, y1 = P[:, 1].min(), P[:, 1].max()
        for k in range(n):
            y = y0 + (y1 - y0) * (k + .6) / (n + .2); xs = [p for a, b in zip(P, np.roll(P, -1, 0)) if (a[1] - y) * (b[1] - y) < 0 for p in [a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])]]; x0, x1 = min(xs) + .004, max(xs) - .004; X = np.linspace(x0, x1, 7); pt = [sf(x, y)[0] for x in X]; hh = .0055 if frame else .005; Q = []
            for a, b in zip(pt[:-1], pt[1:]):
                f = lambda p, dy, dz: p + np.array([0, dy, -dz]); Q += [[f(a, -hh, .010), f(b, -hh, .010), f(b, hh, .014), f(a, hh, .014)], [f(a, hh, .014), f(b, hh, .014), f(b, hh, .040), f(a, hh, .040)], [f(a, -hh, .040), f(b, -hh, .040), f(b, -hh, .010), f(a, -hh, .010)]]
            fb.append(soup(smooth([np.array(v) for v in Q], 40), CAR if frame else PLASTIC, SILV if frame else BLK))
    if g.get('badge'): x, y = 0, g['badge']; p, nn = Surf([f.A for c in fb for f in c.f if f.lay == RUBBER] or low, 'front')(x, y); fb.append(lathe([(.052, -.03), (.055, .0), (.047, .006), (.040, .004), (.040, .002), (.012, .003), (0, .005)], (0, y, p[2] - .002 + .05), 'z', 20, CAR, SILV).detail())
    for x, y, r in g['fog']:
        for s_ in (1, -1):
            pk = lambda A: A[0, 5] > .1 and A[:, 0].mean() * s_ > .2 and A[:, 2].mean() > L2 - .8; o_, low, _, f0 = carve(low, circ2((s_ * x, y), r * 1.6, 16), 'front', pk, 0, .02); i_, o_, _, f1 = carve(o_, circ2((s_ * x, y), r * 1.12, 16), 'front', pk, 0, .02)
            if i_: p = Surf(i_, 'front')(s_ * x, y)[0]; fb += [plast(o_), plast(f1), lathe([(r * 1.1, -.035), (r * .5, -.045), (0, -.047)], p, 'z', 16, CAR, SILV).detail(), lathe([(r * .42, -.044), (r * .40, -.028), (0, -.022)], p, 'z', 10, CAR, SILV).detail()]
    fs_, rs_ = Surf([a for a in low if a[0, 5] > .1], 'front'), Surf([a for a in low if a[0, 5] < -.1], 'front')
    # ---- 门：同一多边形切车身、窗区、座舱、内板 ----
    sdk = plast; sa = {s_: Surf([a for a in low if a[:, 3].mean() * s_ > .25], 'side') for s_ in (1, -1)}
    for s_, sd_ in ((1, 'l'), (-1, 'r')):
        pk = pside[s_]; pin = lambda A, s_=s_: A[:, 0].mean() * s_ > .3
        for k, dp in g['doors'].items():
            poly = rpoly(dp, .05); a, low, f1, f2 = carve(low, poly, 'side', pk, .006, .022); b, cab, f3, f4 = carve(cab, poly, 'side', pk, .006, .022); d, dlo[s_], f5, f6 = carve(dlo[s_], poly, 'side', pk, .006, .022); c, lin, _, _ = carve(lin, poly, 'side', pin, -.02); t, trim, _, _ = carve(trim, poly, 'side', pin, 0); si, sill, _, _ = carve(sill, poly, 'side', pin, 0)
            D = [plast(c), soup(d, RUBBER), plast(si), lining(b + d, .032, PLASTIC, sd(1)), soup(f1 + f3 + f5, RUBBER, tag='gap')]; tone(D, a, paint, P2, yt, yb); tone(D, b, paint, P2, yt); body.append(soup(f2 + f4 + f6, RUBBER, tag='gap')); hi = [x for x in t if x[:, 1].mean() > ys(x[:, 2].mean()) - .26]; lo_ = [x for x in t if x[:, 1].mean() <= ys(x[:, 2].mean()) - .26]
            if hi: D.append(soup(hi, FABRIC, g.get('trimc', sd(5))))
            if lo_: D.append(plast(lo_, sd(1)))
            z0, z1 = min(p[0] for p in dp), max(p[0] for p in dp); zm = (z0 + z1) / 2; ym = ys(zm) - .20; D += [box(s_ * (a_ - .07), s_ * (a_ + .02), ym - .035, ym, zm - .26, zm + .20, PLASTIC, .014, seed=BLK).detail(), box(s_ * (a_ - .02), s_ * (a_ + .02), ym + .05, ym + .075, zm + .10, zm + .22, CAR, .008, seed=SILV).detail()]; parts['door_' + k + sd_] = D
    for s_, k, fo in seals: sd_ = 'l' if s_ > 0 else 'r'; (parts['door_' + k + sd_] if k in g['doors'] else body).append(soup(fo, RUBBER))
    body += [soup(dlo[1] + dlo[-1], RUBBER), plast(sill), lining(cab + dlo[1] + dlo[-1], .032, FABRIC, sd(4)), plast(trim, sd(1))]
    # ---- 机盖、后盖 ----
    def lid(key, poly, lift=.028):
        nonlocal low
        a, low, f1, f2 = carve(low, rpoly(poly, .05), 'top', lambda A: A[0, 4] > .25 and A[:, 1].mean() > .5, .006, .022); parts[key] = [soup(a, CAR, paint), soup(f1, RUBBER, tag='gap'), soup(flip([a_ - np.eye(12)[1] * lift for a_ in a]), PAINT, sd(5))]; body.append(soup(f2, RUBBER, tag='gap')); return a
    h0, h1, hw0, hw1, hb = g['hoodz']; lid('hood', [(-hw0, h0), (hw0, h0)] + [(hw0 + (hw1 - hw0) * t, h0 + (h1 - hb - h0) * t) for t in (.35, .7)] + [(hw1 * t, h1 - hb * t * t) for t in np.linspace(1, -1, 9)] + [(-hw0 - (hw1 - hw0) * t, h0 + (h1 - hb - h0) * t) for t in (.7, .35)])
    if 'trunk' in g:
        lid('trunk', g['trunk']); rs0 = Surf([a for a in low if a[0, 5] < -.1], 'front')
        for s_ in (1, -1): P = [rs0(s_ * g['tseam'], y, -1) for y in np.linspace(g['bumpr'] + .003, g['trunk_y'], 7)]; body += [card(Q if newell(Q)[2] < 0 else Q[::-1], RUBBER) for (a, na), (b, nb) in zip(P[:-1], P[1:]) for Q in (np.array([a + na * .0012 - (.0025, 0, 0), a + na * .0012 + (.0025, 0, 0), b + nb * .0012 + (.0025, 0, 0), b + nb * .0012 - (.0025, 0, 0)]),)]
    # 机舱：散热器、发动机、电瓶、管子（机盖飞了能看见）
    ye = ys(L2 - .5) - .17; ks = min(1., (W2 - .33) / .62); body += [q.xf(sc=np.array([ks, 1, 1])) for q in [box(-.62, .62, .34, ye - .02, L2 - .36, L2 - .31, PAINT, 0, seed=sd(5)), box(-.62, .62, .28, .36, q['fb'] + .05, L2 - .34, RUBBER, 0), box(-.34, .30, .36, ye, L2 - .92, L2 - .48, PAINT, .03, seed=sd(7)), box(-.28, .24, ye, ye + .045, L2 - .86, L2 - .54, PLASTIC, .02, seed=BLK), box(.40, .60, .40, ye - .01, L2 - .78, L2 - .52, PLASTIC, .012, seed=BLK), box(.42, .58, ye - .01, ye + .008, L2 - .76, L2 - .54, PLASTIC, .004, seed=sd(1)), box(-.60, -.42, .42, ye - .05, L2 - .98, L2 - .70, PLASTIC, .03, seed=sd(0)), tube([(.2, ye - .03, L2 - .5), (.3, ye + .01, L2 - .42), (.36, ye - .06, L2 - .34)], .022, 6, RUBBER), tube([(-.3, ye - .02, L2 - .7), (-.44, ye + .02, L2 - .62), (-.5, ye - .10, L2 - .36)], .028, 6, RUBBER), box(-.70, .70, .40, ye + .02, q['fb'] + .02, q['fb'] + .05, PAINT, 0, seed=sd(5))]]
    # ---- 保险杠 ----
    fr0, rest, rear = [], [], []; zf_, zr_ = wb + wr + .10, -(wb + wr + .115); yf, yr_ = g['bump'], g['bumpr']
    for A_ in low:
        for a, zone in ((clip(A_, np.array([0, 0, -1.]), -zf_)[0], 'f'), (clip(A_, np.array([0, 0, 1.]), zr_)[0], 'r'), ((lambda x: None if x is None else clip(x, np.array([0, 0, -1.]), -zr_)[0])(clip(A_, np.array([0, 0, 1.]), zf_)[0]), 'm')):
            if a is None: continue
            if zone == 'm': rest.append(a); continue
            y = yf if zone == 'f' else yr_; b, c = clip(a, np.array([0, 1., 0]), y - .0025)[0], clip(a, np.array([0, -1., 0]), -y - .0025)[0]
            if b is not None: (fr0 if zone == 'f' else rear).append(b)
            if c is not None: rest.append(c)
    fbp, rbp = [], []; tone(body, rest, paint, P2, yt, yb); tone(body, cab, paint, P2, yt); body.append(soup(lin, RUBBER)); tone(fbp, fr0, paint, P2, yt, lambda z: .24, .045); tone(rbp, rear, paint, P2, yt, lambda z: .31, .10); fbp.append(lining(fr0, .02, PLASTIC, BLK)); rbp.append(lining(rear, .02, PLASTIC, BLK))
    for c in fb: (fbp if c.pts()[:, 1].mean() < yf - .01 else body).append(c)
    for c in rb: (rbp if c.pts()[:, 1].mean() < yr_ - .01 else body).append(c)
    # ---- 小件 ----
    PL = plate if isinstance(plate, tuple) else (plate,); pz = fs_(0, g['pf'])[0][2] + .020, rs_(0, g['pr'], -1)[0][2] - .020; (rbp if g['pr'] < yr_ else body).extend([box(-.24, .24, g['pr'] + .105, g['pr'] + .13, rs_(0, g['pr'] + .12, -1)[0][2] - .035, rs_(0, g['pr'] + .12, -1)[0][2] + .01, PLASTIC if g['H'] > 1.5 else CAR, .008, seed=BLK if g['H'] > 1.5 else SILV).detail()])
    for s_ in (1, -1):  # 后反光片，贴着保险杠弧面
        x_, y_ = s_ * g['W'] * .37, g['bumpr'] - .16; rbp += decal(rear, (x_ - .062, x_ + .062, y_ - .019, y_ + .019), 'front', -1, S(None, 0., PLASTIC, [0, 0, .1, .03]), .0015, BLK) + decal(rear, (x_ - .056, x_ + .056, y_ - .014, y_ + .014), 'front', -1, S(None, .02, PLASTIC, [0, 0, .1, .03]), .0035, sd(3))
    rbp += [tube([(-.48, .235, -L2 + .30), (-.48, .235, -L2 + .035)], .027, 10, CAR, DARK, ends=False), tube([(-.48, .235, -L2 + .036), (-.48, .235, -L2 + .30)], .021, 8, RUBBER, ends=True)]
    for s_, sd_ in ((1, 'l'), (-1, 'r')):
        for k, (z, y) in g['handles'].items(): p, n_ = sa[s_](z, y, s_); x = p[0]; parts['door_' + k + sd_] += [box(x + s_ * .012, x + s_ * .034, y - .012, y + .012, z - .10, z + .10, CAR, .009, seed=g.get('hand', paint)).detail(), box(x - s_ * .01, x + s_ * .0135, y - .021, y + .021, z - .062, z + .062, PLASTIC, .004, seed=BLK).detail(), cyl((x - s_ * .004, y - .001, z - .128), (x + s_ * .0065, y - .001, z - .128), .012, 10, CAR, seed=SILV).detail()]
        mz, my = g['mirror']; mx = g['mx']; M = [pillow(s_ * (mx + .13), my + .085, mz + .015, .115, .072, .062, CAR, paint if not g.get('mirc') else g['mirc'], .6, 14, 7), pillow(s_ * (mx + .13), my + .085, mz - .028, .100, .058, .024, CAR, SILV, .45, 12, 4), tube([(s_ * (mx - .05), my + .0, mz + .02), (s_ * (mx + .02), my + .02, mz + .01), (s_ * (mx + .07), my + .055, mz)], [.026, .022, .02], 7, PLASTIC, BLK), box(s_ * (mx + .15), s_ * (mx + .235), my + .078, my + .088, mz + .055, mz + .077, PLASTIC, .003, seed=sd(5)).detail()]; parts['door_f' + sd_] += M
    zw = g['hoodz'][0] - .05; sc = Surf(fcab + [f.A for c in G['ws'] for f in c.f], 'front')
    for x, l in ((-.46, .56), (.16, .44)):  # 雨刷：臂和刷条贴着玻璃
        P = [sc(x + l * t, ys(q['fb']) + .055 + .035 * t) for t in (0, .5, 1)]; b0 = np.array([x + l * .1, ys(zw) + .035, zw]); body += [tube([p + n_ * .012 for p, n_ in P], .006, 4, RUBBER), tube([b0, b0 + (0.02, .035, -.02), P[1][0] + P[1][1] * .022], [.011, .009, .006], 5, PLASTIC, BLK), cyl(b0 - (0, .035, 0), b0 + (0, .008, 0), .014, 8, PLASTIC, seed=BLK)]
    if g.get('lidz'): zq, yq = g['lidz']; body += seamline(sa[-1], circ2((zq, yq), .075, 18) if g.get('lidr', 1) else rpoly([(zq - .075, yq - .075), (zq + .075, yq - .075), (zq + .075, yq + .075), (zq - .075, yq + .075)], .02, 3), 'side', -1)
    rt = q['rt'] + .10; yo = top + .045; body += [prism([(rt - .06, yo - .012), (rt + .13, yo - .010), (rt + .02, yo + .035), (rt - .055, yo + .055)], 'x', -.02, .02, CAR, seed=paint, bev=.006)] if g.get('fin') else [tube([(.42, yo - .03, rt - .02), (.42, yo + .02, rt - .03), (.42, yo + .42, rt - .22)], [.012, .006, .0025], 5, RUBBER)]
    p, _ = Surf([f.A for c in G['rw'] for f in c.f], 'front')(0, max(p[1] for p in g['rw']) - .05, -1); body.append(box(-.13, .13, p[1] - .010, p[1] + .012, p[2] - .008, p[2] + .02, PLASTIC, .003, {'-z': PLASTIC}, seed=sd(3)).detail())
    for s_ in (1, -1): body.append(plast([mk(np.array(Q)[::s_]) for z0, z1 in zip(np.linspace(-wb + wr + .06, wb - wr - .06, 7)[:-1], np.linspace(-wb + wr + .06, wb - wr - .06, 7)[1:]) for Q in ([(s_ * (W2 - .10), .19, z1), (s_ * (W2 - .10), .19, z0), (s_ * (W2 - .04), .235, z0), (s_ * (W2 - .04), .235, z1)],)]))
    # ---- 内饰和底盘 ----
    xs_ = a_ - .02; zn = wb - ra - .06; body += [box(-xs_, xs_, fl - .03, fl, -wb + ra + .06, min(zn, zf), FABRIC, 0, seed=sd(5))] + ([box(-W2 + .32, W2 - .32, fl - .03, fl, zn, zf, FABRIC, 0, seed=sd(5))] if zf > zn else []) + [ box(-W2 + .33, W2 - .33, fl - .03, fl + g.get('rise', .12), -L2 + .30, -wb + ra + .06, FABRIC, 0, seed=sd(5)), box(-xs_, xs_, .16, fl - .03, -wb + wr + .06, wb - wr - .06, RUBBER, 0), box(-.52, .52, .18, fl - .02, -L2 + .28, L2 - .35, RUBBER, 0), box(-W2 + .33, W2 - .33, .18, .22, wb - wr - .06, wb + wr + .04, RUBBER, 0)]
    body += [tube([(.3, .17, wb - .2), (.28, .15, 0), (.32, .17, -wb + .3), (-.4, .2, -L2 + .5), (-.48, .235, -L2 + .30)], .024, 6, RUST), box(-.55, -.15, .14, .24, -L2 + .28, -L2 + .52, RUST, .03)]
    dz = zf - .02; yd = float(ys(dz)); dash = [(dz + .06, yd + .005), (dz - .20, yd + .02), (dz - .30, yd - .03), (dz - .31, yd - .16), (dz - .22, yd - .30), (dz + .06, yd - .32)]
    body += [prism(dash, 'x', -xs_ + (.0 if zf < zn else 0), xs_, PLASTIC, seed=BLK, bev=.015), pillow(-.36, yd + .02, dz - .20, .17, .045, .10, PLASTIC, BLK, .5, 12, 4), box(-.48, -.24, yd - .055, yd + .025, dz - .312, dz - .30, BLANK, 0, {'-z': S(None, .10, BLANK, [0, 0, .24, .1])}, seed=.5), box(-.10, .16, yd - .13, yd - .005, dz - .325, dz - .30, PLASTIC, .006, seed=BLK), card([(.15, yd - .12, dz - .3262), (-.09, yd - .12, dz - .3262), (-.09, yd - .02, dz - .3262), (.15, yd - .02, dz - .3262)], S(None, .22, SIGN, sub('p_map', .05, .1, .95, .5).rect)), box(-.08, .08, fl, fl + .22, zf - .95, dz - .20, PLASTIC, .02, seed=BLK), tube([(0, fl + .2, zf - .52), (0, fl + .33, zf - .55)], .010, 6, PLASTIC, BLK), pillow(0, fl + .34, zf - .55, .024, .032, .024, PLASTIC, BLK, .8, 8, 4)] + [box(x - .055, x + .055, yd - .075, yd - .03, dz - .322, dz - .30, PLASTIC, .004, seed=sd(1)) for x in (.34, .52, -.56)] + steering(-.36, yd - .06, dz - .42)
    for x in (-.36, .36): body += chair(x, g['seats'][0], fl, g.get('seatc', sd(7)))
    body += bench(g['seats'][1], fl + g.get('ry', .02), a_ - .06, g.get('seatc', sd(7)), high=True, hr=g.get('rh', .66)) + ([box(-.03, .03, yd + .25, yd + .30, zf - .22, zf - .2, PLASTIC, .01, seed=BLK)] if False else [])
    if extra: extra(A, g, body, parts, cab)
    # ---- 登记 ----
    lk = {}; belt = lambda z: float(ys(cz(z))); add = lambda n, kind, mat, cs, t, m, col='hull', **k: (A.proto(n, kind, mat, cs, t, col, k.pop('chunks', 0), mass=m, **k), lk.__setitem__(n, A.put(n)))
    A.proto('body', 'core', 'car', body, 2.2, 'hull', 4, mass=g['mass'], brk=crush(belt, q, H, g['hoodz'][0], L2)); lk['body'] = A.put('body')
    pv = None
    for k, c in parts.items():
        nm = {'hood': 18, 'trunk': 16}.get(k, 27)
        A.proto(k, 'prop', 'car', c, .5, 'hull', 1, mass=nm, bend=55 if k in ('hood', 'trunk') else 32)
        if openl and k == 'door_fr': z0 = max(p[0] for p in g['doors']['f']); R = rot('y', 62); pv = np.array([-W2 + .03, 0, z0 - .01]); lk[k] = A.put(k, pv - R @ pv, R=R)
        else: lk[k] = A.put(k)
    A.proto('bumper_f', 'prop', 'plastic', fbp, .4, 'hull', 2, mass=9, brk='bend', bend=30, cap=PLASTIC); lk['bumper_f'] = A.put('bumper_f'); A.proto('bumper_r', 'prop', 'plastic', rbp, .4, 'hull', 2, mass=8, brk='bend', bend=30, cap=PLASTIC); lk['bumper_r'] = A.put('bumper_r')
    A.proto('wheel', 'prop', 'plastic', wheel(wr, g['ww'], g.get('rim', .66), g.get('spokes', 10), steel=g.get('steelw', False), seed=g.get('rimc', SILV)), .8, 'hull', 0, mass=17, brk='keep')
    for s_ in (1, -1):
        for zc in (wb, -wb): i = A.put('wheel', (s_ * (W2 - g['ww'] / 2 - .012), wr, zc), 0 if s_ > 0 else 180); A.link(lk['body'], i, 28)
    for k, c in G.items():
        door = 'door_' + k if 'door_' + k in lk else 'body'; A.proto('g_' + k, 'glass', 'glass', c, .1, 'none'); i = A.put('g_' + k, pv - R @ pv, R=R) if openl and door == 'door_fr' else A.put('g_' + k); A.link(lk[door], i, 1.)
    for k in parts: A.link(lk['body'], lk[k], 9 if 'door' in k else 6)
    A.link(lk['body'], lk['bumper_f'], 4); A.link(lk['body'], lk['bumper_r'], 4)
    for n_ in PL:  # 每个号码一对牌，换号的变体共用同一个 GLB
        for t, z, y, s_ in (('f', pz[0], g['pf'], 1), ('r', pz[1], g['pr'], -1)): A.proto(f'plate{n_}{t}', 'prop', 'steel', plate_(z, y, s_, n_), .3, 'box', 0, mass=.5, brk='keep')
    lk['plate_f'] = A.put(f'plate{PL[0]}f'); lk['plate_r'] = A.put(f'plate{PL[0]}r'); A.link(lk['bumper_f'], lk['plate_f'], 1.5); A.link(lk['bumper_r' if g['pr'] < yr_ else 'body'], lk['plate_r'], 1.5)
    if 'rooflamp' in A.protos:
        for n_, k in (('rooflamp', 3),): A.link(lk['body'], A.put(n_, g['lampat']), k)
    hb_ = g['bulb'][0]; tb = g['tll'][0]; A.lights = [dict(pos=[s_ * hb_[0], hb_[1], L2 + .02], color=[1, .93, .82], intensity=200, range=22) for s_ in (1, -1)] + [dict(pos=[s_ * (tb[0] + tb[1]) / 2, tb[2], -L2 - .05], color=[1, .08, .04], intensity=6, range=4) for s_ in (1, -1)]
    A.nolinks = True; return A

def plate_(z, y, s_, idx): u, v, w, h = plate_uv(idx); k = [box(-.165, .165, y - .0825, y + .0825, -.012, .0, PLASTIC, .003, {'+z': sub('h_plates' if idx < 8 else 'h_vend' if idx < 12 else 'h_taxi', u, v, w, h, .02 if s_ > 0 else .22)}, seed=sd(0)), box(-.18, .18, y - .095, y + .095, -.030, -.012, PLASTIC, .004, seed=BLK)] + [cyl((x, y + .058, -.001), (x, y + .058, .003), .007, 6, CAR, seed=SILV).detail() for x in (-.105, .105)]; return [c.xf(rot('y', 0 if s_ > 0 else 180), (0, 0, z)) for c in k]
def plate_uv(i):
    if i < 8: u, v = (i % 4) * .25, (i // 4) * .5; return u + .006, v + .02, u + .244, v + .48
    if i == 12: return .756, .52, .994, .98
    i -= 8; u, v = .5 + (i % 2) * .25, (i // 2) * .5; return u + .006, v + .02, u + .244, v + .48

def crush(belt, q, H, hz, L2):
    """车身的碎块：前舱、座舱盆、车顶、车尾。先整体压瘪再切，拼缝处还对得上"""
    def fn(p, r):
        fs = dicef([f.copy() for c in p.comps for f in c.f if not f.hide], .30); c = p.c; dent = field(p, r, .035, .45); fine = field(p, r, .012, .16); lean = r.uniform(.05, .13) * r.choice([-1, 1]); sink = r.uniform(.24, .34)
        def D(P):
            P = P + c; y0 = np.array([belt(z) for z in P[:, 2]]); u = np.clip((P[:, 1] - y0 + .02) / (H - y0), 0, 1); Q = P + dent(P) + fine(P); s = u * u * (3 - 2 * u)
            Q[:, 1] -= sink * s * (.75 + .35 * np.cos(P[:, 2] * 1.7 + 1)); Q[:, 0] += lean * s; Q[:, 1] -= .05 * s * np.sin(P[:, 0] * 5)
            w = np.clip((P[:, 2] - hz + .1) / (L2 - hz), 0, 1); Q[:, 2] -= .20 * w * w * np.clip(P[:, 1] / .7, .3, 1); Q[:, 1] += w * (1 - w) * .30 * np.clip((P[:, 1] - .5) / .3, 0, 1); w = np.clip((-P[:, 2] - L2 + .7) / .7, 0, 1); Q[:, 2] += .10 * w * w; return Q - c
        z0, z1, up = hz - .05, q['rb'] + .30, np.array([0, 1., 0]); e = np.array([0, 0, 1.])
        def sel(n, o, L_): return [Face(a, f.lay, f.seed, f.tag) for f in L_ for a in (clip(f.A, n, o)[0],) if a is not None]
        front, back = sel(-e, -z0 + c[2], fs), sel(e, z1 - c[2], fs); mid = sel(-e, -z1 + c[2], sel(e, z0 - c[2], fs)); yb_ = max(belt(z0), belt(z1)) + .03; roof, tub = sel(-up, -yb_ + c[1], mid), sel(up, yb_ - c[1], mid)
        for L_ in (front, tub, roof, back):
            if L_: seal(p, deform(L_, D), .85)
    return fn

def decal(As, rect, view, sg, face, up=.0025, seed=.5):
    """把图集一格贴在曲面上：rect=(a0,a1,b0,b1) 是投影平面里的范围"""
    a, b = AX[view]; a0, a1, b0, b1 = rect; PL = planes(np.array([(a0, b0), (a1, b0), (a1, b1), (a0, b1)], float), view); ax = 3 - a - b; r = face.rect; out = []
    rev = (view == 'side') == (sg > 0)  # 从外面看，横轴方向和文字方向相反时翻一下
    for A in As:
        if A[:, 3 + ax].mean() * sg < .15: continue
        for n, o in PL:
            A, _ = clip(A, n, o)
            if A is None: break
        if A is None: continue
        A = A.copy(); u = (A[:, a] - a0) / (a1 - a0); u = 1 - u if rev else u; A[:, 6] = r[0] + (r[2] - r[0]) * u; A[:, 7] = r[3] - (r[3] - r[1]) * (A[:, b] - b0) / (b1 - b0); A[:, :3] += A[:, 3:6] * up; A[:, 10] = face.em; out.append(Face(A, face.layer, seed))
    return [Comp(out, False).detail()] if out else []

SEDAN = dict(L=4.58, W=1.76, H=1.44, wb=2.66, wr=.325, ww=.205, rf=.36, rr=.33, bf=.12, br=.07, crown=.035, mass=840, rim=.67,
  belt=([-2.29, -2.05, -1.5, -.6, .4, 1.05, 1.6, 2.05, 2.29], [.935, .985, 1.0, .97, .935, .915, .865, .795, .745]),
  cab=dict(wb=.80, wt=.585, fb=1.12, ft=.26, rb=-1.74, rt=-.90, bow=.16, rbow=.10, cr=.13, cr2=.15, roof=1.39), shelf=.30,
  dlo=[(.70, .952), (.16, 1.335), (-.30, 1.352), (-.90, 1.335), (-1.32, 1.10), (-1.34, .992)], wins=dict(f=[(.60, .970), (.145, 1.318), (-.385, 1.335), (-.385, .985)], b=[(-.475, .988), (-.475, 1.335), (-.88, 1.318), (-1.26, 1.10), (-1.28, 1.008)]),
  ws=[(-.69, .985), (.69, .985), (.535, 1.352), (-.535, 1.352)], rw=[(-.64, 1.07), (.64, 1.07), (.50, 1.335), (-.50, 1.335)],
  doors=dict(f=[(.88, .25), (.92, .83), (.73, .945), (.165, 1.365), (-.43, 1.383), (-.43, .25)], b=[(-.437, .25), (-.437, 1.383), (-.92, 1.362), (-1.37, 1.11), (-1.345, 1.02), (-.93, .42), (-.72, .25)]),
  hl=[(.47, .600), (.86, .628), (.87, .738), (.52, .712)], tl=[(.42, .715), (.86, .705), (.86, .885), (.46, .875)], tzone=(.70, .752), bulb=[(.60, .660, .030), (.715, .674, .027)], drl=[(.52, .84, .618, .642)], tll=[(.50, .82, .815, .838)],
  grille=[([(-.40, .550), (.40, .550), (.445, .672), (-.445, .672)], 5, True), ([(-.56, .285), (.56, .285), (.51, .40), (-.51, .40)], 3, False)], fog=[(.68, .355, .036)], badge=.612, hoodz=(1.17, 2.105, .71, .60, .10), trunk=[(-.64, -1.82), (.64, -1.82), (.59, -2.095), (-.59, -2.095)], tseam=.385, trunk_y=.90,
  bump=.525, bumpr=.60, pf=.462, pr=.705, handles=dict(f=(-.29, .80), b=(-1.05, .83)), mirror=(.62, .955), mx=.79, seats=(.10, -.70), rh=.575, ry=-.03, lidz=(-1.70, .80), fin=True)
TAXI = dict(L=4.40, W=1.70, H=1.76, wb=2.75, wr=.315, ww=.185, rf=.38, rr=.26, bf=.10, br=.045, crown=.04, mass=980, rim=.64, spokes=10,
  belt=([-2.2, -2.0, -1.5, -.6, .5, 1.05, 1.6, 2.0, 2.2], [1.02, 1.045, 1.05, 1.03, 1.0, .985, .92, .845, .795]),
  cab=dict(wb=.785, wt=.665, fb=1.42, ft=.62, rb=-2.13, rt=-1.88, bow=.14, rbow=.05, cr=.12, cr2=.13, roof=1.71), shelf=.12, floor=.28,
  dlo=[(1.03, 1.040), (.44, 1.600), (.0, 1.632), (-1.10, 1.632), (-1.78, 1.585), (-1.88, 1.075)], wins=dict(f=[(.93, 1.062), (.42, 1.580), (.02, 1.612), (.02, 1.068)], b=[(-.07, 1.07), (-.07, 1.612), (-1.03, 1.612), (-1.03, 1.075)], q=[(-1.13, 1.09), (-1.13, 1.606), (-1.71, 1.562), (-1.80, 1.10)]),
  ws=[(-.69, 1.05), (.69, 1.05), (.60, 1.652), (-.60, 1.652)], rw=[(-.63, 1.13), (.63, 1.13), (.565, 1.605), (-.565, 1.605)],
  doors=dict(f=[(.965, .26), (1.03, .90), (.98, 1.055), (.44, 1.645), (-.02, 1.668), (-.02, .26)], b=[(-.027, .26), (-.027, 1.668), (-1.08, 1.668), (-1.08, .80), (-.93, .42), (-.80, .26)]),
  hl=[(.45, .668), (.83, .692), (.84, .826), (.50, .800)], tl=[(.61, .77), (.82, .77), (.82, 1.02), (.665, 1.02)], tzone=(.845, .895), bulb=[(.59, .738, .034), (.71, .756, .027)], drl=[(.52, .81, .692, .712)], tll=[(.69, .79, .925, .99)],
  grille=[([(-.37, .640), (.37, .640), (.41, .768), (-.41, .768)], 5, True), ([(-.55, .30), (.55, .30), (.51, .425), (-.51, .425)], 3, False)], fog=[(.67, .37, .034)], badge=.704, hoodz=(1.475, 2.035, .69, .58, .09),
  bump=.60, bumpr=.645, pf=.51, pr=.87, handles=dict(f=(.13, .92), b=(-.93, .92)), mirror=(.98, 1.04), mx=.775, seats=(.36, -1.0), two=.80, seatc=sd(3), lidz=(-1.75, .92), lampat=(0, 1.752, .12), hand=sd(1))
def scaled(g, sx, sy, sz, **kw):
    """按三个方向缩放尺寸表，派生轻自动车、厢式车"""
    f = lambda P, a, b: [(p[0] * a, p[1] * b) for p in P]; o = dict(g)
    for k in ('hl', 'tl', 'ws', 'rw'): o[k] = f(g[k], sx, sy)
    for k in ('wins', 'doors'): o[k] = {a: f(P, sz, sy) for a, P in g[k].items()}
    o['dlo'] = f(g['dlo'], sz, sy); o['grille'] = [(f(P, sx, sy), n, fr) for P, n, fr in g['grille']]; o['belt'] = ([z * sz for z in g['belt'][0]], [y * sy for y in g['belt'][1]]); o['cab'] = {k: v * (sx if k in ('wb', 'wt', 'cr', 'cr2') else sy if k == 'roof' else sz) for k, v in g['cab'].items()}
    for k in ('bulb', 'fog'): o[k] = [(x * sx, y * sy, r * min(sx, 1)) for x, y, r in g[k]]
    for k in ('drl', 'tll'): o[k] = [(a * sx, b * sx, c * sy, d * sy) for a, b, c, d in g[k]]
    o['handles'] = {k: (z * sz, y * sy) for k, (z, y) in g['handles'].items()}; o['mirror'] = (g['mirror'][0] * sz, g['mirror'][1] * sy); o['lidz'] = (g['lidz'][0] * sz, g['lidz'][1] * sy); o['tzone'] = tuple(y * sy for y in g['tzone']); o['seats'] = tuple(z * sz for z in g['seats']); h = g['hoodz']; o['hoodz'] = (h[0] * sz, h[1] * sz, h[2] * sx, h[3] * sx, h[4] * sz)
    for k, a in dict(L=sz, W=sx, H=sy, wb=sz, bump=sy, bumpr=sy, pf=sy, pr=sy, rf=sx, rr=sx, bf=sz, br=sz, mx=sx, badge=sy, shelf=sz).items(): o[k] = g[k] * a
    o['mass'] = g['mass'] * sx * sy * sz; o.update(kw); return o
KEI = scaled(TAXI, .868, .95, .768, wr=.278, ww=.155, rim=.62, steelw=True, floor=.26); KEI.pop('two'); KEI.pop('lampat'); KEI['seatc'] = sd(4); KEI['hand'] = None
KEI['grille'] = [([(-.33, .620), (.33, .620), (.35, .690), (-.35, .690)], 2, False), ([(-.46, .285), (.46, .285), (.42, .40), (-.42, .40)], 3, False)]
MINI = scaled(TAXI, 1.02, 1.05, 1.075, wr=.335, ww=.21, rim=.68); MINI.pop('two'); MINI.pop('lampat'); MINI['seatc'] = sd(7); MINI['hand'] = SILV; MINI['fin'] = True
def taxi_extra(A, g, body, parts, cab):
    A.proto('rooflamp', 'sign', 'plastic', [box(-.23, .23, .015, .2, -.08, .08, PLASTIC, .035, {'+z': sub('h_taxi', .01, .04, .49, .96, 1.), '-z': sub('h_taxi', .01, .04, .49, .96, 1.)}, seed=sd(0)), box(-.27, .27, -.02, .018, -.1, .1, PLASTIC, .008, seed=BLK)], .2, 'box', 2, mass=3)
    for sg, k in ((1, 'l'), (-1, 'r')): D = parts['door_b' + k]; D += decal([f.A for c in list(D) for f in c.f if f.lay == CAR and not c.convex and f.A[0, 3] * sg > .3], (-.86, -.22, .60, .73), 'side', sg, sub('h_taxi', .52, .05, .98, .45, 0))
SETS = dict(car_sedan=(SEDAN, sd(2), None, 0), car_sedan_b=(SEDAN, sd(0), None, 1), car_sedan_c=(SEDAN, sd(4), None, 4), car_sedan_open=(SEDAN, sd(2), None, 0, True), car_taxi=(TAXI, sd(7), sd(5), (2, 5, 12), False, taxi_extra), car_taxi_open=(TAXI, sd(7), sd(5), (5, 2, 12), True, taxi_extra), car_taxi_b=(TAXI, sd(6), None, 8, False, taxi_extra), car_kei=(KEI, sd(7), None, 7), car_kei_b=(KEI, sd(4), None, 3), car_minivan=(MINI, sd(1), None, 9))
SHARE = dict(car_sedan_open='car_sedan', car_taxi_open='car_taxi', car_van_open='car_van')  # 开门版和关门版共用一份网格
def make(n):
    g, c, t, p, *o = SETS[n]; g = {k: v for k, v in g.items() if v is not None}; A = passenger(n, g, c, t, p, *o); A.share = SHARE.get(n)
    if n == 'car_taxi': A.alias = [('car_taxi_c', {'plate2f': 'plate12f', 'plate2r': 'plate12r'})]
    return A
if __name__ == '__main__':
    for n in sys.argv[1:] or SETS: make(n).finish(4)
