"""垃圾袋：真的拿布料模拟出来。一只大袋子罩住一堆杂物，袋口收拢扎紧、松手落定，褶皱、压平的底、扎口散开的边都是算出来的；
再撕一道口子、抽掉大半杂物，让它瘪下去，就是破袋。写出 bags.npz，由 assets-src/buildings/street.py 的 trash() 读。
在 sim 上跑：NICE=10 tools/gpu.sh blender city-bag assets-src/skyline/bag_sim.py（单只约一两分钟，机器忙时更久）"""
import bpy, bmesh, math, os, sys, numpy as np
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree
OUT = os.environ['OUT']; os.makedirs(OUT, exist_ok=True); only = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
S = bpy.context.scene; S.gravity = (0, 0, -9.81); S.render.fps = 30
def clear():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
def link(name, V, F): m = bpy.data.meshes.new(name); m.from_pydata([tuple(v) for v in V], [], F); m.update(); o = bpy.data.objects.new(name, m); S.collection.objects.link(o); return o
def collide(o, out=.004, fr=8.):
    o.modifiers.new('c', 'COLLISION'); c = o.collision; c.thickness_outer = out; c.thickness_inner = .02; c.cloth_friction = fr; c.damping = .4
def junk(r, rx, ry, rz, n, squash=1.):
    """袋里的东西：盒子、瓶子、团成球的纸，塞在一个扁椭球里，融成一块当碰撞体"""
    bm = bmesh.new()
    for i in range(n):
        for _ in range(30):
            p = r.uniform(-1, 1, 3)
            if p@p < 1: break
        p = np.array([p[0]*rx*.72, p[1]*ry*.72, (p[2]*.70+.86)*rz*squash]); M = Matrix.Translation(p)@Euler(r.uniform(0, 6.28, 3)).to_matrix().to_4x4(); k = r.random()
        if k < .45: q = r.uniform(.05, .13, 3); bmesh.ops.create_cube(bm, size=1, matrix=M@Matrix.Diagonal((*(q*2*.8), 1)))
        elif k < .7: bmesh.ops.create_cone(bm, cap_ends=True, segments=14, radius1=.036, radius2=.036, depth=.21, matrix=M)
        else: bmesh.ops.create_icosphere(bm, subdivisions=2, radius=float(r.uniform(.05, .10)), matrix=M)
    lo = min(v.co.z for v in bm.verts)
    for v in bm.verts: v.co.z = max(.012, v.co.z-max(0, lo-.012))
    m = bpy.data.meshes.new('junk'); bm.to_mesh(m); bm.free(); o = bpy.data.objects.new('junk', m); S.collection.objects.link(o)
    q = o.modifiers.new('r', 'REMESH'); q.mode = 'VOXEL'; q.voxel_size = .012; s = o.modifiers.new('s', 'SMOOTH'); s.iterations = 3; s.factor = .5
    e = bpy.context.evaluated_depsgraph_get(); m2 = bpy.data.meshes.new_from_object(o.evaluated_get(e)); o.modifiers.clear(); o.data = m2; return o
def cloth(o, pin, skip, bend=.06, press=0., q=9, ten=30.):
    c = o.modifiers.new('cloth', 'CLOTH'); s = c.settings; s.quality = q; s.mass = .09; s.air_damping = 1.5; s.tension_stiffness = ten; s.compression_stiffness = ten; s.shear_stiffness = 12; s.bending_stiffness = bend; s.tension_damping = 6; s.compression_damping = 6; s.shear_damping = 4; s.bending_damping = .4
    if pin: s.vertex_group_mass = 'pin'; s.pin_stiffness = 1.
    if press: s.use_pressure = True; s.uniform_pressure_force = press
    k = c.collision_settings; k.collision_quality = 4; k.distance_min = .0035; k.use_self_collision = True; k.self_distance_min = .0028; k.self_friction = 6
    if skip: k.vertex_group_self_collisions = 'skip'
    c.point_cache.frame_start = 1; c.point_cache.frame_end = 400; return c
def run(o, n):
    for f in range(1, n+1): S.frame_set(f)
    e = bpy.context.evaluated_depsgraph_get(); m = bpy.data.meshes.new_from_object(o.evaluated_get(e)); V = np.array([v.co[:] for v in m.vertices]); F = [tuple(p.vertices) for p in m.polygons]; return V, F
def pack(name, V, F, tgt, jk, res):
    """减面，法线和贴着里面东西的程度从细网格上取"""
    hi = link('hi', V, F); hi.data.polygons.foreach_set('use_smooth', [True]*len(hi.data.polygons)); hi.data.update(); HN = np.array([v.normal[:] for v in hi.data.vertices]); tr = sum(len(f)-2 for f in F); d = hi.modifiers.new('d', 'DECIMATE'); d.ratio = min(1, tgt/tr); d.use_collapse_triangulate = True
    e = bpy.context.evaluated_depsgraph_get(); m = bpy.data.meshes.new_from_object(hi.evaluated_get(e)); v = np.array([q.co[:] for q in m.vertices]); f = np.array([q.vertices[:] for q in m.polygons if len(q.vertices) == 3]); from mathutils.kdtree import KDTree
    t = KDTree(len(V)); [t.insert(p, i) for i, p in enumerate(V)]; t.balance(); N = []
    for p in v: L = t.find_n(p, 5); n = sum((HN[i]/(1e-3+dd) for _, i, dd in L), np.zeros(3)); N.append(n/(np.linalg.norm(n)+1e-9))
    dg = bpy.context.evaluated_depsgraph_get(); b = BVHTree.FromObject(jk, dg); C = np.array([min((b.find_nearest(Vector(p))[3] or 9), .2) for p in v]); C = np.clip(1-(C-.004)/.035, 0, 1); Y = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1); res[name+'_v'] = Y(v).astype(np.float32); res[name+'_n'] = Y(np.array(N)).astype(np.float32); res[name+'_f'] = f.astype(np.int32); res[name+'_c'] = C.astype(np.float32); print('网格', name, len(v), len(f), v.min(0).round(3), v.max(0).round(3), flush=True); bpy.data.objects.remove(hi, do_unlink=True)
def bag(name, seed, rx, ry, rz, n, RX=128):
    clear(); r = np.random.default_rng(seed); res = {}; jk = junk(r, rx, ry, rz, n); collide(jk); top = max(v.co.z for v in jk.data.vertices); fl = link('floor', [(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)], [(0, 1, 2, 3)]); collide(fl, .003, 14.)
    R = max(rx, ry)*1.12+.02; prof = [(R*k/13, .006) for k in range(1, 14)]; hn = top+.20; nw = int(hn/.0135); prof += [(R, .006+hn*k/nw) for k in range(1, nw+1)]; neck = len(prof)-1; prof += [(R, .006+hn+.0135*k) for k in range(1, 13)]
    V = [(0, 0, .006)]; J = r.normal(size=(len(prof), RX))*.0012
    for i, (a, z) in enumerate(prof):
        for j in range(RX): t = 2*math.pi*(j+.5*(i % 2))/RX; q = a+J[i, j]; V.append((q*math.cos(t)*rx/max(rx, ry), q*math.sin(t)*ry/max(rx, ry), z))
    F = [(0, 1+j, 1+(j+1) % RX) for j in range(RX)]; I = lambda i, j: 1+i*RX+j % RX
    for i in range(len(prof)-1):
        for j in range(RX): F.append((I(i, j), I(i, j+1), I(i+1, j+1), I(i+1, j)) if 0 else (I(i, j), I(i+1, j), I(i+1, j+1), I(i, j+1))[::-1])
    o = link('bag', V, F); o.data.polygons.foreach_set('use_smooth', [True]*len(o.data.polygons)); g = o.vertex_groups.new(name='pin'); g.add([I(neck, j) for j in range(RX)], 1., 'REPLACE'); g = o.vertex_groups.new(name='skip'); g.add([I(i, j) for i in range(neck-9, neck+7) for j in range(RX)], 1., 'REPLACE')
    o.shape_key_add(name='b'); kx, ky = r.uniform(-.05, .05, 2); keys = []
    for nm, rad, zz in (('k1', .35, top+.17), ('k2', .055, top+.085)):   # 先往里收，再拧紧往下压
        k = o.shape_key_add(name=nm)
        for j in range(RX): t = 2*math.pi*(j+.5*(neck % 2))/RX+(.5 if nm == 'k2' else 0); q = R*rad*(1+(.28*math.sin(j*2.4) if nm == 'k2' else .0)); k.data[I(neck, j)].co = (q*math.cos(t)+kx, q*math.sin(t)+ky, zz)
        keys.append(k)
    a, b = keys
    for k, seq in ((a, ((1, 0), (26, 1), (52, 0))), (b, ((26, 0), (52, 1)))):
        for f, v in seq: k.value = v; k.keyframe_insert('value', frame=f)
    cloth(o, True, True, press=.0); V1, F1 = run(o, 105); np.savez(f'{OUT}/{name}_hi.npz', V=V1, F=np.array([f if len(f) == 4 else (*f, f[-1]) for f in F1])); pack(name, V1, F1, 2300, jk, res); pack(name+'_l', V1, F1, 260, jk, res)
    # —— 破袋：侧面撕开一道弯口子，里面只剩一点东西，塌下去
    bpy.data.objects.remove(o, do_unlink=True); bpy.data.objects.remove(jk, do_unlink=True); jk = junk(r, rx*.8, ry*.7, rz*.42, 5, .7); collide(jk); C = np.array([V1[list(f)].mean(0) for f in F1]); a0 = r.uniform(0, 6.28); top1 = V1[:, 2].max(); an = np.arctan2(C[:, 1], C[:, 0]); u = (an-a0+math.pi) % (2*math.pi)-math.pi; h = C[:, 2]/top1; cut = (np.abs(u*.27-.05*np.sin(h*9)-.03*np.sin(h*31)) < .035+.03*np.sin(h*17)) & (h > .10) & (h < .72); cut |= (np.abs(h-.42-.05*np.sin(u*11)) < .035) & (u > -.1) & (u < .95)
    F2 = [f for f, c in zip(F1, cut) if not c]; o = link('torn', V1+r.normal(size=V1.shape)*.0008, F2); o.data.polygons.foreach_set('use_smooth', [True]*len(o.data.polygons)); g = o.vertex_groups.new(name='skip'); g.add([I(i, j) for i in range(neck-9, neck+7) for j in range(RX)], 1., 'REPLACE'); cloth(o, False, True, bend=.03, q=7, ten=22.); V2, F3 = run(o, 70); pack(name+'_t', V2, F3, 1000, jk, res); np.savez(f'{OUT}/{name}.npz', **res); print('做完', name, flush=True)
SPEC = dict(bag_a=(3, .27, .245, .21, 15), bag_b=(8, .285, .235, .165, 13), bag_c=(13, .245, .25, .215, 14))
for k, a in SPEC.items():
    if not only or k in only: bag(k, *a)
