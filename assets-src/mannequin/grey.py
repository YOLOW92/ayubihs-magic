"""灰模包：真身体、真姿势、真格式，衣服只是把身体往外撑一层。work/grey_<配方>.pkl"""
import pickle, sys, numpy as np
from body import *; from recipes import *; from figure import posed; from mesh import *
import mesh as M
OUTF = dict(f=dict(), m=dict())
def part_of(b, up):
    """每个顶点归哪一件"""
    w = b.w[:b.nb]; g = lambda *n: sum(w[:, IDX[x]] for x in n); arm = lambda s: sum(w[:, i] for i, n in enumerate(NAMES) if n[-1] == s and n[:-1].rstrip('123') in ('uparm', 'loarm', 'hand', *F)); o = 'R' if up == 'L' else 'L'
    S = np.stack([g('hips', 'thigh' + up, 'calf' + up, 'foot' + up, 'toe' + up), g('thigh' + o, 'calf' + o, 'foot' + o, 'toe' + o), g('spine1', 'spine2', 'chest', 'clavL', 'clavR'), g('head', 'neck'), arm('L'), arm('R')], 1); return S.argmax(1) + 1
def base_plate(fig, b):
    """圆盘加小腿杆"""
    s = fig['up']; P = fig['P']; a = P[IDX['foot' + s]]; k = P[IDX['calf' + s]]; h = .30; q = a + (k - a) * (h - a[1]) / (k[1] - a[1]); back = np.array([0, 0, -.045]); p0 = np.array([np.clip(q[0], -.12, .12), .008, np.clip(q[2] - .05, -.14, .14)]); a = np.arange(32) / 32 * 2 * np.pi
    d = cat([mk(np.r_[[[0, .008, 0]], np.c_[np.cos(a) * .18, np.full(32, .008), np.sin(a) * .18]], [[0, (i + 1) % 32 + 1, i + 1] for i in range(32)], 'metal', n=np.tile([0, 1., 0], (33, 1))), tube([[0, 0, 0], [0, .008, 0]], .18, 32, 'metal', cap=False), tube([p0, (p0 + q + back) / 2 + [0, .03, 0], q + back * .6], .005, 6, 'metal')]); return d
PR = dict(briefcase=((.2, .15, .05), .32), tote=((.17, .19, .05), .42), paperbag=((.15, .19, .06), .4), folded=((.03, .14, .03), .2), phone=((.037, .076, .005), 0), umbrella=((.47, .06, .47), -.62))
def grey(R):
    b = Body(R['body']); fg = posed(b, R['pose']); y = fg['y'][:b.nb]; t = b.tri; pt = part_of(b, fg['up']); n = vnormals(y, t); nm = [x for x in ('hand',) + tuple(F)]
    w = b.w[:b.nb]; hand = sum(w[:, i] for i, n_ in enumerate(NAMES) if n_[:-1].rstrip('123') in nm) > .5; foot = sum(w[:, IDX[k]] for k in ('footL', 'footR', 'toeL', 'toeR')) > .5
    z = np.where(hand | (pt == 4), 0, np.where(foot, 5, np.where(pt <= 2, 4, 2))); v = y + n * np.where(z == 0, 0, np.where(z == 5, .008, .018))[:, None]; T = {}
    m = mk(v, t, z, np.c_[y[:, 0] + .5, y[:, 1]], n); m = zsplit(m); ft = np.median(pt[t], axis=1).astype(int)
    parts = {k: sub(m, ft == k) for k in range(1, 7)}; pm = {}
    if fg['T']['seat'] is None: parts[0] = base_plate(fg, b)
    for s, p in R['props']:
        i = IDX['hand' + s]; j = IDX['middle1' + s]; c = fg['P'][j].copy(); h, dy = PR[p]; q = box(h, zone='screen' if p == 'phone' else 'prop')
        if p == 'phone': parts[5 if s == 'L' else 6] = cat([parts[5 if s == 'L' else 6], xf(q, rot([1, 0, 0], -35), c + [0, .03, 0])])
        else: parts[7 if s == 'L' else 8] = xf(q, np.eye(3), c - [0, dy * .55 if dy > 0 else dy, 0]); pm[7 if s == 'L' else 8] = dict(briefcase=1.5, tote=.8, paperbag=.6, folded=.3, umbrella=.4)[p]
    out = {}; tot = sum(len(p['t']) for k, p in parts.items() if k)
    for k, p in parts.items(): out[k] = [simp(p, max(60, 5000 * len(p['t']) / tot)) if k not in (0, 7, 8) else p, simp(p, max(20, 1500 * len(p['t']) / tot)) if k else tubeless(p, 12), simp(p, max(8, 330 * len(p['t']) / tot)) if k else tubeless(p, 6)]
    fr = []
    for k, cuts in ((3, 4), (1, 3)):
        p = simp(parts[k], 900); c = p['v'][p['t']].mean(1); lo, hi = p['v'].min(0), p['v'].max(0)
        g_ = (c[:, 0] > (lo[0] + hi[0]) / 2) + 2 * (c[:, 1] > (lo[1] + hi[1]) / 2) if cuts == 4 else np.digitize(c[:, 1], [lo[1] + .42 * (hi[1] - lo[1]), lo[1] + .72 * (hi[1] - lo[1])])
        for j in range(cuts): fr.append((k, j, sub(p, g_ == j)))
    return dict(parts=out, frags=fr, height=y[:, 1].max(), pmass=pm, ptough={k: .4 if m_ == .4 else .5 for k, m_ in pm.items()})
def tubeless(p, k):
    a = np.arange(k) / k * 2 * np.pi; rod = p['v'][p['z'][:, 0] == 7]; top = p['v'][p['v'][:, 1].argmax()]; d = mk(np.r_[[[0, .008, 0]], np.c_[np.cos(a) * .18, np.full(k, .008), np.sin(a) * .18]], [[0, (i + 1) % k + 1, i + 1] for i in range(k)], 'metal', n=np.tile([0, 1., 0], (k + 1, 1))); return cat([d, tube([[top[0], .008, top[2]], top], .005, 3, 'metal', cap=False)]) if k > 6 else d
if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor as E
    L = [r for r in RECIPES if not r.get('of') or r['id'] == 'r32']
    def one(r): return 0
    with E(8) as e:
        for r, d in zip(L, e.map(grey, L)): pickle.dump(d, open(W + f"grey_{r['id']}.pkl", 'wb'))
    print('灰模', len(L))
