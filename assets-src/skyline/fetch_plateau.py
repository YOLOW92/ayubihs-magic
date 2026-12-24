"""取 PLATEAU 涩谷区 2025 版 3D Tiles 里路口周边的瓦片（只取半径内的），存到 cache。在 sim 上跑：python3 -I fetch_plateau.py <cache目录>"""
import json, sys, os, math, urllib.request, urllib.parse, concurrent.futures as cf, hashlib
OUT = sys.argv[1]; LAT, LON = 35.659482, 139.700560
B = 'https://assets.cms.plateau.reearth.io/assets/'
SETS = {  # 名: (地址, 半径米)
 'bldg2': (B+'4c/92c509-8082-47cb-9c0c-cab712d49dbd/13113_shibuya-ku_pref_2025_citygml_1_op_bldg_3dtiles_13113_shibuya-ku_lod2_no_texture/tileset.json', 900),
 'bldg1': (B+'cf/26763c-faae-41b3-b110-2a4dd602f250/13113_shibuya-ku_pref_2025_citygml_1_op_bldg_3dtiles_13113_shibuya-ku_lod1/tileset.json', 1500),
 'tran3': (B+'ba/3b3ca7-270b-4fd9-b355-27b1ea7d7df5/13113_shibuya-ku_pref_2025_citygml_1_op_tran_3dtiles_lod3/tileset.json', 220),
 'frn3': (B+'ec/00bf52-fdbf-4c0c-8ed8-3a9e1f5ea146/13113_shibuya-ku_pref_2025_citygml_1_op_frn_3dtiles_lod3/tileset.json', 180),
 'brid2': (B+'37/acee1e-84d2-457d-a6a6-486d52cdb1a1/13113_shibuya-ku_pref_2025_citygml_1_op_brid_3dtiles_lod2/tileset.json', 500),
}
MVT = {'tran2': B+'5d/acf25e-5ef2-454c-8b44-aaab5faeb3f9/13113_shibuya-ku_pref_2025_citygml_1_op_tran_mvt_lod2/{z}/{x}/{y}.mvt',
       'tran1': B+'a9/127c8d-6901-4ddb-9ee0-29866ac80669/13113_shibuya-ku_pref_2025_citygml_1_op_tran_mvt_lod1/{z}/{x}/{y}.mvt'}
def get(u):
    p = os.path.join(OUT, 'dl', hashlib.sha1(u.encode()).hexdigest() + os.path.splitext(u)[1]); 
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        for k in range(4):
            try: d = urllib.request.urlopen(u, timeout=60).read(); break
            except Exception as e:
                if getattr(e, 'code', 0) in (403, 404): d = b''; break
                if k == 3: raise
        open(p, 'wb').write(d)
    return p
R = 6378137.0; mlat = math.radians(LAT); kx = R*math.cos(mlat)*0.99777; ky = R*0.99665*1.0012  # 近似米/弧度，仅作筛选
def near(bv, r):
    if 'region' in bv:
        w, s, e, n = bv['region'][:4]; lo, la = math.radians(LON), math.radians(LAT)
        dx = max(w-lo, 0, lo-e)*kx; dy = max(s-la, 0, la-n)*ky; return math.hypot(dx, dy) < r
    return True
index = {}
def walk(name, url, r):
    out = []
    def rec(t, base, depth):
        if not near(t['boundingVolume'], r): return
        c = t.get('content'); kids = t.get('children', [])
        if c:
            u = urllib.parse.urljoin(base, c.get('uri') or c.get('url'))
            if u.endswith('.json'): rec(json.load(open(get(u)))['root'], u, depth+1)
            elif not kids or t.get('refine', '').upper() == 'ADD' or t.get('geometricError', 0) == 0 or True: out.append((u, depth, len(kids), t.get('geometricError')))
        for k in kids: rec(k, base, depth+1)
    rec(json.load(open(get(url)))['root'], url, 0); return out
for n, (u, r) in SETS.items():
    L = walk(n, u, r); 
    with cf.ThreadPoolExecutor(12) as ex: ps = list(ex.map(lambda x: get(x[0]), L))
    index[n] = [{'url': a[0], 'file': os.path.basename(p), 'depth': a[1], 'kids': a[2], 'err': a[3], 'size': os.path.getsize(p)} for a, p in zip(L, ps)]
    print(n, len(L), sum(x['size'] for x in index[n])//1024, 'KB', [(x['depth'], x['kids'], x['err'], x['size']) for x in index[n]][:8])
for n, u in MVT.items():
    z = 16; t = 2**z; x = (LON+180)/360*t; y = (1-math.asinh(math.tan(mlat))/math.pi)/2*t
    L = [(z, int(x)+i, int(y)+j) for i in (-1, 0, 1) for j in (-1, 0, 1)]
    index[n] = []
    for z_, x_, y_ in L:
        p = get(u.format(z=z_, x=x_, y=y_)); index[n].append({'z': z_, 'x': x_, 'y': y_, 'file': os.path.basename(p), 'size': os.path.getsize(p)})
    print(n, [(e['x'], e['y'], e['size']) for e in index[n]])
json.dump(index, open(os.path.join(OUT, 'index.json'), 'w'), indent=1)
