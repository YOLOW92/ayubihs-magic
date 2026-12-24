"""把 cache 里的瓦片解成局部坐标（东 x、南 z、上 y，米；原点=路口中心）的要素表 features.pkl。在 sim 上跑：python3 -I parse_plateau.py cache"""
import json, sys, os, math, struct, pickle
import numpy as np, DracoPy, mapbox_vector_tile as mvt
C = sys.argv[1]; LAT, LON = math.radians(35.659482), math.radians(139.700560)
a = 6378137.0; f = 1/298.257222101; e2 = f*(2-f)
def ecef(lat, lon, h): N = a/np.sqrt(1-e2*np.sin(lat)**2); return np.stack([(N+h)*np.cos(lat)*np.cos(lon), (N+h)*np.cos(lat)*np.sin(lon), (N*(1-e2)+h)*np.sin(lat)], -1)
O = ecef(LAT, LON, 0.0); sl, cl, so, co = math.sin(LAT), math.cos(LAT), math.sin(LON), math.cos(LON)
M = np.array([[-so, co, 0], [cl*co, cl*so, sl], [sl*co, sl*so, -cl]])  # 东、上、南
def local(p): return (p-O) @ M.T
idx = json.load(open(C+'/index.json')); feats = {}
def add(kind, props, tri, depth, tag):
    k = (kind, props.get('gml_id') or props.get('gml:id') or str(id(props)), tag if kind in ('tran3', 'frn3', 'brid2') else 0)
    if k in feats and feats[k]['depth'] >= depth: return
    feats[k] = {'kind': kind, 'id': k[1], 'props': props, 'tri': tri.astype(np.float32), 'depth': depth}
def glb(kind, b, props_of, depth):
    n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20+n]); bo = 20+n+8; bin_ = b[bo:]
    rtc = np.array(j.get('extensions', {}).get('CESIUM_RTC', {}).get('center', [0, 0, 0]), float)
    if kind_debug.get(kind) is None: kind_debug[kind] = (list(j.keys()), j.get('extensionsUsed'), str(j.get('nodes'))[:200], str(j.get('materials'))[:300])
    for m in j['meshes']:
        for pr in m['primitives']:
            d = pr.get('extensions', {}).get('KHR_draco_mesh_compression')
            if d:
                bv = j['bufferViews'][d['bufferView']]; s = bv.get('byteOffset', 0); g = DracoPy.decode(bin_[s:s+bv['byteLength']])
                P = np.asarray(g.points, float); F = np.asarray(g.faces); 
                bid = None
                for at in g.attributes:
                    if at['unique_id'] == d['attributes'].get('_BATCHID', d['attributes'].get('_FEATURE_ID_0', -9)): bid = np.asarray(at['data']).reshape(-1)
            else:
                def acc(i):
                    A = j['accessors'][i]; bv = j['bufferViews'][A['bufferView']]; T = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[A['componentType']]; w = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[A['type']]
                    s = bv.get('byteOffset', 0)+A.get('byteOffset', 0); st = bv.get('byteStride') or np.dtype(T).itemsize*w
                    return np.ndarray((A['count'], w), T, bin_, s, (st, np.dtype(T).itemsize)).copy()
                P = acc(pr['attributes']['POSITION']).astype(float); F = acc(pr['indices']).reshape(-1, 3)
                bid = acc(pr['attributes']['_BATCHID']).reshape(-1) if '_BATCHID' in pr['attributes'] else None
            node = next((n for n in j['nodes'] if n.get('mesh') is not None), {}); t = np.array(node.get('translation', [0, 0, 0]), float)
            if 'matrix' in node: mm = np.array(node['matrix']).reshape(4, 4).T; P = P @ mm[:3, :3].T + mm[:3, 3]
            else: P = P + t
            P = np.stack([P[:, 0], -P[:, 2], P[:, 1]], -1) + rtc; P = local(P); T3 = P[F]
            if bid is None: add(kind, props_of(0), T3, depth, 0); continue
            tb = bid[F[:, 0]].astype(int)
            for k in np.unique(tb): add(kind, props_of(k), T3[tb == k], depth, 0)
kind_debug = {}
for kind, L in idx.items():
    if kind.startswith('tran') and kind != 'tran3': continue
    for e in L:
        b = open(f"{C}/dl/{e['file']}", 'rb').read()
        if b[:4] == b'b3dm':
            h = struct.unpack('<6I', b[4:28]); o = 28; ft = json.loads(b[o:o+h[2]] or b'{}'); o += h[2]+h[3]; bt = json.loads(b[o:o+h[4]] or b'{}'); o += h[4]+h[5]
            keys = [k for k, v in bt.items() if isinstance(v, list)]
            glb(kind, b[o:], lambda i: {k: bt[k][i] for k in keys}, e['depth'])
        elif b[:4] == b'glTF': glb(kind, b, lambda i: {}, e['depth'])
for k, v in kind_debug.items(): print(k, v)
out = list(feats.values())
# MVT：路面分区多边形
for kind in ('tran2', 'tran1'):
    for e in idx[kind]:
        b = open(f"{C}/dl/{e['file']}", 'rb').read()
        if not b: continue
        t = 2**e['z']
        for ln, ly in mvt.decode(b).items():
            ex = ly['extent']
            for ft in ly['features']:
                g = ft['geometry']; polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']] if g['type'] == 'Polygon' else []
                R = []
                for poly in polys:
                    q = []
                    for ring in poly:
                        r = np.array(ring, float); X = (e['x']+r[:, 0]/ex)/t; Y = (e['y']+1-r[:, 1]/ex)/t  # mvt 库把 y 翻成向上
                        lon = np.radians(X*360-180); lat = np.arctan(np.sinh(np.pi*(1-2*Y))); q.append(local(ecef(lat, lon, 0.0))[:, [0, 2]])
                    R.append(q)
                out.append({'kind': kind, 'layer': ln, 'props': ft['properties'], 'polys': R})
pickle.dump(out, open(C+'/features.pkl', 'wb'))
from collections import Counter
print(Counter(o['kind'] for o in out))
for kind in ('tran3', 'frn3', 'brid2', 'tran2', 'tran1'):
    L = [o for o in out if o['kind'] == kind]; print(kind, Counter(str({k: v for k, v in o['props'].items() if k in ('feature_type', 'tran:function', 'tran:class', 'function', 'frn:function', 'frn:class', 'brid:function', 'brid:class', 'uro:surfaceMaterial', 'tran:surfaceMaterial')}) for o in L).most_common(30)); print('   键', list(L[0]['props'])[:40] if L else '')
T = [o for o in out if o['kind'] == 'tran3']; A = np.concatenate([o['tri'].reshape(-1, 3) for o in T]); c = A[np.hypot(A[:, 0], A[:, 2]) < 30]; print('路口高程', c[:, 1].min(), np.median(c[:, 1]), c[:, 1].max(), '范围', A.min(0), A.max(0))
