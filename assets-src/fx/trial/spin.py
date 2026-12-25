"""火龙卷体积的帧间插值试验：python3 spin.py <高度格数> <输出目录>。
存两帧，猜中间那一刻，和真算出来的比。三种猜法：直接淡入淡出；沿速度走直线；先按每个半径自己的角速度转，再沿剩下的速度走直线。"""
import sys, os, numpy as np
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); os.environ.setdefault('NUMBA_NUM_THREADS', os.environ.get('THREADS', '12'))
import solver as so, bake, effects, scipy.ndimage as nd
from PIL import Image
from ball import look
H, out = int(sys.argv[1]), sys.argv[2]; s, _, bk, _, _ = effects.firenado(H, 8, 21); s.to(2.4); nx, ny, nz = s.n
X, Y, Z = np.meshgrid(np.arange(nx), np.arange(ny), np.arange(nz), indexing='ij'); X = X.astype(np.float32); Y = Y.astype(np.float32); Z = Z.astype(np.float32)
def snap(): so.centre(s.u, s.v, s.w, s.U); return s.S.copy(), s.T.copy(), s.F.copy(), s.U.copy()
def samp(a, x, y, z): return nd.map_coordinates(a, [x, y, z], order=1, mode='constant')
def axis(S, T):
    """每一层的涡心：按温度和烟的重心，竖向抹平"""
    w = S+T+1e-6; m = w.sum((0, 2)); cx = nd.gaussian_filter1d((w*X).sum((0, 2))/m, ny*.06); cz = nd.gaussian_filter1d((w*Z).sum((0, 2))/m, ny*.06); return cx, cz
def omega(U, c):
    """绕涡心的角速度，按高度和半径取平均"""
    dx = X-c[0][None, :, None]; dz = Z-c[1][None, :, None]; r = np.sqrt(dx*dx+dz*dz)+.5; w = (dz*U[..., 0]-dx*U[..., 2])/(r*r); R = nx//2; k = np.minimum(r.astype(int), R-1)+Y.astype(int)*R; n = np.bincount(k.ravel(), minlength=R*ny)+1e-6; return (np.bincount(k.ravel(), w.ravel(), R*ny)/n).reshape(ny, R)
def spin(fr, dt):
    """fr 这一帧推 dt 秒（可负）后的样子"""
    S, T, F, U = fr; c = axis(S, T); O = omega(U, c); dx = X-c[0][None, :, None]; dz = Z-c[1][None, :, None]; r = np.sqrt(dx*dx+dz*dz); w = nd.map_coordinates(O, [Y, np.minimum(r, nx//2-1)], order=1, mode='nearest'); a = w*dt
    vx = U[..., 0]-w*dz; vz = U[..., 2]+w*dx; px = c[0][None, :, None]+np.cos(a)*dx-np.sin(a)*dz; pz = c[1][None, :, None]+np.sin(a)*dx+np.cos(a)*dz; q = [samp(v, px, Y, pz) for v in (vx, U[..., 1], vz)]
    return [samp(f, px-q[0]*dt, Y-q[1]*dt, pz-q[2]*dt) for f in (S, T, F)]
def line(fr, dt): S, T, F, U = fr; return [samp(f, X-U[..., 0]*dt, Y-U[..., 1]*dt, Z-U[..., 2]*dt) for f in (S, T, F)]
rows = []
for DT in (.046, .092):
    A = snap(); s.to(s.t+DT/2); M = snap(); s.to(s.t+DT/2); B = snap(); tr = M[0]+M[1]; e = lambda g: float(np.abs(g[0]+g[1]-tr).sum()/tr.sum()); half = lambda p, q: [(a+b)*.5 for a, b in zip(p, q)]
    c = {'淡入淡出': half(A[:3], B[:3]), '走直线': half(line(A, DT/2), line(B, -DT/2)), '按半径转': half(spin(A, DT/2), spin(B, -DT/2))}; print(f'帧距 {DT} 秒（循环 2.2 秒约 {2.2/DT:.0f} 帧），涡心处每帧转 {float(np.abs(omega(M[3], axis(M[0], M[1]))[ny//4, :3]).mean()*DT):.2f} 弧度，和真值的差：', {k: round(e(v), 3) for k, v in c.items()}, flush=True)
    row = [M[:3]]+list(c.values()); rows.append(np.concatenate([np.asarray(Image.fromarray(look(bake.render(np.ascontiguousarray(g[0], np.float32), np.ascontiguousarray(g[1], np.float32), np.ascontiguousarray(g[2], np.float32), M[3], size=256, **bk))).resize((256, 512))) for g in row], 1))
Image.fromarray(np.concatenate(rows, 0)).save(out+'/spin.jpg', quality=90)
