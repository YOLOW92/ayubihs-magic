"""断口重做的流水线。读 public/assets/city/<楼>.json/.glb 里现成的碎块，写 public/assets/ruin/<楼>.bin（网格名和原来一模一样，远处版加 _l）。
楼的模型改了，重跑一遍就行。
包的格式（整个文件 gzip）：u32 头长、头 JSON {v, m:[[名字, 顶点数, 索引数]...], e, r 断茬表, k 构件校验值}，之后七段数组，每段把所有网格首尾相接、补齐 4 字节：
位置 i16（1/4096 米，和前一个顶点的差；每个网格先全部 x 再 y 再 z）、法线 i8（1/24，同样分量排开）、贴图坐标 i16（差；米层 1/2000，图集层 27 到 29 是 1/32000）、
层 u8（低 6 位层号，高 2 位投影轴：0 自带坐标，1..3 由位置算）、种子 u16、颜色 u8（分量排开）、索引 u16（离目前最大的差几）。
用法：python3 ruin.py <输出目录> <楼名...>    DEMO=1 时另写新旧对照的摆放"""
import gzip, json, os, struct, sys, time, zlib
from multiprocessing import Pool
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.normpath(HERE + '/../..'); CITY = ROOT + '/public/assets/city/'; sys.path.insert(0, HERE)
from field import Glb
import chunk, fringe, bulge
LIM = dict(slab=700, wall=560, beam=440, column=440, core=700, stair=600, prop=380, sign=380)

def press(a):
    f, mesh, kind, mat, half, name = a
    global G
    if G.get('f') != f: G = dict(f=f, g=Glb(CITY + f))
    try: return name, bulge.make(G['g'].mesh(mesh), kind, mat, half, name)
    except Exception as e: import traceback; traceback.print_exc(); print('压溃的柱子做不了', name, repr(e), flush=True); return name, None
def edge(a):
    f, mesh, kind, mat, half, u, v, var, name = a
    global G
    if G.get('f') != f: G = dict(f=f, g=Glb(CITY + f))
    try: return name, fringe.make(G['g'].mesh(mesh), kind, mat, half, u, v, var, name)
    except Exception as e: import traceback; traceback.print_exc(); print('断茬做不了', name, repr(e), flush=True); return name, None
def one(a):
    f, mesh, kind, mat, half, pos, seed = a
    global G
    if G.get('f') != f: G = dict(f=f, g=Glb(CITY + f))
    try: r = chunk.redo(G['g'].mesh(mesh), kind, mat, half, pos, seed, LIM.get(kind, 600))
    except Exception as e: import traceback; traceback.print_exc(); print('做不了', mesh, repr(e), flush=True); return mesh, None
    return mesh, r
G = {}
def reorder(m):
    """顶点按索引里头一次出现的次序排，索引存成“离目前最大的差几”，都是小数，压得动"""
    I = m['I']; J = spatial(m['P'], I); f = J.reshape(-1); u, first = np.unique(f, return_index=True); o = u[np.argsort(first)]; inv = np.empty(len(m['P']), int); inv[o] = np.arange(len(o)); f = inv[f]; hi = np.maximum.accumulate(np.r_[-1, f])[:-1]; return o, hi + 1 - f
def spatial(P, I):
    """三角形顺着共用顶点一片挨一片走"""
    n = len(I); adj = {}
    for t, (a, b, c) in enumerate(I.tolist()):
        for v in (a, b, c): adj.setdefault(v, []).append(t)
    seen = bytearray(n); out = []
    for s in range(n):
        if seen[s]: continue
        st = [s]; seen[s] = 1
        while st:
            t = st.pop(); out.append(t)
            for v in I[t]:
                for q in adj[int(v)]:
                    if not seen[q]: seen[q] = 1; st.append(q)
    return I[out]
QP = 4096.  # 位置一格约 0.24 毫米
def pack(path, meshes, more={}):
    H, A = [], [[] for _ in range(8)]
    for n, m in meshes:
        o, idx = reorder(m); P = np.round(m['P'][o] * QP).astype(int); U = m['U'][o]; L, X = m['L'][o], m['X'][o]; atl = (L >= 27) & (L <= 29); U = np.round(np.where(atl[:, None], U * 32000, np.clip(U * 2000, -32000, 32000)) * (X == 0)[:, None]).astype(int); H.append([n, len(o), len(idx)]); assert len(o) < 65536 and np.abs(P).max() < 32767, (n, len(o), np.abs(P).max())
        d = lambda a: np.diff(a, axis=0, prepend=0)
        for q, v in zip(A, (d(P).T.astype('<i2'), np.round(m['N'][o] * 24).T.astype('i1'), d(U).T.astype('<i2'), (L | X << 6).astype('u1'), np.round(np.clip(m['S'][o], 0, 1) * 65535).astype('<u2'), np.round(np.clip(m['C'][o], 0, 1) * 255).T.astype('u1'), idx.astype('<u2'))): q.append(v.reshape(-1))
    pad = lambda b: b + b'\0' * (-len(b) % 4); h = json.dumps(dict(v=2, m=H, **more), separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); raw = struct.pack('<I', len(h)) + h + b''.join(pad(np.concatenate(q).tobytes()) for q in A[:7])
    os.makedirs(os.path.dirname(path), exist_ok=True); open(path, 'wb').write(gzip.compress(raw, 9, mtime=0)); return len(raw), os.path.getsize(path)

def key(J):
    """构件校验值，写进包头的 k。游戏和打包拿现在的 JSON 再算一遍，对不上整包不用（src/destruction/ruin/load.ts 的 keyOf）"""
    return zlib.crc32(','.join(q['p'] for q in J['pieces']).encode())

def main(out, names):
    pool = Pool(int(os.environ.get('N', 12)))
    for nm in names:
        J = json.load(open(CITY + nm + '.json')); t = time.time(); glb = J['glb'].split('/')[-1]; job = []; only = os.environ.get('ONLY', '').split(',') if os.environ.get('ONLY') else None
        for p, q in J['protos'].items():
            if q['mat'] not in ('concrete', 'tile', 'brick') or q['kind'] == 'glass' or only and p not in only: continue
            for i, c in enumerate(q['chunks']): job.append((glb, c['mesh'], q['kind'], q['mat'], q['half'], c['pos'], zlib.crc32(p.encode()) % 4093))
        R = pool.map(one, job, 1); done = [(n, r) for n, r in R if r]; M = [(n + s, r[k]) for n, r in done for k, s in ((0, ''), (1, '_l'))]; S = [r[2] for _, r in done]
        ej = []; used = {q['p'] for q in J['pieces']}
        for p, q in J['protos'].items():
            if q['mat'] not in ('concrete', 'tile') or q['kind'] not in ('slab', 'wall', 'beam', 'column', 'core') or p not in used or min(q['half']) < .05 or max(q['half']) < .7 or only and p not in only: continue
            _, a, b = np.argsort(q["half"]); bar = q['kind'] in ('beam', 'column')
            for u, v in ([(b, a)] if bar else [(b, a), (a, b)]):
                for var in (0, 1): ej.append((glb, q['mesh'], q['kind'], q['mat'], q['half'], int(u), int(v), var, f'{p}_e{"xyz"[u]}{var}'))
        E = pool.map(edge, ej, 1); em = {}; en = []
        for (_, _, kind, _, half, u, v, var, name), (_, r) in zip(ej, E):
            if r: wide = kind in ('column', 'beam', 'core') and half[v] < .5; em[(name.rsplit('_e', 1)[0], u, v, var, wide, 0)] = len(en); en.append([name, u, v]); M += [(name, r[0]), (name + '_l', r[1])]
        bj = [(glb, q['mesh'], q['kind'], q['mat'], q['half'], p + '_b') for p, q in J['protos'].items() if q['kind'] == 'column' and q['mat'] in ('concrete', 'tile') and p in used and q['half'][1] > .9 and not (only and p not in only)]
        for n, r in pool.map(press, bj, 1):
            if r: M += [(n, r[0]), (n + '_l', r[1])]; print('  压溃', n, r[2])
        er = fringe.rows(J, em); print(f"  断茬 {len(en)} 种 三角形平均 {np.mean([r[2]['n1'] for _, r in E if r] or [0]):.0f}  {len(er)} 处", flush=True)
        raw, gz = pack(f'{out}/{nm}.bin', M, dict(e=en, r=sum(er, []), k=key(J))); tot = lambda k: sum(s[k] for s in S)
        print(f"{nm}: 碎块 {len(done)}/{len(job)} 三角形 旧 {tot('n0')} 新 {tot('n1')}（芯 {tot('core')} 皮 {tot('skin')} 筋 {tot('bar')}）远 {tot('far')} 顶点 {sum(len(m['P']) for _, m in M)} 包 {raw / 1e6:.2f} → {gz / 1e6:.2f}MB  {time.time() - t:.0f} 秒", flush=True)
        for (f, n, *_), (_, r) in sorted(zip(job, R), key=lambda t: -(t[1][1][2]['n1'] if t[1][1] else 0))[:4]: print('  最多的', n, r and r[2])
        by = {}
        for (f, n, kind, *_), (_, r) in zip(job, R):
            if r: by.setdefault(kind, []).append(r[2]['n1'])
        print('  ' + ' '.join(f"{k} 平均 {np.mean(v):.0f} 最多 {max(v)}" for k, v in by.items()), flush=True)
        if os.environ.get('DEMO'): demo(out, nm, glb, done, J)

def demo(out, nm, glb, done, J):
    """挑几块新旧并排：左边一排旧的，右边一排新的"""
    sys.path.insert(0, ROOT + '/assets-src/buildings'); import kit
    g = Glb(CITY + glb); K = kit.Glb(); prot, pcs = {}, []; pick = [d for d in done if not os.environ.get('PICK') or d[0] in os.environ['PICK'].split(',')][:int(os.environ.get('MAX', 6))]
    class F: pass
    def put(name, tri, t, q):
        fs = []
        for i in range(len(tri['P'])): A = np.zeros((3, 12)); A[:, :3] = tri['P'][i]; A[:, 3:6] = tri['N'][i]; A[:, 6:8] = tri['U'][i]; A[:, 8:12] = tri['C'][i]; f = F(); f.A, f.lay, f.seed = A, int(tri['lay'][i]), float(tri['seed'][i]); fs.append(f)
        K.mesh(name, fs); prot[name] = dict(mesh=name, kind='slab', mat='concrete', half=[1, 1, 1], mass=1, toughness=1, collider='box', chunks=[]); pcs.append(dict(p=name, t=t, q=q, floor=0))
    x = 0.; import math
    qa = [math.sin(math.radians(float(os.environ.get('TILT', 0)) / 2)), 0, 0, math.cos(math.radians(float(os.environ.get('TILT', 0)) / 2))]
    for n, r in pick:
        o = g.mesh(n); w = np.ptp(o['P'].reshape(-1, 3), axis=0); x += w[0] / 2; m = r[0]; I = m['I']; new = dict(P=m['P'][I], N=m['N'][I], U=np.where(m['X'][:, None] > 0, chunk.axuv(m['P'], m['X']), m['U'])[I], C=m['C'][I], lay=m['L'][I[:, 0]], seed=m['S'][I[:, 0]]); y = 1.0; dz = float(os.environ.get('DZ', w[2] / 2 + .25)); put('old_' + n, o, [x, y, -dz], qa); put('new_' + n, new, [x, y, dz], qa); x += w[0] / 2 + .35
    for p in pcs: p['t'][0] -= x / 2
    os.makedirs(out + '/demo', exist_ok=True); K.save(out + '/demo/demo.glb'); json.dump(dict(name='demo', glb='demo.glb', size=[1, 1, 1], protos=prot, pieces=pcs, links=[]), open(out + '/demo/demo.json', 'w'))
if __name__ == '__main__': main(sys.argv[1], sys.argv[2:])
