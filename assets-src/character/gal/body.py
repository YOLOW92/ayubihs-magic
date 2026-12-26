"""新主角的身体底子：二十四岁成年女性、东亚面孔、匀称偏运动。MakeHuman 底模 + 变形目标（CC0），52 根骨头。
只用成年档（young）的变形目标，不碰 child / baby。产物 /content/gal/work/body.npz，键和 ../body.py 一样，另加分组（见 README.md）。
约定照旧：T 字姿势时所有骨头的世界旋转都是单位阵；人朝 +Z，左手 +X，+Y 向上，米。
腿骨长、踝高、胯高钉死在旧骨架上（动作包按它做的），上身按时装插画的九头身来：头小、躯干短、腰线高、肩窄。直接运行 = 重新生成。"""
import numpy as np, json, os
from scipy.interpolate import PchipInterpolator, RegularGridInterpolator
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import ConvexHull, cKDTree
import scipy.sparse as sp
D = '/content/char/dl/mh/makehuman/data/'; W = os.environ.get('GALW', '/content/gal/work/'); os.makedirs(W, exist_ok=True)
F = ['thumb', 'index', 'middle', 'ring', 'pinky']
BONES = [('hips', None), ('spine1', 'hips'), ('spine2', 'spine1'), ('chest', 'spine2'), ('neck', 'chest'), ('head', 'neck')]
for s in 'LR':
    BONES += [(f'clav{s}', 'chest'), (f'uparm{s}', f'clav{s}'), (f'loarm{s}', f'uparm{s}'), (f'hand{s}', f'loarm{s}')]
    for f in F: BONES += [(f'{f}1{s}', f'hand{s}'), (f'{f}2{s}', f'{f}1{s}'), (f'{f}3{s}', f'{f}2{s}')]
    BONES += [(f'thigh{s}', 'hips'), (f'calf{s}', f'thigh{s}'), (f'foot{s}', f'calf{s}'), (f'toe{s}', f'foot{s}')]
NAMES = [b for b, _ in BONES]; IDX = {b: i for i, b in enumerate(NAMES)}; PAR = np.array([-1 if p is None else IDX[p] for _, p in BONES])
FJ = {'thumb': 'finger1', 'index': 'finger2', 'middle': 'finger3', 'ring': 'finger4', 'pinky': 'finger5'}

# ---- 要调的都在这里 ----
OLD = dict(thigh=.4187, calf=.4291, ankle=.0706, toe=.0280)      # 旧骨架（public/assets/character/model.json）量出来的
SOLE = .026                                                       # 鞋底厚，和旧靴子一样，运行时读 model.json 的 sole
HEADS = 9.; HEIGHT = 1.605; HEAD = HEIGHT / HEADS                 # 几头身、光脚身高、头顶到下巴
WAIST = 1.062                                                     # 腰线高（光脚，最细处）
GIRTH = dict(chest=.775, waist=.570, hip=.832, neck=.238); SHOULDER = .256    # 围度、两侧肩关节的距离
TORSO, CUP = 1.8, 0.                                              # 腰线以上躯干的自然起伏：放回多少（0 = 原来的平支撑面）、底模平胸目标留多少
ARM, HAND = .94, .92                                              # 胳膊整体缩多少、手再缩多少（跟着头和躯干走）
LIMB = dict(arm=([0, .2, .5, 1, 1.25, 1.95, 2.12], [.91, .93, .95, .98, 1.02, 1.12, 1]), leg=([0, .25, .6, .85, 1, 1.12, 1.30, 1.65, 1.9, 2.1], [1, .985, .925, .875, .835, .845, .850, .845, .90, .97]))      # 四肢粗细：沿骨头的位置（0 近端、1 肘膝、2 腕踝）→ 倍数
FOOT = 1.06                                                       # 脚长倍数（底模的脚太小）
MUSCLE, WEIGHT, IDEAL, ASIAN = .52, .43, .45, 1.
FACE = {      # 变形目标 → 用量，* = 左右两边
    'head/head-oval': .55, 'head/head-scale-horiz-decr': .45, 'head/head-scale-depth-incr': .10, 'forehead/forehead-scale-vert-decr': .35,
    'eyes/*-eye-scale-incr': .75, 'eyes/*-eye-height2-incr': .30, 'eyes/*-eye-epicanthus-in': .40, 'eyes/*-eye-push1-out': .25, 'eyes/*-eye-trans-in': .35, 'eyebrows/eyebrows-angle-up': .50,
    'nose/nose-scale-depth-decr': .30, 'nose/nose-scale-horiz-decr': .35, 'nose/nose-width1-decr': .10, 'nose/nose-width2-decr': .20, 'nose/nose-width3-decr': .25, 'nose/nose-point-up': .20, 'nose/nose-hump-decr': .20,
    'mouth/mouth-scale-depth-decr': .40, 'mouth/mouth-upperlip-volume-decr': .55, 'mouth/mouth-lowerlip-volume-decr': .40, 'mouth/mouth-lowerlip-height-decr': .20, 'mouth/mouth-cupidsbow-incr': .30, 'mouth/mouth-angles-up': .50,
    'chin/chin-width-decr': .45, 'chin/chin-bones-decr': .50, 'chin/chin-triangle': .10, 'chin/chin-prominent-incr': .10, 'cheek/*-cheek-bones-decr': .10, 'cheek/*-cheek-trans-up': .30,
    'armslegs/*-hand-fingers-length-incr': .35, 'armslegs/*-hand-fingers-diameter-decr': .45,      # 手指修长一点
    'expression/units/asian/mouth-corner-puller': .18, 'expression/units/asian/mouth-compression': .10,      # 平时就带一点笑意
}
FACE = {k: v for k, v in {**FACE, **json.loads(os.environ.get('FACE', '{}'))}.items() if v}
# ------------------------

def rot(axis, deg):
    a = np.asarray(axis, float); a = a / np.linalg.norm(a); t = np.radians(deg); K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(t) * K + (1 - np.cos(t)) * K @ K
def arc(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); c = np.cross(a, b); s = np.linalg.norm(c)
    return np.eye(3) if s < 1e-8 else rot(c, np.degrees(np.arctan2(s, a @ b)))
def load_obj(p):
    v, vt, f, ft, g = [], [], [], [], []; cur = ''
    for l in open(p, errors='ignore'):
        t = l.split()
        if not t: continue
        if t[0] == 'v': v.append([float(x) for x in t[1:4]])
        elif t[0] == 'vt': vt.append([float(x) for x in t[1:3]])
        elif t[0] == 'g': cur = ' '.join(t[1:])
        elif t[0] == 'f':
            q = [x.split('/') for x in t[1:]]; a = [int(x[0]) - 1 for x in q]; b = [int(x[1]) - 1 if len(x) > 1 and x[1] else 0 for x in q]
            f.append(a if len(a) == 4 else a + [a[-1]]); ft.append(b if len(b) == 4 else b + [b[-1]]); g.append(cur)
    return np.array(v), np.array(vt), np.array(f), np.array(ft), np.array(g)
def pose(J, G0, x, w, local):
    """local: 骨名 -> 相对 T 字姿势的局部旋转。返回 (关节位置, 世界旋转, 顶点)。和 ../body.py 同一个函数"""
    R = np.zeros((len(NAMES), 3, 3)); P = np.zeros((len(NAMES), 3))
    for i, n in enumerate(NAMES):
        L = local.get(n, np.eye(3)); p = PAR[i]
        if p < 0: R[i] = L; P[i] = J[i] + local.get('_t', np.zeros(3))
        else: R[i] = R[p] @ L; P[i] = P[p] + R[p] @ G0[p].T @ (J[i] - J[p])
    M = np.einsum('bij,bkj->bik', R, G0); y = np.zeros_like(x)
    for b in range(len(NAMES)):
        k = w[:, b] > 0
        if k.any(): y[k] += w[k, b, None] * ((x[k] - J[b]) @ M[b].T + P[b])
    return P, R, y
def tris(f):
    t = np.vstack([f[:, [0, 1, 2]], f[:, [0, 2, 3]]]); return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
def lap(t, n):
    """均匀拉普拉斯平均矩阵"""
    e = np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); e = np.vstack([e, e[:, ::-1]]); A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr(); A.data[:] = 1; return sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
def rest(arm=66., elbow=22.):
    """立裁姿势：手臂垂下略外张，肘微屈，手指微曲（和 ../coat.py 的 locals_ 一样）"""
    L = {}
    for s, sx in (('L', 1), ('R', -1)):
        L['uparm' + s] = rot([0, 0, 1], -arm * sx) @ rot([1, 0, 0], 8); L['loarm' + s] = rot([0, 1, 0], -elbow * sx); L['clav' + s] = rot([0, 0, 1], -3 * sx * (arm - 45) / 21)
        L['thigh' + s] = rot([0, 0, 1], 3.5 * sx); L['foot' + s] = rot([0, 0, 1], -3.5 * sx)
        for a in F[1:]:
            for k, d in (('1', 16), ('2', 24), ('3', 14)): L[a + k + s] = rot([0, 0, 1], -d * sx)
        L['thumb2' + s] = rot([0, 1, 0], 10 * sx)
    return L
def girth(v, t, y):
    """水平截面凸包周长"""
    p = []
    for a, b in ((0, 1), (1, 2), (2, 0)):
        u, q = v[t[:, a]], v[t[:, b]]; k = (u[:, 1] - y) * (q[:, 1] - y) < 0; f = ((y - u[k, 1]) / (q[k, 1] - u[k, 1]))[:, None]; p.append(u[k] + f * (q[k] - u[k]))
    return ConvexHull(np.vstack(p)[:, [0, 2]]).area

_T = {}
def target(p):
    if p not in _T:
        r = [l.split() for l in open(D + 'targets/' + p + '.target') if l[0] not in '#\n']; _T[p] = (np.array([int(t[0]) for t in r], int), np.array([[float(x) for x in t[1:4]] for t in r]).reshape(-1, 3))
    return _T[p]

def bone_of(b):
    s = b[-1] if b.endswith(('.L', '.R')) else ''; n = b[:-2] if s else b
    if n in ('root', 'pelvis'): return 'hips'
    if n in ('spine05', 'spine04'): return 'spine1'
    if n == 'spine03': return 'spine2'
    if n in ('spine02', 'spine01', 'breast'): return 'chest'
    if n.startswith('neck'): return 'neck'
    for p, q in (('clavicle', 'clav'), ('shoulder01', 'clav'), ('upperarm', 'uparm'), ('lowerarm', 'loarm'), ('wrist', 'hand'), ('metacarpal', 'hand'), ('upperleg', 'thigh'), ('lowerleg', 'calf'), ('foot', 'foot'), ('toe', 'toe')):
        if n.startswith(p): return q + s
    for a, bb in FJ.items():
        if n.startswith(bb): return a + n[-1] + s
    return 'head'

def build():
    v, vt, f, ft, g = load_obj(D + '3dobjs/base.obj'); nb = int(f[g == 'body'].max()) + 1; t = tris(f[g == 'body'])
    def add(p, k):
        for q in ([p.replace('*', 'l'), p.replace('*', 'r')] if '*' in p else [p]): i, d = target(q); v[i] += k * d
    # 体型
    for mn, mk in (('minmuscle', max(0, 1 - 2 * MUSCLE)), ('averagemuscle', 1 - abs(2 * MUSCLE - 1)), ('maxmuscle', max(0, 2 * MUSCLE - 1))):
        for wn, wk in (('minweight', max(0, 1 - 2 * WEIGHT)), ('averageweight', 1 - abs(2 * WEIGHT - 1)), ('maxweight', max(0, 2 * WEIGHT - 1))):
            if mk * wk > 0: add(f'macrodetails/universal-female-young-{mn}-{wn}', mk * wk); add(f'macrodetails/proportions/female-young-{mn}-{wn}-idealproportions', IDEAL * mk * wk)
    add('breast/female-young-averagemuscle-averageweight-mincup-averagefirmness', .8)      # 胸部收平一些，穿制服不突出
    add('macrodetails/asian-female-young', ASIAN); add('macrodetails/caucasian-female-young', 1 - ASIAN)
    for p, k in FACE.items(): add(p, k)
    raw = v[:nb].copy(); v *= .1; lo, hi = v[:nb, 1].min(), v[:nb, 1].max(); v = (v - [0, lo, 0]) * (HEIGHT / (hi - lo))
    # 权重
    rig = json.load(open(D + 'rigs/default.mhskel')); wj = json.load(open(D + 'rigs/default_weights.mhw'))['weights']
    w = np.zeros((len(v), len(NAMES))); fine = {}
    for b, l in wj.items():
        a = np.zeros(len(v))
        for i, k in l: w[int(i), IDX[bone_of(b)]] += k; a[int(i)] = k
        fine[b] = a
    # 关节小方块没有权重，按名字归到骨头上，缩放时才会跟着走；剩下的辅助面取最近的身体点
    for n in np.unique(g):
        if n.startswith('joint-'):
            m = n[6:]; s = m[0].upper() if m[:2] in ('l-', 'r-') else ''; m = m[2:] if s else m; b = 'hips'
            for a, c in (('shoulder', 'uparm'), ('elbow', 'loarm'), ('hand', 'hand'), ('clavicle', 'clav'), ('scapula', 'clav'), ('head', 'head'), ('jaw', 'head'), ('mouth', 'head'), ('tongue', 'head'), ('eye', 'head'), ('upperlid', 'head'), ('lowerlid', 'head'), ('neck', 'neck'), ('upper-leg', 'thigh'), ('knee', 'calf'), ('ankle', 'foot'), ('foot', 'foot'), ('toe', 'toe')):
                if m.startswith(a): b = c + (s if c not in ('head', 'neck') else ''); break
            if m.startswith('finger'): q = m.split('-'); b = F[int(q[1]) - 1] + str(min(3, int(q[2]))) + s
            i = np.unique(f[g == n]); w[i] = 0; w[i, IDX[b]] = 1
    z = np.where(w.sum(1) == 0)[0]; w[z] = w[:nb][cKDTree(v[:nb]).query(v[z])[1]]; w /= w.sum(1, keepdims=True)
    gw = lambda *p: w[:, [i for i, n in enumerate(NAMES) if n.startswith(p)]].sum(1)
    def joints(v):
        hd = lambda b: v[rig['joints'][rig['bones'][b]['head']]].mean(0); J = np.zeros((len(NAMES), 3))
        J[0] = (hd('upperleg01.L') + hd('upperleg01.R')) / 2 + [0, .02, 0]
        for n, b in (('spine1', 'spine05'), ('spine2', 'spine03'), ('chest', 'spine02'), ('neck', 'neck01'), ('head', 'head')): J[IDX[n]] = hd(b)
        for s in 'LR':
            for a, b in (('clav', 'clavicle'), ('uparm', 'upperarm01'), ('loarm', 'lowerarm01'), ('hand', 'wrist'), ('thigh', 'upperleg01'), ('calf', 'lowerleg01'), ('foot', 'foot')): J[IDX[a + s]] = hd(f'{b}.{s}')
            J[IDX['toe' + s]] = hd(f'toe2-1.{s}')
            for a, b in FJ.items():
                for k in '123': J[IDX[a + k + s]] = hd(f'{b}-{k}.{s}')
        return J
    armw = gw('uparm', 'loarm', 'hand', *F); tt = t[(armw[t] < .3).all(1)]; jt = lambda J, n: J[IDX[n]]; ln = lambda J, a, b: np.linalg.norm(jt(J, a) - jt(J, b))
    def chin(v, J):
        k = (w[:nb, IDX['head']] > .5) & (np.abs(v[:nb, 0]) < .02) & (v[:nb, 2] > jt(J, 'head')[2] + .03); return v[:nb][k][:, 1].min()
    def meas(v, J):
        yh, y1, y2, yc = jt(J, 'hips')[1], jt(J, 'spine1')[1], jt(J, 'spine2')[1], jt(J, 'chest')[1]
        a = np.linspace(yh - .14, yh, 15); ga = [girth(v, tt, y) for y in a]; b = np.linspace(y1 + .06, yc, 15); gb = [girth(v, tt, y) for y in b]; c = np.linspace(yc + .06, yc + .17, 12); gc = [girth(v, tt, y) for y in c]
        i, j, k = int(np.argmax(ga)), int(np.argmin(gb)), int(np.argmax(gc)); return (a[i], ga[i]), (b[j], gb[j]), (c[k], gc[k])
    # 衣服底下的躯干抹平（胸口、肚脐、胯部的细节全去掉，只当衣服的支撑面用）
    J = joints(v); hy, ny = jt(J, 'hips')[1], jt(J, 'neck')[1]; y = v[:nb, 1]; sm = lambda a: (lambda t: t * t * (3 - 2 * t))(np.clip(a, 0, 1)); m = sm((y - (hy - .30)) / .10) * sm((ny - .115 - y) / .05) * (1 - sm(armw[:nb] * 2)); A = lap(t, nb); x = v[:nb].copy(); x0_ = x.copy()
    for i in range(90): x += m[:, None] * (.62 * (A @ x - x)); x += m[:, None] * (-.60 * (A @ x - x))
    # 躯干前后再按"方位角 × 高度"的平均半径重做一遍：只留平缓的整体起伏，局部的凸点一个不留
    c0 = np.array([0, jt(J, 'spine2')[2] + .01]); q = t[(armw[t] < .3).all(1)]; rs = np.random.default_rng(1); ar = np.linalg.norm(np.cross(x[q[:, 1]] - x[q[:, 0]], x[q[:, 2]] - x[q[:, 0]]), axis=1); k = rs.choice(len(q), 60000, p=ar / ar.sum()); u = rs.dirichlet([1, 1, 1], 60000); k_ = k; s_ = (x[q[k]] * u[..., None]).sum(1); s_ = s_[(s_[:, 1] > hy - .10) & (s_[:, 1] < ny)]
    cyl = lambda p: (np.arctan2(p[:, 0], p[:, 2] - c0[1]), p[:, 1], np.hypot(p[:, 0], p[:, 2] - c0[1])); th, yy, r = cyl(s_); H, a_, b_ = np.histogram2d(yy, th, [np.arange(hy - .10, ny, .01), np.linspace(-np.pi, np.pi, 91)], weights=r); N = np.histogram2d(yy, th, [a_, b_])[0]
    gf = lambda a: gaussian_filter1d(gaussian_filter1d(a, 3.2, axis=1, mode='wrap'), 3.0, axis=0, mode='nearest'); R = gf(H) / (gf(N) + 1e-9); ca, cb = (a_[1:] + a_[:-1]) / 2, (b_[1:] + b_[:-1]) / 2; R = np.hstack([R[:, -1:], R, R[:, :1]]); cb = np.concatenate([[cb[0] - 2 * np.pi / 90], cb, [cb[-1] + 2 * np.pi / 90]])
    th, yy, r = cyl(x); r2 = RegularGridInterpolator((ca, cb), R)(np.stack([np.clip(yy, ca[0], ca[-1]), th], 1)); k = 1 + (r2 / np.maximum(r, 1e-6) - 1) * m * sm((y - (hy - .02)) / .06) * sm((ny - .10 - y) / .07); x[:, 0] *= k; x[:, 2] = c0[1] + (x[:, 2] - c0[1]) * k
    # 自然起伏：同一套方位角 × 高度的平均半径，抹得轻一点、平胸目标少用一点，和上面那张支撑面的差记下来，最后只加在腰线以上（关节、腰胯腿一点不动）
    i_, d_ = target('breast/female-young-averagemuscle-averageweight-mincup-averagefirmness'); xn = np.zeros((len(v), 3)); xn[:nb] = x0_; xn[i_] += (CUP - .8) * d_ * .1 * HEIGHT / (hi - lo); xn = xn[:nb]; s2 = (xn[q[k_]] * u[..., None]).sum(1); s2 = s2[(s2[:, 1] > hy - .10) & (s2[:, 1] < ny)]
    t2, y2_, r_ = cyl(s2); H2, N2 = np.histogram2d(y2_, t2, [a_, b_], weights=r_)[0], np.histogram2d(y2_, t2, [a_, b_])[0]; g2 = lambda a: gaussian_filter1d(gaussian_filter1d(a, 2.4, axis=1, mode='wrap'), 2.0, axis=0, mode='nearest'); Rn = g2(H2) / (g2(N2) + 1e-9); Rn = np.hstack([Rn[:, -1:], Rn, Rn[:, :1]]); th, yy, _ = cyl(x0_); dr = RegularGridInterpolator((ca, cb), np.hstack([(lambda a: np.hstack([a[:, -1:], a, a[:, :1]]))(gaussian_filter1d((Rn - R)[:, 1:-1], 3.5, axis=1, mode='wrap'))]))(np.stack([np.clip(yy, ca[0], ca[-1]), th], 1)) * sm((ny - .06 - yy) / .07) * (1 - sm(armw[:nb] * 1.6))
    v[:nb] = x
    for it in range(8):
        # 围度：躯干按高度缩放横截面，胳膊不动
        J = joints(v); (yh, gh), _, (yc, gc) = meas(v, J); yw = WAIST + v[:nb, 1].min(); gwst = girth(v, tt, yw); a = 1 - np.clip(armw * 1.2, 0, 1)
        kk = PchipInterpolator([0, yh - .33, yh, yw, yc, yc + .13, 2.2], [1, 1, GIRTH['hip'] / gh, GIRTH['waist'] / gwst, GIRTH['chest'] / gc, 1, 1])(v[:, 1]); kk = 1 + (kk - 1) * a
        cz = np.interp(v[:, 1], [yh - .3, yh, yw, yc, yc + .15], [0, J[0, 2] - .01, jt(J, 'spine2')[2] + .02, jt(J, 'chest')[2] + .03, jt(J, 'neck')[2]]); v[:, 0] *= kk; v[:, 2] = cz + (v[:, 2] - cz) * kk
        # 肩宽
        J = joints(v); ws = 2 * jt(J, 'uparmL')[0]; cl = np.clip((np.abs(v[:, 0]) - .05) / .08, 0, 1) * np.clip((v[:, 1] - yc) / .1 + armw, 0, 1); v[:, 0] += np.sign(v[:, 0]) * (SHOULDER - ws) / 2 * cl
        # 脖子粗细：绕颈骨轴线收
        J = joints(v); a_, b_ = jt(J, 'neck'), jt(J, 'head'); tn = t[(w[t, IDX['neck']] > .35).all(1)]; kn = GIRTH['neck'] / girth(v, tn, a_[1] + .35 * (b_[1] - a_[1])); ax = a_ + (b_ - a_) * ((v[:, 1:2] - a_[1]) / (b_[1] - a_[1])); q_ = w[:, IDX['neck']] * (kn - 1); v[:, 0] += q_ * (v[:, 0] - ax[:, 0]); v[:, 2] += q_ * (v[:, 2] - ax[:, 2])
        # 头大小：绕头骨关节缩放
        J = joints(v); H = v[:nb, 1].max() - chin(v, J); v += w[:, IDX['head']][:, None] * (HEAD / H - 1) * (v - jt(J, 'head'))
        # 腿：踝、膝、髋的高度对到旧骨架的骨长（竖直方向平滑拉伸），上身把身高补齐
        J = joints(v); lo = v[:nb, 1].min(); y0, y1, y2 = (jt(J, n)[1] - lo for n in ('footL', 'calfL', 'thighL')); top = v[:nb, 1].max() - lo
        hz = lambda a, b: np.hypot(*(jt(J, a) - jt(J, b))[[0, 2]]); k1 = OLD['ankle']; k2 = k1 + np.sqrt(OLD['calf'] ** 2 - hz('calfL', 'footL') ** 2); k3 = k2 + np.sqrt(OLD['thigh'] ** 2 - hz('thighL', 'calfL') ** 2)
        ys = jt(J, 'chest')[1] - lo; ny = jt(J, 'neck')[1] - lo; k5 = HEIGHT - (top - ny); r = (k5 - k3) / (ny - y2); q = PchipInterpolator([-.05, 0, y0, y1, y2, y2 + .10, ny, top, top + .3], [-.05, 0, k1, k2, k3, k3 + .10 * r, k5, HEIGHT, HEIGHT + .3])
        # 手臂跟着肩关节平移，不跟着拉长
        yy = v[:, 1] - lo; ya = jt(J, 'uparmL')[1] - lo; dy = q(yy) - yy; da = float(q(ya)) - ya; v[:, 1] = yy + dy * (1 - armw) + da * armw
    c_ = np.stack([v[:nb, 0], 0 * v[:nb, 0], v[:nb, 2] - jt(joints(v), 'spine2')[2] - .01], 1); v[:nb] += c_ / (np.linalg.norm(c_, axis=1, keepdims=True) + 1e-9) * (TORSO * dr * sm((v[:nb, 1] - v[:nb, 1].min() - WAIST - .045) / .07))[:, None]
    # 胳膊和手按比例缩（绕肩、绕腕），四肢粗细、脚长
    for s_ in 'LR': J = joints(v); v += gw('uparm' + s_, 'loarm' + s_, 'hand' + s_, *[a + n + s_ for a in F for n in '123'])[:, None] * (ARM - 1) * (v - jt(J, 'uparm' + s_)); J = joints(v); v += gw('hand' + s_, *[a + n + s_ for a in F for n in '123'])[:, None] * (HAND - 1) * (v - jt(J, 'hand' + s_))
    J = joints(v)
    for s_, sx in (('L', 1), ('R', -1)):
        for ch, key, ws in ((('uparm', 'loarm', 'hand'), 'arm', gw('uparm' + s_, 'loarm' + s_, 'hand' + s_)), (('thigh', 'calf', 'foot'), 'leg', gw('thigh' + s_, 'calf' + s_, 'foot' + s_))):
            a, b, c = (jt(J, n + s_) for n in ch); u = np.clip((v - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); z = (v - b) @ (c - b) / ((c - b) @ (c - b)); q = np.where(z > 0, 1 + z, u); base = np.where((z > 0)[:, None], b + (c - b) * z[:, None], a + (b - a) * u[:, None]); k = 1 + (np.interp(q, *LIMB[key]) - 1) * ws; v = base + (v - base) * k[:, None]
        k = 1 + (FOOT - 1) * gw('foot' + s_, 'toe' + s_); a = jt(J, 'foot' + s_); v[:, 2] = a[2] + (v[:, 2] - a[2]) * k; v[:, 0] = a[0] + (v[:, 0] - a[0]) * (1 + (k - 1) * .5)
    J = joints(v); J[[n[-1] not in 'LR' for n in NAMES], 0] = 0
    v[:, 2] += -.00328 - J[0, 2]; J[:, 2] += -.00328 - J[0, 2]       # 前后位置对到旧骨架
    G0 = np.repeat(np.eye(3)[None], len(NAMES), 0)
    for s, sx in (('L', 1), ('R', -1)):
        X = np.array([sx, 0, 0.]); j = lambda n: J[IDX[n + s]]
        G0[IDX['uparm' + s]] = arc(X, j('loarm') - j('uparm')); G0[IDX['loarm' + s]] = arc(X, j('hand') - j('loarm')); h = arc(X, j('middle1') - j('hand')); G0[IDX['hand' + s]] = h
        for a in F:
            for k in '123': G0[IDX[a + k + s]] = h
        G0[IDX['thigh' + s]] = arc(np.array([0, -1., 0]), j('calf') - j('thigh')); G0[IDX['calf' + s]] = arc(np.array([0, -1., 0]), j('foot') - j('calf'))
    P, R, yp = pose(J, G0, v, w, rest()); dy = yp[:nb, 1].min(); yp[:, 1] -= dy; P[:, 1] -= dy
    (yh, gh), (yw, gwst), (yc, gc) = meas(v, J); lg = t[(gw('thighL', 'calfL')[t] > .5).all(1)]; cy = [y for y in np.arange(.70, .95, .002) if girth(v, tt, y) and len(np.unique(np.sign(v[:nb][np.abs(v[:nb, 1] - y) < .006][np.abs(v[:nb][np.abs(v[:nb, 1] - y) < .006][:, 0]) < .012, 0])))]; H = v[:nb, 1].max() - chin(v, J)
    print('身高 %.3f 头 %.3f = %.2f 头身 | 胸 %.3f@%.2f 腰 %.3f@%.2f 臀 %.3f@%.2f | 肩关节宽 %.3f | 胯下 %.3f = 总高的 %.3f' % (np.ptp(v[:nb, 1]), H, np.ptp(v[:nb, 1]) / H, gc, yc, gwst, yw, gh, yh, 2 * J[IDX['uparmL'], 0], cy[0] if cy else 0, (cy[0] if cy else 0) / HEIGHT))
    print('大腿 %.4f 小腿 %.4f 踝高 %.4f 趾高 %.4f 胯高 %.4f（旧 .4187 .4291 .0706 .0280 .9368）上臂 %.3f 前臂 %.3f 手 %.3f' % (ln(J, 'thighL', 'calfL'), ln(J, 'calfL', 'footL'), P[IDX['footL'], 1], P[IDX['toeL'], 1], P[0, 1], ln(J, 'uparmL', 'loarmL'), ln(J, 'loarmL', 'handL'), ln(J, 'handL', 'middle1L')))
    k = w[:nb, IDX['head']] > .99; a, c = raw[k] - raw[k].mean(0), v[:nb][k] - v[:nb][k].mean(0); headk = float((a * c).sum() / (a * a).sum())      # 底模单位 → 成品头部的比例，表情目标乘它就能直接加到 v0 上
    b = g == 'body'
    np.savez(W + 'body.npz', J0=J, G0=G0, v0=v, w=w, P=P, R=R, y=yp, nb=nb, f=f[b], ft=ft[b], vt=vt, fall=f, ftall=ft, g=g, names=np.array(NAMES), par=PAR, sole=SOLE, headk=headk, fine=np.stack(list(fine.values()), 1).astype(np.float32), finen=np.array(list(fine)))
if __name__ == '__main__':
    build()
