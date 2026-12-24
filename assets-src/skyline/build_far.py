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
    s = sty(o['props'].get('bldg:usage'), H, A, r); shift = ground(c[0], c[2])-y0 if math.hypot(c[0], c[2]) < 330 else 0.; t[..., 1] += shift; y0 += shift
    n = np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0]); l = np.linalg.norm(n, axis=1); ok = l > .02; t, n = t[ok], n[ok]/l[ok][:, None]
    keep = ~((n[:, 1] < -.5) & (t[..., 1].max(1) < y0+3)); t, n = t[keep], n[keep]
    wall = np.abs(n[:, 1]) < .35; fh = H/max(1, round(H/FH[s])); street = 1. if P['road'].distance(__import__('shapely').Point(c[0], c[2])) < 25 or r > .55 else .3
    ang = np.arctan2(n[:, 2], n[:, 0]); key = {}
    uv = np.zeros((len(t), 3, 2)); st = np.where(wall, s, 6)
    for j in np.nonzero(wall)[0]:
        m = t[j].mean(0); off = n[j, 0]*m[0]+n[j, 2]*m[2]; key.setdefault((round(ang[j]*24), round(off*2)), []).append(j)
    for js in key.values():
        a = ang[js[0]]; tx, tz = -math.sin(a), math.cos(a); u = -(t[js][..., 0]*tx+t[js][..., 2]*tz); u0, u1 = u.min(), u.max(); w = u1-u0; nb = max(1, round(w/BAY[s])) if w > 1.4 else 0
        uv[js, :, 0] = (u-u0)/max(w, .1)*nb; uv[js, :, 1] = (t[js][..., 1]-y0)/fh
    rf = ~wall; uv[rf] = t[rf][..., [0, 2]]/4-np.floor(t[rf][..., [0, 2]].min((0, 1))/4) if rf.any() else 0
    sec = int((math.atan2(c[2], c[0])/(2*math.pi)+.5)*8) % 8; V.append(t); UV.append(uv); NM.append(np.repeat(n[:, None], 3, 1)); AT.append(np.stack([np.repeat(st[:, None], 3, 1), np.full((len(t), 3), seed), np.full((len(t), 3), int(street*255)), np.clip(np.full((len(t), 3), H), 0, 255)], -1)); secs.append(np.full(len(t), sec)); cnt += len(t)
RAIL = lambda c: abs(c[0]-67.5) < 9 and abs(c[2]) < 200
for i, o in b1.items():
    if i in used: continue
    c = C[i]; d = math.hypot(c[0], c[2]); H = max(np.ptp(o['tri'][..., 1]), np.ptp(b2[i]['tri'][..., 1]) if i in b2 else 0)
    if d < 112 and H < 25: continue
    if d > 1450 or d > 900 and H < 45 or d > 650 and H < 24 or d > 420 and H < 10 or RAIL(c) and H < 20: continue
    l2 = i in b2 and (H > 58 or d < 270); add(i, b2[i] if l2 else o, l2)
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
blob = bytearray(); ch = []
for s in range(8):
    m = S == s; v = np.round(V[m].reshape(-1, 3)*20).astype('<i2'); u = np.clip(np.round(UV[m].reshape(-1, 2)*32), -32767, 32767).astype('<i2'); a = AT[m].reshape(-1, 4).astype('u1'); n = np.round(NM[m].reshape(-1, 3)*127).astype('i1')
    row = np.concatenate([v.view('u1').reshape(-1, 6), u.view('u1').reshape(-1, 4), a, n.view('u1')], 1); U, inv = np.unique(row, axis=0, return_inverse=True); inv = inv.reshape(-1)
    # 按首次出现重排，方便压缩和顶点缓存
    first = np.full(len(U), len(inv)); np.minimum.at(first, inv, np.arange(len(inv))); order = np.argsort(first); rank = np.empty_like(order); rank[order] = np.arange(len(order)); U = U[order]; idx = rank[inv].astype('<u4'); off = len(blob)
    blob += U[:, :6].copy().view('<i2').T.tobytes()+U[:, 6:10].copy().view('<i2').T.tobytes()+U[:, 10:14].T.tobytes()+U[:, 14:17].T.tobytes(); blob += b'\0'*(-len(blob) % 4); io = len(blob); dl = np.diff(idx.astype('<i4'), prepend=0).astype('<i4'); blob += dl.tobytes(); ch.append(dict(n=len(U), i=len(idx), off=off, ioff=io)); print(s, len(U), len(idx)//3)
open(sys.argv[2]+'/far.bin.gz', 'wb').write(gzip.compress(bytes(blob), 9)); json.dump(dict(chunks=ch, scale=.05, uvScale=1/32, terrain=dict(n=G, R=R, h=[round(float(x), 1) for x in T.ravel()])), open(sys.argv[2]+'/far.json', 'w'), separators=(',', ':'))
# 航空障碍灯：高于 60 米的楼顶四角
be = []
for i, o in b2.items():
    if i in used: continue
    q = o['tri'].reshape(-1, 3).astype(float); c = C.get(i, mid(o)); H = np.ptp(q[:, 1]); d = math.hypot(c[0], c[2])
    if H < 62 or d > 1450: continue
    top = q[q[:, 1] > q[:, 1].max()-4]; sh = ground(c[0], c[2])-q[:, 1].min() if d < 330 else 0
    for a in (0, 1.57, 3.14, 4.71): p = top[np.argmax(top[:, 0]*math.cos(a+.6)+top[:, 2]*math.sin(a+.6))]; be.append([round(float(p[0]), 1), round(float(p[1]+sh+1), 1), round(float(p[2]), 1)])
J = json.load(open(sys.argv[2]+'/far.json')); J['beacons'] = be; json.dump(J, open(sys.argv[2]+'/far.json', 'w'), separators=(',', ':')); print('障碍灯', len(be))
