"""路口平面设计：真实路沿（PLATEAU LOD3）上叠人行横道、停止线、车道线、导盲砖、修补。所有数字是局部米制坐标 (x东, z南)"""
import numpy as np, math
from shapely.geometry import Polygon, LineString, Point, box, MultiPolygon
from shapely.ops import unary_union, linemerge
from shapely import affinity
import roads
R = 120.0
def geoms(g): return [q for q in getattr(g, 'geoms', [g]) if not q.is_empty]
def polys(g): return [q for q in geoms(g) if q.geom_type == 'Polygon' and q.area > .02]
def strip(a, b, w): return LineString([a, b]).buffer(w/2, cap_style=2)
# 人行横道：中心线两端（伸进人行道一点，随后裁到车道内）、宽、名
CROSS = [('west', (-29.0, -13.5), (-30.8, 7.0), 9.0), ('south', (-20.5, 14.2), (12.5, 20.2), 8.0), ('north', (1.0, -18.2), (21.5, -11.6), 7.5),
         ('east', (30.6, -4.5), (29.4, 15.0), 9.0), ('diag', (15.6, 16.6), (-8.2, -14.0), 7.0), ('alley', (-20.5, -15.6), (-10.5, -13.9), 3.6)]
def build(cache):
    F = roads.feats(cache); Z = roads.zones(F, 135); B = box(-R, -R, R, R)
    road = max(polys(Z['road'].buffer(.15).buffer(-.15)), key=lambda p: p.area)
    # 其余小路并进来，去掉三角碎片
    road = unary_union([p for p in polys(Z['road'].buffer(.15).buffer(-.15)) if p.area > 15]).simplify(.05)
    # 曲线路沿原始数据折线偏粗，圆角化一次
    road = road.buffer(1.2).buffer(-2.4).buffer(1.2).intersection(B)
    walk = B.difference(road)
    islands = [p.buffer(-.1) for p in polys(Z['island']) if p.area > 40]
    core = road.buffer(-.38); P = {'road': road, 'walk': walk, 'island': islands, 'cross': {}, 'white': [], 'yellow': [], 'tact_warn': [], 'tact_bar': [], 'F': F}
    taken = None; stripes = []
    for name, a, b, w in CROSS:
        a, b = np.array(a), np.array(b); L = np.linalg.norm(b-a); u = (b-a)/L; v = np.array([-u[1], u[0]])
        area = max(polys(strip(a, b, w).intersection(core)), key=lambda p: p.area); full = area
        if taken is not None: area = area.difference(taken.buffer(.5, join_style=2))
        n = int(L/.9)+2; s = []
        for i in range(n):
            c = a+u*(i*.9+.3); q = Polygon([c-v*w/2, c+v*w/2, c+v*w/2+u*.45, c-v*w/2+u*.45]).intersection(area)
            s += [g for g in polys(q) if g.area > .25]
        stripes += s; P['cross'][name] = {'a': a.tolist(), 'b': b.tolist(), 'w': w, 'poly': full}; taken = full if taken is None else taken.union(full)
    P['stripes'] = stripes; P['cross_all'] = taken; clear = taken.buffer(1.2)
    white, yellow = [], []
    def line(pts, w=.15, dash=None, col=white, keep=clear):
        l = LineString(pts)
        if dash:
            on, off = dash; t = 0
            while t < l.length:
                seg = LineString([l.interpolate(t), l.interpolate(min(t+on, l.length))]); col.append(seg.buffer(w/2, cap_style=2).difference(keep)); t += on+off
        else: col.append(l.buffer(w/2, cap_style=2).difference(keep))
    # 停止线（左侧通行）：西口东行、东口西行、北口南行、南口北行
    for a, b in [((-37.6, -12.2), (-37.9, -4.3)), ((37.4, 13.0), (37.2, 6.5)), ((22.3, -25.6), (16.0, -27.0)), ((-23.2, 24.4), (-9.8, 27.0))]: white.append(strip(a, b, .45).intersection(core))
    # 西口：道玄坂方向。中心黄线、车道虚线
    W0 = [(-39, -4.2), (-52, -5.2), (-64, -6.2), (-90, -5.4), (-119, 3)]; line(W0, col=yellow)
    line([(-39, -8.4), (-66, -10.4)], dash=(3, 4.5)); line([(-41, -.9), (-64, -2.4)], dash=(3, 4.5))
    E0 = [(38.5, 6.2), (60, 6.6), (90, 5.4), (119, 1.0)]; line(E0, col=yellow)
    line([(38.8, 9.8), (62, 10.4), (92, 8.8)], dash=(3, 4.5)); line([(42, 2.4), (62, 2.7), (92, 1.6)], dash=(3, 4.5))
    N0 = [(15.4, -28.4), (19.0, -45), (23.6, -66), (28.2, -88), (31, -104)]; line(N0, col=yellow)
    line([(19.2, -27.6), (22.6, -45), (27.2, -66), (31.8, -88)], dash=(3, 4.5)); line([(12.0, -30), (15.2, -45), (19.9, -66), (24.5, -88)], dash=(3, 4.5))
    S0 = [(-9.5, 28.6), (-12.6, 42), (-15.8, 56), (-17, 63)]; line(S0)
    line([(-14.0, 28), (-17.4, 42), (-20.8, 56)], dash=(3, 4.5)); line([(-18.6, 27), (-22, 42), (-25.2, 54)], dash=(3, 4.5)); line([(-2.6, 30), (-6, 46), (-9, 58)], dash=(3, 4.5))
    # 车行道外侧线（离路沿 0.45）
    for g in polys(road):
        for ring in [g.exterior, *g.interiors]:
            q = Polygon(ring); off = (q.buffer(-.55) if ring is g.exterior else q.buffer(.55)).boundary
            white.append(off.buffer(.075, cap_style=2).difference(unary_union([taken.buffer(2.6), box(-22, -26, -6, -9), B.exterior.buffer(1)])).intersection(core))
    # 导流斑马区：南口中央
    z = Polygon([(-9.2, 30), (-3.6, 30.6), (-8.6, 52), (-13.6, 51)]); inner = z.buffer(-.15)
    white.append(z.boundary.buffer(.075).intersection(core))
    for i in range(-6, 16): white.append(LineString([(-20, 24+i*2.2), (4, 38+i*2.2)]).buffer(.225, cap_style=2).intersection(inner))
    # 箭头：直行、左转+直行。局部 (前, 右)
    ST = [(0, -.075), (3.1, -.075), (3.1, -.32), (5, 0), (3.1, .32), (3.1, .075), (0, .075)]
    LT = [(0, -.075), (2.0, -.075), (2.0, -.55), (1.55, -.55), (2.35, -1.15), (3.1, -.55), (2.65, -.55), (2.65, -.4), (2.65, .075), (0, .075)]
    def arrow(p, d, shapes):
        d = np.array(d, float); d /= np.linalg.norm(d); r = np.array([-d[1], d[0]])  # 前进方向的右手（z 朝南）
        for sh in shapes: white.append(Polygon([np.array(p)+d*f+r*s for f, s in sh]))
    arrow((-49.6, -11.4), (1, .06), [ST, LT]); arrow((-49.6, -7.0), (1, .06), [ST]); arrow((49, 8.0), (-1, 0), [ST]); arrow((49, 11.8), (-1, -.02), [ST, LT])
    arrow((23.0, -38.5), (-.2, 1), [ST, LT]); arrow((19.2, -37.5), (-.2, 1), [ST]); arrow((-24.0, 37.5), (.2, -1), [ST, LT]); arrow((-19.6, 38.6), (.2, -1), [ST]); arrow((-15.0, 39), (.2, -1), [ST])
    P['white'] = unary_union([w for w in white+stripes if not w.is_empty]); P['yellow'] = unary_union(yellow).intersection(core)
    # 导盲砖：横道两端警示带 + 人行道中间的引导带
    warn, bar = [], []
    for n, c in P['cross'].items():
        if n == 'alley': continue
        near = c['poly'].buffer(1.3, join_style=2).difference(strip(c['a'], c['b'], c['w']+9).difference(strip(c['a'], c['b'], c['w']+.1))).intersection(walk); band = walk.buffer(-.45).difference(walk.buffer(-1.05))
        warn.append(near.intersection(band))
    G = [[(-27, -14), (-29, -17.2), (-45, -18.2), (-75, -18.4), (-100, -17)], [(-29.5, 8), (-31, 8.6), (-50, 6), (-75, 5.6), (-100, 9)], [(-22, 14.6), (-28, 15.6), (-31.8, 24), (-37.6, 50)],
         [(2.2, -17.6), (-2, -21.8), (-8, -22)], [(0, -22), (8, -26), (12.6, -48), (18.4, -74), (21, -88)], [(21, -12), (24, -12.6), (27.5, -26), (33, -52), (39, -80)], [(24, -12.6), (30.4, -6.6), (48, -5.4)],
         [(30, 15.2), (30, 18.6), (46, 19.2)], [(30, 18.6), (24, 24), (21, 38), (24, 56)], [(13, 20.4), (20, 21.6), (24, 24)], [(16.6, 17.4), (20, 21.6)]]
    lines = [LineString(g) for g in G]; allb = unary_union([l.buffer(.15, cap_style=2, join_style=2) for l in lines])
    for i, l in enumerate(lines):
        for c in l.coords: 
            if walk.contains(Point(c)): warn.append(affinity.rotate(Point(c).buffer(.42, cap_style=3), 0))
    warn = unary_union(warn).intersection(walk.buffer(-.4)); P['tact_warn'] = warn; P['tact_bar'] = allb.intersection(walk.buffer(-.5)).difference(warn); P['tact_lines'] = G
    # 路面修补：切缝整齐的长条（管线开挖）和零散方块
    rng = np.random.default_rng(11); patch = []
    for a, b, w in [((-60, -10.5), (-8, -4), 1.3), ((-6, -9), (9, 26), 1.1), ((14, -60), (19, -2), 1.2), ((44, 11.6), (80, 11.2), 1.4), ((-24, 60), (-12, 20), 1.2), ((-34, 1), (30, 4.6), .9)]: patch.append((strip(a, b, w).intersection(road), rng.uniform(-1, 1)))
    for _ in range(46):
        p = rng.uniform(-100, 100, 2)
        if road.contains(Point(p)): patch.append((affinity.rotate(box(p[0]-rng.uniform(.5, 2.2), p[1]-rng.uniform(.4, 1.4), p[0]+rng.uniform(.5, 2.2), p[1]+rng.uniform(.4, 1.4)), rng.uniform(-15, 15)).intersection(road), rng.uniform(-1, 1)))
    P['patch'] = [(g, t) for g, t in patch if not g.is_empty]
    return P
if __name__ == '__main__':   # python3 plan.py cache out：只算平面图，摆放表和地面都读它
    import sys, pickle; P = build(sys.argv[1]); pickle.dump({k: v for k, v in P.items() if k != 'F'}, open(sys.argv[2]+'/plan.pkl', 'wb')); print('平面图好了')
