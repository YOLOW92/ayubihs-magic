"""动作包出口。三路各写自己的 move.py / cast.py / feel.py，里面用 mocap.get 切段、拼接、修改，最后 pack.save('move', {...})。
一段 = dict(L=局部旋转[n,22,3,3], root=胯位置[n,3], fps=30, loop=False, at={'go':0.31}, plant=None 或 ([起,止,…],[…]))
save 会：把行进轨迹（水平位置 + 朝向）从胯里剥出来写成 way；没给 plant 就按脚速和脚高自动找踩实时段；骨架自检（穿地、脚滑、关节突跳）打印出来；写 /content/out/hero/<包>.{json,bin}。
hero.sh py 会自动取回 .run/out/hero/，核过再拷进 public/assets/character/。"""
import numpy as np, json, os, sys
from scipy.spatial.transform import Rotation as R, Slerp
import anim as A
from mocap import CORE, CI, get, mirror, sheet
OUT = '/content/out/hero/'
def smooth(x, k):
    """k 帧的汉宁平滑，两头补齐"""
    if k < 3: return x
    w = np.hanning(k + 2)[1:-1]; w /= w.sum(); p = k // 2; y = np.pad(x, [(p, p)] + [(0, 0)] * (x.ndim - 1), mode='edge'); return np.stack([np.convolve(y[:, i], w, 'valid') for i in range(x.shape[1])], 1) if x.ndim > 1 else np.convolve(y, w, 'valid')
def way_of(L, root, k=9, yaw=None):
    """行进轨迹：胯的水平位置和朝向，平滑掉左右摆和扭胯（那些留在姿势里）。首尾两帧精确。
    躺下、翻滚时胯的朝向没有意义，会乱跳：给 yaw=(起, 止) 或逐帧数组，自己说清这段里人算朝哪"""
    h = np.unwrap(A.yaw(L)) if yaw is None else np.linspace(*yaw, len(L)) if np.ndim(yaw) == 1 and len(yaw) == 2 else np.asarray(yaw); w = np.stack([root[:, 0], root[:, 2], h], 1); s = smooth(w, k); u = np.linspace(0, 1, len(w))[:, None]; return s + (w[0] - s[0]) * (1 - u) + (w[-1] - s[-1]) * u - w[0]
def strip(L, root, way):
    """把轨迹从姿势里扣掉：胯留在原点附近、朝 +Z"""
    M = R.from_euler('y', -way[:, 2:3]).as_matrix(); L = L.copy(); L[:, 0] = M @ L[:, 0]; r = root - np.stack([way[:, 0], 0 * way[:, 0], way[:, 1]], 1); return L, np.einsum('nij,nj->ni', M, r)
def feet(L, root, fps, vmax=.45, h=.035, vel=(0., 0.)):
    """自动找踩实：脚底离地 < h 米且脚掌水平速度 < vmax。原地循环段把行进速度 vel 加回去再算。返回 (左, 右) 的时段"""
    G, P = A.fk(root, L); o = []
    for s in 'LR':
        t = P[:, CI['toe' + s]]; v = np.linalg.norm(np.gradient(t[:, [0, 2]], axis=0) * fps + vel, axis=1); y = np.minimum(t[:, 1] - (A.JT[A.IDX['toeL']][1] - A.B['v0'][:int(A.B['nb']), 1].min() + A.SOLE), P[:, CI['foot' + s], 1] - A.ANK); m = (v < vmax) & (y < h); r, i = [], 0
        while i < len(m):
            j = i
            while j < len(m) and m[j]: j += 1
            if j - i >= 2: r += [round(i / fps, 3), round((j - 1) / fps, 3)]
            i = max(j, i + 1)
        q = []                                                      # 断开不到 0.07 秒的接上
        for a, b in zip(r[::2], r[1::2]):
            if q and a - q[-1] < .07: q[-1] = b
            else: q += [a, b]
        o.append(q)
    return tuple(o)
def join(a, b, over=.2, fps=30):
    """两段首尾相接：b 转到 a 末尾的朝向和位置，重叠 over 秒内交叉（四元数插值），返回新 (L, root)"""
    (La, ra), (Lb, rb) = a, b; k = max(2, int(over * fps)); d = A.yaw(La[-k:-k + 1])[0] - A.yaw(Lb[:1])[0]; Lb, rb = A.turn(Lb, rb, d); rb = rb + [ra[-k, 0] - rb[0, 0], 0, ra[-k, 2] - rb[0, 2]]; u = np.linspace(0, 1, k); u = u * u * (3 - 2 * u); M = np.zeros_like(La[-k:])
    for i in range(k):
        for j in range(M.shape[1]): M[i, j] = Slerp([0, 1], R.from_matrix(np.stack([La[len(La) - k + i, j], Lb[i, j]])))(u[i]).as_matrix()
    return np.concatenate([La[:-k], M, Lb[k:]]), np.concatenate([ra[:-k], ra[-k:] * (1 - u[:, None]) + rb[:k] * u[:, None], rb[k:]])
def warp(L, root, src, dst, fps=30):
    """改时间：src 秒对应到 dst 秒（两个递增列表），用来把打点挪到法术要的时刻"""
    n = int(round(dst[-1] * fps)) + 1; t = np.interp(np.arange(n) / fps, dst, src) * fps; t = np.clip(t, 0, len(L) - 1); T = np.arange(len(L)); return np.stack([Slerp(T, R.from_matrix(L[:, i]))(t).as_matrix() for i in range(L.shape[1])], 1), np.stack([np.interp(t, T, root[:, k]) for k in range(3)], 1)
def add(L, bone, axis, deg, w=None):
    """绕父骨坐标系的轴加一个角度，deg 或 w 可以逐帧"""
    i = CI[bone]; d = np.broadcast_to(np.asarray(deg, float) * (1 if w is None else w), (len(L),)); L[:, i] = R.from_rotvec(np.radians(d)[:, None] * np.asarray(axis, float)).as_matrix() @ L[:, i]; return L
def loop(name, want, dmin=.6, dmax=1.5, v=(.3, 9), N=48, tol=20, skip=0):
    """任意方向的循环步态：在整段里找首尾最像的一个复步，身体朝 +Z，行进方向和朝向的夹角在 want±tol 度内（0 前 90 左 -90 右 180 后）。
    返回 dict(L, root 原地, dur, speed, dir=实际方向, err)。skip：从第几秒开始找（100STYLE 开头 6 秒是摆姿势）"""
    from mocap import _get
    L, r, dt = _get(name); q = max(1, round(1 / 60 / dt)); L, r = L[int(skip / dt)::q], r[int(skip / dt)::q]; dt *= q; _, P = A.fk(r, L); h = np.unwrap(A.yaw(L)); X = P - r[:, None]; X = np.einsum('nij,nkj->nki', R.from_rotvec(np.outer(-h, [0, 1, 0])).as_matrix(), X).reshape(len(X), -1); X = np.hstack([X, r[:, 1:2]]); X = np.hstack([X, np.gradient(X, axis=0) / dt * .06]); best = (9e9,)
    for g in range(int(dmin / dt), int(dmax / dt)):
        s_ = np.arange(0, len(X) - g); d = r[s_ + g] - r[s_]; sp = np.hypot(d[:, 0], d[:, 2]) / (g * dt); mh = np.array([0.]) if 0 else (h[s_] + h[s_ + g]) / 2; a = np.degrees((np.arctan2(d[:, 0], d[:, 2]) - mh - np.radians(want) + np.pi) % (2 * np.pi) - np.pi); er = np.linalg.norm(X[s_] - X[s_ + g], axis=1) + .8 * np.abs(h[s_ + g] - h[s_]) + 9 * ((np.abs(a) > tol) | (sp < v[0]) | (sp > v[1])); i = er.argmin()
        if er[i] < best[0]: best = (er[i], i, i + g, sp[i], a[i] + want)
    er, s, e, sp, a = best; l, rr = A.slerp_to(L, r, s, e, N + 1); l, rr = A.turn(l, rr, -(h[s] + h[e]) / 2); l, rr, _ = A.close(l, rr, True); rr[:, [0, 2]] -= rr[:, [0, 2]].mean(0); rr[:, 1] -= np.percentile(A.ground(l, rr), 12); print(f'{name} 想要{want}度 → {a:.0f}度 误差{er:.2f} {s*dt+skip:.1f}-{e*dt+skip:.1f}秒 周期{(e-s)*dt:.2f}秒 速度{sp:.2f}'); return dict(L=l, root=rr, dur=(e - s) * dt, speed=float(sp), loop=True, fps=N / ((e - s) * dt), dir=float(a), err=float(er))
def save(name, C, quiet=False):
    js, b = dict(bones=CORE, clips={}), b''
    for k, c in C.items():
        L, root, fps = np.asarray(c['L']), np.asarray(c['root'], float), c.get('fps', 30); loop = c.get('loop', False); di = np.radians(c.get('dir', 0)); vel = np.array([np.sin(di), np.cos(di)]) * c.get('speed', 0) if loop else np.zeros(2); pl = c.get('plant') or feet(L, root, fps, max(.45, .35 * c.get('speed', 0)) if loop else .45, vel=vel); w = None if loop else way_of(L, root, yaw=c.get('yaw')); G, P = A.fk(root, L)
        slip = 0.; low = min(P[:, CI[x]][:, 1].min() for x in ('footL', 'footR', 'toeL', 'toeR', 'handL', 'handR', 'head')); jerk = max(np.degrees(np.linalg.norm((R.from_matrix(L[1:, i]) * R.from_matrix(L[:-1, i]).inv()).as_rotvec(), axis=1)).max() for i in range(22))
        for s, q in zip('LR', pl):
            for a, e in zip(q[::2], q[1::2]): ia = int(a * fps); t = P[ia:int(e * fps) + 1, CI['toe' + s]][:, [0, 2]]; t = t + np.arange(len(t))[:, None] / fps * vel; slip = max(slip, float(np.linalg.norm(t - t[0], axis=1).max()) if len(t) else 0)
        if not loop: L, root = strip(L, root, w)
        q = R.from_matrix(L.reshape(-1, 3, 3)).as_quat().reshape(len(L), 22, 4)
        for i in range(1, len(q)): q[i] *= np.where((q[i] * q[i - 1]).sum(-1, keepdims=True) < 0, -1, 1)
        e = dict(off=len(b), n=len(q), dur=round((len(q) if loop else len(q) - 1) / fps, 4), speed=round(float(c.get('speed', 0)), 3), loop=loop, **({'dir': round(c['dir'], 1)} if 'dir' in c else {}), at={a: round(float(t), 3) for a, t in c.get('at', {}).items()}, plant=[list(map(float, x)) for x in pl]); b += root.astype('<f4').tobytes() + np.round(q * 32767).astype('<i2').tobytes()
        if w is not None: e['way'] = len(b); b += w.astype('<f4').tobytes()
        if 'con' in c: e['con'] = c['con']
        js['clips'][k] = e
        if not quiet: print(f"{k:16s} {e['dur']:.2f}s {'循环' if loop else '走%.2f米 转%.0f度' % (np.hypot(*w[-1, :2]), np.degrees(w[-1, 2]))}  原始脚滑{slip*100:.1f}cm 关节最低{low*100:.1f}cm 每帧最大转{jerk:.0f}度  打点{e['at']}  踩实 左{e['plant'][0]} 右{e['plant'][1]}")
    os.makedirs(OUT, exist_ok=True); open(OUT + name + '.bin', 'wb').write(b); json.dump(js, open(OUT + name + '.json', 'w')); print(f'{name}：{len(C)} 段，{sum(e["n"] for e in js["clips"].values())} 帧，{len(b)/1024:.0f} KB')
if __name__ == '__main__':                                       # 自测：跑停、急转、翻滚、两段拼接、改时间
    C = {}
    for k, n, a, b in (('t_stop', 'accad:Male2_C2_RunToStand', .5, 2.1), ('t_uturn', 'accad:Male1_C17_RunTurnAround', .8, 2.6), ('t_roll', 'cmu:128_11', .1, 2.1)): L, r = get(n, a, b); C[k] = dict(L=L, root=r)
    L, r = join(get('accad:Male1_C01_StandToRun', 1.1, 2.4), get('accad:Male2_C2_RunToStand', .5, 2.1)); C['t_join'] = dict(L=L, root=r); L, r = get('cmu:120_03', 7.7, 9.6); L, r = warp(L, r, [0, 1.35, 1.9], [0, .6, 1.2]); C['t_warp'] = dict(L=L, root=r, at=dict(go=.6)); save('test', C)
