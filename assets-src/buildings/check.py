#!/usr/bin/env python3
"""校验 public/assets/city 下的 JSON 和 GLB。python3 check.py [目录] [资产名...]；有错退出码 1"""
import json, struct, sys, os, glob
import numpy as np
D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/city'); names = sys.argv[2:] or sorted(os.path.basename(f)[:-5] for f in glob.glob(D + '/*.json'))
BIG = {'zakkyo_a', 'zakkyo_b', 'zakkyo_c'}; DENS = dict(concrete=2350, tile=2100, brick=1900, steel=7850, glass=2500, wood=600, plastic=950, car=7850, fabric=300, soil=1700, asphalt=2300); bad = 0
def glb(f):
    r = open(f, 'rb').read(); jl = struct.unpack('<I', r[12:16])[0]; J = json.loads(r[20:20 + jl]); B = r[28 + jl:]; ty = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}; nc = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)
    def a(i): x = J['accessors'][i]; v = J['bufferViews'][x['bufferView']]; return np.frombuffer(B, ty[x['componentType']], x['count'] * nc[x['type']], v['byteOffset']).reshape(-1, nc[x['type']])
    return {m['name']: ({k: a(i) for k, i in m['primitives'][0]['attributes'].items()}, a(m['primitives'][0]['indices']).reshape(-1, 3)) for m in J['meshes']}
def rmat(q): x, y, z, w = q; return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
def vol(P, I, L):
    """有符号体积和闭合误差（面积矢量和 / 总面积），不算钢筋"""
    k = L[I[:, 0]] != 12; T = P[I[k]].astype(float); n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]) / 2; ar = np.linalg.norm(n, axis=1); return np.einsum('ij,ij->i', T[:, 0], n).sum() / 3, np.linalg.norm(n.sum(0)) / max(ar.sum(), 1e-9), ar, T
for nm in names:
    J = json.load(open(f'{D}/{nm}.json')); G = glb(f'{D}/{nm}.glb'); E, W = [], []; P, Q, K = J['protos'], J['pieces'], J['links']; n = len(Q)
    for k in ('name', 'glb', 'size', 'protos', 'pieces', 'links'):
        if k not in J: E.append('缺字段 ' + k)
    for m, (a, I) in G.items():
        for k in ('POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_0'):
            if k not in a: E.append(f'{m} 缺 {k}')
        if not all(np.isfinite(v).all() for v in a.values()): E.append(m + ' 有非法数')
        l = a['TEXCOORD_1'][:, 0]
        if (l != np.round(l)).any() or l.min() < 0 or l.max() > 31: E.append(m + ' 层号越界')
        if I.max() >= len(a['POSITION']): E.append(m + ' 索引越界')
        T = a['POSITION'][I].astype(float); ar = np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1) / 2
        if (ar < 1e-10).any(): E.append(f'{m} 零面积面 {(ar < 1e-10).sum()}')
        ln = np.linalg.norm(a['NORMAL'], axis=1)
        if (abs(ln - 1) > .02).any(): E.append(m + ' 法线没归一')
    worst = 0
    for p, d in P.items():
        if d['mesh'] not in G: E.append(p + ' 缺网格'); continue
        if d['kind'] != 'glass' and not .02 < d['mass'] < 60000: E.append(f'{p} 质量离谱 {d["mass"]}')
        if min(d['half']) <= 0: E.append(p + ' 半尺寸为零')
        bv = 8 * np.prod(d['half']); rho = d['mass'] / max(bv, 1e-9)
        if d['kind'] != 'glass' and rho > DENS[d['mat']] * 1.15: W.append(f'{p} 按外接盒算密度 {rho:.0f}，偏重')
        C = d['chunks']
        if d['kind'] in ('column', 'beam', 'slab') and d['mat'] == 'concrete' and not 3 <= len(C) <= 9: E.append(f'{p} 碎块数 {len(C)}')
        if C:
            if abs(sum(c['mass'] for c in C) / d['mass'] - 1) > .01: E.append(p + ' 碎块质量和不等于整件')
            a, I = G[d['mesh']]; v0, c0, _, _ = vol(a['POSITION'], I, a['TEXCOORD_1'][:, 0]); sv, lo, hi = 0, np.full(3, 1e9), np.full(3, -1e9)
            for c in C:
                if c['mesh'] not in G: E.append('缺碎块网格 ' + c['mesh']); continue
                a, I = G[c['mesh']]; L = a['TEXCOORD_1'][:, 0]; v, cl, _, T = vol(a['POSITION'], I, L); sv += v; lo = np.minimum(lo, T.min((0, 1)) + c['pos']); hi = np.maximum(hi, T.max((0, 1)) + c['pos'])
                if cl > .02: W.append(f'{c["mesh"]} 不闭合 {cl:.3f}')
                if v <= 0: E.append(f'{c["mesh"]} 体积非正')
                if d['mat'] in ('concrete', 'tile') and not (L == 2).any(): W.append(c['mesh'] + ' 没有断面')
            if c0 < .01: worst = max(worst, abs(sv / v0 - 1)); (abs(sv / v0 - 1) > .03 and E.append(f'{p} 碎块体积和 {sv:.4f} 整件 {v0:.4f}'))
            if (abs(lo + d['half']) > .02).any() or (abs(hi - d['half']) > .02).any(): W.append(f'{p} 碎块外包和整件差 {np.round(np.maximum(abs(lo + d["half"]), abs(hi - d["half"])), 3)}')
    use = {q['p'] for q in Q}; [W.append('没用到 ' + p) for p in P if p not in use]; adj = [[] for _ in range(n)]
    for a, b, s in K:
        if not (0 <= a < n and 0 <= b < n and a != b and s > 0): E.append(f'坏连接 {a},{b},{s}'); continue
        adj[a].append(b); adj[b].append(a)
    anc = [i for i, q in enumerate(Q) if q.get('anchored')]; seen = set(anc or [0]); st = list(seen)
    while st:
        for j in adj[st.pop()]:
            if j not in seen: seen.add(j); st.append(j)
    off = [i for i in range(n) if i not in seen]; (off and E.append(f'悬空 {len(off)} 件：' + ' '.join(sorted({Q[i]["p"] for i in off})[:8])))
    # 每根柱上下都要连着
    box = [(np.array(q['t']) - (h := abs(rmat(q.get('q', [0, 0, 0, 1]))) @ P[q['p']]['half']), np.array(q['t']) + h) for q in Q]; nc = 0
    for i, q in enumerate(Q):
        if P[q['p']]['kind'] != 'column': continue
        nc += 1; up = any(box[j][0][1] >= box[i][1][1] - .05 or box[j][1][1] > box[i][1][1] + .05 for j in adj[i]); dn = any(box[j][1][1] <= box[i][0][1] + .05 for j in adj[i]) or q.get('anchored')
        if not dn or (not up and nm in BIG): E.append(f'柱 {i} {"上" if not up else "下"}端没连')
    # 拆掉底层柱子，上部必须失去支撑：只沿"承重"关系算
    tri = sum(len(G[P[q['p']]['mesh']][1]) for q in Q)
    if nm in BIG:
        if not 300 <= n <= 700: E.append(f'构件数 {n}')
        if len(P) > 60: E.append(f'原型数 {len(P)}')
        if tri > 120000: E.append(f'三角形 {tri}')
    # 刚体互相嵌入会在脱离时弹飞
    ov = 0; ovk = {}; lo = np.array([b[0] for b in box]); hi = np.array([b[1] for b in box]); S = [i for i, q in enumerate(Q) if P[q['p']]['collider'] != 'none' and P[q['p']]['kind'] in ('column', 'beam', 'slab', 'wall')]
    for a_, i in enumerate(S):
        for j in S[a_ + 1:]:
            d = np.minimum(hi[i], hi[j]) - np.maximum(lo[i], lo[j])
            if d.min() > .03: ov += 1; ovk.setdefault(tuple(sorted((Q[i]['p'], Q[j]['p']))), []).append(np.round(d, 2).tolist())
    if ovk: W.insert(0, '盒子嵌入 ' + '; '.join(f'{a}/{b} x{len(v)} {v[0]}' for (a, b), v in list(ovk.items())[:6]))
    mass = sum(P[q['p']]['mass'] for q in Q); print(f"{'错' if E else '好'} {nm:13s} 尺寸 {np.round(J['size'], 2)} 构件 {n} 原型 {len(P)} 连接 {len(K)} 固定 {len(anc)} 柱 {nc} 三角 {tri} 总重 {mass / 1000:.2f}t 碎块体积差 {worst * 100:.2f}% 嵌入 {ov} 文件 {os.path.getsize(f'{D}/{nm}.glb') / 1e6:.2f}MB")
    for e in E[:12]: print('   错误', e)
    for w in W[:8]: print('   注意', w)
    bad += bool(E)
sys.exit(1 if bad else 0)
