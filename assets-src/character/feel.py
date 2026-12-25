"""受力和闲置的动作包 public/assets/character/feel.{json,bin}。hero.sh py feel.py 产出到 .run/out/hero/，看过再拷。
倒地、翻滚、起身：动捕里手、膝、背有低于地面的，floor() 按每个部位的粗细压回地面（先整体抬，手再单独反解）。
闲置小动作：settle() 把片段换算成“从我们自己的站姿出发、回到站姿”的样子，所以头不会忽然前探，脚也不用动。"""
import numpy as np, json, sys
from scipy.spatial.transform import Rotation as R
from scipy.ndimage import maximum_filter1d
import anim as A, pack
from mocap import CI, get, mirror
FPS = 30
# 各部位离骨头中心多厚（米，连衣服）
FAT = dict(hips=.105, spine2=.115, chest=.12, neck=.09, head=.095, uparmL=.07, uparmR=.07, loarmL=.05, loarmR=.05, calfL=.062, calfR=.062)
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def tips(G, P): return np.stack([P[:, CI['head'], 1] + G[:, CI['head'], 1, 1] * .10], 1)
def lowest(L, r, hands=False):
    G, P = A.fk(r, L); y = [P[:, CI[k], 1] - v for k, v in FAT.items()] + [tips(G, P)[:, 0] - .10]
    if hands: y += [P[:, CI['hand' + s], 1] - .02 for s in 'LR']
    y += [np.minimum(P[:, CI['toe' + s], 1] - .035, P[:, CI['foot' + s], 1] - .055) for s in 'LR']
    return np.min(y, 0)
def arm_ik(L, r, s, tgt, w):
    """手腕到 tgt，肘保持原来的弯曲平面，手的世界朝向不变"""
    G, P = A.fk(r, L); a, b, c = (CI[k + s] for k in ('uparm', 'loarm', 'hand')); l1, l2 = np.linalg.norm(A.OFFS[b]), np.linalg.norm(A.OFFS[c])
    def arc(x, y):
        x = x / np.linalg.norm(x); y = y / np.linalg.norm(y); q = np.cross(x, y); m = np.linalg.norm(q); return np.eye(3) if m < 1e-9 else R.from_rotvec(q / m * np.arctan2(m, x @ y)).as_matrix()
    for n in range(len(L)):
        if w[n] < 1e-3: continue
        S, E, H = P[n, a], P[n, b], P[n, c]; T = H + (tgt[n] - H) * w[n]; t = T - S; d = np.linalg.norm(t); t /= d; d = min(d, (l1 + l2) * .995); p = E - S; p = p - t * (p @ t); p /= np.linalg.norm(p) + 1e-9; u = (l1 * l1 - l2 * l2 + d * d) / 2 / d; e = t * u + p * np.sqrt(max(0, l1 * l1 - u * u))
        Ga = arc(E - S, e) @ G[n, a]; Gb = arc(H - E, t * d - e) @ G[n, b]; L[n, a] = G[n, A.CP[a]].T @ Ga; L[n, b] = Ga.T @ Gb; L[n, c] = Gb.T @ G[n, c]
def floor(L, r, hands=True, k=7):
    """身体任何部位不低于地面：整体抬起（包络再平滑），手低了单独抬"""
    L, r = L.copy(), r.copy(); y = np.maximum(0, -lowest(L, r)); y = pack.smooth(maximum_filter1d(y, 5, mode='nearest'), k); r[:, 1] += y
    if hands:
        for s in 'LR':
            _, P = A.fk(r, L); h = P[:, CI['hand' + s]]; t = h.copy(); t[:, 1] = np.maximum(t[:, 1], .042); w = pack.smooth(maximum_filter1d((h[:, 1] < .05).astype(float), 5, mode='nearest'), 5); arm_ik(L, r, s, t, w)
    return L, r
def despike(L, deg=38):
    """个别帧关节突然翻转（捕捉丢点）：转得太快的那几帧用前后好的插过去"""
    from scipy.spatial.transform import Slerp
    L = L.copy()
    for i in range(L.shape[1]):
        for _ in range(4):
            q = R.from_matrix(L[:, i]); d = np.degrees(np.linalg.norm((q[1:] * q[:-1].inv()).as_rotvec(), axis=1)); b = np.where(d > deg)[0]
            if not len(b): break
            lo, hi = max(0, b[0] - 1), min(len(L) - 1, b[-1] + 2) if b[-1] - b[0] < 8 else min(len(L) - 1, b[0] + 3); k = np.arange(lo, hi + 1); L[k, i] = Slerp([lo, hi], R.from_matrix(L[[lo, hi], i]))(k).as_matrix()
        if len(b): print('   突跳', [k for k, v in CI.items() if v == i][0], '还剩', d.max().round())
    return L
def calm(L, i, k):
    q = R.from_matrix(L[:, i]).as_quat()
    for n in range(1, len(q)): q[n] *= -1 if q[n] @ q[n - 1] < 0 else 1
    q = pack.smooth(q, k); L[:, i] = R.from_quat(q / np.linalg.norm(q, axis=1, keepdims=True)).as_matrix()
def flat(L, r, t0, h=.16):
    """脚腕的数据是坏的（后滚翻那段）：脚一落到地面附近就摆平踩实，返回踩实的时段"""
    L[:, [CI['footL'], CI['footR']]] = R.from_euler('x', 14, degrees=True).as_matrix(); L[:, [CI['toeL'], CI['toeR']]] = np.eye(3)      # 整段的脚腕数据都不能用：先固定在自然角度
    G, P = A.fk(r, L); n = len(L); o = []; t = np.arange(n) / FPS
    for s in 'LR':
        i, y = CI['foot' + s], P[:, CI['foot' + s], 1]; k = max(int(t0 * FPS), int(np.argmax((y < h) & (t > t0)))); w = sm(k / FPS - .24, k / FPS + .02, t); f = G[:, i] @ np.array([0, 0, 1.]); up = G[:, i] @ np.array([0, 1., 0]); a = np.arctan2(*(P[:, CI['toe' + s]] - P[:, i])[:, [0, 2]].T); b = np.arctan2(*(G[:, 0] @ np.array([0, 0, 1.]))[:, [0, 2]].T)
        yaw = np.full(n, b[-1]) + (.12 if s == 'L' else -.12); F = R.from_euler('y', yaw[:, None]).as_matrix(); x = P[k, i].copy(); tgt = P[:, i].copy(); tgt[:, 1] = np.maximum(tgt[:, 1], A.ANK); lock = sm(k / FPS - .1, k / FPS, t)[:, None]; tgt = tgt * (1 - lock) + np.array([x[0], A.ANK, x[2]]) * lock
        for q in range(n):
            if w[q] > 0: d = (R.from_matrix(F[q]) * R.from_matrix(G[q, i]).inv()).as_rotvec(); G[q, i] = R.from_rotvec(d * w[q]).as_matrix() @ G[q, i]
        A.leg_ik(G, P, L, s, tgt); G2, _ = A.fk(r, L); L[:, i] = np.einsum('nji,njk->nik', G2[:, A.CP[i]], G[:, i]); tq = CI['toe' + s]; L[:, tq] = (R.from_rotvec(R.from_matrix(L[:, tq]).as_rotvec() * (1 - w[:, None]))).as_matrix(); G, P = A.fk(r, L); o.append([round(k / FPS, 3), round((n - 1) / FPS, 3)])
    return tuple(o)
def retime(L, r, src, dst): return pack.warp(L, r, src, dst)
def idle0():
    """我们自己的站姿（正在用的 clips.bin 里的站立第 0 帧）"""
    D = '/content/char/hero/public/assets/character/'; j = json.load(open(D + 'clips.json'))['clips']['idle']; b = open(D + 'clips.bin', 'rb').read(); n = j['n']; root = np.frombuffer(b, '<f4', n * 3, j['off']).reshape(n, 3); q = np.frombuffer(b, '<i2', n * 88, j['off'] + n * 12).reshape(n, 22, 4) / 32767.; return R.from_quat(q[0]).as_matrix(), root[0].astype(float)
def settle(L, r, arms=1., fade=.45, body=1., head=1.):
    """闲置片段：躯干和胯取相对第 0 帧的变化叠到我们的站姿上；arms=1 手臂用片段原样（手和手要碰得上），0 也只取变化。首尾 fade 秒并回站姿。腿全用站姿的，脚由 legs.ts 锁住"""
    I, ir = idle0(); o = np.repeat(I[None], len(L), 0); n = len(L); t = np.arange(n) / FPS; e = sm(0, fade, t) * sm(0, fade, t[-1] - t); T = lambda m: R.from_matrix(m)
    for k, i in CI.items():
        if k[:-1] in ('thigh', 'calf', 'foot', 'toe'): continue
        d = T(I[i] @ L[0, i].T @ L[:, i] if False else (L[:, i] @ L[0, i].T) @ I[i]); isarm = k[:-1] in ('clav', 'uparm', 'loarm', 'hand'); g = body if not isarm else 1; g = head if k in ('neck', 'head') else g
        if isarm and arms > 0: a = T(L[:, i]); d = T(np.stack([(T(d[q].as_matrix()) * R.from_rotvec((T(d[q].as_matrix()).inv() * a[q]).as_rotvec() * arms)).as_matrix() for q in range(n)]))
        v = (T(I[i]).inv() * d).as_rotvec() * (e * g)[:, None]; o[:, i] = (T(I[i]) * R.from_rotvec(v)).as_matrix()
    h = np.repeat(ir[None], n, 0) + (r - r[0]) * e[:, None] * [body, 1, body]
    G, P = A.fk(h, o); _, P0 = A.fk(ir[None], I[None]); G0, _ = A.fk(ir[None], I[None])      # 脚留在站姿的地方，腿反解过去
    for s in 'LR': A.leg_ik(G, P, o, s, np.repeat(P0[:, CI['foot' + s]], n, 0)); G2, _ = A.fk(h, o); o[:, CI['foot' + s]] = np.einsum('nji,jk->nik', G2[:, CI['calf' + s]], G0[0, CI['foot' + s]])
    return o, h
C = {}; Z = dict(yaw=(0, 0))
def axis(L, r):
    _, P = A.fk(r, L); d = P[:, CI['neck']] - P[:, 0]; return np.arctan2(d[:, 0], d[:, 2])
def put(k, name, a, b, mir=False, src=None, dst=None, fl=False, turn=False, aim=None, **kw):
    L, r = get(name, a, b, FPS, mir); L = despike(L)
    if src: L, r = retime(L, r, [s - a for s in src], dst)
    if fl: L, r = floor(L, r)
    if aim: f, d = aim; L, r = A.turn(L, r, d - axis(L, r)[int(round(f * FPS))]); r = r - [r[0, 0], 0, r[0, 2]]      # 第 f 秒时身子（胯到脖子）朝 d
    if k == 'f_rollB':
        for q in 'LR': calm(L, CI['foot' + q], 13); calm(L, CI['toe' + q], 9)
    if k == 'f_rollB': kw['plant'] = flat(L, r, .62)
    if kw.get('yaw') == (0, 0): e = float((A.yaw(L[-1:])[0] - (A.yaw(L[:1])[0] if k.startswith('f_roll') else 0) + np.pi) % (2 * np.pi) - np.pi); t = np.arange(len(L)) / (len(L) - 1); kw['yaw'] = (e if turn else 0) * sm(.35, .92, t)      # 躺着时说不清朝哪，站起来以后以真的朝向为准
    C[k] = dict(L=L, root=r, src=name, **kw)
def quiet(k, name, a, b, arms=1., mir=False, src=None, dst=None, **kw):
    L, r = get(name, a, b, FPS, mir); L = despike(L)
    if src: L, r = retime(L, r, [s - a for s in src], dst)
    L, r = settle(L, r, arms, **kw); C[k] = dict(L=L, root=r, src=name, yaw=(0, 0), plant=([0, round((len(L) - 1) / FPS, 3)],) * 2)
if __name__ == '__main__':
    # 掀翻：腾空到背着地；往前扑到胸着地
    put('f_airB', 'cmu:90_17', 3.03, 3.80, fl=True, aim=(.5, np.pi), at=dict(hit=.50), **Z); put('f_airF', 'cmu:90_16', 3.30, 4.00, fl=True, aim=(.5, 0), at=dict(hit=.50), **Z)
    # 滚：前滚翻起身接着走；后滚翻
    put('f_rollF', 'cmu:128_11', .36, 2.0, fl=True, at=dict(up=1.36), turn=True, **Z); put('f_rollB', 'cmu:90_01', 3.15, 5.35, fl=True, src=[3.15, 4.37, 5.35], dst=[0, .80, 1.55], at=dict(up=1.2), turn=True, **Z)
    # 起身：脸朝下、脸朝上、侧躺（右侧在下），把发呆的几段收短
    put('f_upF', 'cmu:139_16', 1.40, 3.70, aim=(0, 0), fl=True, src=[1.40, 1.93, 3.47, 3.70], dst=[0, .36, 1.75, 2.0], at=dict(up=1.5), turn=True, **Z)
    put('f_upB', 'cmu:140_08', 1.40, 5.40, aim=(0, 0), fl=True, src=[1.4, 2.53, 3.63, 4.47, 5.4], dst=[0, .75, 1.35, 1.95, 2.7], at=dict(up=2.2), turn=True, **Z)
    put('f_upS', 'cmu:139_18', 1.20, 4.75, aim=(0, 0), fl=True, src=[1.2, 2.0, 3.07, 3.87, 4.75], dst=[0, .5, 1.2, 1.7, 2.4], at=dict(up=2.0), turn=True, **Z)
    # 踉跄护头、侧闪护头、压低护头、被推得往前抢步、低头躲
    put('f_guard', 'cmu:76_03', 1.0, 2.4); put('f_guardS', 'cmu:76_03', 3.6, 5.0); put('f_duck', 'cmu:76_03', 6.5, 8.1); put('f_trip', 'cmu:22_12', 0, 1.5); put('f_dodge', 'accad:Male2_E21_DuckLeft', .75, 1.75)
    put('f_block', 'accad:Male2_E11_BlockLeftHigh', .55, 1.6)
    # 闲置
    quiet('f_shift', 'cmu:139_02', 2.0, 6.4, arms=0.); quiet('f_look', 'accad:Male1_A4_LookAround', 9.4, 14.2, arms=0.); quiet('f_swing', 'accad:Male1_A3_SwingArms', .6, 3.6, arms=0.); quiet('f_fix', 'accad:Female1_D1_Urban', 1.0, 3.2, arms=.8, body=.5); quiet('f_cuff', 'accad:Female1_D1_Urban', 9.3, 12.4, arms=.8, body=.5); quiet('f_cold', 'cmu:80_41', 1.2, 7.9, arms=1.)
    pack.save('feel', C)
