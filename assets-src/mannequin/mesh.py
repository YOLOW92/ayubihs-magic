"""网格小工具。网格 = dict(v 米, t 三角形, n 法线, uv 米, z = [区, 遮蔽 0..1, 接缝磨损 0..1])，z 逐顶点"""
import numpy as np, fast_simplification as fs
from scipy.spatial import cKDTree as KD
from recipes import ZONE
def norm(a): return a / (np.linalg.norm(a, axis=-1, keepdims=True) + 1e-12)
def vnormals(v, t):
    n = np.zeros_like(v); m = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); [np.add.at(n, t[:, k], m) for k in range(3)]; return norm(n)
def mk(v, t, zone='paint', uv=None, n=None, ao=1., wear=0.):
    v = np.asarray(v, float); t = np.asarray(t, np.int64).reshape(-1, 3); m = len(v); z = np.zeros((m, 3)); z[:, 0] = ZONE[zone] if isinstance(zone, str) else zone; z[:, 1] = ao; z[:, 2] = wear
    return dict(v=v, t=t, n=vnormals(v, t) if n is None else np.asarray(n, float), uv=np.zeros((m, 2)) if uv is None else np.asarray(uv, float), z=z)
def cat(L):
    L = [m for m in L if m is not None and len(m['t'])]
    if not L: return mk(np.zeros((0, 3)), np.zeros((0, 3), int))
    o = {}; k = 0; T = []
    for m in L: T.append(m['t'] + k); k += len(m['v'])
    o['t'] = np.vstack(T)
    for a in ('v', 'n', 'uv', 'z'): o[a] = np.vstack([m[a] for m in L])
    return o
def sub(m, k):
    """只留 k（三角形掩码），去掉没用的顶点"""
    t = m['t'][k]; u, i = np.unique(t, return_inverse=True); return dict(t=i.reshape(-1, 3), **{a: m[a][u] for a in ('v', 'n', 'uv', 'z')})
def weld(m, eps=1e-5):
    _, i, r = np.unique(np.round(m['v'] / eps).astype(np.int64), axis=0, return_index=True, return_inverse=True); r = r.ravel(); t = r[m['t']]; k = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2]); return dict(t=t[k], **{a: m[a][i] for a in ('v', 'n', 'uv', 'z')})
def clean(m, a=1e-10):
    t = m['t']; q = np.linalg.norm(np.cross(m['v'][t[:, 1]] - m['v'][t[:, 0]], m['v'][t[:, 2]] - m['v'][t[:, 0]]), axis=1) / 2; return sub(m, q > a)
def simp(m, n, agg=3, hard=None):
    """减到 n 个三角形；法线、贴图坐标从原网格取最近点，所以褶皱还留在明暗里"""
    if len(m['t']) <= n: return m
    w = weld(m); v, t = w['v'].astype(np.float32), w['t'].astype(np.int32)
    for a in (agg, 6, 9, 10, 10, 10):
        v, t = fs.simplify(v, t, target_count=max(int(n), 4), agg=a)
        if len(t) <= n * 1.05: break
    if not len(t): return m
    return attach(np.asarray(v, float), np.asarray(t, np.int64), w)
def attach(v, t, src):
    """按"最近、且同一面朝向"取原网格属性；同一三角形跨区时按多数归区"""
    fn = vnormals(v, t); d, i = KD(src['v']).query(v, k=min(8, len(src['v']))); 
    if i.ndim == 1: i = i[:, None]; d = d[:, None]
    s = d + .02 * (1 - (src['n'][i] * fn[:, None]).sum(2)); j = i[np.arange(len(v)), s.argmin(1)]
    n = src['n'][j].copy(); bad = (n * fn).sum(1) < .2; n[bad] = fn[bad]
    o = dict(v=v, t=t, n=n, uv=src['uv'][j].copy(), z=src['z'][j].copy()); return zsplit(uvfix(o))
def zsplit(m):
    """一个三角形只属于一个区：三个角不同就拆点"""
    z = m['z'][m['t']][..., 0]; mj = np.where(z[:, 1] == z[:, 2], z[:, 1], z[:, 0]); bad = (z != mj[:, None])
    if not bad.any(): return m
    k, c = np.where(bad); base = len(m['v']); o = {a: np.vstack([m[a], m[a][m['t'][k, c]]]) for a in ('v', 'n', 'uv', 'z')}; o['z'][base:, 0] = mj[k]; t = m['t'].copy(); t[k, c] = base + np.arange(len(k)); o['t'] = t; return o
def uvfix(m, jump=.25):
    """跨过贴图接缝的三角形，把落单的角挪过去（拆点）"""
    u = m['uv'][m['t']]; k = np.where(np.ptp(u[..., 0], axis=1) > jump + np.linalg.norm(np.ptp(m['v'][m['t']], axis=1), axis=1) * 2)[0]
    if not len(k): return m
    med = np.median(u[k], axis=1); d = np.abs(u[k] - med[:, None]).sum(2); r, c = np.where(d > jump); base = len(m['v']); o = {a: np.vstack([m[a], m[a][m['t'][k[r], c]]]) for a in ('v', 'n', 'uv', 'z')}
    if len(r): o['uv'][base:] = med[r]
    t = m['t'].copy(); t[k[r], c] = base + np.arange(len(r)); o['t'] = t; return o
def xf(m, R=np.eye(3), p=(0, 0, 0), s=1.): return dict(m, v=(m['v'] * s) @ np.asarray(R).T + p, n=m['n'] @ np.asarray(R).T)
def flip(m): return dict(m, t=m['t'][:, ::-1], n=-m['n'])
def mirror(m): S = np.array([-1, 1, 1.]); return dict(m, v=m['v'] * S, n=m['n'] * S, t=m['t'][:, ::-1])
def ptf(p, up=(0, 1, 0)):
    """折线的平行移动标架"""
    p = np.asarray(p, float); d = norm(np.gradient(p, axis=0)); u = np.asarray(up, float); u = u - (u @ d[0]) * d[0]
    if np.linalg.norm(u) < 1e-6: u = np.cross(d[0], [1, .3, .2])
    U = [norm(u)]
    for i in range(1, len(p)): a = U[-1] - (U[-1] @ d[i]) * d[i]; U.append(norm(a))
    U = np.array(U); return d, U, np.cross(d, U)
def tube(p, r, k=8, zone='prop', cap=True, sx=1., up=(0, 1, 0), wear=0.):
    """沿折线的管子，r 可逐点"""
    p = np.asarray(p, float); r = np.broadcast_to(r, len(p)); d, U, V = ptf(p, up); a = np.arange(k) / k * 2 * np.pi; c = np.cos(a)[None, :, None] * U[:, None] * sx + np.sin(a)[None, :, None] * V[:, None]; v = p[:, None] + c * r[:, None, None]; n = norm(c); m = len(p)
    i, j = np.mgrid[0:m - 1, 0:k]; q = lambda x, y: x * k + y % k; t = np.vstack([np.stack([q(i, j), q(i + 1, j), q(i, j + 1)], -1).reshape(-1, 3), np.stack([q(i, j + 1), q(i + 1, j), q(i + 1, j + 1)], -1).reshape(-1, 3)]); t = t[:, ::-1]
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; uv = np.stack([np.tile(a / (2 * np.pi), m) * 2 * np.pi * r.mean(), np.repeat(s, k)], 1); M = mk(v.reshape(-1, 3), t, zone, uv, n.reshape(-1, 3), wear=wear)
    if (np.cross(M['v'][t[:, 1]] - M['v'][t[:, 0]], M['v'][t[:, 2]] - M['v'][t[:, 0]]) * M['n'][t[:, 0]]).sum() < 0: M['t'] = t[:, ::-1]
    if cap: M = cat([M] + [disk(p[e], (-1 if e == 0 else 1) * d[e], r[e], k, zone, U[e] * sx, V[e]) for e in (0, -1) if r[e] > 1e-5])
    return M
def disk(c, n, r, k, zone, U=None, V=None, wear=0.):
    n = norm(np.asarray(n, float))
    if U is None: U = norm(np.cross(n, [.3, 1, .2])); V = np.cross(n, U)
    a = np.arange(k) / k * 2 * np.pi; ring = np.asarray(c) + (np.cos(a)[:, None] * U + np.sin(a)[:, None] * V) * r; t = np.array([[0, i, i + 1] for i in range(1, k - 1)]); m = mk(ring, t, zone, np.stack([np.cos(a), np.sin(a)], 1) * r, np.tile(n, (k, 1)), wear=wear)
    g = np.cross(ring[t[0, 1]] - ring[t[0, 0]], ring[t[0, 2]] - ring[t[0, 0]]); 
    if g @ n < 0: m['t'] = t[:, ::-1]
    return m
def box(h, c=(0, 0, 0), zone='prop', bev=0.):
    """倒角盒子，平面法线"""
    h = np.asarray(h, float); L = []; b = min(bev, h.min() * .9)
    for a in range(3):
        for s in (1, -1):
            u, w = (a + 1) % 3, (a + 2) % 3; p = np.zeros((4, 3)); p[:, a] = s * h[a]; p[:, u] = np.array([-1, 1, 1, -1]) * (h[u] - b); p[:, w] = np.array([-1, -1, 1, 1]) * (h[w] - b); n = np.zeros(3); n[a] = s; t = np.array([[0, 1, 2], [0, 2, 3]]); L.append(mk(p + c, t if s > 0 else t[:, ::-1], zone, p[:, [u, w]] - p[:, [u, w]].min(0), np.tile(n, (4, 1))))
    if b > 0:
        for a in range(3):
            u, w = (a + 1) % 3, (a + 2) % 3
            for su in (1, -1):
                for sw in (1, -1):
                    p = np.zeros((4, 3)); p[:, a] = np.array([-1, 1, 1, -1]) * (h[a] - b); p[:, u] = su * np.array([h[u], h[u], h[u] - b, h[u] - b]); p[:, w] = sw * np.array([h[w] - b, h[w] - b, h[w], h[w]]); n = np.zeros((4, 3)); n[:2, u] = su; n[2:, w] = sw; t = np.array([[0, 1, 2], [0, 2, 3]]); g = np.cross(p[1] - p[0], p[2] - p[0]); q = np.zeros(3); q[u] = su; q[w] = sw; L.append(mk(p + c, t if g @ q > 0 else t[:, ::-1], zone, p[:, [a, u]] * 1., n))
        for s in np.array(np.meshgrid([1, -1], [1, -1], [1, -1])).T.reshape(-1, 3):
            p = np.array([[h[0], h[1] - b, h[2] - b], [h[0] - b, h[1], h[2] - b], [h[0] - b, h[1] - b, h[2]]]) * s; t = np.array([[0, 1, 2]]); g = np.cross(p[1] - p[0], p[2] - p[0]); L.append(mk(p + c, t if g @ s > 0 else t[:, ::-1], zone, p[:, :2], np.eye(3) * s))
    return cat(L)
def ao(m, occ=None, k=48, dist=.35, floor=True):
    """环境光遮蔽，写进 z[:,1]。occ：挡光的整套网格"""
    import trimesh; from trimesh.ray.ray_pyembree import RayMeshIntersector
    o = occ or m; R = RayMeshIntersector(trimesh.Trimesh(o['v'], o['t'], process=False)); rng = np.random.RandomState(2); p = m['v'] + m['n'] * .0025; s = np.zeros(len(p)); w = 0
    for _ in range(k):
        r = norm(m['n'] + norm(rng.normal(size=p.shape)) * .98); l, i, _t = R.intersects_location(p, r, multiple_hits=False); h = np.zeros(len(p)); h[i] = np.clip(1 - np.linalg.norm(l - p[i], axis=1) / dist, 0, 1) ** .5; s += 1 - h
    m['z'][:, 1] = np.clip(s / k, .08, 1); return m
