"""进全城构件批次要占多少顶点、索引：原型、远处版、按楼层并好的整块（近、远各一）、碎块。python3 verts.py [资产名...]，不写就是车站全部。
换下来的 train_car 也列出来。算法照 src/destruction/view.ts 的 prep()。"""
import collections, glob, json, os, struct, sys
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/'); N = sys.argv[1:] or sorted(os.path.basename(f)[:-5] for f in glob.glob(R + 'station/*.json') if 'patch' not in f) + ['train_car']; T = [0, 0]
def size(n):
    d = 'station/' if n.startswith(('st_', 'train_st')) else 'city/'; J = json.load(open(R + d + n + '.json')); b = open(R + d + J['glb'].replace('\\', '/').split('/')[-1], 'rb').read(); g = json.loads(b[20:20 + struct.unpack('<I', b[12:16])[0]])
    M = {m['name']: (g['accessors'][m['primitives'][0]['attributes']['POSITION']]['count'], g['accessors'][m['primitives'][0]['indices']]['count']) for m in g['meshes']}; P = J['protos']; o = dict(原型=[0, 0], 远处=[0, 0], 整块=[0, 0], 碎块=[0, 0]); cells = collections.defaultdict(list)
    def add(k, m): o[k][0] += M[m][0]; o[k][1] += M[m][1]
    for p in P.values():
        if p['mat'] == 'glass' or p['kind'] == 'glass': continue
        add('原型', p['mesh']); p.get('lod') and add('远处', p['lod']); [add('碎块', c['mesh']) for c in p['chunks']]
    for q in J['pieces']:
        p = P[q['p']]
        if p['mat'] != 'glass' and p['kind'] != 'glass': cells[q['floor']].append(p)
    for L in cells.values():
        if len(L) > 1: [(add('整块', p['mesh']), add('整块', p.get('lod') or p['mesh'])) for p in L]
    return o
for n in N:
    o = size(n); v, i = (sum(x[k] for x in o.values()) for k in (0, 1)); print(f"{n:12s} 顶点 {v / 1000:6.1f}k 索引 {i / 1000:6.1f}k  " + ' '.join(f"{k} {x[0] / 1000:.1f}" for k, x in o.items()))
    if n != 'train_car': T[0] += v; T[1] += i
print(f'车站合计 {T[0] / 1000:.0f}k 顶点，{T[1] / 1000:.0f}k 索引')
