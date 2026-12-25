"""动捕统一入口：把 CMU、100STYLE、ACCAD 三个库的任意一段按名字读成我们的 22 根骨头，并出连拍。选材、切段、拼接都从这里拿数据。
名字写法：cmu:16_08 | accad:Male2_E4_CrossRight | style:Neutral_SR
用法（在 sim 上，见 hero.sh）：
  python3 mocap.py sheet 出图.jpg 名字[@起-止][~] …      每段一行，侧视（上）和正视（下），~ 表示左右镜像
  python3 mocap.py info 名字 …                            时长、速度、胯最高最低、转了多少度
ACCAD 的零姿势是乱的（每个演员一套），所以用同一演员的站立段做标定：骨头转动 = 现在 × 站立时的逆 × 我们站立时的朝向。"""
import numpy as np, sys, os, glob, functools
from scipy.spatial.transform import Rotation as R
import anim as A
CORE, CI, CP, OFFS = A.CORE, A.CI, A.CP, A.OFFS
D = '/content/char/dl/'
AM = dict(hips='Hips', spine1='Spine', chest='Spine1', neck='Neck', head='Head', clav='Shoulder', uparm='Arm', loarm='ForeArm', hand='Hand', thigh='UpLeg', calf='Leg', foot='Foot', toe='ToeBase')
KID = dict(uparm='loarm', loarm='hand', thigh='calf', calf='foot', foot='toe')
def side(n): return (n[:-1], n[-1]) if n[-1] in 'LR' and n[:-1] in AM else (n, '')
def find(n):
    g = glob.glob(D + 'accad/**/' + n + '.bvh', recursive=True); assert g, n; return g[0]
def arc(a, b):
    """a -> b 的最小转动，成批"""
    a = a / np.linalg.norm(a, axis=-1, keepdims=True); b = b / np.linalg.norm(b, axis=-1, keepdims=True); c = np.cross(a, b); s = np.linalg.norm(c, axis=-1, keepdims=True); t = np.arctan2(s, (a * b).sum(-1, keepdims=True)); return R.from_rotvec(c / np.maximum(s, 1e-9) * t).as_matrix()
@functools.lru_cache(None)
def stand_of(actor):
    """演员站立那一段的平均姿势：各骨世界旋转、关节位置，已经转成朝 +Z"""
    nm, par, off, G, P, dt = A.bvh(find(dict(Female1='Female1_A01_Stand', Male1='Male1_A1_Stand', Male2='Male2_A1_Stand')[actor])); ix = {n: i for i, n in enumerate(nm)}; k = len(G) // 2
    r = P[k, ix['RightUpLeg']] - P[k, ix['LeftUpLeg']]; h = np.arctan2(-r[0], -r[2]) if False else np.arctan2(r[2], -r[0]); M = R.from_euler('y', -h).as_matrix(); return ix, M @ G[k], (P[k] - P[k, ix['Hips']]) @ M.T
def accad(n):
    act = n.split('_')[0]; six, G0, P0 = stand_of(act); nm, par, off, G, P, dt = A.bvh(find(n)); ix = {x: i for i, x in enumerate(nm)}; n_ = len(G); Gs = np.zeros((n_, len(CORE), 3, 3)); K = lambda b, s: ({'L': 'Left', 'R': 'Right', '': ''}[s]) + AM[b]
    c = {}
    for i, x in enumerate(CORE):
        b, s = side(x)
        if b == 'spine2': c[x] = None; continue
        k = K(b, s); O = np.eye(3)
        if b in KID:                                              # 站立时我们这根骨头该朝哪：按动捕里的关节方向摆
            d = P0[six[K(KID[b], s)]] - P0[six[k]]; e = OFFS[CI[KID[b] + s]]; e = e if b != 'foot' else np.array([0, e[1], e[2]]);
            if b == 'foot': O = R.from_euler('y', np.arctan2(d[0], d[2])).as_matrix()
            elif b in ('uparm', 'loarm'): O = R.from_euler('z', -75 if s == 'L' else 75, degrees=True).as_matrix(); O = arc(O @ e, d) @ O
            else: O = arc(e, d)
        elif b == 'toe': O = c['foot' + s]
        elif b == 'hand': O = c['loarm' + s]
        c[x] = O; q = ix.get(k); assert q is not None, (n, k); g = G[:, q] @ (G0[six[k]].T @ O)
        if b in ('uparm', 'loarm', 'thigh', 'calf'): d = P[:, ix[K(KID[b], s)]] - P[:, q]; g = arc(np.einsum('nij,j->ni', g, e), d) @ g   # 方向以关节位置为准
        Gs[:, i] = g
    a, b = CI['spine1'], CI['chest']; Gs[:, CI['spine2']] = (R.from_rotvec((R.from_matrix(Gs[:, b]) * R.from_matrix(Gs[:, a]).inv()).as_rotvec() * .5) * R.from_matrix(Gs[:, a])).as_matrix()
    L = Gs.copy()
    for i in range(len(CORE)):
        if CP[i] >= 0: L[:, i] = np.swapaxes(Gs[:, CP[i]], 1, 2) @ Gs[:, i]
    ln = lambda a, b: np.linalg.norm(P0[six[a]] - P0[six[b]]); k = A.LEG / (ln('LeftUpLeg', 'LeftLeg') + ln('LeftLeg', 'LeftFoot')); hj = (P[:, ix['LeftUpLeg']] + P[:, ix['RightUpLeg']]) / 2 * k; o = (OFFS[CI['thighL']] + OFFS[CI['thighR']]) / 2; return L, hj - np.einsum('nij,j->ni', L[:, 0], o), dt
@functools.lru_cache(64)
def _get(name):
    k, n = name.split(':')
    if k == 'cmu': L, r, dt = A.load(D + f'cm/{n}.bvh', 'cmu', 1)
    elif k == 'style': L, r, dt = A.load(D + f'style/100STYLE/{n.rsplit("_", 1)[0]}/{n}.bvh', 'style', 0)
    else: L, r, dt = accad(n)
    g = np.percentile(A.ground(L, r), 5); r = r.copy(); r[:, 1] -= g; return L, r, dt
def mirror(L, r):
    """左右互换"""
    S = np.diag([-1., 1, 1]); o = np.zeros_like(L)
    for i, x in enumerate(CORE): b, s = side(x); j = CI[b + {'L': 'R', 'R': 'L'}[s]] if s else i; o[:, i] = S @ L[:, j] @ S
    return o, r * [-1, 1, 1]
def get(name, t0=None, t1=None, fps=30, mir=False, face=True):
    """切一段并重采样。face：第一帧转成朝 +Z、水平位置归零"""
    L, r, dt = _get(name); T = (len(L) - 1) * dt; t0 = 0 if t0 is None else t0; t1 = T if t1 is None else min(t1, T); n = max(2, int(round((t1 - t0) * fps)) + 1); L, r = A.slerp_to(L, r, t0 / dt, min(t1 / dt, len(L) - 1), n)
    if mir: L, r = mirror(L, r)
    if face: L, r = A.turn(L, r, -A.yaw(L[:1])[0]); r = r - [r[0, 0], 0, r[0, 2]]
    return L, r
def parse(s):
    m = s.endswith('~'); s = s.rstrip('~'); n, _, t = s.partition('@'); a = [float(x) for x in t.split('-')] if t else [None, None]; return n, a[0], a[1], m
def sheet(items, out, cells=int(os.environ.get('CELLS', 16)), H=int(os.environ.get('CH', 132)), W=112):
    from PIL import Image, ImageDraw
    rows = []
    for s in items:
        try: n, a, b, m = parse(s); L, r = get(n, a, b, 30, m)
        except Exception as e: print('失败', s, repr(e)[:160]); continue
        G, P = A.fk(r, L); N = len(L); im = Image.new('RGB', (W * cells, H * 2), 'white'); d = ImageDraw.Draw(im); sc = 62 * H / 132; h = A.yaw(L)
        for q in range(cells):
            f = int(round(q * (N - 1) / (cells - 1))); ox = W * q + W // 2
            for k, ax in ((0, 2), (1, 0)):
                by = H * (k + 1) - 8; d.line([(W * q + 4, by), (W * q + W - 4, by)], fill=(205, 205, 205)); c = P[f, 0]
                for i in range(1, len(CORE)):
                    u, v = P[f, CP[i]], P[f, i]; col = (205, 40, 40) if CORE[i].endswith('L') else (40, 60, 210) if CORE[i].endswith('R') else (0, 0, 0); pt = lambda p: (ox + (p[ax] - c[ax]) * sc * (1 if k == 0 else -1), by - p[1] * sc); d.line([pt(u), pt(v)], fill=col, width=2)
                e = P[f, CI['head']] + G[f, CI['head']] @ [0, .10, .02]; z = G[f, CI['head']] @ [0, 0, .16]; x, y = pt(e); d.ellipse([x - 6, y - 7, x + 6, y + 7], outline=(0, 0, 0)); d.line([(x, y), pt(e + z)], fill=(230, 140, 0), width=2)
            t = (a or 0) + f / 30; d.text((W * q + 3, H * 2 - 22 + 11), f'{t:.2f}', fill=(120, 120, 120))
        mv = r[-1] - r[0]; d.text((4, 2), f"{s}  {(N-1)/30:.2f}s  dx{mv[0]:.1f} dz{mv[2]:.1f}  yaw{np.degrees(np.unwrap(h)[-1]-h[0]):.0f}  hip{r[:,1].min():.2f}..{r[:,1].max():.2f}", fill=(0, 0, 0)); rows.append(np.array(im))
    Image.fromarray(np.vstack(rows)).save(out, quality=88)
if __name__ == '__main__':
    if sys.argv[1] == 'sheet': sheet(sys.argv[3:], sys.argv[2])
    elif sys.argv[1] == 'info':
        for s in sys.argv[2:]:
            n, a, b, m = parse(s); L, r = get(n, a, b, 30, m); v = np.linalg.norm(np.diff(r[:, [0, 2]], axis=0), axis=1) * 30; h = np.degrees(np.unwrap(A.yaw(L))); print(f"{s:40s} {(len(L)-1)/30:6.2f}s 速度 中{np.median(v):.2f} 峰{np.percentile(v,95):.2f} 胯{r[:,1].min():.2f}..{r[:,1].max():.2f} 转{h[-1]-h[0]:.0f}度")
