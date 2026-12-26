#!/usr/bin/env python3
"""校验 public/assets/city 下的 JSON 和 GLB。python3 check.py [目录] [资产名...]；有错退出码 1"""
import json, struct, sys, os, glob
import numpy as np
D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/city'); names = sys.argv[2:] or [f for f in sorted(os.path.basename(f)[:-5] for f in glob.glob(D + '/*.json')) if f not in ('tower_a0', 'tower_b0', 'tower_c0')]  # 旧楼留着做退路，不查
BIG = {'zakkyo_a', 'zakkyo_b', 'zakkyo_c'}; TOWER = {'tower_a', 'tower_b', 'tower_c'}  # 三栋大楼：柱、剪力墙、楼板都能碎，单独有一套规则
DENS = dict(concrete=2350, tile=2100, brick=1900, steel=7850, glass=2500, wood=600, plastic=950, car=7850, fabric=300, soil=1700, asphalt=2300); bad = 0
DUP = []  # 重名的网格：远处版叫“原型名_l”，原型自己要是也叫这个名，画出来就换成别人的形状
def glb(f):
    r = open(f, 'rb').read(); jl = struct.unpack('<I', r[12:16])[0]; J = json.loads(r[20:20 + jl]); B = r[28 + jl:]; ty = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8, 5120: np.int8}; nc = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)
    def a(i):
        x = J['accessors'][i]; v = J['bufferViews'][x['bufferView']]
        if v.get('byteStride') == 4 and x['componentType'] == 5120: return np.frombuffer(B, np.int8, x['count'] * 4, v['byteOffset']).reshape(-1, 4)[:, :3] / 127.
        return np.frombuffer(B, ty[x['componentType']], x['count'] * nc[x['type']], v['byteOffset']).reshape(-1, nc[x['type']])
    ns = [m['name'] for m in J['meshes']]; DUP[:] = sorted({k for k in ns if ns.count(k) > 1})
    return {m['name']: ({k: a(i) for k, i in m['primitives'][0]['attributes'].items()}, a(m['primitives'][0]['indices']).reshape(-1, 3)) for m in J['meshes']}
def rmat(q): x, y, z, w = q; return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
def vol(P, I, L):
    """有符号体积和闭合误差（面积矢量和 / 总面积），不算钢筋"""
    k = ~np.isin(L[I[:, 0]], (12, 27)); T = P[I[k]].astype(float); n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]) / 2; ar = np.linalg.norm(n, axis=1); return np.einsum('ij,ij->i', T[:, 0], n).sum() / 3, np.linalg.norm(n.sum(0)) / max(ar.sum(), 1e-9), ar, T
KEEP = {'wheel', 'can', 'sticker', 'tarp', 'foot'}  # 不碎的：轮胎、罐子、垃圾袋、盆栽、车牌、贴纸整件滚走更像真的；foot 是埋在地里的固定底座
keep = lambda p: p in KEEP or p.startswith(('bag_', 'pot_', 'plate')); CARS = ('car_',)
class Rays:
    """整件摆好后的射线：返回距离、打到的层号、是否正面、所属原型、打中点的遮蔽"""
    def __init__(s, P, Q, G, skip=()):
        from embreex import rtcore_scene as rs, mesh_construction as mc
        T, L, A, O = [], [], [], []
        for q in Q:
            d = P[q['p']]
            if d['kind'] == 'glass' or q['p'] in skip: continue
            a, I = G[d['mesh']]; V = a['POSITION'].astype(float) @ rmat(q.get('q', [0, 0, 0, 1])).T + q['t']; T.append(V[I]); L.append(a['TEXCOORD_1'][I[:, 0], 0]); c = a['COLOR_0'].astype(float); c = c / (255 if a['COLOR_0'].dtype == np.uint8 else 1); A.append(c[I][:, :, 0].mean(1)); O += [q['p']] * len(I)
        s.T, s.L, s.A, s.O = np.concatenate(T).astype(np.float32), np.concatenate(L), np.concatenate(A), np.array(O); s.N = np.cross(s.T[:, 1] - s.T[:, 0], s.T[:, 2] - s.T[:, 0]); s.sc = rs.EmbreeScene(); mc.TriangleMesh(s.sc, s.T)
    def __call__(s, o, d): h = s.sc.run(np.asarray(o, np.float32), np.asarray(d, np.float32), output=1); i = h['primID']; hit = i >= 0; f = np.zeros(len(i), bool); f[hit] = (s.N[i[hit]] * np.asarray(d)[hit]).sum(1) < 0; return h['tfar'], np.where(hit, s.L[i], -1), f, np.where(hit, s.O[i], ''), np.where(hit, s.A[i], 1), i
def looks(nm, J, G, E, W):
    """看得见的毛病：车厢实心、内壁透明、轮子里穿东西、外墙发黑"""
    P, Q = J['protos'], J['pieces']; sz = J['size']; out = ''
    if nm.startswith('car_') and 'van' not in nm:
        g = P['body']; y1 = Q[0]['t'][1] + g['half'][1]; ray = Rays(P, Q, G); L2 = sz[2] / 2; X, Z = np.meshgrid(np.linspace(-.42, .42, 7), np.linspace(-.22 * sz[2], .10 * sz[2], 9)); o = np.c_[X.ravel(), np.full(X.size, y1 * .80), Z.ravel()]; t, l, f, w, _, _ = ray(o, np.tile([0, -1., 0], (len(o), 1))); y = o[:, 1] - t; belt = .62 * y1
        if (l == 21).sum() > 2: E.append(f'座舱里往下看还有 {(l == 21).sum()} 点是车漆')
        if (y > belt - .15).mean() > .3: E.append(f'座舱里 {(y > belt - .15).mean():.0%} 的点高过窗台下 15 厘米，像实心板')
        out += f' 座舱见底 {(y < belt - .15).mean():.0%}'
    if nm in ('bus', 'train_car') or nm.startswith('car_van'):
        ray = Rays(P, Q, G, ('goods',)); yc = {'bus': 1.7, 'train_car': 2.2}.get(nm, 1.35); zs = np.linspace(-.42, .38, 9) * sz[2] if nm in ('bus', 'train_car') else [1.35]; th, ph = np.meshgrid(np.linspace(0, 2 * np.pi, 48, endpoint=False), np.linspace(-1.2, 1.2, 15)); d = np.stack([np.cos(ph) * np.cos(th), np.sin(ph), np.cos(ph) * np.sin(th)], -1).reshape(-1, 3); bad_ = n_ = 0; who = {}
        for z in zs:
            t, l, f, w, _, _ = ray(np.tile([.05, yc, z], (len(d), 1)), d); h = l >= 0; b = h & ~f & (l != 27) ; bad_ += b.sum(); n_ += h.sum()
            for x in w[b]: who[str(x)] = who.get(str(x), 0) + 1
        out += f' 车厢内壁背面 {bad_ / max(n_, 1):.2%}'; (bad_ / max(n_, 1) > .02 and E.append(f'从车厢里看，{bad_ / n_:.1%} 的射线先打到背面：{who}'))
    ws = [q for q in Q if q['p'] == 'wheel' and (nm.startswith('car_') or nm == 'bus')]
    if ws:
        h = P['wheel']['half']; n_ = 0; who = {}
        for q in Q:
            d = P[q['p']]
            if q['p'] == 'wheel' or d['kind'] == 'glass': continue
            a, I = G[d['mesh']]; V = a['POSITION'].astype(float) @ rmat(q.get('q', [0, 0, 0, 1])).T + q['t']; T = V[I]; S_ = np.concatenate([T.mean(1), *(T[:, i] * .5 + T[:, (i + 1) % 3] * .5 for i in range(3)), *(T[:, i] for i in range(3))])
            for w in ws:
                sg = np.sign(w['t'][0]); r = S_ - w['t']; m = (np.hypot(r[:, 1], r[:, 2]) < h[1] * .95) & (r[:, 0] * sg > -h[0] * .5) & (r[:, 0] * sg < h[0] * .95)
                if m.any(): n_ += m.sum(); who[q['p']] = who.get(q['p'], 0) + int(m.sum())
        n_ > 3 and E.append(f'轮子里有别的件：{who}')
    if nm in BIG:
        ray = Rays(P, Q, G); w, h, dd = sz; blk = 0; pts = 0; who = {}
        for ax, sg in ((0, 1), (0, -1), (2, 1), (2, -1)):
            u = np.arange(-(dd if ax == 0 else w) / 2 + .02, (dd if ax == 0 else w) / 2, .04); v = np.arange(.6, h - 1, .25); U, V = np.meshgrid(u, v); o = np.zeros((U.size, 3)); o[:, ax] = sg * 30; o[:, 2 - ax] = U.ravel(); o[:, 1] = V.ravel(); d = np.zeros_like(o); d[:, ax] = -sg; t, l, f, k, a, i = ray(o, d); bk = (l >= 0) & (a < .1) & ~np.isin(l, (20, 2)) & (30 - t > (w if ax == 0 else dd) / 2 - 1.); blk += bk.sum() * .01; pts += len(o)
            for x in k[bk]: who[str(x)] = who.get(str(x), 0) + 1
        out += f' 外墙发黑 {blk:.2f} 平米'; (blk > 1.2 and W.append(f'外墙遮蔽低于 0.1 的面积 {blk:.2f} 平米：{who}'))
    return out
for nm in names:
    J = json.load(open(f'{D}/{nm}.json')); G = glb(f'{D}/{J["glb"]}'); E, W = [], []; P, Q, K = J['protos'], J['pieces'], J['links']; n = len(Q); new = nm in TOWER
    DUP and E.append(f'网格重名 {DUP}')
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
    worst = 0; ovc = []
    for p, d in P.items():
        if d['mesh'] not in G: E.append(p + ' 缺网格'); continue
        if d['kind'] != 'glass' and not .02 < d['mass'] < 60000: E.append(f'{p} 质量离谱 {d["mass"]}')
        if min(d['half']) <= 0: E.append(p + ' 半尺寸为零')
        bv = 8 * np.prod(d['half']); rho = d['mass'] / max(bv, 1e-9)
        if d['kind'] != 'glass' and rho > DENS[d['mat']] * 1.15: W.append(f'{p} 按外接盒算密度 {rho:.0f}，偏重')
        C = d['chunks']
        if d['kind'] in ('column', 'beam', 'slab', 'core' if new else '') and d['mat'] == 'concrete' and not 3 <= len(C) <= 9: E.append(f'{p} 碎块数 {len(C)}')
        if d['kind'] != 'glass' and not keep(p) and not (1 if d['mat'] in ('steel', 'car', 'plastic', 'fabric', 'wood') else 2) <= len(C) <= 9: E.append(f'{p} 没有预切碎块（{d["mat"]}，{len(C)} 块）')
        if d.get('lod') and d['lod'] not in G: E.append(p + ' 缺远处网格')
        if len(C) > 1 and d['mat'] in ('concrete', 'tile', 'brick'):
            c0_, h_ = np.array([c['pos'] for c in C]), np.array([c['half'] for c in C]); vb = 8 * h_.prod(1); r_ = vb.sum() / max(bv, 1e-9); mx = max(np.prod(np.maximum(np.minimum(c0_[i] + h_[i], c0_[j] + h_[j]) - np.maximum(c0_[i] - h_[i], c0_[j] - h_[j]), 0)) / min(vb[i], vb[j]) for i in range(len(C)) for j in range(i)); ovc.append((p, r_, mx))
        if C:
            if abs(sum(c['mass'] for c in C) / d['mass'] - 1) > .01: E.append(p + ' 碎块质量和不等于整件')
            a, I = G[d['mesh']]; v0, c0, _, _ = vol(a['POSITION'], I, a['TEXCOORD_1'][:, 0]); sv, lo, hi = 0, np.full(3, 1e9), np.full(3, -1e9)
            for c in C:
                if c['mesh'] not in G: E.append('缺碎块网格 ' + c['mesh']); continue
                a, I = G[c['mesh']]; L = a['TEXCOORD_1'][:, 0]; v, cl, _, T = vol(a['POSITION'], I, L); sv += v; lo = np.minimum(lo, T.min((0, 1)) + c['pos']); hi = np.maximum(hi, T.max((0, 1)) + c['pos'])
                hard = d['mat'] in ('concrete', 'tile', 'brick')
                if cl > .02 and hard: W.append(f'{c["mesh"]} 不闭合 {cl:.3f}')
                if v <= 0 and hard: E.append(f'{c["mesh"]} 体积非正')
                if d['mat'] in ('concrete', 'tile') and not (L == 2).any(): W.append(c['mesh'] + ' 没有断面')
            if c0 < .01 and d['mat'] in ('concrete', 'tile', 'brick'): worst = max(worst, abs(sv / v0 - 1)); (abs(sv / v0 - 1) > .03 and E.append(f'{p} 碎块体积和 {sv:.4f} 整件 {v0:.4f}'))
            df = np.maximum(abs(lo + d['half']), abs(hi - d['half']))
            if (df > (.02 if hard else .30)).any(): W.append(f'{p} 碎块外包和整件差 {np.round(df, 3)}')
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
        if not dn or (not up and (nm in BIG or new)): E.append(f'柱 {i} {"上" if not up else "下"}端没连')
    # 拆掉底层柱子，上部必须失去支撑：只沿"承重"关系算
    tri = sum(len(G[P[q['p']]['mesh']][1]) for q in Q)
    if nm in BIG:
        if not 300 <= n <= 700: E.append(f'构件数 {n}')
        if len(P) > 60: E.append(f'原型数 {len(P)}')
        if tri > 120000: E.append(f'三角形 {tri}')
    if new:
        far = sum(len(G[P[q['p']].get('lod', P[q['p']]['mesh'])][1]) for q in Q)
        for k, v, m in (('构件数', n, 3000), ('原型数', len(P), dict(tower_a=211, tower_b=169, tower_c=137)[nm]), ('近处三角形', tri, 300000), ('远处三角形', far, 100000)):  # 原型数比旧楼最多多 30 种
            if v > m: E.append(f'{k} {v}，上限 {m}')
        S_ = {(a, b): s for a, b, s in K}; ln = lambda i, j: S_.get((i, j), S_.get((j, i), 0)); cnt = {}; weak = {}
        for i, q in enumerate(Q):
            k = P[q['p']]['kind']; fl = q['floor'] % 100
            if q.get('anchored') and (fl or k != 'slab'): E.append(f'{q["p"]} 在 {q["floor"]} 层钉死了，只有贴地的板能钉')
            if k not in ('column', 'core'): continue
            cnt[fl] = cnt.get(fl, 0) + 1; a, b = box[i]; up = sum(ln(i, j) for j in adj[i] if box[j][1][1] > b[1] + 5e-4 and box[j][0][1] > b[1] - .25); dn = sum(ln(i, j) for j in adj[i] if box[j][0][1] < a[1] - 5e-4 and box[j][1][1] < a[1] + .05)
            for w_, v in (('上', up), ('下', dn)):
                if v < 150: weak[(q['p'], w_)] = min(v, weak.get((q['p'], w_), 1e9))
        cnt or E.append('没有柱也没有剪力墙'); [E.append(f'{p} {w_}端只连着 {v:.0f} 千牛') for (p, w_), v in weak.items()]; [E.append(f'第 {f} 层柱加剪力墙只有 {cnt.get(f, 0)}') for f in range(max(cnt, default=-1) + 1) if cnt.get(f, 0) < 3]
        bp = {q['floor'] % 100 for q in Q if q['p'].startswith('bp_')}; miss = [f for f in cnt if f not in bp]; miss and E.append(f'后区没有隔墙的楼层 {sorted(miss)}')
        for p, d in P.items():
            if d['kind'] == 'slab' and d['mat'] == 'concrete' and not p.startswith('slab'): E.append(f'楼板 {p} 的名字要以 slab 开头')
        for p in sorted({q['p'] for q in Q if q['floor'] >= 100}):  # 塌楼时屋里全露出来，家具的远处版必须真省
            d = P[p]; t0 = len(G[d['mesh']][1]); t1 = len(G[d.get('lod', d['mesh'])][1])
            if d['kind'] == 'prop' and not p.startswith(('ceil', 'lift')) and t0 >= 40 and 2 * np.linalg.norm(d['half']) >= 1. and t1 > t0 / 4: E.append(f'{p} 远处版 {t1} 面，近处 {t0}，超过四分之一')
    # 刚体互相嵌入会在脱离时弹飞
    ov = 0; ovk = {}; lo = np.array([b[0] for b in box]); hi = np.array([b[1] for b in box]); S = [i for i, q in enumerate(Q) if P[q['p']]['collider'] != 'none' and P[q['p']]['kind'] in ('column', 'beam', 'slab', 'wall')]
    for a_, i in enumerate(S):
        for j in S[a_ + 1:]:
            d = np.minimum(hi[i], hi[j]) - np.maximum(lo[i], lo[j])
            if d.min() > .03: ov += 1; ovk.setdefault(tuple(sorted((Q[i]['p'], Q[j]['p']))), []).append(np.round(d, 2).tolist())
    ss = {k: v for k, v in ovk.items() if new and all(P[p]['kind'] == 'slab' and P[p]['mat'] == 'concrete' for p in k)}; ss and E.append('楼板压着楼板 ' + '; '.join(f'{a}/{b} x{len(v)} {v[0]}' for (a, b), v in ss.items()))
    if ovk: W.insert(0, '盒子嵌入 ' + '; '.join(f'{a}/{b} x{len(v)} {v[0]}' for (a, b), v in list(ovk.items())[:6]))
    [W.append(f'{p} 碎块盒重叠 {m:.0%}，盒体积和 {r:.2f} 倍') for p, r, m in ovc if m > .4 or r > 1.5]; extra = looks(nm, J, G, E, W); low = sum(len(G[P[q['p']].get('lod', P[q['p']]['mesh'])][1]) for q in Q)
    mass = sum(P[q['p']]['mass'] for q in Q); print(f"{'错' if E else '好'} {nm:13s} 尺寸 {np.round(J['size'], 2)} 构件 {n} 原型 {len(P)} 连接 {len(K)} 固定 {len(anc)} 柱 {nc} 三角 {tri} 远处 {low} 总重 {mass / 1000:.2f}t 碎块体积差 {worst * 100:.2f}% 嵌入 {ov} 文件 {os.path.getsize(f'{D}/{J["glb"]}') / 1e6:.2f}MB{extra}")
    for e in E[:12]: print('   错误', e)
    for w in W[:8]: print('   注意', w)
    bad += bool(E)
sys.exit(1 if bad else 0)
