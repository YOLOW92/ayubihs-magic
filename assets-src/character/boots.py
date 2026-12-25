"""短筒工装靴：有向距离场建模 → 等值面 → 减面。左脚建好镜像出右脚。"""
from parts import *
from skimage.measure import marching_cubes
import fast_simplification as fs
from scipy.ndimage import gaussian_filter
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def poly_sdf(px, pz, P):
    d = np.full(px.shape, 1e9); s = np.ones(px.shape); n = len(P)
    for i in range(n):
        a, b = P[i], P[i - 1]; e = b - a; wx, wz = px - a[0], pz - a[1]; t = np.clip((wx * e[0] + wz * e[1]) / (e @ e), 0, 1); d = np.minimum(d, (wx - e[0] * t) ** 2 + (wz - e[1] * t) ** 2)
        c1, c2, c3 = pz >= a[1], pz < b[1], e[0] * wz > e[1] * wx; f = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3); s = np.where(f, -s, s)
    return s * np.sqrt(d)
def ell(x, y, z, c, r): k0 = np.sqrt(((x - c[0]) / r[0]) ** 2 + ((y - c[1]) / r[1]) ** 2 + ((z - c[2]) / r[2]) ** 2); k1 = np.sqrt(((x - c[0]) / r[0] ** 2) ** 2 + ((y - c[1]) / r[1] ** 2) ** 2 + ((z - c[2]) / r[2] ** 2) ** 2) + 1e-9; return k0 * (k0 - 1) / k1
def cone(x, y, z, a, b, ra, rb, sx=1.):
    a, b = np.array(a), np.array(b); e = b - a; t = np.clip(((x - a[0]) * e[0] + (y - a[1]) * e[1] + (z - a[2]) * e[2]) / (e @ e), 0, 1); return np.sqrt(((x - a[0] - e[0] * t) * sx) ** 2 + (y - a[1] - e[1] * t) ** 2 + (z - a[2] - e[2] * t) ** 2) - (ra + (rb - ra) * t)
def boot():
    h = .0022; X, Y, Z = np.meshgrid(np.arange(-.075, .075, h), np.arange(-.032, .262, h), np.arange(-.105, .225, h), indexing='ij')     # 局部：脚踝在 (0,·,0)，外侧 +x
    out = np.array([[0, -.092], [.024, -.086], [.036, -.066], [.036, -.03], [.034, .01], [.041, .05], [.050, .095], [.049, .135], [.038, .172], [.016, .198], [-.008, .205], [-.030, .194], [-.043, .165], [-.047, .125], [-.043, .085], [-.035, .045], [-.031, .0], [-.034, -.04], [-.033, -.068], [-.022, -.087]]); o = spl(np.vstack([out, out[:1]]))[:-1][::6]
    s2 = poly_sdf(X[:, 0], Z[:, 0], o)[:, None]
    up = np.maximum(s2 + .004, 0); toe = ell(X, Y, Z, (-.004, .012, .115), (.050, .046, .088)); ins = cone(X, Y, Z, (0, .028, .10), (0, .075, .012), .034, .040, 1.08); heel = ell(X, Y, Z, (0, .022, -.045), (.036, .055, .044)); shaft = cone(X, Y, Z, (0, .06, -.018), (0, .30, -.022), .0435, .0560, 1.10); ank = ell(X, Y, Z, (0, .062, -.012), (.041, .05, .054))
    u = smin(smin(toe, ins, .03), smin(heel, ank, .025), .03); u = smin(u, shaft, .035); u = np.maximum(u, s2 + .0035); u = np.maximum(u, -Y - .004)
    # 踝部和脚背的皮褶
    ph = Y * 1.0 - Z * .55; g = np.exp(-((ph - .068) / .030) ** 2) * np.clip((Z + .06) / .05, 0, 1); u += -.0021 * g * np.sin(ph * 430 + 7 * X / .05 * .6 + np.sin(X * 90) * .8); g2 = np.exp(-((Z - .112) / .017) ** 2) * (Y > .03); u += -.0011 * g2 * np.sin(Z * 560 + X * 30)
    u += -.0011 * np.exp(-((Y - .10) / .03) ** 2) * np.clip(-(Z + .02) / .03, 0, 1) * np.sin(Y * 420 + X * 50)
    # 分片：鞋头盖、后跟护片、后筋、筒口包边、松紧侧片
    tc = np.hypot((Z - .245) * .9, X * .55); u -= .0016 * np.clip((.092 - tc) / .0025, 0, 1); hc = (.062 - Y) + .35 * (-.02 - Z - .0); u -= .0014 * np.clip(hc / .0025, 0, 1) * np.clip((-Z - .018) / .0025, 0, 1); u -= .0016 * np.clip((.0075 - np.abs(X)) / .002, 0, 1) * (Z < -.03); u -= .0016 * np.clip((Y - .216) / .002, 0, 1)
    gore = np.clip((.022 - np.abs(Z + .022) - .35 * np.clip(.13 - Y, 0, 1)) / .002, 0, 1) * np.clip((Y - .085) / .003, 0, 1) * (Y < .214); u += gore * (.0022 + .0007 * np.sin(Y * 1500))
    u = np.maximum(u, Y - .232)
    inner = shaft + .006; u = np.maximum(u, -np.maximum(inner, .19 - Y))
    # 沿条和大底（带齿）
    welt = np.maximum(np.maximum(s2 - .0035, Y - .0035), -.0035 - Y); th = np.arctan2(Z - .05, X * 2.2); lug = .0028 * (np.sin(th * 46) > .15) * (Y < -.0105); arch = np.clip((Z + .008) / .004, 0, 1) * np.clip((.040 - Z) / .012, 0, 1); bot = -.0255 + .011 * arch + .006 * np.clip((Z - .15) / .055, 0, 1) ** 2
    sole = np.maximum(np.maximum(s2 - .002 + lug, Y + .0035), bot - Y); tread = (np.sin(Z * 420) > .2) & (Y < -.0215); sole = np.where(tread, np.maximum(sole, s2 + .012), sole)
    f = np.minimum(np.minimum(u, welt), sole); f = gaussian_filter(f, .55); v, t, _, _ = marching_cubes(f, 0, spacing=(h, h, h)); v += [-.075, -.032, -.105]; t = t[:, ::-1]
    n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); 
    if ((v[t].mean(1) - [0, .05, 0]) * n).sum() < 0: t = t[:, ::-1]
    return v, t, lambda p: (p[:, 1] < -.0036)
if __name__ == '__main__':
    v, t, _ = boot(); print('靴 高模', len(v), len(t), v.min(0), v.max(0)); lv, lt = fs.simplify(v.astype(np.float32), t.astype(np.int32), target_count=4200, agg=2); print('减面', len(lv), len(lt))
    from scipy.spatial import cKDTree as KD
    n = np.zeros_like(v); m = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); [np.add.at(n, t[:, k], m) for k in range(3)]; n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12; ln = n[KD(v).query(lv)[1]]
    P, X, N = bodyat(REST); V, T, Nn, S = [], [], [], []
    for s, sg in (('L', 1), ('R', -1)):
        a = P[NAMEI['foot' + s]]; tw = np.radians(6 * sg); M = np.array([[np.cos(tw), 0, np.sin(tw)], [0, 1, 0], [-np.sin(tw), 0, np.cos(tw)]]); p = (lv * [sg, 1, 1]) @ M.T + [a[0], 0, a[2]]; T.append((lt if sg > 0 else lt[:, ::-1]) + len(lv) * len(V)); V.append(p); Nn.append((ln * [sg, 1, 1]) @ M.T); S.append(np.tile([sg], len(lv)))
    v = np.vstack(V); loc = np.vstack([lv, lv]); sg = np.concatenate(S); w = np.zeros((len(v), len(NAMES)))
    for s, g in (('L', 1), ('R', -1)):
        k = sg == g; c = np.clip((loc[:, 1] - .055) / .075, 0, 1); c = c * c * (3 - 2 * c); to = np.clip((loc[:, 2] - .095) / .05, 0, 1); to = to * to * (3 - 2 * to) * (1 - c); w[k, NAMEI['calf' + s]] = c[k]; w[k, NAMEI['toe' + s]] = to[k]; w[k, NAMEI['foot' + s]] = (1 - c - to)[k]
    np.savez(W + 'boots.npz', v=v, f=np.vstack(T), n=np.vstack(Nn), w=w, loc=loc); print(v.min(0), v.max(0))
