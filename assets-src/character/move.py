"""移动层的动作包 m_*。用法：python3 move.py；核过再拷进 public/assets/character/move.{json,bin}。
循环步态：把行进方向转到 +Z，用 anim.plant 压实双脚（支撑期不滑、不穿地），再转回来。
一次性的段：原样切，跳跃扣掉抛物线（人离地多高由游戏里的弹道说了算），翻滚按接触点压回地面。"""
import numpy as np, sys, json, os
import anim as A, pack
from pack import warp, smooth, add
from mocap import get, CI, CORE
from dash import dash
from scipy.spatial.transform import Rotation as R
PUB = next((d for d in (os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/character/'), '/content/char/hero/public/assets/character/') if os.path.exists(d + 'move.json')), '')
def soles():
    """靴底顶点直接从发布的 model.bin 里取：没有衣服那一套中间文件（boots.npz）也能压脚"""
    j = json.load(open(PUB + 'model.json')); b = open(PUB + 'model.bin', 'rb').read(); a = j['meshes']['gear']['attr']; T = dict(f4='<f4', i2='<i2', u2='<u2', u1='u1', u4='<u4'); rd = lambda n: (lambda q: np.frombuffer(b, T[q['type']], q['n'], q['off']).reshape(-1, q['size']))(a[n]); v, ix, w, o = rd('position').astype(float), rd('skinIndex'), rd('skinWeight') / 255., {}
    for s in 'LR':
        f, t = (j['bones'].index(x + s) for x in ('foot', 'toe')); wf, wt = (w * (ix == f)).sum(1), (w * (ix == t)).sum(1); m = wf + wt > .8; m &= v[:, 1] < v[m][:, 1].min() + .012; o[s] = [((v[m] - np.array(j['bindPos'][i])) @ R.from_quat(j['bindRot'][i]).as_matrix(), (x / (wf + wt + 1e-9))[m]) for i, x in ((f, wf), (t, wt))]
    return o
if not os.path.exists(A.W + 'boots.npz'): A._bo = soles()
C = {}
def keep(k):
    """原始文件不在手边（100STYLE 要下 1.4 GB）：循环段照发布的原样搬过来"""
    j = json.load(open(PUB + 'move.json'))['clips'][k]; b = open(PUB + 'move.bin', 'rb').read(); n = j['n']; root = np.frombuffer(b, '<f4', n * 3, j['off']).reshape(n, 3).astype(float); q = np.frombuffer(b, '<i2', n * 88, j['off'] + n * 12).reshape(-1, 4) / 32767.; C[k] = dict(L=R.from_quat(q).as_matrix().reshape(n, 22, 3, 3), root=root, fps=n / j['dur'], speed=j['speed'], loop=True, dir=j['dir'], con=j['con'], plant=tuple(j['plant']), kept=1); print('照旧', k)
YR = lambda c, a: A.turn(c['L'], c['root'], a)
# ---------------------------------------------------------------- 循环
def gait(name, want, sym=False, clr=.03, duty=None, roll=.28, **kw):
    c = pack.loop(name, want, **kw); a = np.radians(c['dir']); L, r = YR(c, -a); d = dict(L=L, root=r, dur=c['dur'], speed=c['speed'], loop=True)
    A.plant(d, clr=clr, sym=sym, duty=duty); L, r = YR(d, a); con = d['con']; n = len(L); k = int(round((sum(con['L']) / 2 - roll) * n)); L, r = np.roll(L, -k, 0), np.roll(r, -k, 0); con = {s: [round(x - k / n, 4) for x in q] for s, q in con.items()}
    m = np.floor(sum(con['L']) / 2); con = {s: [round(x - m, 4) for x in q] for s, q in con.items()}
    r[:, [0, 2]] -= r[:, [0, 2]].mean(0); t = c['dur']; pl = tuple([round(q[0] % 1 * t, 3), round((q[0] % 1 + q[1] - q[0]) * t, 3)] for q in (con['L'], con['R'])); print('  支撑', con); return dict(L=L, root=r, fps=n / t, speed=c['speed'], loop=True, dir=c['dir'], con=con, plant=pl)
if os.path.exists(A.D + 'style/100STYLE/Neutral/Neutral_BW.bvh'): C['m_rl'] = gait('style:Neutral_SR', 90, skip=6.5, v=(1.2, 9)); C['m_rr'] = gait('style:Neutral_SR', -90, skip=6.5, v=(1.2, 9)); C['m_bw'] = gait('style:Neutral_BW', 180, skip=6.5)
else: keep('m_rl'); keep('m_rr'); keep('m_bw')
C['m_br'] = gait('accad:Male1_C07_RunBack', 180, dmin=.45)
C['m_cw'] = gait('cmu:136_09', 0, skip=3)
C['m_dash'] = dash()
# ---------------------------------------------------------------- 一次性
def one(k, name, a, b, m=False, **kw): L, r = get(name, a, b, mir=m); C[k] = dict(L=L, root=r, **kw); return C[k]
def ball(c, a, b, g=9.81):
    """扣掉离地段的抛物线。a、b：离地、触地的秒（段内）"""
    t = np.arange(len(c['L'])) / 30; c['root'][:, 1] -= np.where((t > a) & (t < b), g / 2 * (t - a) * (b - t), 0); c['at'] = {**c.get('at', {}), 'up': a, 'dn': b}
one('m_stop', 'cmu:127_05', .15, 2.0); one('m_stop1', 'accad:Male2_C2_RunToStand', .3, 2.1); one('m_stopw', 'accad:Male1_B2_WalkToStand', 4.2, 6.2)
one('m_u180', 'accad:Male2_C16_RunTurnAround', 1.0, 2.9); one('m_t135', 'accad:Male1_C13_RunTurnLeft135', .4, 2.3); one('m_t90', 'accad:Male1_C11_RunTurnLeft90', .4, 2.1)
ball(one('m_jump', 'cmu:13_11', 1.45, 3.2), .54, .97); ball(one('m_rjump', 'cmu:127_21', .35, 1.5), .27, .73); ball(one('m_drop', 'cmu:82_04', 1.8, 2.6), -.19, .69)
one('m_land', 'cmu:82_03', 12.13, 14.6); one('m_land2', 'cmu:82_02', 10.3, 12.6)
one('m_roll', 'cmu:128_11', .1, 2.2, yaw=(0, 0)); ball(one('m_vault', 'cmu:127_25', .25, 1.45), .27, .87); one('m_over', 'cmu:141_09', .35, 1.55)
one('m_squat', 'accad:Male1_A7_Crouch', 2.3, 3.4); one('m_spin', 'cmu:69_16', 0, 3.4); one('m_hov', 'cmu:49_18', 2.4, 4.6)
# ---------------------------------------------------------------- 收拾
def calm(L, q, k):
    """一根骨头的四元数平滑 k 帧（动捕手腕、小臂偶尔一格翻过去）"""
    x = R.from_matrix(L[:, q]).as_quat()
    for i in range(1, len(x)): x[i] *= -1 if x[i] @ x[i - 1] < 0 else 1
    x = smooth(x, k); L[:, q] = R.from_quat(x / np.linalg.norm(x, axis=1, keepdims=True)).as_matrix()
def step_deg(L, q): return np.degrees(np.linalg.norm((R.from_matrix(L[1:, q]) * R.from_matrix(L[:-1, q]).inv()).as_rotvec(), axis=1))
def plants(L, root, v=.75, h=.085, least=2):
    """踩实：靴底（真模型的顶点）最低点离地 < h 且脚掌水平速度 < v 米/秒；跑步的支撑只有四五帧，pack.feet 会漏"""
    G, P = A.fk(root, L); o = []
    for s in 'LR':
        t = P[:, CI['toe' + s]][:, [0, 2]]; sp = np.linalg.norm(np.gradient(t, axis=0), axis=1) * 30; lo = A.sole_low(G, P, s); m = (lo < h) & (sp < v); w = (lo < h) & (sp < 1.3); m = m | (w & (np.r_[m[1:], False] | np.r_[False, m[:-1]])); q, i = [], 0
        while i < len(m):
            j = i
            while j < len(m) and m[j]: j += 1
            if j > i:
                if q and i - q[-1] <= 2: q[-1] = j - 1
                else: q += [i, j - 1]
            i = max(j, i + 1)
        o.append([round(x / 30, 3) for a, b in zip(q[::2], q[1::2]) if b - a + 1 >= least for x in (a, b)])
    return tuple(o)
def ease(k, bone, amt, a, b):
    """一段时间里把某个关节往伸直的方向放掉 amt 成（后腿踢太高会从衣摆里捅出来）"""
    L = C[k]['L']; t = np.arange(len(L)) / 30; w = amt * np.clip((t - a) / .1, 0, 1) * np.clip((b - t) / .12, 0, 1); q = R.from_matrix(L[:, CI[bone]]).as_rotvec(); L[:, CI[bone]] = R.from_rotvec(q * (1 - w)[:, None]).as_matrix()
ease('m_rjump', 'calfL', .45, .3, .95)
def ramp(t, a, b): x = np.clip((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x)
def turned(M, k):
    """转角缩成 k 倍（k 可以逐帧）"""
    return R.from_rotvec(R.from_matrix(M).as_rotvec() * np.broadcast_to(k, len(M))[:, None]).as_matrix()
def upright(L, bone, k, side=1., fwd=1.):
    """这根骨头的“上”往竖直方向转回去：侧歪收掉 k*side 成，前俯收掉 k*fwd 成"""
    G, _ = A.fk(np.zeros((len(L), 3)), L); i = CI[bone]; h = A.yaw(L); u = G[:, i, :, 1]; c, s = np.cos(h), np.sin(h); x, z = u[:, 0] * c - u[:, 2] * s, u[:, 0] * s + u[:, 2] * c; x, z = x * (1 - k * side), z * (1 - k * fwd); v = np.stack([x * c + z * s, u[:, 1], z * c - x * s], 1); v /= np.linalg.norm(v, axis=1, keepdims=True); q = np.cross(u, v); m = np.linalg.norm(q, axis=1, keepdims=True); M = R.from_rotvec(q / np.maximum(m, 1e-9) * np.arctan2(m, (u * v).sum(1, keepdims=True))).as_matrix(); L[:, i] = (np.swapaxes(G[:, CP[i]], 1, 2) if CP[i] >= 0 else np.eye(3)) @ M @ G[:, i]
CP = A.CP
def shallow(k, lo, spine=.4, head=.5, arm=.35):
    """蹲得没那么深：胯最低收到 lo 米，躯干的俯和歪、头的俯和歪按比例减，两脚还踩在原处"""
    c = C[k]; L, r = c['L'], c['root']; G, P = A.fk(r, L); foot = {s: (P[:, CI['foot' + s]].copy(), G[:, CI['foot' + s]].copy(), G[:, CI['toe' + s]].copy()) for s in 'LR'}; hi = .86; y = r[:, 1]; q = min(1, (hi - lo) / (hi - y.min())); d = np.clip((hi - y) / (hi - y.min()), 0, 1); w = smooth(ramp(d, 0, .45), 5); r[:, 1] = np.where(y < hi, hi - (hi - y) * q, y)
    upright(L, 'hips', w * spine * .6); upright(L, 'spine1', w * spine * .6); upright(L, 'chest', w * spine); upright(L, 'neck', w * head); upright(L, 'head', w * head)
    for s in 'LR': i = CI['uparm' + s]; m = L[:, i].mean(0); m = R.from_matrix(L[:, i]).mean().as_matrix(); L[:, i] = turned(L[:, i] @ m.T, 1 - w * arm) @ m
    for _ in range(2):
        G, P = A.fk(r, L); short = np.maximum(*[A.leg_ik(G, P, L, s, foot[s][0]) for s in 'LR']); print('  收浅', k, '腿差 %.1f 厘米' % (short.max() * 100)); r[:, 1] -= smooth(short, 7)
    G, P = A.fk(r, L)
    for s in 'LR': f, t = CI['foot' + s], CI['toe' + s]; L[:, f] = np.swapaxes(G[:, CI['calf' + s]], 1, 2) @ foot[s][1]; L[:, t] = np.swapaxes(foot[s][1], 1, 2) @ foot[s][2]
shallow('m_stop', .84, spine=.45); shallow('m_t135', .835, spine=.62, arm=.5); shallow('m_u180', .82, spine=.35); shallow('m_t90', .81, spine=.4)   # 露着腿：急转踩住那几格不许蹲到膝盖快贴地
def rise(k):
    """翻滚起身：侧着起来的那半圈早点转正，侧歪早点收掉，右手从头顶收回来夹到身侧，接得上跑步的摆臂"""
    c = C[k]; L, r = c['L'], c['root']; t = np.arange(len(L)) / 30; h = np.unwrap(A.yaw(L)); i = int(round(1.4 * 30)); h -= 2 * np.pi * np.round(h[i] / 2 / np.pi); w = ramp(t, 1.02, 1.42) * (1 - ramp(t, 1.7, 2.0)); d = -h * .55 * w; M = R.from_rotvec(np.outer(d, [0, 1, 0])).as_matrix(); L[:, 0] = M @ L[:, 0]
    w = ramp(t, 1.08, 1.36) * (1 - ramp(t, 1.75, 2.05)); upright(L, 'hips', w * .3, fwd=0); upright(L, 'spine2', w * .45, fwd=0); upright(L, 'chest', w * .75, fwd=.1)
    w = ramp(t, .98, 1.26) * (1 - ramp(t, 1.62, 1.95))
    for b in ('clavR', 'uparmR', 'loarmR', 'handR'): j = CI[b]; m = R.from_matrix(C['m_dash']['L'][:, j]).mean().as_matrix(); L[:, j] = turned(L[:, j] @ m.T, 1 - w) @ m
rise('m_roll')
def lively(k):
    """侧步的上半身：肩跟着腿的开合反着拧，胸往走的方向让一点，两只手一前一后小摆，肘弯着；左右两边的幅度和快慢不一样"""
    c = C[k]; L = c['L']; n = len(L); s = 1 if c['dir'] > 0 else -1; P = A.fk(c['root'], L)[1]; dx = P[:, CI['footL'], 0] - P[:, CI['footR'], 0]; F = np.fft.rfft(dx - dx.mean()); F[2:] = 0; F[0] = 0; F /= np.abs(F[1]) * 2 / n; wv = lambda lag: np.fft.irfft(F * np.exp(-2j * np.pi * np.arange(len(F)) * lag), n)
    for b, a, lag in (('spine2', 4.5, .04), ('chest', 6, .07)): add(L, b, [0, 1, 0], -s * a * wv(lag) + s * 2.5)
    for b, a in (('spine1', 1.6), ('chest', 1.4)): add(L, b, [0, 0, 1], -s * a - s * 1.8 * wv(.05))
    add(L, 'head', [0, 1, 0], s * 8 * wv(.05) - s * 1); add(L, 'spine2', [1, 0, 0], 2 + 1.5 * wv(.1)); add(L, 'head', [1, 0, 0], -2 - 1.5 * wv(.16))
    upright(L, 'neck', .3, fwd=0); upright(L, 'head', .55, fwd=0)
    for q, e, a, lag, el in (('L', 1, 17, .10, 17), ('R', -1, 13, .15, 22)):
        w = wv(lag) * s; add(L, 'uparm' + q, [1, 0, 0], -e * a * w + 5); add(L, 'uparm' + q, [0, 0, 1], e * (3 + 3 * wv(.12))); j = CI['loarm' + q]; x = P[:, CI['hand' + q]] - P[:, CI['loarm' + q]]; bend(L, q, el + e * 6 * wv(lag + .06) * s)
def bend(L, q, deg):
    """肘再弯 deg 度，往前弯"""
    G, P = A.fk(np.zeros((len(L), 3)), L); u, l = CI['uparm' + q], CI['loarm' + q]; a = P[:, CI['hand' + q]] - P[:, l]; a /= np.linalg.norm(a, axis=1, keepdims=True); f = G[:, CI['chest'], :, 2]; x = np.cross(a, f); x /= np.linalg.norm(x, axis=1, keepdims=True); M = R.from_rotvec(x * np.radians(deg)[:, None]).as_matrix(); L[:, l] = np.swapaxes(G[:, u], 1, 2) @ M @ G[:, l]
def lean_cap(k, lim=27.):
    """胯到头整条歪过 lim 度的那部分收掉八成，胯带三成、腰背和胸各补一点；脚还踩在原处"""
    c = C[k]; L, r = c['L'], c['root']; G, P = A.fk(r, L); foot = {s: (P[:, CI['foot' + s]].copy(), G[:, CI['foot' + s]].copy()) for s in 'LR'}; d = P[:, CI['head']] - P[:, 0]; a = np.degrees(np.arctan2(np.hypot(d[:, 0], d[:, 2]), d[:, 1])); w = smooth(np.clip((a - lim) / np.maximum(a, 1), 0, 1) * .8, 7)
    upright(L, 'hips', w * .3); upright(L, 'spine1', w * .6); upright(L, 'spine2', w * .8); upright(L, 'chest', w * .9); G, P = A.fk(r, L)
    for s in 'LR': A.leg_ik(G, P, L, s, foot[s][0]); G, P = A.fk(r, L); f = CI['foot' + s]; L[:, f] = np.swapaxes(G[:, CI['calf' + s]], 1, 2) @ foot[s][1]
    d = P[:, CI['head']] - P[:, 0]; print('  收倾', k, '%.0f → %.0f 度' % (a.max(), np.degrees(np.arctan2(np.hypot(d[:, 0], d[:, 2]), d[:, 1])).max()))
def elbows(k, lo=64., out=34.):
    """急转时胳膊别伸直了往外甩：肘至少弯 lo 度，上臂离身侧超过 out 度的部分收掉七成"""
    L = C[k]['L']
    for q, e in (('L', 1), ('R', -1)):
        G, P = A.fk(np.zeros((len(L), 3)), L); u, l, c = CI['uparm' + q], CI['loarm' + q], G[:, CI['chest']]; d = np.einsum('nji,nj->ni', c, P[:, l] - P[:, u]); a = np.degrees(np.arctan2(d[:, 0] * e, np.hypot(d[:, 1], d[:, 2]))); w = smooth(np.maximum(0, a - out) * .7, 5); M = R.from_rotvec(c[:, :, 2] * np.radians(-w * e)[:, None]).as_matrix(); L[:, u] = np.swapaxes(G[:, CP[u]], 1, 2) @ M @ G[:, u]
        G, P = A.fk(np.zeros((len(L), 3)), L); a, b = P[:, l] - P[:, u], P[:, CI['hand' + q]] - P[:, l]; now = np.degrees(np.arccos(np.clip((a * b).sum(1) / np.linalg.norm(a, axis=1) / np.linalg.norm(b, axis=1), -1, 1))); need = np.maximum(0, lo - now); print('  肘', k, q, '原来最直 %.0f 度，补最多 %.0f；外张收 %.0f' % (now.min(), need.max(), w.max())); bend(L, q, smooth(need, 7))
def rest_on(L, root, k=5):
    """翻滚、跪撑：膝、手、肩、背、头按各自的厚度不许陷进地里，陷了就把整个人托起来"""
    G, P = A.fk(root, L); r = dict(hips=.11, spine2=.10, chest=.11, head=.03, uparmL=.07, uparmR=.07, loarmL=.045, loarmR=.045, handL=.03, handR=.03, calfL=.065, calfR=.065); top = P[:, CI['head']] + G[:, CI['head']] @ np.array([0, .16, .02]); lo = np.minimum(np.min([P[:, CI[b], 1] - q for b, q in r.items()], 0), top[:, 1] - .05); up = np.maximum(0, -lo); up = np.maximum(up, smooth(np.maximum(up, np.maximum(np.roll(up, 1), np.roll(up, -1))), k)); print('  托起最多 %.1f 厘米' % (up.max() * 100)); root[:, 1] += up
def skin_low(L, root):
    """整个真模型（皮肤、靴裤、衣服上不归下摆管的部分）每帧最低的那个顶点。手指算在手掌上，帽子挡雨片算在头和胸上"""
    j = json.load(open(PUB + 'model.json')); b = open(PUB + 'model.bin', 'rb').read(); T = dict(f4='<f4', i2='<i2', u2='<u2', u1='u1', u4='<u4'); G, P = A.fk(root, L); B = j['bones']; own = []
    for i, n in enumerate(B):
        k = i
        while k >= 0 and B[k] not in CI: k = j['parents'][k] if k < len(j['parents']) else -1
        own.append(CI[B[k]] if k >= 0 else -1)
    lo = np.full(len(L), 9.)
    for nm, m in j['meshes'].items():
        rd = lambda n: (lambda q: np.frombuffer(b, T[q['type']], q['n'], q['off']).reshape(-1, q['size']))(m['attr'][n]); v, ix, w = rd('position').astype(float)[::3], rd('skinIndex')[::3], rd('skinWeight')[::3] / 255.; o = np.array(own + [-1] * 512)[ix]; ok = (w * (o < 0)).sum(1) < .05; v, ix, w = v[ok], ix[ok], w[ok] / w[ok].sum(1, keepdims=True); y = np.zeros((len(L), len(v)))
        for i in np.unique(ix):
            if i >= len(own) or own[i] < 0: continue
            c, u = own[i], (w * (ix == i)).sum(1); h = u > 0; k = B.index(CORE[c]); q = (v[h] - np.array(j['bindPos'][k])) @ R.from_quat(j['bindRot'][k]).as_matrix(); y[:, h] += (np.einsum('nj,vj->nv', G[:, c, 1], q) + P[:, c, 1][:, None]) * u[h]
        lo = np.minimum(lo, y.min(1))
    return lo
def settle(L, root, a, b, k=3):
    """a 到 b 秒之间总有一处挨着地：按真模型最低点把人放下去或托起来"""
    t = np.arange(len(L)) / 30; w = np.clip((t - a) / .1, 0, 1) * np.clip((b - t) / .1, 0, 1); lo = skin_low(L, root); d = -lo; d = np.maximum(smooth(d, k), d - .01); print('  翻滚：原来离地 %.1f 到 %.1f 厘米' % (lo[w > .5].min() * 100, lo[w > .5].max() * 100), end=''); root[:, 1] += d * w; lo = skin_low(L, root); print('，压过以后 %.1f 到 %.1f' % (lo[w > .5].min() * 100, lo[w > .5].max() * 100))
YK = dict(m_stop=25, m_stop1=25, m_stopw=25, m_u180=9, m_t135=9, m_t90=9, m_rjump=21, m_vault=21, m_over=27, m_drop=15, m_jump=31, m_land=25, m_land2=25)
def press(k, till):
    """开头还在空中的几格：按靴底压到地面（人离地多高由游戏说了算）"""
    c = C[k]; G, P = A.fk(c['root'], c['L']); lo = np.minimum(A.sole_low(G, P, 'L'), A.sole_low(G, P, 'R')); c['root'][:, 1] -= np.where(np.arange(len(lo)) / 30 < till, lo, 0)
press('m_land', .12); press('m_land2', .18)
for k, c in C.items():
    L = c['L']
    for q, b in enumerate(CORE):
        for _ in range(3):
            if (step_deg(L, q).max() if len(L) > 1 else 0) > 28 and not c.get('loop'): calm(L, q, 5)
    if k in YK: c['yaw'] = smooth(np.unwrap(A.yaw(L)), YK[k])
    if not c.get('loop') and 'plant' not in c:
        c['plant'] = plants(L, c['root'])
        if k != 'm_roll':                                           # 原始地面有几厘米起伏：踩实的那只脚压到 0，中间平滑过渡
            G, P = A.fk(c['root'], L); low = np.stack([A.sole_low(G, P, s) for s in 'LR']); n = len(L); on = np.zeros((2, n), bool)
            for f in (0, 1):
                for a, b in zip(c['plant'][f][::2], c['plant'][f][1::2]): on[f, int(round(a * 30)):int(round(b * 30)) + 1] = True
            y = np.where(on, low, 9).min(0); i = np.where(y < 8)[0]
            if len(i): c['root'][:, 1] -= smooth(np.interp(np.arange(n), i, y[i]), 5)
        if k in ('m_roll', 'm_land', 'm_land2'): rest_on(L, c['root'])
        if k == 'm_roll': settle(L, c['root'], .3, 1.7)
for k in ('m_t135', 'm_t90', 'm_u180'): lean_cap(k); elbows(k)
for k in ('m_rl', 'm_rr'):
    if not C[k].get('kept'): lively(k)
def info(k, c):
    L, r = c['L'], c['root']; G, P = A.fk(r, L); w = pack.way_of(L, r, yaw=c.get('yaw')); st = [(b, round(step_deg(L, i).max())) for i, b in enumerate(CORE) if step_deg(L, i).max() > 28]; print('突跳', st) if st else 0; v = np.hypot(*np.gradient(w[:, :2], axis=0).T) * 30; lo = np.minimum(A.sole_low(G, P, 'L'), A.sole_low(G, P, 'R'))
    print('==', k, '每 0.1 秒：路程 / 速度 / 朝向 / 胯高 / 靴底最低'); s = np.r_[0, np.cumsum(np.hypot(*np.diff(w[:, :2], axis=0).T))]
    for q in range(0, len(L), 3): print(f'{q/30:.1f}:{s[q]:.2f}/{v[q]:.1f}/{np.degrees(w[q,2]):.0f}/{r[q,1]:.2f}/{lo[q]*100:.0f}', end='  ')
    print()
if __name__ == '__main__':
    if 'info' in sys.argv:
        for k, c in C.items():
            if not c.get('loop'): info(k, c)
    pack.save('move', C)
