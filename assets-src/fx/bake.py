"""体积 → 序列帧：正交相机和六个方向的光都沿坐标轴，全部用累积求和算，不用光线步进。
每帧得到 (右,左,上 | 不透明度)、(下,后,前 | 自发光) 和屏幕运动矢量。"""
import numpy as np, scipy.ndimage as nd
from PIL import Image
STOPS = 13.  # 自发光用对数编码：e=(log2(E)+12)/13
C2 = 14388/.62
def planck(T): K = 600+1700*np.clip(T, 0, 1.35); return np.exp(-C2*(1/K-1/2200.)).astype(np.float32)
def _cum(s, ax, rev):
    a = np.flip(s, ax) if rev else s; c = np.cumsum(a, axis=ax, dtype=np.float32)-.5*a; return np.flip(c, ax) if rev else c
def _shrink(a):
    n = [x//2*2 for x in a.shape]; a = a[:n[0], :n[1], :n[2]]; return a.reshape(n[0]//2, 2, n[1]//2, 2, n[2]//2, 2).mean((1, 3, 5), dtype=np.float32)
def render(S, T, F, U, k, ms=(1., .75, .55), flame=0., size=256, cell=None, alb=1.):
    """k 光学厚度系数（按域高）。先整体降一半算光照（光照本来就柔），再升回去和全精度密度合成"""
    H = S.shape[1]; sig = (S+.35*F)*(k/H); sh = _shrink(sig)*2; dirs = []
    for ax, rev in ((0, True), (0, False), (1, True), (1, False), (2, False), (2, True)):  # 右 左 上 下 后 前：光从该侧来
        t = _cum(sh, ax, rev); L = ms[0]*np.exp(-t)
        L = L + ms[1]*nd.gaussian_filter(np.exp(-.33*t), H*.008, truncate=2.5) + ms[2]*nd.gaussian_filter(np.exp(-.11*t), H*.02, truncate=2.)
        dirs.append((L/sum(ms)).astype(np.float32))
    e = sig + flame*(k/H)*np.clip(T-.25, 0, 1); tv = _cum(sig, 2, True); Tv = np.exp(-tv); wt = Tv*(1-np.exp(-sig)); alpha = wt.sum(2)
    ws = _shrink(wt); wsum = ws.sum(2)+1e-6; out = np.zeros((S.shape[0], H, 10), np.float32)
    for i, L in enumerate(dirs):
        c = (L*ws).sum(2)/wsum; c = _fill(c, wsum*2); out[..., i] = nd.zoom(c, (S.shape[0]/c.shape[0], H/c.shape[1]), order=1)
    out[..., 6] = alpha; we = Tv*(1-np.exp(-e)); out[..., 7] = (we*planck(T)).sum(2)
    wm = wt+we*.5+1e-9; m = wm.sum(2)
    for i in (0, 1): out[..., 8+i] = _fill((U[..., i]*wm).sum(2)/m, m)
    r = np.stack([resize(out[..., i], size) for i in range(10)], -1); r[..., 8] /= S.shape[0]; r[..., 9] /= H  # 速度：格宽(高)/秒
    return r.astype(np.float32)
def above(a):
    """换成从正上方看：屏幕右 = +x，屏幕上 = -z，朝镜头 = +y"""
    return np.ascontiguousarray(np.flip(np.swapaxes(a, 1, 2), 1))
def resize(a, size):
    return np.asarray(Image.fromarray(a.T[::-1].astype(np.float32), 'F').resize((size, size), Image.BOX if a.shape[0] >= size and a.shape[1] >= size else Image.BICUBIC), np.float32)
def _fill(c, w):
    # 透明处用周围的颜色补，免得双线性和压缩把黑边带进来
    w = np.clip(w*40, 0, 1); a, b = c*w, w.copy(); r, n = c*w, w.copy()
    for s in (2, 6, 18, 50):
        a2, b2 = nd.gaussian_filter(a, s), nd.gaussian_filter(b, s); g = np.clip(1-n, 0, 1)*np.clip(b2*20, 0, 1); r += g*a2/(b2+1e-6); n += g
    return r/(n+1e-6)
def shade(f, sky=(.30, .40, .60), gnd=(.10, .09, .09), sun=(1.6, .75, .35), alb=(.5, .5, .5), bg=.16, expo=14.):
    """预览：天光加侧面夕阳加黑体，粗略模拟游戏里的样子"""
    L = lambda c: np.array(c, np.float32); R, Lf, Up, Dn, Bk, Fr, a, E = [f[..., i:i+1] for i in range(8)]; m = (L(sky)+L(gnd))*.5
    c = (Up*L(sky)*1.2+Dn*L(gnd)+(R+Lf+Bk+Fr)*m*.5+Lf*L(sun)*.8+Bk*L(sun)*.35)*L(alb)
    K = 1/(1/2200-np.log(np.maximum(E, 1e-6))/C2); K = np.clip(K*1.12, 900, 3000); col = np.concatenate([np.ones_like(K), np.clip(.02+(K-900)/2300, 0, 1)**1.35, np.clip((K-1500)/3600, 0, 1)**1.8], -1)
    x = c*a+E*col*expo+(1-np.clip(a, 0, 1))*bg; x = x*(2.51*x+.03)/(x*(2.43*x+.59)+.14); return (np.clip(x, 0, 1)**(1/2.2)*255).astype(np.uint8)
def sheet(frames, path, cols=8, px=240, **k):
    ims = [np.asarray(Image.fromarray(shade(f, **k)).resize((px, px), Image.LANCZOS)) for f in frames]
    while len(ims) % cols: ims.append(np.zeros_like(ims[0]))
    Image.fromarray(np.concatenate([np.concatenate(ims[i:i+cols], 1) for i in range(0, len(ims), cols)], 0)).save(path, quality=88)
