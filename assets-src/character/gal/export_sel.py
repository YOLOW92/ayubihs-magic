"""把头组接好身体的 Selunae 头（/content/gal/sel 的 fit.npz sel.npz skin_c.png eye_c.png，只读）拆成导出认得的小件：hd_*.npz + 贴图，写到 参数 1 的目录。由 export.sh 在存着这些数据的机器上跑。
脸型、五官、发型一个点都不挪；去掉的只有鼻环、原来的衣服和眼睛（换成自己画的虹膜）。坐标是立裁姿势、含鞋底，和衣服件一样。"""
import sys, os, numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, distance_transform_edt, binary_erosion; from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components; from scipy.spatial import cKDTree; from numba import njit
HAIR = 22000     # 头发留多少三角
O = '/content/gal/sel/'; D = sys.argv[1]; os.makedirs(D, exist_ok=True); Image.MAX_IMAGE_PIXELS = None
z = np.load(O + 'fit.npz', allow_pickle=True); d = np.load(O + 'sel.npz', allow_pickle=True); V, W, drop = z['v_rest'].astype(float), z['w'], z['drop']; f, fl, fm = d['f'], d['fl'], d['fm']; mat = [str(m).split(' 1.3')[0] for m in d['mats']]; UV = d['uv_UVMap'].astype(float); mn = [str(x) for x in z['mn']]; MD = z['md_rest']
def mix(**k):
    o = np.zeros_like(V)
    for n, a in k.items():
        for q in ([n] if n in mn else [n + 'Left', n + 'Right']): o += MD[mn.index(q)] * a
    return o
blink, smile = mix(eyeBlink=1.), mix(mouthSmile=.55, cheekSquint=.35, eyeSquint=.25); angry, open_ = mix(browDown=.75, noseSneer=.45, eyeSquint=.5, mouthPress=.4), mix(jawOpen=.52, mouthUpperUp=.15, eyeSquint=.35)
print('位移最大 毫米', [round(1000 * float(np.abs(q).max()), 1) for q in (blink, smile, angry, open_)])
def part(*names): k = np.isin(fm, [mat.index(n) for n in names]) & ~drop[f].any(1); return f[k], UV[fl[k]]
def put(name, F, uvc, v=V, w=W, morph=True, **k):
    u, i = np.unique(F, return_inverse=True); i = i.reshape(-1, 3); m = dict(blink=blink[u], smile=smile[u], angry=angry[u], open=open_[u]) if morph else {}; np.savez(D + f'hd_{name}.npz', v_rest=v[u], f=i, vt=np.asarray(uvc, float).reshape(-1, 2), ft=np.arange(len(i) * 3).reshape(-1, 3), w=w[u].astype('f4'), **m, **k); print(name, '三角', len(i), '点', len(u))
def cards(img, box, size, gain, out, col=None):
    """发丝图的一块 → 覆盖率（面积平均，细丝不丢）；col 给了就是单色带透明，不给就是头发用的 明暗/随机/深度/覆盖"""
    H, Wd = img.shape; x0, x1 = int(box[0] * Wd), int(box[1] * Wd); a = img[:, x0:x1]
    lum = np.asarray(Image.fromarray(a).resize(size, Image.BOX), float); cov = np.asarray(Image.fromarray(np.clip((a - .20) / .114 if not gain else (a - .03) / .22, 0, 1).astype('f4')).resize(size, Image.BOX), float); sig = 9 * size[0] / 1024; al = np.clip(cov * gain, 0, 1) if gain else np.clip(gaussian_filter(cov, (sig * 1.0, sig * .45)) * .55 + cov * 1.15 - .10, 0, 1); br = lum / np.maximum(cov, .05)
    if col is not None: q = np.concatenate([np.tile(np.array(col, float), (*al.shape, 1)), al[..., None]], 2)
    else: k = al > .3; br = lum / np.maximum(gaussian_filter(lum, (0, sig * .8)), .02); br = gaussian_filter(br, (3, .6)); m, s = np.median(br[k]), br[k].std(); r = np.where(k, np.clip(.52 + (br - m) / s * .26, .05, 1.), .5); q = np.stack([r, np.clip(.5 + (r - .5) * .6, 0, 1), np.clip(.55 + .45 * al, 0, 1), al], 2)
    Image.fromarray(np.uint8(q * 255 + .5)).save(D + out)
    return (al > .5).mean()
dp = np.asarray(Image.open(O + 'tex_Eye_Bros_Depth.jpg').convert('L'), np.float32) / 255
F, U = part('Head'); put('face', F, U); rgb = lambda n, k=2048: np.asarray(Image.open(O + n).convert('RGB').resize((k, k), Image.BOX), np.float32) / 255; unl = lambda c: np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4); sr = lambda c: np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055); png = lambda a, n: Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255 + .5)).save(D + n)
def paint(F, U, val, sig=2., N=2048):
    """逐点的值按贴图坐标画成一张图"""
    im, cv = Image.new('L', (N, N)), Image.new('L', (N, N)); a, b = ImageDraw.Draw(im), ImageDraw.Draw(cv); [(a.polygon(p, fill=int(255 * v)), b.polygon(p, fill=255)) for p, v in zip([[(x * N, (1 - y) * N) for x, y in q] for q in U], val[F].mean(1))]; g = lambda q: gaussian_filter(np.asarray(q, np.float32) / 255, sig); return (g(im) / np.maximum(g(cv), .02))[..., None]
# 皮肤：离线那份材质带次表面散射，看着比底色亮，这里照同机位的高模补回来；嘴唇和烟熏妆不补，只照原材质加一成饱和
TINT, LIPT = np.array([1.22, 1.18, 1.18]), np.array([1.17, .80, .85]); lip = paint(F, U, d['col_Lips|POINT'][:, 0]); im = unl(rgb('skin_c.png')); lu = im.mean(2, keepdims=True); k = np.clip((lu - .06) / .20, 0, 1); png(sr(im * ((1 + (TINT - 1) * k) * (1 - lip) + LIPT * lip)), 'hd_skin.png')
# 粗糙照原材质：图 ×1.2，嘴唇再 ×.25（湿润）；毛孔：很细的一层凹凸和粗糙变化
g = np.random.RandomState(3); band = lambda a: (lambda q: q / q.std())(gaussian_filter(g.normal(size=(2048, 2048)), a)); po = band(1.3) * .6 + band(2.6) * .4
ro = np.asarray(Image.open(O + 'tex_Girl_Roughness.jpg').convert('L'), np.float32)[..., None] / 255; ro = np.where(ro < .1, .48, ro) * 1.2; ro = ro + po[..., None] * .035 * (1 - lip); ro = ro * (1 - lip * .60); png(np.clip(ro, .15, .9)[..., 0], 'hd_skin_r.png')
nm = rgb('tex_Girl_Normal') * 2 - 1; ks = rgb('tex_Girl_Normal_Strength')[..., :1]; gy, gx = np.gradient(po); xy = nm[..., :2] * np.clip(ks / max(np.median(ks[ks > .02]), .05), .3, 1.4) + np.stack([-gx, gy], 2) * .10 * (1 - lip); png(np.concatenate([xy, np.sqrt(np.clip(1 - (xy ** 2).sum(2, keepdims=True), .05, 1))], 2) * .5 + .5, 'hd_skin_n.png'); print('唇', lip.mean(), '粗糙', np.median(ro), '法线强度', np.percentile(ks, [5, 50, 95]))
F, U = part('Mouth'); put('mouth', F, U); m = rgb('tex_Mouth_Colour.jpg'); m = m[tuple(distance_transform_edt(binary_erosion(m.max(2) > .13, iterations=5) == 0, return_indices=True)[1])]; Image.fromarray(np.uint8(m * 255)).resize((512, 512), Image.BOX).save(D + 'hd_mouth.png')      # 每颗牙的边往外垫，牙缝不再是黑线
for n, m, box, col, gain in (('lash', 'Eye Lashes', (0, .25), (.16, .10, .11), 1.6), ('brow', 'Eye Bros', (.78, .96), (.27, .225, .22), .78)):
    F, U = part(m); u = U.copy(); u[..., 0] = np.clip((u[..., 0] - box[0]) / (box[1] - box[0]), 0, 1); u[..., 1] = np.clip(u[..., 1], .002, .998); put(n, F, u); print('  盖住', cards(dp, box, (512, 512), gain, f'hd_{n}.png', col).round(3))
# 眼球：前面 115 度的球冠，等角投影贴自己画的虹膜；中心、半径用头组拟合的
E, R = z['eye_rest'], float(z['eye_r'][0]); n, m, TH = 28, 13, 2.0; th = TH * (np.arange(m + 1) / m) ** 1.15; ph = 2 * np.pi * np.arange(n) / n; P = np.array([(np.sin(t) * np.cos(p), np.sin(t) * np.sin(p), np.cos(t)) for t in th for p in ph]); uv = np.array([(np.cos(p) * t / TH * .5 + .5, np.sin(p) * t / TH * .5 + .5) for t in th for p in ph]); q = np.array([(i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n) for i in range(m) for j in range(n)]); t3 = np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); t3 = t3[(t3[:, 0] >= n) | (t3[:, 1] >= n)]; hw = np.zeros((len(P) * 2, W.shape[1])); names = [str(x) for x in np.load('/content/gal/sel/cloth/body.npz', allow_pickle=True)['names']]; hw[:, names.index('head')] = 1
bulge = 1 + .035 * np.clip((.45 - np.repeat(th, n)) / .45, 0, 1) ** .7; pe = np.vstack([P * R * bulge[:, None] + c for c in E]); fe = np.vstack([t3, t3 + len(P)]); np.savez(D + 'hd_eye.npz', v_rest=pe, f=fe, vt=np.vstack([uv, uv])[fe].reshape(-1, 2), ft=np.arange(len(fe) * 3).reshape(-1, 3), w=hw.astype('f4'))
im = Image.open(O + 'eye_c.png').convert('RGB'); N = im.size[0]; h = N * TH / np.pi / 2; im.crop((int(N / 2 - h), int(N / 2 - h), int(N / 2 + h), int(N / 2 + h))).resize((512, 512), Image.BOX).save(D + 'hd_eye.png')
for n, m in (('collar', 'Collar Leather'), ('chain', 'Metal White Shiny'), ('stud', 'Metal Black'), ('ear', 'Silver'), ('gem', 'Gem')): F, U = part(m); put(n, F, U, morph=False)
# 头发：一片一个岛
F, U = part('Hair'); u, i = np.unique(F, return_inverse=True); i = i.reshape(-1, 3); uv = np.zeros((len(u), 2)); uv[i.ravel()] = U.reshape(-1, 2); print('发片贴图坐标有接缝的点', int((np.abs(uv[i] - U).max(2) > 1e-4).sum())); cc = connected_components(coo_matrix((np.ones(2 * len(i)), (np.r_[i[:, 0], i[:, 0]], np.r_[i[:, 1], i[:, 2]])), shape=(len(u),) * 2), directed=False)[1]; nl = np.zeros((len(u), 3)); c = d['nl'][fl[(fm == mat.index('Hair')) & ~drop[f].any(1)]].reshape(-1, 3); [np.add.at(nl[:, k], i.ravel(), c[:, k]) for k in range(3)]; nl /= np.linalg.norm(nl, axis=1, keepdims=True) + 1e-9
y = V[u][:, 1]; print('贴图竖向和高度的相关', np.corrcoef(uv[:, 1], y)[0, 1].round(3)); uv[:, 0] = np.clip((uv[:, 0] - .25) * 2, 0, 1); X = V[u]; print('头发盖住', cards(dp, (.25, .75), (1024, 1024), 0, 'hd_hair.png').round(3))
# 原来的发片只有三万一千多三角，近四成压在里层、从哪个方向都看不见。一个点不挪，只丢看不见的：八十多个方向各照一遍，按看得见的像素多少排队
@njit
def ras(P, T, uv, al, ids, zb, ib):
    H, W = zb.shape; Ha, Wa = al.shape
    for t in range(len(T)):
        a, b, c = P[T[t, 0]], P[T[t, 1]], P[T[t, 2]]; den = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(den) < 1e-9: continue
        for y in range(max(0, int(min(a[1], b[1], c[1]))), min(H, int(max(a[1], b[1], c[1])) + 2)):
            for x in range(max(0, int(min(a[0], b[0], c[0]))), min(W, int(max(a[0], b[0], c[0])) + 2)):
                px, py = x + .5, y + .5; v = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / den; w = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / den; q = 1 - v - w
                if q < 0 or v < 0 or w < 0: continue
                if ids[t] >= 0 and al[min(Ha - 1, max(0, int((1 - q * uv[t, 0, 1] - v * uv[t, 1, 1] - w * uv[t, 2, 1]) * Ha))), min(Wa - 1, max(0, int((q * uv[t, 0, 0] + v * uv[t, 1, 0] + w * uv[t, 2, 0]) * Wa)))] < .35: continue
                z = q * a[2] + v * b[2] + w * c[2]
                if z > zb[y, x]: zb[y, x] = z; ib[y, x] = ids[t]
al = np.asarray(Image.open(D + 'hd_hair.png'), np.float32)[..., 3] / 255; HF, HU = part('Head'); hs = np.zeros(len(HF)); N = 760; lo, hi = X.min(0), X.max(0); S = N / np.linalg.norm(hi - lo) * 1.02; see = np.zeros(len(i))
for el, na in ((-22, 14), (0, 26), (18, 20), (38, 14), (62, 8), (88, 1)):
    for az in np.radians(np.arange(na) * 360 / na + el):
        e = np.radians(el); D_ = np.array([np.cos(e) * np.sin(az), np.sin(e), np.cos(e) * np.cos(az)]); r = np.cross([0, 1, 0], D_); r /= np.linalg.norm(r); M = np.stack([r, np.cross(D_, r), D_]); p2 = lambda q: (q - (lo + hi) / 2) @ M.T * S + [N / 2, N / 2, 0]; zb, ib = np.full((N, N), -1e9), np.full((N, N), -1); ras(p2(V), HF, np.zeros((len(HF), 3, 2)), al, -2 - np.arange(len(HF)), zb, ib); ras(p2(X), i, uv[i], al, np.arange(len(i)), zb, ib); see += np.bincount(ib[ib >= 0], minlength=len(i)); hs += np.bincount(-2 - ib[ib < -1], minlength=len(HF))
# 头发盖着的头皮涂成发根的颜色，发缝里透出来的不是肉色：按周围一厘米里露出来几成算，脸、耳朵、脖子不碰
ar = np.linalg.norm(np.cross(V[HF[:, 1]] - V[HF[:, 0]], V[HF[:, 2]] - V[HF[:, 0]]), axis=1) * S * S / 2; hc = V[HF].mean(1); sv = np.zeros(len(V)); T_ = cKDTree(hc); q = np.unique(HF); d_, j = T_.query(V[q], k=40); w = np.exp(-(d_ / .007) ** 2); sv[q] = (w * hs[j]).sum(1) / (w * ar[j]).sum(1); t = np.clip((3.2 - sv) / 1.6, 0, 1); x, y_, z_ = V.T; t = t * np.clip((y_ - 1.585 + np.clip(.055 - z_, 0, .06) * 1.6) / .012, 0, 1) * ~((np.abs(x) > .058) & (y_ < 1.575) & (z_ > -.03)); sc = np.clip(paint(HF, HU, t, 7.), 0, 1); hk = np.asarray(Image.open(D + 'hd_skin.png'), np.float32) / 255; png(hk * (1 - sc) + sr(np.array([.33, .125, .16])) * sc, 'hd_skin.png'); print('头皮涂色', sc.mean().round(3), '露出的倍数', np.percentile(sv[q], [5, 25, 50, 75, 95]).round(1))
nb = np.zeros(len(u)); [np.maximum.at(nb, i[:, k], see) for k in range(3)]; rank = np.maximum(see, .15 * nb[i].max(1)); k = np.argsort(-rank)[:HAIR]; print('发片三角', len(i), '从来看不见的', int((see == 0).sum()), '留', len(k), '丢掉的占看得见的 %.4f' % (1 - see[k].sum() / see.sum())); g = i[np.sort(k)]; q, g = np.unique(g, return_inverse=True); g = g.reshape(-1, 3); c = cc[q]
top, bot = np.full(cc.max() + 1, -9.), np.full(cc.max() + 1, 9.); np.maximum.at(top, cc, uv[:, 1]); np.minimum.at(bot, cc, uv[:, 1]); np.savez(D + 'hd_hair.npz', v=X[q], f=g, uv=uv[q], len=(top[c] - uv[q, 1]) / np.maximum(top[c] - bot[c], 1e-6), isl=c.astype(float), n=nl[q])
t = np.load(O + 'tone.npz'); np.savez(D + 'hd_meta.npz', eye=E, tone=(t['face'] * .55 + t['neck'] * .45) * TINT * [1.08, 1.13, 1.15], bottom=V[np.unique(f[fm == 0])][:, 1].min()); print('眼球', E.round(4), '肤色', t['face'], t['neck'])
