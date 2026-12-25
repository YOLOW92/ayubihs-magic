"""给已经生成好的资产减碎块的面：断面减到看不出差别的粗细，钢筋从六棱减成三四棱，切出来的共面碎三角并掉。完整状态和远处版的网格只并重复的顶点，一个三角形都不动，件数、碰撞盒、质量也不动。
uv run --no-project --with numpy --with meshoptimizer python assets-src/station/slim.py [资产名...]，不写就是 public/assets/station 全部。重复跑不会越减越多（减过的记在 GLB 的 generator 里）。重新生成资产以后要再跑一遍（build.sh 末尾会跑）。"""
import collections, ctypes, glob, json, os, struct, sys
import numpy as np, meshoptimizer as mo
from meshoptimizer._loader import lib
F, U, B8, Z = ctypes.POINTER(ctypes.c_float), ctypes.POINTER(ctypes.c_uint), ctypes.POINTER(ctypes.c_ubyte), ctypes.c_size_t
lib.meshopt_simplifyWithAttributes.argtypes = [U, U, Z, F, Z, Z, F, Z, F, Z, B8, Z, ctypes.c_float, ctypes.c_uint, F]; lib.meshopt_simplifyWithAttributes.restype = Z  # 这个包漏声明了参数类型
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/station/'); TAG = 'try-kit slim'; K = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_0']
CT = {5120: np.int8, 5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; W = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)
def read(f):
    b = open(f, 'rb').read(); gl = struct.unpack('<I', b[12:16])[0]; g = json.loads(b[20:20 + gl]); B = b[28 + gl:]
    def acc(i):
        a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; d = np.dtype(CT[a['componentType']]); w = W[a['type']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride') or d.itemsize * w
        raw = np.frombuffer(B, np.uint8, count=st * (a['count'] - 1) + d.itemsize * w, offset=o); return np.lib.stride_tricks.as_strided(raw, (a['count'], d.itemsize * w), (st, 1)).copy().view(d).reshape(a['count'], w)
    return g, [(m['name'], [acc(m['primitives'][0]['attributes'][k])[:, :3] if k == 'NORMAL' else acc(m['primitives'][0]['attributes'][k]) for k in K], acc(m['primitives'][0]['indices']).ravel().astype(np.uint32)) for m in g['meshes']]
def write(f, g, M):
    B = bytearray(); V, A, S = [], [], []
    def put(a, comp, typ, target, **x):
        while len(B) % 4: B.append(0)
        if typ == 'VEC3' and comp == 5120: a = np.concatenate([a, np.zeros((len(a), 1), np.int8)], 1); st = dict(byteStride=4)
        else: st = {}
        V.append(dict(buffer=0, byteOffset=len(B), byteLength=a.nbytes, target=target, **st)); B.extend(a.tobytes()); A.append(dict(bufferView=len(V) - 1, componentType=comp, count=len(a), type=typ, **x)); return len(A) - 1
    for n, a, I in M:
        q = dict(POSITION=put(a[0], 5126, 'VEC3', 34962, min=[round(float(v), 4) for v in a[0].min(0)], max=[round(float(v), 4) for v in a[0].max(0)]), NORMAL=put(a[1], 5120, 'VEC3', 34962, normalized=True), TEXCOORD_0=put(a[2], 5126, 'VEC2', 34962), TEXCOORD_1=put(a[3], 5126, 'VEC2', 34962), COLOR_0=put(a[4], 5121, 'VEC4', 34962, normalized=True))
        big = len(a[0]) > 65535; S.append(dict(name=n, primitives=[dict(attributes=q, indices=put(I.astype(np.uint32 if big else np.uint16)[:, None], 5125 if big else 5123, 'SCALAR', 34963))]))
    while len(B) % 4: B.append(0)
    g.update(accessors=A, bufferViews=V, meshes=S, buffers=[dict(byteLength=len(B))]); g['asset']['generator'] = TAG; j = json.dumps(g, separators=(',', ':'), ensure_ascii=False).encode(); j += b' ' * (-len(j) % 4)
    open(f, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(B)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(B), 0x004E4942) + bytes(B))
def tri_n(P, T): n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); l = np.linalg.norm(n, axis=1); return n / np.maximum(l, 1e-12)[:, None], l / 2
def weld(a, T, keys):
    """按给定的键并顶点，返回新顶点（各键取第一个）和新三角"""
    u, first, inv = np.unique(np.concatenate(keys, 1), axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); return [x[first] for x in a], inv[T], inv
def simp(a, T, err, wn, wo, lock=None):
    """减面。err 是米；wn、wo 是法线、贴图坐标和顶点色各值多少"""
    P = np.ascontiguousarray(a[0], np.float32); at = np.ascontiguousarray(np.concatenate([a[1] / 127. * 1., a[2] * .5, a[4][:, :3] / 255.], 1), np.float32); w = np.array([wn] * 3 + [wo] * 5, np.float32); out = np.zeros(T.size, np.uint32)
    n = mo.simplify_with_attributes(out, np.ascontiguousarray(T.ravel(), np.uint32), P, at, w, target_index_count=0, target_error=float(err), options=mo.SIMPLIFY_ERROR_ABSOLUTE, vertex_lock=lock); return out[:n].reshape(-1, 3)
def edges(b, G):
    """断面的边和外皮接着，锁住"""
    c = collections.Counter(tuple(sorted(e)) for t in G for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0]))); lock = np.zeros(len(b[0]), np.uint8)
    for e, n in c.items():
        if n != 2: lock[list(e)] = 1
    return lock
def slim(a, I):
    T = I.reshape(-1, 3).astype(np.int64); N, ar = tri_n(a[0], T); T = T[ar > 1e-9]; lay = a[3][T[:, 0], 0].round().astype(int); fr = lay == 2; q = lambda x, s: np.round(x * s).astype(np.int64); parts = []
    # 断面：按位置并成一整张皮，法线改成平滑的（原来一面一个法线，近看像折纸）；贴图坐标减完再按主轴重投
    F = None
    if fr.any():
        F = T[fr]; N, ar = tri_n(a[0], F); b, G, _ = weld(a, F, [q(a[0], 2000)]); s = np.zeros((len(b[0]), 3))
        for k in range(3): np.add.at(s, G[:, k], N * ar[:, None])
        b[1] = np.round(s / np.maximum(np.linalg.norm(s, axis=1), 1e-9)[:, None] * 127).astype(np.int8); b[2] = np.zeros_like(b[2]); F = [b, G[(G[:, 0] != G[:, 1]) & (G[:, 1] != G[:, 2]) & (G[:, 2] != G[:, 0])]]
    # 其余：先把一模一样的顶点并掉，再把共面的碎三角、钢筋的棱减掉
    if (~fr).any():
        for bar in (True, False):
            sel = ~fr & ((lay == 12) == bar)
            if not sel.any(): continue
            b, G, _ = weld(a, T[sel], [q(a[0], 5000), q(a[1], .2) if not bar else q(a[1], 0), q(a[2], 1000) if not bar else q(a[2], 0), q(a[3], 200), q(a[4], .1)]); G = simp(b, G, .008 if bar else .006, .0 if bar else .005, .0 if bar else .003); parts.append((b, G))
    if F is not None:
        b, G = F; G = simp(b, G, min(.018, np.ptp(a[0], axis=0).max() * .03), .0008, .0, edges(b, G))
        if len(G):  # 重投贴图坐标：每个三角按自己的主轴，主轴不同的顶点拆开
            ax = np.abs(tri_n(b[0], G)[0]).argmax(1); w = np.stack([G.ravel(), np.repeat(ax, 3)], 1); u, inv = np.unique(w, axis=0, return_inverse=True); b = [x[u[:, 0]].copy() for x in b]; p = b[0]; b[2] = np.where((u[:, 1] == 0)[:, None], p[:, [2, 1]], np.where((u[:, 1] == 1)[:, None], p[:, [0, 2]], p[:, [0, 1]])).astype(np.float32); parts.append((b, inv.reshape(-1, 3)))
    P = [[] for _ in K]; J = []; o = 0
    for b, G in parts:
        if not len(G): continue
        use, inv = np.unique(G, return_inverse=True); [P[k].append(b[k][use]) for k in range(5)]; J.append(inv.reshape(-1, 3) + o); o += len(use)
    r = [np.concatenate(x) for x in P]; J = np.concatenate(J).ravel().astype(np.uint32); return r, J
if __name__ == '__main__':
    J = {os.path.basename(f)[:-5]: json.load(open(f)) for f in glob.glob(D + '*.json') if 'patch' not in f}; G = collections.defaultdict(set)
    for n, j in J.items():
        for p in j['protos'].values(): G[j['glb'].replace('\\', '/').split('/')[-1]].update(c['mesh'] for c in p['chunks'])
    tot = [0, 0]
    for f in sorted(G):
        if sys.argv[1:] and f[:-4] not in sys.argv[1:]: continue
        g, M = read(D + f); s0 = os.path.getsize(D + f); tot[0] += s0
        if g['asset']['generator'] == TAG: tot[1] += s0; continue
        v0 = v1 = t0 = t1 = 0; R = []
        for n, a, I in M:
            if n in G[f]: v0 += len(a[0]); t0 += len(I) // 3; a, I = slim(a, I); v1 += len(a[0]); t1 += len(I) // 3
            else: a, T, _ = weld(a, I.reshape(-1, 3), [np.round(a[0] * 1e4), a[1], np.round(a[2] * 1e3), np.round(a[3] * 1e3), a[4] // 4]); I = T.ravel().astype(np.uint32)  # 完整状态和远处版只并一模一样的顶点，面一个不少
            R.append((n, a, I))
        write(D + f, g, R); s1 = os.path.getsize(D + f); tot[1] += s1; print(f'{f:18} 碎块顶点 {v0:6} → {v1:6}  三角形 {t0:6} → {t1:6}  {s0 / 1e6:.2f} → {s1 / 1e6:.2f} MB')
    print(f'合计 {tot[0] / 1e6:.1f} → {tot[1] / 1e6:.1f} MB')
