"""烟火流体求解器：MAC 交错网格、MacCormack 平流、涡量补偿、燃烧膨胀、DCT/DST 直接解压力（每步精确无散）。
坐标 [x,y,z]，y 向上，z 朝观众。长度以格为单位，时间以秒为单位。"""
import os, numpy as np, scipy.fft as sf, scipy.ndimage as nd
from numba import njit, prange, set_parallel_chunksize
W = int(os.environ.get('THREADS', '12')); set_parallel_chunksize(2)  # 机器上还有别人的活，小块动态分配，免得等最慢的线程

@njit(inline='always')
def _cl(a, lo, hi): return lo if a < lo else (hi if a > hi else a)

@njit(inline='always')
def tri3(U, x, y, z):
    nx, ny, nz, _ = U.shape
    x = _cl(x, 0., nx - 1.001); y = _cl(y, 0., ny - 1.001); z = _cl(z, 0., nz - 1.001)
    i = int(x); j = int(y); k = int(z); a = np.float32(x - i); b = np.float32(y - j); c = np.float32(z - k); o = np.float32(1)
    a1 = o-a; b1 = o-b; c1 = o-c; w0 = a1*b1*c1; w1 = a1*b1*c; w2 = a1*b*c1; w3 = a1*b*c; w4 = a*b1*c1; w5 = a*b1*c; w6 = a*b*c1; w7 = a*b*c
    r0 = U[i, j, k, 0]*w0+U[i, j, k+1, 0]*w1+U[i, j+1, k, 0]*w2+U[i, j+1, k+1, 0]*w3+U[i+1, j, k, 0]*w4+U[i+1, j, k+1, 0]*w5+U[i+1, j+1, k, 0]*w6+U[i+1, j+1, k+1, 0]*w7
    r1 = U[i, j, k, 1]*w0+U[i, j, k+1, 1]*w1+U[i, j+1, k, 1]*w2+U[i, j+1, k+1, 1]*w3+U[i+1, j, k, 1]*w4+U[i+1, j, k+1, 1]*w5+U[i+1, j+1, k, 1]*w6+U[i+1, j+1, k+1, 1]*w7
    r2 = U[i, j, k, 2]*w0+U[i, j, k+1, 2]*w1+U[i, j+1, k, 2]*w2+U[i, j+1, k+1, 2]*w3+U[i+1, j, k, 2]*w4+U[i+1, j, k+1, 2]*w5+U[i+1, j+1, k, 2]*w6+U[i+1, j+1, k+1, 2]*w7
    return r0, r1, r2

@njit(inline='always')
def tri1(S, x, y, z):
    nx, ny, nz = S.shape
    x = _cl(x, 0., nx - 1.001); y = _cl(y, 0., ny - 1.001); z = _cl(z, 0., nz - 1.001)
    i = int(x); j = int(y); k = int(z); a = np.float32(x - i); b = np.float32(y - j); c = np.float32(z - k)
    A = S[i, j, k]; A += (S[i, j, k+1] - A) * c; B = S[i, j+1, k]; B += (S[i, j+1, k+1] - B) * c
    C = S[i+1, j, k]; C += (S[i+1, j, k+1] - C) * c; D = S[i+1, j+1, k]; D += (S[i+1, j+1, k+1] - D) * c
    A += (B - A) * b; C += (D - C) * b
    return A + (C - A) * a

@njit(inline='always')
def mm1(S, x, y, z):
    nx, ny, nz = S.shape
    i = int(_cl(x, 0., nx - 1.001)); j = int(_cl(y, 0., ny - 1.001)); k = int(_cl(z, 0., nz - 1.001)); lo = S[i, j, k]; hi = lo
    for a in range(2):
        for b in range(2):
            for c in range(2):
                v = S[i+a, j+b, k+c]
                if v < lo: lo = v
                if v > hi: hi = v
    return lo, hi

@njit(inline='always')
def trace(U, x, y, z, dt):
    # 中点法回溯，返回出发点
    a, b, c = tri3(U, x, y, z); a, b, c = tri3(U, x - .5*dt*a, y - .5*dt*b, z - .5*dt*c)
    return x - dt*a, y - dt*b, z - dt*c

@njit(parallel=True, fastmath=True, cache=True)
def advect(S, U, dt, ox, oy, oz, mask, A, B):
    """速度分量平流。(ox,oy,oz) 是采样点相对格心的偏移；mask（8 格一块）里用 MacCormack，外面用一阶。结果写进 B"""
    nx, ny, nz = S.shape; mx, my, mz = mask.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                if mask[min(np.int64(i) >> 3, mx-1), min(j >> 3, my-1), min(k >> 3, mz-1)]: x, y, z = trace(U, i + ox, j + oy, k + oz, dt)
                else: a, b, c = tri3(U, i + ox, j + oy, k + oz); x = i+ox-dt*a; y = j+oy-dt*b; z = k+oz-dt*c
                A[i, j, k] = tri1(S, x - ox, y - oy, z - oz)
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                if not mask[min(np.int64(i) >> 3, mx-1), min(j >> 3, my-1), min(k >> 3, mz-1)]: B[i, j, k] = A[i, j, k]; continue
                x, y, z = trace(U, i + ox, j + oy, k + oz, dt); lo, hi = mm1(S, x - ox, y - oy, z - oz); x, y, z = trace(U, i + ox, j + oy, k + oz, -dt)
                B[i, j, k] = _cl(A[i, j, k] + np.float32(.5) * (S[i, j, k] - tri1(A, x - ox, y - oy, z - oz)), lo, hi)

@njit(parallel=True, fastmath=True, cache=True)
def advect3(T, F, S, U, dt, mask, Ta, Fa, Sa, Tb, Fb, Sb):
    """三个标量共用一条回溯线；没烟的块直接置零"""
    nx, ny, nz = T.shape; h = np.float32(.5)
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                if not mask[np.int64(i) >> 3, j >> 3, k >> 3]: Ta[i, j, k] = 0.; Fa[i, j, k] = 0.; Sa[i, j, k] = 0.; continue
                x, y, z = trace(U, float(i), float(j), float(k), dt); Ta[i, j, k] = tri1(T, x, y, z); Fa[i, j, k] = tri1(F, x, y, z); Sa[i, j, k] = tri1(S, x, y, z)
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                if not mask[np.int64(i) >> 3, j >> 3, k >> 3]: Tb[i, j, k] = 0.; Fb[i, j, k] = 0.; Sb[i, j, k] = 0.; continue
                if Ta[i, j, k]+Fa[i, j, k]+Sa[i, j, k] < 1e-5: Tb[i, j, k] = 0.; Fb[i, j, k] = 0.; Sb[i, j, k] = 0.; continue
                x, y, z = trace(U, float(i), float(j), float(k), dt); p, q, r = trace(U, float(i), float(j), float(k), -dt)
                lo, hi = mm1(T, x, y, z); Tb[i, j, k] = _cl(Ta[i, j, k]+h*(T[i, j, k]-tri1(Ta, p, q, r)), lo, hi)
                lo, hi = mm1(F, x, y, z); Fb[i, j, k] = _cl(Fa[i, j, k]+h*(F[i, j, k]-tri1(Fa, p, q, r)), lo, hi)
                lo, hi = mm1(S, x, y, z); Sb[i, j, k] = _cl(Sa[i, j, k]+h*(S[i, j, k]-tri1(Sa, p, q, r)), lo, hi)

@njit(parallel=True, fastmath=True, cache=True)
def occupancy(T, F, S, m):
    nx, ny, nz = T.shape
    for a_ in prange(m.shape[0]):
        a = np.int64(a_)
        for b in range(m.shape[1]):
            for c in range(m.shape[2]):
                q = False
                for i in range(a*8, min(a*8+8, nx)):
                    for j in range(b*8, min(b*8+8, ny)):
                        for k in range(c*8, min(c*8+8, nz)):
                            if T[i, j, k]+F[i, j, k]+S[i, j, k] > 2e-3: q = True
                m[a, b, c] = q

@njit(parallel=True, fastmath=True, cache=True)
def centre(u, v, w, U):
    nx, ny, nz, _ = U.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                U[i, j, k, 0] = .5*(u[i, j, k] + u[i+1, j, k]); U[i, j, k, 1] = .5*(v[i, j, k] + v[i, j+1, k]); U[i, j, k, 2] = .5*(w[i, j, k] + w[i, j, k+1])

@njit(parallel=True, fastmath=True, cache=True)
def vorticity(U, G, M):
    nx, ny, nz, _ = U.shape
    for i in prange(nx):
        i0 = max(i-1, 0); i1 = min(i+1, nx-1)
        for j in range(ny):
            j0 = max(j-1, 0); j1 = min(j+1, ny-1)
            for k in range(nz):
                k0 = max(k-1, 0); k1 = min(k+1, nz-1)
                a = .5*((U[i, j1, k, 2]-U[i, j0, k, 2]) - (U[i, j, k1, 1]-U[i, j, k0, 1])); b = .5*((U[i, j, k1, 0]-U[i, j, k0, 0]) - (U[i1, j, k, 2]-U[i0, j, k, 2]))
                c = .5*((U[i1, j, k, 1]-U[i0, j, k, 1]) - (U[i, j1, k, 0]-U[i, j0, k, 0]))
                G[i, j, k, 0] = a; G[i, j, k, 1] = b; G[i, j, k, 2] = c; M[i, j, k] = np.sqrt(a*a+b*b+c*c)

@njit(parallel=True, fastmath=True, cache=True)
def wmask(T, F, S, M):
    for i in prange(T.shape[0]):
        for j in range(T.shape[1]):
            for k in range(T.shape[2]): M[i, j, k] = min(np.float32(1), 4*(T[i, j, k]+F[i, j, k]+S[i, j, k]))

@njit(parallel=True, fastmath=True, cache=True)
def confine(F, G, M, mask, eps):
    nx, ny, nz, _ = F.shape
    for i in prange(1, nx-1):
        for j in range(1, ny-1):
            for k in range(1, nz-1):
                a = M[i+1, j, k]-M[i-1, j, k]; b = M[i, j+1, k]-M[i, j-1, k]; c = M[i, j, k+1]-M[i, j, k-1]
                l = eps * min(mask[i, j, k], 1.) / (np.sqrt(a*a+b*b+c*c) + 1e-4); a *= l; b *= l; c *= l
                F[i, j, k, 0] += b*G[i, j, k, 2]-c*G[i, j, k, 1]; F[i, j, k, 1] += c*G[i, j, k, 0]-a*G[i, j, k, 2]; F[i, j, k, 2] += a*G[i, j, k, 1]-b*G[i, j, k, 0]

@njit(parallel=True, fastmath=True, cache=True)
def body(Fo, T, S, buoy, weight, N1, N2, a, b):
    """浮力、重量、噪声搅动。顺手把上一步的力清零"""
    nx, ny, nz = T.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                t = T[i, j, k]; s = S[i, j, k]; m = min(np.float32(1), 3*s+2*t); Fo[i, j, k, 0] = 0; Fo[i, j, k, 1] = buoy*t-weight*s; Fo[i, j, k, 2] = 0
                if m > 1e-3 and N1.shape[0] > 1:
                    for c in range(3): Fo[i, j, k, c] += m*(N1[i, j, k, c]*a+N2[i, j, k, c]*b)

@njit(parallel=True, fastmath=True, cache=True)
def finish(T, F, S, kx, ky, kz):
    nx, ny, nz = T.shape
    for i in prange(nx):
        for j in range(ny):
            q = kx[i]*ky[j]
            for k in range(nz): g = q*kz[k]; T[i, j, k] *= g; F[i, j, k] *= g; S[i, j, k] *= g

@njit(parallel=True, fastmath=True, cache=True)
def calm(u, v, w, kx, ky, kz, dt):
    """开放边界附近把速度压下来，不然涡从边界倒吸会越吸越快"""
    nx, ny, nz = kx.shape[0], ky.shape[0], kz.shape[0]
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                g = kx[i]*ky[j]*kz[k]
                if g < .999: g = 1/(1+14*dt*(1-g)); u[i, j, k] *= g; v[i, j, k] *= g; w[i, j, k] *= g

@njit(parallel=True, cache=True)
def copy(a, b):
    for i in prange(a.shape[0]): a[i] = b[i]

@njit(parallel=True, fastmath=True, cache=True)
def absmax(a):
    m = np.zeros(a.shape[0], np.float32)
    for i in prange(a.shape[0]):
        q = np.float32(0)
        for j in range(a.shape[1]):
            for k in range(a.shape[2]): q = max(q, abs(a[i, j, k]))
        m[i] = q
    return m.max()

@njit(parallel=True, fastmath=True, cache=True)
def push(u, v, w, F, dt):
    nx, ny, nz, _ = F.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                if i: u[i, j, k] += .5*dt*(F[i, j, k, 0]+F[i-1, j, k, 0])
                if j: v[i, j, k] += .5*dt*(F[i, j, k, 1]+F[i, j-1, k, 1])
                if k: w[i, j, k] += .5*dt*(F[i, j, k, 2]+F[i, j, k-1, 2])

@njit(parallel=True, fastmath=True, cache=True)
def diverge(u, v, w, D, R):
    nx, ny, nz = R.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz): R[i, j, k] = u[i+1, j, k]-u[i, j, k]+v[i, j+1, k]-v[i, j, k]+w[i, j, k+1]-w[i, j, k]-D[i, j, k]

@njit(parallel=True, fastmath=True, cache=True)
def grad(u, v, w, P, floor):
    nx, ny, nz = P.shape
    for i in prange(nx+1):
        for j in range(ny):
            for k in range(nz):
                a = P[i, j, k] if i < nx else -P[nx-1, j, k]; b = P[i-1, j, k] if i else -P[0, j, k]; u[i, j, k] -= a-b
    for i in prange(nx):
        for j in range(ny+1):
            for k in range(nz):
                if j == 0 and floor: v[i, j, k] = 0.; continue
                a = P[i, j, k] if j < ny else -P[i, ny-1, k]; b = P[i, j-1, k] if j else -P[i, 0, k]; v[i, j, k] -= a-b
        for j in range(ny):
            for k in range(nz+1):
                a = P[i, j, k] if k < nz else -P[i, j, nz-1]; b = P[i, j, k-1] if k else -P[i, j, 0]; w[i, j, k] -= a-b

@njit(parallel=True, fastmath=True, cache=True)
def _spec(R, lx, ly, lz):
    nx, ny, nz = R.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz): R[i, j, k] /= lx[i]+ly[j]+lz[k]

def hashn(i, j, k, s): pass
@njit(inline='always')
def _h(i, j, k, s):
    n = (i*73856093) ^ (j*19349663) ^ (k*83492791) ^ (s*2654435761); n = (n ^ (n >> 13)) * 1274126177; n &= 0xffffffff; n = ((n ^ (n >> 16)) * 668265263) & 0xffffffff
    return (n >> 8) / 8388608. - 1.
@njit(cache=True)
def vnoise(x, y, z, s):
    i = int(np.floor(x)); j = int(np.floor(y)); k = int(np.floor(z)); a = x-i; b = y-j; c = z-k; a = a*a*a*(a*(a*6-15)+10); b = b*b*b*(b*(b*6-15)+10); c = c*c*c*(c*(c*6-15)+10); r = 0.
    for p in range(2):
        for q in range(2):
            for t in range(2): r += _h(i+p, j+q, k+t, s) * (a if p else 1-a) * (b if q else 1-b) * (c if t else 1-c)
    return r
@njit(cache=True)
def fbm(x, y, z, s, o):
    r = 0.; a = 1.; n = 0.
    for i in range(o): r += a*vnoise(x, y, z, s+i*17); n += a*a; x = x*2.03+7.1; y = y*2.03+3.7; z = z*2.03+1.9; a *= .55
    return r / np.sqrt(n)
@njit(parallel=True, cache=True)
def noisegrid(nx, ny, nz, f, s, o, oy):
    # 生成 [n,3] 噪声：无散（取势的旋度），用来搅动
    P = np.zeros((nx, ny, nz, 3), np.float32)
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                for c in range(3): P[i, j, k, c] = fbm(i*f, j*f+oy, k*f, s+c*101, o)
    G = np.zeros((nx, ny, nz, 3), np.float32); g = np.float32(.5/f)
    for i in prange(1, nx-1):
        for j in range(1, ny-1):
            for k in range(1, nz-1):
                G[i, j, k, 0] = g*((P[i, j+1, k, 2]-P[i, j-1, k, 2])-(P[i, j, k+1, 1]-P[i, j, k-1, 1])); G[i, j, k, 1] = g*((P[i, j, k+1, 0]-P[i, j, k-1, 0])-(P[i+1, j, k, 2]-P[i-1, j, k, 2]))
                G[i, j, k, 2] = g*((P[i+1, j, k, 1]-P[i-1, j, k, 1])-(P[i, j+1, k, 0]-P[i, j-1, k, 0]))
    return G

class Sim:
    """场：T 温度(0..1)，F 燃料，S 烟/尘。N=高度格数，速度参数以"域高/秒"给，内部换成格/秒"""
    def __init__(s, nx, ny, nz, floor=True):
        s.n = (nx, ny, nz); s.H = float(ny); s.floor = floor; z = lambda *a: np.zeros(a, np.float32)
        s.u, s.v, s.w = z(nx+1, ny, nz), z(nx, ny+1, nz), z(nx, ny, nz+1); s.T, s.F, s.S = z(nx, ny, nz), z(nx, ny, nz), z(nx, ny, nz)
        s.U = z(nx, ny, nz, 3); s.G = z(nx, ny, nz, 3); s.M = z(nx, ny, nz); s.D = z(nx, ny, nz); s.R = z(nx, ny, nz); s.Fo = z(nx, ny, nz, 3)
        s.buf = {}; s.t = 0.; s.m = np.zeros(((nx+7)//8, (ny+7)//8, (nz+7)//8), np.bool_); f = np.float32
        s.lx = f(2*np.cos(np.pi*(np.arange(nx)+1)/nx)-2); s.lz = f(2*np.cos(np.pi*(np.arange(nz)+1)/nz)-2)
        s.ly = f(2*np.cos(np.pi*(np.arange(ny)+(.5 if floor else 1))/ny)-2)
        # 边缘海绵：侧边和顶上慢慢抹掉，图集格边不会切断
        e = lambda n, a, b: np.clip(np.minimum((np.arange(n)+.5)/(a*n) if a else 9, (n-np.arange(n)-.5)/(b*n) if b else 9), 0, 1).astype(f)
        s.sp = (e(nx, .07, .07), e(ny, 0 if floor else .07, .07), e(nz, .07, .07))
        s.P = dict(buoy=1.6, weight=.25, conf=.35, cool=.8, burn=5., heat=1.6, soot=1., expand=9., drag=.0, diss=.0, tdiss=0., ign=.12, turb=0., tdec=0., tf=6.)
        s.noise = None; s.src = None; s.force = None
    def _b(s, a, i): return s.buf.setdefault((a.shape, i), np.empty(a.shape, np.float32))
    def project(s):
        diverge(s.u, s.v, s.w, s.D, s.R); k = dict(workers=W, overwrite_x=True); r = s.R
        r = sf.dst(r, 2, axis=2, norm='ortho', **k); r = sf.dct(r, 4, axis=1, norm='ortho', **k) if s.floor else sf.dst(r, 2, axis=1, norm='ortho', **k); r = sf.dst(r, 2, axis=0, norm='ortho', **k)
        _spec(r, s.lx, s.ly, s.lz)
        r = sf.idst(r, 2, axis=0, norm='ortho', **k); r = sf.idct(r, 4, axis=1, norm='ortho', **k) if s.floor else sf.idst(r, 2, axis=1, norm='ortho', **k); r = sf.idst(r, 2, axis=2, norm='ortho', **k)
        grad(s.u, s.v, s.w, r, s.floor)
    def step(s, dt):
        P = s.P; H = s.H; f = np.float32
        centre(s.u, s.v, s.w, s.U)
        occupancy(s.T, s.F, s.S, s.m); r = int(np.ceil(s.vmax()*dt/8))+1; mk = nd.maximum_filter(s.m, 2*r+1)
        b = [s._b(s.T, i) for i in range(6)]; advect3(s.T, s.F, s.S, s.U, dt, mk, *b)
        for x, y in ((s.T, b[3]), (s.F, b[4]), (s.S, b[5])): copy(x, y)
        o = [s._b(a, 7+i) for i, a in enumerate((s.u, s.v, s.w))]
        for a, q, (ox, oy, oz) in ((s.u, o[0], (-.5, 0., 0.)), (s.v, o[1], (0., -.5, 0.)), (s.w, o[2], (0., 0., -.5))): advect(a, s.U, dt, ox, oy, oz, mk, s._b(a, 6), q)
        for x, y in zip((s.u, s.v, s.w), o): copy(x, y)
        if s.src: s.src(s, dt)
        s.D.fill(0)
        if P['expand'] and s.F.any(): burn(s.T, s.F, s.S, s.D, dt, P['burn'], P['heat'], P['soot'], P['expand'], P['ign'])
        cool(s.T, s.S, dt, P['cool'], P['tdiss'], P['diss']); centre(s.u, s.v, s.w, s.U)
        if P['turb'] and s.noise is None: s.noise = [noisegrid(*s.n, P['tf']/H, q, 3, 0.) for q in (3, 77)]
        q = P['turb']*np.exp(-P['tdec']*s.t); N = s.noise or [np.zeros((1, 1, 1, 1), f)]*2; body(s.Fo, s.T, s.S, f(P['buoy']*H), f(P['weight']*H), N[0], N[1], f(np.cos(s.t*2.1)*q*H), f(np.sin(s.t*2.1)*q*H))
        if P['conf']: vorticity(s.U, s.G, s.M); wmask(s.T, s.F, s.S, s.R); confine(s.Fo, s.G, s.M, s.R, P['conf']*1.)
        if s.force: s.force(s, dt)
        push(s.u, s.v, s.w, s.Fo, dt)
        if P['drag']: d = f(np.exp(-P['drag']*dt)); s.u *= d; s.v *= d; s.w *= d
        calm(s.u, s.v, s.w, s.sp[0], s.sp[1], s.sp[2], dt); s.project(); k = f(min(1., dt*12)); finish(s.T, s.F, s.S, *(q**k for q in s.sp)); s.t += dt
    def vmax(s): return max(float(absmax(a)) for a in (s.u, s.v, s.w))
    def to(s, t, cfl=3.2):
        while s.t < t-1e-6: dt = min(t-s.t, max(cfl/(s.vmax()+1e-3), 1/400), 1/40); n = max(1, int(np.ceil((t-s.t)/dt))); s.step((t-s.t)/n)

@njit(parallel=True, fastmath=True, cache=True)
def burn(T, F, S, D, dt, rate, heat, soot, expand, ign):
    nx, ny, nz = T.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                f = F[i, j, k]
                if f < 1e-4: continue
                t = T[i, j, k]; g = _cl((t-ign)/.25, 0., 1.)
                # 富燃区缺氧烧得慢：内部先闷着，外沿先亮
                r = min(f, rate*g*f*(1.25-min(f, 1.))*dt); F[i, j, k] = f-r; T[i, j, k] = min(1.35, t+r*heat); g = 1/(1+expand*r); F[i, j, k] *= g; S[i, j, k] = (S[i, j, k]+r*soot)*g; D[i, j, k] += expand*r/dt  # 膨胀把浓度冲稀

@njit(parallel=True, fastmath=True, cache=True)
def cool(T, S, dt, c, td, sd):
    nx, ny, nz = T.shape; a = np.float32(np.exp(-td*dt)); b = np.float32(np.exp(-sd*dt))
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                t = T[i, j, k]
                if t > 1e-4: t = t/(1+3*c*dt*t*t*t)**(1/3.); T[i, j, k] = t*a
                S[i, j, k] *= b
