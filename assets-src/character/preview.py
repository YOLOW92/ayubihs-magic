"""Cycles 预览：blender -b --python preview.py -- 输出名 网格1.npz:r,g,b:粗糙度 ... [--views back,bq,side,front] [--size 700x1100] [--look y] [--dist d]"""
import bpy, sys, numpy as np, os, math
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; W = '/content/char/work/'; OUT = os.environ.get('OUT', '/content/out/char'); os.makedirs(OUT, exist_ok=True)
opt = {'views': 'back,bq,side,fq', 'size': '700x1100', 'look': '0.9', 'dist': '3.4', 'fov': '34', 'spp': '24', 'wire': ''}
pos = []; i = 0
while i < len(a):
    if a[i].startswith('--'): opt[a[i][2:]] = a[i + 1]; i += 2
    else: pos.append(a[i]); i += 1
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
for m in pos[1:]:
    p = m.split(':'); d = np.load(W + p[0]); v = d['v']; f = d['f']
    me = bpy.data.meshes.new(p[0]); me.from_pydata([(x, -z, y) for x, y, z in v.tolist()], [], [list(dict.fromkeys(q)) for q in f.tolist()]); me.update()
    for q in me.polygons: q.use_smooth = 'flat' not in p
    ob = bpy.data.objects.new(p[0], me); sc.collection.objects.link(ob)
    mt = bpy.data.materials.new(p[0]); mt.use_nodes = True; b = mt.node_tree.nodes['Principled BSDF']; c = [float(x) for x in p[1].split(',')] if len(p) > 1 and p[1] else [.05, .05, .055]
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = float(p[2]) if len(p) > 2 and p[2] else .45; me.materials.append(mt)
    if 'wire' in p:
        w = ob.modifiers.new('w', 'WIREFRAME'); w.thickness = .001; w.use_replace = False
gp = bpy.data.meshes.new('g'); gp.from_pydata([(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)], [], [(0, 1, 2, 3)]); g = bpy.data.objects.new('g', gp); sc.collection.objects.link(g)
mt = bpy.data.materials.new('g'); mt.use_nodes = True; mt.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.09, .09, .1, 1); mt.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .35; gp.materials.append(mt)
wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[0].default_value = (.22, .28, .38, 1); wd.node_tree.nodes['Background'].inputs[1].default_value = .8
def light(p, e, s, c):
    l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = s; l.color = c; o = bpy.data.objects.new('l', l); sc.collection.objects.link(o); o.location = p; o.rotation_euler = (Vector((0, 0, 1)) - Vector(p)).to_track_quat('-Z', 'Y').to_euler()
light((-3.5, 2.5, 3), 320, 1.2, (1, .72, .5)); light((3.5, 3, 3.5), 200, 2.5, (.6, .75, 1)); light((2, -4, 2.5), 200, 2, (.9, .9, 1))
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.angle = math.radians(float(opt['fov'])); cam.data.sensor_fit = 'VERTICAL'
sc.render.engine = 'CYCLES'; sc.cycles.samples = int(opt['spp']); sc.cycles.use_denoising = True; sc.cycles.max_bounces = 4
sc.render.resolution_x, sc.render.resolution_y = [int(x) for x in opt['size'].split('x')]; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = .6; sc.render.image_settings.file_format = 'PNG'
A = {'back': 180, 'bq': 215, 'bql': 145, 'side': 90, 'sider': 270, 'fq': 35, 'front': 0, 'top': 180}
L = float(opt['look']); D = float(opt['dist']); fs = []
for n in opt['views'].split(','):
    t = math.radians(A[n]); h = 1.0 if n != 'top' else 2.2; x, z = math.sin(t) * D, math.cos(t) * D
    cam.location = (x, -z, L + h * .35); cam.rotation_euler = (Vector((0, 0, L)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = f'{OUT}/_{pos[0]}_{n}.png'; bpy.ops.render.render(write_still=True); fs.append(sc.render.filepath)
import subprocess; subprocess.run(['montage', *fs, '-tile', 'x1', '-geometry', '+4+4', '-quality', '88', f'{OUT}/{pos[0]}.jpg']); [os.remove(f) for f in fs]
