"""冲刺循环 m_dash：真人加速跑（躯干前倾、摆臂往后甩过胯、肩胯反拧都在），改到 5.6 米/秒。原来的 sprint 是 cmu:16_45 慢跑放大出来的，躯干直、两手一直端在胸前。
move.py 里 C['m_dash'] = dash('cmu:127_07')。"""
import numpy as np
import anim as A, pack
from mocap import CI
from scipy.spatial.transform import Rotation as R
rx = lambda a: R.from_rotvec([a, 0, 0]).as_matrix()
def meas(L, root):
    """前倾（胯到脖根）、前倾起伏、反拧幅、上臂前后摆幅、上臂最靠后、胯起伏"""
    G, P = A.fk(root, L); I = lambda b: P[:, CI[b]]; n = I('neck') - I('hips'); ln = np.degrees(np.arctan2(n[:, 2], n[:, 1])); y = lambda a, b: np.degrees(np.arctan2(-(I(a) - I(b))[:, 2], (I(a) - I(b))[:, 0])); tw = y('uparmL', 'uparmR') - y('thighL', 'thighR'); arm = [np.degrees(np.arctan2((I('loarm' + s) - I('uparm' + s))[:, 2], -(I('loarm' + s) - I('uparm' + s))[:, 1])) for s in 'LR']
    return dict(倾=round(ln.mean(), 1), 倾幅=round(np.ptp(ln), 1), 反拧=round(np.ptp(tw), 1), 摆臂=[round(np.ptp(a)) for a in arm], 臂后=[round(a.min()) for a in arm], 臂前=[round(a.max()) for a in arm], 起伏=round(np.ptp(root[:, 1]) * 100, 1))
def even(L, root):
    """左右匀一匀：自己和左右镜像、错半个循环的自己取中间，单次录像里的偏一边、歪一边就没了"""
    from mocap import mirror
    n = len(L); m, r = mirror(L, root); m = np.roll(m, n // 2, 0); r = np.roll(r, n // 2, 0); q = np.empty_like(L)
    for i in range(L.shape[1]): a = R.from_matrix(L[:, i]); q[:, i] = (a * R.from_rotvec((a.inv() * R.from_matrix(m[:, i])).as_rotvec() * .5)).as_matrix()
    return q, (root + r) / 2
def lean(L, a):
    """躯干绕胯再往前倾 a 弧度（每帧一个数也行），腿不动：胯转一大半，其余摊到腰上"""
    a = np.broadcast_to(a, len(L))
    for f in range(len(L)):
        h = rx(a[f] * .6); G0 = L[f, 0].copy(); L[f, 0] = h @ G0
        for s in 'LR': i = CI['thigh' + s]; L[f, i] = L[f, 0].T @ G0 @ L[f, i]
        for b, k in (('spine1', .25), ('spine2', .1), ('chest', .05)): L[f, CI[b]] = rx(a[f] * k) @ L[f, CI[b]]
def gain(L, bone, k):
    """绕循环均值放大"""
    i = CI[bone]; m = R.from_matrix(L[:, i]).mean(); L[:, i] = (m * R.from_rotvec((m.inv() * R.from_matrix(L[:, i])).as_rotvec() * k)).as_matrix()
def dash(name, v=5.6, T=.58, duty=.29, want=20., arm=1.15, twist=2.0, out=12., hop=.015, sway=.016, roll=5., skip=0, mid=.2031):
    """want 是胯到脖根的倾角，站直时这个数就有 5 度，所以 20 相当于往前倾 15 度。mid：左脚支撑的中点，和 walk、run 对齐，混合时脚不倒腾"""
    c = pack.loop(name, 0, dmin=.52, dmax=.74, v=(3.5, 12), skip=skip); L, r = A.turn(c['L'], c['root'], -A.yaw(c['L']).mean()); L, r = L[:48], r[:48]
    con = A.contact(dict(L=L, root=r, dur=c['dur'], speed=c['speed']), True); k = int(round((sum(con['L']) / 2 - mid) * 48)); L, r = even(np.roll(L, -k, 0), np.roll(r, -k, 0))
    for s in 'LR': gain(L, 'uparm' + s, arm); pack.add(L, 'uparm' + s, [0, 0, 1 if s == 'L' else -1], out)     # 肘离身子远一点，从背后也看得见摆臂
    for b in ('spine1', 'spine2', 'chest'): gain(L, b, twist)
    lean(L, np.radians(want - meas(L, r)['倾'])); r[:, 1] -= hop * np.cos(4 * np.pi * (np.arange(48) / 48 - mid)); side = np.cos(2 * np.pi * (np.arange(48) / 48 - mid)); r[:, 0] += sway * side; pack.add(L, 'hips', [0, 0, 1], .7 * roll * side); pack.add(L, 'spine1', [0, 0, 1], -.9 * roll * side); pack.add(L, 'chest', [0, 0, 1], -.8 * roll * side); pack.add(L, 'neck', [0, 0, 1], .9 * roll * side)     # 重心移到支撑脚上，悬空那边胯往下掉，肩往支撑这边压，头不跟着歪
    d = dict(L=L, root=r, dur=T, speed=v, loop=True)   # hop：支撑中间最低、腾空最高
    A.plant(d, con={s: [q + mid - duty / 2, q + mid + duty / 2] for s, q in (('L', 0), ('R', .5))}, clr=.045); d.update(fps=48 / T, dir=0., plant=tuple([round(q[0] % 1 * T, 3), round((q[0] % 1 + q[1] - q[0]) * T, 3)] for q in (d['con']['L'], d['con']['R']))); print('  冲刺', meas(L, d['root'])); return d
