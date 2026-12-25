"""远景天际线：130..900 米的真实楼体，一套自带材质。输出 far.bin.gz + far.json，外加地形格网 terrain。用法：python3 build_far.py cache out"""
import sys, json, math, pickle, gzip, zlib, numpy as np
sys.path.insert(0, '.'); import roads
from scipy import ndimage as nd
from scipy.interpolate import griddata
F = roads.feats(sys.argv[1]); used = pickle.load(open(sys.argv[2]+'/used.pkl', 'rb')); P = pickle.load(open(sys.argv[2]+'/plan.pkl', 'rb'))
b1 = {o['id']: o for o in F if o['kind'] == 'bldg1'}; b2 = {o['id']: o for o in F if o['kind'] == 'bldg2'}
def mid(o): q = o['tri'].reshape(-1, 3); return (q.min(0)+q.max(0))/2
C = {i: mid(o) for i, o in b1.items()}
# 地形：楼脚高程插值，路口附近压平到 0
pts = np.array([[C[i][0], C[i][2]] for i in b1]); base = np.array([o['tri'][..., 1].min() for o in b1.values()]); G = 64; R = 1600; ax = np.linspace(-R, R, G+1)
gx, gz = np.meshgrid(ax, ax); T = griddata(pts, base, (gx, gz), 'linear'); T2 = griddata(pts, base, (gx, gz), 'nearest'); T = np.where(np.isnan(T), T2, T); T = nd.gaussian_filter(T, 1.0)
d = np.hypot(gx, gz); k = np.clip((d-135)/170, 0, 1); k = k*k*(3-2*k); T = T*k
def ground(x, z): return nd.map_coordinates(T, [[(z+R)/(2*R)*G], [(x+R)/(2*R)*G]], order=1)[0]
STY = dict(curtain=0, ribbon=1, punch=2, flat=3, retail=4, narrow=5, roof=6, rail=7)
BAY = [1.6, 4.8, 2.9, 3.4, 6.0, 2.6]; FH = [3.9, 3.7, 3.3, 3.0, 4.4, 3.2]
def sty(use, H, A, r):
    if use in ('共同住宅', '住宅'): return 3
    if H > 62: return 0 if r < .72 else 1
    if use == '商業施設': return 4 if A > 900 and r < .5 else 5 if A < 260 else 1
    if use == '業務施設': return 0 if H > 34 and r < .5 else 1 if r < .75 else 2
    return 5 if A < 200 else 2
V, UV, AT, NM = [], [], [], []; cnt = 0; secs = []
def add(i, o, lod2):
    global cnt
    t = o['tri'].astype(float); c = C.get(i, mid(o)); rnd = zlib.crc32(i.encode()); r = (rnd % 1000)/1000; seed = rnd >> 10 & 255; y0 = t[..., 1].min(); H = np.ptp(t[..., 1]); q = t.reshape(-1, 3); A = np.ptp(q[:, 0])*np.ptp(q[:, 2])*.7
    kb, kf = .76+.5*((rnd >> 18 & 63)/63), .9+.22*((rnd >> 24 & 31)/31)   # 每栋的开间、层高不一样
    s = sty(o['props'].get('bldg:usage'), H, A, r); shift = ground(c[0], c[2])-y0 if math.hypot(c[0], c[2]) < 330 else 0.; t[..., 1] += shift; y0 += shift
    n = np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0]); l = np.linalg.norm(n, axis=1); ok = l > .02; t, n = t[ok], n[ok]/l[ok][:, None]
    keep = ~((n[:, 1] < -.5) & (t[..., 1].max(1) < y0+3)); t, n = t[keep], n[keep]
    wall = np.abs(n[:, 1]) < .35; fh = H/max(1, round(H/FH[s]/kf)); street = 1. if P['road'].distance(__import__('shapely').Point(c[0], c[2])) < 25 or r > .55 else .3
    ang = np.arctan2(n[:, 2], n[:, 0]); key = {}
    uv = np.zeros((len(t), 3, 2)); st = np.where(wall, s, 6)
    for j in np.nonzero(wall)[0]:
        m = t[j].mean(0); off = n[j, 0]*m[0]+n[j, 2]*m[2]; key.setdefault((round(ang[j]*24), round(off*2)), []).append(j)
    for js in key.values():
        a = ang[js[0]]; tx, tz = -math.sin(a), math.cos(a); u = -(t[js][..., 0]*tx+t[js][..., 2]*tz); u0, u1 = u.min(), u.max(); w = u1-u0; nb = max(1, round(w/BAY[s]/kb)) if w > 1.4 else 0
        uv[js, :, 0] = (u-u0)/max(w, .1)*nb; uv[js, :, 1] = (t[js][..., 1]-y0)/fh
    low = wall[:, None] & (t[..., 1] < y0+.05); t[low, 1] -= 2.5; uv[low, 1] -= 2.5/fh   # 墙脚往下多伸一截，坡地上不悬空
    rf = ~wall; uv[rf] = t[rf][..., [0, 2]]/4-np.floor(t[rf][..., [0, 2]].min((0, 1))/4) if rf.any() else 0
    sec = int((math.atan2(c[2], c[0])/(2*math.pi)+.5)*8) % 8; V.append(t); UV.append(uv); NM.append(np.repeat(n[:, None], 3, 1)); AT.append(np.stack([np.repeat(st[:, None], 3, 1), np.full((len(t), 3), seed), np.full((len(t), 3), int(street*255)), np.clip(np.full((len(t), 3), H), 0, 255)], -1)); secs.append(np.full(len(t), sec)); cnt += len(t)
RAIL = lambda c: abs(c[0]-67.5) < 9 and abs(c[2]) < 200
for i, o in b1.items():
    if i in used: continue
    c = C[i]; d = math.hypot(c[0], c[2]); H = max(np.ptp(o['tri'][..., 1]), np.ptp(b2[i]['tri'][..., 1]) if i in b2 else 0)
    if d < 112 and H < 25: continue
    if d > 1450 or d > 900 and H < 45 or d > 650 and H < 30 or d > 420 and H < 15 or d > 270 and H < 9 or RAIL(c) and H < 20: continue
    l2 = i in b2 and (H > 58 or d < 215); add(i, b2[i] if l2 else o, l2)
b_n = cnt
# 高架桥和天桥的真实网格（可拆高架段以外的部分）
for o in F:
    if o['kind'] != 'brid2': continue
    t = o['tri'].astype(float); m = t.mean(1); t = t[~((np.abs(m[:, 0]-67) < 26) & (np.abs(m[:, 2]) < 97)) & (np.hypot(m[:, 0], m[:, 2]) > 100) & (np.hypot(m[:, 0], m[:, 2]) < 700)]
    if not len(t): continue
    n = np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0]); l = np.linalg.norm(n, axis=1); t, n = t[l > .3], n[l > .3]/l[l > .3][:, None]
    if not len(t): continue
    m = t.mean(1); sec = ((np.arctan2(m[:, 2], m[:, 0])/(2*math.pi)+.5)*8).astype(int) % 8; V.append(t); UV.append(t[..., [0, 2]]/4 % 512); NM.append(np.repeat(n[:, None], 3, 1)); AT.append(np.broadcast_to(np.array([7, 90, 0, 0]), (len(t), 3, 4)).copy()); secs.append(sec); cnt += len(t)
V = np.concatenate(V); UV = np.concatenate(UV); AT = np.concatenate(AT); NM = np.concatenate(NM); S = np.concatenate(secs); print('楼', b_n, '桥', cnt-b_n, '三角形；范围', V.min((0, 1)), V.max((0, 1)))
# —— 远处的地面（路口网格以外）：道路遮罩、标线、路灯、停着的车
from shapely.geometry import Polygon, Point, LineString, box, MultiPoint
from shapely.ops import unary_union, linemerge
from shapely import affinity, contains_xy, prepare
from scipy.spatial import Delaunay
from skimage.morphology import skeletonize
from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS = None
FR, NR, LR = 420., 120., 300.; rng = np.random.default_rng(61); Z = roads.zones(F, FR+20); inner = box(-NR, -NR, NR, NR)
def polys(g): return [q for q in getattr(g, 'geoms', [g]) if q.geom_type == 'Polygon' and q.area > .05]
road = unary_union([p.buffer(.6).buffer(-1.2).buffer(.6) for p in polys(Z['road'].difference(Z['island']))]); road = road.difference(inner).union(P['road'].intersection(inner)); walk = Z['walk'].union(Z['island'])
def rast(g, n, r, ss=1):
    m = n*ss; k = m/(2*r); im = Image.new('L', (m, m)); d = ImageDraw.Draw(im)
    for p in polys(g):
        d.polygon([((x+r)*k, (z+r)*k) for x, z in p.exterior.coords], fill=255)
        for h in p.interiors: d.polygon([((x+r)*k, (z+r)*k) for x, z in h.coords], fill=0)
    return np.asarray(im.resize((n, n), Image.BOX) if ss > 1 else im)
N_ = 2048; rm = rast(road, N_, FR) > 127; px = 2*FR/N_; sdf_ = (nd.distance_transform_edt(rm)-nd.distance_transform_edt(~rm))*px; cov = np.maximum(rast(walk.buffer(.3), N_, FR), rm*255)
# 中心线：距离场的脊
sk = skeletonize(rm) & (sdf_ > 2.6); js, is_ = np.nonzero(sk); SP = np.stack([(is_+.5)*px-FR, (js+.5)*px-FR], -1); SW = sdf_[js, is_]
Xs = unary_union([unary_union([Polygon(t).buffer(.01) for t in o['tri'][:, :, [0, 2]].astype(float) if Polygon(t).area > 1e-3]) for o in F if o['kind'] == 'tran3' and o['props'].get('tran:function') == '車道交差部' and np.abs(o['tri'][..., [0, 2]]).max((0, 1)).max() < FR+60])
from scipy.spatial import cKDTree
KT = cKDTree(SP)
def along(p, r=9.):   # 路的走向：附近中心线点的主方向
    q = SP[KT.query_ball_point(p, r)]
    if len(q) < 6: return None
    c = np.cov((q-q.mean(0)).T); w, v = np.linalg.eigh(c); return v[:, 1] if w[1] > 8*w[0] else None
white, yellow, cw = [], [], []
prepare(Xs); xin = contains_xy(Xs.buffer(5), SP[:, 0], SP[:, 1])
for g in polys(road):   # 外侧线
    if g.area > 60: white.append(g.buffer(-.55).boundary.buffer(.075, cap_style=2))
for p, w, x in zip(SP, SW, xin):
    if x or max(abs(p)) > LR: continue
    if w > 4.2: yellow.append(Point(p).buffer(.13 if w < 6 else .15, 4))
    elif w > 2.9 and (p[0]*.7+p[1]*.7) % 7 < 3: white.append(Point(p).buffer(.13, 4))
for sg in polys(Xs):   # 人行横道：路口面和路段面的交界往路段里退 2 米
    if max(abs(sg.centroid.x), abs(sg.centroid.y)) > LR-20: continue
    for i in np.nonzero(np.hypot(SP[:, 0]-sg.centroid.x, SP[:, 1]-sg.centroid.y) < math.sqrt(sg.area)+12)[0]:
        d_ = sg.distance(Point(SP[i]))
        if not 2.2 < d_ < 2.2+px*1.5 or SW[i] < 2.8 or max(abs(SP[i])) < NR+3 or any(np.hypot(*(SP[i]-c)) < 7 for c in cw): continue
        u = along(SP[i]); 
        if u is None: continue
        cw.append(SP[i]); v = np.array([-u[1], u[0]]); w = SW[i]+1; core = road.buffer(-.3)
        for k in np.arange(-w, w, .9): q = SP[i]+v*k; white.append(Polygon([q-u*2, q+u*2, q+u*2+v*.45, q-u*2+v*.45]).intersection(core))
        m = np.array([sg.centroid.x, sg.centroid.y]); sgn = np.sign((SP[i]-m)@u) or 1; q = SP[i]+u*sgn*4.4; white.append(Polygon([q-v*w-u*.2, q+v*w-u*.2, q+v*w+u*.2, q-v*w+u*.2]).intersection(core))
CWU = unary_union([Point(c).buffer(5) for c in cw]) if cw else Polygon(); YL = unary_union(yellow).difference(CWU).difference(inner); WH = unary_union([g for g in white if not g.is_empty]).difference(inner)
Lm = np.stack([rast(WH, 4096, LR, 2), rast(YL, 4096, LR, 2), np.zeros((4096, 4096), np.uint8)], -1); Image.fromarray(Lm).save(sys.argv[2]+'/farline.png', optimize=True)
# 路灯
lamps = []
for g in polys(road):
    for ring in [g.exterior, *g.interiors]:
        if ring.length < 60: continue
        for t in np.arange(rng.uniform(4, 14), ring.length, 31):
            a = np.array(ring.interpolate(t).coords[0]); b = np.array(ring.interpolate(t+.4).coords[0]); u = (b-a)/(np.linalg.norm(b-a)+1e-9); n = np.array([-u[1], u[0]]); n = n if road.contains(Point(a+n*.6)) else -n
            if max(abs(a)) < NR+2 or max(abs(a)) > 390 or any(np.hypot(*(a-l[0])) < 17 for l in lamps) or not road.contains(Point(a+n*2.4)): continue
            lamps.append((a-n*.7, n))
gl = np.zeros((N_, N_), np.float32); yy, xx = np.mgrid[-40:41, -40:41]*px
for p, n in lamps:
    q = p+n*1.6; i, j = int((q[0]+FR)/px), int((q[1]+FR)/px)
    if 41 < i < N_-41 and 41 < j < N_-41: gl[j-40:j+41, i-40:i+41] += (1+(xx**2+yy**2)/49)**-2
Image.fromarray(np.stack([np.clip(127.5+sdf_/6.4*127.5, 0, 255), cov, np.sqrt(np.clip(gl/1.6, 0, 1))*255], -1).astype(np.uint8)).save(sys.argv[2]+'/farmask.png', optimize=True)
# 网格：里圈边上和近处地面同高，往外渐渐变成真实坡度
HB = np.frombuffer(open(sys.argv[2]+'/height.bin', 'rb').read(), '<i2').reshape(960, 960)/1000.
def hb(x, z): return HB[np.clip(((z+NR)*4).astype(int), 0, 959), np.clip(((x+NR)*4).astype(int), 0, 959)]
def gy(x, z):
    x, z = np.atleast_1d(x).astype(float), np.atleast_1d(z).astype(float); m = np.maximum(np.abs(x), np.abs(z)); w = np.clip((m-NR)/14, 0, 1); w = w*w*(3-2*w); g = nd.map_coordinates(T, [(z+R)/(2*R)*G, (x+R)/(2*R)*G], order=1); return hb(x*NR/np.maximum(m, 1), z*NR/np.maximum(m, 1))*(1-w)+g*w
t_ = np.linspace(-NR, NR, 241); E_ = [np.stack([t_, np.full(241, s_*NR)], -1) for s_ in (-1, 1)]+[np.stack([np.full(241, s_*NR), t_], -1) for s_ in (-1, 1)]; pts = E_
def grid(a, b, st): q = np.arange(-b, b+st/2, st); x, z = np.meshgrid(q, q); k = np.maximum(np.abs(x), np.abs(z)) > a; return np.stack([x[k], z[k]], -1)
A = np.unique(np.round(np.concatenate(pts+[grid(121, 130, 2.5), grid(131, 180, 6), grid(181, 420, 15), grid(421, 1600, 59)]), 3), axis=0); tri = Delaunay(A).simplices; c = A[tri].mean(1); tri = tri[np.maximum(np.abs(c[:, 0]), np.abs(c[:, 1])) > NR]
v1, v2 = A[tri[:, 1]]-A[tri[:, 0]], A[tri[:, 2]]-A[tri[:, 0]]; cr = v1[:, 0]*v2[:, 1]-v1[:, 1]*v2[:, 0]; tri = tri[np.abs(cr) > 1e-6]; cr = cr[np.abs(cr) > 1e-6]; tri = np.where((cr > 0)[:, None], tri[:, ::-1], tri); gv = np.stack([A[:, 0], gy(A[:, 0], A[:, 1]), A[:, 1]], -1)
fg = np.cross(gv[tri[:, 1]]-gv[tri[:, 0]], gv[tri[:, 2]]-gv[tri[:, 0]]); gn = np.zeros_like(gv); [np.add.at(gn, tri[:, k], fg) for k in range(3)]; gn /= np.linalg.norm(gn, axis=1)[:, None]+1e-9
open(sys.argv[2]+'/farground.bin', 'wb').write(gv.astype('<f4').tobytes()+gn.astype('<f4').tobytes()+tri.astype('<u4').tobytes()); print('远地面', len(gv), len(tri), '路灯', len(lamps), '横道', len(cw))
# 剪影：路灯杆、停着的车。样式 8 车漆 9 白灯 10 红灯 11 深色
def push(q, st, seed, sec=8):
    """q: 若干四边形 [4,3]，外侧看逆时针"""
    global cnt
    q = np.asarray(q, float); t = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); n = np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0]); n /= np.linalg.norm(n, axis=1)[:, None]+1e-9
    XV.append(t); XU.append(np.zeros((len(t), 3, 2))); XN.append(np.repeat(n[:, None], 3, 1)); XA.append(np.broadcast_to(np.array([st, seed, 0, 0]), (len(t), 3, 4)).copy())
XV, XU, XN, XA = [], [], [], []
def bx(o, u, x0, x1, y0, y1, z0, z1, top=None):   # u 前方；x 沿前方，z 沿右手；top 收进 (前, 后, 侧)
    v = np.array([-u[1], u[0]]); f, b, s_ = top or (0, 0, 0); P3 = lambda x, y, z: (o[0]+u[0]*x+v[0]*z, o[1]+y, o[2]+u[1]*x+v[1]*z)
    a = [P3(x0, y0, z0), P3(x1, y0, z0), P3(x1, y0, z1), P3(x0, y0, z1)]; c = [P3(x0+b, y1, z0+s_), P3(x1-f, y1, z0+s_), P3(x1-f, y1, z1-s_), P3(x0+b, y1, z1-s_)]; Q = [[a[1], a[0], c[0], c[1]], [a[2], a[1], c[1], c[2]], [a[3], a[2], c[2], c[3]], [a[0], a[3], c[3], c[0]], [c[0], c[3], c[2], c[1]]]
    m = np.mean(a+c, 0); return [q if np.cross(np.subtract(q[1], q[0]), np.subtract(q[2], q[0]))@(np.mean(q, 0)-m) > 0 else q[::-1] for q in Q]
for p, n in lamps:
    if np.hypot(*p) > 330: continue
    o = (p[0], float(gy(p[0], p[1])[0]), p[1]); push(bx(o, n, -.06, .06, 0, 7.8, -.06, .06), 11, 0); push(bx((o[0], o[1]+7.7, o[2]), n, 0, 2.0, 0, .08, -.04, .04), 11, 0); push(bx((o[0], o[1]+7.6, o[2]), n, 1.4, 2.1, 0, .1, -.13, .13), 9, 30)
cars = []
for i in rng.permutation(len(SP)):
    p = SP[i]; w = SW[i]
    if not NR+4 < max(abs(p)) < 330 or w < 4 or Xs.contains(Point(p)) or len(cars) >= 34: continue
    u = along(p)
    if u is None: continue
    u = u*rng.choice([-1, 1]); q = p+np.array([u[1], -u[0]])*w*(.45 if w < 7 else rng.choice([.3, .68])); h = np.hypot(*q); near_ = [c for c in cars if np.hypot(*(c-q)) < 6.5]
    if near_ or h > 240 and rng.random() < .5 or CWU.contains(Point(q)): continue
    cars.append(q); o = (q[0], float(gy(q[0], q[1])[0]), q[1]); van = rng.random() < .25; sd_ = int(rng.integers(0, 255)); L = 2.2; H2 = 1.95 if van else 1.42; on = rng.random() < .75
    push(bx(o, u, -L, L, .22, .62, -.84, .84, None), 8, sd_); push(bx((o[0], o[1]+.62, o[2]), u, -L, L, 0, .26, -.84, .84, (.12, .06, .07)), 8, sd_)
    push(bx((o[0], o[1]+.88, o[2]), u, -L+(.05 if van else .35), L-(.5 if van else 1.15), 0, H2-.94, -.76, .76, (.55, .1 if van else .5, .14)), 11, 0); push(bx((o[0], o[1]+H2-.06, o[2]), u, -L+(.15 if van else .85), L-(1.05 if van else 1.7), 0, .06, -.62, .62, (.08, .08, .05)), 8, sd_)
    for x in (-1.35, 1.35):
        for z in (-.86, .68): push(bx(o, u, x-.31, x+.31, 0, .62, z, z+.18, (.12, .12, 0)), 11, 0)
    for z in (-.78, .48): push(bx((o[0], o[1]+.6, o[2]), u, L-.02, L+.02, 0, .16, z, z+.3)[1:2], 9 if on else 11, 255); push(bx((o[0], o[1]+.62, o[2]), u, -L-.02, -L+.02, 0, .14, z, z+.3)[3:4], 10 if on else 11, 0)
print('远处的车', len(cars)); m = np.concatenate(XV).mean(1); V = np.concatenate([V, *XV]); UV = np.concatenate([UV, *XU]); NM = np.concatenate([NM, *XN]); AT = np.concatenate([AT, *XA]); S = np.concatenate([S, ((np.arctan2(m[:, 2], m[:, 0])/(2*math.pi)+.5)*8).astype(int) % 8])
blob = bytearray(); ch = []
for s in range(8):
    m = S == s; v = np.round(V[m].reshape(-1, 3)*20).astype('<i2'); u = np.clip(np.round(UV[m].reshape(-1, 2)*32), -32767, 32767).astype('<i2'); a = AT[m].reshape(-1, 4).astype('u1'); n = np.round(NM[m].reshape(-1, 3)*127).astype('i1')
    row = np.concatenate([v.view('u1').reshape(-1, 6), u.view('u1').reshape(-1, 4), a, n.view('u1')], 1); U, inv = np.unique(row, axis=0, return_inverse=True); inv = inv.reshape(-1)
    # 按首次出现重排，方便压缩和顶点缓存
    first = np.full(len(U), len(inv)); np.minimum.at(first, inv, np.arange(len(inv))); order = np.argsort(first); rank = np.empty_like(order); rank[order] = np.arange(len(order)); U = U[order]; idx = rank[inv].astype('<u4'); off = len(blob)
    blob += U[:, :6].copy().view('<i2').T.tobytes()+U[:, 6:10].copy().view('<i2').T.tobytes()+U[:, 10:14].T.tobytes()+U[:, 14:17].T.tobytes(); blob += b'\0'*(-len(blob) % 4); io = len(blob); dl = np.diff(idx.astype('<i4'), prepend=0).astype('<i4'); blob += dl.tobytes(); ch.append(dict(n=len(U), i=len(idx), off=off, ioff=io)); print(s, len(U), len(idx)//3)
open(sys.argv[2]+'/far.bin.gz', 'wb').write(gzip.compress(bytes(blob), 9)); json.dump(dict(chunks=ch, scale=.05, uvScale=1/32, ground=dict(verts=len(gv), tris=len(tri), R=FR, lineR=LR)), open(sys.argv[2]+'/far.json', 'w'), separators=(',', ':'))
# 航空障碍灯：高于 60 米的楼顶四角
be = []
for i, o in b2.items():
    if i in used: continue
    q = o['tri'].reshape(-1, 3).astype(float); c = C.get(i, mid(o)); H = np.ptp(q[:, 1]); d = math.hypot(c[0], c[2])
    if H < 62 or d > 1450: continue
    top = q[q[:, 1] > q[:, 1].max()-4]; sh = ground(c[0], c[2])-q[:, 1].min() if d < 330 else 0
    for a in (0, 1.57, 3.14, 4.71): p = top[np.argmax(top[:, 0]*math.cos(a+.6)+top[:, 2]*math.sin(a+.6))]; be.append([round(float(p[0]), 1), round(float(p[1]+sh+1), 1), round(float(p[2]), 1)])
J = json.load(open(sys.argv[2]+'/far.json')); J['beacons'] = be; json.dump(J, open(sys.argv[2]+'/far.json', 'w'), separators=(',', ':')); print('障碍灯', len(be))
