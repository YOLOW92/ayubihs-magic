"""约定点铜像「電車を聴く鹿」的鹿：自己写的有向距离场（骨架加肌肉块），等值面取网格再减面。脚底 y=0，身体朝 +Z，头转向 -X 一侧。
原创造型，不参照任何现有雕像。parts() 返回 {'hind','fore','head','antl','antr'}，每个是一组 kit.Face。"""
import math
import numpy as np
from kit import Face, mk, newell, unit, PANEL, sd, tube, rot
SC = .93; YAW, PITCH = -44, 9
R_ = rot('y', YAW) @ rot('x', PITCH) @ rot('z', 6); H0 = np.array([-.035, 1.385, .60])
hd = lambda *p: H0 + R_ @ np.array(p, float)
def lerp(a, b, t): return a + (b - a) * t
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def cone(P, a, b, r0, r1):
    a, b = np.array(a, np.float32), np.array(b, np.float32); d = b - a; t = np.clip(((P - a) @ d) / (d @ d), 0, 1); return np.linalg.norm(P - a - t[..., None] * d, axis=-1) - (r0 + (r1 - r0) * t)
def ell(P, c, r, R=None):
    q = P - np.array(c, np.float32); q = q @ np.asarray(R, np.float32) if R is not None else q; r = np.array(r, np.float32); k0 = np.linalg.norm(q / r, axis=-1); k1 = np.linalg.norm(q / (r * r), axis=-1); return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
def frame(a, f): a = unit(a); f = unit(np.asarray(f, float) - a * (a @ f)); return np.stack([np.cross(a, f), a, f], 1)  # 列：宽、长、朝向
def legs(P):
    """四条腿：前直后弯，站得有松有紧"""
    D = None
    for s, dz, lean in ((1, .055, .0), (-1, -.035, .0)):
        x = s * .098; L = [((x, .84, .37), (s * .108, .64, .25 + dz * .3), .088, .060), ((s * .108, .64, .25 + dz * .3), (x, .375, .335 + dz), .052, .033), ((x, .375, .335 + dz), (x, .125, .330 + dz * 1.15), .0265, .0205), ((x, .125, .330 + dz * 1.15), (x, .052, .372 + dz * 1.2), .0235, .024)]
        d = cone(P, *L[0]); d = smin(d, cone(P, *L[1]), .04); d = smin(d, ell(P, (x, .372, .338 + dz), (.0305, .050, .034)), .035); d = smin(d, cone(P, *L[2]), .02); d = smin(d, ell(P, (x, .128, .324 + dz * 1.15), (.0225, .034, .0265)), .025); d = smin(d, cone(P, *L[3]), .015); d = smin(d, hoof(P, x, .385 + dz * 1.2), .012); d = smin(d, ell(P, (s * .125, .72, .27), (.045, .11, .085)), .04); D = d if D is None else np.minimum(D, d)
    for s, dz in ((1, -.10), (-1, .05)):
        x = s * .098; h = (x, .45, -.605 + dz * .9); f = (x, .125, -.545 + dz)
        d = smin(cone(P, (s * .085, .87, -.43), (s * .108, .695, -.36 + dz * .3), .135, .088), cone(P, (s * .100, .76, -.20), (s * .108, .66, -.37 + dz * .3), .050, .062), .08); d = smin(d, cone(P, (s * .108, .675, -.37 + dz * .3), h, .078, .030), .06); d = smin(d, cone(P, (s * .10, .76, -.53), (x, .50, -.622 + dz * .9), .060, .017), .075); d = smin(d, ell(P, (h[0], .458, h[2] - .010), (.0265, .055, .036)), .035); d = smin(d, cone(P, h, f, .029, .0215), .018); d = smin(d, ell(P, (x, .128, f[2] - .003), (.0225, .034, .0265)), .025); d = smin(d, cone(P, f, (x, .052, f[2] + .042), .0245, .025), .015); d = smin(d, hoof(P, x, f[2] + .056), .012); D = np.minimum(D, d)
    return D
def hoof(P, x, z):
    """两瓣蹄，前尖后圆，平底"""
    a = None
    for s in (-1, 1): d = smin(cone(P, (x + s * .0125, .046, z - .020), (x + s * .0145, .016, z + .036), .0180, .0095), cone(P, (x + s * .0125, .012, z - .022), (x + s * .0145, .008, z + .030), .0165, .0120), .012); a = d if a is None else np.minimum(a, d)
    return smax(a, -P[..., 1], .003)
def torso(P):
    d = ell(P, (0, .845, .32), (.150, .235, .25)); d = smin(d, ell(P, (0, .835, .02), (.158, .195, .36)), .09); d = smin(d, ell(P, (0, .885, -.30), (.128, .150, .27)), .09); d = smin(d, ell(P, (0, .905, -.47), (.138, .155, .185)), .08)
    d = smin(d, cone(P, (0, 1.025, .30), (0, .99, -.42), .052, .055), .07)  # 脊背，鬐甲略高
    for s in (1, -1): d = smin(d, ell(P, (s * .112, .90, .30), (.052, .17, .115), rot('x', 14)), .04); d = smin(d, ell(P, (s * .105, .885, -.42), (.075, .16, .155)), .05)
    d = smin(d, ell(P, (0, .77, .50), (.072, .125, .075)), .06)            # 胸口
    n = cone(P, (0, .93, .40), tuple(lerp(np.array([0, .93, .40]), H0, .55)), .150, .098); n = smin(n, cone(P, tuple(lerp(np.array([0, .93, .40]), H0, .55)), tuple(H0 + (0, -.03, -.01)), .098, .066), .05); n = smin(n, cone(P, (0, .82, .50), tuple(H0 + np.array([-.01, -.10, .035])), .085, .040), .05)  # 颈，喉下一把长毛
    n = smin(n, cone(P, (0, 1.05, .30), tuple(H0 + np.array([.01, .0, -.05])), .045, .032), .06); d = smin(d, n, .06)
    d = smin(d, cone(P, (0, .985, -.60), (.004, .865, -.672), .040, .020), .03); return smin(d, ell(P, (.005, .845, -.676), (.017, .036, .013)), .02)
def head(P, fine=True):
    q = (P - np.float32(H0)) @ np.float32(R_); d = ell(q, (0, .008, .0), (.060, .064, .085)); d = smin(d, ell(q, (0, .018, .066), (.0625, .040, .052)), .03); d = smin(d, cone(q, (0, -.012, .07), (0, -.043, .225), .049, .0315), .03); d = smin(d, cone(q, (0, .020, .09), (0, -.014, .245), .024, .019), .02); d = smin(d, cone(q, (0, -.060, .02), (0, -.079, .215), .034, .018), .025)
    d = smin(d, ell(q, (0, -.050, .243), (.0370, .0345, .046)), .02); d = smin(d, ell(q, (0, -.037, .277), (.0245, .0190, .014)), .016)
    for s in (1, -1): d = smin(d, ell(q, (s * .030, -.040, .035), (.030, .046, .056)), .02); d = smin(d, cone(q, (s * .034, .062, -.006), (s * .040, .098, -.016), .020, .0185), .012)
    if fine:
        for s in (1, -1):
            d = smax(d, -ell(q, (s * .069, .006, .080), (.016, .0125, .027)), .010); d = np.minimum(d, ell(q, (s * .0530, .0075, .080), (.0125, .0125, .0170))); d = smin(d, cone(q, (s * .0585, .0245, .055), (s * .050, .0215, .108), .0065, .0045), .012); d = smin(d, cone(q, (s * .0600, -.0085, .062), (s * .051, -.0085, .100), .0045, .0035), .008)  # 眼窝、眼球、眉弓
            d = smax(d, -ell(q, (s * .0135, -.034, .291), (.0062, .0078, .010)), .004); d = smax(d, -cone(q, (s * .017, -.0605, .285), (s * .034, -.058, .185), .0035, .0022), .004)  # 鼻孔、嘴缝
        d = smax(d, -cone(q, (0, -.046, .297), (0, -.060, .290), .0028, .0028), .003)
    for b, a, f in (((.050, .046, -.030), (.62, .74, .10), (.45, -.2, .9)), ((-.050, .046, -.030), (-.86, .42, -.30), (-.35, .15, -.55))):  # 左耳竖着朝前，右耳转向后面
        F = frame(np.array(a, float), f); e = ell(q, np.array(b) + F[:, 1] * .088, (.036, .094, .017), F); e = smax(e, -ell(q, np.array(b) + F[:, 1] * .096 + F[:, 2] * .017, (.026, .078, .016), F), .008); e = smin(e, cone(q, b, tuple(np.array(b) + F[:, 1] * .04), .020, .021), .012); d = smin(d, e, .014)
    return d
NK = unit(lerp(np.array([0, .93, .40]), H0, 1) - np.array([0, .93, .40])); NO = float(NK @ (np.array([0, .93, .40]) + .60 * (H0 - np.array([0, .93, .40]))))
def field(P):
    P = P.astype(np.float32); d = smin(torso(P), legs(P), .075); return smin(d, head(P), .045)
CUT = dict(hind=lambda P: P[..., 2] + .097, fore=lambda P: np.maximum(-.103 - P[..., 2], P @ np.float32(NK) - NO - .003), head=lambda P: NO - .003 - P @ np.float32(NK))  # 接缝处互相压 6 毫米，看不出缝
BOX = dict(hind=((-.26, -.01, -.80), (.26, 1.12, -.08), .0085), fore=((-.24, -.01, -.12), (.24, 1.30, .62), .0085), head=((-.36, 1.02, .34), (.24, 1.64, .92), .0050))
def field2(P):
    """大块铜面上手工塑泥的起伏：几道浅刮痕，只有一两毫米"""
    d = field(P); w = np.sin(P[..., 0] * 31 + 4 * np.sin(P[..., 2] * 9)) * np.sin(P[..., 1] * 37 + 3 * np.sin(P[..., 2] * 13 + 1)) * np.sin(P[..., 2] * 29 + 2 * np.sin(P[..., 1] * 11)); return d + .0022 * w
def surface(name, tris):
    from skimage.measure import marching_cubes; from fast_simplification import simplify
    # 先每 6 格粗算一遍，只有靠近表面的小块才细算
    lo, hi, h = BOX[name]; B = 6; ax = [np.arange(np.ceil((b - a) / h / B) * B, dtype=np.float32) * np.float32(h) + np.float32(a) for a, b in zip(lo, hi)]; f = lambda P: np.maximum(field2(P), CUT[name](P)); D = np.empty([len(a) for a in ax], np.float32); M = [a.reshape(-1, B).mean(1) for a in ax]; C = f(np.stack(np.meshgrid(*M, indexing='ij'), -1).reshape(-1, 3)).reshape([len(m) for m in M]); r = h * B * .5 * 1.7321 * 1.5
    for i, j, k in np.ndindex(*C.shape):
        q = (slice(i * B, i * B + B), slice(j * B, j * B + B), slice(k * B, k * B + B))
        if abs(C[i, j, k]) > r + .01: D[q] = C[i, j, k]
        else: D[q] = 9e9
    near = np.argwhere(D > 1e9); [D.__setitem__(tuple(n.T), f(np.stack([ax[c][n[:, c]] for c in range(3)], -1))) for n in np.array_split(near, max(1, len(near) // 200000))]
    D = np.pad(D, 1, constant_values=1.); V, I, _, _ = marching_cubes(D, 0.); V = (V - 1) * h + np.array(lo); I = I[:, ::-1]
    # 切面先拿掉再减面（不然一半三角形耗在平面上），减完按边界圈补一个扇面
    flat = np.abs(CUT[name](V.astype(np.float32))) < 2e-4; I = I[~flat[I].all(1)]; u, inv = np.unique(I, return_inverse=True); V, I = V[u], inv.reshape(-1, 3); m = V.mean(0); V, I = simplify(((V - m) * 10).astype(np.float32), I.astype(np.int32), target_count=tris - 40, agg=4.); V = V.astype(float) / 10 + m
    E = np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]); have = {(a, b) for a, b in E.tolist()}; nxt = {b: a for a, b in have if (b, a) not in have}; caps = []
    while nxt:
        a = b = next(iter(nxt)); L = []
        while b in nxt: c = nxt.pop(b); L.append(b); b = c
        if len(L) > 2: k = len(V); V = np.vstack([V, V[L].mean(0)]); caps += [[k, L[q], L[(q + 1) % len(L)]] for q in range(len(L))]
    I = np.concatenate([I, np.array(caps, I.dtype).reshape(-1, 3)])
    def grad(Q, e=.004): return np.stack([field2(Q + np.eye(3)[k] * e) - field2(Q - np.eye(3)[k] * e) for k in range(3)], -1) / (2 * e)
    on = np.abs(CUT[name](V.astype(np.float32))) < h * .7; G = grad(V); G /= np.linalg.norm(G, axis=1, keepdims=True) + 1e-9; V = np.where(on[:, None], V, V - G * field2(V)[:, None]); V[:, 1] = np.maximum(V[:, 1], 0); T = V[I]; n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); l = np.linalg.norm(n, axis=1); out = []
    if np.einsum('ij,ij->', n, G[I].mean(1)) < 0: I = I[:, ::-1]; T = V[I]; n = -n
    for t, tri, nn, ln in zip(I, T, n, l):
        if ln < 1e-9: continue
        nn = nn / ln; N = np.array([G[v] for v in t]); flat = on[t].all() or (tri[:, 1] < 1e-4).all(); N = np.where((N @ nn)[:, None] < .25, nn, N) if not flat else np.repeat(nn[None], 3, 0); out.append((tri, N))
    return out
def rubbed(c):
    """够得着的地方被人摸亮：鼻梁到鼻尖、迈在前面那条小腿。0 到 1，逐顶点，边上化开"""
    q = R_.T @ (c - H0)
    if c[1] > 1.1: return float(np.clip((q[2] - .17) / .07, 0, 1)) * float(np.clip((.03 - q[1]) / .03, 0, 1)) if q[2] > .1 else 0.
    return float(np.clip(1.5 - 1.5 * math.hypot((c[1] - .30) / .20, (c[2] - .37) / .16), 0, 1)) if c[0] > .04 and c[2] > .15 else 0.
def paint(tri, N):
    """深褐的铜：积着灰和铜锈的地方发暗，摸亮的地方露出铜色"""
    A = mk(tri * SC, N); a = np.abs(N.mean(0)); u = tri[:, 2] if a[0] > a[2] else tri[:, 0]; A[:, 6] = .62 + u * .5; A[:, 7] = 1.0 - tri[:, 1] * .5
    s = np.sin(tri[:, 2] * 23 + np.sin(tri[:, 0] * 17) * 2) * np.sin(tri[:, 0] * 31 + 1) * .5 + .5; g = np.clip(.40 + .30 * s + .25 * np.clip(-N[:, 1], 0, 1), 0, .85); A[:, 9] = g * (1 - np.array([rubbed(p) for p in tri])); return Face(A, PANEL, sd(5))
def antlers():
    out = {}
    for nm, s in (('antl', 1), ('antr', -1)):
        P = lambda *L: [hd(s * x, y, z) for x, y, z in L]; from street import spl
        seg = [(P((.040, .090, -.014), (.068, .165, -.055), (.118, .270, -.100), (.150, .385, -.095), (.142, .500, -.045)), (.0185, .0165, .0145, .0115, .004), 6), (P((.050, .118, -.028), (.058, .150, .045), (.054, .215, .090)), (.0125, .0095, .0032), 5), (P((.128, .300, -.102), (.150, .345, -.040), (.140, .420, .005)), (.0120, .0090, .0032), 5), (P((.150, .390, -.094), (.182, .450, -.135), (.186, .520, -.150)), (.0100, .0078, .0030), 5)]; fs = []
        for pts, rr, n in seg:
            Q = spl(pts, 2); t = np.linspace(0, 1, len(Q)); c = tube(Q * SC, np.interp(t, np.linspace(0, 1, len(rr)), rr) * SC, n, PANEL, sd(5))
            for f in c.f: f.A[:, 6] = .4 + f.A[:, 6] * .5; f.A[:, 7] = .4 + f.A[:, 7] * .5; f.A[:, 9] = .40
            fs += c.f
        ring = tube([hd(s * .040, .094, -.015) * SC, hd(s * .0425, .101, -.018) * SC], .023 * SC, 8, PANEL, sd(5)); fs += ring.f; out[nm] = fs
    return out
def parts(tris=dict(hind=820, fore=900, head=1320)):
    S = [surface(*t) for t in tris.items()]
    return {**{k: [paint(*t) for t in s] for k, s in zip(tris, S)}, **antlers()}
