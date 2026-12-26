"""主角这一套的下身：浅蓝格子百褶裙（同料窄腰头，没有腰带裤襻）、黑色安全裤、白色细罗纹及膝袜、黑色粗跟乐福鞋、腿的肤色。
拼整套时：from ref_low import *；sh = low_shorts(); sk = low_skirt(sh)（给外层当碰撞体用 skirt_shell(sk)）；items = low_items(sh, sk)。
直接运行 = 算一遍并写场景 ref_low（上身穿 ref_top 的衬衫领带）；KEEPW=rl_shorts,rl_skirt,rt_shirt,rt_tie 用上次的结果。参数 feet = 只看鞋袜，bare = 不穿衬衫看腰头。"""
from summer import *
from loafer import low_shoes, tuck
import people as _pp
_pp.SKIN = lin('f4cfb8')                                   # 肤色：白一点、偏粉
R_HEM, R_SHORT, SOCK = .744, .780, .440                    # 裙摆（大腿正中，胯 .963 到膝 .525 的一半；上限，不再短）、安全裤裤脚、袜口（膝盖骨下面），第 0 帧高度，含鞋底
# ---------- 裙子 ----------
def low_shorts(): return cache('rl_shorts', lambda: shorts(ylo=R_SHORT, yhi=YW - .045))
def iron(w, sh, flare=.075):
    """熨褶，胯以下往下摆慢慢多张开一点（下摆放大 flare）"""
    y = w.x0.reshape(w.nr + 1, w.ncol, 3)[:, 0, 1]; k = flare * smooth((.985 - y) / (.985 - y[-1])) ; X = w.raw.reshape(len(w.raw), w.nr + 1, w.ncol, 3).astype(float); c = X.mean(2, keepdims=True); c[..., 1] = 0; Z_ = X * [1, 0, 1] - c; w.traj = (X + Z_ * k[None, :, None, None]).reshape(w.raw.shape).astype(np.float32); return press(w, [sh], waist=.0040, mid=.0094, hem=.0190, even=.6)
def low_skirt(sh):
    def f():
        w = skirt([sh], yw=YW, yh=R_HEM, slope=.235, aline=True, fit_=.0030); w.run([sh], rho=.30, B=2.2e-4, thick=.0034, springs=w.spr, pins=w.pin, stiff=np.ones(w.nv) * 3., off=.0035, foldk=.004, ramp=.3, damp=3., mu=.25); w.raw = w.traj.copy(); return iron(w, sh)
    return cache('rl_skirt', f)
def trim(w, sh, yh=R_HEM):
    """已经算好的裙子直接剪短到 yh，重新熨一遍褶，不用再算布"""
    Y = w.x0.reshape(w.nr + 1, w.ncol, 3)[:, 0, 1]; nr = int(np.argmin(np.abs(Y - yh))); n = (nr + 1) * w.ncol; a, b = (w.tri < n).all(1), (w.quad < n).all(1); w.tri, w.uvt = w.tri[a], w.uvt[a]; w.quad, w.uvq = w.quad[b], w.uvq[b]; w.x0, w.raw, w.seam, w.nr, w.nv = w.x0[:n], w.raw[:, :n], w.seam[:n], nr, n; k = (w.spr[0] < n).all(1); w.spr = tuple(q[k] for q in w.spr); return iron(w, sh)
FOLD = .0655                                               # 外折线统一挪到布面上这个位置，折痕才能画进贴图
UP, VP = 2 * WP, .128      # 格子循环：横向两褶一循环（外露的那一条正好在 .25 和 .75），竖向 13 厘米
def crease(x):
    """熨出来的折痕画进颜色：外折线一道浅边，往褶子底下那侧慢慢暗下去。逆光那半圈的褶子也看得出来"""
    d = (x - FOLD + WP * .55) % WP - WP * .55; return 1 + .08 * np.exp(-(d / .0012) ** 2) - .32 * smooth((-.017 - d) / .018) - .36 * smooth((d - .0008) / .004)
def sky_plaid(name='rl_plaid', n=2048):
    """天空蓝偏灰的底，白色粗细条，加一道藏青细线。竖条按外露的褶面对齐；经纬交叠处照斜纹织法混色"""
    G, d, w, k = (np.array(lin(q)) for q in ('a6c3da', '86aacb', 'f1f3f5', '1f2a48')); u = (np.arange(n) + .5) / n
    def bars(per, L):
        C = np.ones((n, 3)) * G
        for c, wd, col, a in L: q = np.abs((u - c + .5) % 1 - .5) * per; m = np.clip((wd / 2 - q) * n / per / 2 + .5, 0, 1)[:, None] * a; C = C * (1 - m) + col * m
        return C
    U = bars(UP, [(.75, .0240, d, .75), (.25, .0085, w, .92), (.205, .0022, w, .85), (.295, .0022, w, .85), (.75, .0022, k, .92), (.70, .0014, w, .7), (.80, .0014, w, .7), (.0, .030, d, .35), (.5, .030, d, .35)])
    V = bars(VP, [(.75, .0240, d, .75), (.25, .0085, w, .92), (.17, .0022, w, .85), (.33, .0022, w, .85), (.75, .0022, k, .92), (.66, .0014, w, .7), (.84, .0014, w, .7)])
    U = U * crease(u * UP)[:, None]
    I, J = np.meshgrid(u, u); tw = np.sin(2 * np.pi * (I * round(UP / .0012) + J * round(VP / .0012))); m = np.clip(tw * .65 + .5, 0, 1)[..., None]; nz = noise((n, n), 1.2, 3); img = U[None] * m + V[:, None] * (1 - m); save_tex(name, (img * (1 + .04 * nz[..., None]) * (.95 + .05 * tw[..., None])).astype(np.float32), (.00012 * tw + .00004 * nz).astype(np.float32)); return name
def band(sk, tex, hgt=.028):
    """腰头：裙子同一块格子布的窄直条，平平的，没有带子没有扣"""
    it = waistband(sk, name='rl_waist', hgt=hgt, thick=.0008, rough=.82, sheen=.12); d = dict(np.load(W + it['npz'])); n = 96; r = len(d['v']) // n; X = d['v'].reshape(r, n, 3); g = np.arange(n + 1) / n * round(np.linalg.norm(np.diff(np.vstack([X[1], X[1][:1]]), axis=0), axis=1).sum() / UP) ; h = np.r_[0, np.cumsum(np.linalg.norm(np.diff(X[:, 0], axis=0), axis=1))]; k = np.arange(n); f = d['f']; d['vt'] = np.stack([np.tile(g, r), np.repeat(.62 - h / VP, n + 1)], 1); d['ft'] = np.vstack([np.stack([k + a * (n + 1), k + (a + 1) * (n + 1), k + 1 + (a + 1) * (n + 1), k + 1 + a * (n + 1)], 1) for a in range(len(f) // n)]); np.savez(W + it['npz'], **d); it.update(uv='vt', tex=W + f'w_{tex}_c.png', bump=W + f'w_{tex}_h.png', bumpd=BD); return it
def low_skirt_items(sk):
    t = sky_plaid()
    if not getattr(sk, 'ulock', False):      # 每一排的横坐标整体挪一点，让外折线从腰到摆落在同一条花样上（最多 4 毫米，看不出斜）
        q = np.array(sk.uvq, float).reshape(sk.nr, sk.ncol, 4, 2); k = sk.Bc[0]; a, b = q[:, k, 0, 0].copy(), q[:, k, 1, 0].copy(); q[:, :, [0, 3], 0] += (FOLD - a)[:, None, None]; q[:, :, [1, 2], 0] += (FOLD - b)[:, None, None]; sk.uvq = q.reshape(-1, 4, 2); sk.ulock = True
    return [{**skirt_item(sk, t, 'rl_skirt', per=UP, vper=VP), 'rough': .82, 'sheen': .12}, band(sk, t)]
# ---------- 及膝袜 ----------
def hug(w, gap=.0008, dep=.055):
    """袜口贴住腿：最上面几厘米按每个姿势自己的皮肤收，屈膝也不张开"""
    y0 = w.x0[:, 1]; a = smooth((dep - (SOCK - y0)) / (dep * .6)); k = np.where(a > 0)[0]; ns = 56; nr = len(k) // ns
    for i in list(w.traj):
        v = bpose(i)[2][:B.nb]; q = gw('calf', 'thigh') > .5; t = B.tri[q[B.tri].all(1)]; m = vnormals(v, B.tri); p = np.vstack([v[q], v[t].mean(1)]); n = norm(np.vstack([m[q], m[t].mean(1)])); x = np.asarray(w.traj[i], float); tr = cKDTree(p)
        for _ in range(4):
            d, j = tr.query(x[k], k=6); g = 1 / (d + 2e-3) ** 2; g /= g.sum(1, keepdims=True); m = norm((n[j] * g[..., None]).sum(1)); h = (((x[k][:, None] - p[j]) * n[j]).sum(2) * g).sum(1); e = gaussian_filter((h - gap + .0020 * np.exp(-((SOCK - y0[k]) / .008) ** 2)).reshape(nr, ns), (.6, 1.), mode=('nearest', 'wrap')).ravel(); x[k] -= m * (e * a[k])[:, None]
        w.traj[i] = x
def low_socks():
    """白色细罗纹，竖向；袜口两厘米是双层翻边，脚踝两三道浅褶"""
    t = sock_tex('rl_sock', (.90, .90, .89), n=104, amp=.0007, knit=.35); L = []
    for d in 'LR':
        w = fit_sock(d, SOCK, .055, ease=.0020, name='rl_sock', bunch=.0005, cut=.15); v = SOCK - w.x0[:, 1]; k = .0006 * smooth((.0215 - v) / .002) - .0004 * np.exp(-((v - .0235) / .0022) ** 2)
        for i in list(w.traj): x = np.asarray(w.traj[i], float); w.traj[i] = x + vnormals(x, w.tri) * k[:, None]
        hug(w); tuck(w, d); L.append({**sock_item(w, t), 'thick': .0012, 'rough': .92, 'sheen': .10})
    return L
def low_items(sh, sk): return low_shoes()[0] + low_socks() + [shorts_item(sh)] + low_skirt_items(sk)
if __name__ == '__main__' and sys.argv[1:] == ['feet']: scene('ref_low_feet', low_shoes()[0] + low_socks(), sock=SOCK)      # 只看鞋袜和腿
elif __name__ == '__main__' and sys.argv[1:] == ['trim']: import pickle; sh = low_shorts(); w = trim(low_skirt(sh), sh); pickle.dump(w, open(W + 'c_rl_skirt.pkl', 'wb')); print('剪到', w.x0[-1, 1], '第', FI, '帧裙摆', w.traj[FI].reshape(w.nr + 1, w.ncol, 3)[-1, :, 1].min(), w.traj[FI].reshape(w.nr + 1, w.ncol, 3)[-1, :, 1].max(), '胯膝', bpose(FI)[0][[IDX['thighL'], IDX['calfL']], 1])
elif __name__ == '__main__':
    print('KF %.3f 膝 %.3f 胯 %.3f' % (KF, bpose(0)[0][IDX['calfL'], 1], bpose(0)[0][IDX['thighL'], 1])); sh = low_shorts(); sk = low_skirt(sh); bare = sys.argv[1:] == ['bare']; T_ = None if bare else __import__('ref_top'); scene('ref_low' + '_bare' * bare, low_items(sh, sk) + ([] if bare else T_.top_items(T_.top_shirt(sh, sk), sk)), sock=SOCK)
