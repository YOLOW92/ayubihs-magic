"""火球两帧之间怎么补：抽掉中间一帧，用前后两帧猜，和真算出来的比。python3 between.py <npz>。差 = 密度差的绝对值之和 / 总密度"""
import sys, numpy as np, scipy.ndimage as nd
z = np.load(sys.argv[1]); T = z['times']; B = z['box']; N = 72
def grid(lo, hi): return np.stack(np.meshgrid(*[np.linspace(lo[a], hi[a], N) for a in range(3)], indexing='ij'))
def take(a, box, P): c = [(P[k]-box[k])/(box[3+k]-box[k])*a.shape[k]-.5 for k in range(3)]; return nd.map_coordinates(a, c, order=1, cval=0.)
D = lambda i: (z[f'v{i}'][..., 0]/255.)**2
r = []
for i in range(1, len(T)-1):
    lo = np.minimum(B[i-1][:3], B[i+1][:3]); hi = np.maximum(B[i-1][3:], B[i+1][3:]); P = grid(lo, hi); true = take(D(i), B[i], P); a, b = D(i-1), D(i+1); m = (T[i]-T[i-1])/(T[i+1]-T[i-1]); dt = T[i+1]-T[i-1]
    v = z['vel'][i-1].astype(np.float32)/127.5-1; v = np.sign(v)*v*v*8; V = np.stack([nd.map_coordinates(v[..., k], [np.clip((P[q]-B[i-1][q])/(B[i-1][3+q]-B[i-1][q])*24-.5, 0, 23) for q in range(3)], order=1) for k in range(3)])
    fade = take(a, B[i-1], P)*(1-m)+take(b, B[i+1], P)*m; adv = take(a, B[i-1], P-V*m*dt)*(1-m)+take(b, B[i+1], P+V*(1-m)*dt)*m; half = take(a, B[i-1], P-V*m*dt*.5)*(1-m)+take(b, B[i+1], P+V*(1-m)*dt*.5)*m; s = true.sum(); r.append([T[i], dt]+[float(np.abs(q-true).sum()/s) for q in (fade, adv, half)])
r = np.array(r); print('时刻 帧距 淡入淡出 沿速度 沿速度走一半'); [print(' '.join(f'{x:.3f}' for x in q)) for q in r[::3]]; print('平均', r[:, 2:].mean(0).round(3), '头 0.7 秒', r[r[:, 0] < .7][:, 2:].mean(0).round(3))
