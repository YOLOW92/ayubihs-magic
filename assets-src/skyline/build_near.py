"""近圈（130 米内）不可拆的楼：用 PLATEAU 占地和高度，生成真有进深的立面，走渲染模块的城市材质（层号、顶点色按 CONTRACTS）。
输出 near.bin + near.json：四边形流（不带索引，每 4 点一个四边形），按象限和材质分块。用法：python3 build_near.py cache out signage.json"""
import sys, json, math, pickle, zlib, numpy as np
sys.path.insert(0, '.'); import roads
import mapbox_earcut as earcut
from shapely.geometry import Polygon, Point, LineString, box
from shapely.ops import unary_union
from shapely import affinity, prepare
CELLS = {}; SG = {c['name']: dict(u0=c['uv'][0], v0=c['uv'][1], u1=c['uv'][2], v1=c['uv'][3], name=c['name'], kind=c['kind'], city=c['city']) for c in json.load(open(sys.argv[3]))['cells']}
for c in SG.values():
    if c['city'] and (c['kind'] != 'poster' or c['name'] in ('p_movie', 'p_live', 'p_hair', 'p_travel', 'p_highball')): CELLS.setdefault(c['kind'], []).append(c)
def pick(k, r, seen=None):
    L = CELLS[k]; c = L[int(r.integers(len(L)))]
    if seen is not None:   # 同一根柱子上不重复
        for _ in range(8):
            if c['name'] not in seen: break
            c = L[int(r.integers(len(L)))]
        seen.add(c['name'])
    return c
F = roads.feats(sys.argv[1]); P = pickle.load(open(sys.argv[2]+'/plan.pkl', 'rb')); LAY = json.load(open(sys.argv[2]+'/layout.json'))
CW, CR, CB, TW, TBE, TBR, BR, PL, PAN, GAL, PAI = range(11); ROOF, WOOD, PLA = 17, 18, 19; SHUT, FAB, SIGN, SCR, ROOM = 25, 26, 27, 28, 29; KERB = 16
buckets = {}
def emit(key, kind, pts, uv, lay, seed, col):
    """pts 4x3 外侧看逆时针；col 4x4 或 (r,g,b,a)"""
    col = np.asarray(col, float); col = np.broadcast_to(col, (4, 4)); buckets.setdefault((key, kind), []).append((np.asarray(pts, float), np.asarray(uv, float), lay, seed, col))
class Wall:
    """一段立面的局部坐标：u 沿墙向右（外侧看），y 高，d 向外"""
    def __init__(s, a, b, base, key, grime): a, b = np.array(a, float), np.array(b, float); s.L = np.linalg.norm(b-a); s.t = (b-a)/s.L; s.n = np.array([-s.t[1], s.t[0]]); s.o, s.base, s.key, s.g = a, base, key, grime
    def P(s, u, y, d): q = s.o+s.t*u+s.n*d; return (q[0], s.base+y, q[1])
    def ao(s, y): return .5+.5*min(1, max(0, y)/5.5)**.6
    def quad(s, u0, u1, y0, y1, d, lay, seed, kind='o', ao=1., em=0., exp=.7, uv=None, g=None, flip=False):
        if u1-u0 < .01 or y1-y0 < .01: return
        p = [s.P(u0, y0, d), s.P(u1, y0, d), s.P(u1, y1, d), s.P(u0, y1, d)]; w = [(u0, -y0), (u1, -y0), (u1, -y1), (u0, -y1)] if uv is None else [(uv['u0'], uv['v1']), (uv['u1'], uv['v1']), (uv['u1'], uv['v0']), (uv['u0'], uv['v0'])]
        g = s.g if g is None else g; c = [(ao*s.ao(y), min(1, g*(1.25 if y < 2 else 1)), em, exp) for y in (y0, y0, y1, y1)]; emit(s.key, kind, p, w, lay, seed, c)
    def pane(s, u0, u1, y0, y1, d, rm, ao=1., exp=1.):
        """看得见屋里的玻璃。uv = 离这间屋左边、离地板多少米；层号位 = 屋宽（分米，0 = 实心深色玻璃）；色 b = 房间格号，a = 开灯亮度（0 = 关着）"""
        if u1-u0 < .01 or y1-y0 < .01: return
        x0, W, fy, k, lit, seed = rm; q = [(u0, y0), (u1, y0), (u1, y1), (u0, y1)]
        emit(s.key, 'g', [s.P(u, y, d) for u, y in q], [(u-x0, y-fy) for u, y in q], int(round(min(W, 25.5)*10)), seed, [(ao*s.ao(y), s.g, (k+.5)/16, lit) for _, y in q])
    def hor(s, u0, u1, y, d0, d1, lay, seed, up=True, ao=1., exp=1., em=0., y1=None):
        """水平或斜面，d0<d1，y1 是外缘高"""
        y1 = y if y1 is None else y1; p = [s.P(u0, y1, d1), s.P(u1, y1, d1), s.P(u1, y, d0), s.P(u0, y, d0)]; w = [(u0, d1), (u1, d1), (u1, d0), (u0, d0)]
        if not up: p, w = p[::-1], w[::-1]
        emit(s.key, 'o', p, w, lay, seed, (ao*s.ao(y), s.g, em, exp if up else .1))
    def side(s, u, y0, y1, d0, d1, lay, seed, right, ao=1., em=0., uv=None):
        a = [(d1, y0), (d0, y0), (d0, y1), (d1, y1)] if right else [(d0, y0), (d1, y0), (d1, y1), (d0, y1)]
        p = [s.P(u, y, d) for d, y in a]; w = [(-d if right else d, -y) for d, y in a] if uv is None else [(uv['u0'], uv['v1']), (uv['u1'], uv['v1']), (uv['u1'], uv['v0']), (uv['u0'], uv['v0'])]
        emit(s.key, 'o', p, w, lay, seed, [(ao*s.ao(y), s.g, em, .7) for _, y in a])
    def box(s, u0, u1, y0, y1, d0, d1, lay, seed, faces='flrtb', ao=1., em=0., face_lay=None, face_uv=None, face_em=0., side_uv=None):
        if 'f' in faces: s.quad(u0, u1, y0, y1, d1, lay if face_lay is None else face_lay, seed, ao=ao, em=face_em if face_lay is not None else em, uv=face_uv)
        if 'l' in faces: s.side(u0, y0, y1, d0, d1, face_lay if side_uv else lay, seed, False, ao, face_em if side_uv else em, side_uv)
        if 'r' in faces: s.side(u1, y0, y1, d0, d1, face_lay if side_uv else lay, seed, True, ao, face_em if side_uv else em, side_uv)
        if 't' in faces: s.hor(u0, u1, y1, d0, d1, lay, seed, True, ao, em=em)
        if 'b' in faces: s.hor(u0, u1, y0, d0, d1, lay, seed, False, ao*.7, em=em)
# 屋里的样子（window_interior.json 的格号）。15 以上是没有对应图的：由着色器画成磨砂玻璃或拉着帘子
CONB, RAMEN, CAFE, DRUG, OFFICE, MEET, CRAM, HAIR, IZA, KARA, LIVING, FLAT, STORE, DANCE, NIGHT, BAR = range(16); FROST = -1
ROOMS = dict(h_karaoke=KARA, h_mahjong=FROST, h_english=CRAM, h_dental=FROST, h_seitai=FROST, h_manga=CAFE, h_vintage=FROST, h_kissa=CAFE, h_noren=RAMEN, f_ramen=RAMEN, f_drug=DRUG, f_conbini=CONB, f_kissa=CAFE)
def roomof(r, x0, W, fy, k, lit): return (x0, W, fy, k if k >= 0 else int(r.choice([MEET, DANCE, HAIR, OFFICE])), lit, (.75+.25*r.random() if k < 0 else .74*r.random()))   # 种子 >= .75 = 磨砂
def split(r, edges, lo, hi):
    """把一排窗格并成几间屋，隔墙只落在窗间"""
    out = []; i = 0
    while i < len(edges)-1:
        w = r.uniform(lo, hi); j = i+1
        while j < len(edges)-1 and edges[j+1]-edges[i] <= w: j += 1
        if len(edges)-1-j == 1 and edges[-1]-edges[i] < hi*1.3: j = len(edges)-1
        out.append((i, j)); i = j
    return out
def floor_rooms(r, st, edges, fy, tn, dark):
    """一层楼的房间：按格给出 (x0, 宽, ...)。同层多半同一家"""
    pool = {'办公': [OFFICE, OFFICE, OFFICE, MEET, NIGHT, CRAM], '商业': [CAFE, HAIR, IZA, KARA, CRAM, DANCE, BAR, STORE, OFFICE, FROST], '住宅': [LIVING, FLAT, FLAT, LIVING]}[st['use']]
    k0 = ROOMS.get(tn['name'], None) if tn else None; k0 = int(r.choice(pool)) if k0 is None else k0; res = []
    for i, j in split(r, edges, 3.2, 9.5 if st['use'] != '住宅' else 4.6):
        k = k0 if tn or r.random() < .7 else int(r.choice(pool)); on = (r.random() < (.62 if st['use'] != '住宅' else .5)) and not dark or bool(tn) and r.random() < .8 or fy < 3.9+3.2*st.get('low', 0) and r.random() < .92; lit = float(r.uniform(.28, 1.)) if on else 0.
        if k == NIGHT: lit = .8
        q = roomof(r, edges[i], edges[j]-edges[i], fy, k, lit); res += [q]*(j-i)
    return res
def window(w, r, u0, u1, y0, y1, rec, wl, seed, frame, mull=True, reveal='lrtb', rm=None):
    w.pane(u0, u1, y0, y1, -rec, rm, ao=.85)
    if 'b' in reveal: w.hor(u0, u1, y0, -rec, 0, frame[0], frame[1], True, .8)
    if 't' in reveal: w.hor(u0, u1, y1, -rec, 0, wl, seed, False, .6)
    if 'l' in reveal: w.side(u0, y0, y1, -rec, 0, wl, seed, True, .75)
    if 'r' in reveal: w.side(u1, y0, y1, -rec, 0, wl, seed, False, .75)
    if mull:
        n = max(1, round((u1-u0)/1.1))
        for i in range(1, n): x = u0+(u1-u0)*i/n; w.quad(x-.025, x+.025, y0, y1, -rec+.03, frame[0], frame[1], ao=.8)
        w.quad(u0, u1, y1-.05, y1, -rec+.03, frame[0], frame[1], ao=.7); w.quad(u0, u1, y0, y0+.05, -rec+.03, frame[0], frame[1], ao=.8)
def clash(st, a, b): return any(a < v+.5 and b > v-.2 for v, _, _ in st['vs'])   # 和竖招牌抢位置
def sticker(w, r, u0, u1, y0, y1, st, shop, f, c):
    """店家贴满窗户的招牌：楼层越低越多"""
    if c is None or clash(st, u0, u1): return
    W = u1-u0-.1; h = min((y1-y0)*.62, W/4); W = h*4; k = max(1, min(3, int((u1-u0-.1)//W))) if r.random() < .5 else 1; u = u0+((u1-u0)-W*k)/2; y = y0+.06 if r.random() < .6 else y1-h-.06
    for i in range(k): w.quad(u+i*W+.02, u+(i+1)*W-.02, y, y+h, -st['rec']+.045, SIGN, .5, em=float(r.uniform(.25, .6)), uv=c)
def tenant(r, st, shop, f):
    """这一层租给谁：整层贴同一家。停车场不会开在楼上"""
    if not shop or r.random() >= min(1, st.get('stick', .2)*(1.3 if f < 3 else .6)*1.4): return None
    return next(c for c in iter(lambda: pick('horizontal', r), None) if c['name'] not in ('h_parking', 'h_noren'))
def pier(w, r, u, wl, seed, shop):
    """店和店之间的柱脚：电表、煤气表、立管、信箱、对讲机、壁挂空调。都是钉死在墙上的"""
    k = r.random(); u = max(u, .16)
    if u > w.L-.3: return
    if k < .28:
        w.box(u-.1, u+.1, 1.35, 1.72, 0, .12, PLA, sd(int(r.choice([0, 1, 7])), r), 'flrtb'); w.box(u-.06, u-.025, 1.72, 3.0, 0, .05, GAL, .4, 'flr'); w.box(u+.02, u+.045, 0, 1.35, 0, .04, GAL, .5, 'flr')
    elif k < .46: w.box(u-.05, u+.05, 0, 3.0, 0, .1, PLA, sd(int(r.choice([0, 1, 7])), r), 'flr'); [w.box(u-.07, u+.07, y, y+.04, 0, .12, GAL, .4, 'flrtb') for y in (.5, 1.7, 2.7)]
    elif k < .6: w.box(u-.12, u+.12, 1.5, 1.86, 0, .05, GAL, .3, 'flrtb'); w.box(u-.09, u+.09, 1.62, 1.8, .05, .06, PLA, sd(6, r), 'f'); w.box(u-.09, u+.09, 1.54, 1.59, .05, .056, PLA, sd(0, r), 'f', em=.5)
    elif k < .74 and not shop:
        w.box(u-.02, u+.78, .12, .7, .08, .4, PAN, sd(int(r.choice([0, 2, 6])), r), 'flrtb'); w.quad(u+.05, u+.5, .17, .65, .402, PLA, sd(6, r), ao=.6); w.box(u-.02, u+.78, 0, .12, .12, .16, GAL, .4, 'f'); w.box(u+.74, u+.77, .7, 3.0, 0, .04, PLA, sd(0, r), 'flr')
def facade(w, H, st, r, front):
    fl0, fh = 3.8, 3.2; n = max(0, int(round((H-1.0-fl0)/fh))); wl, seed, fr = st['lay'], st['seed'], st['frame']; L = w.L
    if front < .5 or L < 2.2:   # 界墙：一整面，偶尔几个小窗和竖管
        ys = [0, min(5.5, H), H] if H > 5.5 else [0, H]
        for a, b in zip(ys[:-1], ys[1:]): w.quad(0, L, a, b, 0, wl if front > 0 else st['back'], seed, g=min(1, w.g+.2))
        if L > 5 and front > 0:
            for k in range(int(L/6)):
                u = r.uniform(.6, L-.6); w.box(u, u+.12, .3, H-.6, 0, .14, GAL, r.random(), 'flr')
                for f in range(1, n): 
                    if r.random() < .5: y = fl0+f*fh; w.box(min(u+.5, L-.95), min(u+1.35, L-.1), y+.2, y+.95, 0, .35, PAN, sd(0, r), 'flrtb')
        return
    shop = front >= 1; vs = st['vs'] = []
    # 竖招牌的位置先定，窗贴、横幅、广告给它让开
    if shop and L >= 4:
        for e in range(st['signs']):
            u = (.35 if e == 0 else L-.75) if e < 2 else r.uniform(1, L-1.5); y0 = r.uniform(4.3, 5.4)
            if all(abs(u-v) > 1.7 for v, _, _ in vs): vs.append((u, y0, min(H-1.5, y0+r.uniform(8, 24))))
    # —— 一层店铺
    w.quad(0, L, 3.05, fl0, 0, wl, seed, ao=.95); ns = max(1, round(L/r.uniform(4.6, 7.6))); sw = L/ns; last = None
    for i in range(ns):
        a, b = i*sw, (i+1)*sw; pw = .24; q = r.random(); W = sw-2*pw
        w.quad(a, a+pw, 0, 3.05, 0, wl, seed); w.quad(b-pw, b, 0, 3.05, 0, wl, seed)
        # 一个单位一家店：门头、屋里、开关灯都由它定；相邻两家不同
        for _ in range(12):
            c = pick('fascia', r) if q < .42 and sw > 4.4 else pick('horizontal', r) if q < .86 else None
            if c is None or c['name'] != last and (c['name'] not in ('h_forrent', 'h_parking') or r.random() < .3): break
        last = c['name'] if c else None; k = ROOMS.get(last, None); forrent = last == 'h_forrent'; shut = not shop and r.random() < .55 or forrent or r.random() < .13
        if k is None: k = int(r.choice([IZA, BAR, HAIR, CAFE, FROST, STORE]))
        lit = 0. if r.random() < .1 else float(r.uniform(.55, 1.)); m = max(1, round(W/r.uniform(2.4, 3.6))); mw = W/m; rm = roomof(r, a+pw, W, 0, k, lit); door = int(r.integers(m)); sill = float(r.choice([0, 0, .45, .7]))
        if shut:
            w.side(a+pw, 0, 3.05, -.12, 0, wl, seed, True, .7); w.side(b-pw, 0, 3.05, -.12, 0, wl, seed, False, .7); sc = sd(int(r.integers(8)), r)
            for j in range(m): w.quad(a+pw+j*mw+.03, a+pw+(j+1)*mw-.03, 0, 2.78, -.12, SHUT, sc, ao=.8); w.box(a+pw+j*mw-.03, a+pw+j*mw+.03, 0, 2.78, -.12, -.06, GAL, .4, 'flr')
            w.box(a+pw, b-pw, 2.74, 3.05, -.12, .06, PAN, sd(6, r), 'fb')      # 卷帘盒
            if r.random() < .5: p_ = pick('poster', r); u = r.uniform(a+pw+.2, max(a+pw+.25, b-pw-.8)); w.quad(u, u+.42, 1.1, 1.94, -.105, SIGN, .5, em=.0, uv=p_)
        else:
            for j in range(m):
                x0, x1 = a+pw+j*mw, a+pw+(j+1)*mw; d_ = j == door; s0 = 0. if d_ else sill
                if s0: w.quad(x0, x1, 0, s0, -.1, wl if seed < .5 else PAI, sd(5, r) if seed >= .5 else seed, ao=.8); w.hor(x0, x1, s0, -.35, -.1, fr[0], fr[1], True, .7, .3)
                w.pane(x0, x1, s0+.02, 3.05, -.35, rm, ao=.85); w.hor(x0, x1, 3.05, -.35, 0, wl, seed, False, .5)
                if s0 == 0: w.hor(x0, x1, .02, -.35, 0, KERB, .3, True, .6, .2)
                w.box(x0-.04, x0+.04, 0, 3.05, -.35, -.2, fr[0], fr[1], 'flr', ao=.8) if j else None
                if d_:   # 自动门：两扇、门楣上的感应器、拉手、脚垫
                    c0 = (x0+x1)/2; dw = min(.95, mw/2-.12)
                    for u in (c0-dw, c0, c0+dw): w.quad(u-.03, u+.03, .02, 2.2, -.31, fr[0], fr[1], ao=.75)
                    w.box(x0, x1, 2.2, 2.34, -.35, -.24, fr[0], fr[1], 'fb', ao=.8); w.box(c0-.12, c0+.12, 2.36, 2.43, -.35, -.2, PLA, sd(6, r), 'flrb')
                    for u in (c0-.1, c0+.07): w.quad(u, u+.03, .85, 1.35, -.29, GAL, .5)
                    w.hor(c0-dw, c0+dw, .165-w.base+.012, .1, 1.0, 20, .4, True, .8, .5)
                else: w.quad(x0, x1, 2.3, 2.36, -.31, fr[0], fr[1], ao=.7); w.quad(x0, x1, s0+.02, s0+.08, -.31, fr[0], fr[1], ao=.7)
                if not d_ and r.random() < .45:   # 玻璃上贴的海报
                    p_ = pick('poster', r); h = r.uniform(.6, 1.0); u = r.uniform(x0+.1, max(x0+.15, x1-.15-h/2))
                    if u+h/2 < x1-.06: w.quad(u, u+h/2, s0+.45, s0+.45+h, -.32, SIGN, .5, em=.1, uv=p_)
            w.side(a+pw, 0, 3.05, -.35, 0, wl, seed, True, .7); w.side(b-pw, 0, 3.05, -.35, 0, wl, seed, False, .7)
        if shop:
            em = float(r.uniform(.55, 1.)) if not shut or forrent else 0.; aw = r.random(); yb = 3.1; d0 = 0
            if aw < .3 and not shut:   # 布雨棚挂在门头下面
                fc = sd(int(r.integers(8)), r); yb = 3.12; w.hor(a+.15, b-.15, 2.98, 0, 1.05, FAB, fc, True, 1., y1=2.56); w.hor(a+.15, b-.15, 2.97, 0, 1.05, FAB, fc, False, .5, y1=2.55); w.quad(a+.15, b-.15, 2.36, 2.56, 1.05, FAB, fc)
                for u in (a+.15, b-.15): emit(w.key, 'o', [w.P(u, 2.98, 0), w.P(u, 2.56, 1.05), w.P(u, 2.98, 0), w.P(u, 2.98, 0)], [(0, 0), (1, .4), (0, 0), (0, 0)], FAB, fc, (.8, .3, 0, 1)); w.box(u-.012, u+.012, 2.3, 2.34, 0, 1.03, GAL, .4, 'flrtb')
            elif aw < .62: d0 = .75; w.box(a, b, 2.92, 3.04, 0, d0, PAI, sd(7, r), 'flrtb'); [w.box(u, u+min(1.2, sw-.8), 2.88, 2.92, .4, .48, PLA, sd(0, r), 'flrb', em=.75 if lit and not shut else 0) for u in np.arange(a+.4, b-1.3, 2.2)]   # 混凝土雨棚：门头立在它前沿
            if c is not None:
                R_ = 8 if c['kind'] == 'fascia' else 4; h = min(.66 if R_ == 8 else .84, (sw-.3)/R_); u = (a+b)/2; w.box(u-R_/2*h, u+R_/2*h, yb, yb+h, d0-.02, d0+.14, PAI, sd(5, r), 'flrtb', face_lay=SIGN, face_uv=c, face_em=em)
                if r.random() < .4 and em: [w.box(u+t-.02, u+t+.02, yb+h+.1, yb+h+.13, d0, d0+.5, GAL, .4, 'flrtb') or w.box(u+t-.07, u+t+.07, yb+h+.03, yb+h+.12, d0+.42, d0+.54, PAI, sd(5, r), 'flrt') for t in np.linspace(-R_/2*h+.4, R_/2*h-.4, 3)]   # 门头射灯
            if r.random() < .5:   # 门口单层小袖看板
                c = pick('square', r); u = b-.36 if r.random() < .5 else a+.12; h = r.uniform(.5, .72); y = r.uniform(2.1, 2.3)
                if not (aw < .62) or aw < .3 and h < .3: w.box(u, u+.13, y, y+h, .1, .1+h, PAI, sd(5, r), 'flrtb'); w.box(u+.05, u+.08, y+h*.5, y+h*.5+.03, 0, .1, GAL, .4, 'tb'); em = float(r.uniform(.5, .95)); [w.side(u-.004 if not right else u+.134, y+.02, y+h-.02, .12, .08+h, SIGN, .5, right, 1., em, c) for right in (False, True)]
        pier(w, r, a, wl, seed, shop)
    k = st['kind']
    for f in range(n):
        y = fl0+f*fh; dark = r.random() < st['dark']; tn = tenant(r, st, shop, f)
        if k == 'punch':
            m = max(1, round(L/st['bay'])); bw = L/m; ww = bw*st['ww']; s0, s1 = .85, min(fh-.45, .85+st['wh'])
            w.quad(0, L, y, y+s0, 0, wl, seed); w.quad(0, L, y+s1, y+fh, 0, wl, seed); RM = floor_rooms(r, st, [i*bw for i in range(m+1)], y, tn, dark)
            for i in range(m+1): a = 0 if i == 0 else i*bw-(bw-ww)/2; b = L if i == m else i*bw+(bw-ww)/2; w.quad(a, b, y+s0, y+s1, 0, wl, seed)
            for i in range(m):
                a = i*bw+(bw-ww)/2; window(w, r, a, a+ww, y+s0, y+s1, st['rec'], wl, seed, fr, rm=RM[i]); sticker(w, r, a, a+ww, y+s0, y+s1, st, shop, f, tn if r.random() < .75 else None)
                if shop and H < 34 and r.random() < .1: w.box(a+ww*.5-.42, a+ww*.5+.42, y+.06, y+.66, .06, .4, PAN, sd(int(r.choice([0, 2, 6])), r), 'flrtb'); w.box(a+ww*.5-.36, a+ww*.5+.36, y, y+.06, 0, .38, GAL, .4, 'fb')
                w.box(a-.06, a+ww+.06, y+s0-.07, y+s0, 0, .07, CW, .5, 'ftb')
        elif k == 'ribbon':
            m = max(1, round(L/st['bay'])); bw = L/m; pw = st['pw']; s0 = st['sill']; s1 = fh-.35
            w.quad(0, L, y, y+s0, 0, wl, seed); w.quad(0, L, y+s1, y+fh, 0, wl, seed)
            RM = floor_rooms(r, st, [i*bw for i in range(m+1)], y, tn, dark)
            for i in range(m+1): a = max(0, i*bw-pw/2); b = min(L, i*bw+pw/2); w.quad(a, b, y+s0, y+s1, 0, wl, seed)
            for i in range(m): window(w, r, i*bw+(pw/2), (i+1)*bw-(pw/2), y+s0, y+s1, st['rec'], wl, seed, fr, rm=RM[i]); sticker(w, r, i*bw+(pw/2), (i+1)*bw-(pw/2), y+s0, y+s1, st, shop, f, tn if r.random() < .75 else None)
            if st['band']: w.box(0, L, y-.12, y+.1, 0, .14, st['band'], st['bseed'], 'ftb')
        elif k == 'curtain':
            m = max(1, round(L/st['bay'])); bw = L/m; w.pane(0, L, y, y+.75, -.06, (0, 0, 0, 0, 0, st['bseed']), ao=.9); RM = floor_rooms(r, st, [i*bw for i in range(m+1)], y, tn, dark)
            for i in range(m): w.pane(i*bw, (i+1)*bw, y+.75, y+fh, -.06, RM[i], ao=.95)
            w.box(0, L, y+.7, y+.78, -.06, .05, fr[0], fr[1], 'ftb'); w.box(0, L, y-.05, y+.05, -.06, .07, fr[0], fr[1], 'ftb')
        elif k == 'fins':
            m = max(1, round(L/st['bay'])); bw = L/m; w.quad(0, L, y, y+.6, 0, wl, seed)
            RM = floor_rooms(r, st, [i*bw for i in range(m+1)], y, tn, dark)
            for i in range(m): window(w, r, i*bw, (i+1)*bw, y+.6, y+fh, .3, wl, seed, fr, mull=False, reveal='tb', rm=RM[i])
        else:  # blank：商业大楼，大面实墙，每隔几层一条窗
            if (f+st['off']) % 3 == 0: w.quad(0, L, y, y+.4, 0, wl, seed); w.quad(0, L, y+fh-.5, y+fh, 0, wl, seed); w.quad(0, .5, y+.4, y+fh-.5, 0, wl, seed); w.quad(L-.5, L, y+.4, y+fh-.5, 0, wl, seed); E_ = [.5+(L-1)*i/max(1, round((L-1)/1.5)) for i in range(max(1, round((L-1)/1.5))+1)]; RM = floor_rooms(r, st, E_, y, tn, dark); [w.pane(E_[i], E_[i+1], y+.4, y+fh-.5, -.25, RM[i], ao=.85) or w.quad(E_[i]-.025, E_[i]+.025, y+.4, y+fh-.5, -.22, fr[0], fr[1]) for i in range(len(E_)-1)]; w.hor(.5, L-.5, y+.4, -.25, 0, fr[0], fr[1], True, .8); w.hor(.5, L-.5, y+fh-.5, -.25, 0, wl, seed, False, .6); w.side(.5, y+.4, y+fh-.5, -.25, 0, wl, seed, True, .7); w.side(L-.5, y+.4, y+fh-.5, -.25, 0, wl, seed, False, .7)
            else: w.quad(0, L, y, y+fh, 0, wl, seed)
    w.quad(0, L, H-1.0, H, 0, wl, seed); w.box(-.05, L+.05, H-.1, H, 0, .06, PAN, sd(4, r), 'ftb')
    if k == 'curtain' and n:
        for i in range(m+1): u = min(max(i*bw, .035), L-.035); w.box(u-.03, u+.03, fl0, H-1, -.06, .12, fr[0], fr[1], 'flr')
    if k == 'fins' and n:
        for i in range(m+1): u = min(max(i*bw, .12), L-.12); w.box(u-.11, u+.11, fl0, H-1, -.3, .45, wl, seed, 'flr')
    # 落水管：贴墙角，一路到地
    if L > 4 and k != 'curtain': u = .1 if r.random() < .5 else L-.2; w.box(u, u+.1, .1, H-.4, 0, .11, PLA, sd(int(r.choice([0, 1, 7])), r), 'flr')
    if not shop: return
    # —— 袖看板：竖招牌挂在墙边，一根钢架串起来
    for u, y0, ytop in vs:
        ww = r.uniform(.95, 1.3); out = .18+ww; y1 = y0; ch = r.random(); seen = set()
        w.box(u-.02, u+.32, y0-.15, ytop, .02, .16, GAL, .4, 'flr')
        while y1+ww < ytop:
            if ch < .55 and y1+ww*4 < ytop+1: c = pick('vertical', r, seen); hh = ww*4
            else: c = pick('square', r, seen); hh = ww
            em = r.uniform(.6, 1.) if r.random() > .1 else .0; bad = .99 if r.random() < .08 else .4
            w.box(u, u+.3, y1, y1+hh-.06, .16, out, PAI, sd(5, r), 'flrtb', face_lay=PAI, face_em=0, side_uv=None); 
            for right in (False, True): w.side(u-.004 if not right else u+.304, y1+.03, y1+hh-.09, .19, out-.03, SIGN, bad, right, 1., em, c)
            y1 += hh; ch = r.random()
    if st['poster'] and L > 9 and H > 16:   # 墙面大幅广告，只给一部分楼
        c = pick('poster', r); h = min(H-9, r.uniform(8, 13)); u = r.uniform(1.2, max(1.3, L-1.2-h/2)); y = r.uniform(6, max(6.1, H-1.5-h))
        if u+h/2 < L-.4 and not clash(st, u, u+h/2): w.box(u-.12, u+h/2+.12, y-.12, y+h+.12, .1, .32, GAL, .3, 'flrtb'); w.quad(u, u+h/2, y, y+h, .33, SIGN, r.random(), em=.42, uv=c)
def blob(w, r, u, y, ru, rh, d, lay, seed, ao=(.45, 1.), n=19, d1=None, g=None, em=0., turn=None, rag=1.):
    """一块边缘参差的补丁或缺口：中心一点、外圈一圈，边上有大弯也有碎齿。上沿压暗，看着像凹进去的"""
    a = np.arange(n)*2*math.pi/n+r.uniform(-.1, .1, n); f = r.uniform(0, 6.28, 3); k = 1+rag*(.26*np.sin(2*a+f[0])+.17*np.sin(3*a+f[1])+.10*np.sin(7*a+f[2])+r.uniform(-.17, .15, n)); q = r.uniform(-.6, .6) if turn is None else turn; X, Z = np.cos(a)*ru*k, np.sin(a)*rh*k
    U = np.clip(u+X*math.cos(q)-Z*math.sin(q), .02, w.L-.02); Y = np.maximum(.02, y+X*math.sin(q)+Z*math.cos(q)); g = w.g if g is None else g; A = lambda q: ao[1]+(ao[0]-ao[1])*np.clip((q-y)/max(rh, .01)*.5+.5, 0, 1)
    for i in range(n):
        j = (i+1) % n; p = [w.P(u, y, d if d1 is None else d1), w.P(U[i], Y[i], d), w.P(U[j], Y[j], d), w.P(U[j], Y[j], d)]; emit(w.key, 'o', p, [(u, -y), (U[i], -Y[i]), (U[j], -Y[j]), (U[j], -Y[j])], lay, seed, [(A(q), g, em, .5) for q in (y, Y[i], Y[j], Y[j])])
def party(w, H, st, r, a0, a1, slot):
    """紧挨着可拆楼的侧墙，平时被挡着，楼一塌就露在画面正中：没粉刷的混凝土、楼板接缝和模板缝、当年没拆干净的老房子轮廓、
    防水涂层、堵死的窗、磨砂小窗、风帽、落水管、旧广告的残痕。凸出来的都不超过 0.2 米，不会插进隔壁。擦伤另放一块 scar_*，塌了才显"""
    L = w.L; base = CR if r.random() < .5 else CW; sc = sd(int(r.choice([0, 3, 5])), r); g0 = w.g; fh = 3.2; n = max(1, int(round((H-1.0-3.8)/fh))); lv = [3.8+fh*k for k in range(n+1)]; T = .001
    edges = [0]+[y for y in lv if y < H-.5]+[H]
    for k, (y0, y1) in enumerate(zip(edges[:-1], edges[1:])):   # 每层一次浇筑，颜色、脏度各差一点
        m = max(1, round(L/1.8)); w.quad(0, L, y0, y1, 0, base, sc, g=min(1, g0*.6+.25+.35*r.random()), ao=r.uniform(.86, 1.))
        w.box(0, L, y0-.05, y0+.045, 0, .022, CW, sd(1, r), 'ftb', ao=.7) if k else None   # 楼板接缝的浆条
        for i in range(1, m): u = i*L/m+r.uniform(-.02, .02); w.quad(u-.011, u+.011, y0+.05, y1-.05, .008, CW, sd(6, r), ao=.45)
        for i in range(m):   # 对拉螺栓孔
            for q in (.8, 2.2): u = (i+.5)*L/m; w.quad(u-.022, u+.022, y0+q, y0+q+.045, .008, CW, sd(6, r), ao=.22)
    w.box(-.02, L+.02, H-.14, H, 0, .05, PAN, sd(4, r), 'ftb')
    # 原先贴着的老房子：人字顶或平顶的轮廓，里面是发黄的抹灰，留着几块瓷砖和楼梯的折线
    hw = min(L*.62, r.uniform(5.2, 7.5)); hu = r.uniform(.3, max(.35, L-hw-.3)); hh = min(H-1.2, r.uniform(5.6, 6.6)); pk = min(H-.6, hh+hw*.24); ps = sd(3, r); w.quad(hu, hu+hw, 0, hh, .012, PL, ps, g=.55, ao=.95)
    emit(w.key, 'o', [w.P(hu, hh, .012), w.P(hu+hw, hh, .012), w.P(hu+hw/2, pk, .012), w.P(hu+hw/2, pk, .012)], [(0, 0), (hw, 0), (hw/2, -1.5), (hw/2, -1.5)], PL, ps, (.95, .6, 0, .6))
    for a, b, ya, yb in ((hu-.12, hu+hw/2, hh-.05, pk), (hu+hw/2, hu+hw+.12, pk, hh-.05)):   # 屋脊下那道沥青防水
        emit(w.key, 'o', [w.P(a, ya-.1, .02), w.P(b, yb-.1, .02), w.P(b, yb+.12, .02), w.P(a, ya+.12, .02)], [(a, 0), (b, 0), (b, -.2), (a, -.2)], 17, .4, (.8, .5, 0, .6))
    w.quad(hu, hu+hw, 2.75, 2.93, .022, WOOD, sd(2, r), ao=.6); tu = hu+r.uniform(.3, hw*.35); tw = r.uniform(1.4, 2.1); w.quad(tu, tu+tw, 3.1, 4.75, .022, TW, sd(2, r), g=.7)
    for _ in range(5): blob(w, r, tu+r.uniform(0, tw), r.uniform(3.1, 4.8), r.uniform(.12, .4), r.uniform(.1, .3), .032, PL, ps, (.6, .95), g=.7)
    su = hu+hw*.5
    for k in range(13): x = su+k*.2; y = .25+k*.2; (w.quad(x, x+.2, y, y+.07, .02, WOOD, sd(5, r), ao=.45), w.quad(x, x+.03, y-.13, y+.07, .02, WOOD, sd(5, r), ao=.45)) if x+.2 < hu+hw else None
    w.quad(0, L, 0, .9+.25*r.random(), .028, 17, .55, g=.6, ao=.75); [blob(w, r, x, 1.0, r.uniform(.4, .8), r.uniform(.12, .4), .028, 17, .55, (.8, .75), g=.6, turn=0., n=13) for x in np.arange(.4, L-.3, .75)]   # 墙脚刷的防水
    # 上半截：堵死的窗、磨砂小窗、风帽、褪色的旧广告
    free = []
    for f in range(1, n):
        y = lv[f]
        for u in np.arange(.9, L-1.4, 2.1):
            if u+1.1 > hu and u < hu+hw and y < pk+.3: continue
            free.append((float(u+r.uniform(-.2, .3)), y))
    r.shuffle(free); ad = None
    if L > 6 and H > 13:
        c = pick('poster', r); ah = min(6.4, H-pk-1.6) if H-pk > 5 else 0
        if ah > 3: au = float(np.clip(L*r.uniform(.2, .6), .4, L-ah/2-.4)); ay = H-ah-.9; ad = (au-.5, au+ah/2+.5, ay-.9, ay+ah); w.quad(au-.1, au+ah/2+.1, ay-.1, ay+ah+.1, .014, PL, sd(1, r), g=.75); w.quad(au, au+ah/2, ay, ay+ah, .024, SIGN, .5, g=.95, em=0, uv=c); [blob(w, r, au+r.uniform(0, ah/2), ay+r.uniform(0, ah)*r.uniform(.4, 1), r.uniform(.25, .9), r.uniform(.2, .9), .036, base, sc, (.9, .95), g=.8) for _ in range(15)]
    free = [q for q in free if ad is None or q[0]+1.1 < ad[0] or q[0] > ad[1] or q[1]+2.5 < ad[2]]
    for k, (u, y) in enumerate(free[:9]):
        q = r.random()
        if k < 3 or q < .3:   # 磨砂小窗，带铝框，偶尔亮着
            ww, wh = r.uniform(.5, .8), r.uniform(.6, .95); y0 = y+1.15; w.box(u-.05, u+ww+.05, y0-.05, y0+wh+.05, 0, .04, GAL, .4, 'lrtb'); fr = (GAL, .4); w.quad(u-.05, u+ww+.05, y0-.05, y0, .04, *fr); w.quad(u-.05, u+ww+.05, y0+wh, y0+wh+.05, .04, *fr); w.quad(u-.05, u, y0, y0+wh, .04, *fr); w.quad(u+ww, u+ww+.05, y0, y0+wh, .04, *fr); w.quad(u+ww/2-.018, u+ww/2+.018, y0, y0+wh, .042, *fr)
            w.pane(u, u+ww, y0, y0+wh, .03, (u, ww, y, OFFICE, float(r.uniform(.3, .7)) if r.random() < .55 else 0., .75+.25*r.random())); w.quad(u-.03, u+ww+.03, max(y0-r.uniform(.5, 1.4), y-.6), y0-.05, .01, CW, sd(6, r), g=.9, ao=.6)
        elif q < .55:   # 砖堵死的窗
            ww, wh = r.uniform(.8, 1.3), r.uniform(.9, 1.3); y0 = y+.95; w.quad(u, u+ww, y0, y0+wh, .012, BR, sd(int(r.integers(8)), r), g=.5, ao=.8); w.box(u-.1, u+ww+.1, y0+wh, y0+wh+.14, 0, .05, CW, sd(1, r), 'flrtb')
        elif q < .8:    # 不锈钢风帽，下面一道油渍
            y0 = y+r.uniform(1.9, 2.4); w.box(u, u+.24, y0, y0+.24, 0, .13, GAL, .3, 'flrt'); w.quad(u+.02, u+.22, y0-r.uniform(.8, 1.9), y0, .01, CW, sd(6, r), g=1., ao=.35)
        else: w.quad(u, u+r.uniform(.8, 1.5), y+.6, y+r.uniform(1.4, 2.4), .012, CW, sd(int(r.choice([1, 2])), r), g=.35)   # 后补的一块
    for k in range(2):   # 落水管和电线管，带卡子，中途拐一次
        u = .35 if k == 0 else L-.55; x2 = u+(.5 if k == 0 else -.6); ym = lv[min(n, 2)]+r.uniform(.3, 1.6); wd = .1 if k == 0 else .045; mt = (PLA, sd(int(r.choice([0, 7])), r)) if k == 0 else (GAL, .5)
        w.box(u, u+wd, ym, H-.3, .03, .03+wd, *mt, 'flr'); w.box(min(u, x2), max(u, x2)+wd, ym-wd, ym, .03, .03+wd, *mt, 'flrtb'); w.box(x2, x2+wd, .1, ym-wd, .03, .03+wd, *mt, 'flr'); [w.box((u if y > ym else x2)-.03, (u if y > ym else x2)+wd+.03, y, y+.035, 0, .04+wd, GAL, .4, 'flrtb') for y in np.arange(1.1, H-.6, 1.6)]
    # —— 擦伤：从上往下排，near.ts 按高度一处处显出来
    k0 = w.key; w.key = 'scar_'+slot; items = []; g1 = w.g
    for y in [3.8+3.2*k for k in range(9)]:   # 隔壁楼板的断茬：粘在墙上的混凝土牙子、弯出来的钢筋
        if y > H-.3: break
        for u in np.arange(a0+.3, a1-.3, .85):
            if r.random() < .62: items.append((y, 'stub', float(u+r.uniform(-.2, .2))))
    for _ in range(int((a1-a0)*H/17)): y = 3.8+3.2*int(r.integers(0, 9))+r.normal(0, .35) if r.random() < .6 else H*r.uniform(.05, .97); y < H-.4 and items.append((float(y), 'gouge', float(r.uniform(a0+.3, a1-.3))))
    for _ in range(int((a1-a0)*.75)): items.append((float(H*r.uniform(.2, .98)), 'drag', float(r.uniform(a0+.4, a1-.9))))
    for y, k, u in sorted(items, key=lambda q: -q[0]):
        if k == 'stub':
            W, h, d = r.uniform(.25, .95), r.uniform(.10, .19), r.uniform(.07, .38); q = [r.uniform(.5, 1.), r.uniform(.4, 1.)]; s0 = sd(int(r.integers(8)), r); blob(w, r, u+W/2, y-.06, W*.62, .15, .04, CB, s0, (.5, .9), g=.2, turn=0.)
            a, b = (u, u+W); F_ = [w.P(a, y-h, .03), w.P(b, y-h*.8, .03), w.P(b, y, .03), w.P(a, y, .03)]; E = [w.P(a+.05, y-h*.7, d*q[0]), w.P(b-.04, y-h*.85, d*q[1]), w.P(b-.07, y-.015, d*q[1]*.8), w.P(a+.03, y-.01, d*q[0]*.9)]; c = (.9, .2, 0, .8)
            for pts, lay in (([E[0], E[1], E[2], E[3]], CB), ([F_[3], E[3], E[2], F_[2]][::-1] if 0 else [E[3], E[2], F_[2], F_[3]], CW), ([F_[0], F_[1], E[1], E[0]], CB), ([F_[0], E[0], E[3], F_[3]], CB), ([E[1], F_[1], F_[2], E[2]], CB)): emit(w.key, 'o', pts, [(0, 0), (W, 0), (W, -h), (0, -h)], lay, s0, c)
            for _ in range(int(r.integers(1, 4))):
                x = u+r.uniform(.05, W-.05); l1 = d*.6+r.uniform(.12, .4); dy = r.uniform(-.35, .05); p0, p1, p2 = (x, y-h*.5, d*.4), (x+r.uniform(-.05, .05), y-h*.5+dy*.3, l1*.7), (x+r.uniform(-.14, .14), y-h*.5+dy, l1)
                for A, B in ((p0, p1), (p1, p2)):
                    for o1, o2 in (((-.009, 0), (.009, 0)), ((0, -.009), (0, .009))): Q_ = [w.P(A[0]+o1[0], A[1]+o1[1], A[2]), w.P(A[0]+o2[0], A[1]+o2[1], A[2]), w.P(B[0]+o2[0], B[1]+o2[1], B[2]), w.P(B[0]+o1[0], B[1]+o1[1], B[2])]; emit(w.key, 'o', Q_, [(0, 0), (.02, 0), (.02, .3), (0, .3)], 11, .4, (.8, .3, 0, .6)); emit(w.key, 'o', Q_[::-1], [(0, 0), (.02, 0), (.02, .3), (0, .3)], 11, .4, (.8, .3, 0, .6))
        elif k == 'gouge':
            big = r.random() < .22; a, b = (r.uniform(.45, 1.1), r.uniform(.28, .6)) if big else (r.uniform(.08, .34), r.uniform(.05, .2)); s0 = sd(int(r.integers(8)), r); blob(w, r, u, y, a, b, .042, CR if not big or r.random() < .4 else PL, s0, (.62, 1.), g=.08)
            if big: blob(w, r, u+r.uniform(-.1, .1), y+r.uniform(-.05, .05), a*.66, b*.62, .05, BR if r.random() < .55 else CB, sd(int(r.integers(8)), r), (.38, .9), g=.25, n=15)
            for _ in range(int(r.integers(2, 6)) if big else 1): blob(w, r, u+r.uniform(-1.6, 1.6)*a, y+r.uniform(-1.8, 1.4)*b, r.uniform(.03, .1), r.uniform(.02, .07), .042, CB, s0, (.6, 1.), g=.1, n=9)
        else:   # 拖下去的长划痕：上宽下窄，露出浅色新茬
            lean = r.normal(0, .05)   # 一把平行的细槽，长短不一
            for q in range(int(r.integers(3, 9))):
                l = min(r.uniform(.5, 4.2), y-.1); x = u+q*r.uniform(.04, .11); m = max(2, int(l/.45)); y0 = y-r.uniform(0, .7); l = min(l, y0-.05); wd = r.uniform(.006, .026)
                if l < .3: continue
                ys = np.linspace(y0, y0-l, m+1); xs = x+lean*(y0-ys)+np.cumsum(r.normal(0, .008, m+1)); ww = wd*np.linspace(1, .3, m+1)*r.uniform(.5, 1.3, m+1); hot = r.random()
                for i in range(m): emit(w.key, 'o', [w.P(np.clip(v, 0, L), h, .04) for v, h in ((xs[i+1]-ww[i+1], ys[i+1]), (xs[i+1]+ww[i+1], ys[i+1]), (xs[i]+ww[i], ys[i]), (xs[i]-ww[i], ys[i]))], [(0, -ys[i+1]), (.2, -ys[i+1]), (.2, -ys[i]), (0, -ys[i])], PL if hot < .55 else CB, sd(0 if hot < .55 else 6, r), (.95 if hot < .55 else .5, .05, 0, .5))
    w.key = k0
ZAK = []
def beside(w, H):
    """这面墙贴着哪栋可拆楼、贴了多长"""
    if H < 6 or w.L < 2.5: return None
    best = None
    for name, R_ in ZAK:
        c = [u for u in np.arange(.15, w.L, .3) if any(R_.contains(Point(*(w.o+w.t*u+w.n*d))) for d in (.12, .35, .7, 1.2))]
        if len(c)*.3 > 2.2 and (best is None or len(c) > best[3]): best = (name, max(0, min(c)-.15), min(w.L, max(c)+.15), len(c))
    return best
def sd(i, r): return (i+.5)/8   # layers.json 每层 8 色，取桶中心
def style(r, usage, H, area):
    f = (PAI, sd(int(r.choice([5, 5, 7, 7, 4, 1, 0])), r)); k = r.random(); s = dict(fh=r.uniform(3.2, 3.9) if H > 25 else 3.2, frame=f, dark=r.uniform(.05, .5), signs=0, poster=False, back=int(r.choice([CW, PL, CR])), off=int(r.integers(3)), bseed=sd(int(r.choice([1, 3, 7, 4])), r), band=0, seed=sd(int(r.integers(8)), r))
    com = usage in ('商業施設', '店舗等併用住宅', '不明'); s['use'] = '住宅' if usage in ('共同住宅', '住宅') else '办公' if usage == '業務施設' or not com else '商业'
    if area < 170 or H < 16:   # 杂居楼
        s.update(kind=str(r.choice(['ribbon', 'punch', 'ribbon', 'fins'])), signs=int(r.integers(2, 4)) if com or r.random() < .6 else 1, stick=float(r.uniform(.25, .6)))
    elif com and r.random() < .35 and H > 20: s.update(kind='blank', poster=True, signs=int(r.integers(1, 3)), fh=4.2)
    elif H > 28 and r.random() < .5: s.update(kind='curtain', signs=int(r.integers(1, 3)))
    else: s.update(kind=str(r.choice(['ribbon', 'punch', 'fins'])), signs=int(r.integers(1, 4)), poster=r.random() < .4)
    s['lay'] = int(r.choice({'ribbon': [TW, TBE, PAN, CW, PL, TBR], 'punch': [TBE, TBR, TW, BR, PL], 'fins': [CW, PAN, TBE], 'curtain': [PAN], 'blank': [PAN, TW, CW]}[s['kind']]))
    if s['lay'] == PAN: s['seed'] = sd(int(r.choice([0, 2, 4, 6, 6, 7, 1])), r)
    s.update(bay=r.uniform(2.3, 3.2) if s['kind'] == 'punch' else r.uniform(4.2, 6.2) if s['kind'] == 'ribbon' else r.uniform(1.3, 1.9), ww=r.uniform(.55, .72), wh=r.uniform(1.4, 1.8), rec=r.uniform(.12, .24), pw=r.uniform(.35, .9), sill=r.uniform(.7, 1.05))
    if s['kind'] == 'ribbon' and r.random() < .4: s['band'] = int(r.choice([PAN, CW]))
    return s
def tri_poly(p):
    rs = [np.array(g.coords)[:-1] for g in (p.exterior, *p.interiors)]; v = np.concatenate(rs); return v, earcut.triangulate_float64(v, np.cumsum([len(q) for q in rs]).astype(np.uint32)).reshape(-1, 3)
def flat(key, p, y, lay, seed, grime, ao=.95):
    v, t = tri_poly(p)
    for a, b, c in t:
        q = v[[a, b, c, c]]; cr = (q[1]-q[0])[0]*(q[2]-q[0])[1]-(q[1]-q[0])[1]*(q[2]-q[0])[0]
        if cr > 0: q = q[[1, 0, 2, 2]]
        emit(key, 'o', [(x, y, z) for x, z in q], q, lay, seed, (ao, grime, 0, 1))
def solid(key, cx, cz, ang, sx, sz, y0, y1, lay, seed, g=.4, em=None, faces='nsewt'):
    """独立盒子（屋顶设备用）"""
    c, s = math.cos(ang), math.sin(ang); R = lambda x, z: (cx+x*c-z*s, cz+x*s+z*c); q = [R(-sx/2, sz/2), R(sx/2, sz/2), R(sx/2, -sz/2), R(-sx/2, -sz/2)]
    for i in range(4): w = Wall(q[i], q[(i+1) % 4], y0, key, g); w.ao = lambda y: .75+.25*min(1, y); w.quad(0, w.L, 0, y1-y0, 0, lay, seed)
    if 't' in faces: emit(key, 'o', [(x, y1, z) for x, z in q], q, lay, seed, (1, g, 0, 1))
    return q
def building(key, poly, H, r, st, occ, base=.15, topper=True):
    H = 4.8+3.2*max(0, round((H-4.8)/3.2))   # 层高和玻璃材质的假室内对齐：一层 3.8，以上 3.2
    poly = poly.simplify(.12); poly = Polygon(poly.exterior) if poly.interiors and sum(Polygon(h).area for h in poly.interiors) < 20 else poly; g = r.uniform(.15, .55)
    ring = list(poly.exterior.coords)[:-1]
    if poly.exterior.is_ccw: ring = ring[::-1]   # (x,z) z 朝南：外侧看从左到右
    m = len(ring); best = 0; ang = 0
    for i in range(m):
        a, b = np.array(ring[i]), np.array(ring[(i+1) % m]); L = np.linalg.norm(b-a)
        if L < .05: continue
        w = Wall(a, b, base, key, g)
        if poly.contains(Point(a+(b-a)/2+w.n*.05)): w = Wall(b, a, base, key, g)
        if L > best: best, ang = L, math.atan2(w.t[1], w.t[0])
        fr = 0   # 0 贴着别的楼 / .6 后巷 / 1 临街
        vis = [not any(o.contains(Point(*(w.o+w.t*(L*q)+w.n*d))) for o in occ if o is not poly for d in (.9, 2.6)) for q in (.2, .5, .8)]
        if sum(vis) >= 2: mp = w.o+w.t*L/2; fr = 1 if P['walk'].contains(Point(*(mp+w.n*1.5))) and any(P['road'].distance(Point(*(w.o+w.t*L*q+w.n*5))) < (24 if np.abs(mp).max() < 64 else 7) for q in (.3, .7)) else .6
        elif sum(vis) == 0: fr = 0
        else: fr = .3
        pw = beside(w, H) if fr < 1 and not key.startswith('slot') else None
        if pw:   # 贴着可拆楼：照旧走一遍随机数再丢掉，别的楼一点不变
            w.key = '_drop'; facade(w, H, st, r, fr); w.key = key; [buckets.pop((k, q), None) for k in ('_drop',) for q in 'og']; print('界墙', pw[0], '长', round(w.L, 1), '贴着', [round(pw[1], 1), round(pw[2], 1)], '高', round(H, 1), '在', w.o.round(1), w.n.round(2)); party(w, H, st, np.random.default_rng(int(abs(w.o[0]*131+w.o[1]*17))+5), pw[1], pw[2], pw[0]); walls.append([pw[0], *[round(float(v), 3) for v in (*(w.o+w.t*(pw[1]+pw[2])/2), *w.n)], round(pw[2]-pw[1], 2), round(H, 2)])
        else: facade(w, H, st, r, fr)
        inn = Wall(w.o+w.t*w.L-w.n*.22, w.o-w.n*.22, base, key, g); inn.quad(0, inn.L, H-1.0, H, 0, st['lay'], st['seed'], ao=.8); w.hor(0, w.L, H, -.22, 0, PAN, sd(4, r))
    flat(key, poly.buffer(-.02), base+H-1.0, ROOF, r.random(), .5)
    if not topper: return
    # 屋顶：塔屋、空调、水箱、管道、广告架
    c = poly.representative_point(); inn = poly.buffer(-1.6); A = poly.area; y = base+H-1.0
    def spot(sx, sz):
        for _ in range(14):
            b = inn.bounds; p = Point(r.uniform(b[0], b[2]), r.uniform(b[1], b[3])); q = affinity.rotate(box(p.x-sx/2, p.y-sz/2, p.x+sx/2, p.y+sz/2), math.degrees(ang), origin=p)
            if inn.contains(q) and not any(q.intersects(o) for o in used): used.append(q.buffer(.3)); return p.x, p.y
    used = []
    if inn.is_empty: return
    if A > 60:
        q = spot(4.2, 3.4) if A < 260 else spot(7.5, 5.2)
        if q: s = (4.2, 3.4) if A < 260 else (7.5, 5.2); solid(key, *q, ang, *s, y, y+r.uniform(3, 4.4), st['back'], st['seed'], .4)
    if A < 420 and r.random() < .6:
        q = spot(2.4, 2.0)
        if q: solid(key, *q, ang, 2.2, 1.8, y+1.1, y+3.0, PLA, sd(int(r.choice([0, 7, 7, 1])), r), .5); [solid(key, q[0]+dx, q[1]+dz, ang, .1, .1, y, y+1.1, GAL, .5) for dx, dz in ((-.8, -.6), (.8, -.6), (.8, .6), (-.8, .6))]
    for _ in range(int(min(12, A/45))):
        q = spot(1.9, .9)
        if q: solid(key, *q, ang, 1.7, .8, y+.25, y+r.uniform(1.4, 1.9), PAN, sd(int(r.choice([0, 2, 4, 6])), r), .45)
    if A > 300:
        for _ in range(3):
            q = spot(r.uniform(3, 6), 2.6)
            if q: solid(key, *q, ang, 4, 2.4, y+.4, y+2.6, PAN, sd(int(r.choice([0, 4, 2])), r), .4)
    if A > 120 and r.random() < .5:
        q = spot(.6, .6)
        if q: solid(key, *q, ang, .08, .08, y, y+r.uniform(5, 9), GAL, .5)
def boards(key, a, b, H, r, cell, y0=1.2, h=5.):   # 屋顶广告架
    w = Wall(a, b, H, key, .3); w.ao = lambda y: 1; m = max(1, int(w.L//(h*4))); W = h*4
    if W > w.L-.4: W = w.L-.4; h = W/4
    u = (w.L-W)/2; w.box(u-.15, u+W+.15, y0-.15, y0+h+.15, -.5, -.12, GAL, .4, 'flrtb'); w.quad(u, u+W, y0, y0+h, -.11, SIGN, .5, em=.75, uv=cell); w2 = Wall(b, a, H, key, .3); w2.ao = w.ao; w2.quad(w.L-u-W, w.L-u, y0-.1, y0+h+.1, .5, GAL, .6)
    for i in range(int(W/2.5)+1): x = u+i*2.5; w.box(x, x+.12, -1, y0+h, -1.4, -1.28, GAL, .5, 'flr')
# 路口四角顶替楼的样子定死，免得随机出一面白墙：立面、层、竖招牌数、开间
KEY = dict(slot_N=('curtain', PAN, 0, 1.7), slot_SW=('curtain', PAN, 1, 1.5), slot_NE=('ribbon', TBE, 2, 4.6), slot_NW=('ribbon', TW, 2, 4.4))
# —— 收集楼
b1 = {o['id']: o for o in F if o['kind'] == 'bldg1'}; b2 = {o['id']: o for o in F if o['kind'] == 'bldg2'}; near = {}
for i, o in b1.items():
    t = o['tri']; q = t.reshape(-1, 3); c = (q.min(0)+q.max(0))/2
    if np.hypot(c[0], c[2]) > 260: continue
    T = t[:, :, [0, 2]].astype(float); a = np.abs((T[:, 1, 0]-T[:, 0, 0])*(T[:, 2, 1]-T[:, 0, 1])-(T[:, 1, 1]-T[:, 0, 1])*(T[:, 2, 0]-T[:, 0, 0])); g = unary_union([Polygon(x).buffer(.01) for x in T[a > .01]])
    if g.is_empty: continue
    g = max(getattr(g, 'geoms', [g]), key=lambda p: p.area); H = float(np.ptp(q[:, 1])); near[i] = dict(id=i, poly=g, H=H, c=(c[0], c[2]), use=o['props'].get('bldg:usage'), d=g.distance(Point(0, 0)))
SLOT = {(-12, -43): 'N', (-53, 33): 'SW', (39, -40): 'NE', (-51, -39): 'NW'}; slot_of = {}
for i, b in near.items():
    for k, s in SLOT.items():
        if math.hypot(b['c'][0]-k[0], b['c'][1]-k[1]) < 4: slot_of[i] = s
def slot_rect(b):
    w, h, d = b.get('size') or b['want']; c, s = math.cos(b['yaw']), math.sin(b['yaw']); f = np.array(b['front']); n = np.array([s, c]); t = np.array([c, -s]); return Polygon([f-t*w/2, f+t*w/2, f+t*w/2-n*d, f-t*w/2-n*d])
rects = [slot_rect(b).buffer(.25, join_style=2) for b in LAY['buildings']]; RU = unary_union(rects)
ZAK += [(l['slot'], slot_rect(l)) for l in LAY['buildings'] if l['a'].startswith('zakkyo')]; walls = []
RAIL = box(LAY['rail']['x']-7.5, -200, LAY['rail']['x']+7.5, 200)
tallb = {i for i, o in b2.items() if np.ptp(o['tri'][..., 1]) > 64}   # LOD1 是中位高，退台高楼会被压矮，交给远景画
ids = [i for i, b in near.items() if i not in tallb and math.hypot(b['c'][0]+37, b['c'][1]+15) > 5 and b['d'] < 128 and b['H'] < 62 and b['H'] > 2.2]; occ = []; todo = []
for i in ids:
    b = near[i]; s = slot_of.get(i); H = b['H']
    if s:
        # 顶替楼：扣掉同一块地上已有的可拆楼（NE2 是 zakkyo_c，和大楼 NE 分开算）
        own = b['poly'] if s != 'NE' else b['poly'].difference(unary_union([q for q, l in zip(rects, LAY['buildings']) if l['slot'] == 'NE2'])).buffer(-.7).buffer(.7, join_style=2)
        for p in getattr(own, 'geoms', [own]):
            if p.area > 30: todo.append(('slot_'+s, p, H, b, False))
        rest = b['poly'].buffer(-.2).difference(RU); rest = rest.buffer(-2.2).buffer(2.2, join_style=2)
        for p in getattr(rest, 'geoms', [rest]):
            if p.area > 45: todo.append(('rest_'+s, p, min(H, {'NW': 19, 'NE': 31, 'SW': 27, 'N': 30}[s]), b, True))
        continue
    p = b['poly'].difference(RU).difference(RAIL); p = p.buffer(-.7).buffer(.7, join_style=2); p = p.difference(P['road'].buffer(.4)) if H < 45 else p
    for q in getattr(p, 'geoms', [p]):
        if q.geom_type == 'Polygon' and q.area > 9: todo.append(('near', q, H, b, True))
occ = [t[1] for t in todo if not t[0].startswith('slot')]+rects; [prepare(o) for o in occ]
used_ids = []; SR = {s: [q for q, l in zip(rects, LAY['buildings']) if l['slot'] == s] for s in ('N', 'SW', 'NE')}   # 顶替楼不拿自己那块地当遮挡
import hashlib
for tag, poly, H, b, real in todo:
    c = poly.representative_point(); r = np.random.default_rng(int(hashlib.sha1((b['id']+tag+str(round(c.x))).encode()).hexdigest()[:8], 16)); st = style(r, b['use'], H, poly.area)
    if tag == 'slot_N': st['poster'] = False
    if tag in KEY: st.update(kind=KEY[tag][0], lay=KEY[tag][1], seed=sd(0, r), signs=KEY[tag][2], dark=.12, bay=KEY[tag][3], low=3, use='商业')
    key = tag if tag != 'near' else f"near_{int(c.x > -4)}"
    building(key, poly, max(H, 3.9), r, st, [o for o in occ if o not in SR.get(tag[5:], [])] if tag.startswith('slot') else occ, topper=H > 6); used_ids.append(b['id'])
    if tag == 'slot_N':   # 正式大楼没到位之前，路口正北的顶替楼也挂一块大屏
        ring = list(poly.simplify(.12).exterior.coords); ring = ring[::-1] if poly.exterior.is_ccw else ring; bs = max(((Wall(a, e, .15, tag, .2)) for a, e in zip(ring[:-1], ring[1:])), key=lambda w: (w.n[1] > .8)*w.L); bs.ao = lambda y: 1; W_ = min(bs.L-1.2, 15.); u = (bs.L-W_)/2
        bs.box(u-.25, u+W_+.25, 12.2, 12.2+W_/2+.5, .1, .5, PAI, sd(5, r), 'flrtb'); bs.quad(u, u+W_, 12.45, 12.45+W_/2, .52, SCR, .3, em=1., uv=dict(u0=0, v0=0, u1=1, v1=1))
    if real and H > 14 and poly.area > 90 and r.random() < .75:   # 朝路口的边上立广告架
        ring = list(poly.exterior.coords); ring = ring[::-1] if poly.exterior.is_ccw else ring; bs = None
        for a, e in zip(ring[:-1], ring[1:]):
            w = Wall(a, e, 0, '', 0); m = w.o+w.t*w.L/2; score = -(w.n@m)/np.linalg.norm(m)*min(w.L, 22) if w.L > 9 else -1
            if bs is None or score > bs[0]: bs = (score, a, e)
        if bs[0] > 5: boards(key, bs[1], bs[2], 4.8+3.2*max(0, round((H-4.8)/3.2))-.4, r, pick('horizontal', r), h=r.uniform(3.2, 5.2))
# —— 写出
blob = bytearray(); meta = dict(chunks=[], note='四边形流：pos f32x3 | uv f32x2 | layer u8, seed u8, pad2 | color u8x4，每点 28 字节')
tot = 0
for (key, kind), Q in sorted(buckets.items()):
    if key.startswith('scar'): Q.sort(key=lambda q: -q[0][:, 1].max())   # 从上往下显
    n = len(Q); pos = np.array([q[0] for q in Q]).reshape(-1, 3); uv = np.array([q[1] for q in Q]).reshape(-1, 2); ls = np.repeat(np.array([[q[2], int(round(np.clip(q[3], 0, .999)*255)), 0, 0] for q in Q], np.uint8), 4, 0); col = (np.clip(np.array([q[4] for q in Q]).reshape(-1, 4), 0, 1)*255).round().astype(np.uint8)
    # 分量分开存，压缩率高
    sc_ = min(250., 65535/np.ptp(pos, axis=0).max()); p16 = np.round((pos-pos.min(0))*sc_).astype(np.uint16); u32 = uv.astype('<f4')
    off = len(blob); parts = [p16.astype('<u2').T.tobytes(), u32.T.tobytes(), ls[:, :2].T.tobytes(), col.T.tobytes()]; raw = b''.join(parts); blob += raw
    meta['chunks'].append(dict(key=key, kind='glass' if kind == 'g' else 'opaque', n=n*4, off=off, k=sc_, min=[round(float(v), 4) for v in pos.min(0)])); tot += n*2; print(key, kind, n*2, '三角形')
import gzip; open(sys.argv[2]+'/near.bin.gz', 'wb').write(gzip.compress(bytes(blob), 9)); meta['walls'] = walls; json.dump(meta, open(sys.argv[2]+'/near.json', 'w'))
# 物理要的盒子：每条外墙一块贴着墙面的厚板，里面再填内接的条。盒子不出多边形
def boxes(poly, H, me=None):
    far = max(map(abs, poly.representative_point().coords[0])) > 96; poly = poly.simplify(.3 if far else .12); out = []; TH = .6; h2 = H/2
    def put(a, t, n, L, d0, d1): c = a+t*L/2+n*(d0+d1)/2; out.append([round(float(v), 3) for v in (c[0], h2, c[1], L/2, h2, (d1-d0)/2, -math.atan2(t[1], t[0]))])
    fit = poly.buffer(.02)
    for ring in (poly.exterior, *poly.interiors):
        c = np.array(ring.coords)
        for a, b in zip(c[:-1], c[1:]):
            L = np.linalg.norm(b-a)
            if L < .15: continue
            t = (b-a)/L; n = np.array([-t[1], t[0]]); n = n if poly.contains(Point((a+b)/2+n*.05)) else -n
            if all(any(o.contains(Point(a+t*L*k-n*.45)) for o in occ if o is not me) for k in (.03, .3, .6, .97)): continue   # 贴着别的楼，够不着
            for th in (TH, .3, .12):   # 尖角、薄片处改薄
                q = Polygon([a, b, b+n*th, a+n*th])
                if fit.contains(q): put(a, t, n, L, 0, th); break
                g = q.difference(poly).area
                if g < .06*q.area+.02 and th > .12: # 只有端头出去一点：两头缩进去
                    k = next((k for k in np.arange(.1, min(L/2, 1.3), .1) if fit.contains(Polygon([a+t*k+n*0, b-t*k, b-t*k+n*th, a+t*k+n*th]))), None)
                    if k: put(a+t*k, t, n, L-2*k, 0, th); [put(a+t*u, t, n, k, 0, .1) for u in (0, L-k)]; break
            else: put(a, t, n, L, 0, .08)
    inn = Polygon() if far else poly.buffer(-.45)
    for g in getattr(inn, 'geoms', [inn]):
        if g.is_empty or g.area < 1: continue
        q = np.array(g.minimum_rotated_rectangle.exterior.coords)[:4]; e, f = q[1]-q[0], q[2]-q[1]; q0 = q[0]
        if np.linalg.norm(e) < np.linalg.norm(f): q0, e, f = q[1], f, -e
        L, D = np.linalg.norm(e), np.linalg.norm(f); t, n = e/L, f/D; m = max(1, int(math.ceil(D/2.4))); run = []
        for i in range(m):   # 一条取它两边和中线都在里面的那段
            d0, d1 = D*i/m, D*(i+1)/m; I = None
            for d in np.linspace(d0+.02, d1-.02, 4):
                x = g.intersection(LineString([q0+n*d-t*.1, q0+e+n*d+t*.1])); x = [np.sort([(np.array(k)-q0)@t for k in s_.coords[:]][::max(1, len(s_.coords)-1)]) for s_ in getattr(x, 'geoms', [x]) if s_.geom_type == 'LineString' and s_.length > .3]
                I = x if I is None else [(max(a[0], b[0]), min(a[1], b[1])) for a in I for b in x if min(a[1], b[1])-max(a[0], b[0]) > .3]
            for a, b in I or []:
                j = next((r_ for r_ in run if abs(r_[3]-d0) < 1e-6 and abs(r_[0]-a) < .12 and abs(r_[1]-b) < .12), None)
                if j: j[0], j[1], j[3] = max(j[0], a), min(j[1], b), d1
                else: run.append([a, b, d0, d1])
        for a, b, d0, d1 in run: put(q0+t*a, t, n, b-a, d0, d1)
    return out
def corners(b): c, s_ = math.cos(-b[6]), math.sin(-b[6]); t, n = np.array([c, s_]), np.array([-s_, c]); o = np.array([b[0], b[2]]); return Polygon([o+t*b[3]*i+n*b[5]*j for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
col, slots, rest, bad = [], {}, {}, []
for tag, poly, H, b, real in todo:
    hh = 4.8+3.2*max(0, round((max(H, 3.9)-4.8)/3.2)); B = boxes(poly, hh+.15, None if tag.startswith('slot') else poly); U_ = unary_union([corners(x) for x in B]); over = U_.difference(poly).area/poly.area; UB = U_.buffer(.15); rg_ = poly.simplify(.12).exterior; hole = [q for q in (rg_.interpolate(t) for t in np.arange(0, rg_.length, .5)) if not UB.contains(q) and not any(o.distance(q) < .5 for o in occ if o is not poly)]; miss = len(hole)*.5
    if over > .03 or miss > 1.: bad.append((round(poly.representative_point().x), round(poly.representative_point().y), round(poly.area), round(over, 3), round(miss, 3)))
    if tag == 'near' and U_.intersection(RU).area > .05: bad.append(('压着可拆楼', round(U_.intersection(RU).area, 2)))
    (col if tag == 'near' else (slots if tag.startswith('slot') else rest).setdefault(tag[5:], [])).extend(B)
print('碰撞盒', len(col), {k: len(v) for k, v in slots.items()}, '不合格', bad)
json.dump(dict(note='[中心x,y,z, 半x,y,z, yaw(绕+Y)]。boxes 总在；slots 是大楼地块的顶替楼，正式大楼到位就不加；rest 是正式大楼后面余下的实楼，反过来', boxes=col, slots=slots, rest=rest), open(sys.argv[2]+'/colliders.json', 'w'), separators=(',', ':')); pickle.dump(set(used_ids), open(sys.argv[2]+'/used.pkl', 'wb')); pickle.dump([t[1] for t in todo if not t[0].startswith('slot')]+[slot_rect(b) for b in LAY['buildings']], open(sys.argv[2]+'/foot.pkl', 'wb')); print('合计', tot, '楼', len(todo), len(blob)//1024, 'KB')
