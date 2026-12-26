"""头的底色图：脸用擦干净的（纹身、雀斑、过重红晕去掉，留烟熏妆），脖子把原来的纹身按墨色深浅盖回去，下颌线往里 1.6 厘米过渡。出 skin_c.png"""
import cv2, numpy as np
O = '/content/gal/sel/'; R = '/content/real/a/selunae/'; d = np.load(O + 'sel.npz'); z = np.load(O + 'fit.npz'); N = 2048
lin = lambda c: np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4); srgb = lambda c: np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055); sm = lambda t: (lambda t: t * t * (3 - 2 * t))(np.clip(t, 0, 1))
C, K = (cv2.imread(R + n)[..., ::-1].astype(np.float32) / 255 for n in ('col.jpg', 'clean.png')); 
# 眉毛附近剩的几颗红痣也去掉：小而深的点用周围的中位数补，眉毛（细长、连成片）不动
g_ = cv2.medianBlur(np.uint8(K * 255), 25).astype(np.float32) / 255; dk = np.uint8((g_.mean(2) - K.mean(2)) > .035); n_, lb, st, ce = cv2.connectedComponentsWithStats(dk); ok = (st[:, 4] < 260) & (st[:, 4] > 3) & (np.maximum(st[:, 2], st[:, 3]) < 26) & (np.minimum(st[:, 2], st[:, 3]) > np.maximum(st[:, 2], st[:, 3]) * .45); ok[0] = False
ok &= ~((ce[:, 1] > 1390) & (ce[:, 1] < 1462) & (ce[:, 0] > 770) & (ce[:, 0] < 1280)); ok &= (ce[:, 1] > 900) & ~((np.abs(ce[:, 1] - 1510) < 60) & (np.abs(np.abs(ce[:, 0] - 1024) - 143) < 66)) & ~((np.abs(ce[:, 0] - 1024) < 60) & (ce[:, 1] > 1640) & (ce[:, 1] < 1710)); m_ = cv2.GaussianBlur(cv2.dilate(np.uint8(ok[lb]), np.ones((9, 9))).astype(np.float32), (0, 0), 1.6)[..., None]; K = K * (1 - m_) + g_ * m_; 
# 眼眉之间那几颗：位置逐个标出来（裁图 740,1380 起、放大两倍的坐标），只补比周围深的那几个像素，眉毛的丝不动
SP = [(84, 48), (80, 98), (149, 61), (233, 28), (224, 47), (106, 162), (151, 140), (168, 155), (180, 95), (199, 117), (210, 120), (195, 155), (208, 153), (225, 152), (347, 153), (408, 148), (437, 170), (415, 85), (458, 98), (485, 202), (473, 222), (506, 264), (73, 218), (376, 352), (445, 345), (319, 371), (508, 125), (430, 118), (195, 156), (1005, 43), (1010, 115), (785, 92), (862, 87), (725, 128), (713, 150), (735, 159), (765, 159), (776, 145), (798, 124), (840, 146), (903, 173), (926, 128), (990, 165), (1028, 176), (990, 193), (1005, 209), (1080, 224), (645, 220), (634, 258), (664, 294), (699, 314), (703, 322), (740, 362), (530, 355), (592, 383), (1055, 282), (1058, 310)]
md = cv2.medianBlur(np.uint8(K * 255), 31).astype(np.float32) / 255; m2 = cv2.medianBlur(np.uint8(K * 255), 13).astype(np.float32) / 255; dk = np.maximum(md - K, m2 - K).mean(2); red = (K[..., 0] - K[..., 1]) > (md[..., 0] - md[..., 1]) * 1.05; mk = np.zeros((N, N), np.uint8); yy, xx = np.mgrid[0:N, 0:N]
for x, y in SP: x, y = 740 + x / 2, 1380 + y / 2; brow = 1392 < y < 1447 and (780 < x < 985 or 1066 < x < 1272); y0, x0 = int(y) - 12, int(x) - 12; w_ = np.s_[y0:y0 + 25, x0:x0 + 25]; mk[w_] |= np.uint8((np.hypot(xx[w_] - x, yy[w_] - y) < (5 if brow else 9)) & (dk[w_] > .008) & (red[w_] | (not brow)))
K = cv2.inpaint(np.uint8(K * 255), cv2.dilate(mk, np.ones((3, 3), np.uint8)), 4, cv2.INPAINT_TELEA).astype(np.float32) / 255; print('去掉的痣', int(ok.sum()), len(SP))
lo, cl = lin(C), lin(K); k = d['fm'] == 0; uv = d['uv_UVMap'][d['fl'][k]]; t = d['f'][k]; J = z['jaw'][t]
J_ = np.full((N, N), -1, np.float32)      # 逐三角填：离下颌线的距离
P = uv * [N, -N] + [0, N]
for p, j in zip(P, J):
    x0, y0 = np.floor(p.min(0)).astype(int) - 1; x1, y1 = np.ceil(p.max(0)).astype(int) + 2; x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, N), min(y1, N)
    if x1 <= x0 or y1 <= y0: continue
    gx, gy = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5); a, b, c = p; D = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if abs(D) < 1e-9: continue
    v = ((gx - a[0]) * (c[1] - a[1]) - (gy - a[1]) * (c[0] - a[0])) / D; w = ((b[0] - a[0]) * (gy - a[1]) - (b[1] - a[1]) * (gx - a[0])) / D; m = (v > -.08) & (w > -.08) & (v + w < 1.08); J_[y0:y1, x0:x1][m] = (j[0] * (1 - v - w) + j[1] * v + j[2] * w)[m]
isl = J_ >= 0; keep = sm((J_ - .010) / .016); L = lo.mean(2); s = cv2.resize(np.where(isl, L, 0), (256, 256), interpolation=cv2.INTER_AREA); base = cv2.dilate(cv2.GaussianBlur(s, (0, 0), 1.0), np.ones((25, 25))); base = cv2.resize(cv2.GaussianBlur(base, (0, 0), 6), (N, N)) * .93
ink = np.clip(lo / np.maximum(base[..., None] * (np.median(lo[isl], 0) / np.median(L[isl])), 1e-3), 0, 1); dark = 1 - ink.mean(2); area = cv2.GaussianBlur((dark > .45).astype(np.float32), (0, 0), 14); area = sm((area - .02) / .10); area = area * ((np.arange(N)[None] > 360) & (np.arange(N)[None] < 1500)); r = np.clip(ink * 1.10, 0, 1); q = (keep * area)[..., None]; out = cl * (1 - q + q * r)
print('脸上留下的墨', float((q[..., 0] * (dark > .4))[J_ < .003].sum()), '脖子墨', float((q[..., 0] * (dark > .4)).sum())); face = np.median(cl[1250:1340, 850:1200].reshape(-1, 3), 0); nk = np.median(cl[500:900, 100:380].reshape(-1, 3), 0); print('额头', face.round(3), '脖子', nk.round(3))
o = srgb(np.clip(out, 0, 1)); e = np.uint8(isl); fill = cv2.inpaint(np.uint8(o * 255), np.uint8(cv2.dilate(e, np.ones((9, 9))) - e), 3, cv2.INPAINT_TELEA); o = np.where(isl[..., None], o * 255, fill); cv2.imwrite(O + 'skin_c.png', np.uint8(np.clip(o + .5, 0, 255))[..., ::-1]); cv2.imwrite(O + 'out/skin1k.jpg', cv2.resize(np.uint8(o), (1024, 1024))[..., ::-1]); np.savez(O + 'tone.npz', face=face, neck=nk)
