"""黑色粗跟乐福鞋定稿：细网格的有向距离场做外形，再按盒式展开烘一张贴图（折痕、缝线、皮纹、磨痕、粗糙度都在贴图里）。
low_shoes() → (渲染件 rl_upper / rl_strap / rl_sole，三件共用贴图 w_rl_shoe_c / _h / _r, 碰撞体)。左右脚同一份展开，右脚镜像。"""
import shoes as S
from summer import *
from scipy.ndimage import map_coordinates, distance_transform_edt
from numba import njit
H = .00105
gx, gy, gz = np.arange(-.058, .074, H), np.arange(-.004, .124, H), np.arange(-.074, .214, H); GX, GY, GZ = np.meshgrid(gx, gy, gz, indexing='ij')
def at(vol, p):
    """格子场在任意点上取值"""
    return map_coordinates(vol, [(p[:, 0] - gx[0]) / H, (p[:, 1] - gy[0]) / H, (p[:, 2] - gz[0]) / H], order=1, mode='nearest')
def un(f): g = np.gradient(f, H); return f / np.maximum(np.sqrt(sum(q * q for q in g)), .25)
def foot(): v = S.VX; return map_coordinates(S.FS, [(GX - S.X[0, 0, 0]) / v, (GY - S.Y[0, 0, 0]) / v, (GZ - S.Z[0, 0, 0]) / v], order=1, mode='nearest')
def redist(f, r=.012):
    """重新量一遍到表面的真实距离，掏空才掏得匀"""
    f = gaussian_filter(f, 1.2); v, t, _, _ = marching_cubes(np.pad(f, 1, constant_values=.01), 0, spacing=(H,) * 3); v = v - H + [gx[0], gy[0], gz[0]]; t = t.astype(int); k = np.abs(f) < .03; d = cKDTree(np.vstack([v, v[t].mean(1)])).query(np.stack([GX[k], GY[k], GZ[k]], 1), workers=8, distance_upper_bound=r)[0]; o = np.full(f.shape, r); o[k] = np.minimum(d, r); o = np.where(f < 0, -o, o); return np.where(np.abs(o) < .0012, np.clip(un(f), -.0012, .0012), o)
# ---------- 鞋形（尺寸按 23.75 厘米的脚写，出网格时按脚长缩） ----------
ZL, ZT = -.0560, .2040                       # 后跟、鞋尖
def width(z):
    """半宽：后跟窄、前掌最宽、鞋头收成杏仁形"""
    w = np.interp(z, *spl([(-.056, .0268), (-.035, .0284), (-.005, .0284), (.030, .0300), (.060, .0350), (.090, .0408), (.115, .0422), (.140, .0402), (.165, .0350), (.185, .0290), (.204, .0240)]).T); a = np.clip((z - ZL) / .026, 0, 1); b = np.clip((ZT - z) / .036, 0, 1); return np.maximum(w * np.sqrt(1 - (1 - a) ** 2.3) * (1 - (1 - b) ** 2.15) ** .52, 1e-4) * ((z > ZL) & (z < ZT))
_zc, _cx, _ = S.outline(.0035, toe=.014); cen = lambda z: np.interp(z, _zc, _cx) - .0050 * smooth((z - .10) / .10)      # 鞋尖略偏大脚趾那边
def outline_poly(m=0.): z = ZL + (ZT - ZL) * (1 - np.cos(np.linspace(0, np.pi, 240))) / 2; w = width(z); P = np.vstack([np.stack([cen(z) + w, z], 1), np.stack([cen(z) - w, z], 1)[-2:0:-1]]); return resample(np.vstack([P, P[:1]]), 1400)
OUTL = outline_poly(); a_, b_ = GX[:, 0], GZ[:, 0]; _q = np.stack([a_.ravel(), b_.ravel()], 1); _d = cKDTree(OUTL).query(_q)[0]; DO = np.where(inside(_q, OUTL[:-1]), -_d, _d).reshape(a_.shape)[:, None]      # 到鞋底轮廓的水平距离
HH, FORE = .047, .0110
SY = np.interp(gz, *spl([(-.10, HH), (-.03, HH), (.005, HH - .003), (.035, .035), (.070, FORE + .004), (.100, FORE), (.150, FORE), (.185, FORE + .003), (.215, FORE + .007)]).T)
TL = np.interp(gz, *spl([(-.09, .1000), (-.050, .0965), (-.015, .0835), (.020, .0755), (.045, .0785), (.070, .091), (.235, .11)]).T)      # 鞋口高
CX = cen(gz); APR = spl([(-.0275, .050), (-.0290, .090), (-.0265, .125), (-.0165, .158), (.000, .1705), (.0165, .158), (.0265, .125), (.0290, .090), (.0275, .050)]); APR = resample(APR + np.stack([cen(APR[:, 1]), 0 * APR[:, 1]], 1), 900)      # 鞋面围条缝
def shape():
    sy, c, z = SY[None, None], CX[None, None], gz; w = width(gz)[None, None] + .0002; top = np.interp(gz, *spl([(-.09, .114), (-.05, .115), (-.01, .112), (.03, .107), (.062, .096), (.10, .0755), (.135, .0555), (.165, .0432), (.185, .0365), (.204, .0310), (.225, .028)]).T)[None, None]; y0 = np.interp(gz, [.02, .12, .2], [.022, .013, .018])[None, None]; n = np.interp(gz, [.05, .12, .2], [2.35, 2.20, 2.05])[None, None]
    f = (np.abs((GX - c) / w) ** n + np.abs((GY - y0) / (top - y0)) ** n) ** (1 / n) - 1; f = un(np.minimum(f, 3)); k = smooth((GZ - .115) / .045); f = f * (1 - k) + k * S.smax(np.broadcast_to(DO, GX.shape) + .0004, (GY - top + 6. * (GX - c) ** 2) * .95, .020)      # 鞋头：四周的墙和鞋面用大圆角接起来
    ln = .30 * np.maximum(GY - .058, 0) ** 1.15 * 2.4; dz = map_coordinates(DO[:, 0], [(c + (GX - c) * (1 + .24 * smooth((GY - .050) / .045)) - gx[0]) / H, (GZ - ln - gz[0]) / H], order=1, mode='nearest') + .10 * np.maximum(GY - .055, 0); k = smooth((.045 - GZ) / .040); f = f * (1 - k) + k * np.maximum(dz, GY - top); base = redist(S.smin(f, foot() - .0030 + .06 * np.maximum(GZ - .070, 0), .008))      # 后帮往前收，抱住脚后跟
    front = .0500 - 10 * (GX - c) ** 2; rem = np.maximum(TL - GY, GZ - front); rem = np.clip(un(gaussian_filter(rem, 1.6)), -.02, .02)      # 鞋口外 < 0 的那边切掉
    da = cKDTree(APR).query(_q)[0].reshape(a_.shape)[:, None]; ins = inside(_q, np.vstack([APR, APR[:1]])[:-1]).reshape(a_.shape)[:, None]; sd = np.where(ins, -da, da); on = smooth((GY - sy - .012) / .006) * smooth((GZ - .066) / .006)
    out = base - on * (.0011 * np.exp(-((sd - .0004) / .0013) ** 2) - .0009 * np.exp(-((sd + .0022) / .0011) ** 2) + .0005 * smooth((sd + .001) / .002) * np.exp(-np.maximum(sd, 0) / .010))      # 围条压在鞋面上：一道翻起的边、里侧一道沟
    # 走路折出来的几道浅沟
    for z0, amp, k in ((.0985, .00045, 5.), (.1065, .0007, 6.), (.1150, .0006, 7.), (.1240, .0004, 6.)): out = out + amp * .8 * smooth((.0400 - np.abs(GX - c)) / .016) * np.exp(-((GZ - z0 + k * (GX - c) ** 2 - .0015 * np.sin(GX * 130 + z0 * 900)) / .0016) ** 2) * smooth((GY - sy - .006) / .008)
    shell = S.smax(out, -rem, .0012); shell = np.maximum(shell, -np.where(GZ < .066, np.maximum(base + .0026, .034 - GY), 9)); lip = np.hypot(base + .0008, rem + .0004) - .0022; shell = S.smin(shell, np.where(GZ < .066, lip, 9), .0006); shell = np.maximum(shell, sy - .004 - GY)      # 鞋口滚一圈边
    zz = GZ - .0760 - 2.2 * (GX - c) ** 2; hb = .0108 + .14 * np.clip(np.abs(GX - c) - .016, 0, .03); strap = np.maximum(np.maximum(base - .0021, -(base + .0022)), sy - .002 - GY); strap = S.smax(strap, np.abs(zz) - hb, .0010); lens = np.hypot(np.maximum(np.abs(GX - c) - .0115, 0), zz * 1.0) - .0025 + .0018 * np.clip(np.abs(GX - c) / .0115, 0, 1) ** 2; strap = S.smax(strap, -lens, .0008)
    slab = lambda m, y0, y1, r: S.smax(np.broadcast_to(DO - m, GX.shape), np.maximum(y0 - GY, GY - y1), r); zb = .006; back = GZ < zb + .010
    s1 = S.smax(np.broadcast_to(DO - .0026 + np.where(back, .0006 + .055 * np.clip(HH - .010 - GY, 0, 1), 0), GX.shape), np.maximum(.0004 - GY, GY - sy), .0012); under = np.minimum(sy - .0080, np.interp(gz, *spl([(-.08, .040), (.020, .0330), (.040, .0235), (.060, .0130), (.080, .0058), (.100, .0016), (.118, -.0010), (.21, -.004)]).T)[None, None]); s1 = S.smax(s1, -np.maximum(np.maximum(GY - under, zb + .10 * (GY - .0) - GZ), GZ - .125), .0012); s1 = s1 + .0007 * np.exp(-((GY - .0068) / .0006) ** 2) * (GZ < zb + .004); welt = slab(.0038, sy - .0032, sy + .0002, .0010); sole = np.minimum(s1, welt)
    return dict(upper=shell, strap=strap, sole=sole), base, rem, sd
def tuck(w, d, gap=.0052):
    """袜子在鞋里的部分收到鞋帮里侧，免得从鞋面戳出来"""
    base, rem = _F; g = np.gradient(base, H)
    for i in w.traj:
        M, b = bone_xf('foot' + d, i); sx = 1 if d == 'L' else -1; o = S.OR * [sx, 1, 1]; x = np.asarray(w.traj[i], float); p = (((x - b) @ M - o) * [sx, 1, 1] - [0, 0, S._A[2] + .0035 * S.KF]) / S.KF
        for _ in range(8): on = smooth((at(rem, p) + .0010) / .003) * smooth((.112 - p[:, 1]) / .010); e = np.clip(at(base, p) + gap, 0, .02) * on; q = norm(np.stack([at(a, p) for a in g], 1)); p = p - q * e[:, None] * .7
        w.traj[i] = ((p * S.KF + [0, 0, S._A[2] + .0035 * S.KF]) * [sx, 1, 1] + o) @ M.T + b
_F = None
def surf(f, n=8):
    v, t, _, _ = marching_cubes(np.pad(f, 1, constant_values=.01), 0, spacing=(H,) * 3); v = v - H + [gx[0], gy[0], gz[0]]; t = t.astype(int); A = lap(t, len(v))
    for i in range(n): v = v + (.5 if i % 2 == 0 else -.52) * (A @ v - v)
    return v, t
# ---------- 展开和烘贴图 ----------
N = 3072
def unwrap(ms, base):
    """每个三角按朝向投影到六个方向，里外、左右分开成块，按大小码进一张图。返回各件的 (vt, ft)"""
    T = []
    for n, (v, t) in ms.items():
        nn = norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])); vn = norm(np.stack([np.bincount(t.ravel(), np.repeat(nn[:, i], 3), len(v)) for i in range(3)], 1)); m = norm(vn[t].sum(1)); m = m * [1, 1, 1]; ax = np.argmax(np.abs(m) * [1.15, 1, .8], 1); sg = np.take_along_axis(m, ax[:, None], 1)[:, 0] > 0; p = v[t].mean(1); inn = (at(base, p) < -.0014) if n != 'sole' else np.zeros(len(t), bool); side = np.where(ax == 0, p[:, 0] > cen(p[:, 2]), np.where(ax == 2, p[:, 2] > .05, True)); key = ax * 8 + sg * 4 + inn * 2 + side
        for k in np.unique(key):
            j = np.where(key == k)[0]; a = k // 8; uv = v[t[j]][..., [[2, 1], [2, 0], [0, 1]][a]]; lo = uv.reshape(-1, 2).min(0); ex = uv.reshape(-1, 2).max(0) - lo; hid = (k % 4) // 2 or (a == 1 and k % 8 < 4) or (a == 0 and (k % 8 >= 4) != (k % 2 == 1)); T.append([n, j, uv - lo, ex, .30 if hid else 1., lo])
    pad = 8 / N; T.sort(key=lambda q: -(q[3][1] * q[4])); s = 1 / .40
    while True:      # 一排排码，码不下就整体缩小
        x = y = pad; row = 0; P = []
        for q in T:
            w, h = q[3] * q[4] * s
            if x + w + pad > 1: x = pad; y += row + pad; row = 0
            P.append((x, y)); x += w + pad; row = max(row, h)
        if y + row + pad <= 1 and max(q[3][0] * q[4] * s for q in T) < 1 - 2 * pad: break
        s *= .97
    print('展开 %d 块，%.3f 毫米一个像素' % (len(T), 1000 / (s * N))); out = {n: np.zeros((len(ms[n][1]), 3, 2)) for n in ms}
    for q, o in zip(T, P): out[q[0]][q[1]] = q[2] * q[4] * s + o
    return out
@njit(cache=True)
def raster(uv, pos, idn, P, I, N):
    for k in range(len(uv)):
        a, b, c = uv[k, 0] * N, uv[k, 1] * N, uv[k, 2] * N; d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(d) < 1e-9: continue
        for y in range(max(int(min(a[1], b[1], c[1]) - 1), 0), min(int(max(a[1], b[1], c[1]) + 2), N)):
            for x in range(max(int(min(a[0], b[0], c[0]) - 1), 0), min(int(max(a[0], b[0], c[0]) + 2), N)):
                px, py = x + .5, y + .5; w1 = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / d; w2 = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / d
                if w1 > -.02 and w2 > -.02 and w1 + w2 < 1.02:
                    I[y, x] = idn[k]
                    for j in range(3): P[y, x, j] = pos[k, 0, j] * (1 - w1 - w2) + pos[k, 1, j] * w1 + pos[k, 2, j] * w2
_R = np.random.RandomState(4); _V = [(lambda a: ((a - a.mean()) / a.std()).astype(np.float32))(gaussian_filter(_R.normal(size=(96,) * 3), s, mode='wrap')) for s in (1.0, 1.5)]
def nz(p, cell, w=1, st=(1, 1, 1)): return map_coordinates(_V[w], list((p / np.array(st) / (cell / 3)).T), order=1, mode='grid-wrap')
def dash(s, per=.0031, gap=.30): q = np.abs((s / per) % 1 - .5) * 2; return smooth((1 - gap - q) / .18)
def paint(p, I, base, rem, sd):
    """每个像素对应鞋上一点 p：返回颜色、高低、粗糙度"""
    n = len(p); x, y, z = p.T; c = cen(z); sy = np.interp(z, gz, SY); L1, L2, L3 = nz(p, .030, 1), nz(p + 3.1, .011, 1), nz(p + 7.7, .0035, 1); g1 = nz(p, .0016, 1); g2 = nz(p + 1.3, .0008, 0); fine = -.000045 * np.exp(-(g1 / .22) ** 2) + .000012 * g2      # 皮纹：细沟隔开的小颗粒
    up, st, so = I == 1, I == 2, I == 3; col = np.ones((n, 3)) * lin('151415'); hei = fine * 1.; ro = .43 + .030 * L1 + .035 * L2 + .02 * L3
    thread = np.array(lin('2b2a2a')); B_ = lambda q, w: np.exp(-(q / w) ** 2); inn = (at(base, p) < -.0018) & (I != 3)
    def stitch(d, s, k, w=.00042):
        nonlocal hei, col, ro
        m = B_(d, w) * dash(s) * k; hei = hei - .00022 * B_(d, .0011) * k + .00022 * m; col = col * (1 - .7 * m[:, None]) + thread * .7 * m[:, None]; ro = ro + .34 * m
    # 折痕：前掌弯折处横着的一组细皱，夹着几道深的，两头往下散开
    q = z + 5.5 * (x - c) ** 2 - .0022 * nz(p, .016, 1, (1, 1, 1)); m = np.exp(-((z - .1115) / .0135) ** 2) * (up & ~inn); w = np.sin(2 * np.pi * q / .0036 + 1.1 * L2); tp = smooth((.0300 - np.abs(x - c)) / .010) * .85 + .15; m = m * tp; fold = .62 * m * (.00007 * w * np.clip(.6 + L2 * .5, .1, 1) + .00004 * np.sin(2 * np.pi * q / .0017 + 2 * L2) - .00030 * sum(B_(q - a, .0007) for a in (.1035, .1125, .1215)) * (.55 + .45 * np.clip(L2, -1, 1))); hei = hei + fold; ro = ro + .10 * m * np.clip(.4 - w, 0, 1) * .8; col = col * (1 + .25 * (m * np.clip(w, 0, 1))[:, None])
    # 后帮和鞋口下面软塌的小皱
    m = np.exp(-((z - .015) / .022) ** 2) * smooth((y - sy - .012) / .012) * (up & ~inn); hei = hei + m * .00016 * np.sin(2 * np.pi * (y + .35 * z) / .0085 + 1.6 * L2)
    # 缝线：围条两侧、鞋口、横带两边、后跟贴皮、沿条
    ap = up & ~inn & (y > sy + .012) & (z > .068); dd = at(np.broadcast_to(sd, GX.shape), p); s = cKDTree(APR).query(np.stack([x, z], 1), workers=8)[1] / len(APR) * length(APR); stitch(dd - .0034, s, ap * 1.); hei = hei - .00028 * ap * B_(dd - .0006, .0022) * (.5 + .5 * np.sin(2 * np.pi * s / .0042)) 
    rr = at(rem, p); sf = np.where(np.abs(x - c) < .020, x, z); stitch(-rr - .0046, sf, up * ~inn * 1., .0004); stitch(-rr - .0066, sf + .0013, up * ~inn * 1., .0004)
    zz = z - .0760 - 2.2 * (x - c) ** 2; hb = .0108 + .14 * np.clip(np.abs(x - c) - .016, 0, .03); stitch(np.abs(zz) - hb + .0024, np.where(np.abs(x - c) > .024, y * 1.0, x), st * smooth((.030 - np.abs(x - c)) / .004)); bk = np.abs(x - c) + .0; k = up & ~inn & (z < -.030); stitch(z + .0180 + .16 * (y - .07), y, up * ~inn * (y > sy + .002) * 1.); hei = hei - .0003 * B_(z + .0205 + .16 * (y - .07), .0004) * (up & ~inn)
    # 磨痕和灰：鞋头、后跟、贴着沿条的一圈；细划痕顺着走
    low = np.exp(-np.maximum(y - sy, 0) / .005) * up; toe = smooth((z - .178) / .02) * up; hl = smooth((-.035 - z) / .012) * up * np.exp(-np.maximum(y - sy, 0) / .016); wr = np.clip(.55 * low + .6 * toe * np.clip(L2 * .6 + .4, 0, 1) + .6 * hl, 0, 1); sc = np.clip(nz(p, .0022, 1, (1, .28, 3.)) - 1.35, 0, 1) * (.35 + wr); col = col * (1 - (.28 * wr + .5 * sc)[:, None]) + np.array(lin('45413d')) * (.28 * wr + .5 * sc)[:, None]; ro = ro + .10 * wr + .22 * sc; hei = hei - .00006 * sc
    ro = ro - .05 * toe
    # 鞋底：橡胶大底、皮沿条
    e = np.interp(np.arange(1), [0], [0])[0]; do = map_coordinates(np.broadcast_to(DO, (len(gx), 2, len(gz))), [(x - gx[0]) / H, np.zeros(n), (z - gz[0]) / H], order=1, mode='nearest'); wl = so & (y > sy - .0034); so2 = so & ~wl
    col[so] = lin('131211'); hei = np.where(so, .00006 * nz(p, .0018, 1) + .00003 * g2, hei); ro = np.where(so, .56 + .05 * L2, ro); col[wl] = lin('1b1918'); ss = cKDTree(OUTL).query(np.stack([x, z], 1), workers=8)[1] / len(OUTL) * length(OUTL); stitch(do - .0025, ss * 1., wl * (y > sy - .0008) * 1., .00042)
    hk = so2 & (z < .02); hei = hei - .00010 * hk * B_(((y - .0068) / .0095) % 1 - .5, .05); ed = np.exp(-np.maximum(y - .0004, 0) / .0035) * so2 * (.30 + .3 * np.clip(L2 + .4 * L3, -1, 1.2)); ed = np.clip(ed + so2 * np.clip(nz(p, .0030, 1, (1, .3, 2.5)) - 1.6, 0, 1) * .4 * np.exp(-y / .02), 0, 1); col = col * (1 - .7 * ed[:, None]) + np.array(lin('5a554f')) * .7 * ed[:, None]; ro = ro + .20 * ed; hei = hei - .00012 * ed * np.clip(L3, 0, 1)
    col[inn] = np.array(lin('2b2320')) * (1 + .1 * L3[inn, None]); ro = np.where(inn, .7, ro); return col * (1 + .05 * L2[:, None]), hei, np.clip(ro, .12, .95)
def low_shoes():
    global _F; parts, base, rem, sd = shape(); _F = base, rem; ms = {n: surf(f, 24 if n == 'upper' else 10) for n, f in parts.items()}; UV = unwrap(ms, base); P = np.zeros((N, N, 3), np.float32); I = np.zeros((N, N), np.int32)
    for i, n in enumerate(ms): v, t = ms[n]; raster(UV[n], v[t], np.full(len(t), i + 1), P, I, N)
    k = I > 0; ix = distance_transform_edt(~k, return_distances=False, return_indices=True); c, h, r = paint(P[k].astype(float), I[k], base, rem, sd); C = np.zeros((N, N, 3), np.float32); Z = np.zeros((N, N), np.float32); R = np.zeros((N, N), np.float32); C[k], Z[k], R[k] = c, h, r; C, Z, R = (a[ix[0], ix[1]] for a in (C, Z, R)); save_tex('rl_shoe', C, Z); Image.fromarray((R[::-1] * 255 + .5).astype(np.uint8)).save(W + 'w_rl_shoe_r.png')
    tx = dict(uv='vt', tex=W + 'w_rl_shoe_c.png', bump=W + 'w_rl_shoe_h.png', rtex=W + 'w_rl_shoe_r.png', bumpd=BD, color=list(lin('151415')), rough=.40); M = {}
    for n in ms: m = len(UV[n]); ft = np.arange(3 * m).reshape(-1, 3); M[n] = dict(tx, spec=.5 if n != 'sole' else .35, coat=.07 if n != 'sole' else 0., coatr=.38, extra=dict(vt=UV[n].reshape(-1, 2), ft=np.vstack([ft, ft[:, ::-1]])))
    print('三角', {n: len(t) for n, (v, t) in ms.items()}); fin = lambda v: v * S.KF + [0, 0, S._A[2] + .0035 * S.KF]; return shoe_items({n: (fin(v), t) for n, (v, t) in ms.items()}, M, 'rl_')
