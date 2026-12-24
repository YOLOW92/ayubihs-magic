"""路面分区（shapely 多边形，局部坐标，已平移到路口中心）。被 build_*.py 引用"""
import pickle, numpy as np
from shapely.geometry import Polygon, MultiPolygon, box, LineString, Point
from shapely.ops import unary_union
from shapely import set_precision
SHIFT = np.array([-6.0, -2.0])   # 路口几何中心相对 (35.659482, 139.700560) 的偏移
GROUND = 52.0                    # 路口椭球高
def feats(c): 
    F = pickle.load(open(c+'/features.pkl', 'rb'))
    for o in F:
        if 'tri' in o: o['tri'] = o['tri'] - np.array([SHIFT[0], GROUND, SHIFT[1]], np.float32)
    return F
def zones(F, R=170):
    Z = {'road': [], 'walk': [], 'island': []}; clip = box(-R, -R, R, R)
    M = {'車道部': 'road', '車道交差部': 'road', '歩道部': 'walk', '島': 'island'}
    for o in F:
        if o['kind'] != 'tran3': continue
        z = M.get(o['props'].get('tran:function'))
        T = o['tri'][:, :, [0, 2]].astype(float)
        if z is None or T[..., 0].min() > R or T[..., 0].max() < -R or T[..., 1].min() > R or T[..., 1].max() < -R: continue
        a = np.abs((T[:, 1, 0]-T[:, 0, 0])*(T[:, 2, 1]-T[:, 0, 1])-(T[:, 1, 1]-T[:, 0, 1])*(T[:, 2, 0]-T[:, 0, 0]))
        Z[z].append(unary_union([Polygon(t).buffer(.01, join_style=2) for t in T[a > 1e-4]]))
    return {k: unary_union(v).buffer(.03, join_style=2).buffer(-.04, join_style=2).simplify(.04).intersection(clip) for k, v in Z.items()}
