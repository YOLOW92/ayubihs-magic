"""把头接到我们的身体：fit.py [缩放=.98] [前后=.020] [抬高=.004]。脸、五官、发型只做等比缩放加平移；只有下颌以下的脖子（和项圈）往我们身体的脖子上靠。
出 fit.npz：v_rest 立裁姿势、v 站姿（含鞋底，和衣服件同一套坐标），w 骨骼权重，md 形变（站姿方向），drop 不要的点（鼻环、原来的衣服和眼睛），eye 眼球中心"""
import sys, json, numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components, dijkstra
O = '/content/gal/sel/'; W = '/content/gal/sel/cloth/'; a = [float(x) for x in sys.argv[1:]] + [None] * 3; S = a[0] or .98; DZ = .020 if a[1] is None else a[1]; UP = .004 if a[2] is None else a[2]
sm = lambda t: (lambda t: t * t * (3 - 2 * t))(np.clip(t, 0, 1)); nrm = lambda q: q / np.maximum(np.linalg.norm(q, axis=-1, keepdims=True), 1e-9)
d = np.load(O + 'sel.npz'); X, f, fm = d['v'].astype(float), d['f'], d['fm']; mat = {n.split(' 1.3')[0]: i for i, n in enumerate(d['mats'])}; vm = np.full(len(X), -1); vm[f.ravel()] = np.repeat(fm, 3); isM = lambda *k: np.isin(vm, [mat[q] for q in k])
bd = np.load(W + 'body.npz', allow_pickle=True); nb = int(bd['nb']); bw = bd['w'][:nb]; I = {str(n): i for i, n in enumerate(bd['names'])}; sk = np.load(W + 'w_skin_ref_top.npz'); R0, S0, bf = sk['v_rest'].astype(float), sk['v'].astype(float), sk['f'].astype(int)
use = [I[k] for k in ('spine2', 'chest', 'neck', 'head', 'clavL', 'clavR')]; up = bw[:, use].sum(1) > .999; H = np.hstack([R0, np.ones((nb, 1))]); A = np.concatenate([H * bw[:, [b]] for b in use], 1)[up]; T = np.linalg.lstsq(A, S0[up], rcond=1e-9)[0].reshape(len(use), 4, 3); print('站姿变换残差 毫米 %.2f' % (1000 * np.abs(A @ T.reshape(-1, 3) - S0[up]).max()))
stand = lambda v, w: sum((np.hstack([v, np.ones((len(v), 1))]) @ T[i]) * w[:, [b]] for i, b in enumerate(use)) / w[:, use].sum(1, keepdims=True)
hv = R0[bw[:, I['head']] > .5]; crown = hv[:, 1].max(); fr = hv[(np.abs(hv[:, 0]) < .012) & (hv[:, 2] > hv[:, 2].max() - .045)]; chin = fr[:, 1].min(); CH = 1.178      # 她的下巴尖
off = np.array([0, chin + UP - CH * S, DZ]); V = X * S + off; print('我们 顶 %.4f 下巴 %.4f；她的头高 %.4f' % (crown, chin, (1.3675 - CH) * S))
# 脖子：两边都按（方位, 高度）取半径
def radial(P, cz): q = P - np.stack([0 * cz, 0 * cz, cz], 1); return np.arctan2(q[:, 0], q[:, 2]), np.hypot(q[:, 0], q[:, 2])
tri = np.vstack([bf[:, [0, 1, 2]], bf[:, [0, 2, 3]]]); arm = bw[:, [I[k] for k in I if k.startswith(('uparm', 'loarm', 'hand'))]].sum(1); g = (arm < .3) & (R0[:, 1] > chin - .20) & (R0[:, 1] < chin - .010) & (np.abs(R0[:, 0]) < .16); ft = tri[g[tri].all(1)]; rng = np.random.default_rng(3); cl = [R0[g]]
for _ in range(24): b = rng.dirichlet([1, 1, 1], len(ft)); cl.append((R0[ft] * b[..., None]).sum(1))
C = np.vstack(cl); HS = np.linspace(chin - .15, chin + .004, 60); mid = lambda P, h, xm=.02: (lambda q: (q[:, 2].min() + q[:, 2].max()) / 2 if len(q) > 3 and np.ptp(q[:, 2]) > .05 else np.nan)(P[(np.abs(P[:, 1] - h) < .006) & (np.abs(P[:, 0]) < xm)])
def line(P): z = np.array([mid(P, h) for h in HS]); ok = np.isfinite(z) & (HS < chin - .013); z = np.interp(HS, HS[ok], z[ok]); return np.convolve(np.pad(z, 4, 'edge'), np.ones(9) / 9, 'valid')
hd = isM('Head'); hn = hd & (V[:, 1] < chin + UP + .02) & ~((V[:, 2] > .055 * S + DZ) & (V[:, 1] > chin + UP - .012)); czo, czh = line(C), line(V[hn & (V[:, 2] < .045 + DZ)])
print('脖子中线 高/我们/她', [(round(h, 3), round(p, 3), round(q, 3)) for h, p, q in zip(HS[::8], czo[::8], czh[::8])])
to, ro = radial(C, np.interp(C[:, 1], HS, czo)); KT = cKDTree(np.stack([np.sin(to) * .05, np.cos(to) * .05, C[:, 1]], 1))
def ours(th, y): dd, i = KT.query(np.stack([np.sin(th) * .05, np.cos(th) * .05, y], 1), k=14); w = 1 / (dd + .002) ** 2; return (ro[i] * w).sum(1) / w.sum(1)
HP = V[hn]; th_, rh_ = radial(HP, np.interp(HP[:, 1], HS, czh)); KH = cKDTree(np.stack([np.sin(th_) * .05, np.cos(th_) * .05, HP[:, 1]], 1))
def hers(th, y): dd, i = KH.query(np.stack([np.sin(th) * .05, np.cos(th) * .05, y], 1), k=8); w = 1 / (dd + .003) ** 2; return (rh_[i] * w).sum(1) / w.sum(1)
def neck(P):
    """下颌以上 0，往下 5 厘米渐渐落到我们的脖子上"""
    y = P[:, 1]; k = sm((chin + UP - .003 - y) / .052); a0, a1 = np.interp(y, HS, czh), np.interp(y, HS, czo); t, r = radial(P, a0); ratio = np.clip((ours(t, y) - .0008) / hers(t, y), .3, 1.8); k2 = sm((chin + UP - .012 - y) / .045); r2 = r * (1 + (ratio - 1) * k2); z = a0 * (1 - k) + a1 * k; return np.stack([r2 * np.sin(t), y, z + r2 * np.cos(t)], 1)
col = isM('Collar Leather', 'Metal White Shiny'); u_, wd = np.unique(X.round(6), axis=0, return_inverse=True); wd = wd.ravel(); cc = connected_components(coo_matrix((np.ones(2 * len(f)), (np.r_[wd[f[:, 0]], wd[f[:, 0]]], np.r_[wd[f[:, 1]], wd[f[:, 2]]])), shape=(len(u_),) * 2), directed=False)[1][wd]
mb = np.where(isM('Metal Black'))[0]; ring = np.zeros(len(X), bool); colm = np.zeros(len(X), bool)
for c in np.unique(cc[mb]):
    q = mb[cc[mb] == c]; m = X[q].mean(0)
    if m[2] > .07 and abs(m[0]) < .02: ring[q] = True
    elif m[1] < 1.19: colm[q] = True
print('鼻环点', ring.sum(), X[ring].min(0).round(3) if ring.any() else '', '项圈黑金属', colm.sum()); neckpart = (hd & (V[:, 1] < chin + UP)) | col | colm; V0 = V.copy(); V[neckpart] = neck(V[neckpart])
moved = np.linalg.norm(V - V0, axis=1); print('脖子最大挪动 毫米 %.1f，项圈 %.1f' % (1000 * moved[hd].max(), 1000 * moved[col].max()))
# 权重：下巴以上全头，往下接身体的
bi = np.where((arm < .3) & (R0[:, 1] > chin - .16))[0]; bi = bi[bw[bi][:, use].sum(1) > .999]; dd, ii = cKDTree(R0[bi]).query(V, k=6); q = 1 / (dd + 2e-3); wb = (bw[bi[ii]] * q[..., None]).sum(1) / q.sum(1)[:, None]; hy = sm((V[:, 1] - (chin + UP - .050)) / .050)[:, None]; w = np.zeros((len(V), bw.shape[1])); w[:, I['head']] = 1; n_ = hd | col | colm; w[n_] = wb[n_] * (1 - hy[n_]) + w[n_] * hy[n_]
VS = stand(V, w); Rh = T[use.index(I['head'])][:3]; md = d['md'].astype(float) * S; eye = []; sc = isM('Tiny Sclera')
for s in (1, -1): q = X[sc & (X[:, 0] * s > 0)]; q = q[q[:, 2] < .066]; Q = np.hstack([2 * q, np.ones((len(q), 1))]); c = np.linalg.lstsq(Q, (q ** 2).sum(1), rcond=None)[0]; r = np.sqrt(c[3] + (c[:3] ** 2).sum()); eye.append([*c[:3], r]); print('眼球', c[:3].round(5), 'r %.5f' % r, '残差 %.5f' % np.abs(np.linalg.norm(q - c[:3], axis=1) - r).max())
eye = np.array(eye); er = eye[:, :3] * S + off; hw = np.eye(bw.shape[1])[[I['head']] * 2]; es = stand(er, hw); irv = X[isM('Tiny Iris') & (X[:, 0] > 0)]; print('虹膜中心', irv.mean(0).round(4), '半径', (np.ptp(irv, axis=0) / 2).round(4))
drop = ring | isM('Suit', 'Tiny Iris', 'Tiny Sclera')
# 体态：耳垂、肩峰
ear = stand(np.array([[.062, 1.205, .002]]) * S + off, hw[:1])[0]; sh = S0[np.argmin(np.linalg.norm(R0 - [.150, 1.355, 0], axis=1))]; print('站姿 耳垂 z %.3f 肩关节附近 z %.3f' % (ear[2], sh[2]), '肩', sh.round(3)); q = VS[hd]; print('站姿 顶 %.3f 下巴 %.3f 脸最前 z %.3f' % (q[:, 1].max(), stand(np.array([[0, CH, .075]]) * S + off, hw[:1])[0][1], q[:, 2].max()))
# 脖子纹身留、脸上不留：离下颌线（朝下的面开始处）往里多少米
e = np.vstack([f[fm == mat['Head']][:, [i, (i + 1) % 3]] for i in range(3)]); hid = np.unique(e); lo = -np.ones(len(X), int); lo[hid] = np.arange(len(hid)); E = lo[e]; L = np.linalg.norm(X[e[:, 0]] - X[e[:, 1]], axis=1) + 1e-7; n = len(hid); G = coo_matrix((L, (E[:, 0], E[:, 1])), shape=(n, n)).tocsr(); G = G.maximum(G.T); hf = lo[f[fm == mat['Head']]]; hx = X[hid]; fn = np.cross(hx[hf[:, 1]] - hx[hf[:, 0]], hx[hf[:, 2]] - hx[hf[:, 0]]); vn = np.zeros((n, 3)); [np.add.at(vn, hf[:, i], fn) for i in range(3)]; vn = nrm(vn); Ad = G.copy(); Ad.data[:] = 1
for _ in range(6): vn = nrm(vn + Ad @ vn / 3)
face = (vn[:, 1] > -.45) & (hx[:, 1] > CH - .002) & (hx[:, 2] > -.005); sub = np.where(face)[0]; c = connected_components(G[sub][:, sub], directed=False)[1]; nose = np.argmax(hx[sub][:, 2]); src = np.zeros(n, bool); src[sub[c == c[nose]]] = True; src |= hx[:, 1] > 1.235; ds = dijkstra(G, indices=np.where(src)[0], min_only=True); jaw = np.full(len(X), 0.); jaw[hid] = np.minimum(ds, 1); print('下颌线以上的点', src.sum(), '/', n, '最远 %.3f' % ds[np.isfinite(ds)].max())
np.savez(O + 'fit.npz', v_rest=V.astype('f4'), v=VS.astype('f4'), w=w.astype('f4'), md=(md @ Rh).astype('f4'), md_rest=md.astype('f4'), mn=d['mn'], drop=drop, jaw=jaw.astype('f4'), eye_rest=er, eye=es, eye_r=eye[:, 3] * S, Rh=Rh, moved=moved, scale=S, off=off)
