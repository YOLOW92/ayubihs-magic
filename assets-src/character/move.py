"""移动层的动作包 m_*。用法：hero.sh py move.py；核过再拷进 public/assets/character/move.{json,bin}。
循环步态：把行进方向转到 +Z，用 anim.plant 压实双脚（支撑期不滑、不穿地），再转回来。
一次性的段：原样切，跳跃扣掉抛物线（人离地多高由游戏里的弹道说了算），翻滚按接触点压回地面。"""
import numpy as np, sys, json
import anim as A, pack
from pack import warp, smooth, add
from mocap import get, CI, CORE
from dash import dash
from scipy.spatial.transform import Rotation as R
C = {}
YR = lambda c, a: A.turn(c['L'], c['root'], a)
# ---------------------------------------------------------------- 循环
def gait(name, want, sym=False, clr=.03, duty=None, roll=.28, **kw):
    c = pack.loop(name, want, **kw); a = np.radians(c['dir']); L, r = YR(c, -a); d = dict(L=L, root=r, dur=c['dur'], speed=c['speed'], loop=True)
    A.plant(d, clr=clr, sym=sym, duty=duty); L, r = YR(d, a); con = d['con']; n = len(L); k = int(round((sum(con['L']) / 2 - roll) * n)); L, r = np.roll(L, -k, 0), np.roll(r, -k, 0); con = {s: [round(x - k / n, 4) for x in q] for s, q in con.items()}
    m = np.floor(sum(con['L']) / 2); con = {s: [round(x - m, 4) for x in q] for s, q in con.items()}
    r[:, [0, 2]] -= r[:, [0, 2]].mean(0); t = c['dur']; pl = tuple([round(q[0] % 1 * t, 3), round((q[0] % 1 + q[1] - q[0]) * t, 3)] for q in (con['L'], con['R'])); print('  支撑', con); return dict(L=L, root=r, fps=n / t, speed=c['speed'], loop=True, dir=c['dir'], con=con, plant=pl)
C['m_rl'] = gait('style:Neutral_SR', 90, skip=6.5, v=(1.2, 9)); C['m_rr'] = gait('style:Neutral_SR', -90, skip=6.5, v=(1.2, 9))
C['m_bw'] = gait('style:Neutral_BW', 180, skip=6.5); C['m_br'] = gait('accad:Male1_C07_RunBack', 180, dmin=.45)
C['m_cw'] = gait('cmu:136_09', 0, skip=3)
C['m_dash'] = dash('cmu:127_07')
# ---------------------------------------------------------------- 一次性
def one(k, name, a, b, m=False, **kw): L, r = get(name, a, b, mir=m); C[k] = dict(L=L, root=r, **kw); return C[k]
def ball(c, a, b, g=9.81):
    """扣掉离地段的抛物线。a、b：离地、触地的秒（段内）"""
    t = np.arange(len(c['L'])) / 30; c['root'][:, 1] -= np.where((t > a) & (t < b), g / 2 * (t - a) * (b - t), 0); c['at'] = {**c.get('at', {}), 'up': a, 'dn': b}
one('m_run0', 'accad:Male1_C01_StandToRun', 1.2, 2.75); one('m_walk0', 'accad:Male1_B1_StandToWalk', 2.7, 4.3)
one('m_stop', 'cmu:127_05', .15, 2.0); one('m_stop1', 'accad:Male2_C2_RunToStand', .3, 2.1); one('m_stopw', 'accad:Male1_B2_WalkToStand', 4.2, 6.2)
one('m_u180', 'accad:Male1_C17_RunTurnAround', .7, 2.8); one('m_t135', 'accad:Male1_C13_RunTurnLeft135', .4, 2.3); one('m_t90', 'accad:Male1_C11_RunTurnLeft90', .4, 2.1)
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
def rest_on(L, root, k=5):
    """翻滚、跪撑：膝、手、肩、背、头按各自的厚度不许陷进地里，陷了就把整个人托起来"""
    G, P = A.fk(root, L); r = dict(hips=.11, spine2=.10, chest=.11, head=.03, uparmL=.07, uparmR=.07, loarmL=.045, loarmR=.045, handL=.03, handR=.03, calfL=.065, calfR=.065); top = P[:, CI['head']] + G[:, CI['head']] @ np.array([0, .16, .02]); lo = np.minimum(np.min([P[:, CI[b], 1] - q for b, q in r.items()], 0), top[:, 1] - .05); up = np.maximum(0, -lo); up = np.maximum(up, smooth(np.maximum(up, np.maximum(np.roll(up, 1), np.roll(up, -1))), k)); print('  托起最多 %.1f 厘米' % (up.max() * 100)); root[:, 1] += up
YK = dict(m_run0=21, m_walk0=25, m_stop=25, m_stop1=25, m_stopw=25, m_u180=9, m_t135=9, m_t90=9, m_rjump=21, m_vault=21, m_over=27, m_drop=15, m_jump=31, m_land=25, m_land2=25)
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
