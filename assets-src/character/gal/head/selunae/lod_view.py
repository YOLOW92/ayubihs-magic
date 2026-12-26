# 由 ren.py --lod 目录 调用：把导出的游戏模型（gal.json gal.bin 和贴图，立裁姿势）整个摆出来，颜色照运行时的写法，和高模并排看
D_ = opt['lod']; J = json.load(open(D_ + 'gal.json')); BB = open(D_ + 'gal.bin', 'rb').read(); DT = dict(f4='<f4', i1='i1', u1='u1', i2='<i2', u2='<u2', u4='<u4'); MX = dict(i1=127, u1=255, i2=32767, u2=65535)
def att(m, k): q = J['meshes'][m]['attr'][k]; x = np.frombuffer(BB, DT[q['type']], q['n'], q['off']); x = x.astype(float) / MX[q['type']] if q['norm'] else x; return x.reshape(-1, q['size']) if q['size'] > 1 else x
def tex(N, f, nc=False): t = N.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(D_ + f); t.image.colorspace_settings.name = 'Non-Color' if nc else 'sRGB'; return t
for m in ('coat', 'skin', 'gear', 'hair'):
    x = att(m, 'position').astype(float) + [0, J['sole'], 0]; F = att(m, 'index').astype(int).reshape(-1, 3); me = bpy.data.meshes.new(m); HZ = np.load(D_ + 'hair.npz') if m == 'hair' and os.path.exists(D_ + 'hair.npz') else None
    if HZ is not None: x, F = HZ['v'], HZ['f']
    me.from_pydata(B3(x).tolist(), [], F.tolist()); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); (me.normals_split_custom_set_from_vertices(B3(att(m, 'normal')[:, :3]).tolist()) if m != 'hair' else 0);      # 头发的法线是整团外形的，离线渲发片会发黑，这里不用
    li = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', li); ob = bpy.data.objects.new(m, me); SKM = (me, x) if m == 'skin' else globals().get('SKM'); sc.collection.objects.link(ob); mt = bpy.data.materials.new(m); mt.use_nodes = True; me.materials.append(mt); N = mt.node_tree; L_ = N.links.new; b = N.nodes['Principled BSDF'].inputs
    def pcol(n, c): a_ = me.color_attributes.new(n, 'FLOAT_COLOR', 'POINT'); a_.data.foreach_set('color', np.hstack([c, np.ones((len(c), 1))]).astype(np.float32).ravel()); v = N.nodes.new('ShaderNodeVertexColor'); v.layer_name = n; return v.outputs[0]
    if m != 'gear': u = me.uv_layers.new(name='uv'); q = att(m, 'uv') * [1, -1] + [0, 1] if HZ is None else HZ['uv']; u.data.foreach_set('uv', q[li].astype(np.float32).ravel())
    if m == 'coat': L_(tex(N, 'gal_c.webp').outputs[0], b['Base Color']); b['Roughness'].default_value = .8; nt = tex(N, 'gal_n.webp', True)
    if m == 'skin':
        t = tex(N, 'gal_skin.webp'); L_(t.outputs[0], b['Base Color']); L_(t.outputs[1], b['Alpha']); nt = tex(N, 'gal_skin_n.webp', True); s = N.nodes.new('ShaderNodeSeparateColor'); L_(nt.outputs[0], s.inputs[0]); L_(s.outputs[2], b['Roughness']); b['Subsurface Weight'].default_value = .3; b['Subsurface Scale'].default_value = .002; b['Subsurface Radius'].default_value = (1, .35, .2)
    if m in ('coat', 'skin'):      # 贴图只有 xy，z 补满
        s = N.nodes.new('ShaderNodeSeparateColor'); L_(nt.outputs[0], s.inputs[0]); c = N.nodes.new('ShaderNodeCombineColor'); L_(s.outputs[0], c.inputs[0]); L_(s.outputs[1], c.inputs[1]); c.inputs[2].default_value = .97; n = N.nodes.new('ShaderNodeNormalMap'); n.uv_map = 'uv'; L_(c.outputs[0], n.inputs['Color']); L_(n.outputs[0], b['Normal'])
    if m == 'gear': g = att(m, 'color'); aux = att(m, 'aux'); L_(pcol('c', g[:, :3]), b['Base Color']); s = N.nodes.new('ShaderNodeSeparateColor'); L_(pcol('a', np.stack([aux[:, 0] * 2, (np.abs(aux[:, 1] - .8) < .06) * .9, aux[:, 0] * 0], 1)), s.inputs[0]); L_(s.outputs[0], b['Roughness']); L_(s.outputs[1], b['Metallic'])
    if m == 'hair':
        aux = att(m, 'aux') if HZ is None else np.stack([np.ones(len(x)), HZ['len'], np.full(len(x), .5)], 1); t = aux[:, 1:2]; ro, mi, ti_ = (np.array(q) for q in ((.400, .150, .195), (.640, .300, .365), (.760, .430, .490))); c = ro + (mi - ro) * sm(t / .22); c = c + (ti_ - c) * sm((t - .35) / .65); c = c * (1 + .09 * (aux[:, 2:3] - .5) * 2) * (.5 + .5 * aux[:, :1]); tx = tex(N, 'gal_hair.webp', True); s = N.nodes.new('ShaderNodeSeparateColor'); L_(tx.outputs[0], s.inputs[0]); k = N.nodes.new('ShaderNodeMath'); k.operation = 'MULTIPLY_ADD'; L_(s.outputs[0], k.inputs[0]); k.inputs[1].default_value = .52; k.inputs[2].default_value = .72; v = N.nodes.new('ShaderNodeVectorMath'); v.operation = 'SCALE'; L_(pcol('c', c), v.inputs[0]); L_(k.outputs[0], v.inputs['Scale']); L_(v.outputs[0], b['Base Color']); L_(tx.outputs[1], b['Alpha']); b['Roughness'].default_value = .6; b['Specular IOR Level'].default_value = .15

def lodmorph(txt):
    me, x = SKM; x = x.copy()
    for k, w in [q.split('=') for q in txt.split(';') if q]: x += att('skin', k)[:, :3] * float(w) * .02
    me.vertices.foreach_set('co', B3(x).astype(np.float32).ravel()); me.update()
