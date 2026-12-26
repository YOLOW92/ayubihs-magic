import numpy as np, os, sys
W = '/content/gal/work_low/'; d = np.load(sys.argv[1] + 'sel.npz'); v, f, fm = d['v'], d['f'], d['fm']; H = v[np.unique(f[fm == 0])]
bd = np.load(W + 'body.npz', allow_pickle=True); nb = int(bd['nb']); bw = bd['w'][:nb]; I = {str(n): i for i, n in enumerate(bd['names'])}; sk = np.load(W + 'w_skin_ref_low.npz'); R, S = sk['v_rest'], sk['v']
def prof(x, hs, lab, xm=.12):
    print(lab)
    for h in hs:
        q = x[(np.abs(x[:, 1] - h) < .005) & (np.abs(x[:, 0]) < xm)]
        if len(q): c = q[np.abs(q[:, 0]) < .012]; print('  %.3f 宽 %.3f z %.3f..%.3f 中线 %.3f..%.3f' % (h, np.ptp(q[:, 0]), q[:, 2].min(), q[:, 2].max(), c[:, 2].min() if len(c) else 0, c[:, 2].max() if len(c) else 0))
prof(H, np.arange(1.09, 1.37, .01), '她的头')
nm = bw[:, I['neck']] + bw[:, I['head']] + bw[:, I['chest']] > .5
prof(R[nm], np.arange(1.38, 1.74, .01), '我们 立裁'); print('关节 J0?', {k: bd['J0'][I[k]].round(3) for k in ('chest', 'neck', 'head', 'uparmL')}); print([k for k in bd.files])
prof(S[nm], np.arange(1.36, 1.74, .01), '我们 站姿')
for k in ('w_rt_shirt', 'w_rt_knot', 'w_rt_strap', 'w_dhead', 'w_dneck'):
    z = np.load(W + k + '.npz'); x = z['v_rest']; print(k, x.min(0).round(3), x.max(0).round(3)); 
x = np.load(W + 'w_rt_shirt.npz')['v_rest']; q = x[(x[:, 1] > 1.36) & (np.abs(x[:, 0]) < .14)]; a = np.degrees(np.arctan2(q[:, 0], q[:, 2] - .0))
for t in range(-180, 181, 30): m = np.abs(a - t) < 9; print('领口方位', t, '最高', q[m][:, 1].max().round(3), '该处', q[m][q[m][:, 1].argmax()].round(3)) if m.any() else None
prof(q, np.arange(1.38, 1.52, .01), '衬衫')
gn = list(d['gn'])
