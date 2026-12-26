"""试衣用的人：商店橱窗那种素色假人头（浅灰、无五官），加露在外面的胳膊、手、腿。站姿和立裁姿势各一份，只给样图用。
真头在 head/ 那边做，拼起来时把 scene(..., head=False) 即可。"""
from wear import *
SKIN = lin('f1c6a6'); GREY = (.50, .50, .505)
def _sdf_head():
    """蛋形的头：颅骨和下颌两个椭球融在一起，下面接一截脖子。尺寸取自身体的头高"""
    from skimage.measure import marching_cubes
    y = bpose(0)[2][:B.nb]; h = y[gw('head') > .5]; top = h[:, 1].max(); P = bpose(0)[0]; k = h[(np.abs(h[:, 0]) < .02) & (h[:, 2] > P[IDX['head'], 2] + .02)]; chin = k[:, 1].min(); H = top - chin; zc = (h[:, 2].min() + h[:, 2].max()) / 2 - .003; vx = .0025; g = [np.arange(-.09, .09, vx), np.arange(chin - .09, top + .02, vx), np.arange(zc - .12, zc + .12, vx)]; X, Y, Z = np.meshgrid(*g, indexing='ij')
    def ell(c, r): a = np.sqrt(((X - c[0]) / r[0]) ** 2 + ((Y - c[1]) / r[1]) ** 2 + ((Z - c[2]) / r[2]) ** 2); b = np.sqrt(((X - c[0]) / r[0] ** 2) ** 2 + ((Y - c[1]) / r[1] ** 2) ** 2 + ((Z - c[2]) / r[2] ** 2) ** 2); return a * (a - 1) / np.maximum(b, 1e-6)
    def smn(a, b, k): t = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - t) + a * t - k * t * (1 - t)
    f = smn(ell((0, top - .385 * H, zc - .008), (.0600, .385 * H, .0755)), ell((0, chin + .33 * H, zc + .020), (.0450, .34 * H, .0520)), .045); n = y[(gw('neck', 'chest', 'head') > .8) & (np.abs(y[:, 0]) < .022)]; yn = P[IDX['neck'], 1]; e = [(lambda q: (q[:, 2].min(), q[:, 2].max()))(n[np.abs(n[:, 1] - yn - d) < .008]) for d in (.012, .034)]; c0, c1 = [(lo + hi) / 2 for lo, hi in e]; rz = min(hi - lo for lo, hi in e) / 2 + .0005; zc_ = c0 + (c1 - c0) * np.clip((Y - yn - .012) / .022, -.5, 3); rx = .0368 + .010 * np.clip((yn + .035 - Y) / .035, 0, 1) ** 2      # 脖子：前后贴着身体的颈部截面
    q = (np.sqrt((X / rx) ** 2 + ((Z - zc_) / rz) ** 2) - 1) * min(rz, .0368); f = smn(f, np.maximum(q, Y - (chin + .5 * H)), .016); f = np.maximum(f, yn - .014 - Y)
    v, t, _, _ = marching_cubes(f, 0, spacing=(vx,) * 3); return v + [a[0] for a in g], t[:, ::-1]
def people(legs=True, head=True, arm_from=.30, leg_lo=.10, tag=''):
    v0 = B.v0[:B.nb]; J = B.J0; k = np.zeros(B.nb, bool)
    for s, sx in (('L', 1), ('R', -1)): a, b = J[IDX['uparm' + s]], J[IDX['loarm' + s]]; u = (v0 - a) @ (b - a) / ((b - a) @ (b - a)); k |= (gw('uparm' + s, 'loarm' + s, 'hand' + s, *[q + n + s for q in F for n in '123']) > .6) & (u > arm_from)
    if legs: k |= (gw('thigh', 'calf', 'foot') > .6) & (v0[:, 1] > leg_lo) & (v0[:, 1] < J[IDX['thighL'], 1] - .12)
    y = [bpose(i)[2][:B.nb] for i in (FIN, FI)]; c = np.ones((B.nb, 1)) * np.array(SKIN); red = np.zeros(B.nb)      # 关节处一点点血色，别的地方一整片干净的肤色
    for s in 'LR':
        for n, r, a in (('calf', .055, .30), ('loarm', .035, .25)): red = np.maximum(red, a * np.exp(-(np.linalg.norm(v0 - J[IDX[n + s]], axis=1) / r) ** 2))
        for q in F: red = np.maximum(red, .35 * np.exp(-(np.linalg.norm(v0 - J[IDX[q + '3' + s]], axis=1) / .012) ** 2))
    c = c * (1 - red[:, None] * [.06, .22, .24]); ex = dict(ft=B.ft, vt=B.vt); np.savez(W + f'w_skin{tag}.npz', v=y[1], v_rest=y[0], f=B.f, vis=k[B.f].all(1), c=c, **ex); L = [dict(name='skin', npz=f'w_skin{tag}.npz', mask='vis', vcol='c', rough=.50, sub=2, sss=.10, spec=.35)]
    if head:
        n = (gw('head', 'neck', 'chest', 'clav') > .5) & (np.abs(v0[:, 0]) < .12) & (v0[:, 1] > J[IDX['neck'], 1] - .10) & (v0[:, 1] < J[IDX['neck'], 1] + .013); np.savez(W + 'w_dneck.npz', v=y[1], v_rest=y[0], f=B.f, vis=n[B.f].all(1)); v, t = _sdf_head(); L += [dict(name='dneck', npz='w_dneck.npz', mask='vis', color=GREY, rough=.55, sub=2), still('dhead', [v @ M.T + b for i in (FIN, FI) for M, b in [bone_xf('head', i)]], t, color=GREY, rough=.55)]
        L = L[:1] + bust()      # w_dneck、w_dhead 照旧存着，装配那边用假人头时还从那里取
    return L
def bust(vx=.0025):
    """样图里的假人头、脖子、领口里那一块合成一整个面（第 0 帧里把两个有向距离融在一起），再跟着骨头走，领口里没有接缝"""
    from skimage.measure import marching_cubes
    y = bpose(0)[2][:B.nb]; yn = bpose(0)[0][IDX['neck'], 1]; hv, ht = _sdf_head(); hn = vnormals(hv, ht); hn = hn * np.sign((hn * (hv - hv.mean(0))).sum()); q = (gw('neck', 'chest', 'clav', 'spine2') > .5) & (np.abs(y[:, 0]) < .16) & (y[:, 1] < yn + .030); bn = vnormals(y, B.tri); lo = [-.115, yn - .10, hv[:, 2].min() - .03]; hi = [.115, hv[:, 1].max() + .012, hv[:, 2].max() + .03]; g = [np.arange(a, b, vx) for a, b in zip(lo, hi)]; G = np.stack(np.meshgrid(*g, indexing='ij'), 3); S = G.shape[:3]; G = G.reshape(-1, 3)
    def sd(p, n, k=6): d, j = cKDTree(p).query(G, k=k, workers=8); a = 1 / (d + 1e-3) ** 2; a /= a.sum(1, keepdims=True); return ((((G[:, None] - p[j]) * n[j]).sum(2)) * a).sum(1).reshape(S)
    a = sd(hv, hn); b = sd(y[q], bn[q]); b = np.maximum(b, G[:, 1].reshape(S) - yn - .034); k = .012; h = np.clip(.5 + .5 * (b - a) / k, 0, 1); f = gaussian_filter(b * (1 - h) + a * h - k * h * (1 - h), 2.); v, t, _, _ = marching_cubes(f, 0, spacing=(vx,) * 3); v = v + lo; t = t[:, ::-1]; _, w = bskin(v, 0); hw = smooth((v[:, 1] - yn - .030) / .035)[:, None]; e = np.zeros(len(NAMES)); e[IDX['head']] = 1; w = w * (1 - hw) + e * hw; A = lap(t, len(v)); X_ = [bskin(v, i, w)[0] for i in (FIN, FI)]
    for x in X_:
        for n in range(24): x += (.5 if n % 2 == 0 else -.51) * (A @ x - x)
    return [still('dbust', X_, t, color=GREY, rough=.55)]
def scene(name, items, head=True, sock=None):
    """sock：袜口高度（第 0 帧，含鞋底）。袜子底下的皮肤不留，免得戳出来"""
    P, _, y = bpose(FI)[:3]; hd = y[:B.nb][gw('head') > .6]; json.dump(dict(items=people(head=head, leg_lo=.10 if sock is None else sock - B.sole - .052, tag='_' + name) + items, focus=dict(face=[float(P[IDX['head'], 0]), float(hd[:, 1].min() * .42 + hd[:, 1].max() * .58), float(P[IDX['head'], 2]) + .02], hand=P[IDX['middle1L']].tolist())), open(W + name + '.json', 'w')); print('场景', name, len(items), '件')
