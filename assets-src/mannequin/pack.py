"""打包：build 出来的 work/rec_<配方>.pkl（没有就用 grey_）→ pub/{dummies.json,dummies.bin,weave.webp,nil.glb,p_*.json}。检查不过就报错退出。
rec = dict(height, parts={件号: [L0, L1, L2 网格]}, frags=[(件号, 第几块, 网格)], clear={件号: 网格}, surf={区名: 做法名}, outfit)"""
import numpy as np, json, pickle, os, sys, struct, glob
from recipes import RECIPES, SURF, ZONE, PART
from palettes import rows_for, ALL, SURFS
W = '/content/mqb/work/'; PUB = '/content/mqb/pub/'; SC = 2.2 / 32767; LIM = (14000, 2400, 600)
V, N, U, Z, I = [], [], [], [], []; nv = ni = 0; out = []; warn = []; err = []
def put(m, mir):
    """放一段，返回索引区间"""
    global nv, ni
    if m is None or not len(m['t']): return [ni, 0]
    v, n, t = m['v'], m['n'], m['t']
    if mir: v = v * [-1, 1, 1]; n = n * [-1, 1, 1]; t = t[:, ::-1]
    qv = np.round(v / SC); a = np.linalg.norm(np.cross(qv[t[:, 1]] - qv[t[:, 0]], qv[t[:, 2]] - qv[t[:, 0]]), axis=1); t = t[a > 0]
    if np.abs(qv).max() > 32767: err.append('坐标越界 %.3f' % np.abs(v).max()); qv = np.clip(qv, -32767, 32767)
    uv = m['uv']; uv = uv - np.floor(uv.min(0) / 1.) if len(uv) else uv
    if uv.max() > 4: warn.append('uv 超过 4 米 %.2f' % uv.max())
    key = np.c_[qv, np.round(n * 127), np.round(uv * 4096), np.round(m['z'] * [1, 255, 255])]; u, r = np.unique(key, axis=0, return_index=True); inv = np.unique(key, axis=0, return_inverse=True)[1].ravel(); t = inv[t]; q = np.c_[qv, n * 127, uv, m['z']][r]
    used, inv2 = np.unique(t, return_inverse=True); t = inv2.reshape(-1, 3); q = q[used]
    # 按首次出现重排顶点，读取更连续
    o = np.unique(t.ravel(), return_index=True)[1]; od = np.argsort(o); rk = np.empty(len(od), int); rk[od] = np.arange(len(od)); t = rk[t]; q = q[od]
    V.append(np.c_[q[:, :3], np.zeros(len(q))].astype('<i2')); N.append(np.c_[np.clip(np.round(q[:, 3:6]), -127, 127), np.zeros(len(q))].astype('i1')); U.append(np.round(np.clip(q[:, 6:8] / 4, 0, 1) * 65535).astype('<u2')); Z.append(np.c_[q[:, 8], np.clip(q[:, 9:11], 0, 1) * 255, np.zeros(len(q))].round().astype('u1')); I.append((t + nv).astype('<u4')); s = [ni, len(t) * 3]; nv += len(q); ni += len(t) * 3; return s
SW = {5: 6, 6: 5, 7: 8, 8: 7}; r3 = lambda a, k=4: [round(float(x), k) for x in a]
MASS = {0: 2., 1: 3.6, 2: 1.6, 3: 3.6, 4: .9, 5: .7, 6: .7}; TOUGH = {0: 3, 1: 2.2, 2: 1., 3: 2., 4: .95, 5: .9, 6: .9}; NM = {v: k for k, v in PART.items()}; LINK = {(0, 1): 1.5, (1, 2): .8, (1, 3): 2, (3, 4): .8, (3, 5): .5, (3, 6): .5, (5, 7): .1, (6, 8): .1}
def bounds(m, tight=1.):
    v = m['v'][np.unique(m['t'])]; lo, hi = np.percentile(v, 1, axis=0), np.percentile(v, 99, axis=0); c = (lo + hi) / 2; h = np.maximum((hi - lo) / 2, .006); return c, h
os.makedirs(PUB, exist_ok=True); [os.remove(f) for f in glob.glob(PUB + 'p_*.json')]; stat = []
for R in RECIPES:
    src = R.get('of', R['id']); keep = (nv, ni, [len(L) for L in (V, N, U, Z, I)]); f = W + f'rec_{src}.pkl' if R['id'] != 'r32' else W + 'rec_r32.pkl'
    if not os.path.exists(f) or '--grey' in sys.argv: f = f.replace('rec_', 'grey_')
    d = pickle.load(open(f, 'rb')); mir = R['mirror']; P = {}; fl = 'grey' not in f
    for k, l in d['parts'].items(): P[SW.get(k, k) if mir else k] = l
    ks = sorted(P); lod = {k: [] for k in ks}; whole = []
    for L in range(3):
        a = ni
        for k in ks: lod[k].append(put(P[k][L], mir))
        whole.append([a, ni - a])
        if L == 1 and d.get('mid') is not None: whole[-1] = put(d['mid'], mir) # 中级整着看是另一个外壳，见 mid.py
        n = whole[-1][1] // 3
        if n > LIM[L]: warn.append(f"{R['id']} L{L} 三角形 {n} 超过 {LIM[L]}")
    parts, pieces, protos = [], [], {}; idx = {}; mk_ = R['body'] == 'm'; frs = []
    for k in ks:
        m = P[k][0]; c, h = bounds(m)
        if mir: c = c * [-1, 1, 1]
        v = m['v'][np.unique(m['t'])] * ([-1, 1, 1] if mir else [1, 1, 1]); rr = np.linalg.norm(v - c, axis=1).max(); idx[k] = len(parts); parts.append(dict(i=k, lod=lod[k], c=r3(c), r=round(float(rr) + .003, 3)))
        ch = []
        for of, j, fm in sorted(d['frags'], key=lambda q: (q[0], q[1])):
            of_ = SW.get(of, of) if mir else of
            if of_ != k: continue
            fc, fh = bounds(fm)
            if mir: fc = fc * [-1, 1, 1]
            fv = fm['v'] * ([-1, 1, 1] if mir else [1, 1, 1]); frs.append(dict(of=k, k=j, range=put(fm, mir), c=r3(fc), r=round(float(np.linalg.norm(fv - fc, axis=1).max()) + .003, 3))); ch.append((fc, fh, len(fm['t'])))
            if len(fm['t']) > 500: warn.append(f"{R['id']} 碎块 {len(fm['t'])} 面超过 500")
        ms = MASS[k] * (1.2 if mk_ and k else 1) if k < 7 else d.get('pmass', {}).get(SW[k] if mir else k, .6); kind = 'prop'; mat = 'steel' if k == 0 else 'plastic' if k < 7 else d.get('pmat', {}).get(SW[k] if mir else k, 'fabric'); tg = TOUGH[k] if k < 7 else d.get('ptough', {}).get(SW[k] if mir else k, .5); vol = sum(np.prod(q[1]) for q in ch) or 1
        protos[NM[k]] = dict(mesh='nil', kind=kind, mat=mat, half=r3(h), mass=round(ms, 3), toughness=tg, collider='box', chunks=[dict(mesh='nil', pos=r3(q[0] - c), half=r3(q[1]), mass=round(ms * float(np.prod(q[1]) / vol), 3)) for q in ch]); pieces.append(dict(p=NM[k], t=r3(c), floor=0))
    cl = [dict(part=SW.get(k, k) if mir else k, range=put(m, mir)) for k, m in d.get('clear', {}).items() if len(m['t'])]
    links = [[idx[a], idx[b], s] for (a, b), s in LINK.items() if a in idx and b in idx]; allv = np.vstack([P[k][0]['v'] for k in ks]); size = r3(np.ptp(allv, axis=0) + .02, 3)
    json.dump(dict(name='p_' + R['id'], glb='..\\mannequin\\nil.glb', size=size, protos=protos, pieces=pieces, links=links), open(PUB + f"p_{R['id']}.json", 'w'), separators=(',', ':'))
    for a, b in zip(parts, pieces):
        if a['c'] != b['t']: err.append(R['id'] + ' 件心不一致')
    if len(frs) != 7: warn.append(f"{R['id']} 碎块 {len(frs)} 块")
    sf = [0] * 12
    for z, s in dict(SURFS[R['outfit']], **d.get('surf', {})).items(): sf[ZONE[z]] = SURF[s]
    rec = dict(id=R['id'], body=R['body'], pose=R['pose'], outfit=R['outfit'], mirror=mir, height=round(float(d['height']), 3), proxy='p_' + R['id'], whole=whole, parts=parts, frags=frs, surf=sf, palettes=rows_for(R['outfit']))
    if cl: rec['clear'] = cl
    if mir and src != R['id']: # 镜像版不存第二份，载入时从正版翻出来（load.ts）
        nv, ni = keep[:2]; [L.__delitem__(slice(n, None)) for L, n in zip((V, N, U, Z, I), keep[2])]; rec['of'] = src; rec['whole'] = []; rec.pop('clear', None); [p.update(lod=[]) for p in parts]; [q.update(range=[0, 0]) for q in frs]
    out.append(rec); stat.append((R['id'], '真' if fl else '灰', *[w[1] // 3 for w in whole], sum(x['range'][1] // 3 for x in frs), sum(x['range'][1] // 3 for x in cl)))
B = b''; sec = {}
for nme, a in (('position', V), ('normal', N), ('uv', U), ('zone', Z), ('index', I)): a = np.vstack(a); B += b'\0' * (-len(B) % 4); sec[nme] = [len(B), int(a.size)]; B += a.tobytes()
ix = np.vstack(I).ravel(); 
if ix.max() >= nv or len(ix) != ni: err.append('索引越界')
open(PUB + 'dummies.bin', 'wb').write(B); from weave import TILE
json.dump(dict(version=1, sections=sec, scale=SC, palettes=ALL, tile=TILE, recipes=out), open(PUB + 'dummies.json', 'w'), separators=(',', ':'))
# 空网格：三个重合的点
bn = struct.pack('<9f3H2x', *([0.] * 9), 0, 0, 0); g = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(name='nil', mesh=0)], meshes=[dict(name='nil', primitives=[dict(attributes=dict(POSITION=0, NORMAL=2), indices=1)])], buffers=[dict(byteLength=len(bn) + 36)], bufferViews=[dict(buffer=0, byteOffset=0, byteLength=36), dict(buffer=0, byteOffset=36, byteLength=6), dict(buffer=0, byteOffset=44, byteLength=36)], accessors=[dict(bufferView=0, componentType=5126, count=3, type='VEC3', min=[0, 0, 0], max=[0, 0, 0]), dict(bufferView=1, componentType=5123, count=3, type='SCALAR'), dict(bufferView=2, componentType=5126, count=3, type='VEC3')]); bn += struct.pack('<9f', *([0, 1, 0] * 3)); js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
open(PUB + 'nil.glb', 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(bn)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bn), 0x004E4942) + bn)
print('配方 真/灰 L0 L1 L2 碎块 透明'); [print(*s) for s in stat]; print('顶点', nv, '三角形', ni // 3, 'bin %.2f MB' % (len(B) / 1e6), 'json %.0f KB' % (os.path.getsize(PUB + 'dummies.json') / 1e3), '替身最大 %.1f KB' % max(os.path.getsize(p) / 1e3 for p in glob.glob(PUB + 'p_*.json')))
[print('提醒', w) for w in dict.fromkeys(warn)]
if err: print('错误', *dict.fromkeys(err), sep='\n'); sys.exit(1)
print('检查通过')
