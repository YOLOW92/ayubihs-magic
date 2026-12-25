"""把一副身体摆成某个姿势，并让脚着地：解膝盖、脚底俯仰、脚尖；返回关节、顶点、撑地腿、原点（两脚之间，底座中心在质心下方）"""
import numpy as np
from body import *
from recipes import pose
def posed(b, p):
    L, up, T, H = pose(p); L = dict(L); w = b.w[:b.nb]; foot = {s: w[:, [IDX['foot' + s], IDX['toe' + s]]].sum(1) > .6 for s in 'LR'}
    sub = np.where(foot['L'] | foot['R'])[0]; fl = {s: foot[s][sub] for s in 'LR'}; v, ws = b.v[sub], b.w[sub]
    for s in 'LR':                                         # 手指并拢：量出底模里每根手指岔开的角度，掰回来
        for k, a in enumerate(F[1:]): d = b.G0[IDX['hand' + s]].T @ (b.J[IDX[a + '3' + s]] - b.J[IDX[a + '1' + s]]); L[a + '1' + s] = L[a + '1' + s] @ rot([0, 1, 0], np.degrees(np.arctan(d[2] / d[0])) * .92)
    def set_foot(s):
        # 脚底俯仰：小腿世界俯仰 + 脚踝 = 目标；脚跟抬起时脚趾放平
        P, R = fk(b.J, b.G0, L); A = R[IDX['calf' + s]]; f = A @ [0, 0, 1]; cur = -np.degrees(np.arctan2(f[1], np.hypot(f[0], f[2]))); t = T['pitch'][s]; L['foot' + s] = rot([1, 0, 0], t - cur); L['toe' + s] = rot([1, 0, 0], -max(0, t) * .85 if t > 14 else 0)
    def miny(s): P, R = fk(b.J, b.G0, L); return skin(b.J, b.G0, v[fl[s]], ws[fl[s]], P, R)[:, 1].min()
    set_foot('L'); set_foot('R'); s = T['solve']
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
    P, R, y = b.pose(L); g = min(miny('L'), miny('R')) if T['seat'] is None else None
    vol = y[:b.nb]; foots = {s: y[:b.nb][foot[s]] for s in 'LR'}; com = vol.mean(0)      # 顶点均匀度够用，粗略质心
    tm = vol[b.tri]; ar = np.linalg.norm(np.cross(tm[:, 1] - tm[:, 0], tm[:, 2] - tm[:, 0]), axis=1); com = (tm.mean(1) * ar[:, None]).sum(0) / ar.sum()
    off = np.array([-com[0], -g if g is not None else -min(miny('L'), miny('R')), -com[2]])
    P = P + off; y = y + off
    return dict(P=P, R=R, y=y, L=L, up=up, T=T, H=H, foot={s: q + off for s, q in foots.items()}, com=com + off)
