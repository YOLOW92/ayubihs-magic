"""给衣服、头发、脸几位用的接口：身体、分组、姿势、贴合社区素材。用法见 README.md。
from lib import *;  B = Body();  P, R, y = B.pose(POSES['rest']());  头皮点 = y[B.groups['scalp']]"""
from body import *
def vnormals(v, t):
    n = np.zeros((len(v), 3)); m = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); [np.add.at(n, t[:, k], m) for k in range(3)]; return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
def norm(v): return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)
smooth = lambda a: (lambda t: t * t * (3 - 2 * t))(np.clip(a, 0, 1))

def fit(path, bv, bw):
    """MakeHuman 社区的 .mhclo 素材（眼球、眉毛、睫毛、鞋……）贴到身体上。返回 (顶点（未摆姿势）, 面, uv, uv 面, 骨头权重)"""
    o = None; sc = {}; vs = []; on = False
    for l in open(path, errors='ignore'):
        t = l.split()
        if not t or l[0] == '#': continue
        if t[0] == 'obj_file': o = l.split(None, 1)[1].strip()
        elif t[0] in ('x_scale', 'y_scale', 'z_scale'): sc[t[0][0]] = (int(t[1]), int(t[2]), float(t[3]))
        elif t[0] == 'verts': on = True
        elif t[0] in ('delete_verts', 'weights'): on = False
        elif on:
            try: vs.append([float(x) for x in t])
            except ValueError: on = not vs      # 有的文件在顶点表前面夹一行 material
    v, vt, f, ft, g = load_obj(os.path.dirname(path) + '/' + o); y = np.zeros_like(v); w = np.zeros((len(v), bw.shape[1]))
    k = np.array([abs(bv[sc[a][0], i] - bv[sc[a][1], i]) / sc[a][2] if a in sc else .1 for i, a in enumerate('xyz')])
    for i, r in enumerate(vs[:len(v)]):
        if len(r) == 1: y[i] = bv[int(r[0])]; w[i] = bw[int(r[0])]
        else: a = [int(q) for q in r[:3]]; b = np.array(r[3:6]); y[i] = b @ bv[a] + (np.array(r[6:9]) * k if len(r) >= 9 else 0); w[i] = np.clip(b, 0, None) @ bw[a]
    return y, f, vt, ft, w / (w.sum(1, keepdims=True) + 1e-12)

def arm(s, flex=0, elbow=10, abd=8, hand=0):
    """上臂从垂下算起：flex 前抬、abd 外展、elbow 屈肘、hand 前臂自转（度）"""
    sx = 1 if s == 'L' else -1
    return {'uparm' + s: rot([1, 0, 0], -flex) @ rot([0, 0, 1], -(90 - abd) * sx), 'loarm' + s: rot([0, 1, 0], -elbow * sx) @ rot([1, 0, 0], hand), 'clav' + s: rot([0, 0, 1], max(0, abd - 60) * .3 * sx)}
def leg(s, hip=0, knee=0, foot=0, abd=2, turn=4, toe=0):
    """hip 前抬、knee 屈膝、foot 勾脚为负（度）"""
    sx = 1 if s == 'L' else -1
    return {'thigh' + s: rot([1, 0, 0], -hip) @ rot([0, 0, 1], abd * sx) @ rot([0, 1, 0], turn * sx), 'calf' + s: rot([1, 0, 0], knee), 'foot' + s: rot([1, 0, 0], foot), 'toe' + s: rot([1, 0, 0], toe)}
def fingers(s, c=(16, 24, 14)):
    sx = 1 if s == 'L' else -1; return {**{a + k + s: rot([0, 0, 1], -d * sx) for a in F[1:] for k, d in zip('123', c)}, 'thumb2' + s: rot([0, 1, 0], 10 * sx)}
def tpose(): return {}
def stand():
    """一脚承重、另一脚往前外点开的站姿，肩打开、背直，手自然垂着。看整体气质用"""
    return {'hips': rot([0, 0, 1], -3), 'spine1': rot([0, 0, 1], 2.5) @ rot([1, 0, 0], -1.5), 'spine2': rot([0, 0, 1], 2.5) @ rot([1, 0, 0], -1), 'chest': rot([1, 0, 0], -1), 'neck': rot([1, 0, 0], -4) @ rot([0, 0, 1], -1.5), 'head': rot([0, 1, 0], 5) @ rot([0, 0, 1], 1) @ rot([1, 0, 0], 4),
        **arm('L', -2, 14, 9, 22), **arm('R', -3, 16, 9, 22), 'clavL': rot([0, 1, 0], 4), 'clavR': rot([0, 1, 0], -4), **fingers('L', (12, 18, 10)), **fingers('R', (14, 22, 12)), **leg('L', 7, 11.5, -4.5, 3.5, 14), **leg('R', -1.5, 1.5, 0, -5.5, 5)}
def stride():
    """跑步跨步，查衣服和蒙皮用"""
    return {'spine1': rot([1, 0, 0], 8), **arm('L', -40, 80, 8), **arm('R', 45, 85, 8), **fingers('L', (40, 50, 30)), **fingers('R', (40, 50, 30)), **leg('L', 48, 60, 0), **leg('R', -18, 25, 20)}
def reach():
    """双臂平举往前推（施法），查肩和袖子"""
    return {**arm('L', 80, 15, 10), **arm('R', 85, 8, 8), **fingers('L', (5, 8, 5)), **fingers('R', (5, 8, 5)), **leg('L', 12, 16, 4, 4), **leg('R', -8, 6, 6, 4)}
def squat(): return {'hips': rot([1, 0, 0], 22), 'spine1': rot([1, 0, 0], 14), 'spine2': rot([1, 0, 0], 8), 'neck': rot([1, 0, 0], -12), 'head': rot([1, 0, 0], -16), **arm('L', 30, 50), **arm('R', 30, 50), **fingers('L'), **fingers('R'), **leg('L', 100, 100, -22, 8, 10), **leg('R', 100, 100, -22, 8, 10)}
POSES = dict(rest=rest, tpose=tpose, stand=stand, stride=stride, reach=reach, squat=squat)

class Body:
    """J0 关节、G0 绑定旋转、v0 顶点（原站姿，含辅助面）、w 52 骨权重、nb 身体点数（v0[:nb] 才是皮肤）、f/ft 皮肤四边面、vt 贴图坐标、tri 三角面、groups 分组"""
    def __init__(s, path=W + 'body.npz'):
        d = np.load(path, allow_pickle=True)
        for k in d.files: setattr(s, k, d[k])
        s.nb = int(s.nb); s.sole = float(s.sole); s.tri = tris(s.f); s.names = [str(n) for n in s.names]; s.last = None; g = W + 'groups.npz'; s.groups = {k: v for k, v in np.load(g).items()} if os.path.exists(g) else {}
    def pose(s, local, sole=True, ground=True):
        """返回 (52 个关节位置, 世界旋转, 全部顶点)。脚（含鞋底厚 sole）落在 y=0；s.dy 是这次整体抬高多少，别的网格用同样的 dy"""
        P, R, y = pose(s.J0, s.G0, s.v0, s.w, local); s.dy = (-y[:s.nb, 1].min() if ground else 0) + (s.sole if sole else 0); y[:, 1] += s.dy; P[:, 1] += s.dy; s.last = y; return P, R, y
    def skin(s, x, w, local):
        """任意网格（顶点 x 在原站姿、权重 w）按同一姿势摆；要先调过 pose"""
        y = pose(s.J0, s.G0, x, w, local)[2]; y[:, 1] += s.dy; return y
    def weights(s, x, k=6, ref=None):
        """给原站姿里的点 x 抄最近皮肤点的权重"""
        d, i = cKDTree((s.v0 if ref is None else ref)[:s.nb]).query(x, k=k); q = 1 / (d + 1e-4); q /= q.sum(1, keepdims=True); return (s.w[i] * q[..., None]).sum(1)
    def morph(s, name):
        """表情 / 五官变形目标 → 直接加在 v0 上的位移 [全部顶点, 3]，如 morph('expression/units/asian/eye-left-closure')。眼皮、睫毛辅助面一起动"""
        d = np.zeros((len(s.v0), 3)); i, q = target(name); d[i] = q * float(s.headk); return d
    def nails(s, local=None):
        """美甲定位：{'index' + 'L': (甲面中心, 朝外的法线, 指向指尖, 甲宽)}，原站姿坐标；给了 local 就换到那个姿势（先调过 pose）。四指准，拇指的朝向是估的，贴的时候看一眼"""
        O = {}; v = s.v0[:s.nb]; N = vnormals(v, s.tri)
        for q in 'LR':
            sx = 1 if q == 'L' else -1; H = s.G0[IDX['hand' + q]]
            for a in F:
                b = IDX[a + '3' + q]; k = np.where(s.w[:s.nb, b] > .6)[0]; up = H @ (norm(np.array([0, .55, .83])) if a == 'thumb' else np.array([0, 1., 0])); c = s.J0[b]; d = norm(v[k][np.argsort(np.linalg.norm(v[k] - c, axis=1))[-6:]].mean(0) - c); up = norm(up - d * (up @ d)); t = (v[k] - c) @ d; L = t.max(); m = k[(t > .5 * L) & (t < .92 * L) & (N[k] @ up > .6)]
                p = c + d * .72 * L; p = p + up * ((v[m] - p) @ up).max(); side = np.cross(up, d); w = np.ptp((v[k][(t > .55 * L) & (t < .9 * L)] - p) @ side) * .72; O[a + q] = (p, up, d, float(w))
        if local is not None:
            P, R, _ = pose(s.J0, s.G0, s.v0[:1], s.w[:1], local); P = P + [0, s.dy, 0]
            for k, (p, u, d, w) in O.items(): b = IDX[k[:-1] + '3' + k[-1]]; M = R[b] @ s.G0[b].T; O[k] = (P[b] + M @ (p - s.J0[b]), M @ u, M @ d, w)
        return O
    def faces(s, name):
        """一个分组的面（四个点都在组里）"""
        m = np.zeros(len(s.v0), bool); m[s.groups[name]] = 1; return s.f[m[s.f].all(1)]

def hairline(az):
    """发际线：绕头竖轴的方位角（度，正前 0、耳 90、后 180）→ 下巴到头顶的比例"""
    return PchipInterpolator([0, 25, 42, 55, 66, 78, 100, 118, 140, 180], [.815, .81, .775, .69, .57, .47, .46, .30, .10, .04])(np.abs(az))
def on_scalp(B, x):
    """任意点（原站姿坐标）在发际线以上多少（比例，正 = 有头发的地方）。比顶点分组细，长发根、做发帽用这个；耳朵自己另外避开"""
    zc, chin, H = B.groups['hairline']; return (x[:, 1] - chin) / H - hairline(np.degrees(np.arctan2(np.abs(x[:, 0]), x[:, 2] - zc)))
def subdiv(f, n):
    """四边面 → 每边加中点、每面加中心。返回 (新点由哪 4 个旧点平均, 新面)。旧点排在前面"""
    e = np.sort(np.vstack([f[:, [i, (i + 1) % 4]] for i in range(4)]), 1); u, k = np.unique(e, axis=0, return_inverse=True); k = k.ravel().reshape(4, -1).T + n; c = np.arange(len(f)) + n + len(u)
    return np.vstack([np.repeat(np.arange(n)[:, None], 4, 1), u[:, [0, 1, 0, 1]], f]), np.vstack([np.stack([f[:, i], k[:, i], c, k[:, i - 1]], 1) for i in range(4)])

def make_groups():
    """顶点分组：五官按变形目标影响到的点取，头皮按发际线取"""
    B = Body(); nb = B.nb; v, w = B.v0[:nb], B.w[:nb]; J = B.J0; gw = lambda *p: w[:, [i for i, n in enumerate(NAMES) if n.startswith(p)]].sum(1); G = {}
    def by(p, th=.25):
        a = np.zeros(nb)
        for q in np.atleast_1d(p): i, d = target(q); k = i < nb; a[i[k]] = np.maximum(a[i[k]], np.linalg.norm(d[k], axis=1) / (np.linalg.norm(d[k], axis=1).max() + 1e-9))
        return a > th
    head = gw('head') > .5
    for s, l in (('L', 'l'), ('R', 'r')): G['ear' + s] = by([f'ears/{l}-ear-{k}' for k in ('shape-pointed', 'shape-round', 'shape-square', 'shape-triangle', 'lobe-incr')], .12); G['lid' + s] = by([f'expression/units/asian/eye-{"left" if s == "L" else "right"}-closure'], .08); G['brow' + s] = by([f'expression/units/asian/eyebrows-{"left" if s == "L" else "right"}-{k}' for k in ('up', 'down')], .45); G['cheek' + s] = by(f'cheek/{l}-cheek-volume-incr', .35)
    G['nose'] = by('nose/nose-scale-vert-incr', .15); G['lipU'] = by('mouth/mouth-upperlip-volume-incr', .2); G['lipD'] = by('mouth/mouth-lowerlip-volume-incr', .2); G['chin'] = by('chin/chin-prominent-incr', .35)
    ears = G['earL'] | G['earR']; hv = v[head]; top = hv[:, 1].max(); ck = head & (np.abs(v[:, 0]) < .02) & (v[:, 2] > J[IDX['head'], 2] + .03); chin = v[ck][:, 1].min(); H = top - chin
    up = v[head & (v[:, 1] > chin + .55 * H)]; zc = (up[:, 2].min() + up[:, 2].max()) / 2 - .008; az = np.degrees(np.arctan2(np.abs(v[:, 0]), v[:, 2] - zc)); u = (v[:, 1] - chin) / H
    G['scalp'] = (gw('head', 'neck') > .6) & (u > hairline(az)) & ~ears; G['face'] = head & ~G['scalp'] & ~ears & (az < 100) & (u > -.03)
    G['neck'] = (gw('neck') > .3) & ~G['scalp']; G['head'] = head
    for s in 'LR': G['hand' + s] = gw('hand' + s, *[a + k + s for a in F for k in '123']) > .5; G['foot' + s] = gw('foot' + s, 'toe' + s) > .5
    kn = J[IDX['calfL'], 1]; G['knees'] = (gw('thigh', 'calf') > .6) & (v[:, 1] > .27) & (v[:, 1] < J[IDX['thighL'], 1] - .16)       # 裙摆到袜口之间露出来的腿
    G['bare'] = head | G['neck'] | G['handL'] | G['handR'] | (gw('loarm') > .5) | G['knees']; G['covered'] = ~G['bare']
    np.savez(W + 'groups.npz', **{k: np.where(m)[0] for k, m in G.items()}, hairline=np.array([zc, chin, H])); print({k: int(m.sum()) for k, m in G.items()})
if __name__ == '__main__':
    make_groups()
