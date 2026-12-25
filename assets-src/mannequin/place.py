#!/usr/bin/env python3
"""人偶摆放表：public/assets/mannequin/place.json。街区挪了东西就重跑（几秒）：python3 assets-src/mannequin/place.py
按重要程度排：运行时取前面 70 个（mqn=150 全摆）。每一批都按同一比例掺着各处的人，取多取少都像个路口。
规则见 docs/MANNEQUIN.md 第 10 节。只用标准库。"""
import json, math, random, struct, os, re, sys
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'); J = lambda p: json.load(open(os.path.join(R, p)))
L = J('src/city/layout.json'); C = J('public/assets/skyline/colliders.json'); PACK = 'public/assets/mannequin/'
H = struct.unpack('<921600h', open(os.path.join(R, 'public/assets/skyline/height.bin'), 'rb').read())
def gy(x, z): i, j = int((x + 120) * 4 // 1), int((z + 120) * 4 // 1); return H[j * 960 + i] / 1000 if 0 <= i < 960 and 0 <= j < 960 else 0
rnd = random.Random(20261225); PI = math.pi
# ---- 占地：所有会碰到的东西的平面矩形 (cx, cz, 半宽, 半长, yaw, 要让开多少)
rects = []
def rot(x, z, y): c, s = math.cos(y), math.sin(y); return x * c + z * s, -x * s + z * c
cache = {}
def foot(a):
    if a not in cache:
        try: d = J(f'public/assets/city/{a}.json')
        except Exception: d = None
        b = []
        if d:
            for p in d['pieces']:
                h, t = d['protos'][p['p']]['half'], p['t']; q = p.get('q') or [0, 0, 0, 1]; y = 2 * math.atan2(q[1], q[3])
                if t[1] - h[1] < 1.9 and t[1] + h[1] > 0.03: b.append((t[0], t[2], h[0], h[2], y, t[1] - h[1], t[1] + h[1]))
        cache[a] = b
    return cache[a]
def put(a, x, z, yaw, gap):
    for (tx, tz, hx, hz, y, lo, hi) in foot(a): dx, dz = rot(tx, tz, yaw); rects.append((x + dx, z + dz, hx, hz, yaw + y, gap))
for i in L['items']: put(i['a'], i['p'][0], i['p'][2], i['yaw'], 0.6 if re.match('lamp|signal|utility|road_sign|bollard', i['a']) else 0.45)
for x, z, h in L['trees']: rects.append((x, z, 0.5, 0.5, 0, 0.45))
for run in L['guardrail']:
    for a, b in zip(run, run[1:]): rects.append(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0.08, math.dist(a, b) / 2 + 0.05, math.atan2(b[0] - a[0], b[1] - a[1]), 0.45))
for b in L['buildings']: d = J(f"public/assets/city/{b['a']}.json")['size']; rects.append((b['front'][0] - math.sin(b['yaw']) * d[2] / 2, b['front'][1] - math.cos(b['yaw']) * d[2] / 2, d[0] / 2, d[2] / 2 + 0.3, b['yaw'], 0.5))
for b in C['boxes'] + [q for k in ('slots', 'rest') for v in C[k].values() for q in v]:
    if b[1] - b[4] < 1.9: rects.append((b[0], b[2], b[3], b[5], b[6], 0.45))
def clear(x, z, extra=0.0):
    for cx, cz, hx, hz, y, gap in rects:
        dx, dz = x - cx, z - cz
        if dx * dx + dz * dz > (hx + hz + 2) ** 2: continue
        u, v = rot(dx, dz, -y)
        if math.hypot(max(0, abs(u) - hx), max(0, abs(v) - hz)) < gap + extra: return False
    return True
# ---- 出生点和机位
za = next(b for b in L['buildings'] if b['a'] == 'zakkyo_a'); nx, nz = math.sin(za['yaw']), math.cos(za['yaw']); SP = (za['front'][0] + nx * 23 + nz * 4.5, za['front'][1] + nz * 23 - nx * 4.5); SD = math.atan2(za['front'][0] - SP[0], za['front'][1] - SP[1])
wrap = lambda a: (a + PI) % (2 * PI) - PI
# ---- 配方：(号, 姿势)。运行时号对不上按姿势大类顶
WALK = [('r01', 'W1'), ('r27', 'W1'), ('r02', 'W1'), ('r28', 'W1'), ('r03', 'W1'), ('r04', 'W2'), ('r29', 'W2'), ('r05', 'W2'), ('r08', 'W4'), ('r30', 'W4'), ('r09', 'W4'), ('r10', 'W5'), ('r11', 'W5'), ('r12', 'W6'), ('r32', 'W6')]; RUSH = [('r06', 'W3'), ('r07', 'W3')]
STAND = [('r13', 'S3'), ('r14', 'S3'), ('r15', 'S1'), ('r16', 'S2'), ('r17', 'S4'), ('r18', 'S5'), ('r19', 'S6'), ('r20', 'S7'), ('r26', 'S2')]; SHOW = [('r23', 'D1'), ('r24', 'D2'), ('r25', 'D1')]; UMB = {'r10', 'r31', 'r11', 'r18'}
KNOW = {r['id'] for r in J(PACK + 'dummies.json')['recipes']}
spots = []; group = 0
def shape(rid, pose):
    """人偶自己的几块平面盒子（各件的 aabb）"""
    f = os.path.join(R, PACK, f'p_{rid}.json')
    if not os.path.exists(f): return [(0, 0, 0.27, 0.42 if pose[0] == 'W' else 0.2, 0, 1.8)] + ([(-0.15, 0.25, 0.48, 0.48, 1.7, 2.1)] if rid in UMB else [])
    if rid not in cache: d = J(PACK + f'p_{rid}.json'); cache[rid] = [(p['t'][0], p['t'][2], d['protos'][p['p']]['half'][0], d['protos'][p['p']]['half'][2], p['t'][1] - d['protos'][p['p']]['half'][1], p['t'][1] + d['protos'][p['p']]['half'][1]) for p in d['pieces']]
    return cache[rid]
def sat(a, b):
    (ax, az, ahx, ahz, ay), (bx, bz, bhx, bhz, by) = a, b; dx, dz = bx - ax, bz - az
    for y in (ay, ay + PI / 2, by, by + PI / 2):
        ux, uz = math.sin(y), math.cos(y); ext = lambda hx, hz, w: hx * abs(math.cos(w) * ux - math.sin(w) * uz) + hz * abs(math.sin(w) * ux + math.cos(w) * uz)
        if abs(dx * ux + dz * uz) > ext(ahx, ahz, ay) + ext(bhx, bhz, by): return False
    return True
def boxes(s, pad=0.0): return [(s['p'][0] + rot(x, z, s['yaw'])[0], s['p'][2] + rot(x, z, s['yaw'])[1], hx + pad, hz + pad, s['yaw'], lo + s['p'][1], hi + s['p'][1]) for x, z, hx, hz, lo, hi in shape(s['r'], s['pose'])]
def fits(s, gap, on='ground'):
    x, y, z = s['p']
    if on == 'ground':
        if not clear(x, z): return False
        for bx, bz, hx, hz, yw, lo, hi in boxes(s): # 伸出去的包、伞也不许插进东西里
            if not clear(bx, bz, max(hx, hz) - 0.55): return False
        e = [gy(x + a * 0.25, z + b * 0.25) for a in (-1, 0, 1) for b in (-1, 0, 1)]
        if max(e) - min(e) > 0.012: return False
    if math.dist((x, z), SP) < 2.5: return False
    for v in L['views'].values():
        if v['pos'][1] < 3 and math.dist((x, z), (v['pos'][0], v['pos'][2])) < 1.5: return False
    if math.dist((x, z), SP) < 12 and abs(wrap(math.atan2(x - SP[0], z - SP[1]) - SD)) < math.radians(15) and sum(1 for o in spots if o.get('sp')) >= 3: return False
    near = [o for o in spots if math.dist((x, z), (o['p'][0], o['p'][2])) < 25]
    if len(near) >= 75 or sum(1 for o in near if math.dist((x, z), (o['p'][0], o['p'][2])) < 10) >= 24: return False
    for o in near:
        d = math.dist((x, z), (o['p'][0], o['p'][2]))
        if d < gap: return False
        if d < 12 and o['r'] == s['r'] and abs(wrap(o['yaw'] - s['yaw'])) < 0.35: return False
        if d < 2.2 and any(a[5] < b[6] and b[5] < a[6] and sat(a[:5], b[:5]) for a in boxes(s, 0.05) for b in boxes(o)): return False
    return True
def add(rs, x, z, yaw, zone, gap, on='ground', y=None, tries=1, indoor=0):
    for _ in range(tries):
        ok = [r for r in rs if r[0] in KNOW] or rs; r = ok[rnd.randrange(len(ok))]
        if r[0] in UMB and sum(1 for o in spots if o['r'] in UMB) > 0.08 * len(spots) + 1: continue
        s = dict(r=r[0], pose=r[1], p=[round(x, 3), round(gy(x, z), 3) if y is None else y, round(z, 3)], yaw=round(wrap(yaw), 3), seed=round(rnd.random(), 4), on=on, zone=zone, **({'indoor': 1} if indoor else {}))
        if fits(s, gap, on):
            if math.dist((x, z), SP) < 12 and abs(wrap(math.atan2(x - SP[0], z - SP[1]) - SD)) < math.radians(15): s['sp'] = 1
            spots.append(s); return s
    return None
# ---- 斑马线：两头各出一股人对着走，两到四人一伙，并排 0.8 到 1.1 米
sys.path.insert(0, os.path.join(R, 'assets-src/skyline'))
CROSS = eval(re.search(r'^CROSS = (\[.*?\]\n)', open(os.path.join(R, 'assets-src/skyline/plan.py')).read().split('def build')[0], re.S | re.M).group(1))
CR = {c[0]: c for c in CROSS}
def cross(name, n):
    _, a, b, w = CR[name]; T = math.dist(a, b); u = ((b[0] - a[0]) / T, (b[1] - a[1]) / T); v = (-u[1], u[0]); got = 0; t = 0
    # 量出真正的路沿：从两头往里走到踩上沥青
    e0 = next(k * 0.1 for k in range(200) if gy(a[0] + u[0] * k * 0.1, a[1] + u[1] * k * 0.1) < 0.02); e1 = next(k * 0.1 for k in range(200) if gy(b[0] - u[0] * k * 0.1, b[1] - u[1] * k * 0.1) < 0.02)
    while got < n and t < 600:
        t += 1; side = rnd.random() < 0.5; s = min(rnd.expovariate(1 / 6.5) + 0.5, T * 0.8); at = (e0 + s) if side else (T - e1 - s)
        if not e0 + 0.5 < at < T - e1 - 0.5: continue
        size = min(n - got, rnd.choice([1, 1, 2, 2, 2, 3, 4])); q0 = (rnd.random() - 0.5) * (w - 1.2) * 0.96; head = math.atan2(u[0], u[1]) + (0 if side else PI); jit = (rnd.random() - 0.5) * 0.3
        for k in range(size):
            q = q0 + (k - (size - 1) / 2) * rnd.uniform(0.98, 1.2); al = at + rnd.uniform(-0.45, 0.45)
            if abs(q) > w / 2 - 0.4: continue
            x, z = a[0] + u[0] * al + v[0] * q, a[1] + u[1] * al + v[1] * q
            if gy(x, z) > 0.03: continue
            if add(WALK * 3 + RUSH * (4 if s > 9 else 1), x, z, head + jit * (0.6 if size > 1 else 1) + rnd.uniform(-0.06, 0.06), 'cross', 0.95, tries=5): got += 1
    return got
# ---- 路口四角：后排刚抬脚的、不过马路站着的、两三人围着说话的
CORNER = {'se': (17.5, 22.5, 6.5), 'sw': (-25.5, 14.5, 5.5), 'nw': (-19.5, -20.5, 6), 'ne': (27, -9.5, 6)}
def corner(name, n):
    cx, cz, r = CORNER[name]; got = t = 0
    while got < n and t < 500:
        t += 1; a, d = rnd.random() * 2 * PI, r * math.sqrt(rnd.random()); x, z = cx + math.sin(a) * d, cz + math.cos(a) * d
        if gy(x, z) < 0.13: continue
        inward = math.atan2(-x, -z); m = rnd.random()
        if m < 0.35 and n - got >= 2: # 面对面
            k, q, rr = rnd.choice([2, 2, 3]), rnd.random() * 6.28, rnd.uniform(0.5, 0.62)
            for j in range(min(k, n - got)): f = q + j * 2 * PI / k; got += bool(add(STAND, x + math.sin(f) * rr, z + math.cos(f) * rr, f + PI + rnd.uniform(-0.3, 0.3), 'corner', 0.8, tries=4))
        elif m < 0.6: got += bool(add([('r04', 'W2'), ('r29', 'W2'), ('r05', 'W2'), ('r02', 'W1'), ('r01', 'W1')], x, z, inward + rnd.uniform(-0.35, 0.35), 'corner', 0.85, tries=3))
        else: got += bool(add(STAND, x, z, inward + rnd.gauss(0, 0.7), 'corner', 0.85, tries=3))
    return got
# ---- 人行道：顺着路走
WALKS = [((-30, -14.6), (-90, -12), 2.2), ((-32, 10), (-92, 11), 3), ((9, -24), (17, -66), 2.2), ((24, -20), (34, -70), 2.2), ((-24, -23), (-46, -46), 2), ((16, 26), (10, 52), 4.5), ((22, 22), (52, 24), 4), ((-26, 24), (-34, 50), 2.5)]
def walk(n):
    got = t = 0
    while got < n and t < 900:
        t += 1; a, b, w = WALKS[(t * 5 + 3) % len(WALKS)]; far = rnd.random(); k = far ** 1.3; q = rnd.choice([-1, 1]) * rnd.uniform(0.15, 1) * w / 2; T = math.dist(a, b); u = ((b[0] - a[0]) / T, (b[1] - a[1]) / T); x, z = a[0] + u[0] * k * T - u[1] * q, a[1] + u[1] * k * T + u[0] * q
        if gy(x, z) < 0.12: continue
        head = math.atan2(u[0], u[1]) + (0 if q > 0 else PI) + rnd.uniform(-0.15, 0.15); s = add(WALK if rnd.random() < 0.82 else STAND, x, z, head, 'walk', 0.85, tries=3); got += bool(s)
        if s and rnd.random() < 0.4 and got < n: got += bool(add(WALK, x - u[1] * 0.95, z + u[0] * 0.95, head + rnd.uniform(-0.1, 0.1), 'walk', 0.85, tries=3))
    return got
def stop(n):
    """公交站：顺着站牌排队，脸朝车道"""
    b = next(i for i in L['items'] if i['a'] == 'bus_stop'); got = 0
    for k in range(40):
        lx, lz = (k // 8 * 0.45 - 4.6 if k % 2 else 3.0 + k // 8 * 0.45), -1.3 + 0.35 * (k // 2 % 4 + 1); dx, dz = rot(lx, lz, b['yaw'])
        got += got < n and bool(add(STAND, b['p'][0] + dx, b['p'][2] + dz, b['yaw'] + rnd.uniform(-0.35, 0.35), 'stop', 0.8, tries=6))
    return got
def seat(L2):
    """公交站长椅上坐着的：背贴着靠背（盒子前面在 z -0.118），坐姿替身的盒子由 fit.py 改过"""
    b = next(i for i in L['items'] if i['a'] == 'bus_stop')
    for r, lx, lz in L2:
        dx, dz = rot(lx, lz, b['yaw'])
        if not add([(r, 'C1')], b['p'][0] + dx, b['p'][2] + dz, b['yaw'], 'stop', 0.6, on='bench', y=b['p'][1]): print('长椅上坐不下', r)
def window(xs):
    """tower_c 一层橱窗：展台旁的空当，脸朝街"""
    b = next(i for i in L['buildings'] if i['a'] == 'tower_c'); d = J('public/assets/city/tower_c.json'); px, pz = b['front'][0] - math.sin(b['yaw']) * d['size'][2] / 2, b['front'][1] - math.cos(b['yaw']) * d['size'][2] / 2; solid = [(p['t'], d['protos'][p['p']]['half']) for p in d['pieces'] if not re.search(r'slab|floor|sh_.*_g$', p['p'])]
    for x0 in xs:
        for dx, dz in [(a, c) for c in (0, -0.15, -0.3, -0.45, -0.6) for a in (0, 0.15, -0.15, 0.3, -0.3)]:
            x, z = x0 + dx, 7.15 + dz
            if any(abs(x - t[0]) < h[0] + 0.3 and abs(z - t[2]) < h[2] + 0.24 and t[1] - h[1] < 1.9 and t[1] + h[1] > 0.17 for t, h in solid): continue
            wx, wz = rot(x, z, b['yaw']); 
            if add(SHOW, px + wx, pz + wz, b['yaw'] + rnd.uniform(-0.35, 0.35), 'window', 0.6, on='window', y=0.15, tries=4, indoor=1): break
        else: print('橱窗摆不下', x0)
# 每批 70 上下：第一批就是默认的一局
PLAN = [dict(diag=9, south=10, west=4, north=6, east=5, se=6, nw=4, sw=3, ne=4, walk=11, seat=(('r21', 1.0, 0.2), ('r22', 1.73, 0.225)), stop=2, win=(-11.0, -3.0, 8.9)), dict(diag=5, south=5, west=4, north=4, east=4, se=4, nw=2, sw=5, ne=4, walk=14, stop=2, win=(12.95,)), dict(diag=2, south=3, west=2, north=1, east=2, se=2, nw=2, sw=2, ne=2, walk=8, stop=0, win=())]
for p in PLAN:
    n0 = len(spots); miss = {}
    for k, v in p.items():
        g = cross(k, v) if k in CR else corner(k, v) if k in CORNER else walk(v) if k == 'walk' else stop(v) if k == 'stop' else None
        if k == 'win': window(v)
        elif k == 'seat': seat(v)
        elif g < v: miss[k] = f'{g}/{v}'
    print(f'这批 {len(spots) - n0} 个，累计 {len(spots)}', '没摆满：' + str(miss) if miss else '')
# ---- 自查
def dens(S, r): return max(sum(1 for o in S if math.dist((s['p'][0], s['p'][2]), (o['p'][0], o['p'][2])) < r) for s in S)
for n in (70, len(spots)):
    S = spots[:n]; gap = min(math.dist((a['p'][0], a['p'][2]), (b['p'][0], b['p'][2])) for i, a in enumerate(S) for b in S[:i]); from collections import Counter
    print(f'前 {len(S)} 个：10 米圈最多 {dens(S, 10)}，25 米圈最多 {dens(S, 25)}，最近的两个 {gap:.2f} 米，', dict(Counter(s['zone'] for s in S)), '伞', sum(s['r'] in UMB for s in S))
json.dump({'version': 1, 'spots': [{k: v for k, v in s.items() if k != 'sp'} for s in spots]}, open(os.path.join(R, 'public/assets/mannequin/place.json'), 'w'), separators=(',', ':'))
if '--map' in sys.argv: # 看一眼平面：人 o，走向短线
    from PIL import Image, ImageDraw
    K = 9; W = 110; im = Image.new('RGB', (W * K, W * K), (40, 42, 46)); d = ImageDraw.Draw(im); P = lambda x, z: ((x + W / 2) * K, (z + W / 2) * K)
    for i in range(-W, W):
        for j in range(-W, W):
            if gy(i / 2, j / 2) > 0.1: a = P(i / 2, j / 2); d.rectangle((*a, a[0] + K / 2, a[1] + K / 2), fill=(86, 84, 80))
    for c in CROSS: d.line([P(*c[1]), P(*c[2])], fill=(150, 150, 150), width=int(c[3] * K * 0.1))
    for cx, cz, hx, hz, y, g in rects: d.polygon([P(cx + rot(a * hx, b * hz, y)[0], cz + rot(a * hx, b * hz, y)[1]) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], outline=(200, 120, 60))
    for k, s in enumerate(spots):
        x, z = s['p'][0], s['p'][2]; a = P(x, z); col = (80, 230, 120) if k < 70 else (70, 130, 220); d.ellipse((a[0] - 4, a[1] - 4, a[0] + 4, a[1] + 4), fill=col); d.line([a, P(x + math.sin(s['yaw']) * 1.1, z + math.cos(s['yaw']) * 1.1)], fill=(255, 240, 120), width=2)
    a = P(*SP); d.ellipse((a[0] - 7, a[1] - 7, a[0] + 7, a[1] + 7), outline=(255, 40, 40), width=3); im.save(sys.argv[sys.argv.index('--map') + 1])
