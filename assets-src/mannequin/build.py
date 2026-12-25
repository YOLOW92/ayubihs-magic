"""造一个人偶：build.py r01 [r08 ...]  → work/rec_<配方>.pkl；--show 出图 out/rec_<配方>.jpg"""
import sys, os, time, pickle, numpy as np
from parts import *; from outfits import *; import trimesh; from garment import Form; from recipes import *; import props
W = '/content/mqb/work/'
def form(sex, F):
    f = W + f'form_{sex}.pkl'
    if os.path.exists(f): o = pickle.load(open(f, 'rb')); g = Form.__new__(Form); g.__dict__.update(o); g.F = F; g.P = F.P0; return g
    g = Form(F); d = dict(g.__dict__); d.pop('F'); pickle.dump(d, open(f, 'wb')); return g
def area(v, t): return np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1).sum() / 2
def far(v, t, nr, n):
    """减到几十个面很容易塌：换几种步子各减一遍，挑离原外壳最近、没有翻面、没缩短的那个"""
    import fast_simplification as fs; rng = np.random.RandomState(0); best = None; s0 = v[rng.permutation(len(v))[:1500]]; kd = KD(v); ext = np.ptp(v, axis=0)
    for sch in ((1, 2, 3, 4, 5, 6, 7, 8), (2, 3, 4, 5, 6, 7), (3, 4, 5, 6, 7, 8), (5, 6, 7, 8)):
        for step in (.6, .3):
            a, b = v.astype(np.float32), t.astype(np.int32)
            for g in sch:
                for _ in range(3):
                    if len(b) > n + 2: a, b = fs.simplify(a, b, target_count=int(min(max(n, len(b) * step), len(b) - 1)), agg=g)
            if len(b) < 8 or len(b) > n * 1.12 + 2: continue
            A = np.asarray(a, float)[b]; w = rng.dirichlet((1, 1, 1), (len(b), 40)); q = np.einsum('fkc,fcd->fkd', w, A).reshape(-1, 3); gn = np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]); ar = np.linalg.norm(gn, axis=1) / 2; gn /= 2 * ar[:, None] + 1e-12; d1 = KD(q).query(s0)[0]; d2, i2 = kd.query(A.mean(1)); fl = (ar * ((gn * nr[i2]).sum(1) < -.1)).sum() / ar.sum(); e = d1.mean() + .3 * np.percentile(d1, 97) + (d2 * ar).sum() / ar.sum() + 3. * fl + .4 * np.abs(np.ptp(A.reshape(-1, 3), axis=0) - ext).max()
            if best is None or e < best[0]: best = (e, np.asarray(a, float), np.asarray(b, int), fl)
    if best is None: return simp(mk(v, t, 0, n=nr), n)
    return mk(best[1], best[2], 0)
def hull2(m, n, h=.011, off=.013):
    """最远一级：把一件里所有层并成一个外壳再减面，不会破、不会翻"""
    from skimage.measure import marching_cubes; from trimesh import Trimesh; p = m['v'][np.unique(m['t'])]; Tt = m['v'][m['t']]; aa = np.linalg.norm(np.cross(Tt[:, 1] - Tt[:, 0], Tt[:, 2] - Tt[:, 0]), axis=1); rg_ = np.random.RandomState(1); pk = rg_.choice(len(aa), 90000, p=aa / aa.sum()); q = np.vstack([p, np.einsum('kc,kcd->kd', rg_.dirichlet((1, 1, 1), 90000), Tt[pk])]); lo = p.min(0) - off * 2 - h; nn = np.ceil((p.max(0) + off * 2 + h - lo) / h).astype(int) + 1; g = np.stack(np.meshgrid(*[lo[a] + np.arange(nn[a]) * h for a in range(3)], indexing='ij'), -1).reshape(-1, 3); d = KD(q).query(g, workers=4)[0].reshape(nn); oc = np.pad(d < off, 6); from scipy.ndimage import distance_transform_edt as EDT, binary_fill_holes as BF, gaussian_filter as GF; fw = lambda a, ax: np.maximum.accumulate(a, ax); bw = lambda a, ax: np.flip(np.maximum.accumulate(np.flip(a, ax), ax), ax); ins = fw(oc, 0).astype(int) + bw(oc, 0) + fw(oc, 2) + bw(oc, 2) >= 4; oc = oc | ins; sd = GF(np.where(oc, -EDT(oc) + .5, EDT(~oc) - .5), 1.15); v, t, _, _ = marching_cubes(sd, 0, spacing=(h,) * 3); v += lo - 6 * h; c = Trimesh(v, t, process=False).split(only_watertight=False); c = max(c, key=lambda z: len(z.faces)); v, t = np.array(c.vertices), np.array(c.faces); nr = vnormals(v, t)
    if ((v - v.mean(0)) * nr).sum() < 0: t = t[:, ::-1]; nr = -nr
    v = v - nr * off * .85; r = far(v, t, nr, n); fn = vnormals(r['v'], r['t']); fc = r['v'][r['t']].mean(1); gn = np.cross(r['v'][r['t'][:, 1]] - r['v'][r['t'][:, 0]], r['v'][r['t'][:, 2]] - r['v'][r['t'][:, 0]]); gn = norm(gn); C = m['v'][m['t']].mean(1); CN = m['n'][m['t']].mean(1); dd, ii = KD(C).query(fc, k=12); cost = dd + .03 * (1 - (CN[ii] * gn[:, None]).sum(2)); f = ii[np.arange(len(fc)), cost.argmin(1)]
    # 颜色看最外面那层：每个三角形从外往里打七条射线，投票
    T3 = r['v'][r['t']]; w = np.array([[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4], [3, 3, 1], [1, 3, 3], [3, 1, 3]], float); w /= w.sum(1, keepdims=True); rm = RayMeshIntersector(trimesh.Trimesh(m['v'], m['t'], process=False)); HT = np.full((len(fc), len(w)), -1)
    for q_, ww in enumerate(w): _, ri, ti = rm.intersects_location(np.einsum('fcd,c->fd', T3, ww) + gn * .045, -gn, multiple_hits=False); HT[ri, q_] = ti
    zz = np.where(HT >= 0, m['z'][m['t'][HT, 0], 0], -1)
    for i in range(len(fc)):
        k = HT[i][HT[i] >= 0]
        if len(k): c_ = np.bincount(zz[i][HT[i] >= 0].astype(int)); f[i] = k[zz[i][HT[i] >= 0] == c_.argmax()][0]
    zf = m['z'][m['t'][f, 0], 0]; V = r['v'][r['t']].reshape(-1, 3); N = fn[r['t']].reshape(-1, 3); o = mk(V, np.arange(len(V)).reshape(-1, 3), 0, m['uv'][m['t'][f]].reshape(-1, 2), N); o['z'][:, 0] = np.repeat(zf, 3); return o, f
def tuck(a, b):
    """里层布料露到外层外面的地方，按回外层里面"""
    from garment import boundary; edge = np.zeros(len(b.x), bool); [edge.__setitem__(l, True) for l in boundary(b.t)]; kd = KD(b.x); x = a.x.copy(); tot = np.zeros(len(x))
    for it in range(3):
        d, i = kd.query(x); h = ((x - b.x[i]) * b.n[i]).sum(1); k = (d < .045) & (h > -.0065) & ~edge[i] & ((a.n * b.n[i]).sum(1) > -.3); mv_ = np.where(k, np.minimum(h + .0065, .04), 0.)
        if it == 0: n0 = k.sum()
        x -= b.n[i] * mv_[:, None]
    a.x = lap(x, a.t, 2, .4, np.clip(np.linalg.norm(x - a.x, axis=1) / .003, 0, 1)); a.n = vnormals(a.x, a.t); print('按回', int(n0), '点')
def mv(m, d): return dict(m, v=m['v'] + d)
def make(R, log=True):
    t0 = time.time(); K_kind = SHOE[R['outfit']][R['body']]; F = Fig(R['body'], R['pose'], kind=SHOE[R['outfit']][R['body']]); K = Kit(F, form(R['body'], F)); K.outfit = R['outfit']; K.over = False; K.pose = R['pose']; fg = F.fg; up, o = K.up, K.o; UP, O = PART['hips'], PART['leg']; hd = pickle.load(open(W + f"head_{R['body']}.pkl", 'rb')); lib = pickle.load(open(W + 'shoes.pkl', 'rb')); P = {k: [] for k in range(1, 9)}     # 件号 -> [(网格, 重要度)]
    cloth = WEAR[R['outfit']](K); legbare = R['outfit'] in ('O5', 'O10'); G = []      # G: 每样东西 (给定面数和级别 -> [(件号, 面片组)], 面积权重)
    def route(kind, m):
        if kind == 'torso': return [(3, m)]
        if kind == 'skirt': return [(UP, m)]
        if kind == 'bot': over = split(m, K.f_leg(m['X'], o) + .07)[0] if K.over else None; a, b = split(m, K.f_leg(m['X'], o)); a = over if K.over else a; return [(O, a), (UP, b)]
        r = []
        for c in 'LR': ar_ = split(m, K.f_arm(m['X'], c) + .05)[0] if K.over else None; a, m = split(m, K.f_arm(m['X'], c)); r.append((PART['arm' + c], ar_ if K.over else a))
        return r + [(3, m)]
    mem = {}
    def conform(g, n):
        """细部重新贴到减完面的布面上，不然会被粗三角形盖住"""
        b = g.last; rm = RayMeshIntersector(trimesh.Trimesh(b['v'], b['t'], process=False)); o = []
        for m in g.det:
            if 'h' not in m: o.append(m); continue
            s0 = m['v'] - m['sn'] * m['h'][:, None]; loc, ri, _ = rm.intersects_location(s0 + m['sn'] * .035, -m['sn'], multiple_hits=False); dz = np.zeros(len(s0)); dz[ri] = ((loc - s0[ri]) * m['sn'][ri]).sum(1); dz[np.abs(dz) > .02] = 0; q = {a: m[a] for a in KEYS + ('t',)}; q['v'] = m['v'] + m['sn'] * (dz + .0007 * (dz != 0))[:, None]; o.append(q)
        return o
    for kind, g, imp in cloth:
        G.append((lambda n, lv, g=g, kind=kind: [q for m in [g.level(n, lv == 0)] + (conform(g, n) if lv == 0 else [simpS(d, max(6, len(d['t']) // 5)) for d in g.det if np.ptp(d['v'], axis=0).max() > .11]) for q in route(kind, m)], area(g.x, g.t) * imp, sum(len(d['t']) for d in g.det), g))
    outer = [g for kd, g, _ in cloth if kd == 'top'][0]
    from parts import shoe_lbs; b_ = F.b; gy = min(shoe_lbs(lib[K_kind, R['body']]['v'][::9], c, R['body'], b_.J, b_.G0, F.P1, F.R1)[:, 1].min() for c in 'LR')
    for kd, g, _ in cloth:
        if kd in ('bot', 'skirt'):
            tuck(g, outer); lo = gy + .006 - g.x[:, 1]; k = lo > 0
            if k.any(): g.x[k, 1] = gy + .006 + .004 * np.exp(-lo[k] / .01); print('裤脚拖地按平', int(k.sum()), '点，最深 %.3f' % lo.max()); g.n = vnormals(g.x, g.t)
    K.top = next(g for kd, g, _ in cloth if kd == 'top'); K.pose = R['pose']
    # 头、脖子
    h = hd[R['face']]; X = h['v']; b = F.bind(X); v = b.end(); hm = S(X, v, h['t'], 'paint', h['uv'], vnormals(v, h['t'])); f = K.f_neck(X)
    nk = K.J('neck'); hm = split(hm, np.minimum(np.where(f > 0, 1., .085 - np.abs(X[:, 0])), X[:, 1] - (nk[1] - np.where(X[:, 2] > .02, .10, .03))))[0]
    def head_(n, lv):
        m = simpS(hm, n)
        if lv == 0:
            for off in (.015, -.015): a, b_ = split(m, K.f_neck(m['X']) - off); m = scat([a, b_])
        a, b_ = split(m, K.f_neck(m['X']))
        for q in (a, b_): d = np.abs(K.f_neck(q['X'])); q['z'][:, 2] = np.where(d < .0155, 1 - d / .03, 0)
        return [(4, a), (3, b_)]
    G.append((head_, area(hm['v'], hm['t']) * 3.6, 0, None)); one = lambda k, m, w: G.append((lambda n, lv: [(k, simpS(m, n))], area(m['v'], m['t']) * w, 0, None))
    if R['hair']: q = hd['hair'][R['hair']]; v = K.posed(q['v'], 'head'); Rm = F.R1[IDX['head']] @ F.R0[IDX['head']].T; one(4, S(q['v'], v, q['t'], 'hair', q['uv'], q['n'] @ Rm.T), 2.4)
    # 手、脚
    for c in 'LR': one(PART['arm' + c], hand(K, c), 3.4)
    sole = 0; soles = []
    for c in 'LR':
        s = shoe(K, SHOE[R['outfit']][R['body']], c, lib)
        if SHOE[R['outfit']][R['body']] == 'boot' and not legbare: s = split(s, .098 - s['X'][:, 1])[0]
        soles.append(s['v']); one(UP if c == up else O, s, 1.5); sole = min(sole, s['v'][:, 1].min()); a = K.J('foot' + c); yt = a[1] + (.42 if legbare else .13); lg = K.body(lambda X: np.minimum(np.minimum(yt - X[:, 1], X[:, 1] - (a[1] - .012)), X[:, 0] * (1 if c == 'L' else -1) + .02), 'trim' if R['outfit'] == 'O10' else 'shoes'); lg['v'] = lg['v'] + lg['n'] * .002; one(UP if c == up else O, lg, .8)
    K.lift = -sole; seat = fg['T']['seat']
    if seat is None: w_ = np.vstack(soles); K.lift = max(-sole, .008 - w_[np.hypot(w_[:, 0], w_[:, 2]) < .185][:, 1].min(initial=9))
    # 插接口
    caps = {k: [] for k in range(1, 7)}
    for c in 'LR':
        sx = 1 if c == 'L' else -1; a = K.J('uparm' + c); n = norm(np.array([sx * .95, -.32, 0])); p = a + n * .006 + [0, -.012, 0]; caps[3].append(K.cap(p, n, 'clav' + c, .060, r0=.028)); caps[PART['arm' + c]].append(K.cap(p + n * .002, -n, 'uparm' + c, .058, r0=.028, depth=.05))
    p = np.array([0, K.waist, K.J('spine1')[2]]); caps[3].append(K.cap(p + [0, .002, 0], [0, -1, 0], 'spine1', .17, r0=.012, seg=20, plate=.035)); caps[1].append(K.cap(p, [0, 1, 0], 'hips', .17, r0=.012, seg=20, plate=.035))
    sx = 1 if o == 'L' else -1; n = norm(np.array([sx * .62, -1, 0])); q = np.array([sx * .10, K.hp - .115 + .062, K.J('thigh' + o)[2]]); q = q - n * ((q - [0, K.hp - .115, 0]) @ n); caps[1].append(K.cap(q, n, 'hips', .082, r0=.010, plate=.028)); caps[2].append(K.cap(q + n * .002, -n, 'thigh' + o, .082, r0=.010, plate=.028))
    caps[4].append(K.cap(K.neckp + K.neckn * .001, -K.neckn, 'neck', .07, r0=.001, plate=.018, depth=.004)); caps[3].append(K.cap(K.neckp - K.neckn * .001, K.neckn, 'neck', .07, r0=.001, plate=.018, depth=.004))
    pm, pt, pmat, clear = {}, {}, {}, {}; prs = {}
    for c, nme in R['props']: prs[c, nme] = props.make(K, c, nme)
    for nme in R['acc']: prs['acc', nme] = props.make(K, None, nme)
    d = np.array([0, K.lift, 0]); L0, L1, L2 = {}, {}, {}; big = {}
    # 三级细节：按表面积和重要度分面
    fix = [sum(len(c['t']) for v in caps.values() for c in v) + sum(g[2] for g in G) * 1.06 + 260 + 500, sum(g[2] for g in G) * .16 + 110, 0]; pr = [sum(len(x['t']) for q in prs.values() for x in q['lod'][lv].values()) for lv in range(3)]; tw = sum(g[1] ** .9 for g in G); T0 = {}
    for lv, (L, N) in enumerate(((L0, 12600), (L1, 2150))):
        n = N - fix[lv] - pr[lv]; capn = sum(len(c['t']) for v in caps.values() for c in v)
        for tryn in range(4):                                     # 折边、裁线会多出些面，量一遍再收
            L.clear()
            for fn, w, _, _g in G:
                for k, m in fn(max(int(n * w ** .9 / tw), 30), lv):
                    if len(m['t']): L.setdefault(k, []).append(tomesh(m))
            got = sum(len(m['t']) for v in L.values() for m in v) + pr[lv] + (capn + 330 if lv == 0 else 75); lim = 12600 if lv == 0 else 2170
            if got <= lim: break
            n -= (got - lim) * 1.12
    for k in caps:
        if k in L0: L0[k] += caps[k]
    dense = {}
    for fn, w, _, _g in G:
        for k, m in fn(9000, 1): dense.setdefault(k, []).append(tomesh(m) if k != 3 else sub(tomesh(m), m['z'][m['t'][:, 0], 0] != 0))
    # 最远一级：整个人并成一个外壳一起减，再按最近的件把三角形分出去。整着看没有缝；散开后断口是开的，26 米外看不出
    ks_ = sorted(dense); hs = [cat(dense[k]) for k in ks_]; own = np.concatenate([np.full(len(m['t']), k) for k, m in zip(ks_, hs)]); far_, src = hull2(cat(hs), 520 - pr[2]); po = own[src]
    for k in ks_: L2[k] = [sub(far_, po == k)] if (po == k).any() else [simp(cat(dense[k]), 8)]
    for (c, nme), q in prs.items():
        k = q['part']
        for lv, L in enumerate((L0, L1, L2)):
            if q['lod'][lv].get('m') is not None: L.setdefault(k, []).append(q['lod'][lv]['m'])
        if q['lod'][0].get('clear') is not None: clear[k] = mv(q['lod'][0]['clear'], d)
        if k > 6: pm[k], pt[k], pmat[k] = q['mass'], q['tough'], q['mat']
    parts = {k: [mv(cat(L[k]), d) for L in (L0, L1, L2)] for k in L0}
    if seat is None: parts[0] = [base_plate(K, lod=0)[0], base_plate(K, 14, lod=1)[0], base_plate(K, 5, lod=2)[0]]
    else:                                        # 坐姿：臀底抬到椅面
        pass
    occ = cat([v[0] for v in parts.values()]); occ1 = cat([v[1] for v in parts.values()])
    for k, v in parts.items(): ao(v[0], occ); ao(v[1], occ); 0
    PF = {}
    for fn, w, _, _g in G:
        for k, m in fn(int(1500 * w ** .9 / tw) + 40, 1): PF.setdefault(k, []).append(m)
    allm = cat([v[0] for k_, v in parts.items() if k_]); kt = KD(allm['v'])            # 远级的遮蔽抄近级外表面的，别现算：胳膊伸进躯干那截会发黑
    for k, v in parts.items():
        if k and len(v[2]['v']): dd, ii = kt.query(v[2]['v'], k=8); v[2]['z'][:, 1] = np.maximum(allm['z'][ii, 1].max(1), .45)
    fr = frags(K, PF, None, d)
    for q in fr: ao(q[2], q[2], k=24, dist=.12)
    height = max(v[0]['v'][:, 1].max() for k, v in parts.items() if k in (3, 4)); rec = dict(parts=parts, frags=fr, clear=clear, height=height, pmass=pm, ptough=pt, pmat=pmat, com=fg['com'], lift=K.lift); print(R['id'], 'L0', sum(len(v[0]['t']) for v in parts.values()), 'L1', sum(len(v[1]['t']) for v in parts.values()), 'L2', sum(len(v[2]['t']) for v in parts.values()), '碎', [len(q[2]['t']) for q in fr], '抬 %.3f 高 %.3f %.0f 秒' % (K.lift, height, time.time() - t0), flush=True); return rec
def frags(K, P, pool, d):
    """碎壳：外面一层衣服或漆，里面一层内壁，断口露出厚度"""
    F = K.F; rng = np.random.RandomState(4); ph = rng.rand(8) * 6; wob = lambda X, a: .020 * np.sin(X[:, 1] * 31 + X[:, 2] * 17 + ph[a]) + .012 * np.sin(X[:, 0] * 63 - X[:, 1] * 47 + ph[a + 1]) + .010 * np.sin(X[:, 2] * 71 + ph[a + 2]); out = []; m0 = K.J('spine2')[1] * .55 + K.J('chest')[1] * .45 + .05; kn = K.J('calf' + K.up)[1]
    def shell(f):
        b = K.body(f, 'raw'); q = tomesh(b); s = simp(dict(q, v=q['v']), 240); i = KD(b['v']).query(s['v'])[1]; s['X'] = b['X'][i]; s['n'] = vnormals(s['v'], s['t']); return s
    body = {3: shell(lambda X: np.minimum(.29 - np.abs(X[:, 0]), np.minimum(-K.f_arm(X, 'L'), np.minimum(-K.f_arm(X, 'R'), np.minimum(X[:, 1] - K.waist, -K.f_neck(X)))))), 1: shell(lambda X: np.minimum(np.minimum(np.minimum(K.waist - X[:, 1], .29 - np.abs(X[:, 0])), -K.f_leg(X, K.o)), X[:, 1] - .10))}
    cuts = {3: [lambda X: X[:, 0] + wob(X, 0), lambda X: X[:, 1] - m0 + wob(X, 3)], 1: [lambda X: X[:, 1] - (K.hp - .20) + wob(X, 0), lambda X: X[:, 1] - (kn - .09) + wob(X, 3)]}
    def pieces(m, k):
        if k == 3: a, b = split(m, cuts[3][0](m['X'])); q = [split(z, cuts[3][1](z['X'])) for z in (a, b)]; return [q[0][0], q[0][1], q[1][0], q[1][1]]
        a, b = split(m, cuts[1][0](m['X'])); c, e = split(b, cuts[1][1](b['X'])); return [a, c, e]
    for k, n in ((3, 4), (1, 3)):
        outer = scat(P[k]); q = simp(tomesh(outer), 900 if k == 3 else 760); i = KD(outer['v']).query(q['v'])[1]; q['X'] = outer['X'][i]; A = pieces(q, k); Bp = pieces(dict(body[k]), k)
        for j in range(n):
            L = [tomesh(A[j])] if len(A[j]['t']) else []; b = Bp[j]
            if len(b['t']):
                th = .0045; inn = b['v'] - b['n'] * th; L.append(dict(mk(inn, b['t'][:, ::-1], 'raw', b['uv'], -b['n']))); e = np.vstack([b['t'][:, [0, 1]], b['t'][:, [1, 2]], b['t'][:, [2, 0]]]); key = e[:, 0].astype(np.int64) << 32 | e[:, 1]; rk = e[:, 1].astype(np.int64) << 32 | e[:, 0]; bd = e[~np.isin(key, rk)]; V = np.r_[b['v'][bd[:, 0]], b['v'][bd[:, 1]], inn[bd[:, 0]], inn[bd[:, 1]]]; m = len(bd); r = np.arange(m); T = np.r_[np.c_[r, r + 2 * m, r + m], np.c_[r + m, r + 2 * m, r + 3 * m]]; L.append(mk(V, T, 'edge', np.r_[np.c_[r * .01, 0 * r], np.c_[r * .01 + .01, 0 * r], np.c_[r * .01, 0 * r + .005], np.c_[r * .01 + .01, 0 * r + .005]] % 1.))
            f = cat(L); f = sub(f, np.ones(len(f['t']), bool)); f['v'] = f['v'] + d
            if len(f['t']) > 500: ex = len(f['t']) - 495; o = simp(L[0], max(len(L[0]['t']) - ex, 60)); f = cat([o] + L[1:]); f['v'] = f['v'] + d
            out.append((k, j, f))
    return out
COL = {0: (.62, .50, .42), 1: (.05, .035, .025), 2: (.06, .065, .08), 3: (.72, .72, .72), 4: (.055, .06, .075), 5: (.05, .03, .022), 6: (.12, .07, .04), 7: (.6, .6, .62), 8: (.32, .28, .12), 9: (.75, .73, .62), 10: (.35, .5, .75), 11: (.20, .03, .04)}
def show(rec, name, lod=0, cams=None, pal=None, size=(420, 760), ss_=2, explode=0, frag=False, ao_=12, clay=False):
    from rend import rend; from palettes import ALL
    lin = lambda c: (np.asarray(c, float) / 255) ** 2.2; ly = []; src = [(k, v[lod]) for k, v in rec['parts'].items()] if not frag else [(q[0], q[2]) for q in rec['frags']]
    cen = np.array([0, .95, 0])
    for w, (k, m) in enumerate(src):
        off = (m['v'].mean(0) - cen) * explode
        for z in np.unique(m['z'][:, 0]):
            q = sub(m, m['z'][m['t'][:, 0], 0] == z); z = int(z); c = np.array(COL[z]) if pal is None else lin(ALL[pal][z][:3]); rg = .5 if pal is None else ALL[pal][z][3] / 255
            if len(q['t']): ly.append(dict(v=q['v'] + off, t=q['t'], n=q['n'], c=np.clip(c, .012, 1) * np.clip(q['z'][:, 1:2], .3, 1) ** .6 * (1 - .75 * (q['z'][:, 2:3] > .93)), r=rg, m=1. if z == 7 else 0))
    for m in rec.get('clear', {}).values():
        if not frag: ly.append(dict(v=m['v'], t=m['t'], n=m['n'], c=(.8, .85, .9), a=.82, r=.08))
    rend(name, ly, cams or [(20, .93, 3.5), (100, .93, 3.5), (200, .93, 3.5), (320, .93, 3.5)], size=size, ss=ss_, ao=ao_, clay=clay)
if __name__ == '__main__':
    a = [x for x in sys.argv[1:] if x[0] != '-']
    for i in a:
        R = BY[i]
        if '--only-show' in sys.argv: rec = pickle.load(open(W + f'rec_{i}.pkl', 'rb'))
        else: from mid import mid; rec = mid(make(R)); pickle.dump(rec, open(W + f'rec_{i}.pkl', 'wb'))
        if '--show' in sys.argv or '--only-show' in sys.argv:
            from palettes import BASE; pl = BASE[R['outfit']] + int(i[1:]) % 10; show(rec, 'rec_' + i, pal=pl)
            if '--close' in sys.argv: h = rec['height']; show(rec, 'recc_' + i, pal=pl, cams=[(25, h - .30, 1.25), (335, h - .75, 1.25), (200, h - .45, 1.3), (60, .30, 1.3)], size=(560, 700))
            if '--lods' in sys.argv: show(rec, 'recl_' + i, lod=1, pal=pl, cams=[(20, .93, 3.5), (200, .93, 3.5)], ss_=1); show(rec, 'recm_' + i, lod=2, pal=pl, cams=[(20, .93, 3.5), (200, .93, 3.5)], ss_=1); show(rec, 'recf_' + i, pal=pl, frag=True, explode=.5, cams=[(20, .93, 4.), (200, .93, 4.)], ss_=1); show(rec, 'rece_' + i, pal=pl, explode=.4, cams=[(20, .93, 4.), (200, .93, 4.)], ss_=1)
