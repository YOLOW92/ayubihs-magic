"""把头组的头和头发换算到现在的身体上（立裁姿势、含鞋底，和衣服件同一套坐标），写成导出认得的件：hd_*.npz + 贴图。由 export.py 按 HEAD=selunae|shino|a|b 调用。
只读他们的产物：定稿用 selunae（作者 Muhammed Ismayil，BlenderKit，CC0；拆件在 export_sel.py）；shino（VRoid 官方样例，CC0）、a 款 /content/head/a、b 款 /content/head/b/w 已作废，留着备查。"""
import sys, os
import numpy as np
from lib import *
from PIL import Image
def similarity(a, b):
    """a → b 的 比例、旋转、平移（b = s·a·Rᵀ + t）"""
    ca, cb = a.mean(0), b.mean(0); u, S, w = np.linalg.svd((a - ca).T @ (b - cb)); d = np.sign(np.linalg.det(w.T @ u.T)); R = w.T @ np.diag([1, 1, d]) @ u.T; s = (S * [1, 1, d]).sum() / ((a - ca) ** 2).sum(); return s, R, cb - s * R @ ca
T3 = lambda f: np.vstack([f[:, [0, 1, 2]], f[:, [0, 2, 3]]]) if f.shape[1] == 4 else f
def put(O, name, v, f, uvc, **k):
    """uvc 逐角 (面, 角, 2)，v 向上"""
    m = f.shape[1]; np.savez(O + f'hd_{name}.npz', v_rest=v, f=f, vt=np.asarray(uvc).reshape(-1, 2), ft=np.arange(len(f) * m).reshape(-1, m), **k)
def fold(uv, isl, half):
    """发片贴图合成一张：左半密、右半疏；一片横跨接缝的往回挪"""
    u = uv.copy()
    for i in np.unique(isl): m = isl == i; a = np.floor(u[m, 0].min()); u[m, 0] -= a; u[m, 0] -= max(0, u[m, 0].max() - 1)
    u[:, 0] = u[:, 0] * .5 + half; return u
def sheet(dense, sparse, out, res=1024):
    """rgba 合并、按覆盖率加权缩小、空白处用附近的颜色垫上"""
    from scipy.ndimage import distance_transform_edt
    f = lambda p, w: (lambda a: np.concatenate([a[..., :3] * a[..., 3:], a[..., 3:]], 2))(np.asarray(Image.open(p).convert('RGBA'), np.float32) / 255); im = f(dense, 0) if sparse is None else np.hstack([f(dense, 0), f(sparse, 0)]); H, W_ = im.shape[:2]; im = im.reshape(res, H // res, res, W_ // res, 4).mean((1, 3)); a = im[..., 3:]; c = im[..., :3] / np.maximum(a, 1e-4); ok = a[..., 0] > .02; i = distance_transform_edt(~ok, return_indices=True)[1]; c = c[i[0], i[1]]
    Image.fromarray(np.uint8(np.clip(np.concatenate([c, np.clip(a * 1.15, 0, 1)], 2) * 255 + .5, 0, 255))).save(out)
def head_a(B, S, O):
    sys.path.insert(0, S + 'src/'); import loops; loops.W = S; os.makedirs(S + 'wear', exist_ok=True)
    for f in ('body', 'groups'): d = np.load(W + f + '.npz', allow_pickle=True); np.savez(S + 'wear/' + f + '.npz', **{k: d[k] for k in d.files})
    import asm; asm.W = S; z = np.load(S + 'scene.npz'); _, v0, g = asm.head_on(); y = pose(B.J0, B.G0, v0, B.w, rest())[2]; B.pose(rest()); y[:, 1] += B.dy; H = IDX['head']; P, R, _ = B.pose(rest()); M = R[H] @ B.G0[H].T; rigid = lambda x: (x - B.J0[H]) @ M.T + P[H]; h = np.load(S + 'head_v0.npz'); k1 = float(h['s']) / 1000 / float(h['k'])
    u = np.load(S + 'uv.npz'); keep = u['part'] == 0; f = u['f'][keep]; fuv = u['fuv'][keep]; fc = np.load(S + 'face.npz'); bl = fc['blink'] * k1 @ M.T; sm_ = B.morph('expression/units/asian/mouth-corner-puller')[:B.nb] @ M.T; put(O, 'face', y[:B.nb], f, fuv, blink=bl, smile=sm_, w=B.w[:B.nb]); e = np.load(S + 'eyes.npz'); cen = []
    for sd, sx in (('L', 1), ('R', -1)):
        fl = (lambda t: t) if sx > 0 else (lambda t: t[:, ::-1]); a = rigid(g(e['ball_v'] * [sx, 1, 1])); put(O, 'eye' + sd, a, fl(e['ball_t']), e['ball_uv'][fl(e['ball_t'])]); lv = e['lash_v'] * [sx, 1, 1]; lt = fl(e['lash_t']); a = rigid(g(lv)); d, j = cKDTree(fc['v'][np.unique(f)] if sx > 0 else fc['v'][np.unique(f)]).query(lv, k=4); j = np.unique(f)[j]; q = 1 / (d + .2); q /= q.sum(1, keepdims=True); r = lash_root(e['lash_t'], len(lv)); put(O, 'lash' + sd, a, lt, np.zeros((len(lt), lt.shape[1], 2)), blink=(bl[j] * q[..., None]).sum(1)[r] if r is not None else (bl[j] * q[..., None]).sum(1)); cen.append(ball_center(rigid(g(e['ball_v'] * [sx, 1, 1]))))
    # 头发：世界坐标 → 毫米 → 现在的头
    Rw, Pw, J, s, off, k, c = (z[q] for q in ('headR', 'headP', 'J', 's', 'off', 'k', 'c')); inv = lambda q: ((((q - Pw) @ Rw + J) - c) * float(k) * 1000 - off) / float(s); d = np.load(S + 'hair.npz'); v = rigid(g(inv(d['v']))); np.savez(O + 'hd_hair.npz', v=v, f=T3(d['t']), uv=d['uv'], len=np.clip(d['len'], 0, 1), isl=d['isl']); sheet(S + 'hair_a.png', None, O + 'hd_hair.png'); q = [(np.load(S + f'x_{n}.npz')) for n in ('clip1', 'clip2')]
    put_plain(O, 'clips', [rigid(g(inv(x['v']))) for x in q], [x['t'] for x in q]); cp = lambda a, b: Image.open(S + a).convert('RGB').save(O + b); cp('skin_c.png', 'hd_skin.png'); cp('eye_c.png', 'hd_eye.png'); cp('skin_n.png', 'hd_skin_n.png'); return cen
def lash_root(t, n):
    """一根睫毛的所有点跟着离脸最近的那个点动，不拉伸：返回每点归哪个根点；认不出就 None"""
    A = sp.coo_matrix((np.ones(len(t) * 3), (np.r_[t[:, 0], t[:, 1], t[:, 2]], np.r_[t[:, 1], t[:, 2], t[:, 3 % t.shape[1]]])), shape=(n, n)); m, l = sp.csgraph.connected_components(A, directed=False); first = np.full(m, n); np.minimum.at(first, l, np.arange(n)); return first[l] if m < n // 3 else None
def ball_center(x):
    """眼球前半截拟合球心"""
    A = np.hstack([2 * x, np.ones((len(x), 1))]); return np.linalg.lstsq(A, (x ** 2).sum(1), rcond=None)[0][:3]
def put_plain(O, name, vs, fs):
    o = np.cumsum([0] + [len(v) for v in vs]); np.savez(O + f'hd_{name}.npz', v_rest=np.vstack(vs), f=np.vstack([f + a for f, a in zip(fs, o)]))
def head_selunae(B, S, O):
    """头组已经接好身体，export_sel.py 拆成了件，这里只搬过来"""
    import shutil; [shutil.copy(S + n, O + n) for n in os.listdir(S) if n.startswith('hd_')]; return list(np.load(S + 'hd_meta.npz')['eye'])
def head_b(B, S, O):
    z = np.load(S + 'scene.npz', allow_pickle=True); fa = np.load(S + 'face.npz'); mo = np.load(S + 'morph.npz'); HV = fa['head_v']; hi = HV[:, 1] > -1.; s1, R1, t1 = similarity(HV[hi], z['head_v'][hi]); inv = lambda q: (q - t1) @ R1 / s1      # 世界 → 他们的头坐标
    y = B.pose(rest())[2][:B.nb]; hr = y[B.groups['head']]; crown = hr[:, 1].max(); chy = y[B.groups['chin']][:, 1].min(); fz = hr[hr[:, 1] > (crown + chy) / 2][:, 2]; q = HV[(HV[:, 2] > .6) & (np.abs(HV[:, 0]) < .3)]; top, cy = HV[:, 1].max(), q[:, 1].min(); s = (crown - chy) / (top - cy) * 1.08; up = HV[HV[:, 1] > (top + cy) / 2]; zc = (up[:, 2].min() + up[:, 2].max()) / 2; off = np.array([0, chy - cy * s + .002, (fz.min() + fz.max()) / 2 - zc * s + .004]); put_ = lambda p: p * s + off
    v = put_(HV); bn = vnormals(y, B.tri); lo = smooth((chy - .010 - v[:, 1]) / .035)[:, None]; k = np.where((B.w[:B.nb, IDX['neck']] > .1) | (B.w[:B.nb, IDX['chest']] > .5))[0]; d, j = cKDTree(y[k]).query(v, k=6); j = k[j]; w = 1 / (d + .004); w /= w.sum(1, keepdims=True); tgt = (y[j] * w[..., None]).sum(1) + (bn[j] * w[..., None]).sum(1) * .0005; v = v * (1 - lo) + tgt * lo      # 脖子贴到现在的身体上
    ww = (B.w[:B.nb][j] * w[..., None]).sum(1) * lo; ww[:, IDX['head']] += 1 - lo[:, 0]; near_ = smooth((chy + .02 - v[:, 1]) / .03) * (v[:, 2] < off[2]); ww = ww * 1; r3 = lambda m: m * s
    put(O, 'face', v, fa['head_t'], fa['head_uv'], blink=r3(mo['blink']), smile=r3(mo['smile']), w=ww); ER = float(fa['R']); cen = []
    n, m = 24, 14; th = np.pi * .5 * (np.arange(m + 1) / m) ** .8; ph = 2 * np.pi * np.arange(n) / n; ball = np.array([(np.sin(t) * np.cos(p), np.sin(t) * np.sin(p), np.cos(t)) for t in th for p in ph]) * ER; bf = np.array([(i * n + j_, (i + 1) * n + j_, (i + 1) * n + (j_ + 1) % n, i * n + (j_ + 1) % n) for i in range(m) for j_ in range(n)]); buv = ball[:, :2] / ER * .5 + .5
    for sd, sx in (('L', 1), ('R', -1)):
        E = fa['E'] * [sx, 1, 1]; put(O, 'eye' + sd, put_(ball + E), bf, buv[bf]); cen.append(put_(E[None])[0]); lt = fa['lash_f'] if sx > 0 else fa['lash_f'][:, ::-1]; lv = fa['lash_v']; j = cKDTree(HV).query(lv, k=1)[1]; r = lash_root(fa['lash_f'], len(lv)); bd = r3(mo['blink'][j]) * [sx, 1, 1]; put(O, 'lash' + sd, put_(lv * [sx, 1, 1]), lt, np.zeros((len(lt), 3, 2)), blink=bd[r] if r is not None else bd)
    V, F_, U, L, I = [], [], [], [], []; o = 0
    for a, half in (('hair_in', 0), ('hair_out', .5)):
        hv = z[a + '|v']; f = z[a + '|f']; cu = z[a + '|uv']; i_ = z[a + '|isl']; uv = np.zeros((len(hv), 2)); uv[f.ravel()] = cu.reshape(-1, 2); V.append(put_(inv(hv))); F_.append(f + o); U.append(fold(np.stack([uv[:, 0], 1 - uv[:, 1]], 1), i_, half)); L.append(z[a + '|len']); I.append(i_ + (7 if half else 0)); o += len(hv)
    np.savez(O + 'hd_hair.npz', v=np.vstack(V), f=np.vstack(F_), uv=np.vstack(U), len=np.concatenate(L), isl=np.concatenate(I)); sheet(S + 'hairsrc/dense_a.png', S + 'hairsrc/sparse_a.png', O + 'hd_hair.png'); q = [f'acc_clip{i}' for i in range(3)]; put_plain(O, 'clips', [put_(inv(z[a + '|v'])) for a in q], [z[a + '|f'] for a in q]); Image.open(S + 'skin_c.png').convert('RGB').save(O + 'hd_skin.png'); Image.open(S + 'iris.png').convert('RGB').save(O + 'hd_eye.png'); return cen

# ---------- 动漫头：Sendagaya Shino（CC0）。脸型、五官、发型照原样，只换颜色 ----------
HS = float(os.environ.get('HS', 1.10))       # 头相对九头身底子放大多少
LASH, BROW, IRIS_HUE = (.060, .018, .022), (.30, .135, .150), None      # 线性：睫毛眼线、眉毛；虹膜照原样
class Glb:
    def __init__(s, p):
        import json, struct, io
        b = open(p, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; s.j = json.loads(b[20:20 + n]); s.b = b[20 + n + 8:]; s.io = io
    def acc(s, i):
        a = s.j['accessors'][i]; v = s.j['bufferViews'][a['bufferView']] if 'bufferView' in a else None; t = {5126: '<f4', 5123: '<u2', 5125: '<u4', 5121: 'u1'}[a['componentType']]; k = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)[a['type']]
        x = np.zeros((a['count'], k)) if v is None else np.frombuffer(s.b, t, a['count'] * k, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, k).copy()
        if 'sparse' in a: q = a['sparse']; g = lambda r, tt, m: np.frombuffer(s.b, tt, q['count'] * m, s.j['bufferViews'][r['bufferView']].get('byteOffset', 0) + r.get('byteOffset', 0)).reshape(-1, m); x = x.astype(float); x[g(q['indices'], {5123: '<u2', 5125: '<u4', 5121: 'u1'}[q['indices']['componentType']], 1).ravel()] = g(q['values'], t, k)
        return x
    def img(s, i): v = s.j['bufferViews'][s.j['images'][i]['bufferView']]; o = v.get('byteOffset', 0); return np.asarray(Image.open(s.io.BytesIO(s.b[o:o + v['byteLength']])).convert('RGBA'), np.float32) / 255
def head_shino(B, S, O):
    G = Glb(S + 'Sendagaya_Shino.glb'); fm = G.j['meshes'][0]; names = (fm.get('extras') or fm['primitives'][0]['extras'])['targetNames']; turn = np.array([-1., 1, -1]); at_ = fm['primitives'][0]['attributes']; X = G.acc(at_['POSITION']) * turn; N = G.acc(at_['NORMAL']) * turn; U = G.acc(at_['TEXCOORD_0']) * 1.; U[:, 1] = 1 - U[:, 1]
    tg = lambda n: G.acc(fm['primitives'][0]['targets'][next(i for i, q in enumerate(names) if q.endswith(n))]['POSITION']) * turn; blink, smile = tg('EYE_Close'), tg('MTH_Fun') + tg('EYE_Joy') * .15 + tg('BRW_Fun') * .5; angry, open_ = tg('ALL_Angry'), tg('MTH_A')
    P = {}; [P.setdefault(p['material'], []).append(G.acc(p['indices']).reshape(-1, 3).astype(int)) for p in fm['primitives']]; P = {k: np.vstack(v) for k, v in P.items()}; skin = np.unique(P[7])
    y = B.pose(rest())[2][:B.nb]; hr = y[B.groups['head']]; crown = hr[:, 1].max(); chy = y[B.groups['chin']][:, 1].min(); up = hr[hr[:, 1] > (crown + chy) / 2]; q = X[skin]; fr = q[(np.abs(q[:, 0]) < .006) & (q[:, 2] > .055)]; cy = fr[:, 1].min(); top = 1.632; s = (crown - chy) / (top - cy) * HS; zb = (up[:, 2].min() + up[:, 2].max()) / 2; off = np.array([0, chy - cy * s + .003, zb - (-.011) * s]); put_ = lambda x: x * s + off; print('动漫头 原头高 %.3f 下巴 %.3f 缩放 %.3f；最大位移 毫米 %s' % (top - cy, cy, s, (1000 * s * np.array([np.abs(q).max() for q in (blink, smile, angry, open_)])).round(1)))
    # 法线：脸上往椭球上抹平，鼻子眼窝不出脏影
    c = np.array([0, 1.50, -.012]); sph = norm((X - c) / [1., 1.35, 1.]); nn = norm(N * .32 + sph * .68); w = np.zeros((len(X), 52)); w[:, IDX['head']] = 1; low = smooth((cy + .012 - X[:, 1]) / .03) * (X[:, 2] < .05); w[:, IDX['head']] -= low * .6; w[:, IDX['neck']] += low * .6
    im = [None] * 30; T = lambda i: G.img(i); ln_ = lambda c: np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4); sr = lambda c: np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)
    def tint(a, col): l = a[..., :3].mean(2, keepdims=True); l = l / max(1e-3, np.quantile(l[a[..., 3] > .5], .9)); return np.concatenate([sr(np.clip(np.array(col) * (.55 + .55 * l), 0, 1)), a[..., 3:]], 2)
    iris, hl = T(9), T(10); a = hl[..., 3:]; iris = np.concatenate([iris[..., :3] * (1 - a) + hl[..., :3] * a, iris[..., 3:]], 2); face = T(11); white = T(4); white[..., :3] *= .90
    J = dict(face=(7, face, 0, .0), mouth=(0, T(0), 0, .0), white=(1, white, 0, .0), iris=(5, iris, .75, .0), line=(2, tint(T(5), LASH), 1, .0), lash=(3, tint(T(7), LASH), 1, .0), brow=(4, tint(T(8), BROW), 1, .0))
    for n, (m, tex, part, _) in J.items():
        f = P[m]; Image.fromarray(np.uint8(np.clip(tex, 0, 1) * 255 + .5)).save(O + f'hd_{n}.png'); H, W_ = tex.shape[:2]
        if n in ('line', 'lash', 'brow'):      # 整块透明的三角不要
            g = np.array([[i, j, 6 - i - j] for i in range(7) for j in range(7 - i)]) / 6; uv = np.einsum('gk,fkc->fgc', g, U[f]); al = tex[np.clip(((1 - uv[..., 1]) * H).astype(int), 0, H - 1), np.clip((uv[..., 0] * W_).astype(int), 0, W_ - 1), 3]; f = f[al.max(1) > .35]
        lift = nn * (.0006 / s) * (n in ('line', 'brow')); put(O, n, put_(X + lift), f, U[f], blink=blink * s, smile=smile * s, angry=angry * s, open=open_ * s, w=w, n=nn)
    # 头发：一缕一个闭合的管子，按连通块编号
    hm = next(m for m in G.j['meshes'] if m['name'].startswith('Hair')); ha = hm['primitives'][0]['attributes']; HX = G.acc(ha['POSITION']) * turn; HN = G.acc(ha['NORMAL']) * turn; HU = G.acc(ha['TEXCOORD_0']) * 1.; HU[:, 1] = 1 - HU[:, 1]; F_ = np.vstack([G.acc(p['indices']).reshape(-1, 3).astype(int) for p in hm['primitives'] if p['material'] == 15]); cl = np.vstack([G.acc(p['indices']).reshape(-1, 3).astype(int) for p in hm['primitives'] if p['material'] == 16])
    bm = G.j['meshes'][1]; bp = next(p for p in bm['primitives'] if p['material'] == 14); BX, BN, BU = [G.acc(bp['attributes'][k]) * 1. for k in ('POSITION', 'NORMAL', 'TEXCOORD_0')]; BU[:, 1] = 1 - BU[:, 1]; bf = G.acc(bp['indices']).reshape(-1, 3).astype(int); BX, BN = BX * turn, BN * turn
    _, wi = np.unique(np.round(HX, 5), axis=0, return_inverse=True); wi = wi.ravel(); A = sp.coo_matrix((np.ones(2 * len(F_)), (np.r_[wi[F_[:, 0]], wi[F_[:, 0]]], np.r_[wi[F_[:, 1]], wi[F_[:, 2]]])), shape=(wi.max() + 1,) * 2); cc = sp.csgraph.connected_components(A, directed=False)[1][wi]; used = np.unique(cc[F_]); isl = np.searchsorted(used, cc) + 1.; tops = {i: HX[np.unique(F_)][isl[np.unique(F_)] == i, 1].max() for i in np.unique(isl[np.unique(F_)])}; print('头发缕数', len(used)); L = np.clip((1.64 - HX[:, 1]) / .56, 0, 1)
    V = np.vstack([put_(HX), put_(BX)]); uv = np.vstack([fold(HU, np.where(np.isin(np.arange(len(HU)), F_), isl, 0), 0), BU * [.5, 1] + [.5, 0]]); np.savez(O + 'hd_hair.npz', v=V, f=np.vstack([F_, bf + len(HX)]), uv=uv, len=np.r_[L, np.clip((1.64 - BX[:, 1]) / .56, 0, 1)], isl=np.r_[isl, np.zeros(len(BX))], n=np.vstack([HN, BN]))
    # 发丝贴图：r 明暗（中位 .5）、g 每丝随机、b 深度、a 覆盖。左半发片、右半头皮底发
    def grey(a): l = a[..., :3] @ [.3, .5, .2]; m = np.median(l[a[..., 3] > .5]); r = np.clip(.52 + (l - m) / (l[a[..., 3] > .5].std() + 1e-4) * .11, .12, .95); r = np.where(a[..., 3] > .1, r, .5); return np.stack([r, np.clip(.5 + (r - .5) * .4, 0, 1), np.full_like(r, .85), a[..., 3]], 2)
    a, b = (np.asarray(Image.fromarray(np.uint8(grey(T(i)) * 255)).resize((512, 1024), Image.LANCZOS)) for i in (25, 22)); Image.fromarray(np.hstack([a, b])).save(O + 'hd_hair.png'); put_plain(O, 'clips', [put_(HX)], [cl]); print('发片透明占', (a[..., 3] < 128).mean().round(3), '底发', (b[..., 3] < 128).mean().round(3))
    nd = {q['name']: q for q in G.j['nodes']}; return [put_(np.array([[sx * .0215 * 1.55, 1.478, .040]]))[0] for sx in (1, -1)]
