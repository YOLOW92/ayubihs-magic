"""核对 src/station/plan.json：不压车道、不压留下来的楼和物件、互相不重叠、不挡三栋大楼、灯和三角形不超。
用法：uv run --no-project --with numpy --with pillow python assets-src/station/check_plan.py [出图目录]
给了出图目录就画平面图 plan.png，并把体块叠到旧截图上（粗看比例，不是渲染）。"""
import json, math, os, sys, struct
import numpy as np
R = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..')) + '/'
J = json.load(open(R + 'src/station/plan.json')); L = json.load(open(R + 'src/city/layout.json')); C = json.load(open(R + 'public/assets/skyline/colliders.json')); G = json.load(open(R + 'public/assets/skyline/ground.json'))
H = np.fromfile(R + 'public/assets/skyline/height.bin', '<i2').reshape(960, 960) / 1000; gy = lambda x, z: H[int((z + 120) * 4), int((x + 120) * 4)]
bad = []; err = lambda *a: bad.append(' '.join(str(x) for x in a))
def city(a):
    f = R + f'public/assets/city/{a}.json'; return json.load(open(f)) if os.path.exists(f) else {'size': [.5, 1, .5]}
def size(a): return J['assets'][a]['size'] if a in J['assets'] else city(a)['size']
def tris(a):
    if a in J['assets']: return J['assets'][a]['tris'], J['assets'][a]['far'], J['assets'][a]['pieces']
    j = city(a); b = open(R + 'public/assets/city/' + j['glb'].split('/')[-1], 'rb').read(); g = json.loads(b[20:20 + struct.unpack('<I', b[12:16])[0]]); M = {m['name']: sum(g['accessors'][p['indices']]['count'] // 3 for p in m['primitives']) for m in g['meshes']}
    q = [j['protos'][p['p']] for p in j['pieces']]; return sum(M[p['mesh']] for p in q), sum(M[p.get('lod') or p['mesh']] for p in q), len(q)
def quad(x, z, hx, hz, y): c, s = math.cos(y), math.sin(y); return [(x + u * c + v * s, z - u * s + v * c) for u, v in ((-hx, -hz), (hx, -hz), (hx, hz), (-hx, hz))]
def hit(A, B, eps=.02):
    """两个凸四边形重叠（分离轴），重叠不到 eps 不算"""
    for Q in (A, B):
        for i in range(4):
            n = (Q[(i + 1) % 4][1] - Q[i][1], Q[i][0] - Q[(i + 1) % 4][0]); l = math.hypot(*n)
            if l < 1e-9: continue
            a = [(p[0] * n[0] + p[1] * n[1]) / l for p in A]; b = [(p[0] * n[0] + p[1] * n[1]) / l for p in B]
            if min(max(a), max(b)) - max(min(a), min(b)) <= eps: return False
    return True
inside = lambda x, z: any(r[0] <= x <= r[2] and r[1] <= z <= r[3] for r in J['clear']['rects'])
gone = lambda i: inside(i['p'][0], i['p'][2]) or any(a == i['a'] and math.hypot(x - i['p'][0], z - i['p'][2]) < .4 for a, x, z in J['clear']['items'])
keep = [i for i in L['items'] if not gone(i)]; out = [i for i in L['items'] if gone(i)]
for a, x, z in J['clear']['items']:
    if not any(i['a'] == a and math.hypot(x - i['p'][0], z - i['p'][2]) < .4 for i in L['items']): err('让位表里的物件找不到', a, x, z)
trees = [t for t in L['trees'] if not any(math.hypot(t[0] - x, t[1] - z) < .4 for x, z in J['clear']['trees'])] + J['clear']['addTrees']
if len(L['trees']) - len(trees) + len(J['clear']['addTrees']) != len(J['clear']['trees']): err('让位的树对不上')
boxes = [b for b in C['boxes'] if not inside(b[0], b[2])]; full = [b for b in C['boxes'] if inside(b[0], b[2])]
# —— 占地
B = []
for k, p in enumerate(J['place']): s = size(p['a']); B.append((k, p, quad(p['p'][0], p['p'][2], s[0] / 2, s[2] / 2, p['yaw']), p['p'][1], p['p'][1] + s[1]))
INSIDE = {'st_gate', 'st_ticket', 'st_locker', 'vending', 'vending_b', 'st_bench', 'train_st', 'st_stair', 'st_stair_e', 'st_fence', 'st_endrail', 'st_escal', 'st_shed', 'st_pass'}  # 本来就在站房、高架的外框里
for k, p, q, y0, y1 in B:
    n = f"{p['a']}@{p['p'][0]},{p['p'][2]}"
    if y0 < 3 and not p['a'].startswith(('st_via', 'st_end')) and p['g'] != 'train':
        if any(gy(*c) < .1 for c in q): err('伸进车道', n)
        for i in keep:
            s = size(i['a'])
            if hit(q, quad(i['p'][0], i['p'][2], min(s[0], 3) / 2 if i['a'] in ('lamp', 'signal') else s[0] / 2, s[2] / 2 if i['a'] != 'lamp' else .3, i['yaw'])): err('压着现有物件', n, i['a'], i['p'])
        for t in trees:
            if hit(q, quad(t[0], t[1], .35, .35, 0)): err('压着树干', n, t[:2])
        for l in J['tactile'] + [[[30, 15.2], [30, 18.6], [46, 19.2]], [[30, 18.6], [24, 24], [21, 38], [24, 56]], [[13, 20.4], [20, 21.6], [24, 24]]]:
            for a, b in zip(l[:-1], l[1:]):
                d = math.dist(a, b); m = quad((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, .15, d / 2, math.atan2(b[0] - a[0], b[1] - a[1]))
                if hit(q, m) and not p['a'].startswith('st_hall'): err('压着导盲砖', n, a, b)
    for b in boxes:
        if y0 < b[1] + b[4] and hit(q, quad(b[0], b[2], b[3], b[5], b[6])): err('压着留下的楼', n, [round(v, 1) for v in b[:3]]); break
    for k2, p2, q2, a0, a1 in B[:k]:
        if y0 >= a1 - .05 or a0 >= y1 - .05 or p['a'] in INSIDE and p2['a'].startswith(('st_via', 'st_hall', 'st_shed')) or p2['a'] in INSIDE and p['a'].startswith(('st_via', 'st_hall', 'st_shed', 'st_pass')): continue
        if 'train' in (p['g'], p2['g']) or p['a'] == p2['a'] == 'bicycle' or {p['a'], p2['a']} == {'st_pass', 'st_stair_e'}: continue  # 车在桥上，自行车并排挨着，东楼梯的梯脚就在通道里
        if hit(q, q2): err('互相重叠', n, f"{p2['a']}@{p2['p'][0]},{p2['p'][2]}")
# —— 三栋大楼：路面和现有机位看过去，视线不许被车站挡住（高架和站房）
solid = [(q, y1) for k, p, q, y0, y1 in B if p['g'] in ('hall', 'platform') and y1 > 3]
eyes = [(x, z) for x in np.arange(-30, 41, 5.) for z in np.arange(-28, 30, 4.) if abs(gy(x, z)) < .2] + [(v['pos'][0], v['pos'][2]) for v in L['views'].values() if v['pos'][1] < 3] + [(L['spawn']['p'][0], L['spawn']['p'][2])]
tow = [(b, city(b['a'])['size']) for b in L['buildings']]; blocked = set()
for b, s in tow:
    cx, cz = b['front'][0] - math.sin(b['yaw']) * s[2] / 2, b['front'][1] - math.cos(b['yaw']) * s[2] / 2
    for e in eyes:
        for t in quad(cx, cz, s[0] / 2, s[2] / 2, b['yaw']) + [b['front']]:
            d = math.dist(e, t)
            if d < 1: continue
            m = quad((e[0] + t[0]) / 2, (e[1] + t[1]) / 2, .05, d / 2, math.atan2(t[0] - e[0], t[1] - e[1]))
            for q, h in solid:
                if hit(m, q): blocked.add((b['a'], e))
if blocked: err('挡住大楼的站位', sorted(blocked)[:6], '共', len(blocked))
# —— 灯和面数
def nl(i): return len(city(i['a']).get('lights') or [])
free = sum(1 if i['a'] == 'lamp' else nl(i) for i in out if not i['a'].startswith(('car', 'bus')) and not (i['a'] == 'stand_sign' and math.hypot(i['p'][0] + 10, i['p'][2] + 10) > 42)) + 6 + L['rail']['train']['n'] + sum(inside(s[0], s[2]) for s in G['signs'])
add = len(J['lamps']) + sum(nl({'a': p['a']}) for p in J['place'] if p['a'] not in J['assets'])
S = {}
for p in J['place']: t = tris(p['a']); g = 'train' if p['g'] == 'train' else 'reuse' if p['a'] not in J['assets'] else p['g']; q = S.setdefault(g, [0, 0, 0, 0]); q[0] += t[0]; q[1] += t[1]; q[2] += t[2]; q[3] += 1
for g, q in S.items(): print(f'{g:9} 件数 {q[3]:3}  构件 {q[2]:5}  三角形 {q[0]:7}  远处 {q[1]:6}')
new = sum(S[g][0] for g in ('hall', 'platform', 'plaza')); swap = [0, 0]
for i in out: t = tris(i['a']); swap[0] += t[0]; swap[1] += t[1]
t = tris('rail_segment'); swap[0] += 6 * t[0]; swap[1] += 6 * t[1]; t = tris('train_car'); swap[0] += 5 * t[0]; swap[1] += 5 * t[1]
print('新做的合计', new, '（上限 120000） 换下来的', swap[0], '远处', swap[1], ' 净增', sum(q[0] for q in S.values()) - swap[0], '远处净增', sum(q[1] for q in S.values()) - swap[1])
if new > 120000: err('三角形超了', new)
print('让位', len(out), '件：', ' '.join(f"{i['a']}({i['p'][0]:.1f},{i['p'][2]:.1f})" for i in out)); print('去掉的楼盒子', len(full), ' 灯：腾出', free, '新加', add, '净增', add - free)
if add - free > 4: err('灯超了', add - free)
# —— 楼梯、检票口
g = sorted(p['p'][2] for p in J['place'] if p['a'] == 'st_gate'); print('检票通道净宽', [round(b - a - .2, 2) for a, b in zip(g, g[1:])])
# —— 时刻表
T, K = J['timetable'], J['rail']; far = K['stop'] + 19.7 / 2 + 3 * K['pitch']; v0 = T['brake'] * (T['period'] - T['arrive']); F0 = K['stop'] + v0 ** 2 / 2 / T['brake']; ta = T['vmax'] / T['accel']; da = T['vmax'] ** 2 / 2 / T['accel']
need = K['portalN'][1] - 12; tl = ta + (far - da - need) / T['vmax']; print(f'进站 {v0:.1f} 米/秒，车头从 z={F0:.1f} 露面；出站末车藏进北口在发车后 {tl:.1f} 秒，之后空档 {T["arrive"] - T["depart"] - tl:.1f} 秒')
if F0 + 19.7 / 2 < K['portalS'][0] + 11.8: err('进站时第一节露在洞口外', F0)
if tl > T['arrive'] - T['depart']: err('还没藏好又要进站')
if K['stop'] < K['z0'] or K['stop'] + 3 * K['pitch'] + 19.7 > K['z1']: err('列车比站台长')
print('\n'.join('错：' + b for b in bad) or '全部通过')
if len(sys.argv) > 1:
    from PIL import Image, ImageDraw, ImageFont
    O = sys.argv[1]; os.makedirs(O, exist_ok=True); X0, X1, Z0, Z1, S_ = 0, 84, 4, 110, 16; f = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 12)
    a = np.zeros((960, 960, 3), np.uint8); a[:] = (176, 176, 168); a[H < .1] = (78, 78, 84); im = Image.fromarray(a).crop(((X0 + 120) * 4, (Z0 + 120) * 4, (X1 + 120) * 4, (Z1 + 120) * 4)).resize(((X1 - X0) * S_, (Z1 - Z0) * S_)); d = ImageDraw.Draw(im); P = lambda c: ((c[0] - X0) * S_, (c[1] - Z0) * S_)
    for g in range(0, 111, 10): d.line([P((g, Z0)), P((g, Z1))], fill=(130, 130, 150)); d.line([P((X0, g)), P((X1, g))], fill=(130, 130, 150)); d.text(P((g, Z0)), str(g), fill=(255, 255, 0), font=f); d.text(P((X0, g)), str(g), fill=(255, 255, 0), font=f)
    for b in boxes: d.polygon([P(c) for c in quad(b[0], b[2], b[3], b[5], b[6])], outline=(200, 40, 40))
    for i in keep: s = size(i['a']); d.polygon([P(c) for c in quad(i['p'][0], i['p'][2], s[0] / 2, s[2] / 2, i['yaw'])], outline=(40, 90, 220))
    for t in trees: x, z = P(t); d.ellipse([x - 26, z - 26, x + 26, z + 26], outline=(0, 120, 0))
    for l in J['tactile'] + [[[30, 15.2], [30, 18.6], [46, 19.2]], [[30, 18.6], [24, 24], [21, 38], [24, 56]], [[13, 20.4], [20, 21.6], [24, 24]]]: d.line([P(c) for c in l], fill=(240, 190, 0), width=4)
    COL = dict(hall=(180, 60, 160), platform=(230, 110, 0), plaza=(0, 110, 110), train=(20, 20, 20))
    for k, p, q, y0, y1 in B: d.polygon([P(c) for c in q], outline=COL[p['g']], width=2); (y1 - y0 > 1.5 or p['g'] == 'plaza') and d.text((P(q[0])[0] + 3, P(q[0])[1] + 2), p['a'], fill=COL[p['g']], font=f)
    for x, z, r in J['wet']: a, b = P((x, z)); d.ellipse([a - r * S_, b - r * S_, a + r * S_, b + r * S_], outline=(120, 170, 255))
    im.save(O + '/plan.png')
    # 体块叠图：站台板、雨棚、站房、大雨棚、站名、列车，按远近涂
    M = [(59.9, 64.1, 7.4, 8.21, 10.1, 94.1, (150, 148, 140)), (59.9, 60.05, 8.21, 9.4, 10.1, 94.1, (170, 170, 165)), (59.7, 64.4, 11.5, 12.0, 10.1, 94.1, (235, 238, 225)), (70.9, 74.7, 7.4, 8.21, 10.1, 94.1, (150, 148, 140)), (70.6, 74.9, 11.5, 12.0, 10.1, 94.1, (235, 238, 225)), (62.9, 72.1, 5.45, 7.4, 10.1, 106, (120, 118, 112)),
         (47.6, 59.9, 4.2, 6.4, 18.1, 38.1, (205, 200, 186)), (47.6, 55.9, 4.2, 6.4, 38.1, 58.1, (205, 200, 186)), (58, 59.9, .15, 4.2, 18.1, 38.1, (255, 236, 190)), (55, 55.9, .15, 4.2, 38.1, 58.1, (255, 236, 190)), (42.6, 47.6, 3.9, 4.25, 18.1, 58.1, (90, 92, 96)), (56, 59.9, 5, 11.6, 46, 58.1, (178, 176, 168)), (55.85, 55.95, 7.6, 10.0, 47.2, 57.2, (255, 255, 255)), (64.2, 67, 7.3, 10.7, 11.6, 91.5, (190, 196, 200))]
    for z in (14.6, 22.1, 30.1, 38.1, 46.1, 54.1, 62.1, 70.1, 78.1, 86.1): M.append((60.2, 61, .15, 7.4, z - .4, z + .4, (120, 118, 112)))
    for k, p, q, y0, y1 in B:
        if p['g'] == 'plaza': M.append((p['p'][0], p['p'][2], p['yaw'], *size(p['a']), y0))
    def shot(name, v, back):
        bg = Image.open(back).convert('RGB') if back else Image.new('RGB', (1920, 1080), (70, 88, 120)); w, h = bg.size; ly = Image.new('RGBA', bg.size); dr = ImageDraw.Draw(ly); e = np.array(v['pos'], float); f_ = np.array(v['look']) - e; f_ /= np.linalg.norm(f_); rt = np.cross(f_, [0, 1, 0]); rt /= np.linalg.norm(rt); up = np.cross(rt, f_); k = h / 2 / math.tan(math.radians(v['fov'] / 2)); F = []
        for m in M:
            if len(m) == 7 and isinstance(m[6], tuple): x0, x1, y0, y1, z0, z1, c = m; n = max(1, round((z1 - z0) / 8)); parts = [([(x0, z0 + (z1 - z0) * i / n), (x1, z0 + (z1 - z0) * i / n), (x1, z0 + (z1 - z0) * (i + 1) / n), (x0, z0 + (z1 - z0) * (i + 1) / n)], y0, y1, c) for i in range(n)]
            else: parts = [(quad(m[0], m[1], m[3] / 2, m[5] / 2, m[2]), m[6], m[6] + m[4], (60, 130, 120))]
            for Q, y0, y1, c in parts:
                for i in range(4): a, b = Q[i], Q[(i + 1) % 4]; F.append(([(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])], tuple(int(t * (.8 if i % 2 else 1)) for t in c)))
                F += [([(a[0], y0, a[1]) for a in Q], tuple(int(t * .6) for t in c)), ([(a[0], y1, a[1]) for a in Q], c)]
        F.sort(key=lambda t: -np.linalg.norm(np.mean(t[0], 0) - e))
        for T_, c in F:
            q = [(np.dot(np.array(t) - e, rt), np.dot(np.array(t) - e, up), np.dot(np.array(t) - e, f_)) for t in T_]
            if min(t[2] for t in q) < .3: continue
            dr.polygon([(w / 2 + t[0] / t[2] * k, h / 2 - t[1] / t[2] * k) for t in q], fill=(*c, 225), outline=(40, 40, 40, 255))
        Image.alpha_composite(bg.convert('RGBA'), ly).convert('RGB').resize((1440, 810)).save(O + f'/{name}.jpg', quality=88)
    old = R + '.run/out/r1-look-walk/v_station.jpg'; shot('mass_station', L['views']['station'], old if os.path.exists(old) else None); shot('mass_crossing', J['views']['st_crossing'], None); shot('mass_corner', J['views']['st_corner'], None)
