"""冲刺循环 m_dash：两位真人的跑混在一起，再改到 5.6 米/秒。accad:Female1_C03_Run（4.9 米/秒，肩胯反拧大、甩臂开）给劲头，accad:Male2_C3_Run（3.7 米/秒，首尾几乎对得上）给稳当的脊柱弯和落脚。
左右不匀平：两只手、两边肩的差别是真人的，留着。躯干不再整根往前搬：胯带一点、腰背一节一节弯、颈往回收。
move.py 里 C['m_dash'] = dash()。"""
import numpy as np
import anim as A, pack
from mocap import CI
from scipy.spatial.transform import Rotation as R, Slerp
def meas(L, root):
    """各节和竖直线的夹角（均值±幅）、肩胯扭转、上臂前后、胯起伏和左右摆"""
    G, P = A.fk(root, L); I = lambda b: P[:, CI[b]]; u = lambda b: G[:, CI[b], :, 1]; f = lambda x: f'{x.mean():.0f}±{np.ptp(x) / 2:.0f}'; pit = lambda b: np.degrees(np.arctan2(u(b)[:, 2], u(b)[:, 1])); rol = lambda b: np.degrees(np.arctan2(u(b)[:, 0], u(b)[:, 1])); yw = lambda b: np.degrees(np.arctan2(G[:, CI[b], 0, 2], G[:, CI[b], 2, 2])); n = I('neck') - I('hips'); arm = [np.degrees(np.arctan2((I('loarm' + s) - I('uparm' + s))[:, 2], -(I('loarm' + s) - I('uparm' + s))[:, 1])) for s in 'LR']
    return dict(倾=f(np.degrees(np.arctan2(n[:, 2], n[:, 1]))), 俯={b: f(pit(b)) for b in ('hips', 'spine1', 'spine2', 'chest', 'neck')}, 歪={b: f(rol(b)) for b in ('hips', 'chest')}, 扭={b: f(yw(b)) for b in ('hips', 'chest')}, 臂=[f'{a.min():.0f}/{a.max():.0f}' for a in arm], 起伏=round(np.ptp(root[:, 1]) * 100, 1), 摆=round(np.ptp(root[:, 0]) * 100, 1))
def cycle(name, mid):
    """取一个复步，朝 +Z，左脚支撑中点滚到相位 mid。返回 L, root, 两脚支撑"""
    c = pack.loop(name, 0, dmin=.5, dmax=.9, v=(2.5, 12)); L, r = A.turn(c['L'], c['root'], -A.yaw(c['L']).mean()); con = A.contact(dict(L=L, root=r, dur=c['dur'], speed=c['speed']), False); k = int(round((sum(con['L']) / 2 - mid) * 48)); L, r = np.roll(L, -k, 0), np.roll(r, -k, 0); return L, r, (sum(con['R']) / 2 - sum(con['L']) / 2) % 1
def retime(L, r, half, mid):
    """右脚支撑中点挪到正好差半圈，两段的步子才对得上"""
    n = len(L); T = np.arange(3 * n) / n - 1; ph = np.arange(n) / n; k = np.array([-1, 0, 1]); dst = np.sort(np.r_[mid + k, mid + .5 + k]); src = np.sort(np.r_[mid + k, mid + half + k]); q = np.interp(ph, dst, src); return np.stack([Slerp(T, R.from_matrix(np.tile(L[:, i], (3, 1, 1))))(q).as_matrix() for i in range(L.shape[1])], 1), np.stack([np.interp(q, T, np.tile(r[:, i], 3)) for i in range(3)], 1)
def mix(a, b, w):
    o = np.empty_like(a)
    for i in range(a.shape[1]): x = R.from_matrix(a[:, i]); o[:, i] = (x * R.from_rotvec((x.inv() * R.from_matrix(b[:, i])).as_rotvec() * np.broadcast_to(w, len(a))[:, None])).as_matrix()
    return o
def gain(L, bone, k):
    """绕循环均值放大"""
    i = CI[bone]; m = R.from_matrix(L[:, i]).mean(); L[:, i] = (m * R.from_rotvec((m.inv() * R.from_matrix(L[:, i])).as_rotvec() * k)).as_matrix()
LEG_ = [CI[b + s] for b in ('thigh', 'calf', 'foot', 'toe') for s in 'LR']
def tuck(L, root, con, a=20., b=35., k=1.0, up=26.):
    """蹬完地大腿不再往后甩平：后伸到 a 度起变慢、顶多 b 度，省下的角度折进膝盖；离地那一刻小腿就开始收。露着腿跑的时候这一条最显眼"""
    G, P = A.fk(root, L); n = len(L); ph = np.arange(n) / n
    for s in 'LR':
        t, c = CI['thigh' + s], CI['calf' + s]; d = P[:, c] - P[:, t]; th = np.degrees(np.arctan2(-d[:, 2], -d[:, 1])); new = np.where(th > a, a + (b - a) * np.tanh((th - a) / (b - a)), th); cut = th - new; off = con[s][1]; u = (ph - off) % 1; fold = up * np.where(u < .30, np.sin(np.pi * np.clip(u / .30, 0, 1)) ** 2, 0); ax = G[:, CI['hips'], :, 0]
        Gt = R.from_rotvec(ax * np.radians(-cut)[:, None]).as_matrix() @ G[:, t]; L[:, t] = np.swapaxes(G[:, A.CP[t]], 1, 2) @ Gt; L[:, c] = np.swapaxes(Gt, 1, 2) @ R.from_rotvec(ax * np.radians(cut * (k - 1) + fold)[:, None]).as_matrix() @ G[:, c]
def dash(a='accad:Male2_C3_Run', b='accad:Female1_C03_Run', w=.6, wl=.25, v=5.6, T=.64, duty=.27, mid=.2031, out=5., sway=.012):
    """w：第二位占几成。mid：左脚支撑的中点，和 walk、run 对齐，混合时脚不倒腾"""
    (La, ra, ha), (Lb, rb, hb) = cycle(a, mid), cycle(b, mid); La, ra = retime(La, ra, ha, mid); Lb, rb = retime(Lb, rb, hb, mid); L = mix(La, Lb, w); L[:, LEG_] = mix(La, Lb, wl)[:, LEG_]; r = ra + (rb - ra) * w; r[:, 1] = ra[:, 1] + (rb[:, 1] - ra[:, 1]) * wl; print('  甲', meas(La, ra)); print('  乙', meas(Lb, rb))
    for s in 'LR': pack.add(L, 'uparm' + s, [0, 0, 1 if s == 'L' else -1], out)     # 雨衣厚，肘离身子远一点
    r[:, [0, 2]] -= r[:, [0, 2]].mean(0); r[:, 0] += sway * np.cos(2 * np.pi * (np.arange(48) / 48 - mid)); d = dict(L=L, root=r, dur=T, speed=v, loop=True)
    A.plant(d, con={s: [q + mid - duty / 2, q + mid + duty / 2] for s, q in (('L', 0), ('R', .5))}, clr=.045); tuck(L, d['root'], d['con']); A.plant(d, con=d['con'], clr=.045); d.update(fps=48 / T, dir=0., plant=tuple([round(q[0] % 1 * T, 3), round((q[0] % 1 + q[1] - q[0]) * T, 3)] for q in (d['con']['L'], d['con']['R']))); print('  冲刺', meas(L, d['root'])); return d
