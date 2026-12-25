"""火球配方对比试验（docs/FX.md 第 4 节的数据来源，不进正式流水线）。
python3 ball.py <配方 old|new|street|wall> <高度格数> <输出目录> <单帧像素> [到几秒] [--vol]
产物：<名>_<格数>.npz（F 同 bake.render 的十个通道，times）、预览 jpg；--vol 另存 96 格体积（T、S 各 8 位）"""
import sys, os, time, numpy as np
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault('NUMBA_NUM_THREADS', os.environ.get('THREADS', '16'))
import solver as so, bake
from sources import blobs
from numba import njit, prange
from PIL import Image
f32 = np.float32

@njit(parallel=True, fastmath=True, cache=True)
def cloud(T, F, S, u, v, w, H, R0, flat, vr, seed, jet):
    """一团连续的油气，不是一堆圆球：外形由方向噪声决定（几股射流伸得远），里面浓淡不匀，边缘先点着"""
    nx, ny, nz = T.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                x = (i+.5-nx/2)/H; y = (j+.5)/H/flat; z = (k+.5-nz/2)/H; r = np.sqrt(x*x+y*y+z*z)+1e-5
                if r > R0*3: continue
                a, b, c = x/r, y/r, z/r; q = so.fbm(a*2.2, b*2.2, c*2.2, seed, 2); p = so.fbm(a*7., b*7., c*7., seed+31, 2)
                R = R0*(1+jet*q+.22*p); d = r/max(R, 1e-3); n = so.fbm(x*30, y*30, z*30, seed+7, 5)
                m = so._cl((1.-d+n*.35)*3.5, 0., 1.)
                if m <= 0: continue
                F[i, j, k] = m*(.75+.25*n); T[i, j, k] = m*so._cl(1.25-.9*d*0, .5, 1.1); S[i, j, k] = m*.15
                g = vr*H*(.35+.65*min(d, 1.2))*max(.15, 1+jet*1.3*q+.35*p+.5*n)*m
                u[i, j, k] += g*a; v[i, j, k] += g*(b*.8+.10); w[i, j, k] += g*c

def recipe(name, H):
    if name == 'old':
        s = so.Sim(H, H, H); s.P.update(buoy=2.0, weight=.12, conf=.6, cool=.5, burn=9., heat=1.9, soot=9., expand=22., diss=.10, tdiss=.10, drag=.6, turb=.9, tdec=.9, tf=7.)
        g = np.random.default_rng(11); o = []
        for _ in range(15):
            d = g.normal(size=3); d /= np.linalg.norm(d); q = .066*g.random()**.4; o.append([d[0]*q, .05+abs(d[1])*q*.8, d[2]*q, g.uniform(.022, .044)])
        blobs(s.T, s.F, s.S, s.u, s.v, s.w, H, np.array(o, f32), 2.4, 11, .42, .9); return s, dict(k=130., flame=.2, ms=(1., .45, .18))
    s = so.Sim(H, H, H); s.P.update(buoy=2.6, weight=.10, conf=.9, cool=1.1, burn=6.5, heat=1.7, soot=13., expand=20., diss=.06, tdiss=.25, drag=.45, turb=2.2, tdec=.7, tf=14.)
    s.P.update(eval('dict('+os.environ.get('P', '')+')')); q = dict(R0=.062, flat=.7, vr=2.9, jet=.55); q.update(eval('dict('+os.environ.get('Q', '')+')'))
    cloud(s.T, s.F, s.S, s.u, s.v, s.w, float(H), f32(q['R0']), f32(q['flat']), f32(q['vr']), int(os.environ.get('SEED', '11')), f32(q['jet']))
    if name in ('street', 'wall'): # 街道：两侧楼墙把它挤成一条；贴墙：一侧实心
        half = .16
        def f(s, dt):
            i0 = int(H*(.5-half)); i1 = int(H*(.5+half)); s.u[:i0+1] = 0
            if name == 'street': s.u[i1:] = 0
        s.force = f
    return s, dict(k=float(os.environ.get('K', '420')), flame=float(os.environ.get('FL', '.25')), ms=(1., .35, .10))

def shrink(a, n):
    import scipy.ndimage as nd
    z = n/a.shape[0]; return nd.zoom(nd.gaussian_filter(a, .35/z) if z < 1 else a, z, order=1)[:n, :n, :n]
def volume(s, k, n):
    """四个通道：密度（开方）、温度、头顶天光透过率、火在烟里的散射光（发光量糊开再开方）"""
    import scipy.ndimage as nd
    # 温度不能直接平均：薄薄一层亮火会被旁边的冷烟抹掉。先按发光量平均，再反推成温度
    s0 = s.S+.35*s.F; S = shrink(s0, n); e0 = shrink(s0*bake.planck(s.T), n)/(S+1e-5); K = 1/(1/2200-np.log(np.maximum(e0, 1e-6))/bake.C2); T = (K-600)/1700; od = S*(k/n); c = np.flip(np.cumsum(np.flip(od, 1), 1), 1)-.5*od; up = np.exp(-.45*c)*.5+np.exp(-.12*c)*.5; E = e0*(1-np.exp(-od)); g = nd.gaussian_filter(E, n*.02)*.6+nd.gaussian_filter(E, n*.06)*.6
    q = np.stack([np.sqrt(np.clip(S/1.4, 0, 1)), np.clip(T/1.35, 0, 1), up, np.sqrt(np.clip(g*2, 0, 1))], -1); return (q*255+.5).astype(np.uint8).transpose(2, 1, 0, 3)
def crop(s, k, n):
    """按有烟的盒子裁切再存：头几帧只占域的几个百分点，不裁等于白扔分辨率。返回 (体积, 盒子 [x0,y0,z0,x1,y1,z1] 占域的比例)"""
    import scipy.ndimage as nd
    N = s.S.shape[0]; s0 = s.S+.35*s.F; m = s0 > 2e-3; b = []
    for ax in range(3): q = np.where(m.any(tuple(i for i in range(3) if i != ax)))[0]; b.append((max(0, q.min()-3), min(N, q.max()+4)))
    sl = tuple(slice(*q) for q in b); L = [q[1]-q[0] for q in b]; z = [n/l for l in L]; sg = [max(0, .35/v) if v < 1 else 0 for v in z]; f = lambda a: nd.zoom(nd.gaussian_filter(a[sl], sg), z, order=1)[:n, :n, :n]
    od = s0*(k/N); c = np.flip(np.cumsum(np.flip(od, 1), 1), 1)-.5*od; up = f(np.exp(-.45*c)*.5+np.exp(-.12*c)*.5); S = f(s0); e0 = f(s0*bake.planck(s.T))/(S+1e-5); K = 1/(1/2200-np.log(np.maximum(e0, 1e-6))/bake.C2)
    E = e0*(1-np.exp(-S*(k/n))); g = nd.gaussian_filter(E, n*.03)*.6+nd.gaussian_filter(E, n*.09)*.6; q = np.stack([np.sqrt(np.clip(S/1.4, 0, 1)), np.clip((K-600)/1700/1.35, 0, 1), up, np.sqrt(np.clip(g*2, 0, 1))], -1)
    return (q*255+.5).astype(np.uint8).transpose(2, 1, 0, 3), [round(float(v)/N, 5) for v in (b[0][0], b[1][0], b[2][0], b[0][1], b[1][1], b[2][1])]
def velocity(s):
    u = np.stack([shrink(s.U[..., i], 32) for i in range(3)]+[np.zeros((32, 32, 32), f32)], -1)/s.H; return (np.clip(u/8, -1, 1)*127+128).astype(np.uint8).transpose(2, 1, 0, 3)
def agx(v):
    M = np.array([[.842479, .0784336, .0792237], [.0423282, .8784686, .0791661], [.0423757, .0784336, .879143]]); v = np.maximum(v, 1e-10)@M.T; v = np.clip((np.log2(v)+12.47393)/(4.026069+12.47393), 0, 1); x2 = v*v; x4 = x2*x2
    v = 15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232; l = (v@[.2126, .7152, .0722])[..., None]; v = np.maximum(v, 0)**np.array([1.22, 1.2, 1.17]); l = (v@[.2126, .7152, .0722])[..., None]; v = l+(v-l)*1.32
    I = np.array([[1.196879, -.0980209, -.0990297], [-.0528969, 1.1519031, -.0989612], [-.0529716, -.0980435, 1.1510737]]); return np.clip(np.maximum(v@I.T, 0)**2.2, 0, 1)
def bb(K): K = np.asarray(K); return np.stack([np.ones_like(K), np.clip(.033+(K-1000)*.000215, .02, .85), np.clip((K-1900)/1900, 0, 1)**1.5*.5], -1)  # 和 sprites.ts 的 chroma 同一条
def look(f, em=16., ex=.9, bg=(.10, .11, .14)):
    R, L, U, D, Bk, Fr, a, E = [f[..., i:i+1] for i in range(8)]; sky = np.array([.55, .75, 1.1]); sun = np.array([1.5, .8, .4])
    c = (U*sky*1.0+(R+L+Bk+Fr)*sky*.22+D*.08+L*sun*.6)*.055; le = np.log(np.maximum(E[..., 0], 1e-6)); K = 1/(1/2200-le/23206.); x = c*a+bb(K)*E*em+(1-np.clip(a, 0, 1))*np.array(bg)
    x = agx(x*ex*np.array([1.07, 1., .9])); return (np.where(x < .0031308, x*12.92, 1.055*np.maximum(x, 1e-5)**(1/2.4)-.055)*255).clip(0, 255).astype(np.uint8)
def sheet(fr, path, cols=6, px=320, **k):
    ims = [np.asarray(Image.fromarray(look(f, **k)).resize((px, px), Image.LANCZOS)) for f in fr]
    while len(ims) % cols: ims.append(np.zeros_like(ims[0]))
    Image.fromarray(np.concatenate([np.concatenate(ims[i:i+cols], 1) for i in range(0, len(ims), cols)], 0)).save(path, quality=88)
if __name__ == '__main__':
    name, H, out, px = sys.argv[1], int(sys.argv[2]), sys.argv[3], int(sys.argv[4]); T1 = float(sys.argv[5]) if len(sys.argv) > 5 and sys.argv[5][0] != '-' else 2.4; tag = os.environ.get('TAG', name)+f'_{H}'
    os.makedirs(out, exist_ok=True); t0 = time.time(); s, bk = recipe(name, H); n = int(os.environ.get('N', '18')); x = np.arange(n)/(n-1); times = T1*(.35*x+.65*x**2.2)+.02; fr = []; vol = []; vel = []; crops = []; boxes = []; VN = int(os.environ.get('VN', '96')); ts = tb = 0.
    for i, t in enumerate(times):
        a = time.time(); s.to(t); so.centre(s.u, s.v, s.w, s.U); b = time.time(); fr.append(bake.render(s.S, s.T, s.F, s.U, size=px, **bk)); c = time.time(); ts += b-a; tb += c-b
        if '--vol' in sys.argv: vol.append(volume(s, bk['k'], VN)); vel.append(velocity(s)); cv, cb = crop(s, bk['k'], 80); crops.append(cv); boxes.append(cb)
        if i % 4 == 0: print(tag, i, f't={t:.2f} 模拟 {ts:.0f}s 烘 {tb:.0f}s v={s.vmax()/H:.2f} S={s.S.max():.2f} T={s.T.max():.2f} a={fr[-1][...,6].max():.2f} E={fr[-1][...,7].max():.2f}', flush=True)
    F = np.stack(fr); np.savez(f'{out}/{tag}.npz', F=F.astype(np.float16), times=times); sheet(F, f'{out}/{tag}.jpg'); print(tag, f'done 模拟 {ts:.0f}s 烘 {tb:.0f}s')
    if vol: # 体积直接写成网页能搬的裸数据：[帧][z][y][x][4]，速度 [帧][z][y][x][4]（格宽/秒 除以 8 存 8 位）
        np.stack(vol).tofile(f'{out}/{tag}_v{VN}.bin'); np.stack(vel).tofile(f'{out}/{tag}_u32.bin'); np.stack(crops).tofile(f'{out}/{tag}_v80.bin'); import json; json.dump(dict(boxes=boxes, n=VN, frames=n, times=[round(float(t), 4) for t in times]), open(f'{out}/{tag}_vol.json', 'w'))
