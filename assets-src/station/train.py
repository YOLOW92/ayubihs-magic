"""电车 train_st：几何全部来自 rail.py 的 train_car（外皮、内饰、窗、转向架），这里只重新分件：
车体从四大截改成地板、车顶、侧墙、车头，各自一个盒子，中间是空的，人能走进去，碎块也能飞进去；
+X 一侧（摆放时转 180 度，正好朝站台）四个门各拆成左右两扇，每扇单独占一个楼层号（10 到 17，玻璃 20 到 27），运行时才能单独滑。原点在轨面，沿 Z，+Z 是车头。"""
from common import *
import rail
FL, TOPY, CABZ = 1.135, 3.02, 8.10; DZ = [-7.4, -2.47, 2.47, 7.4]; SEG = ('seg_b', 'seg_mb', 'seg_ma', 'seg_a'); ZC = (-7.39, -2.46, 2.46, 7.39)

def crush(*a):
    """压瘪的碎块再减到四成面：里外两层皮加座椅，不减的话一节车的碎块就要七万个顶点"""
    f = crushbox(*a)
    def fn(p, r):
        f(p, r)
        for c in p.chunks:
            n = sum(len(q.A) - 2 for q in c['faces'])
            if n > 260: k = [q for q in c['faces'] if q.lay == SIGN]; c['faces'] = k + decim([q for q in c['faces'] if q.lay != SIGN], int(max(220, n * .36)), 2 * float(np.linalg.norm(p.half)))
    return fn
class Car(Asset):
    def bake(s, *a, **k):
        """车厢里灯光本来就匀：地板、墙板、顶板给定值，不留一格一格的明暗，也不盖脏污噪点（那一层是给街上的墙用的）"""
        super().bake(*a, **k)
        for p in s.protos.values():
            if p.kind == 'glass' or not p.name.startswith(('floor', 'roof', 'w', 'end_')): continue
            for f in p.faces():
                P = f.A[:, :3] + p.c; m = P.mean(0)
                if abs(m[0]) > 1.352 or not FL - .02 < m[1] < 3.56 or abs(m[2]) > 9.8 or f.lay in LAMPY or f.tag == 'gap': continue
                base = {CAR: .25, PLASTIC: .20, FABRIC: .10}.get(f.lay, .14); n = f.A[0, 4]; flat = f.lay in (CAR, PLASTIC) and np.ptp(f.A[:, 1]) + np.ptp(f.A[:, 2]) > .5 or m[1] < FL + .02
                f.A[:, 9] = .03 if m[1] > FL + .3 else .10; f.A[:, 11] = 0
                if flat: f.A[:, 8] = .86; f.A[:, 10] = base + (.05 if n > .5 else 0) - .05 * np.clip((1.9 - P[:, 1]) / .8, 0, 1) * (abs(n) < .5)
                else: f.A[:, 8] = np.maximum(f.A[:, 8], .6); f.A[:, 10] = np.clip(f.A[:, 10], base * .7, .3)
def train_st():
    R = rail.train_car(); A = Car('train_st'); A.dirt, A.light, A.cap, A.lamps, A.lights, A.size = R.dirt, R.light, R.cap, R.lamps, R.lights, R.size
    A.weld = True   # 同一处的顶点取一样的明暗，地板、墙板不再一格亮一格暗
    for p in R.protos.values():   # 车厢里的白墙板、隔板原来用塑料层，有颗粒，看着像石灰墙：换成光滑的烤漆层
        for c in p.comps:
            for f in c.f:
                if f.lay == PLASTIC and abs(f.seed - sd(0)) < 1e-6: f.lay = CAR
    # 车头方向幕：原来小格是公交线路"環07"，大格是"急行 月見台"；这趟是各停，小格换"各停"、大格只留"月見台"
    U = lambda x, y: (ATLAS['h_led'][0] + (ATLAS['h_led'][2] - ATLAS['h_led'][0]) * x, ATLAS['h_led'][1] + (ATLAS['h_led'][3] - ATLAS['h_led'][1]) * y); (u0, v0), (um, vm), (u1, v1) = U(0, 0), U(.5, .5), U(1, 1)
    for n in ('seg_a', 'seg_b'):
        for c in R.protos[n].comps:
            for f in c.f:
                if f.lay != SIGN or abs(f.A[:, 5]).min() < .9 or not (f.A[:, 6].min() > u0 - 1e-4 and f.A[:, 6].max() < u1 + 1e-4 and f.A[:, 7].min() > v0 - 1e-4 and f.A[:, 7].max() < v1 + 1e-4): continue
                if f.A[:, 7].max() < vm + 1e-4: f.A[:, 6] = u0 + (f.A[:, 6] - u0) / .165 * .19; f.A[:, 7] += vm - v0
                elif f.A[:, 6].min() > u0 - 1e-4: a, b = f.A[:, 6].min(), f.A[:, 6].max(); f.A[:, 6] = U(.62, 0)[0] + (f.A[:, 6] - a) / (b - a) * (u1 - U(.62, 0)[0])
    raw = lambda n: [c.xf(t=R.protos[n].c) for c in R.protos[n].comps]; G = {}
    def key(k, c):
        if c[1] > TOPY: return f'roof{k}'
        if c[1] < FL: return f'floor{k}'
        if abs(c[2]) > CABZ or k == 0 and c[2] < DZ[0] or k == 3 and c[2] > DZ[3]: return 'end_f' if c[2] > 0 else 'end_b'
        return f'w{"r" if c[0] > 0 else "l"}{k}{"a" if c[2] < DZ[k] else "b"}'
    planes = lambda k: [(np.array([0, 1., 0]), TOPY), (np.array([0, 1., 0]), FL), (np.array([0, 0, 1.]), DZ[k])] + ([(np.array([0, 0, 1.]), math.copysign(CABZ, DZ[k]))] if k in (0, 3) else [])
    for k, n in enumerate(SEG):
        for c in raw(n):
            P = c.pts(); lo, hi = P.min(0), P.max(0)
            if max(hi[2], -lo[2]) > 9.92: c.body = False   # 车钩伸在外面，不算进碰撞盒，不然两节车互相顶
            big = (hi - lo).max() > 1.0 or not c.body
            if c.convex or not big: G.setdefault(key(k, (lo + hi) / 2), []).append(c); continue
            fs = c.f
            for nn, o in planes(k): fs = splitf(fs, nn, [o])
            q = {}
            for f in fs: q.setdefault(key(k, f.A[:, :3].mean(0) - (0, 1e-4, 0) if f.A[0, 4] > .9 and abs(f.A[:, 1].mean() - FL) < .02 else f.A[:, :3].mean(0)), []).append(f)
            for m, L_ in q.items(): t = Comp(L_, False, c.body); t.thin = c.thin; G.setdefault(m, []).append(t)
    # 质量按原来四截分：地板 2900、车顶 900、侧墙 350、车头 1100
    M = {'f': 2900, 'r': 900, 'w': 350, 'e': 1100}; KD = {'f': 'core', 'r': 'slab', 'w': 'wall', 'e': 'core'}; ids = {}
    for n in sorted(G):
        c = n[0]; cu = {'f': (.0,), 'r': (.0,), 'w': (), 'e': (.0,)}[c]; ax = (0, .05, 1) if c != 'e' else (1, .1, 0)
        A.proto(n, KD[c], 'steel', G[n], {'f': 3., 'r': 1.8, 'w': 1.6, 'e': 2.6}[c], 'box', 2, mass=M[c], brk=crush(ax, cu, None, {'f': .05, 'r': .09, 'w': .08, 'e': .10}[c], {'f': .05, 'r': .16, 'w': .10, 'e': .26}[c], 1.1)); ids[n] = A.put(n)
    L = lambda a, b, k: a in ids and b in ids and A.link(ids[a], ids[b], k)
    for k in range(4):
        L(f'floor{k}', f'floor{k + 1}', 260); L(f'roof{k}', f'roof{k + 1}', 170)
        for s in 'lr':
            for e in 'ab': L(f'floor{k}', f'w{s}{k}{e}', 130); L(f'roof{k}', f'w{s}{k}{e}', 90)
            L(f'w{s}{k}b', f'w{s}{k + 1}a', 80)
    for e, k in (('end_f', 3), ('end_b', 0)): L(e, f'floor{k}', 180); L(e, f'roof{k}', 100); [L(e, f'w{s}{k}{"b" if k else "a"}', 60) for s in 'lr']
    near = lambda k, s, z: next(n for n in (f'w{s}{k}{"a" if z < DZ[k] else "b"}', f'floor{k}') if n in ids)
    at = lambda z: 0 if z < -4.925 else 1 if z < 0 else 2 if z < 4.925 else 3
    # 窗、车头玻璃、空调、受电弓、车底、转向架：原型照搬，重新连。靠轨道一侧的窗和门玻璃每截并成一件：整车要控制在 60 件以内，
    # 再多破坏模块摆放时会把它当成一大片楼，把旁边睡着的件（下一节车、栅栏）全叫醒
    for n in ('g_w', 'bogie', 'aircon', 'panto', 'under', 'door'): A.protos[n] = R.protos[n]
    GL = {k: [] for k in range(4)}; GE = {'end_f': raw('g_endf'), 'end_b': raw('g_endb')}
    for q in R.pieces:
        n, z = q['p'], q['t'][2]; s = 'r' if q['t'][0] > 0 else 'l'; k = at(z)
        if n in SEG or n in ('door', 'g_door') and s == 'r' or n in ('g_endf', 'g_endb'): continue
        if n in ('g_w', 'g_c', 'g_door') and (s == 'l' or n == 'g_c'): (GL[k] if s == 'l' else GE['end_f' if z > 0 else 'end_b']).extend(c.xf(q['R'], q['t'] - q['R'] @ R.protos[n].c) for c in raw(n)); continue
        A.pieces.append(dict(q, floor=0)); i = len(A.pieces) - 1
        if n == 'g_w': A.link(ids[near(k, s, z)], i, 1.)
        elif n == 'door': A.link(ids[f'floor{k}'], i, 8); A.link(ids[f'roof{k}'], i, 6)
        elif n == 'bogie': A.link(ids[f'floor{k}'], i, 90)
        elif n == 'aircon': A.link(ids[f'roof{k}'], i, 20)
        elif n == 'panto': A.link(ids['roof3'], i, 5)
        elif n == 'under': A.link(ids['floor1'], i, 30); A.link(ids['floor2'], i, 30)
    for k, c in GL.items(): A.proto(f'gl{k}', 'glass', 'glass', c, .1, 'none'); i = A.put(f'gl{k}'); [A.link(ids[m], i, 1.) for m in (f'wl{k}a', f'wl{k}b') if m in ids]
    for n, c in GE.items(): A.proto('g_' + n, 'glass', 'glass', c, .1, 'none'); A.link(ids[n], A.put('g_' + n), 1.)
    # 临站台一侧：门板从中缝切成两扇，压薄一点，滑开时正好藏进侧墙两层皮中间；门边补一条胶
    D, GD = raw('door'), raw('g_door'); xm = float(R.protos['door'].c[0]); e = np.array([0, 0, 1.])
    def leaf(cs, s, rubber):
        out = []
        for c in cs:
            fs = [Face(a, f.lay, f.seed, f.tag, f.hide) for f in c.f for a in (clip(f.A, e * -s, 0.)[0],) if a is not None]
            if fs: t = Comp(fs, False, c.body); t.thin = c.thin; out.append(t)
        if rubber: out.append(box(xm - .030, xm + .026, FL + .01, 3.0, 0, s * .012, RUBBER, 0, seed=.5))
        return [t.xf(t=(-xm, 0, 0)).xf(sc=np.array([.74, 1., 1.])).xf(t=(xm, 0, 0)) for t in out]
    for s, nm in ((-1, 'a'), (1, 'b')):
        A.proto('door_' + nm, 'prop', 'car', leaf(D, s, True), .8, 'box', 2, mass=48, bend=26); A.proto('g_door_' + nm, 'glass', 'glass', leaf(GD, s, False), .1, 'none')
    for i, dc in enumerate(DZ):
        for j, nm in enumerate('ab'):
            a = A.put('door_' + nm, (0, 0, dc), 0, 10 + i * 2 + j); g = A.put('g_door_' + nm, (0, 0, dc), 0, 20 + i * 2 + j); A.link(ids[f'floor{i}'], a, 6); A.link(ids[f'roof{i}'], a, 4); A.link(a, g, 1.)
    # 远处版：通用的减面会把薄薄两层皮揉没，25 米外车身就透了。外皮、地板、顶板原样留着，座椅换成六面体，拉手、立杆、小件不画
    def low(p):
        o = []
        for c in p.comps:
            P = c.pts(); d = (P.max(0) - P.min(0)); hot = any(f.A[:, 10].max() > .5 and f.lay in LAMPY for f in c.f)
            if c.convex and all(f.tag in DIRS or isinstance(f.tag, tuple) for f in c.f if not f.hide): (d.max() > .5 and np.sort(d)[1] > .12 or hot) and o.extend(lodbox(c))
            elif c.body and d.max() > .8: o += [f.copy() for f in c.f if not f.hide and f.lay != REBAR]
        return o or None
    for n in A.protos:
        if n.startswith(('floor', 'roof', 'w', 'end_', 'door')): A.protos[n].lowf = low
    # 车身各件各占一个楼层号，不让破坏模块再并一份整块：每件只用一次，并了等于整车几何多存一遍（六万个顶点）
    for i, q in enumerate(q for q in A.pieces if q['floor'] == 0): q['floor'] = 30 + i
    A.extra = dict(slide=.62); return A
if __name__ == '__main__':
    save(train_st(), 6, tuple(range(10, 100)))
    # 两头车顶的碰撞盒把空调风道也算进去，车里净高只剩 1.66 米，1.70 的主角过不去：盒子上下各收 8 厘米，和中间两段一样高
    p = os.path.join(OUT, 'train_st.json'); J = json.load(open(p))
    for k in ('roof0', 'roof3'): J['protos'][k]['half'][1] = .32
    json.dump(J, open(p, 'w'), ensure_ascii=False, separators=(',', ':'))
