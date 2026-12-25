"""雨衣纸样：插肩袖、三片式连帽、后背挡雨片、后开衩、前拉链。所有分辨率共用同一套纸样，互相能按纸样坐标取值。"""
import numpy as np
from scipy.spatial import Delaunay, cKDTree
YV = .80; YZ = .82; HEM = 1.13; TAB = .045   # 后衩起点、拉链终点、衣长、衩的叠门

def spl(pts, n=80):
    """过点的 Catmull-Rom，按弧长重采样"""
    p = np.array(pts, float); q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); o = []
    for i in range(1, len(q) - 2):
        t = np.linspace(0, 1, 40, endpoint=False)[:, None]; a, b, c, d = q[i - 1:i + 3]
        o.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    return np.vstack(o + [p[-1:]])
def resample(p, n):
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; t = np.linspace(0, s[-1], n + 1); return np.stack([np.interp(t, s, p[:, k]) for k in range(p.shape[1])], 1)
def length(p): return np.linalg.norm(np.diff(p, axis=0), axis=1).sum()
def cut(p, a, b):
    """按弧长取一段"""
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; t = np.unique(np.r_[a, s[(s > a) & (s < b)], b]); return np.stack([np.interp(t, s, p[:, k]) for k in range(p.shape[1])], 1)

US = np.array([.315, .315]); HS = np.array([.462, 1.10])
NB = np.array([.077, -.022]); NF = np.array([.082, .004]); CFN = .088
sa = np.radians(52); AD = np.array([np.cos(sa), np.sin(sa)]); AN = np.array([-np.sin(sa), np.cos(sa)])
S0 = np.array([.104, -.030]); S1 = np.array([.238, .026]); S2 = S1 + .535 * AD
HWU, HWC, TU = .215, .150, .235                       # 袖肥半宽、袖口半宽、袖窿底位置
def outline():
    """每片：[(边名, 折线)]，逆/顺时针不限，首尾相接"""
    P = {}
    neckb = spl([[0, 0], [.04, -.004], NB]); neckf = spl([[0, CFN], [.045, .066], [.073, .036], NF])
    ragb = spl([NB, [.135, .085], [.195, .19], US]); ragf = spl([NF, [.128, .09], [.185, .195], US])
    side = spl([US, [.335, .55], [.392, .82], HS]); hem = spl([[0, HEM], [.22, HEM - .008], HS])
    UU = S1 + TU * AD + HWU * AN; W = S2 + HWC * AN
    top = np.vstack([spl([S0, [.178, -.012], S1, S1 + .1 * AD]), spl([S1 + .1 * AD, S1 + .35 * AD, S2])[1:]])
    sleeve = lambda N, k: spl([N, N + (UU - N) * .33 + k * np.array([-.012, .001]), N + (UU - N) * .68 + k * np.array([-.012, .001]), UU])
    sb0 = S0 + (NB - S0) * 1.0
    # 袖片和身片插肩线等长：调鼓度
    def fit(N, L):
        a, b = 0., 6.
        for _ in range(40): m = (a + b) / 2; a, b = (m, b) if length(sleeve(N, m)) < L else (a, m)
        return sleeve(N, (a + b) / 2)
    nl = length(neckb); w = .055
    P['back'] = [('cb', np.array([[0, YV], [0, 0.]])), ('nk0', cut(neckb, 0, w)), ('nk1', cut(neckb, w, nl)), ('rag', ragb), ('side', side), ('hem', hem[::-1]), ('vent', np.array([[0, HEM], [0, YV]]))]
    P['front'] = [('cf', np.array([[0, YZ], [0, CFN]])), ('nk', neckf), ('rag', ragf), ('side', side), ('hem', hem[::-1]), ('open', np.array([[0, HEM], [0, YZ]]))]
    under = spl([UU, (UU + W) / 2, W]); cuff = np.array([W, S2])
    for k, N in (('sb', NB), ('sf', NF)):
        n1 = S0 + (N - S0) / np.linalg.norm(N - S0) * .030
        P[k] = [('rag', fit(n1, length(ragb if k == 'sb' else ragf))), ('under', under), ('cuff', cuff), ('top', top[::-1]), ('nk', np.array([S0, n1]))]
    # 帽子侧片：u 向前，v 向上
    fl = length(neckf); tot = nl - w + .06 + fl
    bot = spl([[-.100, .006], [0, -.004], [.108, -.012]]); bot = resample(bot, 200); bot = bot[0] + (bot - bot[0]) * tot / length(bot)
    bk = spl([bot[0], [-.148, .085], [-.165, .175], [-.130, .275], [-.045, .338], [.055, .358], [.140, .350]]); fr = spl([bk[-1], [.158, .235], [.142, .10], bot[-1]])
    c = np.cumsum([0, nl - w, .03, .03, fl]); P['hood'] = [('n1', cut(bot, c[0], c[1])), ('n2', cut(bot, c[1], c[2])), ('n3', cut(bot, c[2], c[3])), ('n4', cut(bot, c[3], c[4])), ('front', fr[::-1]), ('seam', bk[::-1])]
    HL = length(bk); P['strip'] = [('b0', np.array([[-w, 0], [0, 0.]])), ('b1', np.array([[0, 0], [w, 0.]])), ('s1', np.array([[w, 0], [w * .92, HL]])), ('front', np.array([[w * .92, HL], [-w * .92, HL]])), ('s0', np.array([[-w * .92, HL], [-w, 0]]))]
    # 后背挡雨片：和后片同一坐标，插肩线、领口缝死，下摆自由
    yk = lambda x: .335 - .05 * (abs(x) / .25) ** 2
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(ragb, axis=0), axis=1))]; i = np.argmax(ragb[:, 1] > yk(ragb[:, 0])); r = cut(ragb, 0, s[i]); xs = np.linspace(r[-1, 0], -r[-1, 0], 80); bt = np.stack([xs, yk(xs)], 1); bt[0] = r[-1]; bt[-1] = r[-1] * [-1, 1]
    P['yoke'] = [('nk0R', cut(neckb, 0, w)[::-1] * [-1, 1]), ('nk0L', cut(neckb, 0, w)), ('nk1L', cut(neckb, w, nl)), ('ragL', r), ('bot', bt), ('ragR', (r * [-1, 1])[::-1]), ('nk1R', cut(neckb, w, nl)[::-1] * [-1, 1])]
    P['_ragfrac'] = length(r) / length(ragb)
    return P

def inside(p, poly):
    x, y = p[:, 0], p[:, 1]; c = np.zeros(len(p), bool); a = poly; b = np.roll(poly, -1, 0)
    for (x0, y0), (x1, y1) in zip(a, b):
        k = (y0 > y) != (y1 > y); c ^= k & (x < (x1 - x0) * (y - y0) / (y1 - y0 + 1e-18) + x0)
    return c
class Garment:
    """h: 边长。panels[名] = (顶点号, 纸样坐标, 三角形)；tri 全局三角形；uv_tri 每个三角形的纸样坐标"""
    def __init__(s, h):
        s.h = h; P = outline(); rf = P.pop('_ragfrac'); s.raw = P; s.pan = {}; par = []; s.edges = {}; nv = 0
        n = lambda L: max(1, int(round(L / h)))
        A = P; Lp = lambda k, e: length(dict(A[k])[e])
        # 要缝合的边两侧点数一致
        cnt = {}
        for k in P:
            for e, c in P[k]: cnt[k, e] = n(length(c))
        nr = {'b': (n(Lp('yoke', 'ragL')), n(Lp('back', 'rag') - Lp('yoke', 'ragL')))}
        def seg(k, e, c):
            if e == 'rag' and k in ('back', 'sb'):          # 挡雨片止点落在采样点上
                L = length(c); a = resample(cut(c, 0, L * rf), nr['b'][0]); b = resample(cut(c, L * rf, L), nr['b'][1]); return np.vstack([a, b[1:]])
            if (k, e) in (('sf', 'rag'),): return resample(c, cnt['front', 'rag'])
            m = {('sf', 'under'): ('sb', 'under'), ('sf', 'top'): ('sb', 'top'), ('front', 'side'): ('back', 'side'), ('hood', 'n1'): ('back', 'nk1'), ('hood', 'n2'): ('sb', 'nk'), ('hood', 'n3'): ('sf', 'nk'), ('hood', 'n4'): ('front', 'nk'),
                 ('strip', 'b0'): ('back', 'nk0'), ('strip', 'b1'): ('back', 'nk0'), ('strip', 's0'): ('hood', 'seam'), ('strip', 's1'): ('hood', 'seam')}
            if k == 'yoke':
                if e.startswith('nk'): return resample(c, cnt['back', e[:3]])
                if e.startswith('rag'): return resample(c, nr['b'][0])
            return resample(c, cnt[m.get((k, e), (k, e))])
        def add(name, k, mir, tab=0):
            nonlocal nv
            B, E = [], {}
            for e, c in P[k]:
                q = seg(k, e, c); i0 = sum(len(b) for b in B); B.append(q[:-1]); E[e] = np.arange(i0, i0 + len(q))
            m = sum(len(b) for b in B); E = {e: i % m for e, i in E.items()}; b = np.vstack(B)
            if tab:                                          # 开衩叠门：在开口边外侧接一条
                e = 'vent' if 'vent' in E else 'open'; i = E[e]; col = b[i]; nt = max(2, n(TAB)); add_ = []
                for t in range(1, nt + 1):
                    z = col.copy(); z[:, 0] -= TAB * t / nt; add_.append(z)
                xt = np.vstack(add_); T = []
                ln = len(i); g = lambda t, j: i[j] if t == 0 else m0 + (t - 1) * ln + j
            poly = b; lo, hi = b.min(0), b.max(0); rs = np.random.RandomState(3)
            gx, gy = np.meshgrid(np.arange(lo[0], hi[0] + h, h), np.arange(lo[1], hi[1] + h, h * .866)); gx = gx + (np.arange(gx.shape[0]) % 2)[:, None] * h / 2
            I = np.stack([gx.ravel(), gy.ravel()], 1); I = I[inside(I, poly)]; I = I[cKDTree(poly).query(I)[0] > h * .62]
            pt = np.vstack([b, I])
            def tris(pt):
                T = Delaunay(pt).simplices; c = pt[T].mean(1); T = T[inside(c, poly)]; u = pt[T]; a = (u[:, 1, 0] - u[:, 0, 0]) * (u[:, 2, 1] - u[:, 0, 1]) - (u[:, 1, 1] - u[:, 0, 1]) * (u[:, 2, 0] - u[:, 0, 0])
                T = T[np.abs(a) > h * h * .02]; a = a[np.abs(a) > h * h * .02]; T[a < 0] = T[a < 0][:, ::-1]; return T
            for _ in range(12):                              # 轻微松弛，三角形更匀
                T = tris(pt); acc = np.zeros_like(pt); c = np.zeros(len(pt))
                for q in range(3): np.add.at(acc, T[:, q], pt[T[:, (q + 1) % 3]] + pt[T[:, (q + 2) % 3]]); np.add.at(c, T[:, q], 2)
                new = acc / np.maximum(c, 1)[:, None]; pt[m:] = pt[m:] * .4 + new[m:] * .6
            T = tris(pt)
            if tab:
                m0 = len(pt); pt = np.vstack([pt, xt]); q = []
                for t in range(nt):
                    for j in range(ln - 1): q += [[g(t, j), g(t, j + 1), g(t + 1, j)], [g(t + 1, j), g(t, j + 1), g(t + 1, j + 1)]]
                q = np.array(q); u = pt[q]; a = (u[:, 1, 0] - u[:, 0, 0]) * (u[:, 2, 1] - u[:, 0, 1]) - (u[:, 1, 1] - u[:, 0, 1]) * (u[:, 2, 0] - u[:, 0, 0]); q[a < 0] = q[a < 0][:, ::-1]; T = np.vstack([T, q]); E['tab'] = np.arange(m0, len(pt))
            if mir: pt = pt * [-1, 1]; T = T[:, ::-1]
            s.pan[name] = [np.arange(nv, nv + len(pt)), pt, T, k]; s.edges[name] = {e: i + nv for e, i in E.items()}; nv += len(pt)
        for sd, mir in (('L', False), ('R', True)):
            add('back' + sd, 'back', mir, tab=not mir); add('front' + sd, 'front', mir, tab=not mir); add('sb' + sd, 'sb', mir); add('sf' + sd, 'sf', mir); add('hood' + sd, 'hood', mir)
        add('strip', 'strip', False); add('yoke', 'yoke', False)
        # 缝合
        up = np.arange(nv)
        def find(i):
            while up[i] != i: up[i] = up[up[i]]; i = up[i]
            return i
        E = s.edges; seam = set()
        def sew(a, ea, b, eb, rev=False):
            i, j = E[a][ea], E[b][eb]; j = j[::-1] if rev else j; assert len(i) == len(j), (a, ea, b, eb, len(i), len(j))
            for p, q in zip(i, j):
                p, q = find(p), find(q); up[max(p, q)] = min(p, q); seam.add(p); seam.add(q)
        sew('backL', 'cb', 'backR', 'cb'); sew('frontL', 'cf', 'frontR', 'cf')
        for d in 'LR':
            sew('back' + d, 'side', 'front' + d, 'side'); sew('back' + d, 'rag', 'sb' + d, 'rag'); sew('front' + d, 'rag', 'sf' + d, 'rag'); sew('sb' + d, 'under', 'sf' + d, 'under'); sew('sb' + d, 'top', 'sf' + d, 'top')
            sew('back' + d, 'nk1', 'hood' + d, 'n1'); sew('sb' + d, 'nk', 'hood' + d, 'n2', True); sew('sf' + d, 'nk', 'hood' + d, 'n3'); sew('front' + d, 'nk', 'hood' + d, 'n4', True)
        sew('strip', 'b1', 'backL', 'nk0'); sew('strip', 'b0', 'backR', 'nk0', True); sew('strip', 's1', 'hoodL', 'seam', True); sew('strip', 's0', 'hoodR', 'seam')
        sew('yoke', 'nk0L', 'backL', 'nk0'); sew('yoke', 'nk1L', 'backL', 'nk1'); sew('yoke', 'nk0R', 'backR', 'nk0', True); sew('yoke', 'nk1R', 'backR', 'nk1', True)
        q = max(2, n(.065)); E['hoodL']['chin'] = E['hoodL']['front'][:q + 1]; E['hoodR']['chin'] = E['hoodR']['front'][:q + 1]; sew('hoodL', 'chin', 'hoodR', 'chin')   # 拉链拉到下巴
        m = nr['b'][0] + 1
        E['backL']['ragT'] = E['backL']['rag'][:m]; E['backR']['ragT'] = E['backR']['rag'][:m]; sew('yoke', 'ragL', 'backL', 'ragT'); sew('yoke', 'ragR', 'backR', 'ragT', True)
        r = np.array([find(i) for i in range(nv)]); uq, inv = np.unique(r, return_inverse=True); s.nv = len(uq); s.map = inv
        s.tri = np.vstack([inv[p[0]][p[2]] for p in s.pan.values()]); s.uv_tri = s.rest(); s.tri_pan = np.concatenate([[k] * len(p[2]) for k, p in s.pan.items()])
        s.seam = np.zeros(s.nv, bool); s.seam[inv[list(seam)]] = True
    def rest(s):
        """每个三角形的静止形状。挡雨片放一点松量"""
        return np.vstack([p[1][p[2]] * ([1.015, 1.0] if k == 'yoke' else [1, 1]) for k, p in s.pan.items()])
    def field(s, f):
        """按纸样坐标算一个标量场 f(片类型, 坐标)，合到全局顶点"""
        o = np.zeros(s.nv); c = np.zeros(s.nv)
        for k, p in s.pan.items(): i = s.map[p[0]]; np.add.at(o, i, f(p[3], p[1])); np.add.at(c, i, 1)
        return o / c
    def gather(s, x):
        """全局位置 -> 每片自己的顶点位置"""
        return {k: x[s.map[p[0]]] for k, p in s.pan.items()}
def locate(pt, T, q):
    """纸样坐标 q 落在哪个三角形，返回 (三角形号, 重心坐标)；落在外面取最近"""
    c = pt[T].mean(1); K = 24; d, idx = cKDTree(c).query(q, k=min(K, len(c))); a, b, e = pt[T[idx, 0]], pt[T[idx, 1]], pt[T[idx, 2]]; p = q[:, None]
    den = (b[..., 0] - a[..., 0]) * (e[..., 1] - a[..., 1]) - (b[..., 1] - a[..., 1]) * (e[..., 0] - a[..., 0])
    v = ((p[..., 0] - a[..., 0]) * (e[..., 1] - a[..., 1]) - (p[..., 1] - a[..., 1]) * (e[..., 0] - a[..., 0])) / den; w = ((b[..., 0] - a[..., 0]) * (p[..., 1] - a[..., 1]) - (b[..., 1] - a[..., 1]) * (p[..., 0] - a[..., 0])) / den; u = 1 - v - w
    m = np.minimum(np.minimum(u, v), w); j = m.argmax(1); r = np.arange(len(q)); B = np.stack([u[r, j], v[r, j], w[r, j]], 1); out = m[r, j]; B = np.clip(B, 0, None); B /= B.sum(1, keepdims=True); return idx[r, j], B, out
def transfer(src, x, dst):
    """把 src 的三维位置搬到 dst 分辨率"""
    y = np.zeros((dst.nv, x.shape[1])); c = np.zeros(dst.nv); X = src.gather(x)
    for k, p in dst.pan.items():
        t, B, _ = locate(src.pan[k][1], src.pan[k][2], p[1]); z = (X[k][src.pan[k][2][t]] * B[..., None]).sum(1); i = dst.map[p[0]]; np.add.at(y, i, z); np.add.at(c, i, 1)
    return y / c[:, None]
