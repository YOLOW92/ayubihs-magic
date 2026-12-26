"""穿模检查：真动作全套每一帧，用导出的网格量哪件从哪件里戳出来、最深多少、在哪一帧。先跑 export.sh 和 export_anim.sh。
做法：从里层的点往身体里打一条短射线，要是先碰到外层布的正面，说明这个点已经在布外面，碰到的距离就是戳出来多深。
export_check.py [每几帧量一次]"""
import sys, os, json
ROOT = '/content/galexp/'
import numpy as np
from concurrent.futures import ProcessPoolExecutor
from trimesh import Trimesh
from trimesh.ray.ray_pyembree import RayMeshIntersector
z = np.load(ROOT + 'mesh.npz'); PT = json.loads(str(z['parts'])); an = json.load(open(ROOT + 'anim/anim.json')); MM = np.memmap(ROOT + 'anim/anim.bin', '<f4', 'r').reshape(-1, an['n']); ST = int((sys.argv[1:] or [4])[0])
D = {m: dict(x=z[m + '_x'].astype(float), n=z[m + '_n'].astype(float), t=z[m + '_tri'].astype(int), w=z[m + '_w']) for m in ('coat', 'gear', 'skin', 'hair')}; nb = D['coat']['w'].shape[1]
for d in D.values(): i = np.argsort(-d['w'], 1)[:, :4]; d['i'] = i; w = np.take_along_axis(d['w'], i, 1); d['ww'] = w / w.sum(1, keepdims=True); d.pop('w')
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def tuck(x, n, sit):
    """和 look_gal.ts 的 tuck() 一样：安全裤被裙子罩住的上半截往里收。sit 左右大腿抬起几成"""
    y = x[:, 1]; c = np.where(x[:, 0] > 0, .085, -.085); k = .74 * ss(.71, .80, y) * (1 - ss(.92, .97, y)) * np.where(x[:, 0] > 0, sit[0], sit[1]) * ss(.01, .06, np.abs(x[:, 0])); s = 1 - .40 * ss(.80, .93, y); s = s + (1.24 - s) * ss(.97, 1.08, y); e = .016 * ss(.70, .745, y); X_ = (x[:, 0] - n[:, 0] * e) * s
    return np.stack([X_ - (X_ - c) * k, np.minimum(y - n[:, 1] * e, .94 + .045 * ss(-.02, .08, x[:, 2])), (x[:, 2] - n[:, 2] * e) * s * (1 - k)], 1)
def thin(x, hem):
    """faceMaterial 里那句：安全裤里面的那截腿收到最里头"""
    c = np.where(x[:, 0] > 0, .085, -.085); k = .82 * ss(hem, hem + .035, x[:, 1]) * (np.abs(x[:, 0]) < .19) * (x[:, 1] < 1); return np.stack([x[:, 0] - (x[:, 0] - c) * k, x[:, 1], x[:, 2] * (1 - k)], 1)
g_ = D['gear']; SO = slice(PT['shorts'][1], PT['shorts'][1] + PT['shorts'][2]); REST = z['gear_x'].astype(float); D['skin']['x'] = thin(D['skin']['x'], REST[SO][:, 1].min()); SIT = an.get('sit') or [[0, 0]] * len(MM)
def rng(p): m, o, n = PT[p]; return m, np.arange(o, o + n)
def tris(ps):
    m = PT[ps[0]][0]; k = np.zeros(len(D[m]['x']), bool); [k.__setitem__(rng(p)[1], True) for p in ps]; return m, D[m]['t'][k[D[m]['t']].all(1)]
SH = ['shirt', 'cuffL', 'cuffR']; X = lambda p: (REST if PT[p][0] == 'gear' else D[PT[p][0]]['x'])[rng(p)[1]]
hem = np.percentile(X('skirt')[:, 1], 2); hip = X('shorts')[:, 1].min(); waist = np.percentile(X('shirt')[:, 1], 2); col = X('shirt')[:, 1].max()
def pick(p, f): m, i = rng(p); return m, i[f(D[m]['x'][i])]
def hands(): m, t = tris(['legs']); x = D[m]['x'][t]; return m, t[(np.abs(x[:, :, 0]) > .2).all(1) & (x[:, :, 1] < z['P0'][9, 1] + .02).all(1) & (x[:, :, 1] > .6).all(1)]
NECK = 'neck' if 'neck' in PT else 'face'      # 现在的头自带脖子
# 名字: (里层的点, 外层的面, 射线：in 往法线反方向 / out 沿法线往外（里外反过来：外层件陷进里层）, 多深以内算)
C = {
    '大腿顶出裙子': (pick('legs', lambda x: (x[:, 1] > hem + .015) & (np.abs(x[:, 0]) < .2) & (x[:, 1] < 1)), tris(['skirt']), 'in', .05),
    '安全裤顶出裙子': (pick('shorts', lambda x: x[:, 1] > hem + .01), tris(['skirt']), 'in', .05),
    '裙腰顶出衬衫': (pick('skirt', lambda x: x[:, 1] > waist + .015), tris(['shirt']), 'in', .04),
    '手臂顶出袖子': (pick('legs', lambda x: (np.abs(x[:, 0]) > .13) & (x[:, 1] > X('cuffL')[:, 1].min() + .012)), tris(SH), 'in', .03),
    '脖子顶出领子': (pick(NECK, lambda x: x[:, 1] < col - .012), tris(['shirt']), 'in', .03),
    '腿顶出袜口': (pick('legs', lambda x: x[:, 1] < X('sockL')[:, 1].max() - .004), tris(['sockL', 'sockR']), 'in', .02),
    '袜子顶出鞋': (pick('sockL', lambda x: x[:, 1] < .055), tris(['shoe', 'strap']), 'in', .02),
    '领带陷进衬衫': (pick('tie', lambda x: x[:, 1] < 9), tris(['shirt']), 'out', .05),
    '头发陷进衬衫': (('hair', np.arange(len(D['hair']['x']))), tris(SH), 'out', .05),
    '头发陷进脸和脖子': (('hair', np.where(D['hair']['x'][:, 1] < z['P0'][5, 1] + .02)[0]), tris([NECK] + ['face'] * (NECK != 'face')), 'out', .05),
    '头发陷进手臂': (('hair', np.arange(len(D['hair']['x']))), tris(['legs']), 'out', .05),
    '裙子陷进手': (pick('skirt', lambda x: x[:, 1] < 9), hands(), 'out', .06),
}
def frame(k):
    g_['x'] = REST.copy(); g_['x'][SO] = tuck(REST[SO], g_['n'][SO], (0, 0) if k < 0 else SIT[k])
    M = (np.tile(np.eye(4), (nb, 1, 1)).reshape(-1) if k < 0 else MM[k][:nb * 16]).reshape(-1, 4, 4).astype(float).transpose(0, 2, 1); P = {}
    for m, d in D.items(): A = np.einsum('nk,nkij->nij', d['ww'], M[d['i']]); P[m] = (np.einsum('nij,nj->ni', A[:, :3, :3], d['x']) + A[:, :3, 3], np.einsum('nij,nj->ni', A[:, :3, :3], d['n']))
    o = {}
    for c, ((m, i), (m2, t), mode, dep) in C.items():
        x, n = P[m][0][i], P[m][1][i]; n = n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9); r = -n if mode == 'in' else n; Y = P[m2][0]; T = Trimesh(Y, t, process=False); R = RayMeshIntersector(T); tid = R.intersects_first(x + r * 1e-5, r); h = tid >= 0; v = Y[t[tid[h]]]; fn = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0]); fn /= np.linalg.norm(fn, axis=1, keepdims=True) + 1e-15; hn = P[m2][1][t[tid[h]]].mean(1); fn *= np.sign((fn * hn).sum(1, keepdims=True)) + 1e-9
        a = (fn * r[h]).sum(1); ds = ((v[:, 0] - x[h]) * fn).sum(1) / np.where(np.abs(a) < 1e-6, 1e-6, a); ok = (ds < dep) & ((a < -.2) if mode == 'in' else (a > .2)); pen = (ds * np.abs(a))[ok]; o[c] = (float(pen.max()) if ok.any() else 0., int((pen > .002).sum()), len(i))
    return k, o
if __name__ == '__main__':
    ks = range(0, len(MM), ST)
    with ProcessPoolExecutor(6) as ex: R = list(ex.map(frame, ks, chunksize=8))
    print('量了', len(R), '帧'); act = lambda k: an['names'][k].split(' ')[0]
    _, r0 = frame(-1)
    for c in C:
        d = np.array([o[c][0] for _, o in R]); q = np.array([o[c][1] for _, o in R]); b = np.argsort(-d)[:1]; by = {}
        for (k, o) in R: by[act(k)] = max(by.get(act(k), (0, 0)), (o[c][0], k))
        w = sorted(by.items(), key=lambda t: -t[1][0])[:4]; print('%-9s 静止 %.1f（%d 点）｜动起来最深 %.1f 厘米；超过 2 毫米的帧 %.0f%%，平均每帧 %.1f 个点（共 %d）｜%s' % (c, r0[c][0] * 100, r0[c][1], d.max() * 100, 100 * (q > 0).mean(), q.mean(), R[0][1][c][2], '，'.join(f'{a} {v * 100:.1f}（帧 {k}）' for a, (v, k) in w)))
