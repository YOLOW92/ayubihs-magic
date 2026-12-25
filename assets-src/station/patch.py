"""站前广场的三张地面补丁：mark（导盲砖）、field（积水、磨损）、glow（灯照在地上的光）。只出改动的那一块，运行时由 src/station/ground.ts 叠一次。
用法：uv run --no-project --with numpy --with pillow --with scipy --with shapely python assets-src/station/patch.py [查看图目录]
坐标都从 src/station/plan.json 读：clear、tactile、wet、lamps、place。改了那里就重跑（十几秒，只算数）。
glow 的算法和 assets-src/skyline/build_misc.py 相同，去掉让位的两栋楼和贩卖机，加上车站的灯；不改车站时应和原图逐像素一样（脚本会核对）。"""
import gzip, json, math, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
import shapely
from shapely.geometry import LineString, Polygon, box, Point
from shapely.ops import unary_union
R = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..')) + '/'; SK = R + 'public/assets/skyline/'; OUT = R + 'public/assets/station/'; os.makedirs(OUT, exist_ok=True)
J = json.load(open(R + 'src/station/plan.json')); L = json.load(open(R + 'src/city/layout.json')); G = json.load(open(SK + 'ground.json')); CL = J['clear']; meta = {}
cleared = lambda x, z, m=0: any(r[0] - m <= x <= r[2] + m and r[1] - m <= z <= r[3] + m for r in CL['rects'])
gone = lambda i: cleared(i['p'][0], i['p'][2]) or any(a == i['a'] and math.hypot(x - i['p'][0], z - i['p'][2]) < .4 for a, x, z in CL['items'])
def quad(x, z, hx, hz, y): c, s = math.cos(y), math.sin(y); return Polygon([(x + u * c + v * s, z - u * s + v * c) for u, v in ((-hx, -hz), (hx, -hz), (hx, hz), (-hx, hz))])
def size(a):
    f = OUT + a + '.json'; f = f if os.path.exists(f) else R + 'public/assets/city/' + a + '.json'
    return J['assets'][a]['size'] if a in J['assets'] else json.load(open(f))['size']
def save(name, new, old, pad=2):
    """只存变了的那一块"""
    d = np.argwhere((new != old).any(2)); (j0, i0), (j1, i1) = np.maximum(d.min(0) - pad, 0), np.minimum(d.max(0) + pad + 1, new.shape[0]); Image.fromarray(new[j0:j1, i0:i1]).save(OUT + f'{name}.png', optimize=True)
    meta[name] = [int(i0), int(j0), int(i1 - i0), int(j1 - j0)]; print(name, '补丁', meta[name], '像素', os.path.getsize(OUT + f'{name}.png') // 1024, 'KB')

# —— 导盲砖：有向距离，±0.4 米映射到 0..255；G 黄砖，B 警示砖
im = np.asarray(Image.open(SK + 'mark.png').convert('RGB')); n = im.shape[0]; S = n / 240
lines = [LineString(l) for l in J['tactile']]; bar = unary_union([l.buffer(.15, cap_style=2, join_style=2) for l in lines]); warn = unary_union([Point(c).buffer(.42, cap_style=3) for l in J['tactile'] for c in l] + [box(*r) for r in J.get('warn', [])])
def signed(g, x0, z0, x1, z1):
    i0, j0, i1, j1 = [int(v) for v in ((x0 + 120) * S, (z0 + 120) * S, (x1 + 120) * S, (z1 + 120) * S)]; X, Z = np.meshgrid((np.arange(i0, i1) + .5) / S - 120, (np.arange(j0, j1) + .5) / S - 120); P = shapely.points(X, Z); d = shapely.distance(P, g.boundary); return (i0, j0, i1, j1), np.where(shapely.contains(g, P), d, -d)
allg = unary_union([bar, warn]); b = allg.bounds; b = (b[0] - .6, b[1] - .6, b[2] + .6, b[3] + .6); (i0, j0, i1, j1), dy = signed(allg, *b); _, dw = signed(warn, *b); enc = lambda d: np.clip(127.5 + d / .4 * 127.5, 0, 255).round().astype(np.uint8)
new = im.copy(); q = new[j0:j1, i0:i1]; q[..., 1] = np.maximum(q[..., 1], enc(dy)); q[..., 2] = np.maximum(q[..., 2], enc(dw)); save('mark', new, im)

# —— 积水和磨损：楼底下那两块脏地换成广场的地，水洼按 wet，物件脚下发黑
f0 = np.asarray(Image.open(SK + 'field.png').convert('RGB')); n = f0.shape[0]; S = n / 240; new = f0.astype(np.float32).copy(); X, Z = np.meshgrid((np.arange(n) + .5) / S - 120, (np.arange(n) + .5) / S - 120)
def noise(m, seed): g = nd.gaussian_filter(np.random.default_rng(seed).standard_normal((n, n)).astype(np.float32), m * S, mode='wrap'); return g / g.std()
W = (slice(int((14 - 10 + 120) * S), int((75 + 120) * S)), slice(int((8 + 120) * S), int((84 + 120) * S)))
def raster(g): m = np.zeros((n, n), bool); P = shapely.points(X[W], Z[W]); m[W] = shapely.contains(g, P); return m
foot = [quad(b_[0], b_[2], b_[3] + .25, b_[5] + .25, b_[6]) for b_ in json.load(open(SK + 'colliders.json'))['boxes'] if cleared(b_[0], b_[2])]; old = raster(unary_union([g.buffer(1.6) for g in foot])); k = np.clip(nd.gaussian_filter(old.astype(np.float32), .35 * S) * 1.25, 0, 1)
fresh = np.stack([128 - 26 + noise(1.6, 41) * 15 + noise(.5, 42) * 6, 128 - np.clip(noise(1.2, 43), 0, 3) * 18, 128 + noise(6, 44) * 6], -1); new = new * (1 - k[..., None]) + fresh * k[..., None]
# 水洼：边缘参差的浅坑，最深 5 毫米；不进站房雨棚
wob = noise(.7, 45) * .16 + noise(.22, 46) * .07; under = raster(box(47.4, 17.9, 75, 95)); eave = np.clip((X - 42.9) / 1.2, 0, 1) * np.clip((60.2 - X) / .6, 0, 1) * np.clip((20.6 - np.abs(Z - 38.1)) / .6, 0, 1)
for x, z, r in J['wet']: d = np.hypot((X - x) / 1.25, Z - z) / r + wob; new[..., 0] = np.maximum(new[..., 0], np.where(d < 1.35, 128 + 26 * (1 - d ** 2 * .95), 0))
new[..., 0] -= eave * 46 * (1 - .5 * np.exp(-((X - 44.9) ** 2 + (Z - 18.2) ** 2) / 4))  # 雨棚下只有鞋底带进来的水
drip = np.exp(-((X - 42.55) / .16) ** 2) * (np.abs(Z - 38.1) < 20.1); new[..., 0] = np.maximum(new[..., 0], drip * (131 + noise(.5, 47) * 7)) # 檐口滴水砸出来的一条
# 走出来的路：从斑马线、检票口之间一条磨亮
for l, w in (([(20, 17), (31, 22.4), (42, 27), (47.5, 29)], 1.5), ([(33, 16), (39, 25), (47.5, 31)], 1.2), ([(36, 45.6), (42, 36), (47.5, 32)], 1.1)): d = shapely.distance(shapely.points(X[W], Z[W]), LineString(l)); new[W][..., 1] = np.minimum(140, new[W][..., 1] + 12 * np.exp(-(d / w) ** 2))
near = np.zeros((n, n), np.float32)
for p in J['place']:
    if p['p'][1] > .3 or p['a'].startswith(('st_via', 'st_end', 'st_hall', 'st_shed', 'st_stair', 'st_escal', 'st_pass', 'st_gate', 'st_ticket', 'st_locker')) or p['g'] == 'hall': continue
    s = size(p['a']); g = quad(p['p'][0], p['p'][2], s[0] / 2, s[2] / 2, p['yaw']); thin = p['a'] in ('st_lamp', 'st_cctv', 'bollard'); g = Point(p['p'][0], p['p'][2]).buffer(.14) if thin else g; d = shapely.distance(shapely.points(X[W], Z[W]), g); near[W] = np.maximum(near[W], np.exp(-d / (.12 if thin else .2)) * (.5 if p['a'] in ('st_map', 'st_taxi', 'st_shelter', 'bicycle', 'st_smoke') else 1))
wall = shapely.distance(shapely.points(X[W], Z[W]), box(47.6, 18.1, 60, 58.1)); near[W] = np.maximum(near[W], np.exp(-wall / .3))
new[..., 1] -= near * (52 + noise(.4, 48) * 16)
kerb = np.asarray(np.fromfile(SK + 'height.bin', '<i2').reshape(960, 960)); walk = np.kron(kerb > 100, np.ones((2, 2), bool)); walk = np.asarray(Image.fromarray((kerb > 100).astype(np.uint8) * 255).resize((n, n))) > 200; new = np.where(walk[..., None], new, f0)
save('field', np.clip(new, 0, 255).round().astype(np.uint8), f0)

# —— 地上的光
near_ = json.load(open(SK + 'near.json')); buf = gzip.decompress(open(SK + 'near.bin.gz', 'rb').read()); Image.MAX_IMAGE_PIXELS = None; sg = np.asarray(Image.open(R + 'public/assets/mat/signage.png').convert('RGB').resize((1024, 1024), Image.BOX), float) / 255; sg = sg ** 2.2
def emitters(station):
    em = []; drop = (lambda x, z: cleared(x, z, .4)) if station else (lambda x, z: False)
    for c in near_['chunks']:
        if c['key'].startswith('rest'): continue
        m_ = c['n']; o = c['off']; p = np.frombuffer(buf, '<u2', m_ * 3, o).reshape(3, m_).T / 250 + np.array(c['min']); uv = np.frombuffer(buf, '<f4', m_ * 2, o + m_ * 6).reshape(2, m_).T; b = np.frombuffer(buf, 'u1', m_ * 6, o + m_ * 14).reshape(6, m_).T
        P = p.reshape(-1, 4, 3); U = uv.reshape(-1, 4, 2); B = b.reshape(-1, 4, 6)[:, 0]; N = np.cross(P[:, 2] - P[:, 0], P[:, 3] - P[:, 1]); A = np.linalg.norm(N, axis=1) / 2; N = N / (2 * A[:, None] + 1e-9); m = P.mean(1)
        for i in np.where((m[:, 1] <= 4) & ((B[:, 0] == 27) & (B[:, 4] > 20) if c['kind'] != 'glass' else (B[:, 0] > 0) & (m[:, 1] < 3.6)))[0]:
            if drop(m[i, 0], m[i, 2]): continue
            if c['kind'] != 'glass': u0, v0 = U[i].min(0); u1, v1 = U[i].max(0); t = sg[int(v0 * 1024) + 1:max(int(v1 * 1024), int(v0 * 1024) + 2), int(u0 * 1024) + 1:max(int(u1 * 1024), int(u0 * 1024) + 2)]; k = t.mean((0, 1)) * A[i] * B[i, 4] / 255; em.append((*m[i], *N[i], *(k * 2.2)))
            else: k = .22 * A[i] * B[i, 5] / 255; em.append((*m[i], *N[i], k, k * .74, k * .5))
    for b in L['buildings']:
        w, h, d = b.get('size') or b['want']; s, c = math.sin(b['yaw']), math.cos(b['yaw'])
        for i in range(5): u = (i - 2) * w / 5; em.append((b['front'][0] + c * u, 2., b['front'][1] - s * u, s, 0, c, 2.3, 1.7, 1.15))
        if b['a'] == 'tower_a':
            for y in (14, 20, 26): em.append((b['front'][0], y, b['front'][1], s, 0, c, 26, 30, 36))
    for t in L['items']:
        if t['a'] == 'vending' and not (station and gone(t)): s, c = math.sin(t['yaw']), math.cos(t['yaw']); em.append((t['p'][0] + s * .45, 1.2, t['p'][2] + c * .45, s, 0, c, 1.0, 1.05, 1.1))
    if station: em += J_em()
    return np.array(em)
def J_em():
    """车站自己的：检票厅门洞往外的光、雨棚筒灯、报刊亭、地铁口、候车棚、灯柱、贩卖机"""
    e = []; warm, cool = np.array([1, .86, .66]), np.array([.93, 1, .96]); W_ = lambda x, y, z, nx, nz, c, k: e.append((x, y, z, nx, 0, nz, *(c * k)))
    for z in np.arange(20.5, 57, 3.): W_(47.3, 2.2, z, -1, 0, warm * .6 + cool * .4, 5.2 if z < 38 else 3.6)
    for z in np.arange(21, 57, 6.): e.append((45, 3.85, z, 0, -1, 0, *(warm * 7.)))
    for p in J['place']:
        x, _, z = p['p']; s, c = math.sin(p['yaw']), math.cos(p['yaw'])
        if p['a'] == 'st_kiosk': [W_(x + s * 1.25 + c * u, 1.8, z + c * 1.25 - s * u, s, c, warm, 2.0) for u in (-1.1, 0, 1.1)]
        elif p['a'] == 'st_subway': W_(x + s * 3.6, 2.6, z + c * 3.6, s, c, cool, 1.6); e.append((x, 2.75, z + c * 1.4, 0, -1, 0, *(cool * 3.)))
        elif p['a'] in ('st_shelter', 'st_taxi'): e.append((x, 2.4, z, 0, -1, 0, *(cool * 2.2)))
        elif p['a'] == 'st_map': W_(x + s * .2, 1.9, z + c * .2, s, c, cool, .7)
        elif p['a'] == 'st_smoke': e.append((x, 2.2, z, 0, -1, 0, *(cool * .9)))
        elif p['a'] == 'st_lamp': e.append((x, 4.3, z, 0, -1, 0, *(warm * 6.)))
        elif p['a'] in ('vending', 'vending_b') and p['p'][1] < .3 and x < 44: W_(x + s * .45, 1.2, z + c * .45, s, c, np.array([1, 1.05, 1.1]), 1.)
    return e
def bake(E):
    M = 384; ax = (np.arange(M) + .5) / M * 240 - 120; gx, gz = np.meshgrid(ax, ax); I = np.zeros((M, M, 3))
    for e in E:
        r = min(60, 8 + 3 * math.sqrt(max(e[6:9]) * 12)); i0, i1 = np.clip(((np.array([e[0] - r, e[0] + r]) + 120) / 240 * M).astype(int), 0, M); j0, j1 = np.clip(((np.array([e[2] - r, e[2] + r]) + 120) / 240 * M).astype(int), 0, M)
        if i1 <= i0 or j1 <= j0: continue
        dx = gx[j0:j1, i0:i1] - e[0]; dz = gz[j0:j1, i0:i1] - e[2]; r2 = dx * dx + dz * dz + e[1] ** 2; rr = np.sqrt(r2); ce = np.maximum((dx * e[3] - e[1] * e[4] + dz * e[5]) / rr, 0) if abs(e[4]) < .9 else e[1] / rr; I[j0:j1, i0:i1] += (ce * e[1] / rr / (math.pi * r2) * np.clip(1 - rr / r, 0, 1))[..., None] * e[6:9]
    return nd.gaussian_filter(I / G['glow'], (1, 1, 0))
g0 = np.asarray(Image.open(SK + 'glow.png').convert('RGB')).astype(np.int32); a0 = bake(emitters(False)); a1 = bake(emitters(True)); enc = lambda I: np.sqrt(np.clip(I, 0, 1)) * 255; df = np.abs(enc(a0).round() - g0); jm = np.argwhere(df.max(2) > 6); print('差得多的格子', len(jm), (jm.min(0) / 1.6 - 120, jm.max(0) / 1.6 - 120) if len(jm) else ''); print('重算原图的差 最大', df.max(), '平均', round(float(df.mean()), 3))
hall = np.asarray(Image.fromarray((nd.gaussian_filter(raster(box(47.9, 18.4, 59.8, 57.8)).astype(np.float32), .3 * S) * 255).astype(np.uint8)).resize((384, 384), Image.BOX))[..., None] / 255  # 站房地板是构件，下面的光不用留
new = enc((g0 / 255) ** 2 + a1 - a0); new = (new * (1 - hall)).round().astype(np.uint8); d = np.abs(new.astype(int) - g0).max(2); new[d < 2] = g0.astype(np.uint8)[d < 2]; save('glow', new, g0.astype(np.uint8))
json.dump(meta, open(OUT + 'patch.json', 'w'))
if len(sys.argv) > 1:
    O = sys.argv[1]; os.makedirs(O, exist_ok=True)
    for k in ('mark', 'field', 'glow'):
        f = np.asarray(Image.open(SK + k + '.png').convert('RGB')).copy(); x, y, w, h = meta[k]; f[y:y + h, x:x + w] = np.asarray(Image.open(OUT + k + '.png')); s = f.shape[0] / 240; Image.fromarray(f).save(O + f'/full_{k}.png', compress_level=1); c = Image.fromarray(f[int(130 * s):int(200 * s), int(120 * s):int(200 * s)]); c.resize((1280, 1120)).save(O + f'/{k}.png')
