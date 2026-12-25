"""看图用：blender -b --python render.py -- 输出名 场景.npz [--views 角度,...] [--size WxH] [--look y] [--dist d] [--fov f] [--spp n] [--cols n]
场景.npz：names 数组；每个名字 k 有 k_v、k_t、可选 k_c（逐顶点 RGB 线性）、k_n（法线）、k_m = [r,g,b,粗糙度,金属,透明]"""
import bpy, sys, numpy as np, os, math, subprocess
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; O = '/content/mqb/out/'; opt = {'views': '35,125,215,305', 'size': '520x900', 'look': '.92', 'dist': '3.6', 'fov': '34', 'spp': '20', 'x': '0', 'z': '0', 'cols': '0', 'h': '.25', 'exp': '.4', 'clay': ''}; pos = []; i = 0
while i < len(a):
    if a[i].startswith('--'): opt[a[i][2:]] = a[i + 1]; i += 2
    else: pos.append(a[i]); i += 1
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; d = np.load('/content/mqb/work/' + pos[1], allow_pickle=True)
for k in d['names']:
    v, t = d[k + '_v'], d[k + '_t']
    if not len(t): continue
    me = bpy.data.meshes.new(k); me.from_pydata(np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1).tolist(), [], t.tolist()); me.update(); me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    if k + '_n' in d: n = d[k + '_n']; me.normals_split_custom_set_from_vertices(np.stack([n[:, 0], -n[:, 2], n[:, 1]], 1).tolist())
    ob = bpy.data.objects.new(k, me); sc.collection.objects.link(ob); mt = bpy.data.materials.new(k); mt.use_nodes = True; b = mt.node_tree.nodes['Principled BSDF']; m = d[k + '_m'] if k + '_m' in d else [.6, .6, .6, .5, 0, 0]
    if opt['clay']: m = [.55, .55, .55, .6, 0, m[5] if len(m) > 5 else 0]
    b.inputs['Base Color'].default_value = (*[float(x) for x in m[:3]], 1); b.inputs['Roughness'].default_value = float(m[3]); b.inputs['Metallic'].default_value = float(m[4]); b.inputs['Alpha'].default_value = 1 - float(m[5]); me.materials.append(mt)
    if k + '_c' in d and not opt['clay']:
        at = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); c = d[k + '_c']; at.data.foreach_set('color', np.c_[c, np.ones(len(c))].astype(np.float32).ravel()); nd = mt.node_tree.nodes.new('ShaderNodeVertexColor'); nd.layer_name = 'c'; mt.node_tree.links.new(nd.outputs[0], b.inputs['Base Color'])
gp = bpy.data.meshes.new('g'); gp.from_pydata([(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], [], [(0, 1, 2, 3)]); g = bpy.data.objects.new('g', gp); sc.collection.objects.link(g)
mt = bpy.data.materials.new('g'); mt.use_nodes = True; mt.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.13, .13, .14, 1); mt.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .4; gp.materials.append(mt)
wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[0].default_value = (.55, .62, .75, 1); wd.node_tree.nodes['Background'].inputs[1].default_value = .55
def light(p, e, s, c):
    l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = s; l.color = c; o = bpy.data.objects.new('l', l); sc.collection.objects.link(o); o.location = p; o.rotation_euler = (Vector((0, 0, 1)) - Vector(p)).to_track_quat('-Z', 'Y').to_euler()
light((-3.5, -3.5, 4), 330, 1., (1, .86, .72)); light((4, 1, 3), 170, 2., (.75, .85, 1)); light((-2, 4, 3), 150, 2, (.9, .9, 1))
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.angle = math.radians(float(opt['fov'])); cam.data.sensor_fit = 'VERTICAL'; cam.data.clip_start = .02
sc.render.engine = 'CYCLES'; sc.cycles.samples = int(opt['spp']); sc.cycles.use_denoising = True; sc.cycles.max_bounces = 3; sc.cycles.transparent_max_bounces = 6; sc.render.use_persistent_data = True
sc.render.resolution_x, sc.render.resolution_y = [int(x) for x in opt['size'].split('x')]; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = float(opt['exp']); sc.render.image_settings.file_format = 'PNG'
fs = []
for i, n in enumerate(opt['views'].split(',')):
    p = n.split('/'); t = math.radians(float(p[0])); L = float(p[1]) if len(p) > 1 else float(opt['look']); D = float(p[2]) if len(p) > 2 else float(opt['dist']); X = float(p[3]) if len(p) > 3 else float(opt['x']); Z = float(p[4]) if len(p) > 4 else float(opt['z']); H = float(opt['h'])
    c = Vector((X, -Z, L)); cam.location = c + Vector((math.sin(t) * D, -math.cos(t) * D, D * H * .4)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = f'{O}_{pos[0]}_{i}.png'; bpy.ops.render.render(write_still=True); fs.append(sc.render.filepath)
subprocess.run(['montage', *fs, '-tile', (opt['cols'] + 'x') if opt['cols'] != '0' else 'x1', '-geometry', '+3+3', '-quality', '88', f'{O}/{pos[0]}.jpg']); [os.remove(f) for f in fs]
