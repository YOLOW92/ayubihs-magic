"""新火球和持续火的模拟（docs/FX.md 第 6 节）。python3 sim.py <G1|G2|A|W|S|fs|fb> <宽度格数> <输出目录> [--pre 只出预览]
火球：域宽 1、高 1.75，速度参数都按"域宽/秒"。每帧按有烟的盒子裁切，存成 <名>.npz（vol 逐帧的四通道体积、vel 速度、box、发光量）。
持续的火：域宽 .5、高 1，出 256x512 一格的循环序列图。"""
import sys, os, time, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'trial'))
os.environ.setdefault('NUMBA_NUM_THREADS', os.environ.get('THREADS', '8'))
import solver as so, bake, scipy.ndimage as nd
from sources import emit
from ball import look
from numba import njit, prange
from PIL import Image
f32 = np.float32; CAP = 80**3

@njit(parallel=True, fastmath=True, cache=True)
def cloud(T, F, S, u, v, w, H, R0, flat, vr, seed, jet, x0, y0, px, py):
    """一团连续的油气：外形由方向噪声决定（几股射流伸得远），里面浓淡不匀，边缘先点着。(px,py) 整体往哪边喷"""
    nx, ny, nz = T.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                x = (i+.5-nx/2)/H-x0; y = ((j+.5)/H-y0)/flat; z = (k+.5-nz/2)/H; r = np.sqrt(x*x+y*y+z*z)+1e-5
                if r > R0*3: continue
                a, b, c = x/r, y/r, z/r; q = so.fbm(a*2.2, b*2.2, c*2.2, seed, 2); p = so.fbm(a*7., b*7., c*7., seed+31, 2)
                R = R0*(1+jet*q+.22*p); d = r/max(R, 1e-3); n = so.fbm(x*30, y*30, z*30, seed+7, 5); m = so._cl((1.-d+n*.35)*3.5, 0., 1.)
                if m <= 0: continue
                F[i, j, k] = m*(.75+.25*n); T[i, j, k] = m*1.1; S[i, j, k] = m*.15
                g = vr*H*(.35+.65*min(d, 1.2))*max(.15, 1+jet*1.3*q+.35*p+.5*n)*m
                u[i, j, k] += g*(a+px); v[i, j, k] += g*(b*.8+py); w[i, j, k] += g*c

@njit(parallel=True, fastmath=True, cache=True)
def stir(Fo, S, N, H, a, y1):
    """贴着地皮的烟：横着搅一搅，免得最后几帧底下全是一根根直丝"""
    nx, ny, nz = S.shape; J = min(ny, int(H*y1*2.5))
    for i in prange(nx):
        for j in range(J):
            y = (j+.5)/H/y1; e = a*H*np.exp(-y*y)
            for k in range(nz):
                m = min(1., 4*S[i, j, k])*e; Fo[i, j, k, 0] += m*N[i, j, k, 0]; Fo[i, j, k, 2] += m*N[i, j, k, 2]; Fo[i, j, k, 1] += .25*m*N[i, j, k, 1]

BALL = dict(  # 起爆半径、压扁、外抛、射流、种子、离墙/离地
    G1=dict(R0=.078, flat=.62, vr=3.8, jet=.70, seed=11), G2=dict(R0=.078, flat=.70, vr=3.6, jet=.60, seed=47),
    A=dict(R0=.064, flat=1., vr=2.9, jet=.65, seed=23, y0=.42, py=0.), W=dict(R0=.080, flat=1.05, vr=3.4, jet=.60, seed=35, x0=-.22, y0=.34, px=.55, py=0.), S=dict(R0=.080, flat=.75, vr=3.8, jet=.65, seed=61))
WALL = -.27; HALF = .20   # W 的墙面在哪；S 两侧墙离中线多远（域宽）
def ball(name, N):
    o = dict(x0=0., y0=0., px=0., py=.10); o.update(BALL[name]); o.update(eval('dict('+os.environ.get('Q', '')+')')); ny = int(N*1.75)//8*8; s = so.Sim(N, ny, N, floor=name[0] in 'GS'); s.H = float(N)
    s.P.update(buoy=6.5, weight=.10, conf=.4, cool=.5, burn=3.4, heat=1.7, soot=9., expand=28., diss=.05, tdiss=.10, drag=.45, turb=1.6, tdec=.55, tf=14.); s.P.update(eval('dict('+os.environ.get('P', '')+')'))
    cloud(s.T, s.F, s.S, s.u, s.v, s.w, s.H, *(f32(o[k]) for k in ('R0', 'flat', 'vr')), int(o['seed']), *(f32(o[k]) for k in ('jet', 'x0', 'y0', 'px', 'py')))
    y = (np.arange(ny)+.5)/N; top = np.clip((y-1.15)/.6, 0, 1)**1.5; q = np.abs((np.arange(N)+.5)/N-.5); side = np.clip((q-.36)/.14, 0, 1)**1.5; nz = so.noisegrid(N, ny, N, 9./N, 5, 2, 0.)
    lo = int(N*(.5+WALL)) if name == 'W' else int(N*(.5-HALF)) if name == 'S' else 0; hi = int(N*(.5+HALF)) if name == 'S' else N
    def force(s, dt):
        if lo: s.u[:lo+1] = 0; s.S[:lo] = 0; s.T[:lo] = 0; s.F[:lo] = 0
        if hi < N: s.u[hi:] = 0; s.S[hi:] = 0; s.T[hi:] = 0; s.F[hi:] = 0
        if s.floor and s.t > .35: stir(s.Fo, s.S, nz, s.H, f32(2.6*min(1, (s.t-.35)*2)), f32(.10))
        m = np.exp(-dt*2.6*(top[None, :, None]+side[:, None, None]+side[None, None, :])*np.clip(1+.9*nz[..., 1], .1, 3.)).astype(f32); s.S *= m; s.T *= m
    s.force = force; return s

def cum(a, ax, rev): b = np.flip(a, ax) if rev else a; c = np.cumsum(b, ax, dtype=f32)-.5*b; return np.flip(c, ax) if rev else c
def crop(s, k):
    """四通道体积：密度开方、温度、天光（上面占一半、四周占一半）、烟里散射的火光。另出速度、盒子、发光量"""
    N = s.n[0]; H = s.H; s0 = s.S+.35*s.F; m = s0 > 3e-3; b = []
    for ax in range(3): q = np.where(m.any(tuple(i for i in range(3) if i != ax)))[0]; b.append((max(0, q.min()-3) if len(q) else 0, min(s.n[ax], q.max()+4) if len(q) else 8))
    if s.floor: b[1] = (0, b[1][1])
    sl = tuple(slice(*q) for q in b); L = np.array([q[1]-q[0] for q in b], float); z = min(1.25, (CAP/L.prod())**(1/3.)); D = np.maximum(8, (L*z/4).astype(int)*4); z = D/L
    sg = [max(0, .35/v) if v < 1 else 0 for v in z]; f = lambda a: nd.zoom(nd.gaussian_filter(a, sg), z, order=1, grid_mode=True, mode='nearest')[:D[0], :D[1], :D[2]]
    a = s0[sl]; od = a*(k/H); e = lambda c: np.exp(-.45*c)*.55+np.exp(-.10*c)*.45
    vis = .5*e(cum(od, 1, True)); 
    for ax in (0, 2):
        for r in (False, True): vis = vis+.125*e(cum(od, ax, r))
    pl = bake.planck(s.T[sl]); E0 = pl*(1-np.exp(-od)); out = E0*np.minimum(1, 1.6*vis**2); tot = float(out.sum()); yy = (np.arange(L[1])+.5+b[1][0])/H; gy = float((out.sum((0, 2))*yy).sum()/max(tot, 1e-9)); km = float((out*pl).sum()/max(tot, 1e-9))
    S = f(a); e0 = f(a*pl)/(S+1e-5); K = 1/(1/2200-np.log(np.maximum(e0, 1e-6))/bake.C2); h = L/D; ev = e0*(1-np.exp(-S*(k/H)*h.mean())); g = nd.gaussian_filter(ev, 1.6)*.55+nd.gaussian_filter(ev, 4.5)*.6
    q = np.stack([np.sqrt(np.clip(S/1.4, 0, 1)), np.clip((K-600)/1700/1.35, 0, 1), f(vis), np.sqrt(np.clip(g*2, 0, 1))], -1)
    v = np.stack([nd.zoom(nd.gaussian_filter(s.U[sl+(i,)], .4*L/24), 24/L, order=1, grid_mode=True, mode='nearest')[:24, :24, :24] for i in range(3)]+[np.zeros((24, 24, 24), f32)], -1)/H
    return (q*255+.5).astype(np.uint8), (np.sign(v)*np.sqrt(np.clip(np.abs(v)/8, 0, 1))*127+127.5).astype(np.uint8), [round(float(b[i][j]-(N/2 if i != 1 else 0))/H, 5) for j in (0, 1) for i in range(3)], (tot/H**3, gy, 1/(1/2200-np.log(max(km, 1e-6))/bake.C2))

def view(s, k, ax='z'):
    """预览用的侧面图"""
    a = [s.S, s.T, s.F]; U = s.U
    if ax == 'x': a = [np.ascontiguousarray(np.swapaxes(q, 0, 2)) for q in a]; U = np.ascontiguousarray(np.swapaxes(U, 0, 2))
    return bake.render(*a, U, k=k*s.n[1]/s.H, flame=.25, ms=(1., .35, .10), size=384)
def sheet(ims, path, cols=7, px=(220, 385)):
    r = [np.asarray(Image.fromarray(look(f)).resize(px, Image.LANCZOS)) for f in ims]
    while len(r) % cols: r.append(np.zeros_like(r[0]))
    Image.fromarray(np.concatenate([np.concatenate(r[i:i+cols], 1) for i in range(0, len(r), cols)], 0)).save(path, quality=88)

def flame(name, N):
    """持续的火：地上一摊油气，一团团脱落。宽 .5 高 1；fb 是两米以上的大火，根部更宽、翻滚更碎、烟更黑"""
    big = name == 'fb'; W = N//2//8*8; s = so.Sim(W, N, W); s.P.update(buoy=3.4, weight=0., conf=.5, cool=1.25, tdiss=.7, burn=3.6 if big else 4.2, heat=1.55, soot=2.6 if big else 1.1, expand=4.5, ign=.1, diss=.55 if big else .9, turb=1.7 if big else 1.4, tf=11. if big else 8., tdec=0., drag=.08); s.P.update(eval('dict('+os.environ.get('P', '')+')'))
    g = np.random.default_rng(13 if big else 31); b = []
    for _ in range(12 if big else 6): a = g.uniform(0, 6.283); q = (.125 if big else .085)*g.random()**.5; b.append((np.cos(a)*q, np.sin(a)*q, g.uniform(.030, .055)))
    y = (np.arange(N)+.5)/N; ks = np.clip((y-.62)/.38, 0, 1)**1.5; q = np.abs((np.arange(W)+.5)/W-.5); sd = np.clip((q-.33)/.17, 0, 1)**1.4
    def src(s, dt):
        for i, (x, z, r) in enumerate(b): emit(s.T, s.F, s.S, s.u, s.v, s.w, s.U, float(N), x, .012, z, r, .022, r, s.t+i*3.1, dt, 26, .62, .95, .05, 71+i*9, 24., 2.4, -x*2.2, .32, -z*2.2, 10., -.05)
        m = np.exp(-dt*7*(ks[None, :, None]+sd[:, None, None]+sd[None, None, :])).astype(f32); s.S *= m; s.T *= m; s.F *= m
    s.src = src; return s, dict(k=150. if big else 95., flame=.9, ms=(1., .5, .2))

if __name__ == '__main__':
    name, N, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]; pre = '--pre' in sys.argv; tag = os.environ.get('TAG', name); os.makedirs(out, exist_ok=True); t0 = time.time()
    if name in BALL:
        s = ball(name, N); n = int(os.environ.get('N', '14' if pre else '32')); x = np.arange(n)/(n-1); times = float(os.environ.get('T1', '3.0'))*(.30*x+.70*x**2.3)+.02; K = float(os.environ.get('K', '420')); A = []; B = []; V = []; U = []; bx = []; gl = []
        for i, t in enumerate(times):
            s.to(t); so.centre(s.u, s.v, s.w, s.U)
            if pre or i % 3 == 0: A.append(view(s, K))
            if pre: B.append(view(s, K, 'x'))
            if not pre: v, u, b, g = crop(s, K); V.append(v); U.append(u); bx.append(b); gl.append(g)
            print(tag, i, f't={t:.2f} {time.time()-t0:.0f}s v={s.vmax()/N:.2f} S={s.S.max():.2f} T={s.T.max():.2f} E={A[-1][..., 7].max():.2f}', V[-1].shape if V else '', gl[-1] if gl else '', flush=True)
        sheet(A, f'{out}/{tag}_z.jpg')
        if pre: sheet(B, f'{out}/{tag}_x.jpg')
        else: np.savez(f'{out}/{tag}.npz', times=times, box=np.array(bx), glow=np.array(gl), vel=np.stack(U), **{f'v{i}': v for i, v in enumerate(V)})
    else:
        s, bk = flame(name, N); n = 14 if pre else 64; T = 2.0 if name == 'fs' else 2.6; B = n//4; F = []; ts = 1.4+np.arange(n+B)*(T/n)
        for i, t in enumerate(ts):
            s.to(t, 2.4); so.centre(s.u, s.v, s.w, s.U); f = bake.render(s.S, s.T, s.F, s.U, size=512, **bk); f[..., 8:10] *= T/n; F.append(np.stack([np.asarray(Image.fromarray(f[..., c].astype(f32), 'F').resize((256, 512), Image.BOX)) for c in range(10)], -1))
            if i % 6 == 0: print(tag, i, f't={t:.2f} {time.time()-t0:.0f}s v={s.vmax()/N:.2f} S={s.S.max():.2f} E={f[..., 7].max():.2f} a={f[..., 6].max():.2f}', flush=True)
        F = np.stack(F); w = (np.arange(B)/B)[:, None, None, None]; w = w*w*(3-2*w); a, b = F[n:n+B].copy(), F[:B].copy(); al = a[..., 6:7]*(1-w)+b[..., 6:7]*w; c = (a*a[..., 6:7]*(1-w)+b*b[..., 6:7]*w)/(al+1e-5); c = np.where(al > .004, c, a*(1-w)+b*w); c[..., 6:7] = al; c[..., 7:8] = a[..., 7:8]*(1-w)+b[..., 7:8]*w; F = np.concatenate([c, F[B:n]])
        sheet(F[::max(1, n//14)], f'{out}/{tag}.jpg', px=(220, 440)); np.savez(f'{out}/{tag}.npz', F=F.astype(np.float16), times=(ts[:n]-ts[0]).astype(f32), aspect=.5, loop=True)
    print(tag, 'done', f'{time.time()-t0:.0f}s', flush=True)
