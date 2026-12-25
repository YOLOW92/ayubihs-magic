"""腋下的权重：手臂抬起、前伸时，前胸和后背靠腋下那一片原来跟着上臂走三四成，整块往前翘成一只盘子。这里把过渡带往袖子那边推，胸前的布留在胸上，拉扯落在腋下。
soften(位置, 权重矩阵, 骨头名) 改 uparm、clav 两列，让出来的给躯干。"""
import numpy as np
from scipy.spatial import cKDTree
sm = lambda a: (lambda t: t * t * (3 - 2 * t))(np.clip(a, 0, 1))
def soften(x, w, names, p=2.1, top=1.40, band=.09, clav=.45, lim=None):
    w = w.copy(); ix = {n: i for i, n in enumerate(names)}; core = [ix[n] for n in ('hips', 'spine1', 'spine2', 'chest')]
    for s, sg in (('L', 1), ('R', -1)):
        u, c = ix['uparm' + s], ix['clav' + s]; side = x[:, 0] * sg > -.02; free = side & (w[:, u] + w[:, ix['loarm' + s]] < .02) & (w[:, core].sum(1) > .5)
        T = cKDTree(x[free] * [.6, 2.5, 1.]); d, i = T.query(x * [.6, 2.5, 1.], k=6); k = 1 / (d ** 2 + 1e-5); k /= k.sum(1, keepdims=True); t = (w[free][:, core][i] * k[..., None]).sum(1); t /= t.sum(1, keepdims=True)      # 同一高度的躯干该怎么分
        g = sm((top - x[:, 1]) / band) * side; a = w[:, u]; b = w[:, c]; a2 = a * (1 - g) + g * a ** p; b2 = b * (1 - g * (1 - clav) * (1 - a)); give = (a - a2) + (b - b2)
        if lim is not None: give = np.where(lim, give, 0); a2 = np.where(lim, a2, a); b2 = np.where(lim, b2, b)
        w[:, u] = a2; w[:, c] = b2; w[:, core] += t * give[:, None]
    return w
def flatten(x, d=.030):
    """前胸两侧（离拉链 4 到 15 厘米、胸口到腰上）往里收 d 米"""
    a = np.abs(x[:, 0]); x = x.copy(); x[:, 2] -= d * sm((a - .015) / .08) * (1 - sm((a - .15) / .05)) * sm((x[:, 1] - 1.02) / .12) * (1 - sm((x[:, 1] - 1.30) / .12)) * sm((x[:, 2] - .05) / .06); return x
