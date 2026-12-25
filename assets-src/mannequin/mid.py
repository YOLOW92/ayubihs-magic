"""中级（9 到 26 米）重做：整个人并成一个外壳一起减。原来是每件衣服各减各的，减到两千面时袖子会塌进大衣里、里层会戳出外层（r12 r10 整条袖子不见，只剩一截手臂）。
整着看用 rec['mid']（一个外壳，被大衣盖住的腿不留）；散开以后每件用自己的外壳，所以分开存两份，画面那边整体和各件本来就是两套区间。
build.py 造完自动调用；单独给已造好的 rec_*.pkl 换：mid.py r01 r12 …  [--show]"""
import sys, pickle, numpy as np
from parts import *
W = '/content/mqb/work/'
def shade(q, src):
    """遮蔽抄近级外表面朝向相近的那些点，偏向亮的（外层）"""
    d, i = KD(src['v']).query(q['v'], k=24); O = src['z'][:, 1][i]; w = ((src['n'][i] * q['n'][:, None]).sum(2) > .35) * np.exp(-d / .02) + 1e-6; w = w * np.where(O > np.median(O, axis=1)[:, None] - .02, 1, .15); q['z'][:, 1] = (O * w).sum(1) / w.sum(1); return q
def one(m):
    """hull2 每个三角形各带三个顶点；同一点、同一区的贴图坐标统一成一份，顶点少三分之二"""
    if not len(m['t']): return m
    _, i, r = np.unique(np.c_[np.round(m['v'] / 1e-5), m['z'][:, 0]].astype(np.int64), axis=0, return_index=True, return_inverse=True); r = r.ravel(); return uvfix(dict(t=r[m['t']], **{a: m[a][i] for a in ('v', 'n', 'uv', 'z')}))
def mid(rec, total=2150, split_=1750):
    from build import hull2, area
    P = rec['parts']; ks = [k for k in sorted(P) if 0 < k < 7]; rest = [P[k][1] for k in P if k not in ks]; keep = sum(len(m['t']) for m in rest); A = cat([P[k][0] for k in ks])
    # 领带、手机屏这种窄条，几个大三角形凑不出边：从外壳里拿出来，单独减了贴回去，抬高 5 毫米
    z = A['z'][A['t'][:, 0], 0]; thin = [q for q in (sub(A, z == c) for c in (10, 11)) if len(q['t']) and area(q['v'], q['t']) < .08]; pick = np.isin(z, [q['z'][0, 0] for q in thin]); lay = []
    for q in thin: f = q['n'][q['t']].mean(1); g = np.cross(q['v'][q['t'][:, 1]] - q['v'][q['t'][:, 0]], q['v'][q['t'][:, 2]] - q['v'][q['t'][:, 0]]); q = sub(q, ((f * g).sum(1) > 0) & (q['z'][q['t'], 1].max(1) > .3)); q = simp(q, 70); lay.append(dict(q, v=q['v'] + q['n'] * .005))
    m, _ = hull2(sub(A, ~pick) if len(thin) else A, total - keep - sum(len(q['t']) for q in lay), h=.0075, off=.009); rec['mid'] = cat([one(shade(m, A))] + lay + rest); w = {k: area(P[k][0]['v'], P[k][0]['t']) ** .8 for k in ks}
    for k in ks: P[k][1] = one(shade(hull2(P[k][0], int(split_ * w[k] / sum(w.values())), h=.0075, off=.009)[0], P[k][0]))
    print('中级重做：整体', len(rec['mid']['t']), '面，散件', {k: len(P[k][1]['t']) for k in ks}); return rec
if __name__ == '__main__':
    from build import show
    for i in [x for x in sys.argv[1:] if x[0] != '-']:
        f = W + f'rec_{i}.pkl'
        if '--weld' in sys.argv: rec = pickle.load(open(f, 'rb')); rec['mid'] = one(rec['mid']); rec['parts'] = {k: [v[0], one(v[1]) if 0 < k < 7 else v[1], v[2]] for k, v in rec['parts'].items()}; pickle.dump(rec, open(f, 'wb')); print(i, len(rec['mid']['v'])); continue
        rec = mid(pickle.load(open(f, 'rb'))); pickle.dump(rec, open(f, 'wb'))
        if '--show' in sys.argv:
            from palettes import BASE; from recipes import BY; pl = BASE[BY[i]['outfit']] + int(i[1:]) % 10; show(dict(rec, clear=rec.get('clear', {}), parts={1: [rec['mid']] * 3}), 'recl_' + i, lod=1, pal=pl, cams=[(20, .93, 3.5), (200, .93, 3.5)], ss_=1)
            show(rec, 'recx_' + i, lod=1, pal=pl, explode=.4, cams=[(20, .93, 4.), (200, .93, 4.)], ss_=1)
