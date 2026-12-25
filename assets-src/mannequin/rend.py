"""快看图：embree 射线，几秒一张。rend(名字, [层], 机位列表)。层 = dict(v,t,n?,c=(r,g,b) 或逐顶点颜色,r=粗糙度,a=透明度,m=金属)"""
import numpy as np, trimesh, cv2, sys, os
from trimesh.ray.ray_pyembree import RayMeshIntersector
OUT = '/content/mqb/out/'; SUN = np.array([-.55, .62, .56]); SUN /= np.linalg.norm(SUN); KEY = np.array([.75, .45, .48]); KEY /= np.linalg.norm(KEY)
def norm(a): return a / (np.linalg.norm(a, axis=-1, keepdims=True) + 1e-12)
def sky(d): u = np.clip(d[:, 1:2], -1, 1); return np.where(u > 0, np.array([.50, .57, .68]) * (1 - .45 * u) + .10, np.array([.10, .10, .105])) + 1.6 * np.exp(-(1 - (d @ SUN)[:, None]) * 60) * np.array([1, .9, .8]) + .7 * np.exp(-(1 - (d @ KEY)[:, None]) * 25) * np.array([.8, .9, 1])
def vn(v, t):
    n = np.zeros_like(v); m = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); [np.add.at(n, t[:, k], m) for k in range(3)]; return norm(n)
def rend(name, layers, cams, size=(420, 760), cols=0, ss=1, ao=10, floor=True, clay=False, flat=False):
    layers = [l for l in layers if len(l['t'])]
    if floor: layers = layers + [dict(v=np.array([[-20, 0, -20], [20, 0, -20], [20, 0, 20], [-20, 0, 20.]]), t=np.array([[0, 2, 1], [0, 3, 2]]), c=(.16, .16, .17), r=.35)]
    V, T, N, C, M = [], [], [], [], []; k = 0
    for l in layers:
        v = np.asarray(l['v'], float); t = np.asarray(l['t']); V.append(v); T.append(t + k); k += len(v); N.append(l['n'] if l.get('n') is not None else vn(v, t)); c = np.asarray(l.get('c', (.6, .6, .6)), float); c = np.array([.58, .58, .58]) if clay and c.ndim == 1 and not l.get('a') else c
        C.append(np.broadcast_to(c, (len(v), 3))); M.append(np.tile([l.get('r', .6), l.get('a', 0), l.get('m', 0)], (len(t), 1)))
    V, T, N, C, M = map(np.vstack, (V, T, N, C, M)); R = RayMeshIntersector(trimesh.Trimesh(V, T, process=False)); rng = np.random.RandomState(1); ims = []
    for cam in cams:
        az, look, dist, *q = cam; x, z = (q + [0, 0])[:2]; el = q[2] if len(q) > 2 else 4; fov = q[3] if len(q) > 3 else 32
        W, H = size[0] * ss, size[1] * ss; a, e = np.radians(az), np.radians(el); ctr = np.array([x, look, z]); fw = -np.array([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)]); eye = ctr - fw * dist; rt = norm(np.cross(fw, [0, 1, 0])); up = np.cross(rt, fw)
        s = np.tan(np.radians(fov) / 2); yy, xx = np.mgrid[0:H, 0:W]; D = norm(fw + ((xx + .5 - W / 2) / (H / 2) * s).reshape(-1, 1) * rt - ((yy + .5 - H / 2) / (H / 2) * s).reshape(-1, 1) * up)
        col = np.zeros((len(D), 3)); th = np.ones(len(D)); O = np.tile(eye, (len(D), 1)); act = np.arange(len(D))
        for bounce in range(9):
            if not len(act): break
            loc, ri, ti = R.intersects_location(O[act], D[act], multiple_hits=False); hit = np.zeros(len(act), bool); hit[ri] = True; m = act[~hit]; col[m] += th[m, None] * (sky(D[m]) * .55); i = act[ri]
            tr = V[T[ti]]; e0, e1 = tr[:, 1] - tr[:, 0], tr[:, 2] - tr[:, 0]; w = loc - tr[:, 0]; d00, d01, d11, d20, d21 = [(p * r_).sum(1) for p, r_ in ((e0, e0), (e0, e1), (e1, e1), (w, e0), (w, e1))]; dn = d00 * d11 - d01 ** 2 + 1e-20; b1 = (d11 * d20 - d01 * d21) / dn; b2 = (d00 * d21 - d01 * d20) / dn; B = np.stack([1 - b1 - b2, b1, b2], 1)[..., None]
            g = norm(np.cross(e0, e1)); n = g if flat else norm((N[T[ti]] * B).sum(1)); back = (g * D[i]).sum(1) > 0; g[back] *= -1; n[back] *= -1; c = (C[T[ti]] * B).sum(1); mt = M[ti]
            cull = back & (mt[:, 1] == 0); mt = np.where(cull[:, None], np.array([1., 1., 0.]), mt); p = loc + g * 2e-4
            lit = np.zeros((len(i), 3))
            for L, I in ((SUN, np.array([2.3, 2.1, 1.85])), (KEY, np.array([.55, .65, .8]))):
                sh = R.intersects_any(p, np.tile(L, (len(p), 1))); nl = np.clip(n @ L, 0, 1) * ~sh; h = norm(L - D[i]); sp = np.clip((n * h).sum(1), 0, 1) ** (2 / np.maximum(mt[:, 0], .06) ** 2) * .04 * (2 / np.maximum(mt[:, 0], .06) ** 2 + 2) / 8; lit += nl[:, None] * I * (c / np.pi * (1 - mt[:, 2:3]) + sp[:, None] * np.where(mt[:, 2:3] > 0, c * 12, 1))
            amb = np.zeros(len(i))
            for _ in range(ao): r = norm(n + norm(rng.normal(size=n.shape)) * .98); amb += ~R.intersects_any(p, r) * (.35 + .65 * np.clip(r[:, 1], 0, 1))
            f = .04 + .96 * np.clip(1 + (n * D[i]).sum(1), 0, 1) ** 5 * (1 - mt[:, 0]) ** 2; rf = D[i] - 2 * (n * D[i]).sum(1, keepdims=True) * n; lit += c * (amb / max(ao, 1))[:, None] * np.array([.62, .68, .78]) * (1 - mt[:, 2:3]) + (f[:, None] * (1 - mt[:, 0:1]) * 1. + mt[:, 2:3] * c) * sky(rf) * (.3 + .7 * (amb / max(ao, 1))[:, None])
            al = np.where(cull, 0., 1 - mt[:, 1]); col[i] += (th[i] * al)[:, None] * lit; th[i] *= mt[:, 1]; go = mt[:, 1] > 0; O[i[go]] = loc[go] + D[i[go]] * 1e-4; act = i[go]
        x_ = np.clip(col * 1.15, 0, None); x_ = x_ * (2.51 * x_ + .03) / (x_ * (2.43 * x_ + .59) + .14); im = (np.clip(x_, 0, 1) ** (1 / 2.2) * 255).reshape(H, W, 3).astype(np.uint8)[..., ::-1]; ims.append(cv2.resize(im, size, interpolation=cv2.INTER_AREA) if ss > 1 else im)
    cols = cols or len(ims); pad = np.zeros_like(ims[0]); rows = [np.hstack((ims + [pad] * cols)[i:i + cols]) for i in range(0, len(ims), cols)]; cv2.imwrite(OUT + name + '.jpg', np.vstack(rows), [1, 90]); print('图', name)
