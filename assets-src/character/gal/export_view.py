"""看导出的模型对不对（不用浏览器）：按 gal.json/gal.bin 和贴图原样读回来，简单打光画几格。平视正交，机位在胸口。
export_view.py [姿势 rest|stand|stride|reach|squat] [全身 0 / 上身 1 / 脚 2]  → out/view_<姿势><n>.jpg"""
import sys, os, json
ROOT = '/content/galexp/'; os.environ['GALW'] = ROOT + 'body/'
import numpy as np
from lib import *
from numba import njit
from PIL import Image
O = ROOT + 'out/'; ps = (sys.argv[1:] or ['rest'])[0]; zo = int((sys.argv[2:] or [0])[0]); j = json.load(open(O + 'gal.json')); b = open(O + 'gal.bin', 'rb').read(); DT = dict(f4=('<f4', 1), i2=('<i2', 32767), u1=('u1', 255), u2=('<u2', 65535), u4=('<u4', 1), i1=('i1', 127))
def at(m, k): d = j['meshes'][m]['attr'][k]; t, s = DT[d['type']]; a = np.frombuffer(b, t, d['n'], d['off']).reshape(-1, d['size']); return a / s if d['norm'] else a
tex = lambda n: np.asarray(Image.open(O + j['tex'][n]).convert('RGBA' if n in ('hair', 'skin') else 'RGB'), np.float32) / 255
rng = np.array(j['bindPos']); nB = len(rng); B = Body(); A = np.repeat(np.eye(3)[None], len(j['bones']), 0); piv = np.zeros((len(j['bones']), 3)); piv[:nB] = rng; new = piv.copy()
if ps == 'anim':      # 真动作的骨头矩阵：export_view.py anim <机位> <帧号> [名字]
    q = json.load(open(ROOT + 'anim/anim.json')); k = int(sys.argv[3]); M = np.memmap(ROOT + 'anim/anim.bin', '<f4', 'r').reshape(-1, q['n'])[k][:len(j['bones']) * 16].reshape(-1, 4, 4).astype(float).transpose(0, 2, 1); A = M[:, :3, :3]; piv[:] = 0; new = M[:, :3, 3]; print(q['names'][k]); tilt = A[0][1, 1]; assert tilt > .55, '人弯过头或倒立了：裙子只看数字（export_check.py），不出图'; ps = f'anim{k}_'
elif ps != 'rest':
    R0 = B.pose(rest(), sole=False)[1]; P, R, _ = B.pose(POSES[ps](), sole=False); D = R @ R0.transpose(0, 2, 1); A[:nB] = D; new[:nB] = P; I = {n: i for i, n in enumerate(j['bones'])}; mv = lambda b_, p: P[I[b_]] + D[I[b_]] @ (p - rng[I[b_]])
    for n, k in (('hood', 'head'), ('yoke', 'chest')): i = I[n]; piv[i] = j[n + 'Pivot']; A[i] = D[I[k]]; new[i] = mv(k, piv[i])
    for s, sd in enumerate('LR'):
        for c in range(9):
            for r in range(6):
                i = I[f'sk{sd}{c}_{r}']; p = np.array(j['skirt']['nodes'][s][c][r]); piv[i] = p; f = (0, .3, .55)[r] if r < 3 else 0; side = 'L' if p[0] > 0 else 'R'; a = 'hips' if r < 3 else ('head', 'neck', 'chest')[r - 3]; new[i] = mv(a, p) * (1 - f) + mv('thigh' + side, p) * f; A[i] = D[I[a]]
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def tuck(x, n, soft):
    """和 look_gal.ts 鞋料里那句一样：安全裤被裙子罩住的上半截往里收"""
    y = x[:, 1]; q = x - n * (.009 * ss(.77, .84, y))[:, None]; q[:, [0, 2]] *= (1 - .40 * ss(.80, .93, y))[:, None]; q[:, 1] = np.minimum(y, .94); return np.where(soft[:, None], q, x)
S = []
for m in j['meshes']:
    x, n = at(m, 'position').astype(float), at(m, 'normal')[:, :3].astype(float); x = tuck(x, n, at(m, 'aux')[:, 1] < .1) if m == 'gear' else x; i, w = at(m, 'skinIndex').astype(int), at(m, 'skinWeight'); X = sum(w[:, k, None] * (np.einsum('nij,nj->ni', A[i[:, k]], x - piv[i[:, k]]) + new[i[:, k]]) for k in range(4)); N = sum(w[:, k, None] * np.einsum('nij,nj->ni', A[i[:, k]], n) for k in range(4)); S.append((m, X, norm(N), at(m, 'index').reshape(-1, 3).astype(int)))
@njit(cache=True)
def zr(s, d, t, bz, bi, bw, k, uv, al):
    H, W_ = bz.shape
    for i in range(len(t)):
        a, b, c = s[t[i, 0]], s[t[i, 1]], s[t[i, 2]]; den = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(den) < 1e-9: continue
        for y in range(max(0, int(min(a[1], b[1], c[1]))), min(H, int(max(a[1], b[1], c[1])) + 2)):
            for x in range(max(0, int(min(a[0], b[0], c[0]))), min(W_, int(max(a[0], b[0], c[0])) + 2)):
                v = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / den; w = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / den; u = 1 - v - w
                if u < 0 or v < 0 or w < 0: continue
                z = u * d[t[i, 0]] + v * d[t[i, 1]] + w * d[t[i, 2]]
                if z <= bz[y, x]: continue
                if al.shape[0] > 1:
                    p = u * uv[t[i, 0]] + v * uv[t[i, 1]] + w * uv[t[i, 2]]
                    if al[min(al.shape[0] - 1, max(0, int(p[1] * al.shape[0]))), min(al.shape[1] - 1, max(0, int(p[0] * al.shape[1])))] < .5: continue
                bz[y, x] = z; bi[y, x, 0] = k; bi[y, x, 1] = i; bw[y, x, 0] = u; bw[y, x, 1] = v; bw[y, x, 2] = w
smp = lambda im, u: im[np.clip((u[:, 1] * im.shape[0]).astype(int), 0, im.shape[0] - 1), np.clip((u[:, 0] * im.shape[1]).astype(int), 0, im.shape[1] - 1)]
T = {k: tex(k) for k in j['tex'] if j['tex'][k]}; H, W_ = 1500, 760; cy, hgt = ((.86, 1.86), (1.32, .72), (.22, .60), (1.50, .30))[zo]; out = []; lin_ = lambda c: c ** 2.2
for yaw in (0, 35, 90, 180):
    a = np.radians(yaw) + (np.arctan2(*(A[0] @ np.array([0, 0, 1.]))[[0, 2]]) if ps[:4] == 'anim' else 0); rt, fw = np.array([np.cos(a), 0, -np.sin(a)]), np.array([np.sin(a), 0, np.cos(a)]); k = H / hgt; ctr = S[0][1].mean(0) * [1, 0, 1]; yo = 0 if ps[:4] != 'anim' else S[2][1][:, 1].min() * 0; bz = np.full((H, W_), -9.); bi = -np.ones((H, W_, 2), np.int64); bw = np.zeros((H, W_, 3)); img = np.ones((H, W_, 3)) * .16; L = norm(rt * -.5 + fw * .8 + [0, .7, 0])
    for q, (m, X, N, t) in enumerate(S):
        if m == 'hair': # 覆盖率：先按三角中心丢掉全透明的
            u = at(m, 'uv')[t].mean(1); t = t[smp(T['hair'], u)[:, 3] > .25]; S[q] = (m, X, N, t)
        al = T['skin'][..., 3] if m == 'skin' else np.zeros((1, 1), np.float32); uv_ = at(m, 'uv').astype(float) if m != 'gear' else np.zeros((1, 2))
        zr(np.stack([(X - ctr) @ rt * k + W_ / 2, H / 2 - (X[:, 1] - cy) * k], 1), (X - ctr) @ fw, t, bz, bi, bw, q, uv_, np.ascontiguousarray(al))
    for q, (m, X, N, t) in enumerate(S):
        p = bi[..., 0] == q
        if not p.any(): continue
        t_ = t[bi[p][:, 1]]; w = bw[p][:, :, None]; mix = lambda v: (v[t_] * w).sum(1); n = norm(mix(N)); ao = 1.
        if m == 'gear': c = mix(at(m, 'color')); ao = c[:, 3:]; c = c[:, :3]; ru = mix(at(m, 'aux'))[:, :1] * 2
        elif m == 'hair': u = mix(at(m, 'uv')); h = smp(T['hair'], u); ax = mix(at(m, 'aux')); c = np.array([.86, .47, .53]) * (.75 + .3 * ax[:, 1:2]) * (.35 + 1.1 * h[:, :1]); ao = ax[:, :1]; ru = .5
        else:
            u = mix(at(m, 'uv')); c = lin_(smp(T['c' if m == 'coat' else 'skin'], u)[:, :3]); tn = smp(T['n' if m == 'coat' else 'skin_n'], u); nx = tn[:, :2] * 2 - 1; nz = np.sqrt(np.maximum(1 - (nx ** 2).sum(1, keepdims=True), 0)); tg = mix(at(m, 'tangent')); 
            if ps == 'rest': g = norm(tg[:, :3] - n * (n * tg[:, :3]).sum(1, keepdims=True)); bt = np.cross(n, g) * np.sign(tg[:, 3:]); n = norm(g * nx[:, :1] + bt * nx[:, 1:] + n * nz)
            ao = smp(T['orm'], u)[:, :1] if m == 'coat' else mix(at(m, 'aux'))[:, :1]; ru = smp(T['orm'], u)[:, 1:2] if m == 'coat' else .5
        back = (n @ fw) < 0
        if m in ('coat', 'hair'): n = np.where(back[:, None], -n, n)
        hv = norm(L + fw); img[p] = np.clip(c * ((np.clip(n @ L, 0, 1) * 1.5)[:, None] + (.45 + .25 * n[:, 1:2]) * ao) + (np.clip(n @ hv, 0, 1)[:, None] ** (2 / np.maximum(ru, .1) ** 3)) * .25 * (1 - ru), 0, 1)
    out.append(img ** (1 / 2.2))
Image.fromarray(np.uint8(np.hstack(out) * 255)).save(O + f'view_{ps}{zo}.jpg', quality=88); print(f'view_{ps}{zo}.jpg')
