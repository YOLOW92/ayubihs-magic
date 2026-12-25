"""把一副身体摆成某个姿势，并让脚着地：解膝盖、脚底俯仰、脚尖；返回关节、顶点、撑地腿、原点（两脚之间，底座中心在质心下方）"""
import numpy as np
from body import *
from recipes import pose
def posed(b, p, kind=None):
    L, up, T, H = pose(p); L = dict(L); w = b.w[:b.nb]; foot = {s: w[:, [IDX['foot' + s], IDX['toe' + s]]].sum(1) > .6 for s in 'LR'}
    sub = np.where(foot['L'] | foot['R'])[0]; fl = {s: foot[s][sub] for s in 'LR'}; v, ws = b.v[sub], b.w[sub]
    for s in 'LR':                                         # 手指并拢：量出底模里每根手指岔开的角度，掰回来
        for k, a in enumerate(F[1:]): d = b.G0[IDX['hand' + s]].T @ (b.J[IDX[a + '3' + s]] - b.J[IDX[a + '1' + s]]); L[a + '1' + s] = L[a + '1' + s] @ rot([0, 1, 0], np.degrees(np.arctan(d[2] / d[0])) * .92)
    def set_foot(s):
        # 脚只留朝向和俯仰，左右不许歪，鞋底才贴得平；脚跟抬起时脚趾放平
        P, R = fk(b.J, b.G0, L); A = R[IDX['calf' + s]]; f = A @ [0, 0, 1]; t = T['pitch'][s]; L['foot' + s] = A.T @ rot([0, 1, 0], np.degrees(np.arctan2(f[0], f[2]))) @ rot([1, 0, 0], t); L['toe' + s] = rot([1, 0, 0], -max(0, t) * .85 if t > 14 else 0)
    sole = None
    if kind:                                               # 穿着鞋算着地：鞋跟比鞋掌厚，光脚算的话后脚会悬空
        import pickle; from parts import shoe_lbs; m = pickle.load(open(W + 'shoes.pkl', 'rb'))[kind, b.sex]; sole = m['v'][m['v'][:, 1] < .004][::7]
    def miny(s):
        P, R = fk(b.J, b.G0, L)
        if sole is not None: return shoe_lbs(sole, s, b.sex, b.J, b.G0, P, R)[:, 1].min()
        return skin(b.J, b.G0, v[fl[s]], ws[fl[s]], P, R)[:, 1].min()
    set_foot('L'); set_foot('R'); s = T['solve']
    if T['seat'] is not None:                              # 坐姿：座面 0.41 米，两条小腿各自往前伸到脚刚好踩地
        want = T['seat'] + (.077 if b.sex == 'm' else .073)
        for c in 'LR':
            a, d = 40., T['hk'][c][0]
            for _ in range(22):
                m_ = (a + d) / 2; L['calf' + c] = rot([1, 0, 0], m_); set_foot(c); P, R = fk(b.J, b.G0, L); h = P[IDX['thigh' + c]][1] - miny(c)
                (a, d) = (m_, d) if h < want else (a, m_)
        print('坐姿膝', T['hk'], round(m_, 1), '胯高', round(h, 3))
    if s:
        o = 'R' if s == 'L' else 'L'; hip, knee = T['hk'][s]; import re
        base = L['thigh' + s]; best = None
        def tryk(k): L['calf' + s] = rot([1, 0, 0], k); L['thigh' + s] = base if hip >= 0 and k <= knee else base; set_foot(s); return miny(s) - miny(o)
        a, c = 0., 75.
        ks = np.linspace(0, 60, 25); d = np.array([tryk(k) for k in ks]); z = np.where((d[:-1] < 0) & (d[1:] >= 0))[0]
        if len(z): a, c = ks[z[0]], ks[z[0] + 1]
        else:
            # 弯膝够不着：反过来弯撑地腿
            print(p, '解膝失败', np.round(d[[0, -1]], 3)); k = 0 if d[0] > 0 else 60; tryk(k); hh, kk = T['hk'][o]
            for q in np.linspace(0, 30, 31):
                L['calf' + o] = rot([1, 0, 0], kk + q); set_foot(o)
                if miny(s) - miny(o) < 0: break
            a = c = k
        for _ in range(18):
            m = (a + c) / 2; (a, c) = (m, c) if tryk(m) < 0 else (a, m)
        T['knee'] = (a + c) / 2
    if p == 'S4':                                          # 打电话：让手心正好贴到右耳边
        from scipy.optimize import minimize; from recipes import CURL
        ear0 = b.J[IDX['head']] + (np.array([-.078, .030, .012]) if b.sex == 'm' else np.array([-.076, .026, .010]))
        def tryarm(a): q = dict(L); q.update(arm('R', a[0], a[1], abd=a[2], twist=a[3], hand=a[4])); return q, fk(b.J, b.G0, q)
        def cost(a):
            q, (P, R) = tryarm(a); i = IDX['head']; ear = P[i] + R[i] @ (ear0 - b.J[i]); inn = R[i] @ np.array([1., 0, 0]); m1, k2, k3, h = (P[IDX[n + 'R']] for n in ('middle1', 'middle2', 'middle3', 'hand')); f = (m1 - h) / np.linalg.norm(m1 - h); w = k3 - m1; pm = w - (w @ f) * f; pm /= np.linalg.norm(pm); g_ = (m1 + k2) / 2 + pm * .019; el = P[IDX['loarmR']]
            return 60 * np.linalg.norm(g_ - (ear - inn * .014)) ** 2 * 10 + .5 * (1 - pm @ inn) + .4 * (1 - f @ (R[i] @ np.array([0, .93, -.36]))) + 2 * max(0, el[0] + .24 if False else 0) + .00003 * ((np.array(a) - [50, 138, 20, 0, 0]) ** 2).sum()
        best = min((minimize(cost, x0, method='Nelder-Mead', options=dict(maxiter=900, xatol=.05, fatol=1e-6)) for x0 in ([44, 138, 26, 4, -30], [60, 130, 10, 30, 20], [35, 140, 35, -20, 0])), key=lambda r: r.fun); L = tryarm(best.x)[0]; L.update({k: v for k, v in L.items()}); print('打电话的胳膊', best.x.round(1), '%.3f' % best.fun)
    P, R, y = b.pose(L); g = min(miny('L'), miny('R')) if T['seat'] is None else None
    vol = y[:b.nb]; foots = {s: y[:b.nb][foot[s]] for s in 'LR'}; com = vol.mean(0)      # 顶点均匀度够用，粗略质心
    tm = vol[b.tri]; ar = np.linalg.norm(np.cross(tm[:, 1] - tm[:, 0], tm[:, 2] - tm[:, 0]), axis=1); com = (tm.mean(1) * ar[:, None]).sum(0) / ar.sum()
    off = np.array([-com[0], -g if g is not None else -min(miny('L'), miny('R')), -com[2]])
    P = P + off; y = y + off
    return dict(P=P, R=R, y=y, L=L, up=up, T=T, H=H, foot={s: q + off for s, q in foots.items()}, com=com + off)
