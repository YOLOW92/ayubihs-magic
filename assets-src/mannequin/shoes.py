"""鞋：有向距离场塑出来，左脚一只，右脚镜像。局部坐标：脚踝正下方脚底为原点，+Z 脚尖，外侧 +X，脚底 y = 0，鞋底在 0 以下。
产物 work/shoes.pkl：{(款, 性别): 网格 + sole 底厚}"""
import numpy as np, pickle, sys
from skimage.measure import marching_cubes
from scipy.ndimage import gaussian_filter as GF, map_coordinates as MC
from mesh import mk, norm, sub, cat, tube
from head import smin, ss
def spl(P, n=12):
    p = np.array(P, float); m = len(p); o = []; t = np.linspace(0, 1, n, endpoint=False)[:, None]
    for i in range(m): a, b, c, d = p[(i - 1) % m], p[i], p[(i + 1) % m], p[(i + 2) % m]; o.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    return np.vstack(o)
def poly_sdf(px, pz, P):
    d = np.full(px.shape, 1e9); s = np.ones(px.shape)
    for i in range(len(P)):
        a, b = P[i], P[i - 1]; e = b - a; wx, wz = px - a[0], pz - a[1]; t = np.clip((wx * e[0] + wz * e[1]) / (e @ e), 0, 1); d = np.minimum(d, (wx - e[0] * t) ** 2 + (wz - e[1] * t) ** 2); c1, c2, c3 = pz >= a[1], pz < b[1], e[0] * wz > e[1] * wx; f = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3); s = np.where(f, -s, s)
    return s * np.sqrt(d)
def ell(x, y, z, c, r): k0 = np.sqrt(((x - c[0]) / r[0]) ** 2 + ((y - c[1]) / r[1]) ** 2 + ((z - c[2]) / r[2]) ** 2); k1 = np.sqrt(((x - c[0]) / r[0] ** 2) ** 2 + ((y - c[1]) / r[1] ** 2) ** 2 + ((z - c[2]) / r[2] ** 2) ** 2) + 1e-9; return k0 * (k0 - 1) / k1
def cone(x, y, z, a, b, ra, rb, sx=1.): a, b = np.array(a), np.array(b); e = b - a; t = np.clip(((x - a[0]) * e[0] + (y - a[1]) * e[1] + (z - a[2]) * e[2]) / (e @ e), 0, 1); return np.sqrt(((x - a[0] - e[0] * t) * sx) ** 2 + (y - a[1] - e[1] * t) ** 2 + (z - a[2] - e[2] * t) ** 2) - (ra + (rb - ra) * t)
def shoe(kind, sex):
    k = 1.0 if sex == 'm' else .885; w = 1.0 if sex == 'm' else .86; h = .0021
    X, Y, Z = np.meshgrid(np.arange(-.072, .074, h), np.arange(-.05, .20 if kind == 'boot' else .125, h), np.arange(-.098, .232, h), indexing='ij'); x, y, z = X / w, Y / k, Z / k
    out = dict(oxford=[[0, -.078], [.027, -.070], [.034, -.045], [.031, -.01], [.034, .035], [.046, .085], [.049, .125], [.040, .165], [.022, .195], [.003, .208], [-.016, .197], [-.034, .168], [-.045, .125], [-.044, .085], [-.034, .045], [-.030, 0], [-.033, -.045], [-.026, -.070]],
               sneaker=[[0, -.088], [.030, -.078], [.039, -.045], [.038, 0], [.043, .045], [.052, .09], [.053, .135], [.044, .172], [.022, .197], [-.006, .205], [-.031, .193], [-.046, .162], [-.050, .12], [-.047, .08], [-.040, .04], [-.036, 0], [-.038, -.045], [-.029, -.078]],
               loafer=[[0, -.076], [.025, -.068], [.031, -.045], [.029, -.01], [.032, .035], [.044, .085], [.047, .125], [.038, .162], [.020, .187], [.001, .196], [-.018, .187], [-.034, .162], [-.043, .125], [-.042, .085], [-.032, .045], [-.028, 0], [-.031, -.045], [-.024, -.068]])[kind if kind != 'boot' else 'loafer' if sex == 'f' else 'oxford']
    o = spl(out, 5); s2 = poly_sdf(x[:, 0], z[:, 0], o)[:, None] * k; tp = dict(oxford=.040, sneaker=.052, loafer=.038, boot=.043)[kind]
    toe = ell(x, y, z, (-.002, .012, .118), (.050, tp, .092)); ins = cone(x, y, z, (0, .026, .10), (0, .070, .020), .033, .037, 1.1); heel = ell(x, y, z, (0, .024, -.034), (.036, .056, .046)); ank = ell(x, y, z, (0, .062, -.006), (.039, .05, .050)); mid = cone(x, y, z, (0, .022, -.03), (.001, .020, .115), .033, .040); u = smin(smin(smin(toe, ins, .03), smin(heel, ank, .025), .03), mid, .015) * min(k, w)
    crease = np.exp(-((z - .105) / .018) ** 2) * ss(.028, .045, y); u = u - .0010 * crease * np.sin(z * 600 + x * 40 + np.sin(x * 70))
    if kind == 'boot':
        sh = cone(x, y, z, (0, .06, -.012), (0, .26, -.022), .0425, .053, 1.08) * min(k, w); u = smin(u, sh, .03); g = np.exp(-((y - .085 - z * .3) / .035) ** 2); u -= .0018 * g * np.sin((y - z * .45) * 420 + np.sin(x * 80)); u = np.maximum(u, Y - .148 * k); zip_ = np.abs(z + .010) < .0022; u += .0016 * (zip_ & (x < 0) & (y > .02)); inner = sh + .005; u = np.maximum(u, -np.maximum(inner, .11 * k - Y))
    else:
        col = dict(oxford=.066, sneaker=.074, loafer=.050)[kind]; dip = col + np.where(z < -.02, .35 * (-.02 - z), 0) + np.where(z > .0, 1.1 * np.minimum(z, .055), 0) * (kind != 'loafer') - np.where(z > .0, .25 * z, 0) * (kind == 'loafer'); op = ell(x, y, z, (0, .085, -.006), (.0275, .060, .050 if kind != 'loafer' else .068)) * k; u = np.maximum(u, (y - dip) * k * .8); rim = np.abs(y - dip) < .004
        if kind == 'sneaker': u -= .0022 * np.exp(-((y - dip + .008) / .007) ** 2)
        u = np.maximum(u, -op)
    u = np.maximum(u, s2 + .003 - .05 * ss(.022, .075, y)); u = np.maximum(u, -Y - .003)
    # 分片线、鞋带
    if kind in ('oxford', 'sneaker'):
        tc = np.hypot((z - .245) * .95, x * .55); u += .0011 * np.exp(-((tc - .088) / .0016) ** 2); thr = (np.abs(x) < .021) & (z > .030) & (z < .098); lace = np.sin((z - .030) * 2 * np.pi / .0135); u -= (.0022 if kind == 'sneaker' else .0016) * np.clip(lace, 0, 1) ** .5 * thr * ss(.021, .016, np.abs(x)); vamp = np.abs(np.abs(x) - .024 - .0) < .0016; u -= .0010 * (vamp & (z > .02) & (z < .10))
    if kind == 'loafer': u -= .0022 * np.exp(-((z - .088) / .010) ** 2) * (np.abs(x) < .036); u += .0010 * np.exp(-((np.hypot((z - .215) * .9, x) - .085) / .0016) ** 2)
    if kind == 'sneaker': st = np.sin(((z - .06) * .8 + y) * 260); u -= .0010 * (st > .25) * (np.abs(x) > .02) * ss(.05, .07, .1 - np.abs(z - .035)) * (y < .055) * (y > .012)
    # 底
    H = dict(oxford=(.009, .024), sneaker=(.026, .030), loafer=(.008, .018), boot=(.010, .040 if sex == 'f' else .028))[kind]
    if kind == 'sneaker': bot = -(.026 + .004 * ss(.0, -.05, z)) + .010 * ss(.15, .21, z) ** 2; sole = np.maximum(np.maximum(s2 - .001 - .0012 * np.sin(np.clip((-Y - .002) / .02, 0, 1) * np.pi), Y - .006), bot - Y)
    else: he = ss(-.012, -.020, z); bot = -(H[0] + (H[1] - H[0]) * he) + .006 * ss(.13, .20, z) ** 2; sole = np.maximum(np.maximum(s2 - .0022 + .004 * he * np.clip(-Y / .03, 0, 1), Y - .0005), bot - Y)
    f = GF(np.minimum(u, sole), .55); v, t, _, _ = marching_cubes(f, 0, spacing=(h,) * 3); g = np.stack(np.gradient(f, h), -1); n = norm(np.stack([MC(g[..., a], (v / h).T, order=1) for a in range(3)], 1)); v += [-.072, -.05, -.098]; fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); t = t if (fn * n[t[:, 0]]).sum() > 0 else t[:, ::-1]
    m = mk(v, t, 'shoes', np.stack([np.arctan2(v[:, 0], v[:, 1] - .02) * .05 + .3, v[:, 2] + .2], 1), n); m['z'][:, 2] = 0
    if kind == 'sneaker': m['z'][:, 0] = np.where(v[:, 1] < .005, 11, 5); m['z'][:, 0] = 5
    m['z'][v[:, 1] < -.002, 1] *= .8; m['sole'] = -v[:, 1].min(); return m
if __name__ == '__main__':
    o = {(k, s): shoe(k, s) for k in ('oxford', 'sneaker', 'loafer', 'boot') for s in 'fm'}; pickle.dump(o, open('/content/mqb/work/shoes.pkl', 'wb')); from rend import rend
    L = [dict(v=m['v'] + [(i // 2 - 1.5) * .30 + (.0 if i % 2 else 0), .05, (i % 2) * .34 - .2], t=m['t'], n=m['n'], c=(.1, .06, .04) if i // 2 != 1 else (.6, .58, .55), r=.4) for i, m in enumerate(o.values())]; print({k: (len(m['t']), round(m['sole'], 3)) for k, m in o.items()}); rend('shoes', L, [(60, .06, 1.6, 0, 0, 30, 34), (240, .06, 1.6, 0, 0, 20, 34)], size=(1000, 620), cols=1, ao=8)
