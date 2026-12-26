"""把头组接好身体的 Selunae 头（/content/gal/sel 的 fit.npz sel.npz skin_c.png eye_c.png，只读）拆成导出认得的小件：hd_*.npz + 贴图，写到 参数 1 的目录。由 export.sh 在存着这些数据的机器上跑。
脸型、五官、发型一个点都不挪；去掉的只有鼻环、原来的衣服和眼睛（换成自己画的虹膜）。坐标是立裁姿势、含鞋底，和衣服件一样。"""
import sys, os, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter; from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
ROW = .0215      # 头发每隔多少米留一行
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
    H, Wd = img.shape; x0, x1 = int(box[0] * Wd), int(box[1] * Wd); a = img[:, x0:x1]; a = a[:, :a.shape[1] // size[0] * size[0]] if a.shape[1] >= size[0] else a
    lum = np.asarray(Image.fromarray(a).resize(size, Image.BOX), float); cov = np.asarray(Image.fromarray(np.clip((a - .03) / .22, 0, 1).astype('f4')).resize(size, Image.BOX), float); sig = 9 * size[0] / 1024; al = np.clip(cov * gain, 0, 1) if gain else np.clip(gaussian_filter(cov, (sig * 1.5, sig)) * 3.2 + cov * .9 - .32, 0, 1); br = lum / np.maximum(cov, .05)
    if col is not None: q = np.concatenate([np.tile(np.array(col, float), (*al.shape, 1)), al[..., None]], 2)
    else: k = al > .3; br = lum / np.maximum(gaussian_filter(lum, (0, sig * .8)), .02); br = gaussian_filter(br, (3, .6)); m, s = np.median(br[k]), br[k].std(); r = np.where(k, np.clip(.52 + (br - m) / s * .26, .05, 1.), .5); q = np.stack([r, np.clip(.5 + (r - .5) * .6, 0, 1), np.clip(.55 + .45 * al, 0, 1), al], 2)
    Image.fromarray(np.uint8(q * 255 + .5)).save(D + out)
    return (al > .5).mean()
dp = np.asarray(Image.open(O + 'tex_Eye_Bros_Depth.jpg').convert('L'), np.float32) / 255
F, U = part('Head'); put('face', F, U); TINT = np.array([1.36, 1.43, 1.46]); im = np.asarray(Image.open(O + 'skin_c.png').convert('RGB'), np.float32) / 255; im = np.where(im < .04045, im / 12.92, ((im + .055) / 1.055) ** 2.4); lu = im.mean(2, keepdims=True); im = np.clip(im * (1 + (TINT - 1) * np.clip(lu / .25, 0, 1)), 0, 1); im = np.where(im < .0031308, im * 12.92, 1.055 * im ** (1 / 2.4) - .055); Image.fromarray(np.uint8(im * 255 + .5)).save(D + 'hd_skin.png'); Image.open(O + 'tex_Girl_Roughness.jpg').convert('L').save(D + 'hd_skin_r.png'); Image.open(O + 'tex_Girl_Normal').convert('RGB').resize((2048, 2048), Image.BOX).save(D + 'hd_skin_n.png')
F, U = part('Mouth'); put('mouth', F, U); Image.open(O + 'tex_Mouth_Colour.jpg').convert('RGB').resize((512, 512), Image.BOX).save(D + 'hd_mouth.png')
for n, m, box, col, gain in (('lash', 'Eye Lashes', (0, .25), (.16, .10, .11), 2.4), ('brow', 'Eye Bros', (.78, .96), (.46, .32, .33), 2.0)):
    F, U = part(m); u = U.copy(); u[..., 0] = np.clip((u[..., 0] - box[0]) / (box[1] - box[0]), 0, 1); u[..., 1] = np.clip(u[..., 1], .002, .998); put(n, F, u); print('  盖住', cards(dp, box, (256, 256), gain, f'hd_{n}.png', col).round(3))
# 眼球：前面 115 度的球冠，等角投影贴自己画的虹膜；中心、半径用头组拟合的
E, R = z['eye_rest'], float(z['eye_r'][0]); n, m, TH = 28, 13, 2.0; th = TH * (np.arange(m + 1) / m) ** 1.15; ph = 2 * np.pi * np.arange(n) / n; P = np.array([(np.sin(t) * np.cos(p), np.sin(t) * np.sin(p), np.cos(t)) for t in th for p in ph]); uv = np.array([(np.cos(p) * t / TH * .5 + .5, np.sin(p) * t / TH * .5 + .5) for t in th for p in ph]); q = np.array([(i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n) for i in range(m) for j in range(n)]); t3 = np.vstack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); t3 = t3[(t3[:, 0] >= n) | (t3[:, 1] >= n)]; hw = np.zeros((len(P) * 2, W.shape[1])); names = [str(x) for x in np.load('/content/gal/sel/cloth/body.npz', allow_pickle=True)['names']]; hw[:, names.index('head')] = 1
bulge = 1 + .035 * np.clip((.56 - np.repeat(th, n)) / .56, 0, 1) ** .7; pe = np.vstack([P * R * bulge[:, None] + c for c in E]); fe = np.vstack([t3, t3 + len(P)]); np.savez(D + 'hd_eye.npz', v_rest=pe, f=fe, vt=np.vstack([uv, uv])[fe].reshape(-1, 2), ft=np.arange(len(fe) * 3).reshape(-1, 3), w=hw.astype('f4'))
im = Image.open(O + 'eye_c.png').convert('RGB'); N = im.size[0]; h = N * TH / np.pi / 2; im.crop((int(N / 2 - h), int(N / 2 - h), int(N / 2 + h), int(N / 2 + h))).resize((512, 512), Image.BOX).save(D + 'hd_eye.png')
for n, m in (('collar', 'Collar Leather'), ('chain', 'Metal White Shiny'), ('stud', 'Metal Black'), ('ear', 'Silver'), ('gem', 'Gem')): F, U = part(m); put(n, F, U, morph=False)
# 头发：一片一个岛
F, U = part('Hair'); u, i = np.unique(F, return_inverse=True); i = i.reshape(-1, 3); uv = np.zeros((len(u), 2)); uv[i.ravel()] = U.reshape(-1, 2); print('发片贴图坐标有接缝的点', int((np.abs(uv[i] - U).max(2) > 1e-4).sum())); cc = connected_components(coo_matrix((np.ones(2 * len(i)), (np.r_[i[:, 0], i[:, 0]], np.r_[i[:, 1], i[:, 2]])), shape=(len(u),) * 2), directed=False)[1]; nl = np.zeros((len(u), 3)); c = d['nl'][fl[(fm == mat.index('Hair')) & ~drop[f].any(1)]].reshape(-1, 3); [np.add.at(nl[:, k], i.ravel(), c[:, k]) for k in range(3)]; nl /= np.linalg.norm(nl, axis=1, keepdims=True) + 1e-9
y = V[u][:, 1]; print('贴图竖向和高度的相关', np.corrcoef(uv[:, 1], y)[0, 1].round(3)); uv[:, 0] = np.clip((uv[:, 0] - .25) * 2, 0, 1); X = V[u]; out = [[] for _ in range(6)]; o = 0
# 每片都是三列的长条：左右两条边各按贴图竖向取点，重排成两列，行数按长短给。形状沿着原来的边走，不动发型
for c in np.unique(cc[i[:, 0]]):
    m = np.where(cc == c)[0]; a, b = uv[m, 0].min(), uv[m, 0].max(); e = []
    for lo in (1, 0):
        q = m[(uv[m, 0] < a + (b - a) * .3) if lo else (uv[m, 0] > b - (b - a) * .3)]; q = q[np.argsort(-uv[q, 1])]; e.append(q)
    if min(len(e[0]), len(e[1])) < 2: continue
    v0, v1 = min(uv[e[0][0], 1], uv[e[1][0], 1]), max(uv[e[0][-1], 1], uv[e[1][-1], 1]); L = np.linalg.norm(np.diff(X[e[0]], axis=0), axis=1).sum(); K = int(np.clip(round(L / ROW) + 1, 3, 14)); lv = np.linspace(v0, v1, K); g = lambda q, A: np.stack([np.interp(-lv, -uv[q, 1], A[q, k]) for k in range(A.shape[1])], 1); P = np.stack([g(e[0], X), g(e[1], X)], 1); mid = m[np.abs(uv[m, 0] - (a + b) / 2) < (b - a) * .2]
    if len(mid) > 1: mid = mid[np.argsort(-uv[mid, 1])]; P = P + ((g(mid, X) - P.mean(1)) * .5)[:, None]      # 中间那列的拱起分一半给两边，蓬松度不塌
    N_ = np.stack([g(e[0], nl), g(e[1], nl)], 1); out[0].append(P.reshape(-1, 3)); out[1].append(np.array([t for r in range(K - 1) for t in ((2 * r, 2 * r + 1, 2 * r + 2), (2 * r + 1, 2 * r + 3, 2 * r + 2))]) + o); out[2].append(np.stack([np.tile([a, b], K), np.repeat(lv, 2)], 1)); out[3].append(np.repeat((v0 - lv) / max(v0 - v1, 1e-6), 2)); out[4].append(np.full(2 * K, float(c))); out[5].append(N_.reshape(-1, 3)); o += 2 * K
np.savez(D + 'hd_hair.npz', **{k: np.concatenate(a) for k, a in zip(('v', 'f', 'uv', 'len', 'isl', 'n'), out)}); print('发片', len(out[0]), '三角', sum(map(len, out[1])), '头发盖住', cards(dp, (.25, .75), (1024, 1024), 0, 'hd_hair.png').round(3))
t = np.load(O + 'tone.npz'); np.savez(D + 'hd_meta.npz', eye=E, tone=(t['face'] * .55 + t['neck'] * .45) * TINT * [1.08, 1.13, 1.15], bottom=V[np.unique(f[fm == 0])][:, 1].min()); print('眼球', E.round(4), '肤色', t['face'], t['neck'])
