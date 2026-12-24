"""人体基础：MakeHuman 底模 + 变形目标（CC0），合并成 52 根骨头，摆成垂臂的立裁姿势。产物 work/body.npz。
骨骼约定：T 字姿势时所有骨头的世界旋转都是单位阵，动捕（同样是 T 字零姿势）的局部旋转可以直接用。人朝 +Z，左手在 +X。"""
import numpy as np, json, os
D = '/content/char/dl/mh/makehuman/data/'; W = '/content/char/work/'; os.makedirs(W, exist_ok=True)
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
    for l in open(p):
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
    """local: 骨名 -> 相对 T 字姿势的局部旋转。返回 (关节位置, 世界旋转, 顶点)"""
    R = np.zeros((len(NAMES), 3, 3)); P = np.zeros((len(NAMES), 3))
    for i, n in enumerate(NAMES):
        L = local.get(n, np.eye(3)); p = PAR[i]
        if p < 0: R[i] = L; P[i] = J[i] + local.get('_t', np.zeros(3))
        else: R[i] = R[p] @ L; P[i] = P[p] + R[p] @ G0[p].T @ (J[i] - J[p])
    M = np.einsum('bij,bkj->bik', R, G0)   # 绑定姿势 -> 当前
    y = np.zeros_like(x)
    for b in range(len(NAMES)):
        k = w[:, b] > 0
        if k.any(): y[k] += w[k, b, None] * ((x[k] - J[b]) @ M[b].T + P[b])
    return P, R, y

if __name__ == '__main__':
    v, vt, f, ft, g = load_obj(D + '3dobjs/base.obj'); T = D + 'targets/macrodetails/'
    def add(name, k):
        for l in open(T + name + '.target'):
            if l[0] in '#\n': continue
            t = l.split(); v[int(t[0])] += k * np.array([float(x) for x in t[1:4]])
    M = .72                                   # 偏男性的中性身材
    for s, k in (('male', M), ('female', 1 - M)):
        add(f'universal-{s}-young-averagemuscle-averageweight', k); add(f'asian-{s}-young', .6 * k); add(f'caucasian-{s}-young', .4 * k)
        add(f'proportions/{s}-young-averagemuscle-averageweight-idealproportions', .45 * k)
    nb = f[g == 'body'].max() + 1; v *= .1
    lo, hi = v[:nb, 1].min(), v[:nb, 1].max(); S = 1.73 / (hi - lo); v = (v - [0, lo, 0]) * S; print('身高', (hi - lo) * S, '身体顶点', nb)
    rig = json.load(open(D + 'rigs/default.mhskel')); wj = json.load(open(D + 'rigs/default_weights.mhw'))['weights']
    jp = lambda k: v[rig['joints'][k]].mean(0)
    hd = lambda b: jp(rig['bones'][b]['head']); tl = lambda b: jp(rig['bones'][b]['tail'])
    J = np.zeros((len(NAMES), 3)); src = {}
    J[0] = (hd('upperleg01.L') + hd('upperleg01.R')) / 2 + [0, .02, 0]
    sp = [hd('spine05'), hd('spine03'), hd('spine02')]
    for i, n in enumerate(['spine1', 'spine2', 'chest']): J[IDX[n]] = sp[i]
    J[IDX['neck']] = hd('neck01'); J[IDX['head']] = hd('head')
    fj = {'thumb': 'finger1', 'index': 'finger2', 'middle': 'finger3', 'ring': 'finger4', 'pinky': 'finger5'}
    for s in 'LR':
        for a, b in (('clav', 'clavicle'), ('uparm', 'upperarm01'), ('loarm', 'lowerarm01'), ('hand', 'wrist'), ('thigh', 'upperleg01'), ('calf', 'lowerleg01'), ('foot', 'foot')): J[IDX[a + s]] = hd(f'{b}.{s}')
        J[IDX['toe' + s]] = hd(f'toe2-1.{s}')
        for a, b in fj.items():
            for k in '123': J[IDX[a + k + s]] = hd(f'{b}-{k}.{s}')
    def tgt(b):
        s = b[-1] if b.endswith(('.L', '.R')) else ''
        n = b[:-2] if s else b
        if n in ('root', 'pelvis', 'spine05'): return 'hips' if n != 'spine05' else 'spine1'
        if n == 'spine04': return 'spine1'
        if n == 'spine03': return 'spine2'
        if n in ('spine02', 'spine01', 'breast'): return 'chest'
        if n.startswith('neck'): return 'neck'
        if n in ('clavicle', 'shoulder01'): return 'clav' + s
        if n.startswith('upperarm'): return 'uparm' + s
        if n.startswith('lowerarm'): return 'loarm' + s
        if n == 'wrist' or n.startswith('metacarpal'): return 'hand' + s
        if n.startswith('upperleg'): return 'thigh' + s
        if n.startswith('lowerleg'): return 'calf' + s
        if n == 'foot': return 'foot' + s
        if n.startswith('toe'): return 'toe' + s
        for a, bb in fj.items():
            if n.startswith(bb): return a + n[-1] + s
        return 'head'
    w = np.zeros((len(v), len(NAMES)))
    for b, l in wj.items():
        for i, k in l: w[int(i), IDX[tgt(b)]] += k
    w[w.sum(1) == 0, 0] = 1; w /= w.sum(1, keepdims=True)
    # 每根骨头在 MakeHuman 原姿势里的世界旋转（相对 T 字）
    G0 = np.repeat(np.eye(3)[None], len(NAMES), 0)
    for s, sx in (('L', 1), ('R', -1)):
        X = np.array([sx, 0, 0.]); j = lambda n: J[IDX[n + s]]
        G0[IDX['clav' + s]] = np.eye(3)
        G0[IDX['uparm' + s]] = arc(X, j('loarm') - j('uparm')); G0[IDX['loarm' + s]] = arc(X, j('hand') - j('loarm'))
        h = arc(X, j('middle1') - j('hand')); G0[IDX['hand' + s]] = h
        for a in F:
            for k in '123': G0[IDX[a + k + s]] = h
        G0[IDX['thigh' + s]] = arc(np.array([0, -1., 0]), j('calf') - j('thigh')); G0[IDX['calf' + s]] = arc(np.array([0, -1., 0]), j('foot') - j('calf'))
    # 立裁姿势：手臂自然下垂略外张，肘微屈，手指微曲
    L = {}
    for s, sx in (('L', 1), ('R', -1)):
        L['uparm' + s] = rot([0, 0, 1], -66 * sx) @ rot([1, 0, 0], 8); L['loarm' + s] = rot([0, 1, 0], -22 * sx); L['clav' + s] = rot([0, 0, 1], -3 * sx)
        L['thigh' + s] = rot([0, 0, 1], 3.5 * sx); L['calf' + s] = np.eye(3); L['foot' + s] = rot([0, 0, 1], -3.5 * sx)
        for a in F[1:]:
            for k, d in (('1', 16), ('2', 24), ('3', 14)): L[a + k + s] = rot([0, 0, 1], -d * sx)
        L['thumb2' + s] = rot([0, 1, 0], 10 * sx)
    P, R, y = pose(J, G0, v, w, L); dy = y[:nb, 1].min(); y[:, 1] -= dy; P[:, 1] -= dy
    print({n: np.round(P[IDX[n]], 3).tolist() for n in ('hips', 'spine1', 'spine2', 'chest', 'neck', 'head', 'uparmL', 'loarmL', 'handL', 'thighL', 'calfL', 'footL', 'toeL')})
    b = g == 'body'
    np.savez(W + 'body.npz', J0=J, G0=G0, v0=v, w=w, P=P, R=R, y=y, nb=nb, f=f[b], ft=ft[b], vt=vt, fall=f, g=g, names=np.array(NAMES), par=PAR)
