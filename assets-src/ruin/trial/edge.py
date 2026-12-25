"""楼板断口对比试验（docs/FX.md 第 8 节的数据来源，不进正式流水线）。
左：现在 zakkyo_a.glb 里的 slab_c0 原样。右：同一块板的轮廓，断边重做：断面细分加骨料起伏、上下保护层剥落一圈、两层钢筋网弯着伸出来、断口挂着几块没掉的渣。
tools/gpu.sh blender fx-ruin assets-src/ruin/trial/edge.py"""
import bpy, bmesh, math, os, random
from mathutils import Vector, noise, Matrix
OUT = os.environ.get('OUT', '/tmp'); random.seed(4); bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
ROOT = os.getcwd(); bpy.ops.import_scene.gltf(filepath=ROOT+'/public/assets/city/zakkyo_a.glb')
src = {o.name.split('.')[0]: o for o in bpy.data.objects if o.type == 'MESH'}
def mat(name, col, bump, scale, rough=.9, metal=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree; b = n.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    t = n.nodes.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = 8; r = n.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].color = (*[c*.55 for c in col], 1); r.color_ramp.elements[1].color = (*[c*1.3 for c in col], 1); r.color_ramp.elements[0].position = .35; r.color_ramp.elements[1].position = .68
    v = n.nodes.new('ShaderNodeTexVoronoi'); v.inputs['Scale'].default_value = scale*1.6; mx = n.nodes.new('ShaderNodeMath'); mx.operation = 'SUBTRACT'; u = n.nodes.new('ShaderNodeBump'); u.inputs['Strength'].default_value = bump; u.inputs['Distance'].default_value = .012; g = n.nodes.new('ShaderNodeNewGeometry')
    for x in (t, v): n.links.new(g.outputs['Position'], x.inputs['Vector'])
    n.links.new(t.outputs['Fac'], r.inputs['Fac']); n.links.new(r.outputs['Color'], b.inputs['Base Color']); n.links.new(t.outputs['Fac'], mx.inputs[0]); n.links.new(v.outputs['Distance'], mx.inputs[1]); n.links.new(mx.outputs[0], u.inputs['Height']); n.links.new(u.outputs['Normal'], b.inputs['Normal']); return m
CLEAN, ROUGH, STEEL, DUSTY = mat('face', (.36, .355, .34), .10, 9), mat('broken', (.40, .375, .34), .9, 26), mat('rebar', (.16, .075, .04), .5, 60, .75, .5), mat('dust', (.42, .40, .37), .5, 40)
# ---- 甲：现在的 ----
A = src['slab_c0'].copy(); A.data = A.data.copy(); lay = A.data.uv_layers[1].data if len(A.data.uv_layers) > 1 else None; A.data.materials.clear(); [A.data.materials.append(m) for m in (CLEAN, ROUGH, STEEL)]
for p in A.data.polygons: l = round(lay[p.loop_start].uv[0]) if lay else 0; p.material_index = 2 if l == 12 else 1 if l == 2 else 0
nA = sum(len(p.vertices)-2 for p in A.data.polygons)
P = [v.co.copy() for v in A.data.vertices]; ax = min(range(3), key=lambda k: max(p[k] for p in P)-min(p[k] for p in P)); print('薄的那一轴', ax, 'tris', nA, [round(max(p[k] for p in P)-min(p[k] for p in P), 2) for k in range(3)])
# ---- 乙：同一轮廓重做 ----
oth = [k for k in range(3) if k != ax]; import mathutils.geometry as G
Q = [(p[oth[0]], p[oth[1]]) for p, in zip(P)]; body = [q for q, v in zip(Q, A.data.vertices)]
flat = [q for p in A.data.polygons if p.material_index == 0 for q in [Q[i] for i in p.vertices]]; hull = [flat[i] for i in G.convex_hull_2d(flat)]; H = .08
per = []; 
for i, a in enumerate(hull):
    b = hull[(i+1) % len(hull)]; a, b = Vector(a), Vector(b); n = max(1, round((b-a).length/.085)); per += [a.lerp(b, k/n) for k in range(n)]
# 有棱角的起伏：最近石子的编号决定退进多少，断口是一阶一阶崩开的，不是揉圆的
def crag(v, s, k):
    d, pt = noise.voronoi(Vector((v.x*s, v.y*s, k*1.7))); return noise.cell(pt[0]*3.1+Vector((.5, .5, .5)))*2-1
per = [p+Vector((random.random()-.5, random.random()-.5))*.05 for p in per]; c = sum(per, Vector((0, 0)))/len(per); N = len(per); f = lambda v, s, k: noise.noise(Vector((v.x*s, v.y*s, k*3.7)))
def ring(y, amp, inset, k):
    r = []
    for i, p in enumerate(per):
        d = (per[(i+1) % N]-per[i-1]); nrm = Vector((d.y, -d.x)); nrm.normalize(); nrm = nrm if nrm.dot(p-c) > 0 else -nrm; big = crag(p, 2.6, 1)*.055+crag(p, 7.5, 2)*.028; r.append(p+nrm*(big-inset*(max(0., f(p, 3.1, 5)+.42))*1.4+amp*crag(p, 13, k)-.02))
    return [(q, y) for q in r]
# 从上到下：上表面边、剥落台阶、断面四圈、剥落台阶、下表面边
rows = [ring(H, .0, .12, 0), ring(H-.024, .012, .10, 1), ring(H-.028, .02, .0, 2), ring(.01, .045, 0, 3), ring(-H+.028, .03, .0, 4), ring(-H+.022, .012, .13, 5), ring(-H, .0, .16, 6)]; M = len(rows)-1
bm = bmesh.new(); v3 = lambda q, y: Vector([{oth[0]: q.x, oth[1]: q.y, ax: y}[k] for k in range(3)]); V = [[bm.verts.new(v3(q, y+.010*f(q, 17, j+9)*(0 < j < M))) for q, y in r] for j, r in enumerate(rows)]
for j in range(M):
    for i in range(N): a, b, d, e = V[j][i], V[j][(i+1) % N], V[j+1][(i+1) % N], V[j+1][i]; fs = [bm.faces.new((a, b, d)), bm.faces.new((a, d, e))]; [setattr(x, 'material_index', 1) for x in fs]
for r in (V[0], V[M]): x = bm.faces.new(r); x.material_index = 0
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.triangulate(bm, faces=[x for x in bm.faces if len(x.verts) > 4])
def tube(path, r=.0065, n=3):
    prev = None
    for i, p in enumerate(path):
        d = (path[min(i+1, len(path)-1)]-path[max(i-1, 0)]).normalized(); u = d.orthogonal().normalized(); w = d.cross(u); cur = [bm.verts.new(p+(u*math.cos(k*6.283/n)+w*math.sin(k*6.283/n))*r) for k in range(n)]
        if prev: [setattr(bm.faces.new((prev[k], prev[(k+1) % n], cur[(k+1) % n], cur[k])), 'material_index', 2) for k in range(n)]
        prev = cur
# 两层钢筋网 200 毫米一根；伸出断口 4 到 55 厘米，越长越往下弯
lo = [min(p[k] for p in per) for k in (0, 1)]; hi = [max(p[k] for p in per) for k in (0, 1)]
def edge(k, s, sign):
    best = None
    for i in range(N):
        a, b = per[i], per[(i+1) % N]
        if (a[1-k]-s)*(b[1-k]-s) <= 0 and a[1-k] != b[1-k]: t = (s-a[1-k])/(b[1-k]-a[1-k]); x = a[k]+(b[k]-a[k])*t; best = x if best is None or (x-best)*sign > 0 else best
    return best
nb = 0
for k in (0, 1):
    s = lo[1-k]+.08
    while s < hi[1-k]:
        for sign in (1, -1):
            for y in (H-.03, -H+.03):
                x = edge(k, s, sign)
                if x is None or random.random() < .45: continue
                L = .04+.5*random.random()**2.2; sag = L*(.2+1.1*random.random()); side = (random.random()-.5)*L*.8; pth = []
                for q in range(4): t = q/3; o = x+sign*(-.05+(L+.05)*t*(1-.25*t)); a = s+side*t*t; pt = [0, 0]; pt[k] = o; pt[1-k] = a; pth.append(v3(Vector(pt), y-sag*t*t))
                tube(pth); nb += 1
        s += .2
me = bpy.data.meshes.new('new'); bm.to_mesh(me); bm.free(); [me.materials.append(m) for m in (CLEAN, ROUGH, STEEL)]; B = bpy.data.objects.new('new', me); nB = sum(len(p.vertices)-2 for p in me.polygons); print('现在', nA, '重做', nB, '钢筋根数', nb)
for o in list(S.collection.objects): S.collection.objects.unlink(o)
for coll in list(bpy.data.collections): S.collection.children.unlink(coll) if coll.name in S.collection.children else None
R = Matrix.Rotation(math.radians(90), 4, 'X') if ax == 1 else Matrix()
for o, x in ((A, -1.0), (B, 1.0)): o.parent = None; S.collection.objects.link(o); o.matrix_world = Matrix.Translation((x, 0, .55)) @ Matrix.Rotation(math.radians(20), 4, 'X') @ Matrix.Rotation(math.radians(100), 4, 'Z') @ (Matrix() if ax == 2 else R)
bpy.ops.mesh.primitive_plane_add(size=30); bpy.context.object.data.materials.append(DUSTY)
W = bpy.data.worlds.new('w'); S.world = W; W.use_nodes = True; W.node_tree.nodes['Background'].inputs[0].default_value = (.42, .50, .66, 1); W.node_tree.nodes['Background'].inputs[1].default_value = .7
bpy.ops.object.light_add(type='AREA', location=(-3, -4, 4)); L = bpy.context.object; L.data.energy = 260; L.data.size = 1.2; L.data.color = (1, .78, .55); L.rotation_euler = (math.radians(48), 0, math.radians(-36))
bpy.ops.object.camera_add(location=(0, -2.9, 1.35)); C = bpy.context.object; C.rotation_euler = (math.radians(74), 0, 0); C.data.lens = 26; S.camera = C
S.render.engine = 'CYCLES'; S.cycles.samples = 40; S.cycles.use_denoising = False; S.render.resolution_x = 1600; S.render.resolution_y = 760; S.view_settings.view_transform = 'AgX'; S.render.image_settings.file_format = 'JPEG'; S.render.filepath = OUT+'/edge.jpg'; bpy.ops.render.render(write_still=True)
