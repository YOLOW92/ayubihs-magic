"""主角整套定稿：白短袖衬衫（放在裙子外面）、藏青细斜条领带、浅蓝格子百褶裙、黑安全裤、白及膝袜、黑乐福鞋，两种姿势。
GLOOK=stand（缺省）自然站姿：重心在右腿、左膝放松，肩胯反向斜，背挺直；GLOOK=run 冲刺中蹬地的一帧：从立裁姿势慢慢摆过去再停一秒，布落稳了、带着迎面风。
每种姿势用自己的 GALW 目录（先放好 body.npz、groups.npz）；写场景 ref_look.json，打印比例和穿模。KEEPW 用法同 ref_top。出图用 wear_render.py。"""
import os, sys, numpy as np
import lib, wear
from lib import rot, arm, leg, IDX
from wear import B
RUN = os.environ.get('GLOOK', 'stand') == 'run'; F4 = ('index', 'middle', 'ring', 'pinky')
def hand(s, c, close=1.):
    """手指并拢一点、从食指到小指越来越弯，比张开的五指自然"""
    sx = 1 if s == 'L' else -1; q = {}
    for a, k, y in zip(F4, (.75, 1., 1.15, 1.3), (15., 4., -8., -20.)): q[a + '1' + s] = rot([0, 1, 0], y * close * sx) @ rot([0, 0, 1], -c[0] * k * sx); q[a + '2' + s] = rot([0, 0, 1], -c[1] * k * sx); q[a + '3' + s] = rot([0, 0, 1], -c[2] * k * sx)
    return {**q, 'thumb1' + s: rot([0, 1, 0], 9 * sx), 'thumb2' + s: rot([0, 1, 0], 14 * sx)}
def plant(q):
    """两只脚都踩平：脚骨的朝向只留转身那一份（前掌底和跟底同时着地），再微调左膝，让两脚一样高"""
    M0 = [B.pose(wear.POSE['don'])[1][IDX['foot' + s]] for s in 'LR']; X = [1, 0, 0]; T, C = q['thighL'], q['calfL']; d, o = 0., []
    def go(d):
        p = {**q, 'thighL': rot(X, -d * .52) @ T, 'calfL': rot(X, d) @ C}
        for s, m in zip('LR', M0):
            p.pop('toe' + s, 0); R = B.pose(p)[1]; f = R[IDX['foot' + s]] @ m.T; y = np.degrees(np.arctan2(f[0, 2] - f[2, 0], f[0, 0] + f[2, 2])); p['foot' + s] = R[IDX['calf' + s]].T @ rot([0, 1, 0], y) @ m
        P = B.pose(p)[0]; return p, P[IDX['footL'], 1] - P[IDX['footR'], 1]
    a, b = -14., 30.
    for _ in range(18): d = (a + b) / 2; h = go(d)[1]; a, b = (d, b) if h < 0 else (a, d)
    print('踩平：左膝再弯 %.1f 度，两脚踝高差 %.5f 米' % (d, h), flush=True); return go(d)[0]
def natural():
    X, Y, Z = [1, 0, 0], [0, 1, 0], [0, 0, 1]
    return plant({'hips': rot(Z, -6) @ rot(X, 2), 'spine1': rot(Z, 5.5) @ rot(X, -3), 'spine2': rot(Z, 5) @ rot(X, -1), 'chest': rot(Z, 1) @ rot(X, -1), 'neck': rot(X, -7) @ rot(Z, -3), 'head': rot(Y, 4) @ rot(Z, -2) @ rot(X, 8),
        **arm('L', -3, 17, 9, 4), **arm('R', -6, 22, 13.5, 4), 'clavL': rot(Y, 5), 'clavR': rot(Y, -5), **hand('L', (13, 20, 12)), **hand('R', (17, 25, 14)), **leg('L', 17, 28, 0, 7.5, 18), **leg('R', 1, 1, 0, -8.5, 5)})
def sprint(k=1):
    """蹬地那一帧：k=1 左膝提起、右脚蹬地；k=-1 反过来"""
    a, b = ('L', 'R') if k > 0 else ('R', 'L'); X, Y = [1, 0, 0], [0, 1, 0]
    return {'hips': rot(Y, -8 * k) @ rot(X, 14), 'spine1': rot(Y, 6 * k) @ rot(X, 4), 'spine2': rot(Y, 7 * k) @ rot(X, 2), 'chest': rot(Y, 4 * k), 'neck': rot(X, -7) @ rot(Y, -6 * k), 'head': rot(X, -8) @ rot(Y, -3 * k),
        **arm(a, -40, 84, 20), **arm(b, 30, 88, 13), **hand(a, (38, 50, 28)), **hand(b, (38, 50, 28)), **leg(a, 69, 88, -14, 2, 2), **leg(b, -20, 10, 14, 0, 2)}
wear.POSE['stand'] = natural()
if RUN:      # 慢慢摆到蹬地那一帧再停住，让布落稳；惯性用迎面风代替
    wear.POSE.update(stand=sprint(1)); wear.KEYS[:] = [(0, 'don'), (.5, 'don'), (1.05, 'rest'), (1.35, 'rest'), (2.55, 'stand'), (3.6, 'stand')]
    _run = wear.Wear.run; AIR = dict(skirt=2.4, rt_shirt=.9)
    def run(s, *a, wind=None, **k):
        g = AIR.get(s.name, 0.); return _run(s, *a, wind=lambda x, t: (wind(x, t) if wind else 0) - np.array([0, 0, g * float(np.clip((t - 1.4) / .8, 0, 1))]), **k)
    wear.Wear.run = run
wear._C.clear(); wear.MITT = wear._Mitt()      # 导入 wear 时按旧站姿算过的手部碰撞体，换成新姿势的
from ref_top import *
import people as _pp
_pp.SKIN = lin('f3d2c3')                                   # 冷白偏粉，灯是暖的，再黄就发棕
if RUN: import ref_top as TT; TT.SWAY.update(hang=.30, side=.13, lift=.022); TT.PULL = 2.5; TT.RUNK.update(nolimb=True)
def off_legs(sk, sh):
    """跑的时候大腿抬得高，熨褶以后再按大腿和安全裤把裙片让出来"""
    import ref_low as RL; k = np.where((gw('thigh', 'hips') > .5) & (bpose(0)[2][:B.nb, 1] > .56))[0]; re = np.full(B.nb, -1); re[k] = np.arange(len(k)); t = re[B.tri]; t = t[(t >= 0).all(1)]; leg_ = Still('thigh', t, np.stack([bpose(i)[2][:B.nb][k] for i in range(NF_ + 1)]).astype(np.float32)); p0 = RL.press; sk.smo = (1.2, 2.); RL.press = lambda w, u=(), **q: p0(w, [*u, leg_, leg_, leg_], **q); iron(sk, sh); RL.press = p0; return sk
def tuck_skin(d=.0022):
    """袜口以下的皮肤往里收一点，像被松紧口轻轻勒住，也免得戳出来"""
    p = W + 'w_skin_ref_look.npz'; q = dict(np.load(p)); n = vnormals(bpose(FI)[2][:B.nb], B.tri); y0 = bpose(0)[2][:B.nb, 1]; q['v'] = q['v'] - n * (d * smooth((SOCK - .007 - y0) / .012) * (gw('calf', 'thigh') > .5))[:, None]; np.savez(p, **q)
def ground():
    """地面放在鞋底最低处；打印两只鞋前掌底和跟底各自的最低点"""
    import json; v = np.load(W + 'w_rl_sole.npz')['v']; h = len(v) // 2; f = float(v[:, 1].min())
    for d, u in zip('LR', (v[:h], v[h:])): M, b = bone_xf('foot' + d, FI); z = (u - b) @ M; z = z[:, 2]; m = z.min() + (z.max() - z.min()) * np.array([.30, .55]); print('鞋底离地（毫米）%s 跟 %.2f 前掌 %.2f' % (d, (u[z < m[0]][:, 1].min() - f) * 1e3, (u[z > m[1]][:, 1].min() - f) * 1e3))
    p = W + 'ref_look.json'; j = json.load(open(p)); j['floor'] = f; json.dump(j, open(p, 'w'))
# ---------- 比例、穿模 ----------
def deep(x, y, n, r=.03):
    """x 里的点扎进曲面 (y, n) 多深（毫米）：最深、超过 1 毫米的点数"""
    d, i = cKDTree(y).query(x, k=4); h = ((x[:, None] - y[i]) * n[i]).sum(2); h = np.where(d[:, 0] < r, h.max(1), 0); return round(float(-h.min()) * 1e3, 1), int((h < -.001).sum()), x[np.argmin(h)].round(2).tolist()
def report(sh, sk, w, items):
    P, _, y = bpose(FI)[:3]; v = y[:B.nb]; n = vnormals(v, B.tri); hd = v[gw('head') > .5]; top = hd[:, 1].max(); dh = np.load(W + 'w_dhead.npz')['v']
    ck = hd[(np.abs(hd[:, 0] - hd[:, 0].mean()) < .02) & (hd[:, 2] > P[IDX['head'], 2] + .02)]; chin = ck[:, 1].min(); print('总高 %.3f（含鞋底）假人头顶 %.3f 头高 %.3f 头身比 %.2f' % (top, dh[:, 1].max(), top - chin, top / (top - chin)))
    S = sk.traj[FI].reshape(sk.nr + 1, sk.ncol, 3); so = [np.load(W + f'w_rl_sock{d}.npz')['v'] for d in 'LR']; hx = [w.traj[FI][np.unique(np.r_[w.ev(k, 'hemL'), w.ev(k, 'hemR')])][:, 1].mean() for k in ('front', 'back')]
    for t, q in (('裙腰', S[0, :, 1].mean()), ('衬衫下摆前', hx[0]), ('衬衫下摆后', hx[1]), ('裙摆', S[-1, :, 1].mean()), ('袜口左', so[0][:, 1].max()), ('袜口右', so[1][:, 1].max()), ('胯', P[[IDX['thighL'], IDX['thighR']], 1].mean()), ('膝右', P[IDX['calfR'], 1])): print('  %s %.3f 米，总高的 %.1f%%' % (t, q, q / top * 100))
    fl = [v[B.groups['foot' + d]][:, 1].min() for d in 'LR']; print('左右脚底离地（米）', np.round(np.array(fl) - B.sole, 4), '肩斜 胯斜（毫米，左减右）', [round(float(P[IDX[q + 'L'], 1] - P[IDX[q + 'R'], 1]) * 1e3) for q in ('uparm', 'thigh')])
    x = w.traj[FI].astype(float); xn = w.normals(FI); sl = np.unique(np.r_[w.map[w.pan['slL'][0]], w.map[w.pan['slR'][0]]]); bd = np.unique(np.r_[w.map[w.pan['front'][0]], w.map[w.pan['back'][0]]]); sc = skirt_shell(sk); tie = np.load(W + 'w_rt_tie.npz')['v']; X = S.reshape(-1, 3).astype(float); hh = np.r_[B.groups['handL'], B.groups['handR']]; low = gw('thigh', 'hips') > .5; j = v[:, 1] > 0
    fr = np.isin(w.tpan, ('front', 'back')); nb = vnormals(x, w.tri[fr])
    print('穿模（最深毫米, 点数）：袖子进身体', deep(x[sl], v, n), '衣身进身体', deep(x[bd], v, n), '下摆进裙子', deep(x[bd], sc.traj[FI].astype(float), sc.nrm(FI)), '领带进衬衫', deep(tie, x[bd], nb[bd]), '裙子进大腿', deep(X, v[low], n[low]), '裙子进安全裤', deep(X, sh.traj[FI].astype(float), sh.normals(FI)), '手进裙子', deep(v[hh], sc.traj[FI].astype(float), sc.nrm(FI)))
if __name__ == '__main__':
    if sys.argv[1:] == ['pose']: P, _, y = bpose(FI)[:3]; v = y[:B.nb]; [print(d, '脚底各处离地', [round(float(v[k][q][:, 1].min() - B.sole), 4) for k in [B.groups['foot' + d]] for z in [v[k][:, 2]] for q in (z < np.quantile(z, .3), z > np.quantile(z, .7))], '脚中心 x', v[B.groups['foot' + d]][:, 0].mean().round(3)) for d in 'LR']; print('胯 肩斜', [(P[IDX[q + 'L'], 1] - P[IDX[q + 'R'], 1]).round(3) for q in ('thigh', 'uparm')]); scene('look_pose', []); sys.exit()
    sh = low_shorts(); sk = low_skirt(sh); sk = off_legs(sk, sh) if RUN else sk; w = top_shirt(sh, sk); items = low_items(sh, sk) + top_items(w, sk); scene('ref_look', items, sock=SOCK); tuck_skin(); ground(); report(sh, sk, w, items)
