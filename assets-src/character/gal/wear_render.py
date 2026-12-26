"""衣服预览，在 render.py 上加了凹凸图、逐点厚度、折线、--pose rest|stand（取 npz 里的 v_rest / v）：blender -b --factory-startup --python wear_render.py -- 场景.json 输出名 [--views front,side,back,q] [--size 620x1100] [--focus body|upper|face|hand|feet] [--spp 32] [--set day|dusk]
场景.json = {"items": [{"npz": "文件（相对 /content/gal/work/）", "v": "顶点键", "f": "面键", "uv": "vt", "uvf": "ft", "color": [r,g,b], "tex": "贴图路径", "rough": .5, "sub": 1, "alpha": false, "sss": 0, "sheen": 0, "thick": 0, "mask": "只留哪些面（布尔键）"}]}
镜头规矩写死：相机不低于看的那一点（不从下往上拍），焦点只有整身、上半身、脸、手、脚这几个。"""
import bpy, sys, json, os, math, subprocess, numpy as np
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; W = os.environ.get('GALW', '/content/gal/work/'); OUT = '/content/gal/out/'; os.makedirs(OUT, exist_ok=True)
opt = {'views': 'front,q,side,back', 'size': '620x1100', 'focus': 'body', 'spp': '32', 'set': 'day', 'tile': 'x1', 'dist': '', 'only': '', 'skip': 'cap', 'pose': 'stand', 'up': '', 'gap': '3', 'yaw': '', 'high': '', 'mid': ''}
pos = []; i = 0
while i < len(a):
    if a[i].startswith('--'): opt[a[i][2:]] = a[i + 1]; i += 2
    else: pos.append(a[i]); i += 1
SC = json.load(open(pos[0] if pos[0][0] == '/' else W + pos[0])); bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
def item(k, it):
    d = np.load(W + it['npz'], allow_pickle=True); v = d['v_rest' if opt['pose'] == 'rest' and 'v_rest' in d.files else it.get('v', 'v')]; f = d[it.get('f', 'f')]; uv = d[it['uv']] if 'uv' in it else None; uf = d[it.get('uvf', 'ft')] if uv is not None else None
    if 'mask' in it: m = d[it['mask']].astype(bool); f = f[m]; uf = uf[m] if uf is not None else None
    us = np.unique(f); re = np.full(len(v), -1); re[us] = np.arange(len(us)); vv = v[us]; F, U = [], []
    for n, q in enumerate(f):
        o = [j for j in range(len(q)) if q[j] not in q[:j]]
        if len(o) > 2: F.append([int(re[q[j]]) for j in o]); U.extend(uf[n][j] for j in o) if uf is not None else None
    me = bpy.data.meshes.new(it['npz']); me.from_pydata([(x, -z, y) for x, y, z in vv.tolist()], [], F); me.update(); me.polygons.foreach_set('use_smooth', [not it.get('flat', False)] * len(me.polygons))
    if uv is not None: l = me.uv_layers.new(name='uv'); l.data.foreach_set('uv', uv[np.array(U)].astype(np.float32).ravel())
    if 'vcol' in it: c = d[it['vcol']][us]; at = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', np.hstack([c, np.ones((len(c), 1))]).astype(np.float32).ravel())
    if 'nrm' in it: me.normals_split_custom_set_from_vertices([(x, -z, y) for x, y, z in d[it['nrm']][us].tolist()])
    if 'packed' in it: at = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', np.hstack([d[it['packed']][us], np.ones((len(us), 1))]).astype(np.float32).ravel())
    ob = bpy.data.objects.new(it['npz'], me); sc.collection.objects.link(ob)
    if it.get('remesh'): m = ob.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = it['remesh']; m.use_smooth_shade = True; m = ob.modifiers.new('k', 'SMOOTH'); m.iterations = 8
    if 'cre' in d.files:
        cs = {tuple(sorted(e)) for e in re[d['cre']].tolist()}; at = me.attributes.new('crease_edge', 'FLOAT', 'EDGE'); at.data.foreach_set('value', [.85 if tuple(sorted(e.vertices)) in cs else 0. for e in me.edges])
    if it.get('sub'): m = ob.modifiers.new('s', 'SUBSURF'); m.levels = m.render_levels = it['sub']
    if it.get('thick'):
        m = ob.modifiers.new('t', 'SOLIDIFY'); m.thickness = it['thick']; m.offset = 1; m.use_even_offset = False
        if 'thk' in d.files:
            g = ob.vertex_groups.new(name='k'); tk = np.clip(d['thk'][us], 0, 1); m.vertex_group = 'k'; m.thickness_vertex_group = 0
            for lv in np.unique(np.round(tk, 2)): g.add(np.where(np.round(tk, 2) == lv)[0].tolist(), float(lv), 'REPLACE')
    mt = bpy.data.materials.new('m%d' % k); mt.use_nodes = True; N = mt.node_tree; b = N.nodes['Principled BSDF']; I = b.inputs
    I['Base Color'].default_value = (*it.get('color', [.5, .5, .5]), 1); I['Roughness'].default_value = it.get('rough', .55)
    if it.get('sss'): I['Subsurface Weight'].default_value = it['sss']; I['Subsurface Radius'].default_value = (1, .35, .2); I['Subsurface Scale'].default_value = .006
    if it.get('sheen'): I['Sheen Weight'].default_value = it['sheen']
    if it.get('coat'): I['Coat Weight'].default_value = it['coat']; I['Coat Roughness'].default_value = it.get('coatr', .05)
    if it.get('spec') is not None: I['Specular IOR Level'].default_value = it['spec']
    if 'tex' in it:
        t = N.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(it['tex']); c = t.outputs['Color']
        if 'tint' in it: x = N.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1; N.links.new(c, x.inputs[6]); x.inputs[7].default_value = (*it['tint'], 1); c = x.outputs[2]
        N.links.new(c, I['Base Color'])
        if it.get('alpha'): N.links.new(t.outputs['Alpha'], I['Alpha'])
    if 'bump' in it:
        t = N.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(it['bump']); t.image.colorspace_settings.name = 'Non-Color'; q = N.nodes.new('ShaderNodeBump'); q.inputs['Distance'].default_value = it.get('bumpd', .006); q.inputs['Strength'].default_value = it.get('bumps', 1.); N.links.new(t.outputs['Color'], q.inputs['Height']); N.links.new(q.outputs['Normal'], I['Normal'])
    if it.get('grain'):      # 没贴图的皮革、橡胶：细颗粒凹凸 + 大块的粗糙度起伏。grain = [颗粒大小（米）, 凹凸深（米）, 粗糙度起伏]
        gs, gd, gv = it['grain']; tc = N.nodes.new('ShaderNodeTexCoord'); n1 = N.nodes.new('ShaderNodeTexVoronoi'); n1.feature = 'SMOOTH_F1'; n1.inputs['Scale'].default_value = 1 / gs; n2 = N.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 45; n2.inputs['Detail'].default_value = 4; q = N.nodes.new('ShaderNodeBump'); q.inputs['Distance'].default_value = gd; q.inputs['Strength'].default_value = 1; mr = N.nodes.new('ShaderNodeMapRange'); mr.inputs[3].default_value = it.get('rough', .5) - gv; mr.inputs[4].default_value = it.get('rough', .5) + gv; mr.inputs[1].default_value = .3; mr.inputs[2].default_value = .7
        N.links.new(tc.outputs['Object'], n1.inputs['Vector']); N.links.new(tc.outputs['Object'], n2.inputs['Vector']); N.links.new(n1.outputs['Distance'], q.inputs['Height']); N.links.new(q.outputs['Normal'], I['Normal']); N.links.new(n2.outputs[0], mr.inputs[0]); N.links.new(mr.outputs[0], I['Roughness'])
    if 'rtex' in it: t = N.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(it['rtex']); t.image.colorspace_settings.name = 'Non-Color'; N.links.new(t.outputs['Color'], I['Roughness'])
    if 'vcol' in it: t = N.nodes.new('ShaderNodeVertexColor'); t.layer_name = 'c'; N.links.new(t.outputs['Color'], I['Base Color'])
    if it.get('metal'): I['Metallic'].default_value = it['metal']
    if 'packed' in it:       # 头发：贴图 r 亮度 g 每根随机 b 深浅 a 覆盖，颜色在逐点颜色里；clip 是裁剪阈值
        L = N.links.new; t.image.colorspace_settings.name = 'Non-Color'; sp = N.nodes.new('ShaderNodeSeparateColor'); L(t.outputs['Color'], sp.inputs[0]); vc = N.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'c'
        def ma(op, x, y): q = N.nodes.new('ShaderNodeMath'); q.operation = op; [L(z, q.inputs[i]) if hasattr(z, 'node') else setattr(q.inputs[i], 'default_value', z) for i, z in enumerate((x, y))]; return q.outputs[0]
        k = ma('MULTIPLY', ma('ADD', ma('MULTIPLY', sp.outputs[0], 1.75), .12), ma('ADD', ma('MULTIPLY', sp.outputs[2], .35), .72)); sc_ = N.nodes.new('ShaderNodeVectorMath'); sc_.operation = 'SCALE'; L(vc.outputs['Color'], sc_.inputs[0]); L(k, sc_.inputs['Scale']); L(sc_.outputs[0], I['Base Color']); L(ma('GREATER_THAN', t.outputs['Alpha'], it.get('clip', .4)), I['Alpha'])
    if it.get('aniso'): tg = N.nodes.new('ShaderNodeTangent'); tg.direction_type = 'UV_MAP'; tg.uv_map = 'uv'; I['Anisotropic'].default_value = it['aniso']; I['Anisotropic Rotation'].default_value = .25; N.links.new(tg.outputs[0], I['Tangent'])
    me.materials.append(mt); return vv
skip = opt['skip'].split(','); only = [x for x in opt['only'].split(',') if x]; pts = [item(k, it) for k, it in enumerate(SC['items']) if (it.get('name') in only if only else it.get('name') not in skip)]
gp = bpy.data.meshes.new('g'); gp.from_pydata([(-90, -90, 0), (90, -90, 0), (90, 90, 0), (-90, 90, 0)], [], [(0, 1, 2, 3)]); g = bpy.data.objects.new('g', gp); g.location.z = float(SC.get('floor', 0)); sc.collection.objects.link(g)      # 场景里可以写地面高度 floor
mt = bpy.data.materials.new('g'); mt.use_nodes = True; mt.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.20, .20, .21, 1); mt.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .6; gp.materials.append(mt)
wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; bg = wd.node_tree.nodes['Background'].inputs; bg[0].default_value = (.62, .68, .76, 1) if opt['set'] == 'day' else (.22, .28, .38, 1); bg[1].default_value = .75 if opt['set'] == 'day' else .7
def light(p, e, s, c, at=(0, 0, 1.1)):
    l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = s; l.color = c; o = bpy.data.objects.new('l', l); sc.collection.objects.link(o); o.location = p; o.rotation_euler = (Vector(at) - Vector(p)).to_track_quat('-Z', 'Y').to_euler(); return o
if opt['set'] == 'day': KEY = [((-1.7, -2.6, 2.9), 130, 1.3, (1, .95, .88)), ((2.6, -1.6, 2.0), 38, 2.5, (.85, .92, 1)), ((.6, 2.9, 2.8), 90, 1.4, (1, .97, .92))]
elif opt['set'] == 'summer':      # 夏天上午：一盏硬一点的太阳、亮的天光
    KEY = [((-2.0, -2.7, 3.3), 175, .55, (1, .95, .87)), ((2.8, -1.8, 1.9), 34, 2.5, (.84, .92, 1)), ((1.4, 2.7, 2.9), 120, 1.0, (1, .97, .92))]; bg[0].default_value = (.52, .70, .88, 1); bg[1].default_value = .85; mt.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.36, .36, .36, 1)
elif opt['set'] == 'look':        # 定稿图：黄昏的低暖光从侧前方来，正面大块柔和补光，背后一点轮廓光；浅灰无缝背景（跟着镜头转）
    KEY = [((-3.4, -2.4, 2.5), 270, 1.1, (1, .86, .72)), ((2.8, -4.4, 2.2), 115, 4.0, (.93, .96, 1)), ((3.0, 2.2, 2.9), 140, 1.2, (1, .88, .76))]; bg[0].default_value = (.78, .82, .88, 1); bg[1].default_value = .55; g.hide_render = True
else: KEY = [((-3.5, 2.5, 3), 320, 1.2, (1, .72, .5)), ((3.5, 3, 3.5), 200, 2.5, (.6, .75, 1)), ((2, -4, 2.5), 200, 2, (.9, .9, 1))]
rig = bpy.data.objects.new('rig', None); sc.collection.objects.link(rig)
for k in KEY: light(*k).parent = rig          # 灯跟着镜头转，几个角度的光一样
if opt['set'] == 'look':
    pr = [(-9, 0), (3.6, 0)] + [(3.6 + 2.2 * math.sin(q), 2.2 - 2.2 * math.cos(q)) for q in [math.pi / 2 * i / 24 for i in range(1, 25)]] + [(5.8, 14)]; m_ = len(pr); cy = bpy.data.meshes.new('cyc'); cy.from_pydata([(x, y, z) for x in (-14, 14) for y, z in pr], [], [(i, m_ + i, m_ + i + 1, i + 1) for i in range(m_ - 1)]); [setattr(p, 'use_smooth', True) for p in cy.polygons]
    o = bpy.data.objects.new('cyc', cy); o.location.z = float(SC.get('floor', 0)); sc.collection.objects.link(o); o.parent = rig; mc = bpy.data.materials.new('cyc'); mc.use_nodes = True; q = mc.node_tree.nodes['Principled BSDF'].inputs; q['Base Color'].default_value = (.34, .345, .355, 1); q['Emission Color'].default_value = (.90, .90, .92, 1); q['Emission Strength'].default_value = .40; q['Roughness'].default_value = .85; q['Specular IOR Level'].default_value = .2; cy.materials.append(mc)
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.sensor_fit = 'VERTICAL'
FO = SC.get('focus', {}); f = {'body': ((0, .835, 0), 4.6, 23, .12), 'upper': ((0, 1.26, 0), 2.6, 20, .05), 'face': (tuple(FO.get('face', (0, 1.58, .05))), 1.15, 17.5, .0), 'hand': (tuple(FO.get('hand', (.33, .82, .12))), .9, 17, .25), 'feet': ((0, .10, .05), 1.6, 20, .45)}[opt['focus']]
c, D, fov, up = Vector((f[0][0], -f[0][2], f[0][1])), float(opt['dist'] or f[1]), f[2], max(float(opt['up'] or f[3]), 0.)
if opt['high']: fov = math.degrees(2 * math.atan(float(opt['high']) / 2 / D))      # 画面从上到下多少米
if opt['mid']: c = Vector([float(q) for q in opt['mid'].split(',')])               # 看哪一点（横、前后、高）
cam.data.angle = math.radians(fov); cam.data.clip_start = .01
sc.render.engine = 'CYCLES'; sc.cycles.samples = int(opt['spp']); sc.cycles.use_denoising = True; sc.cycles.adaptive_threshold = .003 if opt['set'] == 'look' else .01; sc.cycles.max_bounces = 5; sc.cycles.transparent_max_bounces = 16; import importlib.util as iu; _g = iu.spec_from_file_location('gal_gpu', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gpu.py')); _m = iu.module_from_spec(_g); _g.loader.exec_module(_m); _m.use(sc)
sc.render.resolution_x, sc.render.resolution_y = [int(x) for x in opt['size'].split('x')]; sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = -.35; sc.render.image_settings.file_format = 'PNG'
A = {'front': 0, 'q': 35, 'side': 90, 'bq': 145, 'back': 180, 'sider': 270, 'ql': -35, 'yaw': float(opt['yaw'] or 0)}; fs = []
for n in opt['views'].split(','):
    t = math.radians(A[n]); cam.location = c + Vector((math.sin(t) * D, -math.cos(t) * D, up * D)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler(); rig.rotation_euler = (0, 0, t)
    sc.render.filepath = f'{OUT}_{pos[1]}_{n}.png'; bpy.ops.render.render(write_still=True); fs.append(sc.render.filepath)
subprocess.run(['montage', *fs, '-tile', opt['tile'], '-geometry', '+%s+%s' % (opt['gap'], opt['gap']), '-quality', '97' if opt['set'] == 'look' else '90', f'{OUT}{pos[1]}.jpg'], check=True); [os.remove(x) for x in fs]
