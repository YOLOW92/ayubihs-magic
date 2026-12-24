"""榉树叶子和树皮。在 sim 上用 Blender 跑：tools/gpu.sh blender city-leaf assets-src/skyline/build_leaf.py，再 --pack 拼图。
做法：先画一张真叶子的贴图（锯齿边、羽状叶脉、斑点、虫眼），贴到会卷会折的叶片网格上，几十片长成一根小枝，正交相机分三遍渲（固有色、朝向、每片叶子的编号），拼成 2x2 图集。
输出 leaf_c（颜色 + 透明）、leaf_n（r g = 法线，b = 每片叶子的随机数，a = 叶梗离枝条多远……不用，恒 1）、bark（颜色 + 高度）"""
import sys, os, math, numpy as np
OUT = os.environ.get('OUT', '.')
S = 1024
def noise2(n, base, oct_, rng, gain=.55):
    o = np.zeros((n, n)); amp = 1.; tot = 0
    for k in range(oct_):
        c = base << k
        if c > n: break
        g = rng.random((c, c)); t = np.arange(n)/n*c; i = t.astype(int); f = t-i; f = f*f*(3-2*f); j = (i+1) % c
        a = g[np.ix_(i, i)]*(1-f)[None]+g[np.ix_(i, j)]*f[None]; b = g[np.ix_(j, i)]*(1-f)[None]+g[np.ix_(j, j)]*f[None]
        o += amp*(a*(1-f)[:, None]+b*f[:, None]); tot += amp; amp *= gain
    return o/tot
def leaf_tex(path, seed):
    """一片榉树叶，叶尖朝上，512 宽 1024 高。r g b = 明度系数和发黄、发褐的程度编码在颜色里，a = 外形"""
    W, H = 512, 1024; rng = np.random.default_rng(seed); y, x = np.mgrid[0:H, 0:W]; v = 1-(y+.5)/H; u = (x+.5)/W*2-1
    hw = np.sin(np.pi*np.clip(v, 0, 1)**.72)**.9*(1-.18*v)*.86; hw = np.where(v > .9, hw*.8+.0, hw)   # 半宽：下圆上尖
    t = v*17+np.abs(u)*2.2; saw = (t-np.floor(t)); hw2 = hw*(1-.13*saw**1.2*np.clip((v-.06)*8, 0, 1))
    al = np.clip((hw2-np.abs(u))*W*.35+.5, 0, 1); al[(v < .012) | (v > .988)] = 0
    # 侧脉：左右对生偏一点，往叶尖弯，走到齿尖
    side = np.where(u > 0, 0, .5); q = v*9.5-np.abs(u)*1.9-np.abs(u)**2*1.2+side; d = np.abs(q-np.round(q)); vein = np.exp(-(d/.055)**2)*np.clip(1.1-np.abs(u)/np.maximum(hw, .05), 0, 1); mid = np.exp(-(u/(.030*(1.25-v)))**2)
    n1 = noise2(1024, 4, 6, rng)[:H, :W]; n2 = noise2(1024, 24, 4, rng)[:H, :W]; cell = noise2(1024, 64, 3, rng)[:H, :W]
    edge = np.clip(1-(hw-np.abs(u))/.22, 0, 1); brown = np.clip((edge*.8+n1*1.3-1.05)*3, 0, 1); spot = np.clip((n2-.70)*14, 0, 1)
    lum = (.80+.34*n1)*(1-.10*(cell-.5))*(1-.16*np.clip(.12-d, 0, 1)/.12*(1-vein)); lum = lum+.30*vein+.42*mid
    rgb = np.stack([lum, lum*(1-.16*spot-.10*brown), np.clip(brown*.75+spot*.5, 0, 1)], -1)
    hole = noise2(1024, 9, 2, rng)[:H, :W]; al = al*(1-np.clip((hole-.90)*60, 0, 1)*np.clip((.8-edge)*4, 0, 1))
    import bpy; im = bpy.data.images.new('leaf%d' % seed, W, H, alpha=True, float_buffer=True); im.colorspace_settings.name = 'Non-Color'; im.alpha_mode = 'CHANNEL_PACKED'; im.pixels.foreach_set(np.concatenate([rgb, al[..., None]], -1)[::-1].astype(np.float32).ravel()); im.update(); im.pack(); return im
def spray(rng, big):
    """长一根小枝。返回叶片列表 [(基点, 朝叶尖, 面法线, 长, 编号, 卷)] 和枝条折线 [(点列, 半径)]。单位：整格 = 1"""
    leaves, twigs = [], []
    def shoot(p, a, L, r, dep):
        n = max(4, int(L/.052)); pts = [np.array(p, float)]; ang = a; z = 0
        for i in range(n):
            ang += rng.normal(0, .055)+(-.012 if dep else 0)*np.sign(math.sin(ang)); z += rng.normal(0, .012); q = pts[-1]+np.array([math.sin(ang), math.cos(ang), 0])*L/n; q[2] = z; pts.append(q); s = 1 if i % 2 else -1; f = (i+1)/n
            if i >= (2 if dep == 0 else 0) and rng.random() < .95:
                la = ang+s*rng.uniform(.65, 1.15); sz = (.128+.045*math.sin(math.pi*min(1, f*.9+.1)))*rng.uniform(.72, 1.18)*(.86 if f > .9 else 1)
                tilt = rng.normal(0, .55); roll = rng.normal(0, .55); d = np.array([math.sin(la)*math.cos(tilt), math.cos(la)*math.cos(tilt), math.sin(tilt)]); s_ = np.array([math.cos(la), -math.sin(la), 0]); nn = np.cross(s_, d); nn = nn*math.cos(roll)+s_*math.sin(roll); leaves.append((q+np.array([0, 0, rng.normal(0, .02)]), d, nn/np.linalg.norm(nn), sz, rng.random(), rng.uniform(.1, 1.)))
            if dep < 2 and i > 0 and i < n-1 and rng.random() < (.62 if dep == 0 else .16): shoot(q, ang+s*rng.uniform(.5, .95), L*(1-f*.72)*rng.uniform(.42, .66), r*.55, dep+1)
        la = ang; leaves.append((pts[-1], np.array([math.sin(la), math.cos(la), 0.]), np.array([0, 0, 1.]), .15*rng.uniform(.8, 1.1), rng.random(), .4)); twigs.append((np.array(pts), r))
    shoot((0, -.985, 0), rng.normal(0, .06), 1.62 if big else 1.45, .0085, 0); return leaves, twigs
PAL = np.array([[.052, .085, .016], [.080, .112, .018], [.125, .135, .022], [.215, .165, .026], [.300, .165, .026], [.260, .098, .022], [.165, .062, .022]])  # 线性：深绿 → 橄榄 → 黄 → 橙褐
def render():
    import bpy
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 24; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 2; sc.cycles.transparent_max_bounces = 64; sc.cycles.filter_width = 1.1; sc.render.resolution_x = sc.render.resolution_y = S; sc.render.film_transparent = True; sc.view_settings.view_transform = 'Raw'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '16'
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.; cam.location = (0, 0, 5); sc.collection.objects.link(cam); sc.camera = cam
    ims = [leaf_tex('', s) for s in (1, 2, 3)]
    def mat(kind, im=None):
        m = bpy.data.materials.new(kind); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); N = lambda k, **a: t.nodes.new(k); L = t.links.new; out = N('ShaderNodeOutputMaterial'); em = N('ShaderNodeEmission')
        ca = N('ShaderNodeVertexColor'); ca.layer_name = 'tint'; cr = N('ShaderNodeVertexColor'); cr.layer_name = 'rid'
        if im:
            tx = N('ShaderNodeTexImage'); tx.image = im; tx.interpolation = 'Cubic'; sp = N('ShaderNodeSeparateColor'); L(tx.outputs['Color'], sp.inputs[0])
        if kind.startswith('col'):
            if im:
                mu = N('ShaderNodeMix'); mu.data_type = 'RGBA'; mu.inputs[7].default_value = (.12, .050, .018, 1); L(sp.outputs[2], mu.inputs[0]); L(ca.outputs['Color'], mu.inputs[6]); sc_ = N('ShaderNodeVectorMath'); sc_.operation = 'SCALE'; L(mu.outputs[2], sc_.inputs[0]); 
                ao = N('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = .16; ao.samples = 8; mm = N('ShaderNodeMath'); mm.operation = 'MULTIPLY'; ma = N('ShaderNodeMath'); ma.operation = 'MULTIPLY_ADD'; ma.inputs[1].default_value = .62; ma.inputs[2].default_value = .38; L(ao.outputs['AO'], ma.inputs[0]); L(ma.outputs[0], mm.inputs[0]); L(sp.outputs[0], mm.inputs[1]); L(mm.outputs[0], sc_.inputs['Scale']); L(sc_.outputs[0], em.inputs[0])
            else: em.inputs[0].default_value = (.055, .040, .028, 1)
        elif kind.startswith('nor'):
            g = N('ShaderNodeNewGeometry'); b = N('ShaderNodeBump'); b.inputs['Strength'].default_value = .5; b.inputs['Distance'].default_value = .004
            if im: L(sp.outputs[0], b.inputs['Height'])
            bf = N('ShaderNodeVectorMath'); bf.operation = 'SCALE'; f = N('ShaderNodeMath'); f.operation = 'MULTIPLY_ADD'; f.inputs[1].default_value = -0.; f.inputs[2].default_value = 1; L(g.outputs['Backfacing'], f.inputs[0]); L((b if im else g).outputs['Normal'], bf.inputs[0]); L(f.outputs[0], bf.inputs['Scale']); h = N('ShaderNodeVectorMath'); h.operation = 'MULTIPLY_ADD'; h.inputs[1].default_value = (.5, .5, .5); h.inputs[2].default_value = (.5, .5, .5); L(bf.outputs[0], h.inputs[0]); L(h.outputs[0], em.inputs[0])
        else: L(cr.outputs['Color'], em.inputs[0])
        if im: mx = N('ShaderNodeMixShader'); tr = N('ShaderNodeBsdfTransparent'); gt = N('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = .5; L(tx.outputs['Alpha'], gt.inputs[0]); L(gt.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(em.outputs[0], mx.inputs[2]); L(mx.outputs[0], out.inputs[0])
        else: L(em.outputs[0], out.inputs[0])
        return m
    M = {k: [mat(k+str(i), im) for i, im in enumerate(ims)]+[mat(k+'t')] for k in ('col', 'nor', 'rid')}
    for k in range(4):
        rng = np.random.default_rng(100+k*7); LV, TW = spray(rng, k % 2 == 0); obs = []; groups = {0: [], 1: [], 2: []}
        for lf in LV: groups[int(rng.integers(0, 3))].append(lf)
        nx, ny = 6, 12
        for gi, G in groups.items():
            V, F, UV, T, R = [], [], [], [], []
            for p, d, n, sz, rid, curl in G:
                s = np.cross(d, n); o = len(V); tint = PAL[min(6, max(0, int(rng.normal(2.3, 1.55)+.5)))]*rng.uniform(.75, 1.25); stem = d*sz*.09
                for j in range(ny+1):
                    b = j/ny
                    for i in range(nx+1):
                        a = i/nx*2-1; fold = abs(a)*.16*(.5+curl); bend = -(b**2)*.24*curl*sz; wav = .012*math.sin(b*9+rid*20+a*2)*sz*4*abs(a)
                        V.append(p+stem+d*sz*b*(1-.05*curl)+s*a*sz*.25+n*(fold*sz*.32+bend+wav)); UV.append((i/nx, b)); T.append(tint); R.append((rid, rid, rid))
                for j in range(ny):
                    for i in range(nx): q = o+j*(nx+1)+i; F.append((q, q+1, q+nx+2, q+nx+1))
            me = bpy.data.meshes.new('l'); me.from_pydata([tuple(v) for v in V], [], F); uv = me.uv_layers.new(name='uv'); ca = me.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT'); cr = me.color_attributes.new('rid', 'FLOAT_COLOR', 'POINT')
            ca.data.foreach_set('color', np.concatenate([np.array(T), np.ones((len(T), 1))], 1).astype(np.float32).ravel()); cr.data.foreach_set('color', np.concatenate([np.array(R), np.ones((len(R), 1))], 1).astype(np.float32).ravel())
            li = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', li); uv.data.foreach_set('uv', np.array(UV)[li].astype(np.float32).ravel()); me.polygons.foreach_set('use_smooth', [True]*len(F)); ob = bpy.data.objects.new('l', me); sc.collection.objects.link(ob); obs.append((ob, gi))
        V, F = [], []
        for pts, r in TW:
            for j, p in enumerate(pts):
                e = pts[min(j+1, len(pts)-1)]-pts[max(j-1, 0)]; e /= np.linalg.norm(e); a = np.cross(e, [0, 0, 1.]); a /= np.linalg.norm(a)+1e-9; b = np.cross(e, a); rr = r*(1-.6*j/len(pts))
                for q in range(6): V.append(p+(a*math.cos(q*1.0472)+b*math.sin(q*1.0472))*rr)
                if j: F += [(len(V)-12+q, len(V)-12+(q+1) % 6, len(V)-6+(q+1) % 6, len(V)-6+q) for q in range(6)]
        for p, d, n, sz, rid, curl in LV:   # 叶柄
            o = len(V); s = np.cross(d, n); V += [p-s*.002, p+s*.002, p+d*sz*.12+s*.0014, p+d*sz*.12-s*.0014]; F.append((o, o+1, o+2, o+3))
        me = bpy.data.meshes.new('t'); me.from_pydata([tuple(v) for v in V], [], F); me.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT'); me.color_attributes.new('rid', 'FLOAT_COLOR', 'POINT'); me.polygons.foreach_set('use_smooth', [True]*len(F)); ob = bpy.data.objects.new('t', me); sc.collection.objects.link(ob); obs.append((ob, 3))
        for ps in ('col', 'nor', 'rid'):
            for ob, gi in obs: ob.data.materials.clear(); ob.data.materials.append(M[ps][gi])
            sc.render.filepath = f'{OUT}/{ps}{k}.exr'; bpy.ops.render.render(write_still=True)
        # 存成 npy，拼图那一步不用读 exr
        for ps in ('col', 'nor', 'rid'):
            im = bpy.data.images.load(f'{OUT}/{ps}{k}.exr'); im.colorspace_settings.name = 'Non-Color'; a = np.empty(S*S*4, np.float32); im.pixels.foreach_get(a); np.save(f'{OUT}/{ps}{k}.npy', a.reshape(S, S, 4)[::-1].astype(np.float16)); os.remove(f'{OUT}/{ps}{k}.exr')
        for ob, _ in obs: bpy.data.objects.remove(ob)
        print('枝', k, len(LV), '片叶')
def pack():
    from PIL import Image
    from scipy import ndimage as nd
    C = np.zeros((2*S, 2*S, 4)); N = np.zeros((2*S, 2*S, 3))
    for k in range(4):
        c, n, r = [np.load(f'{OUT}/{p}{k}.npy').astype(np.float64) for p in ('col', 'nor', 'rid')]; a = np.clip(c[..., 3], 0, 1); A = np.maximum(a, 1e-3)[..., None]
        rgb, nn, rr = c[..., :3]/A, n[..., :3]/A, r[..., :1]/A
        # 透明处用最近的叶色填满，缩小时才不会混进黑边
        ix = nd.distance_transform_edt(a < .6, return_distances=False, return_indices=True); rgb, nn, rr = [q[ix[0], ix[1]] for q in (rgb, nn, rr)]
        a[:3] = a[-1:] = 0; a[:, :3] = a[:, -3:] = 0
        srgb = np.where(rgb <= .0031308, rgb*12.92, 1.055*np.clip(rgb, 1e-6, 1)**(1/2.4)-.055); y, x = (k//2)*S, (k % 2)*S; C[y:y+S, x:x+S] = np.concatenate([srgb, a[..., None]], -1); N[y:y+S, x:x+S] = np.concatenate([nn[..., :2], rr], -1)
    Image.fromarray((np.clip(C, 0, 1)*255+.5).astype(np.uint8)).save(OUT+'/leaf_c.webp', quality=88, method=6, exact=True, alpha_quality=95); Image.fromarray((np.clip(N, 0, 1)*255+.5).astype(np.uint8)).save(OUT+'/leaf_n.webp', quality=90, method=6)
    bg = Image.new('RGB', (2*S, 2*S), (150, 165, 190)); im = Image.fromarray((np.clip(C, 0, 1)*255+.5).astype(np.uint8)); bg.paste(im, (0, 0), im); bg.save(OUT+'/look.jpg', quality=90); print('覆盖', C[..., 3].mean())
    # 树皮：榉树皮灰褐、细密的横向皮孔，老皮成片剥落露出橙褐色。512 x 1024 平铺
    n = 1024; rng = np.random.default_rng(5); a1, a2, a3 = noise2(n, 3, 7, rng), noise2(n, 8, 6, rng), noise2(n, 32, 4, rng)
    y, x = np.mgrid[0:n, 0:n]; lent = np.zeros((n, n))
    for _ in range(900):
        cx, cy, w, h = rng.integers(0, n), rng.integers(0, n), rng.uniform(8, 34), rng.uniform(1.5, 3.4); dx = (x[cy-6 if cy > 6 else 0:cy+7, :]-cx+n/2) % n-n/2; ys = slice(max(0, cy-6), cy+7); dy = y[ys]-cy; lent[ys] = np.maximum(lent[ys], np.exp(-(dx/w)**2-(dy/h)**2))
    ridge = np.abs(a2*2-1); fl = np.clip((a1-.56)*22, 0, 1); lip = np.clip(1-np.abs(a1-.56)*48, 0, 1)
    h = .5+.30*(a3-.5)-.22*fl+.10*lip+.22*lent-.10*np.exp(-(ridge/.05)**2); grey = np.array([.175, .160, .140]); warm = np.array([.235, .135, .078]); col = grey*(1-fl[..., None])+warm*fl[..., None]; col = col*(.62+.76*a3[..., None])*(1-.45*lip[..., None])*(1+.5*lent[..., None])*(.7+.6*a2[..., None])
    srgb = 1.055*np.clip(col, 1e-6, 1)**(1/2.4)-.055; Image.fromarray((np.clip(np.concatenate([srgb, h[..., None]], -1), 0, 1)*255+.5).astype(np.uint8)).save(OUT+'/bark.webp', quality=88, method=6, exact=True, alpha_quality=92)
if '--pack' in sys.argv: pack()
else: render()
