"""各特效的模拟配置。用法：python3 effects.py <名字> <高度格数> <输出目录> [帧数=64]
产物：<名字>.npz（逐帧浮点图）和 <名字>.jpg（预览）"""
import sys, os, time, json, numpy as np
os.environ.setdefault('NUMBA_NUM_THREADS', os.environ.get('THREADS', '12'))
import solver as so, bake
from sources import blobs, emit, swirl
f32 = np.float32

def rb(seed, n, spread, r0, r1, y0, flat=1.):
    g = np.random.default_rng(seed); o = []
    for _ in range(n):
        d = g.normal(size=3); d /= np.linalg.norm(d); q = spread*g.random()**.4; o.append([d[0]*q, y0+abs(d[1])*q*flat, d[2]*q, g.uniform(r0, r1)])
    return np.array(o, f32)

# ---- 配置：aspect=(宽,高)按域高 1；times=每帧时刻；k=光学厚度；alb 只用于预览 ----
def pw(T, a, p, n): x = np.arange(n)/(n-1); return T*(a*x+(1-a)*x**p)  # 开头密、后面疏
def fireball(H, n, seed, wide):
    s = so.Sim(H, H, H); s.P.update(buoy=2.0, weight=.12, conf=.6, cool=.5, burn=9., heat=1.9, soot=9., expand=22., diss=.10, tdiss=.10, drag=.6, turb=.9, tdec=.9, tf=7.)
    b = rb(seed, 15, .066, .022, .044, .05, .8) if not wide else rb(seed, 20, .095, .018, .040, .03, .45)
    blobs(s.T, s.F, s.S, s.u, s.v, s.w, H, b, 2.4, seed, .42, .9); return s, pw(3.5, .42, 2.3, n)+.02, dict(k=130., flame=.2, ms=(1., .45, .18)), dict(alb=(.10, .09, .085)), 0
def dust(H, n, seed, kind):
    s = so.Sim(H, H, H); s.P.update(buoy=.0, weight=.16, conf=.5, cool=0, expand=0., diss=.16, drag=.5, turb=.55, tf=6., burn=0.); g = np.random.default_rng(seed)
    b = rb(seed, 14, .07, .03, .06, .05, 1.)
    def src(s, dt):
        t = s.t
        if t > .55: return
        k = np.exp(-t*4.)
        for i, (x, y, z, r) in enumerate(b):
            d = np.array([x, .0, z])/(.05); up = 1.9 if kind == 'up' else .95; side = .55 if kind == 'up' else .95
            emit(s.T, s.F, s.S, s.u, s.v, s.w, s.U, float(H), x*.8, .02+y*.3, z*.8, r*1.15, r*1.1, r*1.15, t, dt, 26*k, 0., 0., 1.4, seed+i*7, 26., 3., d[0]*side*k, up*k*(.5+g.random()*.9), d[2]*side*k, 30., .15)
    s.src = src; return s, pw(4.6, .40, 2.3, n)+.03, dict(k=46., ms=(1., .6, .35)), dict(alb=(.36, .32, .285)), 0
def thin(s, dt, y0, rate):
    """越往上散得越快：柱顶撕成碎絮融进空气，不会撞到模拟域顶上摊成一块平板"""
    if not hasattr(s, 'ks'): y = (np.arange(s.n[1])+.5)/s.H; s.ks = np.clip((y-y0)/(1-y0), 0, 1)**1.5; s.nz = [so.noisegrid(*s.n, 9./s.H, q, 2, 0.)[..., 0] for q in (5, 19)]
    c, d = np.cos(s.t*1.7), np.sin(s.t*1.7); m = np.exp(-dt*rate*s.ks[None, :, None]*np.clip(1+.9*(s.nz[0]*c+s.nz[1]*d), .1, 3.)).astype(f32); s.S *= m; s.T *= m**.6; s.F *= m
def surge(H, n, seed):
    # 重力流：一堵重尘墙塌下来贴地涌开，朝观众和两侧。域更扁更宽
    s = so.Sim(int(H*1.75)//2*2, H, int(H*1.75)//2*2); s.P.update(buoy=0., weight=1.1, conf=.6, cool=0, expand=0., diss=.13, drag=.45, turb=1.1, tdec=.35, tf=5., burn=0.); b = rb(seed, 24, .20, .05, .10, .08, .6)
    def src(s, dt):
        t = s.t
        if t > 1.0: return
        k = np.exp(-t*2.4)
        for i, (x, y, z, r) in enumerate(b): emit(s.T, s.F, s.S, s.u, s.v, s.w, s.U, float(H), x, .03+y*.55, z, r*1.3, r, r*1.3, t, dt, 14*k, 0., 0., 1.3, seed+i*7, 20., 3., x*6.*k, .9*k, z*6.*k, 18., .1)
    s.src = src; return s, pw(3.9, .5, 2., n)+.05, dict(k=30., ms=(1., .6, .35)), dict(alb=(.36, .32, .285)), 0
def column(H, n, seed):
    s = so.Sim(H//2, H, H//2); s.P.update(buoy=5.5, weight=.0, conf=.5, cool=.1, tdiss=.10, expand=0., diss=.30, turb=.22, tf=12., drag=.0, burn=0.)
    def src(s, dt): emit(s.T, s.F, s.S, s.u, s.v, s.w, s.U, float(H), 0., .02, 0., .036, .035, .036, s.t, dt, 22, .42, 0., 1.9, seed, 40., 1.6, 0., 1.25, 0., 18., -.05); thin(s, dt, .45, 5.)
    s.src = src; B = 24; return s, 4.5+np.arange(n+B)*(2.0/n), dict(k=80., ms=(1., .5, .2)), dict(alb=(.10, .095, .09)), B
def fire(H, n, seed):
    s = so.Sim(int(H*.75)//2*2, H, int(H*.75)//2*2); s.P.update(buoy=3.6, weight=.0, conf=.6, cool=1.9, tdiss=.9, burn=4.2, heat=1.5, soot=.28, expand=3.2, ign=.1, diss=1.0, turb=1.3, tf=9., drag=.1)
    b = rb(seed, 7, .13, .035, .06, .0, .0)
    def src(s, dt):
        for i, (x, y, z, r) in enumerate(b): emit(s.T, s.F, s.S, s.u, s.v, s.w, s.U, float(H), x, .015, z, r, .025, r, s.t+i*3.1, dt, 24, .5, .85, .05, seed+i*9, 22., 2.2, 0., .35, 0., 10., .0)
    s.src = src; B = 24; return s, 1.6+np.arange(n+B)*(2.0/n), dict(k=30., flame=1.6, ms=(1., .6, .3)), dict(alb=(.2, .19, .18), expo=9.), B
def firenado(H, n, seed):
    s = so.Sim(H//2, H, H//2); s.P.update(buoy=1.0, conf=.5, cool=.75, tdiss=.25, burn=3.0, heat=1.5, soot=.6, expand=1.6, ign=.08, diss=.45, turb=2.4, tf=10., drag=.05, weight=0.)
    def src(s, dt):
        for i in range(5):
            a = i*1.2566+s.t*5.; r = .085; emit(s.T, s.F, s.S, s.u, s.v, s.w, s.U, float(H), r*np.cos(a), .02, r*np.sin(a), .055, .03, .055, s.t, dt, 16, .6, 1., .25, seed+i*9, 20., 2., 0., .5, 0., 6., .0)
        thin(s, dt, .42, 6.)
    def force(s, dt): swirl(s.Fo, s.U, float(H), 1.35, .055, 1.0, 1.05, 1.35, .045, s.t, 7.)
    s.src = src; s.force = force; B = 24; return s, 2.4+np.arange(n+B)*(2.2/n), dict(k=70., flame=.9, ms=(1., .75, .5)), dict(alb=(.2, .19, .18), expo=9.), B
TV = json.loads(os.environ.get('TV', '{}'))
def tornado(H, n, seed):
    """风龙卷：转速按"每帧转不到 0.4 弧度"定，再快运动矢量就跟不上、看着反而不转。源头跟着转又断断续续，自然拉出一道道斜着往上爬的螺旋"""
    o = dict(W=.70, RC=.05, turb=1.2, conf=.3, vup=.42, vin=.6, rate=4., k=42., diss=.25, rs=1., em=1.7, flare=2.8, out=.8, y0=.44, th=13.); o.update(TV)
    s = so.Sim(int(H*.56)//2*2, H, int(H*.56)//2*2); s.P.update(buoy=0., conf=o['conf'], cool=0., burn=0., expand=0., diss=o['diss'], turb=o['turb'], tf=13., drag=.0, weight=.02); W, RC = o['W'], o['RC']
    def src(s, dt):
        for i, (r, a0, b) in enumerate(((.050, 0., 1.), (.050, 2.6, .9), (.075, 4.1, .8), (.10, 1.2, .5), (.10, 4.4, .5))):
            r *= o['rs']; q = r/RC; a = a0+s.t*W*2*q/(1+q*q)/r; g = np.clip(.5+.8*np.sin(s.t*(3.1+i*.57)+i*1.9), .0, 1.)
            emit(s.T, s.F, s.S, s.u, s.v, s.w, s.U, float(H), r*np.cos(a), .02, r*np.sin(a), .022, .03, .022, s.t, dt, 18, 0., 0., o['em']*b*g, seed+i*9, 30., 1.4, 0., .25, 0., 5., .05)
        thin(s, dt, o['y0'], o['th'])
    def force(s, dt): swirl(s.Fo, s.U, float(H), W, RC, o['vin'], o['vup'], 1.35, .035, s.t*.7, o['rate'], o['flare'], o['out'])
    s.src = src; s.force = force; B = 24; return s, 3.2+np.arange(n+B)*(2.3/n), dict(k=o['k'], ms=(1., .6, .35)), dict(alb=(.3, .28, .27), expo=9.), B
def steam(H, n, seed):
    s = so.Sim(H, H, H); s.P.update(buoy=.75, weight=0., conf=.25, cool=.5, tdiss=.6, expand=0., diss=.55, turb=.7, tf=5., drag=.35, burn=0.); b = rb(seed, 9, .13, .04, .07, .0, .0)
    def src(s, dt):
        k = np.clip(1.4-s.t*.9, 0, 1)
        if k <= 0: return
        for i, (x, y, z, r) in enumerate(b): emit(s.T, s.F, s.S, s.u, s.v, s.w, s.U, float(H), x, .02, z, r, .03, r, s.t+i*2.3, dt, 12*k, .55, 0., .9, seed+i*9, 18., 1.2, x*1.2, .3, z*1.2, 8., .1)
    s.src = src; return s, pw(4.5, .7, 2., n)+.08, dict(k=26., ms=(1., .8, .6)), dict(alb=(.6, .6, .6)), 0
FX = dict(fireA=lambda H, n: fireball(H, n, 11, False), fireB=lambda H, n: fireball(H, n, 29, True), dustUpA=lambda H, n: dust(H, n, 5, 'up'), dustUpB=lambda H, n: dust(H, n, 41, 'side'), surge=lambda H, n: surge(H, n, 3),
          column=lambda H, n: column(H, n, 8), fire=lambda H, n: fire(H, n, 13), firenado=lambda H, n: firenado(H, n, 21), tornado=lambda H, n: tornado(H, n, 33), steam=lambda H, n: steam(H, n, 17))

if __name__ == '__main__':
    name, H, out, n = sys.argv[1], int(sys.argv[2]), sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 64
    os.makedirs(out, exist_ok=True); t0 = time.time(); s, times, bk, pv, B = FX[name](H, n); fr = []; tp = []; dts = np.diff(np.append(times, 2*times[-1]-times[-2]))
    for i, t in enumerate(times):
        s.to(t, 2.2 if name == 'fire' else 3.2); so.centre(s.u, s.v, s.w, s.U); f = bake.render(s.S, s.T, s.F, s.U, size=256, **bk); f[..., 8:10] *= dts[i]; fr.append(f)
        if name == 'surge': f = bake.render(*(bake.above(a) for a in (s.S, s.T, s.F)), bake.above(s.U)[..., [0, 2, 1]]*np.array([1, -1, 1], f32), size=256, **{**bk, 'k': bk['k']*s.n[2]/s.H}); f[..., 8:10] *= dts[i]; tp.append(f)
        if i % 8 == 0: print(name, i, f't={t:.2f} {time.time()-t0:.0f}s vmax={s.vmax()/H:.2f} S={s.S.max():.2f} T={s.T.max():.2f} a={f[...,6].max():.2f} E={f[...,7].max():.3f}', flush=True)
    F = np.stack(fr)
    if B:  # 首尾交叉融合成循环：前 B 帧从"第 n+i 帧"过渡到"第 i 帧"
        w = (np.arange(B)/B)[:, None, None, None]; w = w*w*(3-2*w); a, b = F[n:n+B].copy(), F[:B].copy(); al = a[..., 6:7]*(1-w)+b[..., 6:7]*w; c = (a*a[..., 6:7]*(1-w)+b*b[..., 6:7]*w)/(al+1e-5)
        c = np.where(al > .004, c, a*(1-w)+b*w); c[..., 6:7] = al; c[..., 7:8] = a[..., 7:8]*(1-w)+b[..., 7:8]*w; F = np.concatenate([c, F[B:n]])
    np.savez(f'{out}/{name}.npz', F=F.astype(np.float16), times=(times[:n]-times[0]).astype(f32), aspect=s.n[0]/s.n[1], loop=B > 0)
    if tp: Q = np.stack(tp); np.savez(f'{out}/{name}Top.npz', F=Q.astype(np.float16), times=(times[:n]-times[0]).astype(f32), aspect=1., loop=False); bake.sheet(Q[::max(1, n//32)], f'{out}/{name}Top.jpg', **pv)
    bake.sheet(F[::max(1, n//32)], f'{out}/{name}.jpg', **pv); print(name, 'done', f'{time.time()-t0:.0f}s', flush=True)
