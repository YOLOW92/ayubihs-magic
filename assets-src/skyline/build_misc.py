"""招牌和店面映在地上的光 glow.png（平方根编码）、井盖和雨水篦图集 cover.png、树叶图集 leaf.png。用法：python3 build_misc.py out signage.png signage.json"""
import sys, json, math, gzip, pickle, numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd
OUT = sys.argv[1]; meta = json.load(open(OUT+'/near.json')); buf = gzip.decompress(open(OUT+'/near.bin.gz', 'rb').read()); sg = np.asarray(Image.open(sys.argv[2]).convert('RGB').resize((1024, 1024), Image.BOX), float)/255; sg = sg**2.2
em = []; big = []; own = []   # 位置、法线、颜色×面积
for c in meta['chunks']:
    if c['key'].startswith('rest'): continue   # 正式大楼到位前，后面余下的那截不露面
    n = c['n']; o = c['off']; p = np.frombuffer(buf, '<u2', n*3, o).reshape(3, n).T/250+np.array(c['min']); uv = np.frombuffer(buf, '<f4', n*2, o+n*6).reshape(2, n).T; b = np.frombuffer(buf, 'u1', n*6, o+n*14).reshape(6, n).T
    P = p.reshape(-1, 4, 3); U = uv.reshape(-1, 4, 2); B = b.reshape(-1, 4, 6)[:, 0]; N = np.cross(P[:, 2]-P[:, 0], P[:, 3]-P[:, 1]); A = np.linalg.norm(N, axis=1)/2; N = N/(2*A[:, None]+1e-9); m = P.mean(1)
    for i in range(len(P)):
        if m[i, 1] > 26: continue
        if c['kind'] != 'glass' and B[i, 0] == 27 and B[i, 4] > 20:
            u0, v0 = U[i].min(0); u1, v1 = U[i].max(0); t = sg[int(v0*1024)+1:max(int(v1*1024), int(v0*1024)+2), int(u0*1024)+1:max(int(u1*1024), int(u0*1024)+2)]; k = t.mean((0, 1))*A[i]*B[i, 4]/255; (big if m[i, 1] > 4 else em).append((*m[i], *N[i], *(k*2.2))); m[i, 1] > 4 and own.append(c['key'][5:] if c['key'].startswith('slot') else '')
        # 玻璃的 a 通道是开灯亮度
        elif c['kind'] == 'glass' and B[i, 0] > 0 and m[i, 1] < 3.6: k = .22*A[i]*B[i, 5]/255; em.append((*m[i], *N[i], k*1.0, k*.74, k*.5))
# 可拆楼和大楼的店面、大屏：按摆放表估
L = json.load(open(OUT+'/layout.json'))
for b in L['buildings']:
    w, h, d = b.get('size') or b['want']; s, c = math.sin(b['yaw']), math.cos(b['yaw'])
    for i in range(5):
        u = (i-2)*w/5; em.append((b['front'][0]+c*u, 2., b['front'][1]-s*u, s, 0, c, 2.3, 1.7, 1.15))
    if b['a'] == 'tower_a':
        for y in (14, 20, 26): em.append((b['front'][0], y, b['front'][1], s, 0, c, 26, 30, 36))
for t in L['items']:
    if t['a'] == 'vending': s, c = math.sin(t['yaw']), math.cos(t['yaw']); em.append((t['p'][0]+s*.45, 1.2, t['p'][2]+c*.45, s, 0, c, 1.0, 1.05, 1.1))
# 高处的竖招牌、墙面广告并成真灯（渲染的格子灯），挑离路口近、最亮的；低处店面烤进 glow
B2 = np.array(big); w = B2[:, 6:9].sum(1); left = np.ones(len(B2), bool); LT = []
for i in np.argsort(-w/(20+np.hypot(B2[:, 0], B2[:, 2]))):
    if not left[i] or len(LT) >= 40: continue
    m = left & (np.linalg.norm(B2[:, :3]-B2[i, :3], axis=1) < 5.5); left &= ~m; c = B2[m, 6:9].sum(0); q = (B2[m, :3]*w[m, None]).sum(0)/w[m].sum(); n = B2[m, 3:6].mean(0); q = q+n*2.0; I = float(c.max()); LT.append([*[round(float(v), 2) for v in q], *[round(float(v/I), 3) for v in c], round(min(I*1.7, 24), 2), own[i]])
    if math.hypot(q[0], q[2]) > 105 or I < .8: LT.pop()
print('招牌灯', len(LT), [l[6] for l in LT[:12]])
E = np.array(em); print('发光面', len(E)); M = 384; ax = (np.arange(M)+.5)/M*240-120; gx, gz = np.meshgrid(ax, ax); I = np.zeros((M, M, 3))
for e in E:
    r = min(60, 8+3*math.sqrt(max(e[6:9])*12)); i0, i1 = np.clip(((np.array([e[0]-r, e[0]+r])+120)/240*M).astype(int), 0, M); j0, j1 = np.clip(((np.array([e[2]-r, e[2]+r])+120)/240*M).astype(int), 0, M)
    if i1 <= i0 or j1 <= j0: continue
    dx = gx[j0:j1, i0:i1]-e[0]; dz = gz[j0:j1, i0:i1]-e[2]; r2 = dx*dx+dz*dz+e[1]**2; rr = np.sqrt(r2); ce = np.maximum((dx*e[3]-e[1]*e[4]+dz*e[5])/rr, 0) if abs(e[4]) < .9 else e[1]/rr; I[j0:j1, i0:i1] += (ce*e[1]/rr/(math.pi*r2)*np.clip(1-rr/r, 0, 1))[..., None]*e[6:9]
print('地面照度 最大/均值', I.max(), I.mean()); K = float(np.percentile(I, 99.7)); I = nd.gaussian_filter(I, (1, 1, 0)); Image.fromarray((np.sqrt(np.clip(I/K, 0, 1))*255).round().astype(np.uint8)).save(OUT+'/glow.png', optimize=True)
json.dump({**json.load(open(OUT+'/ground.json')), 'glow': K}, open(OUT+'/ground.json', 'w'))
# —— 井盖：高度图 → 法线，存 RGB=法线xy+亮度。四格 512
S = 512; yy, xx = np.mgrid[0:S, 0:S]; x = (xx+.5)/S*2-1; y = (yy+.5)/S*2-1; r = np.hypot(x, y); a = np.arctan2(y, x)
def disc(h, lum, alpha): return h, lum, alpha
rim = np.clip((.985-r)*90, 0, 1); gap = np.exp(-((r-.86)/.012)**2)
h1 = .5+.5*np.clip(np.sin(a*24)*np.sin(r*46)*4, -.0, 1)*(r < .8)*(r > .22); h1 = np.where(r < .2, .6+.4*(np.cos(a*6) > 0), h1); h1 = h1-gap*.9; h1 = np.where(r > .88, .55, h1)
h2 = .4+.6*((np.abs((x*9) % 1-.5) < .27) & (np.abs((y*9) % 1-.5) < .27))*(r < .82)-gap*.9; h2 = np.where(r > .88, .55, h2)
q = np.maximum(np.abs(x), np.abs(y)); h3 = .45+.55*((np.abs(((x+y)*8) % 1-.5) < .13) | (np.abs(((x-y)*8) % 1-.5) < .13))*(q < .84)-np.exp(-((q-.88)/.012)**2)*.9-(np.abs(x) < .008)*.8
bar = (np.abs((x*11) % 1-.5) > .24) | (np.abs(y) < .05) | (np.abs(y) > .9) | (np.abs(x) > .93); h4 = np.where(bar, .8, -1.2)
at = np.zeros((S*2, S*2, 4))
for k, (h, m) in enumerate([(h1, r < .985), (h2, r < .985), (h3, q < .985), (h4, q < .985)]):
    h = nd.gaussian_filter(h, 1.2); g = 5.5; nx = -np.gradient(h, axis=1)*g; ny = -np.gradient(h, axis=0)*g; l = np.sqrt(nx*nx+ny*ny+1); rng = np.random.default_rng(k); nz = nd.gaussian_filter(rng.standard_normal((S, S)), 5); nz /= nz.std()
    lum = np.clip(.5+.28*(h-.5)+nz*.07, 0, 1); lum = np.where(h < -.3, .02, lum); j, i = divmod(k, 2); at[j*S:(j+1)*S, i*S:(i+1)*S] = np.stack([nx/l*.5+.5, ny/l*.5+.5, lum, nd.gaussian_filter(m.astype(float), .8)], -1)
Image.fromarray((at*255).round().astype(np.uint8)).save(OUT+'/cover.png', optimize=True)
# —— 树叶：2x2 格，每格一小枝榉树叶
W = 1024; im = Image.new('RGBA', (W*2, W*2), (60, 62, 24, 0)); rng = np.random.default_rng(3); d = ImageDraw.Draw(im)
def leaf(cx, cz, an, L, col):
    t = np.linspace(0, 1, 13); wd = np.sin(np.pi*t**.8)*.21*L*(1-.15*t); ca, sa = math.cos(an), math.sin(an); up = [(cx+ca*L*q-sa*v, cz+sa*L*q+ca*v) for q, v in zip(t, wd)]; dn = [(cx+ca*L*q+sa*v, cz+sa*L*q-ca*v) for q, v in zip(t, wd)]; d.polygon(up+dn[::-1], fill=col); dk = tuple(int(c*.72) for c in col[:3])+(255,); d.line([(cx, cz), (cx+ca*L*.95, cz+sa*L*.95)], fill=dk, width=3)
    for q in (.25, .4, .55, .7): v = np.interp(q, t, wd)*.8; b = (cx+ca*L*q, cz+sa*L*q); d.line([b, (b[0]+ca*v-sa*v, b[1]+sa*v+ca*v)], fill=dk, width=2); d.line([b, (b[0]+ca*v+sa*v, b[1]+sa*v-ca*v)], fill=dk, width=2)
for k in range(4):
    ox, oy = (k % 2)*W, (k//2)*W; cx, cy = ox+W/2, oy+W*.97; an = -math.pi/2+rng.uniform(-.1, .1)
    def twig(x, y, a, L, dep):
        n = 7; px, py = x, y
        for i in range(n):
            a += rng.normal(0, .1); nx, ny = px+math.cos(a)*L/n, py+math.sin(a)*L/n; d.line([(px, py), (nx, ny)], fill=(58, 46, 34, 255), width=max(3, int(9-dep*4-i*.5))); px, py = nx, ny
            for sgn in (-1, 1):
                if dep < 1 and i in (1, 2, 4) and rng.random() < .85: twig(px, py, a+sgn*rng.uniform(.5, .9), L*rng.uniform(.4, .6), dep+1)
                elif rng.random() < .85:
                    g = rng.random(); col = (int(92+70*g), int(98+22*g), int(34+8*g)) if rng.random() < .55 else (int(52+22*g), int(76+18*g), int(30+8*g)); leaf(px, py, a+sgn*rng.uniform(.6, 1.2), rng.uniform(80, 128), col+(255,))
        leaf(px, py, a, rng.uniform(80, 120), (96, 100, 38, 255))
    twig(cx, cy, an, W*.8, 0)
al = np.asarray(im)[..., 3]; rgb = np.asarray(im)[..., :3].astype(float); m = (al > 0).astype(float)
for s in (2, 6, 20, 60): w = nd.gaussian_filter(m, s); bl = np.stack([nd.gaussian_filter(rgb[..., c]*m, s) for c in range(3)], -1)/np.maximum(w, 1e-4)[..., None]; fill = (m < .5) & (w > .02); rgb[fill] = bl[fill]; m = np.maximum(m, fill)
Image.fromarray(np.concatenate([rgb.clip(0, 255), al[..., None]], -1).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(OUT+'/leaf.png', optimize=True)
# —— 井盖和雨水篦的位置 [x, z, yaw, 格, 半宽, 半长]
from shapely.geometry import Point, box
P = pickle.load(open(OUT+'/plan.pkl', 'rb')); road = P['road']; rb = road.boundary; rng = np.random.default_rng(17); cv = []; clear = P['cross_all'].buffer(.8)
for g in getattr(rb, 'geoms', [rb]):
    if g.length < 40: continue
    t = rng.uniform(4, 12)
    while t < g.length:
        a, b = np.array(g.interpolate(t).coords[0]), np.array(g.interpolate(t+.3).coords[0]); u = (b-a)/.3; n = np.array([-u[1], u[0]]); n = n if road.contains(Point(a+n*.3)) else -n; q = a+n*.27
        if np.abs(a).max() < 116 and not clear.contains(Point(q)): cv.append([*q, math.atan2(-u[1], u[0]), 3, .25, .2])
        t += rng.uniform(13, 21)
for x, z, k in [(-3.4, .8, 0), (9.6, -5.2, 1), (-14.2, 6.8, 0), (22.4, 3.4, 1), (-41.2, -7.4, 0), (17.4, -36, 1), (-16.4, 30.6, 0), (52, 4.2, 0), (-68, -8, 1), (21.8, -58, 0), (-25.6, -28.2, 1), (-24, 48, 1), (-.8, -9.6, 1), (13.2, 9.4, 0), (74, 6, 1), (28, -84, 0)]:
    if road.contains(Point(x, z)): cv.append([x, z, rng.uniform(0, 6.28), k, .325, .325])
for x, z, yw in [(27, 21.4, 0), (-30, 11.6, .4), (-1.6, -25.6, .12), (24.6, -9.8, .2), (37.4, 31, .1), (18.4, 29.2, .1), (-52, -19.6, .08), (-41, 27, .2)]:
    if not road.contains(Point(x, z)): cv.append([x, z, yw, 2, .45, .3 if rng.random() < .5 else .45])
J = json.load(open(OUT+'/ground.json')); J['signs'] = LT; J['covers'] = [[round(float(v), 3) for v in c] for c in cv]; J['islands'] = [[[round(float(a), 2), round(float(b), 2)] for a, b in p.simplify(.05).exterior.coords] for p in P['island'] if np.abs(np.array(p.exterior.coords)).max() < 90]; json.dump(J, open(OUT+'/ground.json', 'w')); print('井盖', len(cv), '花坛', len(J['islands']))
