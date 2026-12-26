"""穿好衣服的整个人（高模、原来的材质）：blender -b --python ren.py -- 出图名 [--cam 名:方位角:看的高度:取景高:镜头高,…] [--size 900x1100] [--morph 名=量,…] [--look 左右度,上下度] [--spp 128] [--cloth 目录|场景] [--hide 件,…] [--exp 0]
脸、头发、项圈直接用原文件里的网格和节点材质，换底色图、发色、眼睛；衣服和身体走 wear_render.py 的 item()。"""
import bpy, sys, os, json, math, subprocess, numpy as np
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; opt = dict(cam='front:0:1.50:.52:1.52', size='900x1100', morph='', look='0,0', spp='128', cloth='/content/gal/sel/cloth/|top.json', hide='', exp='0', light='face', lod='', pose='stand'); name = a[0]
for i in range(1, len(a), 2): opt[a[i][2:]] = a[i + 1]
CW, CS = opt['cloth'].split('|'); O = '/content/gal/sel/'; os.environ['GALW'] = CW; G = '/content/try/assets-src/character/gal/'; blend = '/content/real/a/selunae/s.blend'
sys.argv = ['x', '--', CS, 'x', '--pose', opt['pose']]; RK = opt['pose'] == 'rest'; src = open(G + 'wear_render.py').read().split("skip = opt['skip']")[0]; ns = dict(__file__=G + 'wear_render.py', __name__='wr'); exec(compile(src, 'wr', 'exec'), ns); sc = ns['sc']; item = ns['item']
sm = lambda t: (lambda t: t * t * (3 - 2 * t))(np.clip(t, 0, 1)); Z = np.load(O + 'fit.npz'); tone = np.load(O + 'tone.npz'); B3 = lambda v: np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1)
# ---------- 身体和衣服 ----------
HID = opt['hide'].split(','); SKIN = (tone['face'] * .55 + tone['neck'] * .45) * [1.10, 1.15, 1.18]
for k, it in enumerate([] if opt['lod'] else ns['SC']['items']):
    n = it['name']
    if n in ('dhead', 'dneck') or n in HID: continue
    if n == 'skin':
        z = dict(np.load(CW + it['npz'], allow_pickle=True)); c = z['c'].astype(float); u = np.unique(z['f'][z['vis'].astype(bool)]); m = np.median(c[u], 0); z['c'] = np.clip(SKIN * (c / m) ** .55, 0, 1); np.savez(O + 'body_c.npz', **z); it = {**it, 'npz': os.path.relpath(O + 'body_c.npz', CW), 'rough': .5, 'sss': .6, 'spec': .4}
    item(k, it); ob = sc.collection.objects[-1]; ob.name = n
    if n == 'skin': I = ob.data.materials[0].node_tree.nodes['Principled BSDF'].inputs; I['Subsurface Scale'].default_value = .003; I['Subsurface Radius'].default_value = (1, .35, .2)
# ---------- 头 ----------
if not opt['lod']:
    with bpy.data.libraries.load(blend) as (A, L): L.objects = ['Selunae Body']
    o = L.objects[0]; sc.collection.objects.link(o); o.parent = None; o.modifiers.clear(); o.animation_data_clear(); o.shape_key_clear(); o.matrix_world = o.matrix_world.Identity(4); me = o.data
    v = Z['v'].astype(float).copy(); mn = [str(x) for x in Z['mn']]
    MIX = dict(blink=dict(eyeBlink=1.), smile=dict(mouthSmile=.62, cheekSquint=.55, eyeSquint=.35, mouthDimple=.15), angry=dict(browDown=.9, noseSneer=.35, eyeSquint=.45, mouthPress=.45), open=dict(jawOpen=.55, mouthFunnel=.10, eyeWide=.3))
    def morphed(txt):      # 'smile=1;blink=.3'：先认四组合好的表情，再认原来的名字
        x = Z['v_rest' if RK else 'v'].astype(float).copy()
        for q in [q for q in txt.split(';') if q]:
            k, w = q.split('=')
            for k2, w2 in MIX.get(k, {k: 1.}).items(): [x.__iadd__(Z['md_rest' if RK else 'md'][i] * float(w) * w2) for i, n in enumerate(mn) if n in (k2, k2 + 'Left', k2 + 'Right')]
        return x
    v = morphed(opt['morph']); KEEP = np.where(~Z['drop'])[0]
    me.vertices.foreach_set('co', B3(v).astype(np.float32).ravel())
    try: bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.mesh.customdata_custom_splitnormals_clear()
    except Exception as e: print('法线', e)
    import bmesh; bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.where(Z['drop'])[0]], context='VERTS'); bm.to_mesh(me); bm.free(); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.update()
    im = bpy.data.images.load(O + 'skin_c.png'); im.colorspace_settings.name = 'sRGB'
    for ng in bpy.data.node_groups:
        for n in ng.nodes:
            if n.type == 'TEX_IMAGE' and n.image and n.image.name.startswith('Girl Colour'): n.image = im
    PK = json.loads(os.environ.get('PINK', '[[0.86,0.42,0.50],[0.70,0.24,0.33]]'))      # 发梢樱花粉、发根玫瑰粉（线性）
    for mt in bpy.data.materials:
        if mt.name.startswith('Hair') and mt.use_nodes:
            for n in mt.node_tree.nodes:
                if n.type == 'GROUP' and 'Gradiant A' in n.inputs: n.inputs['Gradiant A'].default_value = (*PK[0], 1); n.inputs['Gradiant B'].default_value = (*PK[1], 1); n.inputs['Metallic'].default_value = float(os.environ.get('HMET', .55)); n.inputs['Roughness'].default_value = float(os.environ.get('HRGH', .5)); n.inputs['Coat Weight'].default_value = .06      # 头顶掠射处不再反出几点白
# ---------- 眼睛：自己画的虹膜贴在球上，外面一层角膜 ----------
def eyes():
    im = bpy.data.images.load(O + 'eye_c.png'); lx, ly = [math.radians(float(x)) for x in opt['look'].split(',')]; Rh = np.eye(3) if RK else Z['Rh']; r = float(Z['eye_r'][0])
    nl = 48; nr = 40; th = np.pi * (np.arange(nr + 1) / nr) ** 1.25; ph = 2 * np.pi * np.arange(nl) / nl; P = np.stack([np.outer(np.sin(th), np.cos(ph)), np.outer(np.sin(th), np.sin(ph)), np.outer(np.cos(th), np.ones(nl))], -1).reshape(-1, 3); uv = P[:, :2] / (np.linalg.norm(P[:, :2], axis=1, keepdims=True) + 1e-9) * (np.repeat(th, nl)[:, None] / np.pi) * .5 + .5; F = [(i * nl + j, (i + 1) * nl + j, (i + 1) * nl + (j + 1) % nl, i * nl + (j + 1) % nl) for i in range(nr) for j in range(nl)]
    R = np.array([[math.cos(lx), 0, math.sin(lx)], [0, 1, 0], [-math.sin(lx), 0, math.cos(lx)]]) @ np.array([[1, 0, 0], [0, math.cos(ly), -math.sin(ly)], [0, math.sin(ly), math.cos(ly)]])
    for k, c in enumerate(Z['eye_rest' if RK else 'eye']):
        for part in (0, 1):
            t = np.repeat(th, nl); ti = .45      # 虹膜半角（弧度）
            rr = np.ones(len(P)) if part == 0 else 1.002 + .045 * sm((ti * 1.12 - t) / (ti * 1.0))
            if part == 0: rr = 1 - .10 * sm((ti - t) / .10) * (t < ti)      # 虹膜往里凹一点，角膜在外面折射
            q = (P * r * rr[:, None]) @ R.T @ Rh + c; m = bpy.data.meshes.new('eye'); m.from_pydata(B3(q).tolist(), [], F if part == 0 else [f for i, f in enumerate(F) if i < nl * 22]); m.polygons.foreach_set('use_smooth', [True] * len(m.polygons)); u = m.uv_layers.new(name='uv'); li = np.empty(len(m.loops), int); m.loops.foreach_get('vertex_index', li); u.data.foreach_set('uv', uv[li].astype(np.float32).ravel()); ob = bpy.data.objects.new('eye%d%d' % (k, part), m); sc.collection.objects.link(ob); mt = bpy.data.materials.new('eye'); mt.use_nodes = True; N = mt.node_tree; b = N.nodes['Principled BSDF'].inputs; m.materials.append(mt)
            if part == 0: tx = N.nodes.new('ShaderNodeTexImage'); tx.image = im; N.links.new(tx.outputs[0], b['Base Color']); b['Roughness'].default_value = .5; b['Specular IOR Level'].default_value = .1
            else: b['Transmission Weight'].default_value = 1; b['Roughness'].default_value = .0; b['IOR'].default_value = 1.33; b['Base Color'].default_value = (1, 1, 1, 1); ob.visible_shadow = False
if not opt['lod']: eyes()
else: exec(open(O + 'src/lod_view.py').read())
# ---------- 光和镜头 ----------
wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; bg = wd.node_tree.nodes['Background'].inputs; bg[0].default_value = (.75, .80, .90, 1); bg[1].default_value = .5
rig = bpy.data.objects.new('rig', None); sc.collection.objects.link(rig)
def area(p, at, size, e, col): l = bpy.data.lights.new('a', 'AREA'); l.size = size; l.energy = e; l.color = col; q = bpy.data.objects.new('a', l); sc.collection.objects.link(q); q.location = p; q.rotation_euler = (Vector(at) - Vector(p)).to_track_quat('-Z', 'Y').to_euler(); q.parent = rig
full = opt['light'] == 'full'
if full:      # 无缝背景：地面往后卷上去，跟着镜头转
    pr = [(-9, 0)] + [(3 + 3 * math.sin(t), 3 - 3 * math.cos(t)) for t in np.linspace(0, math.pi / 2, 24)] + [(6, 14)]; gp = bpy.data.meshes.new('g'); gp.from_pydata([(x, y, z) for y, z in pr for x in (-30, 30)], [], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(pr) - 1)]); gp.polygons.foreach_set('use_smooth', [True] * len(gp.polygons)); go = bpy.data.objects.new('g', gp); sc.collection.objects.link(go); gm = bpy.data.materials.new('g'); gm.use_nodes = True; gb = gm.node_tree.nodes['Principled BSDF'].inputs; gb['Base Color'].default_value = (.40, .42, .46, 1); gb['Roughness'].default_value = .9; gp.materials.append(gm)
hc = Vector((0, 0, 1.55 if not full else 1.0)); k = 1. if not full else 3.0
for p, s, e, c in (((-.9, -1.5, .8), .9, 30, (1, .95, .9)), ((1.3, -1.2, .1), 1.3, 9, (.9, .95, 1)), ((.7, 1.4, 1.0), .7, 30, (1, 1, 1)), ((.1, -1.6, .25), .18, 3, (1, 1, 1))): area(hc + Vector(p) * k, hc, s * k, e * k * k * (1 if not full else .9), c)
if full: area((-1.2, -3.6, .7), (0, 0, .45), 1.8, 60, (1, .98, .95))
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.sensor_fit = 'VERTICAL'; cam.data.clip_start = .05
sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = int(opt['spp']); cy.use_denoising = True; cy.max_bounces = 8; cy.transparent_max_bounces = 128; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .03; sc.render.use_persistent_data = True
import importlib.util as iu; g_ = iu.spec_from_file_location('g', O + 'src/gpu.py'); m_ = iu.module_from_spec(g_); g_.loader.exec_module(m_); m_.use(sc)
cy.denoiser = 'OPENIMAGEDENOISE'
sc.render.resolution_x, sc.render.resolution_y = [int(x) for x in opt['size'].split('x')]; sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = float(opt['exp']); sc.render.image_settings.file_format = 'PNG'; fs = []
for q in opt['cam'].split(','):
    n, az, ty, span, cyh, mo = (q.split(':') + [opt['morph']])[:6];
    if not opt['lod']: me.vertices.foreach_set('co', B3(morphed(mo))[KEEP].astype(np.float32).ravel()); me.update()
    else: lodmorph(mo)
    az = math.radians(float(az)); ty, span, cyh = float(ty), float(span), float(cyh); D = max(1.5, span * 3.2); at = Vector((0, .0, ty)); cam.data.angle = 2 * math.atan(span / 2 / D); cam.location = (math.sin(az) * D, -math.cos(az) * D, cyh); cam.rotation_euler = (at - cam.location).to_track_quat('-Z', 'Y').to_euler(); rig.rotation_euler = (0, 0, az * (.6 if not full else 1))
    if full: go.rotation_euler = (0, 0, az)
    
    sc.render.filepath = f'{O}out/{name}_{n}.png'; bpy.ops.render.render(write_still=True); fs.append(sc.render.filepath)
subprocess.run(['montage', *fs, '-tile', 'x1', '-geometry', '+2+2', '-quality', '93', f'{O}out/{name}.jpg'], check=True); print('好了', name)
