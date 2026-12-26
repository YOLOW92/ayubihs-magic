import numpy as np, sys
from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components as cc
d = np.load(sys.argv[1] + 'sel.npz'); v, f, fm = d['v'], d['f'], d['fm']; print([k for k in d.files]); _, wd = np.unique(v.round(6), axis=0, return_inverse=True); wd = wd.ravel()
for i, n in enumerate(d['mats']):
    g = f[fm == i]
    if not len(g): continue
    c = cc(coo_matrix((np.ones(2 * len(g)), (np.r_[wd[g[:, 0]], wd[g[:, 0]]], np.r_[wd[g[:, 1]], wd[g[:, 2]]])), shape=(wd.max() + 1,) * 2), directed=False)[1][wd[g[:, 0]]]; u = np.unique(c); print('==', n, len(g), '块', len(u))
    for q in u[:28]: x = v[g[c == q]].reshape(-1, 3); print('   ', len(x) // 3, x.min(0).round(4), x.max(0).round(4))
g = f[fm == list(d['mats']).index('Head')]; x = v[np.unique(g)]
for h in np.arange(1.09, 1.25, .01): q = x[np.abs(x[:, 1] - h) < .004]; print('%.2f' % h, len(q), q.min(0).round(3), q.max(0).round(3)) if len(q) else None
