"""量围度、长度，打印。meas.py"""
from lib import *
B = Body(); P, R, y = B.pose(rest()); y = y[:B.nb]; w = B.w[:B.nb]; t = B.tri
def circ(a, b, u, names):
    a, b = P[IDX[a]], P[IDX[b]]; d = norm(b - a); c = a + (b - a) * u; k = w[:, [IDX[n] for n in names]].sum(1) > .5; q = t[k[t].all(1)]; h = (y - c) @ d; p = []
    for i, j in ((0, 1), (1, 2), (2, 0)): A, C = q[:, i], q[:, j]; m = h[A] * h[C] < 0; f = (h[A][m] / (h[A][m] - h[C][m]))[:, None]; p.append(y[A][m] + f * (y[C][m] - y[A][m]))
    p = np.vstack(p) - c; e = norm(np.cross(d, [.3, .2, .9])); g = np.cross(d, e); return ConvexHull(np.stack([p @ e, p @ g], 1)).area
C = lambda n, *a: print(n, '%.3f' % circ(*a), end='  ')
C('上臂', 'uparmL', 'loarmL', .5, ['uparmL', 'loarmL']); C('前臂', 'loarmL', 'handL', .25, ['uparmL', 'loarmL']); C('腕', 'loarmL', 'handL', .95, ['loarmL', 'handL']); C('大腿', 'thighL', 'calfL', .3, ['thighL', 'hips', 'calfL']); C('膝', 'thighL', 'calfL', 1., ['thighL', 'calfL']); C('小腿', 'calfL', 'footL', .28, ['thighL', 'calfL']); C('踝', 'calfL', 'footL', .9, ['footL', 'calfL']); C('颈', 'neck', 'head', .55, ['neck', 'head', 'chest'])
sh = y[(w[:, [IDX[f'uparm{s}'] for s in 'LR']].sum(1) > .3) & (y[:, 1] > P[IDX['uparmL'], 1] - .08)]; print('\n肩外宽 %.3f' % np.ptp(sh[:, 0])); h = y[B.groups['head']]; print('头宽 %.3f 头深 %.3f' % (np.ptp(y[B.groups['scalp']][:, 0]), np.ptp(h[:, 2]))); k = B.groups['footL']; print('脚长 %.3f' % np.ptp(y[k][:, 2]), '手长 %.3f' % np.linalg.norm(y[B.groups['handL']] - P[IDX['handL']], axis=1).max())
import json as js
m = js.load(open('/content/try/public/assets/character/model.json')) if os.path.exists('/content/try/public/assets/character/model.json') else js.load(open('/content/repo/public/assets/character/model.json')); assert m['bones'][:52] == NAMES and m['parents'] == PAR.tolist(); o = np.array(m['bindPos']); Q = B.P; d = lambda P, a, b: np.linalg.norm(P[IDX[a]] - P[IDX[b]])
for n, a, b in (('大腿', 'thighL', 'calfL'), ('小腿', 'calfL', 'footL')): print(n, '旧 %.4f 新 %.4f' % (d(o, a, b), d(Q, a, b)), end='  '); assert abs(d(o, a, b) - d(Q, a, b)) < .01
print('胯高 旧 %.4f 新 %.4f（都另加鞋底 %.3f / %.3f）' % (o[0, 1], Q[0, 1], m['sole'], B.sole), '骨头 52 根名字、父子一致'); assert abs(o[0, 1] + m['sole'] - Q[0, 1] - B.sole) < .01
_, R0_, y1 = pose(B.J0, B.G0, B.v0[:B.nb], B.w[:B.nb], {}); a = norm(pose(B.J0, B.G0, B.v0[:1], B.w[:1], {})[0][IDX['loarmL']] - pose(B.J0, B.G0, B.v0[:1], B.w[:1], {})[0][IDX['uparmL']]); print('T 字：上臂方向', a.round(3), '世界旋转全是单位阵', np.allclose(R0_, np.eye(3))); print('手长（伸直） %.3f' % (np.abs(y1[B.groups['handL']][:, 0]).max() - pose(B.J0, B.G0, B.v0[:1], B.w[:1], {})[0][IDX['handL'], 0])); print('左右对称误差 %.4f' % np.abs(B.J0[29:52] * [-1, 1, 1] - np.vstack([B.J0[6:29]])[:]).max() if NAMES[29] == 'clavR' else '')
print('权重和', B.w.sum(1).min(), B.w.sum(1).max(), '每点最多骨头', int((B.w[:B.nb] > 1e-3).sum(1).max()), {k: (np.round(p, 3).tolist(), round(w, 4)) for k, (p, u, dd, w) in B.nails().items() if k in ('indexL', 'thumbL')})
