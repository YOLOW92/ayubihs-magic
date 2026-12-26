"""建模小内核：凸体拼装、倒角、Voronoi 碎块、环境光遮蔽烘焙、导出 GLB + JSON。
坐标与游戏一致：+Y 上，+Z 是正面。面的顶点按外侧看逆时针。
每个顶点 12 个数：位置3 法线3 平铺坐标2 颜色4（r 遮蔽 g 脏污 b 自发光 a 露天）。"""
import json, math, os, struct, sys
import numpy as np

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))
LN = ('concrete_wall concrete_rough concrete_broken tile_white tile_beige tile_brown brick plaster metal_panel metal_galv metal_painted metal_rust rebar asphalt '
      'asphalt_marking paving kerb_granite roof_membrane wood plastic rubber car_paint interior_wall interior_floor interior_ceiling shutter fabric signage screen window_interior soil blank').split()
L = {n: i for i, n in enumerate(LN)}
CON, ROUGH, BROKEN, TILE_W, TILE_BE, TILE_BR, BRICK, PLASTER, PANEL, GALV, PAINT, RUST, REBAR, ASPHALT = range(14)
KERB, ROOF, WOOD, PLASTIC, RUBBER, CAR, IWALL, IFLOOR, ICEIL, SHUTTER, FABRIC, SIGN, SCREEN, ROOM, SOIL, BLANK = range(16, 32)
INDOOR = {IWALL, IFLOOR, ICEIL}; LAMPY = {SIGN, SCREEN, BLANK, ROOM}; LITK = {IWALL: 1., IFLOOR: 1., ICEIL: 2.2, SIGN: .7, CON: .65, ROUGH: .5, RUBBER: 1.}  # LITK：各层吃多少室内灯光
DIRS = {'+x': (1, 0, 0), '-x': (-1, 0, 0), '+y': (0, 1, 0), '-y': (0, -1, 0), '+z': (0, 0, 1), '-z': (0, 0, -1)}
DIRS = {k: np.array(v, float) for k, v in DIRS.items()}
rng = np.random.default_rng(7)

def sd(i, j=0.5):
    """layers.json 调色板第 i 色对应的种子（每层 8 色）"""
    return (i + min(max(j, .05), .95)) / 8

def sub(name, x0, y0, x1, y1, em=1.):
    """取某格里的一小块（0..1）"""
    a = ATLAS.get(name, [0, 0, .06, .06]); w, h = a[2] - a[0], a[3] - a[1]; return S(None, em, SIGN, [a[0] + w * x0, a[1] + h * y0, a[0] + w * x1, a[1] + h * y1])
ATLAS = {}
def load_atlas():
    f = os.path.join(ROOT, 'public/assets/mat/signage.json')
    if os.path.exists(f): ATLAS.update({c['name']: c['uv'] for c in json.load(open(f))['cells']})
load_atlas()

class S:
    """贴图集一格：名字、发光强度"""
    def __init__(s, name, em=1.0, layer=SIGN, rect=None):
        s.rect = rect or ATLAS.get(name) or [0, 0, .06, .06]
        if not rect and name not in ATLAS: print('缺招牌格', name)
        s.em, s.layer = em, layer

class Face:
    __slots__ = ('A', 'lay', 'seed', 'tag', 'hide')
    def __init__(f, A, lay, seed=.5, tag=None, hide=False): f.A, f.lay, f.seed, f.tag, f.hide = A, lay, seed, tag, hide
    def copy(f): return Face(f.A.copy(), f.lay, f.seed, f.tag, f.hide)

def newell(P):
    Q = np.roll(P, -1, 0); n = np.array([((P[:, 1] - Q[:, 1]) * (P[:, 2] + Q[:, 2])).sum(), ((P[:, 2] - Q[:, 2]) * (P[:, 0] + Q[:, 0])).sum(), ((P[:, 0] - Q[:, 0]) * (P[:, 1] + Q[:, 1])).sum()])
    return n / 2
def unit(v): v = np.asarray(v, float); l = np.linalg.norm(v); return v / l if l > 1e-12 else v

def mk(P, N=None, uv=None, em=0.):
    P = np.asarray(P, float); k = len(P); A = np.zeros((k, 12)); A[:, :3] = P
    A[:, 3:6] = unit(newell(P)) if N is None else N
    if uv is not None: A[:, 6:8] = uv
    A[:, 8] = 1; A[:, 10] = em
    return A

def uvbox(A, n, o, scale=1.):
    """按主轴投影，单位米；v 向下"""
    a = np.abs(n); p = A[:, :3] - o
    if a[1] >= max(a[0], a[2]) - 1e-6: A[:, 6] = p[:, 0]; A[:, 7] = p[:, 2] * (1 if n[1] > 0 else -1)
    elif a[2] >= a[0]: A[:, 6] = p[:, 0] * (1 if n[2] > 0 else -1); A[:, 7] = -p[:, 1]
    else: A[:, 6] = p[:, 2] * (-1 if n[0] > 0 else 1); A[:, 7] = -p[:, 1]
    A[:, 6:8] *= scale

def clip(A, n, o, eps=1e-7):
    """保留 p·n <= o 的部分。返回 (多边形或 None, 是否动过)"""
    d = A[:, 0] * n[0] + A[:, 1] * n[1] + A[:, 2] * n[2] - o
    if d.max() <= eps: return A, False
    if d.min() >= -eps: return None, True
    out = []; k = len(A)
    for i in range(k):
        j = (i + 1) % k; di, dj = d[i], d[j]
        if di <= eps: out.append(A[i])
        if (di < -eps and dj > eps) or (di > eps and dj < -eps):
            t = di / (di - dj); out.append(A[i] + (A[j] - A[i]) * t)
    return (np.array(out), True) if len(out) >= 3 else (None, True)

def order(P, n):
    """共面点去重并按外侧逆时针排好"""
    Q = []
    for p in P:
        if all(abs(p - q).max() > 1e-5 for q in Q): Q.append(p)
    if len(Q) < 3: return None
    Q = np.array(Q); c = Q.mean(0); a = unit(np.cross(n, [0, 0, 1] if abs(n[2]) < .9 else [1, 0, 0])); b = np.cross(n, a)
    Q = Q[np.argsort(np.arctan2((Q - c) @ b, (Q - c) @ a))]
    return Q if np.linalg.norm(newell(Q)) > 1e-7 else None

class Comp:
    """convex=True 时是闭合凸体，可以切；否则是整体归属的细节"""
    def __init__(s, faces, convex=True, body=True): s.f, s.convex, s.body, s.thin = faces, convex, body, False  # thin：贴在表面的薄片，碎的时候跟着裂缝切开
    def copy(s): c = Comp([f.copy() for f in s.f], s.convex, s.body); c.thin = s.thin; return c
    def pts(s): return np.concatenate([f.A[:, :3] for f in s.f])
    def cut(s, n, o, lay=None, seed=.5, tag=None):
        """切掉 p·n > o 的一侧，补上盖面"""
        n = np.asarray(n, float); out, P, hit = [], [], False
        for f in s.f:
            B, ch = clip(f.A, n, o); hit |= ch
            if B is not None:
                f.A = B; out.append(f)
        if not hit: return s
        s.f = out
        for f in out:
            d = f.A[:, :3] @ n - o; P += list(f.A[np.abs(d) < 1e-6, :3])
        Q = order(P, n) if out else None
        if Q is not None: s.f.append(Face(mk(Q, n), lay if lay is not None else out[0].lay, seed, tag))
        return s
    def split(s, axis, cs):
        """沿轴向若干位置把面切开（不改变形状），给顶点色留梯度"""
        n = np.zeros(3); n['xyz'.index(axis)] = 1
        for c in cs:
            out = []
            for f in s.f:
                a, ch = clip(f.A, n, c); b, _ = clip(f.A, -n, -c)
                if a is None or b is None or not ch: out.append(f); continue
                out += [Face(a, f.lay, f.seed, f.tag, f.hide), Face(b, f.lay, f.seed, f.tag, f.hide)]
            s.f = out
        return s
    def xf(s, R=None, t=(0, 0, 0), sc=None):
        c = s.copy()
        for f in c.f:
            if sc is not None:
                f.A[:, :3] *= sc; f.A[:, 3:6] /= sc; f.A[:, 3:6] /= np.linalg.norm(f.A[:, 3:6], axis=1, keepdims=True) + 1e-12
                if np.prod(sc) < 0: f.A = f.A[::-1].copy()
            if R is not None: f.A[:, :3] = f.A[:, :3] @ R.T; f.A[:, 3:6] = f.A[:, 3:6] @ R.T
            f.A[:, :3] += t
        return c
    def seed(s, v):
        for f in s.f: f.seed = v
        return s
    def em(s, v, lays=None):
        for f in s.f:
            if lays is None or f.lay in lays: f.A[:, 10] = v
        return s
    def detail(s): s.body = False; return s

def box(x0, x1, y0, y1, z0, z1, lay=CON, bev=.012, faces=None, hide='', flat='', seed=.5, o=None, em=0.):
    """倒角长方体。faces：某面换层或贴图集；hide：与别的部件贴合、不输出的面；flat：这些面的四条边不倒角。面名写法 '+x -y'"""
    x0, x1 = min(x0, x1), max(x0, x1); y0, y1 = min(y0, y1), max(y0, y1); z0, z1 = min(z0, z1), max(z0, z1)
    lo, hi = np.array([x0, y0, z0], float), np.array([x1, y1, z1], float); faces = faces or {}
    hide, flat = hide.split(), flat.split(); o = np.array([x0, y1, z0], float) if o is None else np.asarray(o, float)
    fs = []; off = {}
    V = lambda a, b, c: [(lo, hi)[a][0], (lo, hi)[b][1], (lo, hi)[c][2]]
    Q = {'+x': [V(1, 0, 1), V(1, 0, 0), V(1, 1, 0), V(1, 1, 1)], '-x': [V(0, 0, 0), V(0, 0, 1), V(0, 1, 1), V(0, 1, 0)], '+y': [V(0, 1, 1), V(1, 1, 1), V(1, 1, 0), V(0, 1, 0)],
         '-y': [V(0, 0, 0), V(1, 0, 0), V(1, 0, 1), V(0, 0, 1)], '+z': [V(0, 0, 1), V(1, 0, 1), V(1, 1, 1), V(0, 1, 1)], '-z': [V(1, 0, 0), V(0, 0, 0), V(0, 1, 0), V(1, 1, 0)]}
    for k, q in Q.items(): off[k] = float(DIRS[k] @ np.array(q[0])); fs.append(Face(mk(q, em=em), lay, seed, k, k in hide))
    c = Comp(fs)
    if bev > 0:
        b = min(bev, .35 * float((hi - lo).min()))
        for i, a in enumerate(Q):
            for d in list(Q)[i + 1:]:
                if a[1] == d[1] or a in hide or d in hide or a in flat or d in flat: continue
                n = unit(DIRS[a] + DIRS[d]); c.cut(n, (off[a] + off[d] - b) / math.sqrt(2), lay, seed, (a, d))
    for f in c.f:
        if isinstance(f.tag, tuple):
            a, d = f.tag; P = f.A[:, :3]
            ona, ond = np.abs(P @ DIRS[a] - off[a]) < 1e-6, np.abs(P @ DIRS[d] - off[d]) < 1e-6
            for i in range(len(P)): f.A[i, 3:6] = DIRS[a] if ona[i] else DIRS[d] if ond[i] else f.A[i, 3:6]
            src = d if a in faces and not isinstance(faces[a], S) else a
            ly = faces.get(src, lay); f.lay = lay if isinstance(ly, S) else ly; f.A[:, 10] = em
            uvbox(f.A, DIRS[a], o)
        else:
            n = DIRS[f.tag]; ly = faces.get(f.tag, lay)
            if isinstance(ly, S):
                f.lay = ly.layer; f.A[:, 10] = ly.em; uvbox(f.A, n, np.zeros(3)); q = f.A[:, 6:8]; a, b = q.min(0), q.max(0); r = ly.rect
                f.A[:, 6:8] = np.array(r[:2]) + (q - a) / (b - a) * (np.array(r[2:]) - r[:2])
            else: f.lay = ly; uvbox(f.A, n, o)
    return c

def prism(poly, axis, a0, a1, lay=CON, seed=.5, smooth=False, side=None, bev=0., o=(0, 0, 0), cap=None, em=0.):
    """凸多边形拉伸。poly 是另外两轴的坐标：axis y → (x,z)，x → (z,y)，z → (x,y)"""
    e = {'y': lambda u, v, w: (u, w, v), 'x': lambda u, v, w: (w, v, u), 'z': lambda u, v, w: (u, v, w)}[axis]
    A = np.array([e(u, v, a0) for u, v in poly], float); B = np.array([e(u, v, a1) for u, v in poly], float); ax = unit(B[0] - A[0])
    if newell(A) @ ax > 0: A, B = A[::-1], B[::-1]
    k = len(A); fs = [Face(mk(A, em=em), cap if cap is not None else lay, seed, 'c0'), Face(mk(B[::-1], em=em), cap if cap is not None else lay, seed, 'c1')]; o = np.asarray(o, float)
    nn = []
    for i in range(k):
        j = (i + 1) % k; fs.append(Face(mk([A[j], A[i], B[i], B[j]], em=em), side or lay, seed, i)); nn.append(fs[-1].A[0, 3:6].copy())
    per = 0.
    for i in range(k):
        f = fs[2 + i]; j = (i + 1) % k
        if smooth:
            ni, nj = unit(nn[i - 1] + nn[i]) if nn[i - 1] @ nn[i] > .5 else nn[i], unit(nn[j] + nn[i]) if nn[j] @ nn[i] > .5 else nn[i]
            f.A[0, 3:6] = f.A[3, 3:6] = nj; f.A[1, 3:6] = f.A[2, 3:6] = ni
        if axis == 'y' or smooth:
            ln = np.linalg.norm(A[j] - A[i]); h = np.linalg.norm(B[i] - A[i]); f.A[:, 6] = [-per - ln, -per, -per, -per - ln]; f.A[:, 7] = [h, h, 0, 0]; per += ln
        else: uvbox(f.A, nn[i], o)
    uvbox(fs[0].A, fs[0].A[0, 3:6], o); uvbox(fs[1].A, fs[1].A[0, 3:6], o)
    c = Comp(fs)
    if bev:
        for s_, P in ((-1, A), (1, B)):
            for i in range(k):
                n = unit(nn[i] + ax * s_); oo = (nn[i] @ P[i] + ax * s_ @ P[i] - bev) / math.sqrt(2); c.cut(n, oo, side or lay, seed, 'b')
                f = c.f[-1]
                if f.tag == 'b': uvbox(f.A, nn[i], o)
    return c

def frame_of(d):
    d = unit(d); a = unit(np.cross(d, [0, 1, 0] if abs(d[1]) < .95 else [1, 0, 0])); return a, np.cross(d, a), d

def cyl(p0, p1, r, n=10, lay=GALV, r1=None, seed=.5, cap=None, em=0., bev=0.):
    """圆柱或圆台，闭合凸体"""
    p0, p1 = np.asarray(p0, float), np.asarray(p1, float); r1 = r if r1 is None else r1; a, b, d = frame_of(p1 - p0); h = np.linalg.norm(p1 - p0)
    th = np.arange(n) * 2 * math.pi / n; D = np.cos(th)[:, None] * a + np.sin(th)[:, None] * b; prof = [(0, r), (h, r1)]
    if bev: b_ = min(bev, .4 * r, .4 * h); prof = [(0, r - b_), (b_, r), (h - b_, r1), (h, r1 - b_)]
    fs = []; ns = unit(np.array([0, 0, 1.]))
    for q in range(len(prof) - 1):
        (h0, ra), (h1, rb) = prof[q], prof[q + 1]
        for i in range(n):
            j = (i + 1) % n; P = [p0 + D[i] * ra + d * h0, p0 + D[j] * ra + d * h0, p0 + D[j] * rb + d * h1, p0 + D[i] * rb + d * h1]
            N = [D[i], D[j], D[j], D[i]] if not bev or q == 1 else [unit(D[i] + d * (-1 if q == 0 else 1) * w) for i, w in ((i, q == 0 and 1 or 0), (j, q == 0 and 1 or 0), (j, 0 if q == 0 else 1), (i, 0 if q == 0 else 1))]
            u = 2 * math.pi * max(r, r1) / n; fs.append(Face(mk(P, N, [[i * u, h - h0], [(i + 1) * u, h - h0], [(i + 1) * u, h - h1], [i * u, h - h1]], em), lay, seed, i))
    for hh, rr, s_ in ((0, prof[0][1], -1), (h, prof[-1][1], 1)):
        P = p0 + D * rr + d * hh; P = P if s_ > 0 else P[::-1]; A = mk(P, d * s_, em=em); w = D if s_ > 0 else D[::-1]
        A[:, 6] = (P - p0) @ a; A[:, 7] = (P - p0) @ b; fs.append(Face(A, cap if cap is not None else lay, seed, 'cap'))
    c = Comp(fs)
    if rr < 1e-6 or min(prof[0][1], prof[-1][1]) < 1e-6: c.f = [f for f in c.f if np.linalg.norm(newell(f.A[:, :3])) > 1e-9]
    return c

def tube(path, r, n=6, lay=GALV, seed=.5, em=0., ends=True, sag=0.):
    """沿折线的圆管（不参与切割）"""
    P = np.asarray(path, float); P = P[np.r_[True, np.linalg.norm(np.diff(P, axis=0), axis=1) > 1e-6]] if np.ndim(r) == 0 else P; m = len(P); T = np.zeros_like(P); T[1:-1] = P[2:] - P[:-2]; T[0] = P[1] - P[0]; T[-1] = P[-1] - P[-2]
    T /= np.linalg.norm(T, axis=1, keepdims=True); a, b, _ = frame_of(T[0]); rings = []; r = np.broadcast_to(r, m)
    for i in range(m):
        a = unit(a - T[i] * (a @ T[i])); b = np.cross(T[i], a); th = np.arange(n) * 2 * math.pi / n; rings.append(np.cos(th)[:, None] * a + np.sin(th)[:, None] * b)
    fs = []; s = 0.
    for i in range(m - 1):
        ln = np.linalg.norm(P[i + 1] - P[i])
        for k in range(n):
            q = (k + 1) % n; u = 2 * math.pi * max(r) / n
            fs.append(Face(mk([P[i] + rings[i][k] * r[i], P[i] + rings[i][q] * r[i], P[i + 1] + rings[i + 1][q] * r[i + 1], P[i + 1] + rings[i + 1][k] * r[i + 1]], [rings[i][k], rings[i][q], rings[i + 1][q], rings[i + 1][k]],
                              [[k * u, s], [(k + 1) * u, s], [(k + 1) * u, s + ln], [k * u, s + ln]], em), lay, seed))
        s += ln
    if ends: fs += [Face(mk((P[0] + rings[0] * r[0])[::-1], em=em), lay, seed), Face(mk(P[-1] + rings[-1] * r[-1], em=em), lay, seed)]
    return Comp(fs, False, False)

def lathe(prof, c=(0, 0, 0), axis='y', n=16, lay=PLASTIC, seed=.5, em=0., crease=.55):
    """旋转体。prof [(半径, 高)] 从下到上在外侧；层号可写成第三个数"""
    c = np.asarray(c, float); ax = DIRS['+' + axis] if isinstance(axis, str) else unit(axis); a, b, d = frame_of(ax); th = np.arange(n) * 2 * math.pi / n; D = np.cos(th)[:, None] * a + np.sin(th)[:, None] * b
    m = len(prof); sn = []
    for i in range(m - 1): dr, dh = prof[i + 1][0] - prof[i][0], prof[i + 1][1] - prof[i][1]; sn.append(unit([dh, -dr]))
    fs = []; s = 0.
    for i in range(m - 1):
        n0 = unit(sn[i] + sn[i - 1]) if i and sn[i] @ sn[i - 1] > crease else sn[i]; n1 = unit(sn[i] + sn[i + 1]) if i < m - 2 and sn[i] @ sn[i + 1] > crease else sn[i]
        ra, ha, rb, hb = prof[i][0], prof[i][1], prof[i + 1][0], prof[i + 1][1]; ln = math.hypot(rb - ra, hb - ha); ly = prof[i][2] if len(prof[i]) > 2 else lay; e = prof[i][3] if len(prof[i]) > 3 else em; se = prof[i][4] if len(prof[i]) > 4 else seed
        if ln < 1e-9: continue
        for k in range(n):
            q = (k + 1) % n; u = 2 * math.pi / n * max(ra, rb)
            P = [c + D[k] * ra + d * ha, c + D[q] * ra + d * ha, c + D[q] * rb + d * hb, c + D[k] * rb + d * hb]; N = [D[k] * n0[0] + d * n0[1], D[q] * n0[0] + d * n0[1], D[q] * n1[0] + d * n1[1], D[k] * n1[0] + d * n1[1]]
            U = [[k * u, -s], [(k + 1) * u, -s], [(k + 1) * u, -s - ln], [k * u, -s - ln]]
            if ra < 1e-6: P, N, U = P[1:], N[1:], U[1:]
            elif rb < 1e-6: P, N, U = P[:3], N[:3], U[:3]
            fs.append(Face(mk(P, N, U, e), ly, se))
        s += ln
    return Comp(fs, False)

def card(P, lay, uv=None, seed=.5, em=0., both=False):
    """一片四边形；P 按正面逆时针，从左下开始"""
    if isinstance(lay, S): r = lay.rect; uv = [[r[0], r[3]], [r[2], r[3]], [r[2], r[1]], [r[0], r[1]]]; em = lay.em; lay = lay.layer
    A = mk(P, em=em)
    if uv is None: uvbox(A, A[0, 3:6], A[3, :3])
    else: A[:, 6:8] = uv
    fs = [Face(A, lay, seed)]
    if both: B = A[::-1].copy(); B[:, 3:6] *= -1; fs.append(Face(B, lay, seed))
    c = Comp(fs, False, False); c.thin = True; return c

def rot(axis, deg):
    a = math.radians(deg); c, s = math.cos(a), math.sin(a)
    return np.array({'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[axis])
def quat(R):
    t = np.trace(R)
    if t > 0: s = math.sqrt(t + 1) * 2; q = [(R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s, s / 4]
    else:
        i = int(np.argmax(np.diag(R))); j, k = (i + 1) % 3, (i + 2) % 3; s = math.sqrt(1 + R[i, i] - R[j, j] - R[k, k]) * 2; q = [0] * 4; q[i] = s / 4; q[j] = (R[j, i] + R[i, j]) / s; q[k] = (R[k, i] + R[i, k]) / s; q[3] = (R[k, j] - R[j, k]) / s
    return [round(float(x), 6) for x in q]

def volume(faces, soft=False):
    v = 0.; s = np.zeros(3)
    for f in faces:
        P = f.A[:, :3]; n = newell(P); s += n; c = P.mean(0)
        for i in range(1, len(P) - 1): v += np.dot(P[0], np.cross(P[i], P[i + 1])) / 6
    return v, np.linalg.norm(s)

DENS = dict(concrete=2350, tile=2100, brick=1900, steel=7850, glass=2500, wood=600, asphalt=2300, plastic=950, car=7850, fabric=300, soil=1700)

BREAK = {}  # 没写 chunks 的原型按材料默认断成几块，由各脚本填
class Proto:
    def __init__(s, name, kind, mat, comps, tough=1., collider='box', chunks=0, bars=(), stubs=(), mass=None, bar_r=.011, flat_seed=None, amp=.035, cells=3, uv_world=False, brk=None, bend=26., cap=None, groups=None):
        s.name, s.kind, s.mat, s.tough, s.collider, s.nchunk, s.bars, s.mass, s.bar_r, s.amp, s.cells = name, kind, mat, tough, collider, chunks, list(bars), mass, bar_r, amp, cells
        s.brk = brk or ('vor' if mat in ('concrete', 'tile', 'brick', 'soil', 'wood', 'plastic') else 'bend'); s.bend = bend; s.cap = cap if cap is not None else {'wood': WOOD, 'plastic': PLASTIC, 'steel': PAINT, 'car': PAINT, 'fabric': FABRIC, 'soil': SOIL}.get(mat, BROKEN); s.groups = groups  # groups：每块由哪些零件组成（桌子一块、椅子一块），不切
        if brk is None and mat not in ('concrete', 'tile', 'brick', 'soil') and chunks == 0 and mat in BREAK: s.nchunk = BREAK[mat]
        s.comps = []; s.c = np.zeros(3); s.solid = None  # 主角碰撞用的小盒子 [(x0, x1, y0, y1, z0, z1)…]，不给就用整件的外框。有门洞的墙、楼梯才要
        def flat(c):
            if isinstance(c, Comp): c.f and s.comps.append(c)
            elif c is not None:
                for q in c: flat(q)
        flat(comps)
        for a, b in stubs: q = tube([a, b], bar_r, 3, REBAR); q.f.pop(-2); s.comps.append(q)
        s.chunks = []
    def center(s):
        P = np.concatenate([c.pts() for c in s.comps if c.body] or [c.pts() for c in s.comps]); lo, hi = P.min(0), P.max(0); s.c = (lo + hi) / 2; s.half = np.maximum((hi - lo) / 2, .004)
        for c in s.comps:
            for f in c.f: f.A[:, :3] -= s.c
        s.bars = [(np.array(a, float) - s.c, np.array(b, float) - s.c) for a, b in s.bars]
    def faces(s): return [f for c in s.comps for f in c.f if not f.hide]
    def solid_volume(s): return sum(volume(c.f)[0] for c in s.comps if c.convex)

def noise(p, s=1.):
    """便宜的平滑噪声，0..1"""
    x, y, z = p * s; f = lambda a, b, c: math.sin(a * 1.7 + b * 2.3 + c * 1.1 + 1.3) * math.sin(b * 1.9 - a * 1.3 + c * 2.7) + math.sin(c * 2.1 + a * .7 - b * 1.5 + .4)
    return .5 + .25 * f(x, y, z)

def moments(faces):
    """闭合网格的体积、质心、等惯量盒的半尺寸（楔形、三角形的块不会再用大一圈的外接盒去撞）"""
    V = 0.; M = np.zeros(3); I = np.zeros(3)
    for f in faces:
        P = f.A[:, :3]
        for i in range(1, len(P) - 1):
            a, b, c = P[0], P[i], P[i + 1]; v = a @ np.cross(b, c) / 6; V += v; M += v * (a + b + c) / 4; I += v / 10 * (a * a + b * b + c * c + a * b + b * c + c * a)
    if V < 1e-9: return V, None, None
    c = M / V; return V, c, np.sqrt(np.maximum(3 * (I / V - c * c), 1e-8))
def seal(p, fs, box=1.):
    """一块碎片收尾：不发光、以质心为原点、碰撞盒按惯量取。压瘪的金属块面太多就减一半"""
    if not fs: return
    n = sum(len(f.A) - 2 for f in fs)
    if box < 1 and n > 700: a = [f for f in fs if f.lay in (SIGN, SCREEN)]; fs = a + decim([f for f in fs if f.lay not in (SIGN, SCREEN)], int(max(500, n * .5)), 2 * float(np.linalg.norm(p.half)))
    body = [f for f in fs if f.lay != REBAR and f.tag != 'svc'] or fs  # svc：挂在板底的风管、水管，不算进碰撞盒
    for f in fs: f.A[:, 10] = 0
    Q = np.concatenate([f.A[:, :3] for f in body]); lo, hi = Q.min(0), Q.max(0); v, c, h = moments(body)
    if box < 1 or c is None or (c < lo).any() or (c > hi).any() or 8 * np.prod((hi - lo) / 2) > 12 * v: c = (lo + hi) / 2; h = (hi - lo) / 2 * (box if box < 1 else .86)
    h = np.maximum(np.minimum(h, (hi - lo) / 2), .008)
    for f in fs: f.A[:, :3] -= c
    p.chunks.append(dict(faces=fs, pos=c, half=h, vol=max(v, 1e-7) if box == 1 else sum(np.linalg.norm(newell(f.A[:, :3])) for f in body)))
def renorm(f, flat):
    n = newell(f.A[:, :3]); l = np.linalg.norm(n)
    if flat and l > 1e-10: f.A[:, 3:6] = n / l
def field(p, r, amp, wl=.5):
    """连续的揉皱位移场：同一位置位移相同，拼缝不开"""
    k = r.normal(size=(4, 3)) * 2.2 / wl; ph = r.uniform(0, 6.28, (4, 3)); d = r.normal(size=(4, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True); d = d * amp * .6
    return lambda P: sum(np.sin(P @ k[i] + ph[i, 0])[:, None] * d[i] for i in range(4))
def deform(fs, fn):
    """按位置函数变形；平的面重算法线，光滑面按形变旋转法线"""
    for f in fs:
        P, N = f.A[:, :3].copy(), f.A[:, 3:6].copy(); flat = np.abs(N - N[0]).max() < 1e-3; Q = fn(P)
        if not flat:
            e = 1e-3; a = np.where(np.abs(N[:, 1:2]) < .9, [[0, 1., 0]], [[1., 0, 0]]); t = np.cross(a, N); t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9; b = np.cross(N, t); n = np.cross(fn(P + t * e) - Q, fn(P + b * e) - Q); l = np.linalg.norm(n, axis=1, keepdims=True); f.A[:, 3:6] = np.where(l > 1e-9, n / np.maximum(l, 1e-12), N)
        f.A[:, :3] = Q; renorm(f, flat)
    return fs
def splitf(fs, n, cs):
    for c in cs:
        o = []
        for f in fs:
            a, ch = clip(f.A, n, c); b, _ = clip(f.A, -n, -c)
            if a is None or b is None or not ch: o.append(f)
            else: o += [Face(a, f.lay, f.seed, f.tag, f.hide), Face(b, f.lay, f.seed, f.tag, f.hide)]
        fs = o
    return fs
def dicef(fs, step):
    """大面按轴向网格切小，变形时才有褶皱"""
    P = np.concatenate([f.A[:, :3] for f in fs]); lo, hi = P.min(0), P.max(0)
    for ax in range(3):
        k = int((hi[ax] - lo[ax]) / step); n = np.zeros(3); n[ax] = 1; big = [f for f in fs if np.ptp(f.A[:, ax]) > step * .8]; rest = [f for f in fs if np.ptp(f.A[:, ax]) <= step * .8]
        if k > 0 and big: fs = rest + splitf(big, n, [lo[ax] + (hi[ax] - lo[ax]) * (i + .5) / (k + 1) for i in range(k + 1)])
    return fs
def bendbreak(p, r):
    """金属件：沿长轴断成几段，每段弯一个弧度、表面揉皱，断口带角度"""
    P = np.concatenate([c.pts() for c in p.comps]); lo, hi = P.min(0), P.max(0); sz = hi - lo; ax = int(np.argmax(sz)); L_ = sz[ax]; n = p.nchunk; e = np.eye(3)[ax]; o1, o2 = [np.eye(3)[k] for k in range(3) if k != ax]
    if sz[(ax + 1) % 3] < sz[(ax + 2) % 3]: o1, o2 = o2, o1
    thin = o2 if sz @ np.abs(o2) < sz @ np.abs(o1) else o1; wide = o1 if thin is o2 else o2
    cuts = []
    for i in range(1, n): nn = unit(e + wide * r.uniform(-.45, .45) + thin * r.uniform(-.1, .1)); cuts.append((nn, nn @ (lo + hi) / 2 + (-.5 + (i + r.uniform(-.18, .18)) / n) * L_))
    for i in range(n):
        fs = []
        for c in p.comps:
            k = Comp([Face(f.A.copy(), f.lay, f.seed, f.tag, f.hide) for f in c.f], c.convex, c.body); q = [(cuts[i][0], cuts[i][1])] if i < n - 1 else []; q += [(-cuts[i - 1][0], -cuts[i - 1][1])] if i else []
            for nn, oo in q:
                if k.convex:
                    if k.f: k.cut(nn, oo, p.cap if k.f[0].lay in (SIGN, BLANK, SCREEN) else k.f[0].lay, k.f[0].seed if k.f else .5, 'cut')
                else: k.f = [Face(A, f.lay, f.seed, f.tag, f.hide) for f in k.f for A in (clip(f.A, nn, oo)[0],) if A is not None]
            fs += [f for f in k.f if not f.hide and np.linalg.norm(newell(f.A[:, :3])) > 1e-9]
        if not fs: continue
        Q = np.concatenate([f.A[:, :3] for f in fs]); a, b = Q @ e, Q; s0, s1 = a.min(), a.max(); ln = s1 - s0; fs = splitf(fs, e, [s0 + ln * t for t in (.25, .5, .75)] if ln > .3 else [(s0 + s1) / 2]); m = (Q.min(0) + Q.max(0)) / 2
        an = math.radians(p.bend) * r.uniform(.5, 1.25) * r.choice([-1, 1]); an2 = math.radians(p.bend) * .35 * r.uniform(-1, 1); dent = field(p, r, min(.035, .16 * ln, .5 * sorted(sz)[1]), max(.35, ln * .5))
        def fn(P, e=e, m=m, ln=ln, an=an, an2=an2, dent=dent):
            P = P + dent(P); s = (P - m) @ e
            for d, ang in ((thin, an), (wide, an2)):
                if abs(ang) < 1e-3: continue
                R_ = ln / ang; q = (P - m) @ d; t = s / R_; o = P - np.outer(s, e) - np.outer(q, d); P = o + np.outer((R_ - q) * np.sin(t), e) + np.outer(R_ - (R_ - q) * np.cos(t), d); s = (P - m) @ e
            return P
        seal(p, deform(fs, fn), .8)
def groupbreak(p, r):
    """按零件分块：桌子一块、椅子各一块"""
    for g in p.groups:
        L_ = []
        def flat(c): L_.append(c) if isinstance(c, Comp) else [flat(q) for q in c]
        flat(g); seal(p, [Face(f.A.copy(), f.lay, f.seed, f.tag) for c in L_ for f in c.f if not f.hide], 1.)

def fracture(p, r):
    """Voronoi 小格合并成 n 块，断口参差、贴断面层，钢筋伸出"""
    if callable(p.brk): return p.brk(p, r)
    if p.groups: return groupbreak(p, r)
    if p.brk == 'bend': return bendbreak(p, r)
    cap = p.cap; hard = cap == BROKEN
    P = np.concatenate([c.pts() for c in p.comps if c.body]); lo, hi = P.min(0), P.max(0); sz = hi - lo; n = p.nchunk; m = n * p.cells
    w = 1 / np.maximum(sz, .25 * sz.max())  # 薄板当平面撒点
    pick = [lo + sz * r.random(3)]
    while len(pick) < m:
        C = lo + sz * r.random((24, 3)); d = np.min([((C - q) ** 2).sum(1) for q in pick], 0); pick.append(C[int(np.argmax(d * (.6 + .8 * r.random(24))))])
    sites = np.array(pick); thin = int(np.argmin(sz))
    if sz[thin] < .3 * np.sort(sz)[1]: sites[:, thin] = (lo + hi)[thin] / 2 + (sites[:, thin] - (lo + hi)[thin] / 2) * .8
    heads = [int(r.integers(m))]
    while len(heads) < n: d = np.min([((sites - sites[h]) ** 2).sum(1) for h in heads], 0); heads.append(int(np.argmax(d)))
    grp = np.array([int(np.argmin([((sites[i] - sites[h]) ** 2).sum() for h in heads])) for i in range(m)])
    out = [[] for _ in range(n)]; caps = {}
    for ci, c in enumerate(p.comps):
        if c.thin:
            for f in c.f:
                for i in range(m):
                    A = f.A
                    for j in range(m):
                        if j == i: continue
                        nrm = sites[j] - sites[i]; A, _ = clip(A, nrm, nrm @ (sites[i] + sites[j]) / 2)
                        if A is None: break
                    if A is not None: out[grp[i]].append(Face(A.copy(), f.lay, f.seed, f.tag))
            continue
        if not c.convex:
            g = grp[int(np.argmin(((sites - c.pts().mean(0)) ** 2).sum(1)))]; out[g] += [f.copy() for f in c.f if not f.hide and f.lay != REBAR]; continue
        Q = c.pts(); a, b = Q.min(0), Q.max(0); ctr = (a + b) / 2; rad = np.linalg.norm(b - a) / 2
        for i in range(m):
            k = Comp([Face(f.A, f.lay, f.seed, f.tag, f.hide) for f in c.f]); dead = False
            for j in np.argsort(((sites - sites[i]) ** 2).sum(1))[1:]:
                nrm = sites[j] - sites[i]; ln = np.linalg.norm(nrm); nrm = nrm / ln; o = nrm @ (sites[i] + sites[j]) / 2; d = nrm @ ctr - o
                if d < -rad: continue
                if d > rad: dead = True; break
                k.cut(nrm, o, cap, .5, ('v', i, int(j)))
                if not k.f: dead = True; break
            if dead: continue
            vol = volume(k.f)[0]
            if vol < 1e-7: continue
            for f in k.f:
                if f.hide: continue
                if isinstance(f.tag, tuple) and f.tag[0] == 'v':
                    j = f.tag[2]
                    if grp[j] == grp[i]: continue
                    a_, b_ = min(i, j), max(i, j); key = (ci, a_, b_)
                    if key not in caps: caps[key] = rough(f.A[:, :3] if i == a_ else f.A[::-1, :3], p.amp if hard else p.amp * .25)
                    for T in caps[key]:
                        T = T if i == a_ else T[::-1]; A = mk(T); A[:, 8] = .92; uvbox(A, A[0, 3:6], np.zeros(3)); out[grp[i]].append(Face(A, cap, .5))
                else: out[grp[i]].append(f.copy())
    # 钢筋
    for a, b in p.bars:
        ln = np.linalg.norm(b - a); ts = np.linspace(0, 1, max(3, int(ln / .02))); pts = a + (b - a) * ts[:, None]
        g = grp[np.argmin(((pts[:, None] - sites[None]) ** 2).sum(2), 1)]; d = unit(b - a); k = 0
        for i in range(1, len(ts)):
            if g[i] == g[i - 1]: continue
            q = pts[i]
            for gg, s_ in ((g[i - 1], 1), (g[i], -1)):
                h = r.random(); out_l = (.06 + .3 * h ** 1.5) if (h > .45) else .05; e1, e2, _ = frame_of(d); bend = (e1 * (r.random() - .5) + e2 * (r.random() - .5)) * out_l * 1.1
                pth = [q - d * s_ * .04, q + d * s_ * out_l * .45 + bend * .2, q + d * s_ * out_l + bend]
                out[gg] += tube(pth, p.bar_r, 5, REBAR).f
    for fs in out: seal(p, fs)

def rough(P, amp):
    """断口多边形 → 参差的三角片。边界不动，两侧共用同一结果，仍能拼回"""
    n = unit(newell(P)); area = np.linalg.norm(newell(P))
    if area < 4e-4: return [P]
    c = P.mean(0); ext = P - c; d = unit(ext[np.argmax((ext ** 2).sum(1))]); t = ext @ d; ln = t.max() - t.min(); wd = area / ln; k = max(1, min(4, int(ln / max(wd * 1.5, .22))))
    parts, cur = [], mk(P)
    for i in range(1, k):
        o = d @ c + t.min() + ln * i / k; a, _ = clip(cur, d, o); b, _ = clip(cur, -d, -o)
        if a is None or b is None: continue
        parts.append(a); cur = b
    parts.append(cur); out = []
    for A in parts:
        q = A[:, :3]; m = q.mean(0); ar = np.linalg.norm(newell(q))
        if ar < 1.5e-3: out.append(q); continue
        h = min(amp, .28 * math.sqrt(ar)); f = lambda x: n * h * 2 * (noise(x * 9.7 + 3.1) - .5) * 1.6
        if ar > .04:
            ring = m + (q - m) * .52; ring = np.array([x + f(x) for x in ring]); top = m + f(m * 1.7 + 2)
            for i in range(len(q)):
                j = (i + 1) % len(q); out += [np.array([q[i], q[j], ring[j]]), np.array([q[i], ring[j], ring[i]]), np.array([ring[i], ring[j], top])]
        else:
            top = m + f(m); out += [np.array([q[i], q[(i + 1) % len(q)], top]) for i in range(len(q))]
    return [t for t in out if np.linalg.norm(newell(t)) > 1e-7]

def lodbox(c):
    """倒角长方体 → 六个矩形，贴图坐标按原面的仿射关系外推，颜色取最近的原顶点"""
    P = c.pts(); lo, hi = P.min(0), P.max(0); out = []
    for k, d in DIRS.items():
        fs = [f for f in c.f if f.tag == k and not f.hide]
        if not fs: continue
        ax = int(np.argmax(np.abs(d))); u, v = [i for i in range(3) if i != ax]; A = np.concatenate([f.A for f in fs]); big = max(fs, key=lambda f: np.linalg.norm(newell(f.A[:, :3]))); X = np.c_[big.A[:, u], big.A[:, v], np.ones(len(big.A))]; M, *_ = np.linalg.lstsq(X, big.A[:, 6:8], rcond=None); q = np.zeros((4, 12)); w = hi[ax] if d[ax] > 0 else lo[ax]
        for i, (a, b) in enumerate(((lo[u], lo[v]), (hi[u], lo[v]), (hi[u], hi[v]), (lo[u], hi[v]))): q[i, ax] = w; q[i, u] = a; q[i, v] = b; q[i, 6:8] = np.array([a, b, 1]) @ M; q[i, 8:12] = A[int(np.argmin((A[:, u] - a) ** 2 + (A[:, v] - b) ** 2)), 8:12]
        q[:, 9] = np.maximum(q[:, 9], A[:, 9].mean()); q[:, 3:6] = d; q = q if newell(q[:, :3]) @ d > 0 else q[::-1].copy(); out.append(Face(q, big.lay, big.seed))
    return out
def lod(p, keep=.16, lo=24):
    """远处用的低面数版：丢掉小零件，长方体去倒角，曲面做二次误差减面"""
    n0 = sum(len(f.A) - 2 for f in p.faces())
    if n0 < 60: return None
    big = 2 * float(np.linalg.norm(p.half)); fs, out = [], []
    for c in p.comps:
        P = c.pts(); d = float(np.linalg.norm(P.max(0) - P.min(0))); hot = any(f.A[:, 10].max() > .5 and f.lay in LAMPY for f in c.f); L_ = [f for f in c.f if not f.hide and f.lay != REBAR and not (f.tag == 'gap' and d < .3)]
        if not L_ or (d < (.28 * big if p.name.startswith('f_') else min(.12, .07 * big)) and not hot): continue
        if c.convex and all(f.tag in DIRS or isinstance(f.tag, tuple) for f in c.f if not f.hide): out += lodbox(c)
        elif sum(len(f.A) - 2 for f in L_) <= 12 or d < .5 * big and sum(len(f.A) - 2 for f in L_) < 24: out += [f.copy() for f in L_]
        else: out += [f.copy() for f in L_ if f.lay in (SIGN, SCREEN)]; fs += [f for f in L_ if f.lay not in (SIGN, SCREEN)]
    if fs: n = sum(len(f.A) - 2 for f in fs); out += decim(fs, max(lo, int(n * keep)), big)
    return out
def stitch(fs):
    """别的面的顶点落在边上时也插进这条边，减面才不会裂开"""
    from scipy.spatial import cKDTree
    V = np.concatenate([f.A[:, :3] for f in fs]); U = np.unique(np.round(V, 4), axis=0); T = cKDTree(U); E0 = V; E1 = np.concatenate([np.roll(f.A[:, :3], -1, 0) for f in fs]); L = np.linalg.norm(E1 - E0, axis=1); hits = T.query_ball_point((E0 + E1) / 2, L / 2); out = []; k = 0
    for f in fs:
        R = []
        for i in range(len(f.A)):
            R.append(f.A[i]); h = hits[k]; l = L[k]
            if l > 1e-3 and len(h) > 0:
                Q = U[h]; d = (E1[k] - E0[k]) / l; t = (Q - E0[k]) @ d; off = np.linalg.norm(Q - E0[k] - np.outer(t, d), axis=1); m = np.where((off < 2.5e-4) & (t > 5e-4) & (t < l - 5e-4))[0]
                for j in m[np.argsort(t[m])]: R.append(f.A[i] + (f.A[(i + 1) % len(f.A)] - f.A[i]) * t[j] / l)
            k += 1
        out.append(Face(np.array(R), f.lay, f.seed, f.tag))
    return out
def decim(fs, tgt, big):
    """面列表减到大约 tgt 个三角形；层号和颜色从最近的原面抄，跨色的三角形再细分两次"""
    from fast_simplification import simplify; from scipy.spatial import cKDTree
    n0 = sum(len(f.A) - 2 for f in fs)
    if n0 <= tgt * 1.1: return [f.copy() for f in fs]
    src = fs; fs = stitch(fs); I, U, idx = [], [], {}
    def vid(p):
        k = tuple(np.round(p, 4))
        if k not in idx: idx[k] = len(U); U.append(p)
        return idx[k]
    for f in fs:
        q = [vid(p) for p in f.A[:, :3]]; P = f.A[:, :3]; k = len(q); n = newell(P); best, bi = -1, 0
        for st in range(k):
            m = min(np.cross(P[(st + i) % k] - P[st], P[(st + i + 1) % k] - P[st]) @ n for i in range(1, k - 1))
            if m > best: best, bi = m, st
        I += [(q[bi], q[(bi + i) % k], q[(bi + i + 1) % k]) for i in range(1, k - 1)]
    I = np.array([t for t in I if len(set(t)) == 3]); U = np.array(U); c0 = U.mean(0); V, I = simplify((U - c0).astype(np.float32), I.astype(np.int32), target_count=max(4, tgt), agg=5.); V = V.astype(float) + c0
    T = np.concatenate([np.stack([np.repeat(f.A[None, 0], len(f.A) - 2, 0), f.A[1:-1], f.A[2:]], 1) for f in src]); fi = np.repeat(np.arange(len(src)), [len(f.A) - 2 for f in src]); fn = np.cross(T[:, 1, :3] - T[:, 0, :3], T[:, 2, :3] - T[:, 0, :3]); l = np.linalg.norm(fn, axis=1); ok = l > 1e-10; T, fi, fn = T[ok], fi[ok], fn[ok] / l[ok, None]; sc = .12 * big
    S_ = np.concatenate([T[:, :, :3].mean(1)] + [T[:, i, :3] * .7 + T[:, :, :3].mean(1) * .3 for i in range(3)]); tc = cKDTree(np.c_[S_, np.tile(fn, (4, 1)) * sc]); fi4 = np.tile(fi, 4); VT = T.reshape(-1, 12); tv = cKDTree(np.c_[VT[:, :3], VT[:, 3:6] * sc * .7]); out = []; key = lambda f: (f.lay, round(f.seed, 3))
    def emit(Q, n, dep):
        f = src[fi4[tc.query(np.r_[Q.mean(0), n * sc])[1]]]
        if dep and max(np.linalg.norm(Q[i] - Q[i - 1]) for i in range(3)) > .12:
            w = {key(src[fi4[j]]) for j in tc.query(np.c_[Q * .8 + Q.mean(0) * .2, np.repeat(n[None], 3, 0) * sc])[1]}
            if len(w | {key(f)}) > 1 and all(k_[0] == CAR for k_ in w): m = [(Q[i] + Q[(i + 1) % 3]) / 2 for i in range(3)]; [emit(np.array(t), n, dep - 1) for t in ((Q[0], m[0], m[2]), (m[0], Q[1], m[1]), (m[2], m[1], Q[2]), (m[0], m[1], m[2]))]; return
        _, k = tv.query(np.c_[Q, np.repeat(n[None], 3, 0) * sc * .7]); A = VT[k].copy(); A[:, :3] = Q; bad = (A[:, 3:6] @ n) < .35; A[bad, 3:6] = n; uvbox(A, n, np.zeros(3)); out.append(Face(A, f.lay, f.seed))
    for t in I:
        Q = V[t]; n = np.cross(Q[1] - Q[0], Q[2] - Q[0]); l = np.linalg.norm(n)
        if l > 4e-6: emit(Q, n / l, 2)
    return out

STR = {('column', 'slab'): (5000, 900, 2500), ('beam', 'column'): (5000, 500, 1600), ('beam', 'slab'): (900, 150, 700), ('slab', 'slab'): (300, 30, 160), ('column', 'column'): (5000, 800, 2500), ('core', 'slab'): (2500, 200, 900), ('beam', 'core'): (3000, 300, 1200), ('core', 'core'): (2500, 300, 1500),
       ('slab', 'wall'): (260, 40, 150), ('beam', 'wall'): (160, 30, 120), ('column', 'wall'): (120, 20, 90), ('wall', 'wall'): (70, 6, 40), ('core', 'wall'): (120, 20, 90), ('beam', 'beam'): (3000, 100, 600), ('slab', 'stair'): (300, 40, 160), ('stair', 'stair'): (400, 50, 200), ('stair', 'wall'): (150, 12, 60), ('beam', 'stair'): (300, 40, 160), ('column', 'stair'): (300, 40, 160)}

class Asset:
    def __init__(s, name, size=None): s.name, s.size, s.protos, s.pieces, s.links, s.lights, s.lamps, s.nolink, s.occ, s.force, s.extra, s.dirt, s.light, s.cap = name, size, {}, [], [], [], [], set(), [], {}, {}, 1., 1., .40
    def proto(s, *a, **k): p = Proto(*a, **k); p.center(); assert p.name not in s.protos, p.name; s.protos[p.name] = p; return p
    def put(s, name, t=(0, 0, 0), yaw=0, floor=0, anchored=False, R=None):
        """t 是建模原点的位置（不是盒中心）"""
        p = s.protos[name]; R = R if R is not None else rot('y', yaw) if yaw else np.eye(3); s.pieces.append(dict(p=name, R=R, t=np.asarray(t, float) + R @ p.c, floor=floor, anchored=anchored)); return len(s.pieces) - 1
    def aabb(s, q): p = s.protos[q['p']]; h = np.abs(q['R']) @ p.half; return q['t'] - h, q['t'] + h
    def link(s, a, b, k): s.force[(min(a, b), max(a, b))] = k
    def autolink(s, gap=.03):
        B = [s.aabb(q) for q in s.pieces]; lo = np.array([b[0] for b in B]); hi = np.array([b[1] for b in B]); n = len(B); done = {}
        for i in range(n):
            ov = np.minimum(hi[i], hi[i + 1:]) - np.maximum(lo[i], lo[i + 1:]); ok = np.where((ov > -gap).all(1))[0]
            for q in ok:
                j = i + 1 + int(q); o = np.sort(np.maximum(ov[q], 0)); area = max(o[1], .005) * max(o[2], .02); a, b = s.protos[s.pieces[i]['p']], s.protos[s.pieces[j]['p']]; k = tuple(sorted((a.kind, b.kind)))
                if o[1] <= 0 and o[2] <= 0: continue
                if (s.pieces[i]['p'], s.pieces[j]['p']) in s.nolink or (s.pieces[j]['p'], s.pieces[i]['p']) in s.nolink: continue
                if 'glass' in k: v = 1.
                elif k in STR: c, x, y = STR[k]; v = min(max(c * area, x), y)
                else: m = min(a.m, b.m); v = min(max(m * 9.81 * 4 / 1000, 1.5), 60) * (1 if area > .01 else .5)
                if k == ('column', 'wall') and area < .01: continue
                done[(i, j)] = v
        done.update(s.force)
        # 没连到地基（或主体）的一组，挂到最近的件上
        par = list(range(n))
        def root(i):
            while par[i] != i: par[i] = par[par[i]]; i = par[i]
            return i
        for a, b in done: par[root(a)] = root(b)
        while n > 1:
            base = {root(i) for i, q in enumerate(s.pieces) if q['anchored']}; gs = {}
            for i in range(n): gs.setdefault(root(i), []).append(i)
            if not base: base = {max(gs, key=lambda g: sum(s.protos[s.pieces[i]['p']].m for i in gs[g]))}
            lone = [g for g in gs if g not in base]
            if not lone: break
            g = gs[lone[0]]; rest = [i for i in range(n) if root(i) != lone[0] and s.protos[s.pieces[i]['p']].kind != 'glass']; d, a, b = min((float(np.linalg.norm(np.maximum(0, np.maximum(lo[i] - hi[rest], lo[rest] - hi[i])), axis=1).min()), i, rest[int(np.linalg.norm(np.maximum(0, np.maximum(lo[i] - hi[rest], lo[rest] - hi[i])), axis=1).argmin())]) for i in g)
            if d > .12: print('  挂件离得远', s.pieces[a]['p'], '→', s.pieces[b]['p'], round(d, 2))
            m = min(sum(s.protos[s.pieces[i]['p']].m for i in g), 4000); done[(min(a, b), max(a, b))] = min(max(m * 9.81 * 4 / 1000, 1.5), 80); par[root(a)] = root(b)
        s.links = [(a, b, round(float(v), 1)) for (a, b), v in sorted(done.items()) if v > 0]
    def masses(s):
        for p in s.protos.values():
            v = p.solid_volume(); p.vol = v; p.m = p.mass if p.mass is not None else max(.05, v * DENS[p.mat])
    def bake(s, rays=72, inst=3, dmax=4., ground=0., light=1.):
        """把遮蔽、露天、脏污、室内灯光烘进顶点色。同一原型取几个实例平均；每个面只在它露在外面的实例里取（转角的板端就不会黑）"""
        from embreex import rtcore_scene as rs, mesh_construction as mc
        T = []
        for q in s.pieces:
            p = s.protos[q['p']]
            if p.kind == 'glass': continue
            for f in p.faces():
                P = f.A[:, :3] @ q['R'].T + q['t']
                T += [[P[0], P[i], P[i + 1]] for i in range(1, len(P) - 1)]
        g = 60.; T += [[[-g, ground, g], [g, ground, g], [g, ground, -g]], [[-g, ground, g], [g, ground, -g], [-g, ground, -g]]] + s.occ
        T = np.array(T, np.float32); N = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); sc = rs.EmbreeScene(); mc.TriangleMesh(sc, T)
        def cast(o, d): h = sc.run(o.astype(np.float32), d.astype(np.float32), output=1); return h['tfar'], h['primID']
        r = np.random.default_rng(1); hemi = lambda m: (lambda i: (lambda z, rr, ph: np.stack([rr * np.cos(ph), rr * np.sin(ph), z], 1))(np.sqrt(1 - i / m), np.sqrt(i / m), i * 2.399963))(np.arange(m) + .5); H = hemi(rays); Hs = hemi(20)
        up = np.array([[.35 * math.sqrt(k / 9) * math.cos(k * 2.4), 1, .35 * math.sqrt(k / 9) * math.sin(k * 2.4)] for k in range(9)]); up /= np.linalg.norm(up, axis=1, keepdims=True)
        lamps = s.lamps; Lp = np.array([l[0] for l in lamps]).reshape(-1, 3); Li = np.array([l[1] for l in lamps]); r0 = np.random.default_rng(3)
        def rays_(o, n, H, dm):
            K, m = len(o), len(H); a = np.where(np.abs(n[:, 1:2]) < .9, [[0, 1., 0]], [[1., 0, 0]]); t = np.cross(a, n); t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9; b = np.cross(n, t)
            D = (H[None, :, 0:1] * t[:, None] + H[None, :, 1:2] * b[:, None] + H[None, :, 2:3] * n[:, None]).reshape(-1, 3); tf, pid = cast(np.repeat(o, m, 0), D); hit = pid >= 0
            back = np.zeros(len(D), bool); back[hit] = (N[pid[hit]] * D[hit]).sum(1) > 0; occ = np.where(hit, np.clip(1 - tf / dm, 0, 1), 0).reshape(K, m); return occ.mean(1), back.reshape(K, m).mean(1)
        for p in s.protos.values():
            qs = [q for q in s.pieces if q['p'] == p.name]
            if not qs:
                for f in p.faces(): f.A[:, 8] = .9; f.A[:, 9] = .15; f.A[:, 11] = .5
                continue
            fs = p.faces()
            if not fs: continue
            cnt = np.array([len(f.A) for f in fs]); off = np.cumsum([0] + list(cnt)); V = np.concatenate([f.A for f in fs]); ctr = np.concatenate([np.repeat(f.A[:, :3].mean(0)[None], len(f.A), 0) for f in fs]); lay = np.repeat([f.lay for f in fs], cnt)
            qs = [qs[k] for k in r0.permutation(len(qs))[:48]]; sel = np.ones((len(fs), len(qs)), bool)
            if len(qs) > 1:
                fc = np.array([f.A[:, :3].mean(0) for f in fs]); fn = np.array([unit(newell(f.A[:, :3])) for f in fs]); op = np.zeros((len(fs), len(qs)))
                for k, q in enumerate(qs): oc, bk = rays_((fc + fn * .012) @ q['R'].T + q['t'], fn @ q['R'].T, Hs, 1.); op[:, k] = np.where(bk > .5, 0, 1 - oc)
                pk = {}; [pk.setdefault((*np.round(fn[i], 1), round(float(fc[i] @ fn[i]), 2)), []).append(i) for i in range(len(fs))]  # 同一平面上的面用同一批实例，不然拼缝两边亮度不同
                for g_ in pk.values(): op[g_] = op[g_].mean(0)
                sel = op >= .6 * op.max(1, keepdims=True); sel &= np.cumsum(sel, 1) <= inst
            pt = V[:, :3] + V[:, 3:6] * .012; dc = ctr - V[:, :3]; ld = np.linalg.norm(dc, axis=1, keepdims=True); pt = pt + dc / np.maximum(ld, 1e-9) * np.minimum(.04, ld * .4); K0 = len(V)
            acc = np.zeros((K0, 4)); wt = np.zeros(K0)
            for k, q in enumerate(qs):
                vi = np.where(np.repeat(sel[:, k], cnt))[0]; K = len(vi)
                if not K: continue
                o = pt[vi] @ q['R'].T + q['t']; n = V[vi, 3:6] @ q['R'].T; oc, bk = rays_(o, n, H, dmax); inside = bk > .5; ao = 1 - oc
                U = (up[None] + n[:, None] * .25).reshape(-1, 3); U /= np.linalg.norm(U, axis=1, keepdims=True); tf, pid = cast(np.repeat(o + n * .03, 9, 0), U); sky = (pid < 0).reshape(K, 9).mean(1) * (n[:, 1] > -.4)
                li = np.zeros(K)
                for c, I in zip(Lp, Li):
                    d = c - o; ds = np.linalg.norm(d, axis=1); m = ds < 7
                    if not m.any(): continue
                    dn = d / ds[:, None]; cs = np.clip((dn * n).sum(1) * .7 + .3, 0, 1); tf, pid = cast(o[m], dn[m]); vis = (pid < 0) | (tf > ds[m] - .12); li[m] += I * cs[m] * vis / (1.2 + ds[m] ** 2)
                ny, h = n[:, 1], o[:, 1]; ns = np.array([noise(x, 1.3) for x in o]); wall = np.abs(ny) < .5; out = np.clip(sky * 1.5, 0, 1)
                ind = np.isin(lay[vi], list(INDOOR)); gr = np.where(ind, .16, 1.) * (np.where(wall, .1 + .28 * ns, .22 + .35 * ns) * (.3 + .7 * out) + np.where(wall, .26 * np.exp(-np.maximum(h - ground, 0) / .3), 0) * (ao < 1) + .25 * np.clip(1 - ao, 0, 1))
                w = np.where(inside, 1e-4, 1.); acc[vi] += np.stack([ao, gr, li, sky], 1) * w[:, None]; wt[vi] += w
            acc /= np.maximum(wt, 1e-9)[:, None]; bad = wt < .5
            if getattr(s, 'weld', False):  # 同一处、同朝向、同层的顶点取一样的值，墙面不会一格亮一格暗
                inv = np.unique(np.round(np.c_[V[:, :3], V[:, 3:6] * .5, lay], 3), axis=0, return_inverse=True)[1].reshape(-1); g_ = np.where(bad, 0., 1.); n_ = np.bincount(inv, g_); ok = n_[inv] > 0; acc[ok] = np.stack([np.bincount(inv, acc[:, c] * g_) / np.maximum(n_, 1) for c in range(4)], 1)[inv][ok]; bad = ~ok
            for k, f in enumerate(fs):
                v = acc[off[k]:off[k + 1]]; b_ = bad[off[k]:off[k + 1]]
                if b_.any() and not b_.all(): v[b_] = v[~b_].mean(0)
                elif b_.all():  # 整面都埋在别的件里：借同朝向的面
                    m = ~bad & (V[:, 3:6] @ f.A[0, 3:6] > .9)
                    if m.any(): v[:] = acc[m].mean(0)
                ins = np.clip(1.15 - v[:, 3] / .3, 0, 1); lit = len(Lp) and (f.lay not in LAMPY or f.lay == SIGN and f.A[:, 10].max() < .15) and f.tag != 'gap' and ins.max() > .1 and v[:, 2].mean() > .012  # 灯照得到、淋不着雨的面，不分层，按各层反光写进自发光
                f.A[:, 8] = np.clip(v[:, 0], .22 if lit else getattr(s, 'aofab', .04) if f.lay == FABRIC else .04, 1) ** 1.15; f.A[:, 9] = np.clip((f.A[:, 9] + v[:, 1] * (.35 if lit else 1)) * s.dirt, 0, 1); f.A[:, 11] = np.clip(v[:, 3], 0, 1) * (.15 if f.tag == 'dry' else 1)
                if f.tag == 'gap': f.A[:, 8] = .04; f.A[:, 9] = .6; f.A[:, 11] = 0  # 缝里：黑、不湿、不反光
                if f.lay in INDOOR or f.tag == 'in' or lit: f.A[:, 10] = np.clip(np.maximum(f.A[:, 10], v[:, 2] * light * LITK.get(f.lay, .8) * (ins if f.tag != 'in' else 1)), 0, s.cap)
    def finish(s, seed=5, out=None):
        s.masses(); s.autolink(); s.bake(light=s.light); r = np.random.default_rng(seed)
        for p in s.protos.values():
            if p.nchunk: fracture(p, r)
            p.low = p.lowf(p) if getattr(p, 'lowf', None) else lod(p) if p.kind != 'glass' and not os.environ.get('NOLOD') else None
        s.write(out or os.environ.get('CITY_OUT') or os.path.join(ROOT, 'public/assets/city'))
    def write(s, out):
        os.makedirs(out, exist_ok=True); g = Glb(); g.small = getattr(s, 'small', False); J = dict(name=s.name, glb=s.name + '.glb', size=None, protos={}, pieces=[], links=[list(l) for l in s.links]); r4 = lambda v: [round(float(x), 4) for x in v]
        for p in s.protos.values():
            g.mesh(p.name, p.faces()); tot = sum(c['vol'] for c in p.chunks) or 1; ch = []
            for i, c in enumerate(p.chunks): nm = f'{p.name}_c{i}'; g.mesh(nm, c['faces']); ch.append(dict(mesh=nm, pos=r4(c['pos']), half=r4(c['half']), mass=round(p.m * c['vol'] / tot, 3)))
            J['protos'][p.name] = dict(mesh=p.name, kind=p.kind, mat=p.mat, half=r4(p.half), mass=round(p.m, 3), toughness=p.tough, collider=p.collider, chunks=ch)
            if p.solid: J['protos'][p.name]['solid'] = [r4([*((lo + hi) / 2 - p.c), *(hi - lo) / 2]) for lo, hi in (np.array(b, float).reshape(3, 2).T for b in p.solid)]
            if getattr(p, 'low', None): g.mesh(p.name + '_l', p.low); J['protos'][p.name]['lod'] = p.name + '_l'
        lo, hi = np.full(3, 1e9), np.full(3, -1e9)
        for q in s.pieces:
            a, b = s.aabb(q); lo, hi = np.minimum(lo, a), np.maximum(hi, b); d = dict(p=q['p'], t=r4(q['t']))
            if not np.allclose(q['R'], np.eye(3)): d['q'] = quat(q['R'])
            d['floor'] = q['floor']
            if q['anchored']: d['anchored'] = True
            J['pieces'].append(d)
        J['size'] = r4(s.size if s.size is not None else hi - lo)
        if s.lights: J['lights'] = s.lights
        J.update(s.extra); used = {q['p'] for q in J['pieces']}; al = getattr(s, 'alias', []); allp = J['protos']; J['protos'] = {k: v for k, v in allp.items() if k in used}; sh = getattr(s, 'share', None)
        if sh: J['glb'] = sh + '.glb'
        for nm, sw in al: Q = dict(J, name=nm, pieces=[dict(q, p=sw.get(q['p'], q['p'])) for q in J['pieces']]); u2 = {q['p'] for q in Q['pieces']}; Q['protos'] = {k: v for k, v in allp.items() if k in u2}; json.dump(Q, open(os.path.join(out, nm + '.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
        sh or g.save(os.path.join(out, s.name + '.glb')); json.dump(J, open(os.path.join(out, s.name + '.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
        tri = sum(g.tris[q['p']] for q in s.pieces); print(f"{s.name}: 构件 {len(s.pieces)} 原型 {len(s.protos)} 连接 {len(s.links)} 完整三角形 {tri} 远处 {sum(g.tris.get(q['p'] + '_l', g.tris[q['p']]) for q in s.pieces)} 碎块 {sum(len(p.chunks) for p in s.protos.values())} glb {os.path.getsize(os.path.join(out, J['glb'])) / 1e6 if os.path.exists(os.path.join(out, J['glb'])) else 0:.2f}MB")

class Glb:
    def __init__(s): s.bin = bytearray(); s.views, s.acc, s.meshes, s.nodes, s.tris = [], [], [], [], {}
    def buf(s, a, comp, typ, target, norm=False, mm=False):
        while len(s.bin) % 4: s.bin.append(0)
        b = a.tobytes(); s.views.append(dict(buffer=0, byteOffset=len(s.bin), byteLength=len(b), target=target)); s.bin += b; d = dict(bufferView=len(s.views) - 1, componentType=comp, count=len(a), type=typ)
        if norm: d['normalized'] = True
        if mm: d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
        s.acc.append(d); return len(s.acc) - 1
    def nrm(s, N):
        """法线存成 8 位（每个顶点省 8 字节），大楼用"""
        q = np.zeros((len(N), 4), np.int8); q[:, :3] = np.round(N * 127); i = s.buf(q, 5120, 'VEC3', 34962, True); s.views[-1]['byteStride'] = 4; return i
    def mesh(s, name, faces):
        V, I, n = [], [], 0
        for f in faces:
            k = len(f.A); X = np.empty((k, 14)); X[:, :8] = f.A[:, :8]; X[:, 8] = f.lay; X[:, 9] = f.seed; X[:, 10:14] = f.A[:, 8:12]; P = f.A[:, :3]; best, bi = -1, 0
            if k > 4:  # 选一个扇心，避免细长三角
                for st in range(k):
                    m = min(np.linalg.norm(np.cross(P[(st + i) % k] - P[st], P[(st + i + 1) % k] - P[st])) for i in range(1, k - 1))
                    if m > best: best, bi = m, st
            tri = [(bi, (bi + i) % k, (bi + i + 1) % k) for i in range(1, k - 1)]; tri = [t for t in tri if np.linalg.norm(np.cross(P[t[1]] - P[t[0]], P[t[2]] - P[t[0]])) > 1.2e-7]
            if tri: V.append(X); I += [(a + n, b + n, c + n) for a, b, c in tri]; n += k
        V = np.concatenate(V).astype(np.float32); I = np.array(I); K = np.round(V, 5); _, idx, inv = np.unique(K, axis=0, return_index=True, return_inverse=True); V = V[idx]; I = inv.reshape(-1)[I]; q = V[I][:, :, :3].astype(float); I = I[np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) > 4e-10]
        N = V[:, 3:6]; N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-6)
        at = dict(POSITION=s.buf(V[:, :3], 5126, 'VEC3', 34962, mm=True), NORMAL=s.nrm(N) if getattr(s, 'small', 0) else s.buf(N.astype(np.float32), 5126, 'VEC3', 34962), TEXCOORD_0=s.buf(V[:, 6:8], 5126, 'VEC2', 34962), TEXCOORD_1=s.buf(V[:, 8:10], 5126, 'VEC2', 34962),
                  COLOR_0=s.buf(np.round(np.clip(V[:, 10:14], 0, 1) * 255).astype(np.uint8), 5121, 'VEC4', 34962, True))
        big = len(V) > 65535; ix = s.buf(I.reshape(-1).astype(np.uint32 if big else np.uint16), 5125 if big else 5123, 'SCALAR', 34963)
        s.meshes.append(dict(name=name, primitives=[dict(attributes=at, indices=ix)])); s.nodes.append(dict(name=name, mesh=len(s.meshes) - 1)); s.tris[name] = len(I)
    def save(s, path):
        J = dict(asset=dict(version='2.0', generator='try-kit'), scene=0, scenes=[dict(nodes=list(range(len(s.nodes))))], nodes=s.nodes, meshes=s.meshes, accessors=s.acc, bufferViews=s.views, buffers=[dict(byteLength=len(s.bin))])
        while len(s.bin) % 4: s.bin.append(0)
        J['buffers'][0]['byteLength'] = len(s.bin); j = json.dumps(J, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
        with open(path, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(s.bin))); f.write(struct.pack('<II', len(j), 0x4E4F534A)); f.write(j); f.write(struct.pack('<II', len(s.bin), 0x004E4942)); f.write(s.bin)

def tiles(n, a, b):
    """n 等分的边界"""
    return list(np.linspace(a, b, n + 1))
def grid3(a, b, e=.35, mid=True):
    """离两端 e 处加分割线，长的再加中线"""
    l = b - a
    if l < e * 2.4: return [(a + b) / 2] if l > .3 else []
    g = [a + e, b - e]
    if mid and l > e * 5: g.insert(1, (a + b) / 2)
    return g
