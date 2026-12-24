"""写 src/city/layout.json。约定：yaw 绕 +Y，正面 +Z 朝 (sin yaw, cos yaw)；y 0 = 车道面，0.15 = 人行道。
楼用 front（正面中点）+ yaw，运行时按资产进深往后推；其余用 p。kerb() 把物件贴到真实路沿上。"""
import sys, json, math, pickle, numpy as np
sys.path.insert(0, '.')
from shapely.geometry import LineString, Point
from shapely.ops import nearest_points
P = pickle.load(open(sys.argv[1]+'/plan.pkl', 'rb')); road, cross = P['road'], P['cross_all']; rng = np.random.default_rng(23); D = math.degrees
rb = road.boundary; r2 = lambda v: round(float(v), 2)
def yaw(dx, dz): return math.atan2(dx, dz)
def kerb(x, z, off=.55):
    """离 (x,z) 最近的路沿，往人行道退 off 米；朝向指向车道"""
    k = nearest_points(rb, Point(x, z))[0]; k = np.array(k.coords[0]); best = None
    for a in np.linspace(0, 2*math.pi, 72, endpoint=False):
        d = np.array([math.sin(a), math.cos(a)]); q = k+d*.5
        if road.contains(Point(q)):
            m = rb.distance(Point(q)); best = max(best or (0, 0, 0), (m, d[0], d[1]))
    d = np.array(best[1:]); return k-d*off, yaw(*d)
items = []
def put(a, x, z, yw=0., y=None, **k):
    on = road.contains(Point(x, z)); items.append(dict(a=a, p=[r2(x), (0 if on else .15) if y is None else y, r2(z)], yaw=round(float(yw), 3), **k))
def onkerb(a, pts, off=.55, turn=0, **k):
    for x, z in pts: q, yw = kerb(x, z, off); put(a, *q, yw+turn, **k)
rad = math.radians
build = [  # want = 期望的 宽、高、进深，建模参考；资产缺失时用 PLATEAU 实楼顶上
 dict(a='tower_a', slot='N', front=[-6, -29.6], yaw=rad(7), want=[20, 48, 20], note='路口正北，整面大屏'),
 dict(a='tower_b', slot='SW', front=[-41, 37], yaw=rad(79), want=[30, 42, 20], note='路口西南，转角玻璃'),
 dict(a='tower_c', slot='NE', front=[30.8, -46], yaw=rad(-102.7), want=[28, 40, 16], note='东北，贴砖办公楼'),
 dict(a='zakkyo_a', slot='NW1', front=[-35.8, -28.2], yaw=rad(55), want=[12.3, 26, 16.2], note='街角，正面斜对路口中心'),
 dict(a='zakkyo_b', slot='NW2', front=[-58.6, -22.9], yaw=rad(5.4), want=[7.7, 29.5, 12.5]),
 dict(a='zakkyo_c', slot='NE2', front=[42.4, -11.4], yaw=rad(-5), want=[12.3, 26, 16.2])]
# 路灯：沿路沿，间距不完全相等
onkerb('lamp', [(-46, -14), (-72, -16), (-97, -13), (-48, 3.5), (-74, 1.5), (-99, 5), (7.5, -28), (13.8, -52), (19.6, -78), (22.6, -27), (28.4, -53), (34, -79), (41, -1.6), (40, 14), (62.5, 14.6), (92, 13), (90, -4), (-28.6, 38), (4.6, 36), (-.8, 53.5), (-22.6, -28)])
# 红绿灯：每个路口角一组
# 灯头朝来车，横臂伸到车道上方；左侧通行，远端灯在过了路口的左手边，近端灯在停止线旁
for x, z, face, ph in [(26.2, -3.4, (-1, 0), 0), (-25.6, 6.4, (1, 0), 0), (11.4, 18.2, (.22, -1), 1), (4.4, -19.6, (-.22, 1), 1), (-23.6, -11.6, (-1, 0), 0), (24.6, 12.8, (1, 0), 0), (20.0, -12.4, (.22, -1), 1), (-18.9, 13.2, (-.22, 1), 1)]:
    q, _ = kerb(x, z, .75); put('signal', *q, yaw(*face), phase=ph)
onkerb('road_sign', [(-54, -14.4), (47.5, -1.3), (7.0, -26), (-27.6, 34), (6.4, 31), (55, 14.4)], .5)
onkerb('bus_stop', [(2.6, 42)], 1.4)
for x, z, yw in [(27.4, 17.6, .1), (-31.6, 19.8, 1.35)]: put('phone_booth', x, z, yw)
for x, z, yw in [(-63.4, -17.6, rad(5)), (44.4, -5.6, rad(-4)), (22.8, 31.4, 1.5), (-34.8, 46, 1.38)]: put('dist_box', x, z, yw)
# 护栏：沿路沿成段，运行时按资产长度铺
def run(a, b, off=.42):
    """路沿上从 a 到 b 的一段折线（取短的那一侧），扣掉人行横道"""
    from shapely.ops import substring
    for g in getattr(rb, 'geoms', [rb]):
        if g.distance(Point(a)) > 2.5 or g.distance(Point(b)) > 2.5: continue
        s, e = g.project(Point(a)), g.project(Point(b)); s, e = min(s, e), max(s, e); seg = substring(g, s, e)
        if e-s > g.length/2: c = list(substring(g, e, g.length).coords)+list(substring(g, 0, s).coords)[1:]; seg = LineString(c)
        out = []
        for q in getattr(seg.difference(cross.buffer(1.5)), 'geoms', [seg.difference(cross.buffer(1.5))]):
            if q.length < 3: continue
            pts = [q.interpolate(t) for t in np.arange(0, q.length, 1.0)]; out.append([[r2(v) for v in kerb(p.x, p.y, off)[0]] for p in pts])
        return out
    return []
rails = run((-94, -14), (-38, -12.7))+run((-92, 3.4), (-38, 3.4))+run((5.8, -21), (22.6, -90))+run((19.6, -14), (38.5, -92))+run((38, -1.4), (49, -1.1))+run((36, 13.6), (46, 14.4))+run((-25, 22), (-30, 48))+run((9, 24), (1.5, 50))
# 车：信号变了没人开，停得乱一点；lights=车灯开着，door=有门开着
def car(a, x, z, dx, dz, **k): put(a, x, z, yaw(dx, dz)+rng.normal(0, .02), y=0, **k)
car('car_taxi', -45.5, -10.4, 1, .1, lights=1); car('car_sedan', -52.6, -11.9, 1, .09, lights=1); car('car_van', -47.2, -6.4, 1, .07, lights=1, door=1); car('car_sedan', -70.8, -9.0, 1, -.02); car('bus', -84, -11.6, 1, -.03, lights=1)
car('car_sedan', 6.2, -2.6, -1, .28, lights=1, door=1); car('car_taxi', -31.6, -7.4, 1, .12, lights=1); car('car_van', 24.6, 4.4, -1, -.1); car('car_sedan', -10.6, -7.6, 1, .16, lights=1); car('car_taxi', 43.2, 8.1, -1, -.02, lights=1, door=1); car('car_sedan', 44.4, 11.9, -1, .02, lights=1); car('car_van', 51.6, 8.6, -1, 0); car('car_taxi', 74.5, 9.0, -1, .05, lights=1); car('car_sedan', 82, 1.9, 1, -.05)
car('car_sedan', 21.6, -32.5, -.24, 1, lights=1); car('car_taxi', 18.0, -31.0, -.2, 1, lights=1); car('car_sedan', 24.6, -43.2, -.25, 1, door=1); car('car_van', 30.4, -68, -.22, 1); car('car_sedan', 14.4, -58, .22, -1); car('car_taxi', 21.4, -87, .2, -1, lights=1)
car('car_taxi', -21.4, 31.6, .22, -1, lights=1); car('car_sedan', -16.8, 33.0, .23, -1, lights=1); car('car_taxi', -26.8, 40.2, .2, -1); car('car_taxi', -28.0, 46.6, .2, -1, lights=1); car('car_sedan', -13.2, 9.6, .62, -.8, lights=1); car('car_van', -58, .4, -1, -.05, lights=1); car('bus', 1.0, 40.5, -.27, 1, lights=1)
# 街道物件
w = rad(5.4)
for x, z, yw in [(-47.6, -22.6, w), (-46.5, -22.7, w), (50.2, -10.6, rad(-5)), (45.6, 21.5, rad(-90)), (45.6, 22.7, rad(-90)), (46.2, 34, rad(-88)), (-36.6, 24.4, rad(79)), (24.9, -22.4, rad(-100))]: put('vending', x, z, yw)
for x, z in [(-40.6, -22.6), (-30.6, -35.6), (-61.8, -20.6), (-61.2, -21.3), (35.4, -10.2), (34.8, -10.6), (-27.4, -34.2), (-26.8, -33.8), (-50, -53), (51.3, -8.4), (-43.6, 53.0), (-44.0, 52.2), (24.6, -20.4)]: put('trash', x+rng.normal(0, .08), z+rng.normal(0, .08), rng.uniform(0, 6.28))
for i in range(7): put('bicycle', -66.5+i*.62+rng.normal(0, .05), -18.6+rng.normal(0, .06), rad(5)+rng.normal(0, .07))
for i in range(5): put('bicycle', 26.4+i*.17, -28.5-i*.66, rad(78)+rng.normal(0, .08))
for x, z, yw in [(43.4, 26.2, .3), (43.3, 27.0, .2)]: put('bicycle', x, z, yw)
for x, z in [(35.0, 1.6), (37.4, 1.2), (39.9, 1.3), (42.4, 1.5), (35.2, 4.2), (43.0, 4.0), (-12.6, -20.6), (-13.8, -24.4)]: put('cone', x+rng.normal(0, .12), z+rng.normal(0, .12), rng.uniform(0, 6))
onkerb('utility_pole', [(-24.8, -29.6), (-38.6, -43.6), (-54, -58.6), (54.2, -24), (53.6, -46), (52.6, -70), (-66.6, 24), (-66, 40)], .45, wire=1)
for x, z, yw in [(22.4, 26.4, .2), (27.8, 28.6, .15), (33.4, 26.0, .1), (38.8, 28.8, .1), (18.4, 41, 1.4), (19.6, 47, 1.4), (-3.8, -20.4, .1), (-29.4, -21.4, .9)]: put('planter', x, z, yw)
for x, z, yw in [(-33.4, -26.0, .9), (-38.0, -21.6, .7), (-55.0, -21.4, .15), (-61.4, -20.8, .1), (38.4, -9.8, -.3), (46.8, -9.0, .1), (-28.6, -31.0, 2.3), (-20.4, -26.2, -.7), (-37.6, 14.4, 2.0), (-35.6, 31, 1.4)]: put('stand_sign', x, z, yw)
# 沿临街墙脚自动补一批：落地灯箱、垃圾、自行车、贩卖机、配电箱……各街段疏密不同
import roads
from shapely.geometry import Polygon
from shapely.ops import unary_union
def fronts():
    F = roads.feats('cache'); out = []
    for o in F:
        if o['kind'] != 'bldg1': continue
        T = o['tri'][:, :, [0, 2]].astype(float)
        if np.abs(T.reshape(-1, 2)).max(1).min() > 84: continue
        a = np.abs((T[:, 1, 0]-T[:, 0, 0])*(T[:, 2, 1]-T[:, 0, 1])-(T[:, 1, 1]-T[:, 0, 1])*(T[:, 2, 0]-T[:, 0, 0]))
        if not (a > .01).any(): continue
        g = unary_union([Polygon(t).buffer(.01) for t in T[a > .01]]); out += [q for q in getattr(g, 'geoms', [g]) if q.area > 25]
    return out
def rect(b): w_, h_, d_ = b['want']; f = np.array(b['front']); n = np.array([math.sin(b['yaw']), math.cos(b['yaw'])]); t = np.array([n[1], -n[0]]); return Polygon([f-t*w_/2, f+t*w_/2, f+t*w_/2-n*d_, f-t*w_/2-n*d_])
RS = [rect(b) for b in build]; FT = [f.simplify(.3) for f in fronts()]; SL = [q for q in FT if any(q.intersection(r).area > 30 for r in RS)]; FT = [q for q in FT if q not in SL]+RS; allf = unary_union(FT); rg = np.random.default_rng(77)
have = [(i['p'][0], i['p'][2]) for i in items]
def free(x, z, r_=1.0): return P['walk'].contains(Point(x, z)) and not road.buffer(1.0).contains(Point(x, z)) and allf.distance(Point(x, z)) > .28 and cross.distance(Point(x, z)) > 2.2 and all(math.hypot(x-a, z-b) > r_ for a, b in have)
KIND = [('stand_sign', .13), ('trash', .11), ('bike', .10), ('vending', .09), ('dist_box', .05), ('planter', .05), ('cone', .03), ('nobori', .11), ('pots', .10), ('crates', .08), ('scooter', .08), ('postbox', .02), ('recycle_bin', .05)]; cnt = {}
for f in FT:
    c = np.array(f.exterior.coords)
    for a, b in zip(c[:-1], c[1:]):
        L = np.linalg.norm(b-a)
        if L < 3: continue
        u = (b-a)/L; n = np.array([-u[1], u[0]]); mid = (a+b)/2
        if f.contains(Point(mid+n*.2)): n = -n
        if not (P['walk'].contains(Point(mid+n*1.2)) and road.distance(Point(mid+n*3)) < 9) or allf.contains(Point(mid+n*1.2)): continue
        t = rg.uniform(.6, 3); dens = 2.2 if abs(mid[0]+40) < 34 and mid[1] < -14 else 3.6
        while t < L-.6:
            k = rg.random(); acc = 0
            for kind, pr in KIND:
                acc += pr
                if k < acc: break
            y_ = yaw(*n); off = {'stand_sign': rg.uniform(.7, 1.5), 'trash': 1.05, 'bike': 1.0, 'vending': .45, 'dist_box': .4, 'planter': .5, 'cone': .6, 'nobori': rg.uniform(.6, 1.2), 'pots': .42, 'crates': .5, 'scooter': 1.25, 'postbox': .5, 'recycle_bin': .45}[kind]; x, z = a+u*t+n*off
            if any(q_ is f for q_ in RS) and (kind not in ('stand_sign', 'cone', 'nobori') or rg.random() < .5): t += 2; continue   # 可拆楼的门面自己带店铺，别堵门
            if free(x, z, 1.5):
                if kind == 'bike':
                    for j in range(int(rg.integers(2, 6))):
                        q = a+u*(t+j*.58)+n*off
                        if free(*q, .5) and t+j*.58 < L: put('bicycle', *q, y_+rg.normal(0, .08)+(math.pi if rg.random() < .3 else 0))
                    t += 2.2
                elif kind == 'vending':
                    for j in range(int(rg.integers(1, 4))):
                        q = a+u*(t+j*1.06)+n*off
                        if free(*q, .9) and t+j*1.06 < L: put('vending' if rg.random() < .6 else 'vending_b', *q, y_)
                    q = a+u*(t-.95)+n*off
                    if rg.random() < .6 and free(*q, .8): put('recycle_bin', *q, y_)
                    t += 2.4
                else: put(kind, x, z, y_+(rg.normal(0, .35) if kind in ('stand_sign', 'cone', 'nobori', 'scooter') else rg.normal(0, .04) if kind != 'trash' else rg.uniform(0, 6)))
                cnt[kind] = cnt.get(kind, 0)+1; have += [(i['p'][0], i['p'][2]) for i in items[len(have):]]
            t += rg.exponential(dens)+.9
# 广场边和中心街口的防撞柱
for a, b, k in [((-15.6, -17.4), (-11.2, -15.2), 5), ((22.5, 16.4), (38, 17.2), 8), ((46.2, 17.4), (47.6, 26), 5)]:
    for t in np.linspace(0, 1, k):
        x, z = np.array(a)+(np.array(b)-np.array(a))*t
        if not road.contains(Point(x, z)) and cross.distance(Point(x, z)) > 1.2 and all(math.hypot(x-p, z-q) > .5 for p, q in have): put('bollard', x, z, 0)
print('自动补', cnt)
sed = ['car_sedan', 'car_sedan_b', 'car_sedan_c']; k = 0
for i in items:
    if i['a'] == 'car_sedan' and not i.get('door'): i['a'] = sed[k % 3]; k += 1
trees = [[11.6, 31.4, 8.4], [9.4, 38.2, 9.6], [13.4, 41.6, 7.2], [6.6, 46.4, 8.8], [10.8, 50.2, 7.6], [23.0, 34.5, 9.2], [31.4, 33.6, 8.0], [40.2, 34.6, 8.8], [22.0, 53.0, 9.0], [30.6, 24.2, 7.4], [39.6, 22.6, 7.8]]
for x, z in [(12.0, -38), (17.3, -62), (22.4, -86), (26.4, -43), (31.2, -65), (-59, -16.4), (-84, -17), (-60, 4), (-86, 4)]: q, _ = kerb(x, z, .95); trees.append([r2(q[0]), r2(q[1]), r2(rng.uniform(6.2, 8.2))])
views = dict(
 crossing=dict(pos=[14.6, 1.72, 17.4], look=[-15, 8.2, -20], fov=60, note='八公口一角，看向对角斑马线'),
 lowwet=dict(pos=[9.5, .55, 12.2], look=[-10, 4.2, -18], fov=55, note='贴地看湿路面倒影'),
 corner=dict(pos=[-20.6, 1.7, -15.4], look=[-46, 12.5, -27], fov=66, note='中心街口仰视杂居楼'),
 street=dict(pos=[13.0, 1.7, 2.0], look=[22, 7, -60], fov=52, note='往北看公园通方向'),
 dogenzaka=dict(pos=[-14, 1.7, -3.2], look=[-90, 9, -8], fov=50, note='往西看道玄坂'),
 rail=dict(pos=[25.5, 1.72, 9.5], look=[70, 6.6, -2], fov=56, note='往东看高架'),
 topdown=dict(pos=[44, 64, 58], look=[-7, 0, -5], fov=46, note='俯瞰'),
 roof=dict(pos=[30, 38, 40], look=[-32, 8, -34], fov=56, note='楼顶高度'),
 viaduct=dict(pos=[49.4, 1.7, 16.2], look=[68, 6.2, -14], fov=62, note='高架桥下'),
 centergai=dict(pos=[-15.4, 1.7, -19.4], look=[-46, 6.5, -52], fov=60, note='中心街里'),
 station=dict(pos=[-15, 1.75, -9], look=[24, 13, 60], fov=60, note='回望车站和远处高楼'))
out = dict(note='由 assets-src/skyline/build_layout.py 生成，别手改', source='PLATEAU 涩谷区 2025', buildings=build, items=items, guardrail=rails,
 rail=dict(a='rail_segment', x=67.5, z0=-112, z1=112, zc=2.1, train=dict(a='train_car', n=5, z=-30, note='停在桥上'), yaw=0), trees=trees, views=views, spawn=dict(p=[9.5, 0.15, 21.5], yaw=2.55))
json.dump(out, open(sys.argv[2], 'w'), ensure_ascii=False, separators=(',', ':')); print(len(items), '件', len(rails), '段护栏')
