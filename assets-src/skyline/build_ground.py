"""烤地面遮罩和网格。用法（sim）：python3 build_ground.py cache out
 mark.png  4096 RGB：R 白漆有向距离，G 黄漆/导盲砖有向距离，B 修补边缘(车道)/警示砖(人行道)有向距离；±0.4 米映射到 0..255，>127 在内
 field.png 2048 RGB：R 积水（128=水线，每级 0.2 毫米），G 磨损和油污，B 修补色调
 ground.glb.json/bin  网格：位置 + 区号；height.bin 0.25 米网格的地面高度（毫米 int16）"""
import sys, json, math, pickle, numpy as np
sys.path.insert(0, '.'); import plan
from plan import R, polys, geoms
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.spatial import Delaunay
from shapely.geometry import Polygon, Point, LineString, box, MultiPoint
from shapely.ops import unary_union, linemerge
from shapely import contains_xy, prepare
import shapely
Image.MAX_IMAGE_PIXELS = None
OUT = sys.argv[2]; P = plan.build(sys.argv[1]); N = 8192; S = N/(2*R)
def raster(g, n=N):
    im = Image.new('1', (n, n)); d = ImageDraw.Draw(im); s = n/(2*R)
    for p in polys(g) if not isinstance(g, list) else [q for h in g for q in polys(h)]:
        d.polygon([((x+R)*s-.5, (z+R)*s-.5) for x, z in p.exterior.coords], fill=1)
        for h in p.interiors: d.polygon([((x+R)*s-.5, (z+R)*s-.5) for x, z in h.coords], fill=0)
    return np.array(im)
def sdf(shapes, rng=.4):
    """按线段精确求有向距离（栅格化再求距离会让斜边起波纹）"""
    n = N//2; s = n/(2*R); g = unary_union([q for h in shapes for q in polys(h)]).simplify(.002); D = np.full((n, n), 9., np.float32); rg = rng+.12
    for p in polys(g):
        for r in [p.exterior, *p.interiors]:
            c = np.array(r.coords)
            for a, b in zip(c[:-1], c[1:]):
                L = np.linalg.norm(b-a); m = max(1, int(L/6))
                for k in range(m):
                    p0, p1 = a+(b-a)*k/m, a+(b-a)*(k+1)/m; lo = np.floor((np.minimum(p0, p1)-rg+R)*s).astype(int).clip(0, n-1); hi = np.ceil((np.maximum(p0, p1)+rg+R)*s).astype(int).clip(0, n-1)
                    if (hi <= lo).any(): continue
                    x = (np.arange(lo[0], hi[0]+1)+.5)/s-R; z = (np.arange(lo[1], hi[1]+1)+.5)/s-R; X, Zz = np.meshgrid(x, z); d = p1-p0; t = np.clip(((X-p0[0])*d[0]+(Zz-p0[1])*d[1])/max(d@d, 1e-9), 0, 1); q = np.hypot(X-p0[0]-d[0]*t, Zz-p0[1]-d[1]*t); w = D[lo[1]:hi[1]+1, lo[0]:hi[0]+1]; np.minimum(w, q, out=w)
    m = raster(g, n).copy(); jj, ii = np.nonzero(D < .1); prepare(g); m[jj, ii] = contains_xy(g, (ii+.5)/s-R, (jj+.5)/s-R); return np.clip(127.5+np.where(m, D, -D)/rng*127.5, 0, 255).round().astype(np.uint8)
from concurrent.futures import ProcessPoolExecutor
def job(k):
    if k == 0: return sdf([P['white']])
    if k == 1: return sdf([P['yellow'], P['tact_warn'], P['tact_bar']])
    if k == 2: return sdf([g for g, _ in P['patch']]+[P['tact_warn']])
if __name__ == '__main__':
    with ProcessPoolExecutor(3) as ex: ch = list(ex.map(job, range(3)))
    Image.fromarray(np.stack(ch, -1)).save(OUT+'/mark.png', optimize=True)
    # —— 场：到路沿的距离 → 横坡；低频起伏、车辙 → 积水
    n = 2048; s = n/(2*R); road = raster(P['road'], n); dk = nd.distance_transform_edt(road)/s; dw = nd.distance_transform_edt(~road)/s
    rng = np.random.default_rng(5)
    def noise(sig, seed): g = nd.gaussian_filter(np.random.default_rng(seed).standard_normal((n, n)).astype(np.float32), sig*s, mode='wrap'); return g/g.std()
    h = np.where(road, 34*(1-np.exp(-dk/2.6)), 0).astype(np.float32)          # 毫米：路沿处低 34
    h += np.where(road, noise(3.2, 1)*5+noise(1.1, 2)*2.6+noise(.35, 3)*1.0, noise(2.4, 4)*2.2+noise(.6, 6)*1.3)
    wear = np.zeros((n, n), np.float32); tone = np.full((n, n), 128, np.float32)
    # 车辙：沿各车道中心两条轮迹
    lanes = [[(-119, -4), (-66, -12.4), (-38, -10.3), (0, -7), (40, .6), (62, .8), (119, -3)], [(-119, -1), (-66, -8.3), (-38, -6.4), (0, -2), (40, 4.4), (119, 2.5)], [(119, 6.5), (62, 8.5), (38, 8), (0, 2), (-40, -2.6), (-119, 4.6)], [(119, 10), (62, 12.2), (38, 11.5), (-4, 5.4), (-42, .8), (-64, -.6), (-119, 8)],
             [(33, -104), (25.2, -66), (20.6, -45), (17.6, -28), (8, 6), (-6, 30), (-12, 62)], [(35, -104), (29, -66), (24.4, -45), (21, -27)], [(-23, 62), (-21, 45), (-16, 27), (2, -8), (10, -32), (17.5, -66), (26, -104)], [(-19, 62), (-16, 45), (-11.5, 28), (6, -8), (13.6, -32), (21.8, -66), (30, -104)]]
    im = Image.new('L', (n, n)); d = ImageDraw.Draw(im); q = lambda a: [((x+R)*s, (z+R)*s) for x, z in a]
    trk = np.zeros((n, n), np.float32); oil = np.zeros((n, n), np.float32)
    for L in lanes:
        l = LineString(L)
        for off in (-.8, .8):
            im = Image.new('L', (n, n)); ImageDraw.Draw(im).line(q(l.offset_curve(off).coords), fill=255, width=max(1, int(.42*s))); trk += np.array(im)/255.
        im = Image.new('L', (n, n)); ImageDraw.Draw(im).line(q(L), fill=255, width=int(.5*s)); oil += np.array(im)/255.
    trk = np.clip(nd.gaussian_filter(trk, .2*s), 0, 1.4); oil = np.clip(nd.gaussian_filter(oil, .28*s), 0, 1)*np.clip(.5+noise(2.5, 9)*.4, 0, 1)
    h -= trk*(3.2+noise(4, 8)*1.6)*road
    for g, t in P['patch']:
        m = raster(g, n); tone[m] = 128+t*62; h[m] += (-3.5 if t < 0 else 2.0)
    # 井盖四周下沉
    # 水位：局部平均高度减去量，雨刚停，低处积着
    lvl = nd.gaussian_filter(h, 2.6*s)-np.where(road, 4.3, 5.7)-noise(9, 12)*1.6
    w = lvl-h
    w -= np.where(raster(P['cross_all'].buffer(1.5).intersection(P['walk']), n), 6, 0)
    w = nd.gaussian_filter(w, .6)
    wear = np.clip(128+(trk*46+noise(.9, 13)*9+noise(5, 14)*10)*road-(oil*72*road)-np.where(~road, np.clip(noise(1.2, 15), 0, 3)*18, 0), 0, 255)
    # 墙脚：贴墙半米内发黑积灰，积水也爱留在这儿
    foot = raster(pickle.load(open(OUT+'/foot.pkl', 'rb')), n); df = nd.distance_transform_edt(~foot)/s; edge = np.exp(-df/.35)*(~road); wear -= edge*(70+noise(.5, 21)*22); w += np.exp(-df/.5)*(~road)*(.2+noise(1.4, 22)*1.7)
    # 刹车痕：停止线前后、路口转弯
    sk = np.zeros((n, n), np.float32); r2 = np.random.default_rng(31)
    for x0, z0, x1, z1 in [(-50, -10.8, -39, -10.2), (-46, -6.6, -36, -6.2), (52, 8.2, 38, 8.0), (25, -40, 21.4, -27), (-19, 38, -15.8, 27), (-14, 0, 3, 8), (4, -14, -6, 4), (18, 5, 6, -2), (-60, -2, -47, -1.6)]:
        for off in (-.75, .75):
            q0, q1 = np.array([x0, z0], float), np.array([x1, z1], float); u = (q1-q0)/np.linalg.norm(q1-q0); nn = np.array([-u[1], u[0]])*off; mid = (q0+q1)/2+nn+np.array([-u[1], u[0]])*r2.uniform(-.7, .7); T = np.linspace(0, 1, 24)[:, None]; L_ = (1-T)**2*(q0+nn)+2*T*(1-T)*mid+T*T*(q1+nn); im = Image.new('L', (n, n)); ImageDraw.Draw(im).line(q([tuple(v) for v in L_]), fill=255, width=2); sk = np.maximum(sk, nd.gaussian_filter(np.array(im)/255., .5)*r2.uniform(.5, 1.))
    wear -= np.clip(sk*1.6, 0, 1)*95*np.clip(.6+noise(.8, 33)*.5, 0, 1)*road; wear = np.clip(wear, 0, 255)
    Image.fromarray(np.stack([np.clip(128+w*5, 0, 255), wear, np.clip(tone+noise(6, 16)*6, 0, 255)], -1).astype(np.uint8)).save(OUT+'/field.png', optimize=True)
    print('积水面积占比 车道 %.3f 人行道 %.3f' % ((w > 0)[road].mean(), (w > 0)[~road].mean()))
    # —— 网格
    road_g = P['road']; walk_g = P['walk']; ramps = P['cross_all'].buffer(.9).union(P['cross_all'].buffer(.9)); prepare(road_g)
    yroad = lambda dist: -.034*np.exp(-dist/2.6)
    V, I, Zn = [], [], []
    def addmesh(p, tri, z):
        o = sum(len(v) for v in V); V.append(np.asarray(p, np.float32)); I.append(np.asarray(tri, np.uint32)+o); Zn.append(np.broadcast_to(np.asarray(z, np.float32), (len(p),)).copy())
    def dens(ring, step):
        l = LineString(ring); k = [0.]
        cs = np.array(ring.coords); seg = np.linalg.norm(np.diff(cs, axis=0), axis=1); out = []
        for a, b, L in zip(cs[:-1], cs[1:], seg): m = max(1, int(math.ceil(L/step))); out += [a+(b-a)*i/m for i in range(m)]
        return np.array(out)
    def fill(g, step_edge, inner, grid, yf, z):
        for p in polys(g):
            if p.area < .3: continue
            pts = [dens(r, step_edge) for r in [p.exterior, *p.interiors]]
            for off, st in inner:
                for q_ in polys(p.buffer(-off, join_style=2)): pts += [dens(r, st) for r in [q_.exterior, *q_.interiors]]
            b = p.bounds; gx, gz = np.meshgrid(np.arange(b[0]+grid/2, b[2], grid), np.arange(b[1]+grid/2, b[3], grid)); gp = np.stack([gx.ravel(), gz.ravel()], -1)
            c = p.buffer(-(inner[-1][0]+grid*.5) if inner else -grid*.4); pts.append(gp[contains_xy(c, gp[:, 0], gp[:, 1])] if not c.is_empty else gp[:0])
            A = np.unique(np.round(np.concatenate(pts), 4), axis=0); t = Delaunay(A).simplices; cen = A[t].mean(1)
            v1 = A[t[:, 1]]-A[t[:, 0]]; v2 = A[t[:, 2]]-A[t[:, 0]]; cr = v1[:, 0]*v2[:, 1]-v1[:, 1]*v2[:, 0]
            ok = contains_xy(p, cen[:, 0], cen[:, 1]) & (np.abs(cr) > 1e-4); t = t[ok]; cr = cr[ok]; t = np.where((cr > 0)[:, None], t[:, ::-1], t)  # 朝上
            y = yf(A); addmesh(np.stack([A[:, 0], y, A[:, 1]], -1), t, z)
    rb = road_g.boundary
    def y_r(A): return yroad(shapely.distance(shapely.points(A), rb))
    KW = .16
    def drop(A):  # 1=正常路沿高，0=放坡处
        dd = shapely.distance(shapely.points(A), P['cross_all']); return np.clip((dd-1.0)/1.1, 0, 1)
    def y_w(A):
        d_ = shapely.distance(shapely.points(A), road_g); k = drop(A); r = np.clip((d_-KW)/1.5, 0, 1); return .15*np.maximum(k, .1+.9*r)
    fill(road_g, 1.2, [(.9, 1.6), (2.4, 3), (5, 5)], 7, y_r, 0)
    inner_walk = walk_g.difference(rb.buffer(KW, cap_style=2, join_style=2))
    fill(inner_walk, .8, [(1.5, 1.5)], 9, y_w, 2)
    # 路沿石：沿车道边界扫一个倒角截面
    for p in polys(road_g):
        for r in [p.exterior, *p.interiors]:
            A = dens(r, .5); A2 = np.roll(A, -1, 0); on = (np.abs(A).max(1) < R-.02) | (np.abs(A2).max(1) < R-.02)
            ccw = LineString(r).is_ring and Polygon(r).exterior.is_ccw; outward = 1 if (r is p.exterior) == bool(shapely.is_ccw(r)) else -1
            T = np.roll(A, -1, 0)-np.roll(A, 1, 0); T /= np.linalg.norm(T, axis=1)[:, None]+1e-9; Nn = np.stack([T[:, 1], -T[:, 0]], -1)
            if road_g.contains(Point(A[3]+Nn[3]*.2)): Nn = -Nn   # 指向人行道
            k = drop(A); top = .15*np.maximum(k, .1)
            prof = [(0., yroad(0.)*np.ones(len(A)), 1.), (.012, top-.03, 1.), (.045, top, 1.), (KW+.02, top+.001, 1.)]
            rows = [np.stack([A[:, 0]+Nn[:, 0]*o, y, A[:, 1]+Nn[:, 1]*o], -1) for o, y, _ in prof]; m = len(A); tri = []
            for j in range(len(rows)-1):
                a = np.arange(m)[on]; b = (a+1) % m; q0, q1, q2, q3 = a+j*m, b+j*m, b+(j+1)*m, a+(j+1)*m; tri += [np.stack([q0, q1, q2], -1), np.stack([q0, q2, q3], -1)]
            Vv = np.concatenate(rows); tri = np.concatenate(tri)
            # 统一朝上/朝路
            fn = np.cross(Vv[tri[:, 1]]-Vv[tri[:, 0]], Vv[tri[:, 2]]-Vv[tri[:, 0]]); nn = np.concatenate([Nn]*len(rows))[tri[:, 0]]
            flip = fn[:, 1]*1.0 - (fn[:, 0]*nn[:, 0]+fn[:, 2]*nn[:, 1]) < 0; tri[flip] = tri[flip][:, ::-1]; addmesh(Vv, tri, 1)
    V = np.concatenate(V); I = np.concatenate(I); Zn = np.concatenate(Zn)
    # 平滑法线按几何重算（同区内）
    fn = np.cross(V[I[:, 1]]-V[I[:, 0]], V[I[:, 2]]-V[I[:, 0]]); Nm = np.zeros_like(V); [np.add.at(Nm, I[:, c], fn) for c in range(3)]; Nm /= np.linalg.norm(Nm, axis=1)[:, None]+1e-12
    # 量化：xz 5 毫米 → float32 足够简单，直接写
    blob = V.astype('<f4').tobytes()+np.clip(np.round(np.c_[Nm, Zn/2]*127), -127, 127).astype('i1').tobytes()+I.astype('<u4').tobytes(); open(OUT+'/ground.bin', 'wb').write(blob)
    # 高度场给物理和角色用：每格 0.25 米，毫米
    m = int(2*R*4); gx, gz = np.meshgrid((np.arange(m)+.5)/4-R, (np.arange(m)+.5)/4-R); A = np.stack([gx.ravel(), gz.ravel()], -1); inr = contains_xy(road_g, A[:, 0], A[:, 1])
    y = np.where(inr, 0, 0.).astype(float); y[inr] = y_r(A[inr]); y[~inr] = y_w(A[~inr]); (np.round(y*1000)).astype('<i2').reshape(m, m).tofile(OUT+'/height.bin')
    json.dump({'verts': len(V), 'tris': len(I), 'R': R, 'mark': .4, 'heightStep': .25, 'heightN': m}, open(OUT+'/ground.json', 'w'))
    import pickle; pickle.dump({k: v for k, v in P.items() if k != 'F'}, open(OUT+'/plan.pkl', 'wb')); print('网格', len(V), len(I))
