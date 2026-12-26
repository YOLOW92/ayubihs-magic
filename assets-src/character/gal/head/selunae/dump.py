"""从 s.blend 取网格：点、面（三角）、材质、uv、顶点色、形变、骨骼权重 → sel.npz。blender -b --python dump.py -- 文件 输出目录"""
import bpy, sys, numpy as np
a = sys.argv[sys.argv.index('--') + 1:]; bpy.ops.wm.open_mainfile(filepath=a[0], use_scripts=False); O = a[1]
o = bpy.data.objects['Selunae Body']; m = o.data; n = len(m.vertices); M = np.array(o.matrix_world)
g = lambda c, k, t=np.float32, at='co': (lambda x: (c.foreach_get(at, x), x)[1])(np.empty(len(c) * k, t))
T = lambda x: (x.reshape(-1, 3) @ M[:3, :3].T)[:, [0, 2, 1]] * [1, 1, -1]
kb = m.shape_keys.key_blocks; B = T(g(kb[0].data, 3)); off = np.array([M[0, 3], M[2, 3], -M[1, 3]]); d = dict(v=(B + off).astype('f4'))
m.calc_loop_triangles(); lt = m.loop_triangles; d['f'] = g(lt, 3, np.int32, 'vertices').reshape(-1, 3); d['fl'] = g(lt, 3, np.int32, 'loops').reshape(-1, 3); d['fm'] = g(lt, 1, np.int32, 'material_index'); d['mats'] = np.array([x.name for x in m.materials])
for u in m.uv_layers: d['uv_' + u.name] = g(u.data, 2, np.float32, 'uv').reshape(-1, 2)
for c in m.color_attributes: d[f'col_{c.name}|{c.domain}'] = g(c.data, 4, np.float32, 'color').reshape(-1, 4)
mv, mn = [], []
for k in kb[1:]:
    x = T(g(k.data, 3)) - B
    if np.abs(x).max() > 1e-5: mv.append(x.astype('f4')); mn.append(k.name)
d['mn'] = np.array(mn); d['md'] = np.stack(mv); gn = [x.name for x in o.vertex_groups]; w = np.zeros((n, len(gn)), 'f4')
for v in m.vertices:
    for e in v.groups: w[v.index, e.group] = e.weight
d['gn'] = np.array(gn); d['gw'] = w; d['nl'] = (lambda x: x.reshape(-1, 3))(g(m.corner_normals, 3, np.float32, 'vector')); np.savez(O + 'sel.npz', **d)
print({k: getattr(x, 'shape', 0) for k, x in d.items()}); print(list(mn)); print([a.name for a in o.animation_data.drivers][:3] if o.animation_data and 0 else '')
for i in bpy.data.images:
    if i.packed_file and any(q in i.name for q in ('Girl', 'Mouth', 'Eye Bros', 'Leather', 'Root0001.jpg.001')): open(O + 'tex_' + i.name.replace(' ', '_').replace('/', '_'), 'wb').write(i.packed_file.data)
# 部件清单
from collections import defaultdict
