"""雨衣立裁：纸样按人体摆出初始形状 → 抬臂穿上 → 手臂放下 → 垂稳 → 加密到 6 毫米再垂一次。coat.py [粗|细]"""
import numpy as np, sys, time, os
from scipy.spatial import cKDTree
from body import *
from cloth import Cloth
from pattern import *
W = '/content/char/work/'; B = np.load(W + 'body.npz'); JB, G0B, V0, WB, NBV = B['J0'], B['G0'], B['v0'], B['w'], int(B['nb'])

def subdiv(f):
    """四边形面 → 加边中点和面心，返回插值权重（稀疏索引）"""
    e = {}; mid = []; n = NBV
    for q in f:
        for a, b in zip(q, np.roll(q, -1)):
            k = (min(a, b), max(a, b))
            if a != b and k not in e: e[k] = n; n += 1; mid.append((a, b, a, b))
        mid.append(tuple(q)); n += 1
    return np.array(mid)
SUB = subdiv(B['f']); SX = np.vstack([np.repeat(np.arange(NBV)[:, None], 4, 1), SUB])
def vnorm(x, f):
    n = np.zeros_like(x); a, b, c, d = (x[f[:, k]] for k in range(4)); m = np.cross(c - a, d - b)
    for k in range(4): np.add.at(n, f[:, k], m)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
NAMEI = {n: i for i, n in enumerate(NAMES)}; wb = WB[:NBV]
gw = lambda *p: wb[:, [i for i, n in enumerate(NAMES) if n.startswith(p)]].sum(1)
OFF = .012 * np.ones(NBV); OFF += .006 * gw('thigh', 'calf', 'hips') - .005 * gw('head', 'hand') - .002 * gw('loarm')
OFF += .012 * np.clip((V0[:NBV, 1] - 1.66) / .05, 0, 1) * gw('head')            # 头发厚度
KEEP = (gw(*F, 'toe') < .25)[SX].all(1); OFFS = OFF[SX].mean(1)[KEEP]
def locals_(arm=66., elbow=22., over={}):
    L = {}
    for s, sx in (('L', 1), ('R', -1)):
        L['uparm' + s] = rot([0, 0, 1], -arm * sx) @ rot([1, 0, 0], 8); L['loarm' + s] = rot([0, 1, 0], -elbow * sx); L['clav' + s] = rot([0, 0, 1], -3 * sx * (arm - 45) / 21)
        L['thigh' + s] = rot([0, 0, 1], 3.5 * sx); L['foot' + s] = rot([0, 0, 1], -3.5 * sx)
        for a in F[1:]:
            for k, d in (('1', 16), ('2', 24), ('3', 14)): L[a + k + s] = rot([0, 0, 1], -d * sx)
        L['thumb2' + s] = rot([0, 1, 0], 10 * sx)
    L.update(over); return L
_, _, y0 = pose(JB, G0B, V0[:NBV], wb, locals_()); DY = -y0[:, 1].min()
def bodyat(L):
    P, R, y = pose(JB, G0B, V0[:NBV], wb, L); y[:, 1] += DY; P[:, 1] += DY; n = vnorm(y, B['f']); X = y[SX].mean(1); N = n[SX].mean(1); N /= np.linalg.norm(N, axis=1, keepdims=True); return P, X[KEEP], N[KEEP]
def animated(fn):
    """fn(t) -> 局部旋转；返回带速度的碰撞体函数"""
    c = {}
    def at(t):
        k = round(t, 5)
        if k not in c:
            if len(c) > 6: c.clear()
            c[k] = bodyat(fn(t))
        return c[k]
    def f(t):
        d = 1 / 240; _, x0, _ = at(t - d); _, x1, n = at(t); return x1, n, OFFS, (x1 - x0) / d
    f.at = at; return f

def initial(g, P, X, N):
    """粗略套在人身上"""
    x = np.full((g.nv, 3), np.nan); hn = .263
    Yc, Yb, Yf = 1.155, 1.505, 1.425
    def ring(phi, s, C, Y):
        """phi 从后中 0 到前中 pi；s 0=胸围线 1=领口"""
        a1 = C / (2 * np.pi * np.sqrt((1 + .72 ** 2) / 2)); b1 = .72 * a1; k = s ** 1.15
        a = a1 * (1 - k) + .092 * k; b = b1 * (1 - k) + .086 * k; zc = .015 * (1 - k) + .022 * k
        return np.stack([a * np.sin(phi), Y + s * 0, zc - b * np.cos(phi)], -1)
    pB, pF = 53 / 180 * np.pi, 94 / 180 * np.pi; T = outline(); rb, rf = dict(T['back'])['rag'], dict(T['front'])['rag']; sd = dict(T['back'])['side']
    for d, sg in (('L', 1), ('R', -1)):
        for k in ('back', 'front'):
            i, p, _, _ = g.pan[k + d]; px, py = np.abs(p[:, 0]), p[:, 1]; r = rb if k == 'back' else rf; tab = p[:, 0] * sg < -1e-6
            lowr = py >= US[1]; xs = np.where(lowr, np.interp(py, sd[:, 1], sd[:, 0]), np.interp(py, r[:, 1], r[:, 0])); yn = np.interp(px, [0, NB[0]], [0, NB[1]]) if k == 'back' else np.interp(px, [0, .045, .073, NF[0]], [CFN, .066, .036, NF[1]])
            s = np.where(lowr, 0, np.clip((US[1] - py) / (US[1] - yn), 0, 1)); u = np.clip(px / xs, 0, 1); hf = np.pi / 2
            pN = pB if k == 'back' else np.pi - pF; ph = u * (hf * (1 - s) + pN * s); ph = np.where(tab, -px / .2, ph); ph = ph if k == 'back' else np.pi - ph
            top = Yb + (Yf - Yb) * (1 - np.cos(ph)) / 2; Y = np.where(lowr, Yc - (py - US[1]), Yc + (top - Yc) * s); q = ring(ph, s, 4 * np.where(lowr, xs, US[0]), Y)
            if tab.any(): c = q[tab]; q[tab] = c * [.94, 1, .95]
            q[:, 0] *= sg; x[g.map[i]] = q
    pin = ~np.isnan(x[:, 0])
    for d, sg in (('L', 1), ('R', -1)):
        a = P[NAMEI['uparm' + d]]; e = P[NAMEI['loarm' + d]]; h = P[NAMEI['hand' + d]]; ax = h - a; ax /= np.linalg.norm(ax); up = np.cross([0, 0, sg], ax); up /= np.linalg.norm(up); fb = np.array([0, 0, 1.]); fb = fb - (fb @ ax) * ax; fb /= np.linalg.norm(fb)
        le, lh = np.linalg.norm(e - a), np.linalg.norm(h - e); axis = lambda t: np.stack([np.interp(t, [-1, 0, le, le + lh, le + lh + 1], [(a - (e - a) / le)[k], a[k], e[k], h[k], (h + (h - e) / lh)[k]]) for k in range(3)], 1)
        for k, z in (('sb', -1), ('sf', 1)):
            i, p, _, _ = g.pan[k + d]; p = p * [sg, 1]; t = (p - S1) @ AD; q = (p - S1) @ AN; hw = np.interp(t, [0, TU, .535], [HWU, HWU, HWC]); ph = np.clip(q / hw, 0, 1) * np.pi; r = hw / np.pi
            tube = axis(t) + r[:, None] * (np.cos(ph)[:, None] * up + z * np.sin(ph)[:, None] * fb); j = g.map[i]; ed = g.edges[k + d]
            m = (t > TU + .01) & np.isnan(x[j, 0]); x[j[m]] = tube[m]; pin[j[m]] = True
            topi = np.isin(i, ed['top']); s0 = ring(np.array([pF * .5 + pB * .5]), np.array([1.]), 1., np.array([Yb * .55 + Yf * .45]))[0] * [sg, 1, 1]
            for q_ in np.where(topi & (t <= TU + .01))[0]:
                if t[q_] > 0: v = tube[q_]
                else: f_ = np.clip(1 + t[q_] / .13, 0, 1); v = s0 * (1 - f_) + (axis(np.array([0.]))[0] + HWU / np.pi * up) * f_ + np.array([0, .02, 0]) * np.sin(f_ * np.pi)
                x[j[q_]] = v; pin[j[q_]] = True
    # 帽子
    bk = np.array([[0, 1.505, -.075], [0, 1.57, -.105], [0, 1.65, -.105], [0, 1.735, -.06], [0, 1.775, .02], [0, 1.775, .10], [0, 1.765, .165]]); bk = spl(bk); fr = spl(np.array([[.052, 1.765, .165], [.092, 1.70, .172], [.102, 1.62, .168], [.075, 1.54, .158], [.008, 1.485, .140], [.0, 1.425, .115]]))
    i, p, _, _ = g.pan['strip']; HL = p[:, 1].max(); c = resample(bk, 100); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]; s /= s[-1]
    q = np.stack([np.interp(p[:, 1] / HL, s, c[:, k]) for k in range(3)], 1); q[:, 0] = p[:, 0]; j = g.map[i]; m = np.isnan(x[j, 0]); x[j[m]] = q[m]; pin[j] = True
    for d, sg in (('L', 1), ('R', -1)):
        e = g.edges['hood' + d]['front']; j = g.map[e]; c = resample(fr, len(e) - 1)[::-1] * [sg, 1, 1]; m = np.isnan(x[j, 0]); x[j[m]] = c[m]; pin[j] = True
    i, p, _, _ = g.pan['yoke']; j = g.map[i]; k = np.isnan(x[j, 0]); bL = g.pan['backL']; q = p.copy(); sgn = np.sign(q[:, 0] + 1e-9); t, w, _ = locate(bL[1], bL[2], np.abs(q) * [1, 1] * [1, np.sign(1)] if False else np.stack([np.abs(q[:, 0]), q[:, 1]], 1)); z = (x[g.map[bL[0]]][bL[2][t]] * w[..., None]).sum(1); z[:, 0] *= sgn
    rad = z * [1, 0, 1]; rad /= np.linalg.norm(rad, axis=1, keepdims=True) + 1e-9; x[j[k]] = (z + rad * .012)[k]; pin[j] = True
    # 其余（袖窿、帽侧）调和填充，再推到身体外面
    fr_ = np.isnan(x[:, 0]); x[fr_] = np.nanmean(x, 0); ed = np.unique(np.sort(np.vstack([g.tri[:, [0, 1]], g.tri[:, [1, 2]], g.tri[:, [2, 0]]]), 1), axis=0); import scipy.sparse as sp, scipy.sparse.linalg as sl
    A = sp.coo_matrix((np.ones(len(ed) * 2), (np.r_[ed[:, 0], ed[:, 1]], np.r_[ed[:, 1], ed[:, 0]])), shape=(g.nv, g.nv)).tocsr(); Dg = sp.diags(np.asarray(A.sum(1)).ravel()); K = (Dg - A).tocsr(); fi = np.where(fr_)[0]; pi = np.where(~fr_)[0]
    lu = sl.splu(K[fi][:, fi].tocsc()); b = -K[fi][:, pi]; x[fi] = np.stack([lu.solve(b @ x[pi, k]) for k in range(3)], 1); tr = cKDTree(X); deg = np.asarray(A.sum(1)).ravel()[:, None]
    for it in range(80):
        y = (A @ x) / deg; x[fi] = x[fi] * .5 + y[fi] * .5; dd, ii = tr.query(x); sd_ = ((x - X[ii]) * N[ii]).sum(1); o = (.022 - sd_) * (sd_ < .022); o = o * (1 if it > 20 else .3); x += N[ii] * o[:, None]
    return x

def orient(g, x):
    """每片朝外"""
    for k, p in g.pan.items():
        t = g.map[p[0]][p[2]]; n = np.cross(x[t[:, 1]] - x[t[:, 0]], x[t[:, 2]] - x[t[:, 0]]); c = x[t].mean(1)
        o = c - ([0, c[:, 1].mean(), .02] if k[:2] not in ('sb', 'sf') else c.mean(0) * [.8, 1, 1]); o[:, 1] = 0
        s = np.sign((n * o).sum()); g.flip = getattr(g, 'flip', {}); g.flip[k] = s
        if s < 0: p[2][:] = p[2][:, ::-1]
    g.tri = np.vstack([g.map[p[0]][p[2]] for p in g.pan.values()]); g.uv_tri = g.rest()
def stiff(g):
    """折边、门襟、帽檐更硬"""
    def f(k, p):
        x, y = np.abs(p[:, 0]), p[:, 1]; o = np.ones(len(p))
        if k in ('back', 'front'): hy = HEM - (HEM - HS[1]) * (x / HS[0]) ** 2; o += 5 * (hy - y < .028); o += 4 * ((x < .026) & (y > (YV if k == 'back' else 0)))
        if k in ('sb', 'sf'): t = (np.stack([x, y], 1) - S1) @ AD; o += 5 * (t > .535 - .032)
        if k == 'yoke': o += 3 * (y > .335 - .05 * (x / .25) ** 2 - .02)
        if k == 'strip': o += 14 * (y > y.max() - .03)
        if k == 'hood': e = dict(g.raw['hood'])['front']; o += 14 * (cKDTree(e).query(np.stack([x if False else p[:, 0] * np.sign(np.median(p[:, 0]) + 1e-9) if False else p[:, 0], y], 1))[0] < .03) + 14 * (cKDTree(e * [-1, 1]).query(p)[0] < .03)
        return o
    return g.field(f)
def nearseam(g):
    """多层缝在一起的地方减小自碰撞厚度，免得缝边挤出皱疙瘩"""
    c = {k: dict(g.raw[k])['rag'] for k in ('back', 'sb')}; nk = {k: np.vstack([dict(g.raw[k])[e] for e in es]) for k, es in (('back', ('nk0', 'nk1')), ('sb', ('nk',)), ('sf', ('nk',)), ('front', ('nk',)), ('hood', ('n1', 'n2', 'n3', 'n4')), ('strip', ('b0', 'b1')))}
    def f(k, p):
        q = np.stack([np.abs(p[:, 0]) if k != 'hood' else p[:, 0], p[:, 1]], 1); d = np.full(len(p), 1.); kk = 'back' if k == 'yoke' else k
        if kk in c: d = np.minimum(d, cKDTree(c[kk]).query(q)[0])
        if kk == 'hood': d = np.minimum(cKDTree(nk[kk]).query(p)[0], cKDTree(nk[kk] * [-1, 1]).query(p)[0])
        elif kk in nk: d = np.minimum(d, cKDTree(nk[kk]).query(q)[0])
        return np.clip(d / .016, .05, 1)
    return g.field(f)
WAIST = .485
def shrink(g):
    """后腰带收褶"""
    return g.field(lambda k, p: .40 * np.exp(-((p[:, 1] - WAIST) / .022) ** 4) * (np.abs(p[:, 0]) < .155) if k == 'back' else np.zeros(len(p)))
def sm_(a): a = np.clip(a, 0, 1); return a * a * (3 - 2 * a)
def crumple(g, x):
    """穿旧的布比纸样多出一点面积：小尺度随机松量，垂下来就是细碎的褶。肘弯、腰带上下、缝边更多"""
    r = np.random.RandomState(11); o = np.zeros(g.nv)
    for lam, a in ((.10, .5), (.055, .9), (.032, .8)):
        for _ in range(60): k = r.randn(3); k *= 2 * np.pi / lam * r.uniform(.8, 1.25) / np.linalg.norm(k); o += a * np.cos(x @ k + r.uniform(0, 6.28)) / np.sqrt(30)
    o /= o.std()
    def base(k, p):
        q = np.abs(p[:, 0]), p[:, 1]; b = np.full(len(p), .021)
        if k in ('sb', 'sf'): t = (np.stack(q, 1) - S1) @ AD; b = .020 + .034 * np.exp(-((t - .27) / .09) ** 2) + .022 * np.exp(-((t - .47) / .05) ** 2)
        if k in ('back', 'front'): b = b + .012 * np.exp(-((q[1] - WAIST) / .10) ** 2) * (k == 'back') + .010 * np.exp(-((q[1] - .33) / .08) ** 2) * (q[0] > .2) - .007 * sm_((q[1] - .62) / .25)
        if k in ('hood', 'strip'): b = b * .8
        return b
    m = g.field(base); return m * (1 + .95 * o)
def save(name, g, x): np.savez(W + name + '.npz', v=x, f=g.tri, h=g.h)
if __name__ == '__main__':
    mode = sys.argv[1] if len(sys.argv) > 1 else 'lo'
    smooth = lambda a: a * a * (3 - 2 * a)
    if mode == 'lo':
        g = Garment(.012); A0 = 45.; KF = [(0, 45, 0, 0), (1.0, 45, 0, 0), (2.1, 78, 80, 12), (3.0, 72, 28, -7), (3.5, 72, 28, 0), (99, 72, 28, 0)]
        def at(t):                                           # 穿上、屈肘、转身、放下：让布料带上穿过的褶
            t = max(t, 0); i = max(j for j in range(len(KF) - 1) if KF[j][0] <= t); u = smooth((t - KF[i][0]) / (KF[i + 1][0] - KF[i][0])); a, e, w = [KF[i][j] * (1 - u) + KF[i + 1][j] * u for j in (1, 2, 3)]
            return locals_(a, e, {'spine2': rot([0, 1, 0], w), 'chest': rot([0, 1, 0], w), 'head': rot([0, 1, 0], -w)})
        bf = animated(at)
        P, X, N = bf.at(0.); x = initial(g, P, X, N); orient(g, x); save('coat_init', g, x); _, _, yb = pose(JB, G0B, V0[:NBV], wb, locals_(72., 28.)); np.savez(W + 'bodyp.npz', v=yb + [0, DY, 0], f=B['f'])
        c = Cloth(x, g.tri, g.uv_tri, seam=g.seam, thick=.0085, B=float(sys.argv[3]) if len(sys.argv) > 3 else 2.5e-5, stiff=stiff(g), shrink=shrink(g), rs=nearseam(g)); T0 = time.time(); n = int(float(sys.argv[2]) * 60) if len(sys.argv) > 2 else 270
        for i in range(n):
            t = i / 60; c.frame(bf, t, ramp=min(1, .15 + t / .7), g=9.81 * min(1, t / .5), damp=12 if t < .8 else 3 if t < 3 else 1.5, sub=20)
            if i % 30 == 29:
                l = np.linalg.norm(c.x[c.e[:, 0]] - c.x[c.e[:, 1]], axis=1) / c.L; print(f'{t:.2f}s 用时{time.time()-T0:.0f} 速度{np.linalg.norm(c.v,axis=1).mean():.3f} 伸长p99 {np.percentile(l,99):.3f} 最大 {l.max():.2f} y {c.x[:,1].min():.2f}', flush=True); save('coat_lo', g, c.x)
        save('coat_lo', g, c.x)
    else:
        g0 = Garment(.012); g = Garment(.006); x = transfer(g0, np.load(W + 'coat_lo.npz')['v'], g); orient(g, x)
        KF = [(0, 72, 28, 0), (.35, 74, 60, 5), (.75, 72, 28, 0), (99, 72, 28, 0)]
        def at(t):
            t = max(t, 0); i = max(j for j in range(len(KF) - 1) if KF[j][0] <= t); u = smooth((t - KF[i][0]) / (KF[i + 1][0] - KF[i][0])); a, e, w = [KF[i][j] * (1 - u) + KF[i + 1][j] * u for j in (1, 2, 3)]; return locals_(a, e, {'spine2': rot([0, 1, 0], w), 'chest': rot([0, 1, 0], w), 'head': rot([0, 1, 0], -w)})
        bf = animated(at); c = Cloth(x, g.tri, g.uv_tri, seam=g.seam, thick=.0048, B=float(sys.argv[3]) if len(sys.argv) > 3 else 3e-6, stiff=stiff(g), shrink=shrink(g), rs=nearseam(g), excess=crumple(g, x)); T0 = time.time()
        for i in range(int(float(sys.argv[2]) * 60) if len(sys.argv) > 2 else 90):
            t = i / 60; c.frame(bf, t, ramp=min(1, .3 + t / .3), damp=4 if t < .3 else 2.5, sub=24)
            if i % 15 == 14: print(f'{t:.2f}s 用时{time.time()-T0:.0f} 速度{np.linalg.norm(c.v,axis=1).mean():.3f}', flush=True); save('coat_hi', g, c.x)
        save('coat_hi', g, c.x)
