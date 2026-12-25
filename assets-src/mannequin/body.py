"""身体：MakeHuman 底模（CC0）→ 女 1.72、男 1.82 两副，围度对到规格第 3 节；52 根骨头；按角度摆姿势。产物 work/body_f.npz、body_m.npz。
人朝 +Z，左手在 +X，+Y 上，米。骨骼约定同 assets-src/character/body.py：T 字姿势时所有骨头世界旋转为单位阵。"""
import numpy as np, json, os
D = '/content/char/dl/mh/makehuman/data/'; W = '/content/mqb/work/'
F = ['thumb', 'index', 'middle', 'ring', 'pinky']
BONES = [('hips', None), ('spine1', 'hips'), ('spine2', 'spine1'), ('chest', 'spine2'), ('neck', 'chest'), ('head', 'neck')]
for s in 'LR':
    BONES += [(f'clav{s}', 'chest'), (f'uparm{s}', f'clav{s}'), (f'loarm{s}', f'uparm{s}'), (f'hand{s}', f'loarm{s}')]
    for f in F: BONES += [(f'{f}1{s}', f'hand{s}'), (f'{f}2{s}', f'{f}1{s}'), (f'{f}3{s}', f'{f}2{s}')]
    BONES += [(f'thigh{s}', 'hips'), (f'calf{s}', f'thigh{s}'), (f'foot{s}', f'calf{s}'), (f'toe{s}', f'foot{s}')]
NAMES = [b for b, _ in BONES]; IDX = {b: i for i, b in enumerate(NAMES)}; PAR = np.array([-1 if p is None else IDX[p] for _, p in BONES])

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
            for k in range(1, len(a) - 1, 2):   # 多边形拆成四边形（末尾可能退化成三角形）
                i = [0, k, k + 1, min(k + 2, len(a) - 1)]; f.append([a[j] for j in i]); ft.append([b[j] for j in i]); g.append(cur)
    return np.array(v), np.array(vt), np.array(f), np.array(ft), np.array(g)
def tris(f):
    t = np.vstack([f[:, [0, 1, 2]], f[:, [0, 2, 3]]]); return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
def vnormals(v, t):
    n = np.zeros_like(v); m = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); [np.add.at(n, t[:, k], m) for k in range(3)]; return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)

def fk(J, G0, local):
    R = np.zeros((len(NAMES), 3, 3)); P = np.zeros((len(NAMES), 3))
    for i, n in enumerate(NAMES):
        L = local.get(n, np.eye(3)); p = PAR[i]
        if p < 0: R[i] = L; P[i] = J[i] + local.get('_t', np.zeros(3))
        else: R[i] = R[p] @ L; P[i] = P[p] + R[p] @ G0[p].T @ (J[i] - J[p])
    return P, R
def skin(J, G0, x, w, P, R):
    M = np.einsum('bij,bkj->bik', R, G0); y = np.zeros_like(x)
    for b in range(len(NAMES)):
        k = w[:, b] > 0
        if k.any(): y[k] += w[k, b, None] * ((x[k] - J[b]) @ M[b].T + P[b])
    return y
def fingers(s, curl=(14, 22, 14), spread=-4, thumb=(0, 10, 10)):
    """并拢的手指：人偶的手，指缝只留浅沟"""
    L = {}; sx = 1 if s == 'L' else -1
    for k, a in enumerate(F[1:]):
        sp = (1.5 - k) * spread
        for j, d in zip('123', curl): L[a + j + s] = rot([0, 0, 1], -(d + k * 1.5) * sx) @ (rot([0, 1, 0], sp * sx) if j == '1' else np.eye(3))
    L['thumb1' + s] = rot([0, 1, 0], thumb[0] * sx); L['thumb2' + s] = rot([0, 1, 0], thumb[1] * sx); L['thumb3' + s] = rot([0, 1, 0], thumb[2] * sx)
    return L
def arm(s, flex, elbow, abd=7, twist=0, hand=0, clav=0, swing=0):
    """flex 肩前屈；abd 外展；twist 上臂绕自身轴内旋；elbow 屈肘；hand 前臂旋转。胳膊垂下时掌心朝大腿"""
    sx = 1 if s == 'L' else -1; L = {}
    # T 字 → 垂臂：上臂轴 sx*X 转到 -Y，掌心（T 字时朝下）转到朝身体
    down = rot([0, 0, 1], -90 * sx)
    L['uparm' + s] = rot([1, 0, 0], -flex) @ rot([0, 0, 1], abd * sx) @ rot([0, 1, 0], -twist * sx) @ down @ rot([1, 0, 0], 0)
    # 前臂在自己坐标里：肘屈绕 T 字时的 +Y*sx（前臂往前收）
    L['loarm' + s] = rot([0, 1, 0], -elbow * sx) @ rot([1, 0, 0], hand)
    L['clav' + s] = rot([0, 0, 1], clav * sx) @ rot([0, 1, 0], -swing * sx)
    return L
def leg(s, hip, knee, foot=0, abd=2, turn=4, toe=0):
    sx = 1 if s == 'L' else -1
    return {'thigh' + s: rot([1, 0, 0], -hip) @ rot([0, 0, 1], abd * sx) @ rot([0, 1, 0], turn * sx), 'calf' + s: rot([1, 0, 0], knee), 'foot' + s: rot([1, 0, 0], foot), 'toe' + s: rot([1, 0, 0], toe)}

class Body:
    def __init__(s, sex):
        d = np.load(W + f'body_{sex}.npz', allow_pickle=True); s.sex = sex
        for k in d.files: setattr(s, k, d[k])
        s.tri = tris(s.f); s.nb = int(s.nb)
    def pose(s, local, ground=True):
        P, R = fk(s.J, s.G0, local); y = skin(s.J, s.G0, s.v, s.w, P, R); return P, R, y
    def fit(s, path):
        """把一件 MakeHuman 衣物套到这副身体上（原始站姿），返回 (顶点, 面, uv, uv面, 权重)"""
        return fit(path, s.v, s.w)

def fit(path, bv, bw):
    import glob
    m = [p for p in glob.glob(path + '/*.mhclo')][0]; o = None; sc = {}; vs = []; on = False
    for l in open(m, errors='ignore'):
        t = l.split()
        if not t or l[0] == '#': continue
        if t[0] == 'obj_file': o = l.split(None, 1)[1].strip()
        elif t[0] in ('x_scale', 'y_scale', 'z_scale'): sc[t[0][0]] = (int(t[1]), int(t[2]), float(t[3]))
        elif t[0] == 'verts': on = True
        elif t[0] in ('delete_verts', 'weights'): on = False
        elif on:
            try: vs.append([float(x) for x in t])
            except ValueError: on = False
    v, vt, f, ft, g = load_obj(os.path.dirname(m) + '/' + o); y = np.zeros_like(v); w = np.zeros((len(v), bw.shape[1]))
    k = [abs(bv[sc[a][0], i] - bv[sc[a][1], i]) / sc[a][2] if a in sc else .1 for i, a in enumerate('xyz')]
    for i, r in enumerate(vs[:len(v)]):
        if len(r) == 1: y[i] = bv[int(r[0])]; w[i] = bw[int(r[0])]
        else:
            a = [int(q) for q in r[:3]]; b = np.array(r[3:6]); y[i] = b @ bv[a] + np.array(r[6:9]) * k if len(r) >= 9 else b @ bv[a]; w[i] = np.clip(b, 0, None) @ bw[a]
    w /= w.sum(1, keepdims=True) + 1e-12
    return y, f, vt, ft, w

def girth(v, t, y, xmax=None):
    """水平截面凸包周长（量围度）"""
    from scipy.spatial import ConvexHull
    p = []
    for a, b in ((0, 1), (1, 2), (2, 0)):
        u, q = v[t[:, a]], v[t[:, b]]; k = (u[:, 1] - y) * (q[:, 1] - y) < 0; f = ((y - u[k, 1]) / (q[k, 1] - u[k, 1]))[:, None]; p.append(u[k] + f * (q[k] - u[k]))
    p = np.vstack(p)[:, [0, 2]]
    if xmax: p = p[np.abs(p[:, 0]) < xmax]
    return ConvexHull(p).area, np.ptp(p[:, 0]), np.ptp(p[:, 1])

SPEC = dict(f=dict(h=1.72, chest=.83, waist=.62, hip=.88, sh=.39, head=.225, headw=.15), m=dict(h=1.82, chest=.93, waist=.79, hip=.96, sh=.46, head=.235, headw=.155))
def build(sex):
    S = SPEC[sex]; v, vt, f, ft, g = load_obj(D + '3dobjs/base.obj'); T = D + 'targets/macrodetails/'
    def add(p, k):
        for l in open(p + '.target'):
            if l[0] in '#\n': continue
            t = l.split(); v[int(t[0])] += k * np.array([float(x) for x in t[1:4]])
    G = {'m': 'male', 'f': 'female'}[sex]; mu, wt = {'m': (.62, .30), 'f': (.45, .22)}[sex]    # 肌肉、体重（.5 = 平均）
    add(T + f'caucasian-{G}-young', .5); add(T + f'asian-{G}-young', .5)
    for mn, mk in (('minmuscle', max(0, 1 - 2 * mu)), ('averagemuscle', 1 - abs(2 * mu - 1)), ('maxmuscle', max(0, 2 * mu - 1))):
        for wn, wk in (('minweight', max(0, 1 - 2 * wt)), ('averageweight', 1 - abs(2 * wt - 1)), ('maxweight', max(0, 2 * wt - 1))):
            if mk * wk > 0:
                add(T + f'universal-{G}-young-{mn}-{wn}', mk * wk); add(T + f'proportions/{G}-young-{mn}-{wn}-idealproportions', .8 * mk * wk)
    nb = f[g == 'body'].max() + 1; v *= .1; lo, hi = v[:nb, 1].min(), v[:nb, 1].max(); v = (v - [0, lo, 0]) * (S['h'] / (hi - lo))
    rig = json.load(open(D + 'rigs/default.mhskel')); wj = json.load(open(D + 'rigs/default_weights.mhw'))['weights']
    fj = {'thumb': 'finger1', 'index': 'finger2', 'middle': 'finger3', 'ring': 'finger4', 'pinky': 'finger5'}
    def joints(v):
        jp = lambda k: v[rig['joints'][k]].mean(0); hd = lambda b: jp(rig['bones'][b]['head']); J = np.zeros((len(NAMES), 3))
        J[0] = (hd('upperleg01.L') + hd('upperleg01.R')) / 2 + [0, .02, 0]
        for n, b in (('spine1', 'spine05'), ('spine2', 'spine03'), ('chest', 'spine02'), ('neck', 'neck01'), ('head', 'head')): J[IDX[n]] = hd(b)
        for s in 'LR':
            for a, b in (('clav', 'clavicle'), ('uparm', 'upperarm01'), ('loarm', 'lowerarm01'), ('hand', 'wrist'), ('thigh', 'upperleg01'), ('calf', 'lowerleg01'), ('foot', 'foot')): J[IDX[a + s]] = hd(f'{b}.{s}')
            J[IDX['toe' + s]] = hd(f'toe2-1.{s}')
            for a, b in fj.items():
                for k in '123': J[IDX[a + k + s]] = hd(f'{b}-{k}.{s}')
        return J
    def tgt(b):
        s = b[-1] if b.endswith(('.L', '.R')) else ''; n = b[:-2] if s else b
        if n in ('root', 'pelvis', 'spine05'): return 'hips' if n != 'spine05' else 'spine1'
        if n == 'spine04': return 'spine1'
        if n == 'spine03': return 'spine2'
        if n in ('spine02', 'spine01', 'breast'): return 'chest'
        if n.startswith('neck'): return 'neck'
        for p, q in (('clavicle', 'clav'), ('shoulder01', 'clav'), ('upperarm', 'uparm'), ('lowerarm', 'loarm'), ('wrist', 'hand'), ('metacarpal', 'hand'), ('upperleg', 'thigh'), ('lowerleg', 'calf'), ('foot', 'foot'), ('toe', 'toe')):
            if n.startswith(p): return q + s
        for a, bb in fj.items():
            if n.startswith(bb): return a + n[-1] + s
        return 'head'
    w = np.zeros((len(v), len(NAMES)))
    for b, l in wj.items():
        for i, k in l: w[int(i), IDX[tgt(b)]] += k
    w[w.sum(1) == 0, 0] = 1; w /= w.sum(1, keepdims=True); t = tris(f[g == 'body']); J = joints(v)
    # 围度：躯干按高度缩放横截面（胳膊、手跟着肩走，不缩）
    armw = w[:, [i for i, n in enumerate(NAMES) if n[:-1] in ('uparm', 'loarm', 'hand') or any(n.startswith(a) for a in F)]].sum(1)
    def find(J):
        yc = J[IDX['chest'], 1] + (.02 if sex == 'f' else .05); yw = J[IDX['spine2'], 1] * .45 + J[IDX['spine1'], 1] * .55
        ys = np.linspace(J[IDX['hips'], 1] - .1, J[IDX['chest'], 1] - .03, 30); tt = t[(armw[t] < .3).all(1)]; g_ = np.array([girth(v, tt, y)[0] for y in ys]); i = g_[6:].argmin() + 6; j = g_[:12].argmax(); yy = np.linspace(J[IDX['chest'], 1] - .06, J[IDX['chest'], 1] + .12, 16); gg = [girth(v, tt, y)[0] for y in yy]; k = int(np.argmax(gg[:12]))
        return (ys[j], g_[j]), (ys[i], g_[i]), (yy[k], gg[k]), tt
    for it in range(4):
        (yh, gh), (yw, gw), (yc, gc), tt = find(J); a = 1 - np.clip(armw * 1.2, 0, 1); cz = lambda y: np.interp(y, [yh - .3, yh, yw, yc, yc + .15], [0, J[0, 2] - .01, J[IDX['spine2'], 2] + .02, J[IDX['chest'], 2] + .03, J[IDX['neck'], 2]])
        k = np.interp(v[:, 1], [yh - .35, yh, yw, yc, yc + .13], [1, S['hip'] / gh, S['waist'] / gw, S['chest'] / gc, 1]); k = 1 + (k - 1) * a; c = cz(v[:, 1]); v[:, 0] *= k; v[:, 2] = c + (v[:, 2] - c) * k; J = joints(v)
    # 肩宽、头
    sh = abs(J[IDX['uparmL'], 0]) * 2 + (.075 if sex == 'f' else .095); hw = S['sh'] / sh; cl = np.clip((np.abs(v[:, 0]) - .05) / .08, 0, 1) * np.clip((v[:, 1] - yc) / .1 + armw, 0, 1); v[:, 0] += np.sign(v[:, 0]) * (hw - 1) * abs(J[IDX['uparmL'], 0]) * cl; J = joints(v)
    hd = v[:nb][w[:nb, IDX['head']] > .5]; chin = v[:nb][(w[:nb, IDX['head']] > .5) & (np.abs(v[:nb, 0]) < .02) & (v[:nb, 2] > J[IDX['head'], 2] + .03)][:, 1].min(); H = hd[:, 1].max() - chin; k = S['head'] / H; hwk = w[:, IDX['head']][:, None]; c = J[IDX['head']]; v += hwk * (k - 1) * (v - c); J = joints(v)
    lo, hi = v[:nb, 1].min(), v[:nb, 1].max(); v = (v - [0, lo, 0]) * (S['h'] / (hi - lo)); J = joints(v); (yh, gh), (yw, gw), (yc, gc), _ = find(J)
    print(sex, '身高 %.3f 胸 %.3f@%.2f 腰 %.3f@%.2f 臀 %.3f@%.2f' % (np.ptp(v[:nb, 1]), gc, yc, gw, yw, gh, yh), '肩关节宽 %.3f' % (2 * J[IDX['uparmL'], 0]), '头缩放 %.3f' % k)
    print({n: np.round(J[IDX[n]], 3).tolist() for n in ('hips', 'spine1', 'spine2', 'chest', 'neck', 'head', 'uparmL', 'loarmL', 'handL', 'middle3L', 'thighL', 'calfL', 'footL', 'toeL')})
    G0 = np.repeat(np.eye(3)[None], len(NAMES), 0)
    for s, sx in (('L', 1), ('R', -1)):
        X = np.array([sx, 0, 0.]); j = lambda n: J[IDX[n + s]]
        G0[IDX['uparm' + s]] = arc(X, j('loarm') - j('uparm')); G0[IDX['loarm' + s]] = arc(X, j('hand') - j('loarm')); h = arc(X, j('middle1') - j('hand')); G0[IDX['hand' + s]] = h
        for a in F:
            for k in '123': G0[IDX[a + k + s]] = h
        G0[IDX['thigh' + s]] = arc(np.array([0, -1., 0]), j('calf') - j('thigh')); G0[IDX['calf' + s]] = arc(np.array([0, -1., 0]), j('foot') - j('calf'))
    b = g == 'body'
    np.savez(W + f'body_{sex}.npz', J=J, G0=G0, v=v, w=w, nb=nb, f=f[b], ft=ft[b], vt=vt, fall=f, g=g, girth=np.array([[yh, gh], [yw, gw], [yc, gc]]))
if __name__ == '__main__':
    for x in 'fm': build(x)
