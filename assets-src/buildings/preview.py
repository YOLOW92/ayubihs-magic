"""Cycles 预览：读 GLB + JSON 摆出整件，黄昏光。
环境变量 HIDE=前缀,前缀 不画这些原型（掀掉外皮看里面）。
用法：blender -b --python preview.py -- 输出.jpg 资产[,资产@x,z,yaw...] 相机x,y,z 看向x,y,z 焦距 [宽x高] [采样] [模式 lit|ao|chunks|dirt]"""
import bpy, sys, os, json, struct, math
import numpy as np
from mathutils import Matrix, Quaternion, Vector
a = sys.argv[sys.argv.index('--') + 1:]; OUT, AS, CAM, LOOK, FOC = a[:5]; RES = a[5] if len(a) > 5 else '1280x800'; SPP = int(a[6]) if len(a) > 6 else 48; MODE = a[7] if len(a) > 7 else 'lit'
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..')); CITY = ROOT + '/public/assets/city/'; MAT = ROOT + '/public/assets/mat/'
LAY = json.load(open(MAT + 'layers.json')); S = bpy.context.scene
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
def lin(h): c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]; return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]
BASE = {0: '9a9890', 1: '8c8a84', 2: 'a09a90', 3: 'e2e0d8', 4: 'c8b494', 5: '6e4632', 6: '8a4e3a', 7: 'bdb8ac', 8: 'c8cacc', 9: '9ca2a6', 10: 'dcdcd8', 11: '7a4a30', 12: '6a4a3a', 13: '34363a', 14: 'd8d8d4', 15: '8e8a84', 16: '8c8c88', 17: '6e7674', 18: '9a7450', 19: 'e4e4e0', 20: '1c1c1e', 21: 'f0f0f0', 22: 'd8d4ca', 23: '8a7a66', 24: 'd4d4ce', 25: 'b8bab8', 26: 'dcdad4', 30: '4a3a2c', 31: 'eaeaea'}
ROUGHN = {3: .25, 4: .3, 5: .28, 8: .4, 9: .4, 10: .45, 17: .7, 19: .4, 20: .7, 21: .22, 25: .45, 27: .3, 18: .5, 23: .4}; METAL = {8: .3, 9: .8, 12: .5, 21: .2, 25: .3}
mats = {}
def material(l, glass=False):
    k = 'glass' if glass else l
    if k in mats: return mats[k]
    m = bpy.data.materials.new(str(k)); m.use_nodes = True; T = m.node_tree; N, K = T.nodes, T.links; N.clear(); out = N.new('ShaderNodeOutputMaterial'); mats[k] = m
    at = lambda n: (lambda x: (setattr(x, 'attribute_name', n), x)[1])(N.new('ShaderNodeAttribute')); col = at('col'); uv = at('uv0'); uv1 = at('uv1')
    if MODE in ('ao', 'dirt', 'expo', 'emit'):
        sp = N.new('ShaderNodeSeparateColor'); K.new(col.outputs['Color'], sp.inputs[0]); e = N.new('ShaderNodeEmission'); K.new({'ao': sp.outputs[0], 'dirt': sp.outputs[1], 'emit': sp.outputs[2], 'expo': col.outputs['Alpha']}[MODE], e.inputs[0]); K.new(e.outputs[0], out.inputs[0]); return m
    if glass:
        g = N.new('ShaderNodeBsdfGlossy'); g.inputs['Roughness'].default_value = .02; t = N.new('ShaderNodeBsdfTransparent'); t.inputs[0].default_value = (.75, .8, .8, 1); lw = N.new('ShaderNodeLayerWeight'); lw.inputs[0].default_value = .5; f = N.new('ShaderNodeMath'); f.operation = 'MULTIPLY_ADD'; f.inputs[1].default_value = .8; f.inputs[2].default_value = .05; pw = N.new('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = 4; K.new(lw.outputs[1], pw.inputs[0]); K.new(pw.outputs[0], f.inputs[0]); x = N.new('ShaderNodeMixShader'); K.new(f.outputs[0], x.inputs[0]); K.new(t.outputs[0], x.inputs[1]); K.new(g.outputs[0], x.inputs[2]); K.new(x.outputs[0], out.inputs[0]); return m
    P = N.new('ShaderNodeBsdfPrincipled'); K.new(P.outputs[0], out.inputs[0]); sp = N.new('ShaderNodeSeparateColor'); K.new(col.outputs['Color'], sp.inputs[0])
    if l in (27, 28):
        im = N.new('ShaderNodeTexImage'); im.image = bpy.data.images.load(MAT + ('signage.png' if l == 27 else 'screen.png'), check_existing=True); fl = N.new('ShaderNodeVectorMath'); fl.operation = 'MULTIPLY_ADD'; fl.inputs[1].default_value = (1, -1, 1); fl.inputs[2].default_value = (0, 1, 0); K.new(uv.outputs['Vector'], fl.inputs[0]); K.new(fl.outputs[0], im.inputs[0]); base = im.outputs[0]; estr = 3.2
    else:
        sx = N.new('ShaderNodeSeparateXYZ'); K.new(uv1.outputs['Vector'], sx.inputs[0]); r = N.new('ShaderNodeValToRGB'); r.color_ramp.interpolation = 'CONSTANT'; pal = LAY[l].get('palette') or ['ffffff'] * 8; E = r.color_ramp.elements
        while len(E) < 8: E.new(.5)
        for i in range(8): E[i].position = i / 8; E[i].color = lin(pal[i])
        K.new(sx.outputs[1], r.inputs[0]); mu = N.new('ShaderNodeMix'); mu.data_type = 'RGBA'; mu.blend_type = 'MULTIPLY'; mu.inputs[0].default_value = 1; mu.inputs[6].default_value = lin(BASE.get(l, 'c0c0c0')); K.new(r.outputs[0], mu.inputs[7]); base = mu.outputs[2]; estr = 6 if l == 31 else 2.6
        if 3 <= l <= 6:
            b = N.new('ShaderNodeTexBrick'); b.offset = .5 if l == 6 else 0; b.inputs['Scale'].default_value = 1; b.inputs['Mortar Size'].default_value = .003 if l < 6 else .006; b.inputs['Brick Width'].default_value = .1 if l < 6 else .22; b.inputs['Row Height'].default_value = .05 if l < 6 else .07; b.inputs['Mortar'].default_value = lin('6a6862'); K.new(uv.outputs['Vector'], b.inputs[0]); K.new(base, b.inputs['Color1'])
            d = N.new('ShaderNodeMix'); d.data_type = 'RGBA'; d.blend_type = 'MULTIPLY'; d.inputs[0].default_value = 1; d.inputs[7].default_value = (.82, .82, .84, 1); K.new(base, d.inputs[6]); K.new(d.outputs[2], b.inputs['Color2']); base = b.outputs[0]; bm = N.new('ShaderNodeBump'); bm.inputs['Distance'].default_value = .003; bm.invert = True; K.new(b.outputs[1], bm.inputs['Height']); K.new(bm.outputs[0], P.inputs['Normal'])
        elif l in (25,):
            w = N.new('ShaderNodeTexWave'); w.bands_direction = 'Y'; w.inputs['Scale'].default_value = 4.2; K.new(uv.outputs['Vector'], w.inputs[0]); bm = N.new('ShaderNodeBump'); bm.inputs['Distance'].default_value = .02; K.new(w.outputs[1], bm.inputs['Height']); K.new(bm.outputs[0], P.inputs['Normal'])
        elif l not in (19, 21, 31):
            n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 14 if l == 2 else 3; n.inputs['Detail'].default_value = 8; K.new(uv.outputs['Vector'], n.inputs[0]); rr = N.new('ShaderNodeMapRange'); rr.inputs[3].default_value = .72; rr.inputs[4].default_value = 1.18; K.new(n.outputs[0], rr.inputs[0]); q = N.new('ShaderNodeVectorMath'); q.operation = 'SCALE'; K.new(base, q.inputs[0]); K.new(rr.outputs[0], q.inputs['Scale']); base = q.outputs[0]
            if l in (0, 1, 2, 7, 13): bm = N.new('ShaderNodeBump'); bm.inputs['Distance'].default_value = .03 if l == 2 else .004; K.new(n.outputs[0], bm.inputs['Height']); K.new(bm.outputs[0], P.inputs['Normal'])
        # 竖向水渍
        mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (7, .6, 1); K.new(uv.outputs['Vector'], mp.inputs[0]); dn = N.new('ShaderNodeTexNoise'); dn.inputs['Scale'].default_value = 1.6; dn.inputs['Detail'].default_value = 5; K.new(mp.outputs[0], dn.inputs[0]); mr = N.new('ShaderNodeMapRange'); mr.inputs[1].default_value = .38; mr.inputs[2].default_value = .72; K.new(dn.outputs[0], mr.inputs[0]); mm = N.new('ShaderNodeMath'); mm.operation = 'MULTIPLY'; K.new(mr.outputs[0], mm.inputs[0]); K.new(sp.outputs[1], mm.inputs[1]); dm = N.new('ShaderNodeMix'); dm.data_type = 'RGBA'; dm.inputs[7].default_value = lin('38342c'); K.new(mm.outputs[0], dm.inputs[0]); K.new(base, dm.inputs[6]); base = dm.outputs[2]
    K.new(base, P.inputs['Base Color']); P.inputs['Roughness'].default_value = ROUGHN.get(l, .8); P.inputs['Metallic'].default_value = METAL.get(l, 0)
    if l == 21: P.inputs['Coat Weight'].default_value = .8; P.inputs['Coat Roughness'].default_value = .04
    K.new(base, P.inputs['Emission Color']); es = N.new('ShaderNodeMath'); es.operation = 'MULTIPLY'; es.inputs[1].default_value = estr; K.new(sp.outputs[2], es.inputs[0]); K.new(es.outputs[0], P.inputs['Emission Strength']); return m
C2 = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)  # 游戏 Y 上 → Blender Z 上
def load(name):
    raw = open(CITY + json.load(open(CITY + name + '.json'))['glb'], 'rb').read(); jl = struct.unpack('<I', raw[12:16])[0]; J = json.loads(raw[20:20 + jl]); B = raw[28 + jl:]; ty = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8, 5120: np.int8}; nc = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)
    def acc(i):
        x = J['accessors'][i]; v = J['bufferViews'][x['bufferView']]
        if v.get('byteStride') == 4 and x['componentType'] == 5120: return np.frombuffer(B, np.int8, x['count'] * 4, v['byteOffset']).reshape(-1, 4)[:, :3] / 127.
        return np.frombuffer(B, ty[x['componentType']], x['count'] * nc[x['type']], v['byteOffset']).reshape(-1, nc[x['type']])
    return {m['name']: {**{k: acc(i) for k, i in m['primitives'][0]['attributes'].items()}, 'I': acc(m['primitives'][0]['indices']).reshape(-1, 3)} for m in J['meshes']}
def mesh(name, d, glass):
    me = bpy.data.meshes.new(name); P = d['POSITION'] @ C2.T; F = d['I']; me.vertices.add(len(P)); me.vertices.foreach_set('co', P.astype(np.float32).ravel()); me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel()); me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(len(F), dtype=np.int32) * 3)
    ly = np.round(d['TEXCOORD_1'][F[:, 0], 0]).astype(int); u = sorted(set(ly.tolist())); [me.materials.append(material(l, glass)) for l in u]; me.polygons.foreach_set('material_index', np.array([u.index(x) for x in ly], np.int32)); me.update(calc_edges=True)
    for n, ar, t in (('uv0', d['TEXCOORD_0'], 'FLOAT_VECTOR'), ('uv1', d['TEXCOORD_1'], 'FLOAT_VECTOR')): at = me.attributes.new(n, t, 'POINT'); at.data.foreach_set('vector', np.c_[ar, np.zeros(len(ar))].astype(np.float32).ravel())
    at = me.attributes.new('col', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', (d['COLOR_0'] / 255).astype(np.float32).ravel()); me.normals_split_custom_set_from_vertices((d['NORMAL'] @ C2.T).astype(np.float32)); return me
CM = Matrix([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]])
def put(name, x=0., z=0., yaw=0., y=0.):
    G, J = load(name), json.load(open(CITY + name + '.json')); me = {}; W = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(yaw), 4, 'Y')
    hid = tuple(k for k in os.environ.get('HIDE', '').split(',') if k)
    for p in J['pieces']:
        if hid and p['p'].startswith(hid): continue
        pr = J['protos'][p['p']]; q = p.get('q', [0, 0, 0, 1]); M = W @ Matrix.Translation(p['t']) @ Quaternion((q[3], q[0], q[1], q[2])).to_matrix().to_4x4()
        L_ = [(c['mesh'], c['pos']) for c in pr['chunks']] if MODE == 'chunks' and pr['chunks'] else [(pr['mesh'], (0, 0, 0))]
        for nm, off in L_:
            if nm not in me: me[nm] = mesh(nm, G[nm], pr['kind'] == 'glass')
            o = bpy.data.objects.new(nm, me[nm]); T = Matrix.Translation([v * 1.35 for v in off]) if MODE == 'chunks' else Matrix.Translation(off); o.matrix_world = CM @ (M @ T) @ CM.inverted(); S.collection.objects.link(o)
for s in AS.split('+'):
    n, _, r = s.partition('@'); r = [float(v) for v in r.split(',')] if r else []; put(n, *r)
g = bpy.data.meshes.new('g'); g.from_pydata([(-200, -200, 0), (200, -200, 0), (200, 200, 0), (-200, 200, 0)], [], [(0, 1, 2, 3)]); o = bpy.data.objects.new('g', g); S.collection.objects.link(o); m = bpy.data.materials.new('gr'); m.use_nodes = True; T = m.node_tree; P = T.nodes['Principled BSDF']; P.inputs['Base Color'].default_value = (.035, .037, .04, 1); n = T.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = .35; n.inputs['Detail'].default_value = 6; r = T.nodes.new('ShaderNodeMapRange'); r.inputs[1].default_value = .42; r.inputs[2].default_value = .6; r.inputs[3].default_value = .06; r.inputs[4].default_value = .5; c = T.nodes.new('ShaderNodeTexCoord'); T.links.new(c.outputs['Object'], n.inputs[0]); T.links.new(n.outputs[0], r.inputs[0]); T.links.new(r.outputs[0], P.inputs['Roughness']); g.materials.append(m)
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; T = w.node_tree; bg = T.nodes['Background']; tc = T.nodes.new('ShaderNodeTexCoord'); sx = T.nodes.new('ShaderNodeSeparateXYZ'); rm = T.nodes.new('ShaderNodeValToRGB'); T.links.new(tc.outputs['Generated'], sx.inputs[0]); T.links.new(sx.outputs[2], rm.inputs[0]); e = rm.color_ramp.elements; e[0].position = 0; e[0].color = (.62, .4, .3, 1); e[1].position = .9; e[1].color = (.07, .12, .24, 1); q = e.new(.12); q.color = (.4, .38, .42, 1); q = e.new(.35); q.color = (.16, .22, .36, 1); T.links.new(rm.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = .75 if MODE != 'day' else 2.4
sun = bpy.data.lights.new('s', 'SUN'); sun.energy = .5; sun.color = (1, .62, .4); sun.angle = .3; so = bpy.data.objects.new('s', sun); so.rotation_euler = (math.radians(72), 0, math.radians(-60)); S.collection.objects.link(so)
P3 = lambda s: Vector([float(v) for v in s.split(',')]); cv, lv = CM.to_3x3() @ P3(CAM), CM.to_3x3() @ P3(LOOK); cd = bpy.data.cameras.new('c'); cd.lens = float(FOC); co = bpy.data.objects.new('c', cd); co.location = cv; co.rotation_euler = (lv - cv).to_track_quat('-Z', 'Y').to_euler(); S.collection.objects.link(co); S.camera = co
W_, H_ = map(int, RES.split('x')); S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = SPP if MODE in ('lit', 'chunks', 'day') else 4; S.cycles.use_denoising = MODE in ('lit', 'chunks', 'day'); S.cycles.max_bounces = 5; S.cycles.transparent_max_bounces = 12; S.render.resolution_x, S.render.resolution_y = W_, H_; S.view_settings.view_transform = 'AgX' if MODE in ('lit', 'chunks', 'day') else 'Raw'; S.view_settings.exposure = .9 if MODE in ('lit', 'chunks', 'day') else 0; S.render.image_settings.file_format = 'JPEG'; S.render.image_settings.quality = 90; S.render.filepath = OUT; os.makedirs(os.path.dirname(OUT) or '.', exist_ok=True); bpy.ops.render.render(write_still=True); print('写出', OUT)
