"""燃料团、持续源、旋风力（单独一个文件，改配置时不用重编译）"""
import numpy as np
from numba import njit, prange
import solver as so

@njit(parallel=True, fastmath=True, cache=True)
def blobs(T, F, S, u, v, w, H, B, vr, seed, nz_, tj):
    """初始燃料团：B=[x,y,z,r]（域高单位，x/z 从中心算），vr 向外初速（域高/秒），边缘用噪声咬碎"""
    nx, ny, nz = T.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                x = (i+.5-nx/2)/H; y = (j+.5)/H; z = (k+.5-nz/2)/H; m = 0.
                n = so.fbm(x*22, y*22, z*22, seed, 4)*nz_
                for b in range(B.shape[0]):
                    d = np.sqrt((x-B[b, 0])**2+(y-B[b, 1])**2+(z-B[b, 2])**2)/B[b, 3]+n
                    q = so._cl((1.-d)*3., 0., 1.); m = max(m, q)
                if m <= 0: continue
                F[i, j, k] = max(F[i, j, k], m); T[i, j, k] = max(T[i, j, k], min(1., m*1.2)); S[i, j, k] = max(S[i, j, k], m*.4)
                l = np.sqrt(x*x+y*y+z*z)+1e-4; g = vr*H*m*(1+tj*so.fbm(x/l*3.2, y/l*3.2, z/l*3.2, seed+5, 2))*min(l/.06, 1.)
                u[i, j, k] += g*x/l; v[i, j, k] += g*(y/l+.15); w[i, j, k] += g*z/l

@njit(parallel=True, fastmath=True, cache=True)
def emit(T, F, S, u, v, w, U, H, cx, cy, cz, rx, ry, rz, t, dt, rate, aT, aF, aS, seed, nf, scroll, vx, vy, vz, vk, cut):
    """持续源：椭球内按滚动噪声往上加料，速度向目标值靠"""
    nx, ny, nz = T.shape; a = 1-np.exp(-rate*dt); vkk = 1-np.exp(-vk*dt)
    for i in prange(nx):
        x = (i+.5-nx/2)/H-cx
        if abs(x) > rx*1.3: continue
        for j in range(ny):
            y = (j+.5)/H-cy
            if abs(y) > ry*1.3: continue
            for k in range(nz):
                z = (k+.5-nz/2)/H-cz; d = np.sqrt((x/rx)**2+(y/ry)**2+(z/rz)**2)
                if d > 1.3: continue
                n = so.fbm(x*nf, y*nf-t*scroll, z*nf+t*scroll*.37, seed, 3); m = so._cl((1.05-d+n*.7-cut)*2.2, 0., 1.)
                if m <= 0: continue
                q = a*m; T[i, j, k] += (aT-T[i, j, k])*q if aT > T[i, j, k] else 0.; F[i, j, k] += (aF-F[i, j, k])*q if aF > F[i, j, k] else 0.; S[i, j, k] += (aS-S[i, j, k])*q if aS > S[i, j, k] else 0.
                e = vkk*m; u[i, j, k] += (vx*H*(1+n)-u[i, j, k])*e; v[i, j, k] += (vy*H*(1+.8*n)-v[i, j, k])*e; w[i, j, k] += (vz*H*(1-n)-w[i, j, k])*e

@njit(parallel=True, fastmath=True, cache=True)
def swirl(Fo, U, H, vt0, rc, vin, vup, ytop, wob, t, rate, flare=1.5, out=.22):
    """旋风：三个速度分量都往目标涡场拉（切向兰金涡、近地向心、中心上升），细节留给湍流"""
    nx, ny, nz, _ = Fo.shape
    for i in prange(nx):
        for j in range(ny):
            y = (j+.5)/H; cx = wob*np.sin(y*5.+t*1.9)*(.15+y); cz = wob*np.cos(y*4.1+t*2.3)*(.15+y); r0 = rc*(1+flare*y*y)*(1+.16*np.sin(y*9-t*5)); top = so._cl((ytop-y)*6, 0., 1.)
            for k in range(nz):
                x = (i+.5-nx/2)/H-cx; z = (k+.5-nz/2)/H-cz; r = np.sqrt(x*x+z*z)+1e-4; s = r/r0; q = 2*s/(1+s*s)
                vt = vt0*H*q*top*min(1., .35+y*8); vr = -vin*H*q*np.exp(-y*11.)+out*H*q*y*y; vy = vup*H*np.exp(-s*s*.55)*min(1., y*7)*top
                a = rate*min(1., 9./(s*s+1e-3)); ur = (x*U[i, j, k, 0]+z*U[i, j, k, 2])/r; ut = (-z*U[i, j, k, 0]+x*U[i, j, k, 2])/r; fr = a*(vr-ur); ft = 1.6*a*(vt-ut)
                Fo[i, j, k, 0] += (fr*x-ft*z)/r; Fo[i, j, k, 2] += (fr*z+ft*x)/r; Fo[i, j, k, 1] += .8*a*(vy-U[i, j, k, 1])
