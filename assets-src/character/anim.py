"""动捕 -> 我们的骨架。站立来自 100STYLE（CC BY 4.0），走跑跳来自 CMU。产物 public/assets/character/clips.{json,bin}。
每段存：每帧 hips 位置(3) + 各骨局部四元数(4*22 根，手指不存)，int16；循环段去掉前进位移，1 个循环 = 1 个复步。
走跑段都过一遍 plant()：左右脚分开找支撑段，按靴底网格的最低点压到地面，支撑期脚掌按速度匀速后退（不滑），离地着地的相位写进 clips.json 的 con。"""
import numpy as np, json, os, sys
from body import NAMES, PAR, IDX
from scipy.spatial.transform import Rotation as R, Slerp
D = '/content/char/dl/'; W = '/content/char/work/'
CORE = [n for n in NAMES if not n.startswith(('thumb', 'index', 'middle', 'ring', 'pinky'))]; CI = {n: i for i, n in enumerate(CORE)}; CP = [-1 if PAR[IDX[n]] < 0 else CI[NAMES[PAR[IDX[n]]]] for n in CORE]
def bvh(p):
    names, par, off, ch, st, cur, end = [], [], [], [], [], -1, False; L = open(p).read().split('\n'); i = 0
    while 'MOTION' not in L[i]:
        t = L[i].split(); i += 1
        if not t: continue
        if t[0] in ('ROOT', 'JOINT'): names.append(t[1]); par.append(cur); off.append([0, 0, 0]); ch.append([]); cur = len(names) - 1; st.append(cur)
        elif t[0] == 'End': end = True; st.append(cur)
        elif t[0] == 'OFFSET' and not end: off[cur] = [float(x) for x in t[1:4]]
        elif t[0] == 'CHANNELS': ch[cur] = t[2:]
        elif t[0] == '}': st.pop(); end = False; cur = st[-1] if st else -1
    n = int(L[i + 1].split()[-1]); dt = float(L[i + 2].split()[-1]); M = np.array([[float(x) for x in l.split()] for l in L[i + 3:i + 3 + n]]); k = 0; rot = np.zeros((n, len(names), 3, 3)); pos = np.zeros((n, 3))
    for j, c in enumerate(ch):
        d = M[:, k:k + len(c)]; k += len(c); a = [q for q, x in enumerate(c) if 'rot' in x.lower()]; rot[:, j] = R.from_euler(''.join(c[q][0] for q in a).upper(), d[:, a], degrees=True).as_matrix()
        if j == 0: b = {x[0]: q for q, x in enumerate(c) if 'pos' in x.lower()}; pos = d[:, [b['X'], b['Y'], b['Z']]]
    off = np.array(off); G = rot.copy(); P = np.zeros((n, len(names), 3)); P[:, 0] = pos
    for j in range(1, len(names)): p = par[j]; P[:, j] = P[:, p] + np.einsum('nij,j->ni', G[:, p], off[j]); G[:, j] = G[:, p] @ rot[:, j]
    return names, par, off, G, P, dt
MAP = {'style': dict(hips='Hips', spine1='Chest', spine2='Chest2', chest='Chest4', neck='Neck', head='Head', clav='Collar', uparm='Shoulder', loarm='Elbow', hand='Wrist', thigh='Hip', calf='Knee', foot='Ankle', toe='Toe'),
       'cmu': dict(hips='Hips', spine1='LowerBack', spine2='Spine', chest='Spine1', neck='Neck1', head='Head', clav='Shoulder', uparm='Arm', loarm='ForeArm', hand='Hand', thigh='UpLeg', calf='Leg', foot='Foot', toe='ToeBase')}
B = np.load(W + 'body.npz'); JT = B['J0']; G0 = B['G0']
OFFS = np.array([G0[PAR[IDX[n]]].T @ (JT[IDX[n]] - JT[PAR[IDX[n]]]) if PAR[IDX[n]] >= 0 else [0, 0, 0] for n in CORE])   # T 字姿势下的骨偏移
SOLE = .026; ANK = float(B['P'][IDX['footL']][1]) + SOLE; LEG = -(OFFS[CI['calfL']][1] + OFFS[CI['footL']][1])
def fk(root, L):
    n = len(L); G = np.zeros((n, len(CORE), 3, 3)); P = np.zeros((n, len(CORE), 3))
    for i in range(len(CORE)):
        p = CP[i]
        if p < 0: G[:, i] = L[:, i]; P[:, i] = root
        else: G[:, i] = G[:, p] @ L[:, i]; P[:, i] = P[:, p] + np.einsum('nij,j->ni', G[:, p], OFFS[i])
    return G, P
def load(path, kind, a=0, b=None, ref=None):
    """返回 30fps 之外的原始帧率数据：局部旋转、hips 位置（米，已按腿长缩放）、dt"""
    nm, par, off, G, P, dt = bvh(path); ix = {n: i for i, n in enumerate(nm)}; m = MAP[kind]; S = slice(a, b); sc = .01 if kind == 'style' else .056444
    Gs = np.zeros((len(G[S]), len(CORE), 3, 3))
    for i, n in enumerate(CORE):
        s = n[-1] if n[:-1] in m and n[-1] in 'LR' else ''; k = ({'L': 'Left', 'R': 'Right'}[s] if s else '') + m[n[:-1] if s else n]; g = G[:, ix[k]]
        if kind == 'cmu': g = g @ np.swapaxes(G[0, ix[k]], 0, 0).T     # 第一帧是 T 字
        Gs[:, i] = g[S]
    L = Gs.copy()
    for i in range(len(CORE)):
        if CP[i] >= 0: L[:, i] = np.swapaxes(Gs[:, CP[i]], 1, 2) @ Gs[:, i]
    hj = (P[:, ix[('LeftHip' if kind == 'style' else 'LeftUpLeg')]] + P[:, ix[('RightHip' if kind == 'style' else 'RightUpLeg')]]) / 2 * sc
    ls = -(off[ix['LeftKnee' if kind == 'style' else 'LeftLeg']] + off[ix['LeftAnkle' if kind == 'style' else 'LeftFoot']])[1] * sc if kind == 'style' else np.linalg.norm(off[ix['LeftLeg']]) * sc + np.linalg.norm(off[ix['LeftFoot']]) * sc
    k = LEG / ls; hj = hj[S] * k; c = (OFFS[CI['thighL']] + OFFS[CI['thighR']]) / 2; root = hj - np.einsum('nij,j->ni', L[:, 0], c)
    return L, root, dt
def ground(L, root):
    """把支撑脚压到地面：脚踝或脚尖的最低点对齐鞋底"""
    _, P = fk(root, L); low = np.minimum(P[:, [CI['footL'], CI['footR']], 1].min(1) - ANK, P[:, [CI['toeL'], CI['toeR']], 1].min(1) - (JT[IDX['toeL']][1] - B['v0'][:int(B['nb']), 1].min() + SOLE)); return low
def yaw(L):
    f = L[:, 0] @ np.array([0, 0, 1.]); return np.arctan2(f[:, 0], f[:, 2])
def turn(L, root, a):
    M = R.from_euler('y', a).as_matrix(); L = L.copy(); L[:, 0] = M @ L[:, 0]; return L, root @ M.T
def slerp_to(L, root, t0, t1, n):
    """时间重采样"""
    T = np.arange(len(L)); q = np.linspace(t0, t1, n); o = np.zeros((n,) + L.shape[1:])
    for i in range(L.shape[1]): o[:, i] = Slerp(T, R.from_matrix(L[:, i]))(q).as_matrix()
    return o, np.stack([np.interp(q, T, root[:, k]) for k in range(3)], 1)
def close(L, root, lin):
    """首尾差值线性摊到整段；最后一帧等于第一帧后丢弃"""
    n = len(L); u = np.linspace(0, 1, n); o = L.copy()
    for i in range(L.shape[1]):
        d = (R.from_matrix(L[0, i]) * R.from_matrix(L[-1, i]).inv()).as_rotvec(); o[:, i] = (R.from_rotvec(np.outer(u, d)) * R.from_matrix(L[:, i])).as_matrix()
    e = root[-1] - root[0]; return o[:-1], (root - np.outer(u, e))[:-1], e
def cycle(path, kind, a, b, N=48, fwd=1, dmin=.55, dmax=1.5, vr=(0, 99)):
    """找姿势首尾最像的一个复步，转成朝 +Z、原地、首尾相接，再滚动到相位 0 = 左脚跟落地"""
    L, root, dt = load(path, kind, a, b); q = max(1, round(1 / 60 / dt)); _, P = fk(root, L); h = np.unwrap(yaw(L)); X = P - root[:, None]; X = np.einsum('nij,nkj->nki', R.from_rotvec(np.outer(-h, [0, 1, 0])).as_matrix(), X).reshape(len(X), -1); X = np.hstack([X, root[:, 1:2]]); V = np.gradient(X, axis=0) / dt * .06; X = np.hstack([X, V]); best = (1e9,)
    n = len(X); S = np.arange(0, n - int(dmin / dt), q)
    for g in range(int(dmin / dt), min(n - 1, int(dmax / dt)), q):
        s = S[S + g < n]; er = np.linalg.norm(X[s] - X[s + g], axis=1) + .8 * np.abs(h[s + g] - h[s]); v = np.linalg.norm((root[s + g] - root[s])[:, [0, 2]], axis=1) / (g * dt); er = er + 9 * ((v < vr[0]) | (v > vr[1]))
        i = er.argmin()
        if er[i] < best[0]: best = (er[i], s[i], s[i] + g, v[i])
    err, s, e, v = best; d = root[e] - root[s]; ang = np.arctan2(d[0] * fwd, d[2] * fwd); L, root = turn(L, root, -ang); l, r = slerp_to(L, root, s, e, N + 1); l, r, mv = close(l, r, True); r[:, [0, 2]] -= r[:, [0, 2]].mean(0)
    g = np.percentile(ground(l, r), 12); r[:, 1] -= g; _, P = fk(r, l); k = int((P[:, CI['footL'], 2] * fwd).argmax()); l = np.roll(l, -k, 0); r = np.roll(r, -k, 0)
    print(os.path.basename(path), f'误差{err:.2f} 帧{s}-{e} 时长{(e-s)*dt:.2f}s 速度{v:.2f} 步幅{v*(e-s)*dt:.2f} 离地修正{g:.3f} hips高{r[:, 1].mean():.3f}')
    return dict(L=l, root=r, dur=(e - s) * dt, speed=float(v), loop=True, strides=1)
def segment(path, kind, t0, t1, fps=30, loop=False, face=True):
    L, root, dt = load(path, kind, 1 if kind == 'cmu' else 0, None); a, b = t0 / dt, min(t1 / dt, len(L) - 1); n = int((b - a) * dt * fps) + 1; g = np.percentile(ground(L, root), 5); l, r = slerp_to(L, root, a, b, n); r[:, 1] -= g; d = r[-1] - r[0]
    an = np.arctan2(d[0], d[2]) if np.hypot(d[0], d[2]) > .5 else yaw(l).mean(); l, r = turn(l, r, -an); r[:, [0, 2]] -= r[0, [0, 2]]
    return dict(L=l, root=r, dur=(b - a) * dt, speed=float(np.hypot(d[0], d[2]) / ((b - a) * dt)), loop=loop, strides=0)
def sheet(clips, out):
    """火柴人侧视 + 正视，检查用"""
    from PIL import Image, ImageDraw
    rows = []
    for nm, c in clips.items():
        n = len(c['L']); G, P = fk(c['root'], c['L']); im = Image.new('RGB', (1800, 200), 'white'); d = ImageDraw.Draw(im); d.text((4, 4), f"{nm} {c['dur']:.2f}s v={c['speed']:.2f}", fill='black')
        for q in range(12):
            f = min(n - 1, int(q * n / 12)); base = 80 + q * 148; d.line([(base - 60, 185), (base + 60, 185)], fill=(200, 200, 200))
            for ax, ox in ((2, -28), (0, 38)):
                for i in range(1, len(CORE)):
                    a, b = P[f, CP[i]], P[f, i]; ref = P[f, 0]; col = (200, 40, 40) if CORE[i].endswith('L') else (40, 40, 200) if CORE[i].endswith('R') else (0, 0, 0)
                    pt = lambda p: (base + ox + (p[ax] - ref[ax]) * 88, 185 - p[1] * 88); d.line([pt(a), pt(b)], fill=col, width=2)
        rows.append(np.array(im))
    Image.fromarray(np.vstack(rows)).save(out)
# ---------------------------------------------------------------- 双脚落地
_bo = None
def sole_pts():
    """靴底顶点（立裁姿势）和蒙皮要用的绑定位姿"""
    global _bo
    if _bo is None:
        import coat as K; from parts import REST
        P0, R0, _ = K.pose(K.JB, K.G0B, K.V0[:K.NBV], K.wb, REST); P0[:, 1] += K.DY; b = np.load(W + 'boots.npz'); v, w = b['v'], b['w']; h = len(v) // 2; y0 = v[:, 1].min(); _bo = {}
        for k, s in enumerate('LR'):
            i = np.where((np.arange(len(v)) // h == k) & (v[:, 1] < y0 + .012))[0]; ww = w[i][:, [IDX['foot' + s], IDX['toe' + s]]]; ww = ww / ww.sum(1, keepdims=True); _bo[s] = [((v[i] - P0[IDX[b_ + s]]) @ R0[IDX[b_ + s]], ww[:, q]) for q, b_ in enumerate(('foot', 'toe'))]
    return _bo
def sole_low(G, P, s):
    z = sum(w[None, :, None] * (np.einsum('nij,vj->nvi', G[:, CI[b + s]], q) + P[:, CI[b + s]][:, None]) for (q, w), b in zip(sole_pts()[s], ('foot', 'toe'))); return z[:, :, 1].min(1)
def leg_ik(G, P, L, s, tgt):
    """脚踝到 tgt（世界），脚的世界朝向不变，膝盖保持原来的弯曲平面"""
    a, b, c = CI['thigh' + s], CI['calf' + s], CI['foot' + s]; l1, l2 = np.linalg.norm(OFFS[b]), np.linalg.norm(OFFS[c]); short = np.zeros(len(L))
    for n in range(len(L)):
        A, K_, C_ = P[n, a], P[n, b], P[n, c]; t = tgt[n] - A; d = np.linalg.norm(t); t = t / d; short[n] = max(0, d - (l1 + l2) * .988); d = min(d, (l1 + l2) * .9985)
        cd = (C_ - A) / np.linalg.norm(C_ - A); ax = np.cross(cd, t); sn = np.linalg.norm(ax); Ra = R.from_rotvec(ax / sn * np.arctan2(sn, cd @ t)).as_matrix() if sn > 1e-9 else np.eye(3); bn = Ra @ (K_ - A); p = bn + G[n, CI['hips']] @ [0, 0, .06]; p = p - t * (p @ t); p /= np.linalg.norm(p); u = (l1 * l1 - l2 * l2 + d * d) / 2 / d; kn = t * u + p * np.sqrt(max(0, l1 * l1 - u * u))
        def arc(x, y):
            x = x / np.linalg.norm(x); y = y / np.linalg.norm(y); q = np.cross(x, y); m = np.linalg.norm(q); return np.eye(3) if m < 1e-9 else R.from_rotvec(q / m * np.arctan2(m, x @ y)).as_matrix()
        Ga = arc(K_ - A, kn) @ G[n, a]; Gb = arc(C_ - K_, t * d - kn) @ G[n, b]; L[n, a] = G[n, CP[a]].T @ Ga; L[n, b] = Ga.T @ Gb; L[n, c] = Gb.T @ G[n, c]
    return short
def cyc(x): return x - np.floor(x)
def contact(c, sym):
    """左右脚的支撑相位 [on, off)，off 可以大于 1"""
    G, P = fk(c['root'], c['L']); n = len(c['L']); o = {}
    for s in 'LR':
        h = sole_low(G, P, s); h = h - np.percentile(h, 8); f = P[:, CI['toe' + s], 2]; v = (np.roll(f, -1) - np.roll(f, 1)) / 2 * n / c['dur']; ok = (h < .028) & (v < -.55 * c['speed']); m = np.r_[ok, ok]; best = (0, 0); i = 0
        while i < n:
            j = i
            while j < i + n and m[j % n]: j += 1
            if j - i > best[1] - best[0]: best = (i, j)
            i = max(j, i + 1)
        # 循环头上可能被切断：往前接
        a, b = best
        while m[(a - 1) % n] and b - a < n: a -= 1
        o[s] = [a / n, (b - .5) / n]
    if sym:
        d = (o['L'][1] - o['L'][0] + o['R'][1] - o['R'][0]) / 2; ml, mr = sum(o['L']) / 2, sum(o['R']) / 2; e = cyc(mr - ml) - .5; ml += e / 2; mr -= e / 2; o = {'L': [ml - d / 2, ml + d / 2], 'R': [mr - d / 2, mr + d / 2]}
    return o
def bump(ph, on, off, lead, tail):
    """支撑期 1，两侧平滑到 0"""
    m = (on + off) / 2; x = cyc(ph - m + .5) - .5; h = (off - on) / 2; s = lambda t: (lambda q: q * q * (3 - 2 * q))(np.clip(t, 0, 1)); return np.minimum(s((x + h + lead) / lead), s((h + tail - x) / tail))
def plant(c, con=None, duty=None, sym=True, clr=.03):
    n = len(c['L']); ph = np.arange(n) / n; con = con or contact(c, sym)
    if duty: con = {s: [sum(q) / 2 - duty / 2, sum(q) / 2 + duty / 2] for s, q in con.items()}
    for it in range(4):
        G, P = fk(c['root'], c['L']); need = {}; tg = {}
        for s in 'LR':
            on, off = con[s]; low = sole_low(G, P, s); toe, an = P[:, CI['toe' + s]], P[:, CI['foot' + s]]; x = cyc(ph - (on + off) / 2 + .5) - .5; st = np.abs(x) <= (off - on) / 2 + 1e-9; v = c['speed'] * c['dur']
            mid = np.interp((on + off) / 2, np.r_[ph - 1, ph, ph + 1], np.tile(toe[:, 2], 3)) if it == 0 else c['mid'][s]; c.setdefault('mid', {})[s] = mid; dz = (mid - v * x) - toe[:, 2]; mx = np.interp((on + off) / 2, np.r_[ph - 1, ph, ph + 1], np.tile(toe[:, 0], 3)) if it == 0 else c['midx'][s]; c.setdefault('midx', {})[s] = mx; dx = mx - toe[:, 0]; dy = -low
            # 支撑期外：两端的修正量平滑过渡
            out = np.zeros((n, 3)); idx = np.where(st)[0]; order = idx[np.argsort(x[idx])]; a, b = order[0], order[-1]; D_ = np.stack([dx, dy, dz], 1); gap = cyc(ph[a] - ph[b]) or 1; u = cyc(ph - ph[b]) / gap; e = np.clip(u, 0, 1); e = e * e * (3 - 2 * e); out = D_[b] + (D_[a] - D_[b]) * e[:, None]; out[st] = D_[st]
            lo2 = low + out[:, 1]; clear = clr * np.minimum(1, np.minimum(np.clip(u, 0, 1) / .12, np.clip(1 - u, 0, 1) / .17)); out[~st, 1] += np.maximum(0, clear - lo2)[~st]; tg[s] = an + out
        sh = np.maximum(*[leg_ik(G, P, c['L'], s, tg[s]) for s in 'LR'])
        if it < 3:                                                   # 够不着地：胯降一点
            q = np.tile(sh, 3); q = np.convolve(np.maximum(q, np.maximum(np.roll(q, 1), np.roll(q, -1))), np.hanning(9) / np.hanning(9).sum(), 'same')[n:2 * n]; c['root'][:, 1] -= q * 1.15
    G, P = fk(c['root'], c['L']); c['con'] = {s: [round(float(x), 4) for x in q] for s, q in con.items()}
    rep = []
    for s in 'LR':
        on, off = con[s]; x = cyc(ph - (on + off) / 2 + .5) - .5; st = np.abs(x) <= (off - on) / 2; low = sole_low(G, P, s); f = P[:, CI['toe' + s], 2]; v = (np.roll(f, -1) - np.roll(f, 1)) / 2 * n / c['dur']; rep.append(f"{s} 支撑{(off-on)*100:.0f}% {(off-on)*c['dur']:.2f}s 底高{low[st].min()*100:.1f}..{low[st].max()*100:.1f}cm 离地最低{low[~st].min()*100:.1f} 滑{np.abs(v[st]+c['speed'])[1:-1].max():.2f}")
    print(' '.join(rep), 'hips', c['root'][:, 1].min().round(3), c['root'][:, 1].max().round(3)); return c
def sprint(c, v=5.6, T=.60, duty=.29):
    """跑 → 冲刺：步频和步幅都提，支撑缩短，抬膝和摆臂加大。CMU 里没有匀速 5 米/秒以上的直线段（143、141 两段是 60 帧标错成 120）"""
    n = len(c['L']); con = c['con']; ph = np.arange(n) / n; o = {s: [sum(q) / 2 - duty / 2, sum(q) / 2 + duty / 2] for s, q in con.items()}
    kx, ky = zip(*sorted([(a + k, b + k) for s in 'LR' for a, b in zip(o[s], con[s]) for k in (-1, 0, 1)])); src = np.interp(ph, kx, ky); src = np.convolve(np.r_[src - 1, src, src + 1], np.hanning(7) / np.hanning(7).sum(), 'same')[n:2 * n]     # 支撑段放快、腾空段放慢
    T_ = np.arange(3 * n) / n - 1; L = np.stack([Slerp(T_, R.from_matrix(np.tile(c['L'][:, i], (3, 1, 1))))(src).as_matrix() for i in range(c['L'].shape[1])], 1); rt = np.stack([np.interp(src, T_, np.tile(c['root'][:, k], 3)) for k in range(3)], 1)
    def amp(name, k, f=None):                                       # 绕循环均值放大
        i = CI[name]; m = R.from_matrix(L[:, i]).mean(); d = (m.inv() * R.from_matrix(L[:, i])).as_rotvec(); L[:, i] = (m * R.from_rotvec(d * (k if f is None else f)[:, None] if f is not None else d * k)).as_matrix()
    for s in 'LR':
        amp('uparm' + s, 1.22); amp('loarm' + s, 1.10); on, off = o[s]; sw = np.clip(cyc(ph - off) / (1 - duty), 0, 1); k = np.where(cyc(ph - off) < 1 - duty, np.sin(np.pi * np.clip((sw - .22) / .70, 0, 1)) ** 2, 0)
        for q in range(n): L[q, CI['thigh' + s]] = R.from_rotvec([-.26 * k[q], 0, 0]).as_matrix() @ L[q, CI['thigh' + s]]; L[q, CI['calf' + s]] = L[q, CI['calf' + s]] @ R.from_rotvec([.22 * k[q], 0, 0]).as_matrix()
    for q in range(n): L[q, CI['hips']] = L[q, CI['hips']] @ R.from_rotvec([.05, 0, 0]).as_matrix()
    root = rt; root[:, 1] -= .012; return plant(dict(L=L, root=root, dur=T, speed=v, loop=True), con=o, clr=.045)
if __name__ == '__main__':
    if len(sys.argv) == 1:                                  # 正式导出
        c = lambda f, **k: cycle(D + f'cm/{f}.bvh', 'cmu', 1, None, **k); C = {'walk': c('07_01'), 'brisk': c('07_12', dmin=.7), 'jog': c('35_18', dmin=.5), 'run': c('16_45', dmin=.5)}
        plant(C['walk'], sym=False, clr=.012); plant(C['brisk'], sym=False, clr=.015); plant(C['jog'], clr=.03); plant(C['run'], duty=.33, clr=.036); C['sprint'] = sprint(C['run'])
        L, root, dt = load(D + 'style/100STYLE/Neutral/Neutral_ID.bvh', 'style', 655, 1555); L, root = turn(L, root, -np.unwrap(yaw(L)).mean()); X = L.reshape(len(L), -1); X = np.hstack([X, root * 3]); best = (9e9,)
        for s in range(0, len(L) - 480, 3):
            for e in range(s + 480, min(len(L), s + 720), 3):
                d = np.linalg.norm(X[s] - X[e]) + np.linalg.norm((X[s + 3] - X[s]) - (X[e] - X[e - 3])) * 2
                if d < best[0]: best = (d, s, e)
        d, s, e = best; print('待机循环', s, e, d); l, r = slerp_to(L, root, s, e, (e - s) // 2 + 1); l, r, _ = close(l, r, True); r[:, [0, 2]] -= r[:, [0, 2]].mean(0); r[:, 1] -= np.median(ground(l, r)); C['idle'] = dict(L=l, root=r, dur=(e - s) * dt, speed=0., loop=True)
        j = segment(D + 'cm/16_07.bvh', 'cmu', 1.62, 3.15); C['jump'] = j; _, P = fk(j['root'], j['L']); ty = np.minimum(P[:, CI['toeL'], 1], P[:, CI['toeR'], 1]); print('跳 脚尖高', np.round(ty, 2))
        out = '/content/out/char/clips/'; os.makedirs(out, exist_ok=True); js = dict(bones=CORE, parents=CP, offsets=np.round(OFFS, 5).tolist(), ankle=round(ANK, 4), toeh=round(float(JT[IDX['toeL']][1] - B['v0'][:int(B['nb']), 1].min() + SOLE), 4), clips={}); b = b''
        for k, c in C.items():
            q = R.from_matrix(c['L'].reshape(-1, 3, 3)).as_quat().reshape(len(c['L']), len(CORE), 4)
            for i in range(1, len(q)): q[i] *= np.where((q[i] * q[i - 1]).sum(-1, keepdims=True) < 0, -1, 1)
            js['clips'][k] = dict(off=len(b), n=len(q), dur=round(c['dur'], 4), speed=round(c['speed'], 3), loop=c['loop'], **({'con': c['con']} if 'con' in c else {})); b += c['root'].astype('<f4').tobytes() + np.round(q * 32767).astype('<i2').tobytes()
        open(out + 'clips.bin', 'wb').write(b); json.dump(js, open(out + 'clips.json', 'w')); print('字节', len(b)); sheet(C, '/content/out/char/clips.jpg')
    elif sys.argv[1] == 'scan':
        c = {}
        for f in sorted(os.listdir(D + 'cm')):
            L, root, dt = load(D + 'cm/' + f, 'cmu', 1); v = np.linalg.norm(np.diff(root[:, [0, 2]], axis=0), axis=1) / dt; print(f, len(L), f'{len(L)*dt:.1f}s v中位{np.median(v):.2f} p90 {np.percentile(v,90):.2f} hip最高{root[:,1].max()-np.median(root[:,1]):.2f} t={root[:,1].argmax()*dt:.2f}'); c[f] = segment(D + 'cm/' + f, 'cmu', 0, len(L) * dt)
        sheet(c, '/content/out/char/scan.jpg')
    elif sys.argv[1] == 'try':
        ST = D + 'style/100STYLE/'; cuts = {l.split(',')[0]: dict(zip(['BR', 'BW', 'FR', 'FW', 'ID', 'SR', 'SW'], [(int(l.split(',')[1 + 2 * i]), int(l.split(',')[2 + 2 * i])) for i in range(7)])) for l in open(ST + 'Frame_Cuts.csv').read().split('\n')[1:] if l.strip()}
        def st(style, k, **kw): return cycle(f'{ST}{style}/{style}_{k}.bvh', 'style', *cuts[style][k], **kw)
        C = {}
        for k, f in (('w16_15', '16_15'), ('w16_16', '16_16'), ('w35_01', '35_01'), ('w35_02', '35_02'), ('w07_01', '07_01'), ('w07_12', '07_12'), ('w08_01', '08_01'), ('w08_04', '08_04')): C[k] = cycle(D + f'cm/{f}.bvh', 'cmu', 1, None)
        C['rwalk'] = st('Rushed', 'FW'); C['back'] = st('Neutral', 'BW', fwd=-1); C['nwalk'] = st('Neutral', 'FW')
        for f in ('09_01', '09_04', '09_06', '16_35', '16_45', '35_18', '35_22'): C['r' + f] = cycle(D + f'cm/{f}.bvh', 'cmu', 1, None, dmin=.5)
        a, b = cuts['Neutral']['ID']; C['idle'] = segment(f'{ST}Neutral/Neutral_ID.bvh', 'style', a / 60, a / 60 + 12)
        for f in ('16_03', '16_07', '75_02', '75_03'): C['j' + f] = segment(D + f'cm/{f}.bvh', 'cmu', 0, 9)
        import pickle; pickle.dump(C, open(W + 'clips.pkl', 'wb')); sheet(C, '/content/out/char/clips.jpg')
        for k in ('16_03', '16_07', '75_02', '75_03'):
            c = C['j' + k]; _, P = fk(c['root'], c['L']); fy = np.minimum(P[:, CI['toeL'], 1], P[:, CI['toeR'], 1]); print(k, ' '.join(f'{i/30:.1f}:{fy[i]:.2f}/{c["root"][i,1]:.2f}' for i in range(0, len(fy), 3)))
