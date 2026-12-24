"""window_interior 图集：Cycles 渲 16 间小屋子的正视图，4x4 格，每格 512。
投影照渲染模块的假室内约定：房间宽 4.2 高 3.2 深 3.8 米，机位在窗前 3.8 米，窗洞正好铺满一格，后墙占中间一半。
第 0 行给一层店铺，其余给楼上。跑法：blender -b --python rooms.py -- 输出目录"""
import bpy, sys, os, math, random, json
from mathutils import Vector
OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1]); os.makedirs(OUT, exist_ok=True); W, H, D = 4.2, 3.2, 3.8; S = bpy.context.scene
def lin(h): c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]; return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]
M = {}; BAT = {}
def flush():
    for m, V, F in BAT.values(): me = bpy.data.meshes.new('b'); me.from_pydata(V, [], F); me.materials.append(m); S.collection.objects.link(bpy.data.objects.new('b', me))
    BAT.clear()
def mat(c, r=.6, e=0, met=0, noise=0):
    k = (c, r, e, met, noise)
    if k in M: return M[k]
    m = bpy.data.materials.new('m'); m.use_nodes = True; P = m.node_tree.nodes['Principled BSDF']; P.inputs['Base Color'].default_value = lin(c); P.inputs['Roughness'].default_value = r; P.inputs['Metallic'].default_value = met
    if e: P.inputs['Emission Color'].default_value = lin(c); P.inputs['Emission Strength'].default_value = e
    if noise:
        N, K = m.node_tree.nodes, m.node_tree.links; t = N.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = noise; t.inputs['Detail'].default_value = 5; g = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, .15, 1); K.new(g.outputs['Object'], mp.inputs[0]); K.new(mp.outputs[0], t.inputs[0]); x = N.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.inputs[6].default_value = [v * .6 for v in lin(c)[:3]] + [1]; x.inputs[7].default_value = lin(c); K.new(t.outputs[0], x.inputs[0]); K.new(x.outputs[2], P.inputs['Base Color'])
    M[k] = m; return m
def box(x0, x1, y0, y1, z0, z1, m, bev=.008, rz=0):
    """x 横 y 往里 z 上（Blender 坐标）。不倒角的先攒着，最后按材质并成一个网格"""
    if not bev and not rz:
        V, F = BAT.setdefault(m.name, (m, [], []))[1:]; o = len(V); V += [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]; F += [tuple(o + i for i in f) for f in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5))]; return None
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), rotation=(0, 0, rz)); o = bpy.context.object; o.scale = (x1 - x0, y1 - y0, z1 - z0); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); o.data.materials.append(m)
    if bev: b = o.modifiers.new('b', 'BEVEL'); b.width = min(bev, .3 * min(abs(x1 - x0), abs(y1 - y0), abs(z1 - z0))); b.segments = 1
    return o
def cyl(x, y, z0, z1, r, m, n=20):
    if n <= 10 and r < .06: V, F = BAT.setdefault(m.name, (m, [], []))[1:]; o = len(V); V += [(x + r * math.cos(i * 2 * math.pi / n), y + r * math.sin(i * 2 * math.pi / n), z) for z in (z0, z1) for i in range(n)]; F += [(o + i, o + (i + 1) % n, o + n + (i + 1) % n, o + n + i) for i in range(n)] + [tuple(o + n + i for i in range(n))]; return None
    bpy.ops.mesh.primitive_cylinder_add(vertices=n, radius=r, depth=z1 - z0, location=(x, y, (z0 + z1) / 2)); o = bpy.context.object; o.data.materials.append(m); bpy.ops.object.shade_smooth_by_angle(); return o
def ball(x, y, z, r, m, sz=1): bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=r, location=(x, y, z)); o = bpy.context.object; o.scale.z = sz; o.data.materials.append(m); bpy.ops.object.shade_smooth(); return o
def pt(x, y, z, e, c='fff0dc', r=.08): l = bpy.data.lights.new('p', 'POINT'); l.energy = e; l.color = lin(c)[:3]; l.shadow_soft_size = r; o = bpy.data.objects.new('p', l); o.location = (x, y, z); S.collection.objects.link(o)
def area(x, y, z, sx, sy, e, c='f4f8ff'): l = bpy.data.lights.new('a', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y = sx, sy; l.energy = e; l.color = lin(c)[:3]; o = bpy.data.objects.new('a', l); o.location = (x, y, z); S.collection.objects.link(o)
def room(wall='e6e2d8', floor='8a7a66', ceil='e8e8e4', back=None, side=None, h=H):
    t = .1; box(-W / 2 - t, -W / 2, 0, D, 0, h, mat(side or wall, .8), 0); box(W / 2, W / 2 + t, 0, D, 0, h, mat(side or wall, .8), 0); box(-W / 2, W / 2, D, D + t, 0, h, mat(back or wall, .8), 0); box(-W / 2, W / 2, 0, D, -t, 0, mat(floor, .45, noise=6), 0); box(-W / 2, W / 2, 0, D, h, h + t, mat(ceil, .9), 0)
    for s in (-1, 1): box(s * W / 2 - .02, s * W / 2 + .02, 0, D, 0, .08, mat('5a4a3a'), 0)
def panels(e=60, c='f2f7ff', xs=(-1.05, 1.05), ys=(1.0, 2.7), h=H):
    for x in xs:
        for y in ys: box(x - .15, x + .15, y - .6, y + .6, h - .03, h - .005, mat(c, .5, 9), 0); area(x, y, h - .05, .3, 1.2, e, c)
def desk(x, y, w=1.3, r=random):
    box(x - w / 2, x + w / 2, y - .35, y + .35, .7, .74, mat('d8d4ca', .5)); [box(x + s * w / 2 - .02, x + s * w / 2 + .02, y - .33, y + .33, 0, .7, mat('9a9ca0'), 0) for s in (-1, 1)]; box(x - .3, x + .3, y + .1, y + .13, .84, 1.2, mat('17181a', .3)); box(x - .27, x + .27, y + .095, y + .1, .87, 1.17, mat(r.choice(['7fa8d8', 'c8d8e8', '4a6a9a']), .4, 1.2), 0); box(x - .04, x + .04, y + .1, y + .16, .74, .86, mat('17181a'), 0)
    box(x + .35, x + .55, y - .2, y + .1, .74, .74 + r.uniform(.03, .16), mat('f0eee6')); chair(x + r.uniform(-.15, .15), y - .55, r.uniform(-.5, .5))
def chair(x, y, a=0, c='2a2c30'): box(x - .23, x + .23, y - .23, y + .23, .42, .5, mat(c), .02, a); box(x - .21 + .2 * math.sin(a), x + .21 + .2 * math.sin(a), y - .26, y - .20, .55, 1.0, mat(c), .02, a); cyl(x, y, .05, .42, .03, mat('88898c', .3, 0, 1)); cyl(x, y, .02, .06, .25, mat('2a2c30'))
def table(x, y, r=random, c='8a5a34', cloth=None): box(x - .4, x + .4, y - .4, y + .4, .68, .73, mat(cloth or c, .4), .01); cyl(x, y, 0, .68, .035, mat('2a2a2c')); cyl(x, y, 0, .03, .25, mat('2a2a2c'))
def stool(x, y, c='7a2a20'): cyl(x, y, .42, .48, .17, mat(c)); cyl(x, y, 0, .42, .025, mat('999999', .3, 0, 1))
def shelf(x0, x1, y0, y1, z1, n, r, body='e8e6e0', pal=('c8281e', '1c57b8', '14713c', 'e8a01c', 'f2f2f2', '6a3a9a', 'e0561c', '3aa0c8'), fill=.95, th=(.06, .16), bottle=False, goods=False):
    for i in range(n + 1): z = .08 + (z1 - .08) * i / n; box(x0, x1, y0, y1, z - .02, z, mat(body), 0)
    long = x1 - x0 > y1 - y0
    if goods:
        for i in range(n): z = .08 + (z1 - .08) * i / n; box(x0, x1, y0 - .006, y0, z - .035, z, mat('f4f0d0', .5), 0); [box(x0 + (x1 - x0) * (k + .2) / 9, x0 + (x1 - x0) * (k + .62) / 9, y0 - .008, y0 - .006, z - .031, z - .004, mat(('ffffff', 'ffe23a', 'd0231c')[k * 7 % 3]), 0) for k in range(9)]
    if long or not goods: box(x0, x1, y1 - .02, y1, 0, z1, mat(body), 0)
    for i in range(n):
        z = .08 + (z1 - .08) * i / n; u, e = (x0 + .02, x1 - .02) if long else (y0 + .02, y1 - .02); hh = (z1 - .08) / n
        while u < e:
            w = r.uniform(*th)
            if goods:  # 同款连摆，两色包装
                gw = r.uniform(.055, .10); q = r.uniform(.45, .82) * hh; m, m2 = mat(r.choice(pal), .3), mat(r.choice(('f8f8f4', 'ffe23a', 'f2e8d0', '222222', 'd0231c')), .3)
                for _ in range(r.randint(2, 5)):
                    if u + gw > e: break
                    if r.random() < .94:
                        a = (u + .003, u + gw - .004); k = r.random() < .35
                        if long:
                            if k: cyl((a[0] + a[1]) / 2, y0 + .08, z, z + q * .8, gw * .44, m, 10); cyl((a[0] + a[1]) / 2, y0 + .08, z + q * .25, z + q * .6, gw * .45, m2, 10); cyl((a[0] + a[1]) / 2, y0 + .08, z + q * .8, z + q * .9, gw * .2, m2, 8)
                            else: box(a[0], a[1], y0 + .02, y1 - .06, z, z + q, m, 0); box(a[0] + .006, a[1] - .006, y0 + .017, y0 + .02, z + q * .3, z + q * .72, m2, 0)
                        else: box(x0 + .02, x1 - .02, a[0], a[1], z, z + q, m, 0); [box(xx - .002, xx + .002, a[0] + .006, a[1] - .006, z + q * .3, z + q * .72, m2, 0) for xx in (x0 + .019, x1 - .019)]
                    u += gw
                if u + .056 > e: break
                continue
            if bottle:
                if r.random() < fill: q = r.uniform(.5, .72) * hh; m = mat(r.choice(pal), .15); cx = u + w / 2; cyl(cx, y0 + .1, z, z + q * .68, w * .4, m, 10); cyl(cx, y0 + .1, z + q * .68, z + q, w * .15, m, 8)
            elif r.random() < fill:
                a = (u, min(u + w * .93, e)); m = mat(r.choice(pal), .4); q = r.uniform(.5, .85) * hh; box(a[0], a[1], y0 + .03, y1 - .04, z, z + q, m, 0) if long else box(x0 + .03, x1 - .03, a[0], a[1], z, z + q, m, 0)
            u += w
def frame(x, z, w, h, c, y=D - .02): box(x - w / 2 - .03, x + w / 2 + .03, y - .02, y, z - h / 2 - .03, z + h / 2 + .03, mat('2a2420'), 0); box(x - w / 2, x + w / 2, y - .025, y - .02, z - h / 2, z + h / 2, mat(c, .5), 0)
def door(x=1.2, c='8a6a4a'): box(x - .42, x + .42, D - .05, D, 0, 2.1, mat(c, .4, noise=5), .01); cyl(x - .33, D - .08, 1.0, 1.06, .02, mat('c0c0c0', .3, 0, 1))
def pendant(x, y, z, e=30, c='ffc880', sh='2a2420'): cyl(x, y, z + .1, H, .006, mat('1a1a1a'), 6); bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=.17, radius2=.04, depth=.16, location=(x, y, z + .06)); bpy.context.object.data.materials.append(mat(sh, .4)); ball(x, y, z - .02, .055, mat(c, .5, 25)); pt(x, y, z - .1, e, c)
def plant(x, y, r): cyl(x, y, 0, .35, .15, mat('d8d2c8')); [ball(x + r.uniform(-.18, .18), y + r.uniform(-.18, .18), r.uniform(.6, 1.35), r.uniform(.07, .15), mat(r.choice(['2f5a30', '3f7040', '27482a']), .6), 1.4) for _ in range(16)]; cyl(x, y, .3, .9, .02, mat('5a4030'))

def konbini(r): room('f2f2ee', 'c8c8c4'); panels(90, 'f4faff'); shelf(-2.0, 2.0, 3.3, 3.75, 2.1, 6, r, goods=True); [shelf(x, x + .46, 1.0, 2.9, 1.3, 4, r, goods=True) for x in (-1.75, -.55, .7)]; shelf(1.62, 2.06, .5, 3.1, 1.9, 5, r, '2a2c30', goods=True); [box(x, x + .5, .55, .56, 2.35, 2.62, mat(c, .5, .5), 0) for x, c in ((-1.3, 'd0231c'), (.2, 'ffe23a'))]; box(-1.9, -1.1, .3, .75, 0, .92, mat('e8e6e0', .4)); box(-1.9, -1.1, .28, .30, .3, .8, mat('e8761c'), 0); box(-2.05, 2.05, D - .04, D - .02, 2.25, 2.6, mat('e8761c', .5, 1.2), 0)
def ramen(r):
    room('d8c8a8', '5a4636', 'b8a888', '6a4a32'); box(-2.1, 2.1, 2.2, 2.6, 0, 1.0, mat('6a3f24', .4, noise=6)); box(-2.1, 2.1, 2.05, 2.65, 1.0, 1.05, mat('9a6a3a', .3, noise=6)); [stool(x, 1.75, 'a02418') for x in (-1.6, -.95, -.3, .35, 1.0, 1.65)]; [cyl(x, 3.3, .95, 1.4, .2, mat('b8bcc0', .25, 0, 1)) for x in (-1.2, -.6)]; box(-2.1, 2.1, 3.1, 3.7, 0, .95, mat('b8bcc0', .3, 0, 1)); shelf(-2.0, 2.0, 3.55, 3.78, 2.25, 3, r, '6a4a32', ('3a2418', 'd8d0b8', '1a4a3a', '8a1c14', 'c87a20'), .8, (.09, .13), True); [box(x - .1, x + .1, D - .03, D - .01, 2.3, 2.9, mat(r.choice(['f4ecd8', 'f8e8a0']), .7), 0) for x in [-1.9 + .27 * i for i in range(15)]]; [pendant(x, 2.3, 2.05, 28) for x in (-1.4, 0, 1.4)]; panels(16, 'ffe8c8', (0,), (1.0,)); table(-1.4, .7, r); table(1.4, .7, r)
def cafe(r): room('5a3a28', '6a4a34', '3a2a22', '4a3022'); [pendant(x, y, 2.0, 24) for x, y in ((-1.2, 1.0), (1.2, 1.0), (0, 2.6), (-1.5, 2.8), (1.5, 2.8))]; box(-.4, 2.1, 2.7, 3.1, 0, 1.05, mat('3a2418', .4, noise=6)); shelf(-.3, 2.0, 3.5, 3.78, 2.3, 4, r, '4a3022', ('e8dcc8', 'c8a878', '7a4a2a', 'f2efe8', '2a4a3a'), .8); [(table(x, y, r), chair(x - .1, y - .6, 0, '5a2a1c'), chair(x, y + .62, math.pi, '5a2a1c')) for x, y in ((-1.3, 1.0), (1.2, 1.0))]; box(-2.08, -1.6, 1.8, 3.7, 0, .45, mat('6a2a1c', .5), .03); box(-2.1, -1.95, 1.8, 3.7, .45, 1.0, mat('6a2a1c', .5), .03); [frame(x, 1.8, .4, .5, c) for x, c in ((-1.7, 'c8a878'), (-1.1, '4a6a7a'))]; plant(1.8, .5, r)
def drug(r): room('fafaf8', 'd8d8d4'); panels(100, 'f8fcff'); pal = ('ffffff', 'f8d0d8', '3aa0c8', 'e8f0a0', '14713c', 'f2f2f2', 'e06a9a', 'd0231c'); shelf(-2.0, 2.0, 3.4, 3.76, 2.2, 7, r, pal=pal, goods=True); [shelf(x, x + .44, .8, 2.8, 1.5, 5, r, pal=pal, goods=True) for x in (-1.9, -.75, .4, 1.55)]; [box(x, x + .45, .95, .96, 2.3, 2.6, mat(c, .5, .5), 0) for x, c in ((-1.4, 'ffe23a'), (.0, 'd0231c'), (1.1, 'ffffff'))]; box(-2.05, 2.05, D - .04, D - .02, 2.35, 2.7, mat('d0231c', .5, 1.), 0)
def office(r, dim=False):
    room('dcdcd8', '6a6e74'); panels(12 if dim else 55); [desk(x, y, 1.3, r) for x in (-1.2, .5) for y in (1.0, 2.5)]; shelf(-2.0, .2, 3.45, 3.78, 1.9, 4, r, 'c8cacc', ('f2f0e8', '2a4a8a', '8a8c90', 'd8d0b8', '3a3c40'), .9, (.04, .07)); door(1.4, 'a8a49a'); box(1.75, 2.08, 1.6, 2.5, 0, 1.3, mat('d8dadc', .4))
def meeting(r): room('e8e4da', '4a4e58', back='b8a890'); panels(48, 'fff4e4'); box(-1.2, 1.2, 1.2, 2.6, .7, .75, mat('c8a880', .3, noise=5)); [chair(x, 1.0, 0) for x in (-.8, 0, .8)]; [chair(x, 2.9, math.pi) for x in (-.8, 0, .8)]; box(-.9, .9, D - .06, D - .02, 1.0, 2.1, mat('101214', .3)); box(-.85, .85, D - .065, D - .06, 1.05, 2.05, mat('5a8ac8', .4, 1.6), 0); plant(-1.8, 3.2, r)
def juku(r): room('f0f0ea', '9a8a70'); panels(70); [(box(x - .3, x + .3, y - .2, y + .2, .68, .71, mat('d8b888', .4)), box(x - .02, x + .02, y - .02, y + .02, 0, .68, mat('8a8c90'), 0), chair(x, y - .4, 0, 'c86a2a')) for x in (-1.4, -.45, .5, 1.45) for y in (.9, 1.8, 2.6)]; box(-1.7, 1.7, D - .05, D - .02, .9, 2.2, mat('f8faf8', .3)); [box(r.uniform(-1.5, .6), r.uniform(.7, 1.5), D - .055, D - .05, z, z + .02, mat(r.choice(['1a3a8a', 'c01a12', '1a1a1a'])), 0) for z in (1.1, 1.3, 1.5, 1.75, 1.95)]
def salon(r): room('d8d0c8', 'b8a898', back='8a7a70'); [pendant(x, 1.6, 2.2, 22, 'ffe0b8', 'd8b070') for x in (-1.3, 0, 1.3)]; panels(30, 'fff4e8', (0,), (2.7,)); [(box(x - .35, x + .35, D - .06, D - .03, .9, 2.2, mat('b8c4c8', .03, 0, 1), .01), chair(x, 2.7, 0, '3a2a28'), box(x - .4, x + .4, 3.45, 3.75, .75, .8, mat('e8e0d8'))) for x in (-1.3, 0, 1.3)]; plant(1.8, .6, r); box(-2.05, -1.5, .4, 1.4, 0, .45, mat('b0584a', .6), .04)
def izakaya(r): room('8a6a44', '4a3828', '5a4632', '6a4a2c'); [ball(x, y, 2.35, .14, mat('ff8a50', .6, 7), 1.35) for x in (-1.6, -.5, .6, 1.7) for y in (1.1, 2.6)]; [pt(x, 1.8, 2.3, 32, 'ffb070') for x in (-1.2, 0, 1.2)]; [(box(x - .55, x + .55, y - .35, y + .35, .66, .71, mat('9a6a38', .35, noise=6)), [stool(x + u, y + v, '3a2a5a') for u in (-.3, .3) for v in (-.55, .55)], [cyl(x + u, y, .71, .86, .045, mat('e8b040', .1)) for u in (-.3, .1, .35)]) for x in (-1.15, 1.15) for y in (1.0, 2.5)]; shelf(-1.9, 1.9, 3.5, 3.77, 2.4, 4, r, '4a3018', ('3a2418', 'd8d0b8', '1a4a3a', '8a1c14', 'e8e2d0', '1a1a2a'), .95, (.09, .13), True)
def karaoke(r): room('3a1a4a', '1a1420', '1a1420', '4a1a5a'); box(-.9, .9, D - .08, D - .03, 1.1, 2.2, mat('101014')); box(-.85, .85, D - .085, D - .08, 1.15, 2.15, mat('60b0ff', .4, 5), 0); pt(0, 3.2, 1.7, 30, '60a0ff'); [box(x - .04, x + .04, D - .06, D - .02, .1, 3.0, mat(c, .5, 5), 0) for x, c in ((-1.6, 'ff40a0'), (1.6, '40e0ff'))]; pt(-1.5, 2.6, 2.2, 40, 'ff50a0'); pt(1.5, 2.6, 2.2, 32, '40d0ff'); [box(s * 2.08, s * 1.45, .4, 3.2, 0, .42, mat('7a1a2a', .5), .04) for s in (-1, 1)]; [box(s * 2.08, s * 1.9, .4, 3.2, .42, .95, mat('7a1a2a', .5), .04) for s in (-1, 1)]; box(-.6, .6, 1.2, 2.2, .4, .45, mat('2a2a30', .15))
def living(r): room('e8dcc8', 'a87a4a', back='d8c8ac'); pendant(0, 1.8, 2.3, 75, 'ffdca8', 'f2ead8'); box(-1.9, .1, 2.9, 3.7, 0, .42, mat('6a7a6a', .8), .06); box(-1.9, .1, 3.5, 3.75, .42, .85, mat('6a7a6a', .8), .06); box(-1.4, -.4, 1.7, 2.3, .33, .38, mat('8a5a34', .4)); shelf(1.0, 2.05, 3.4, 3.76, 1.9, 5, r, 'b88a5a', ('8a2a1c', '2a4a6a', 'e8e0d0', '3a5a3a', 'c8a050', '5a3a5a'), .8, (.03, .06)); frame(-.9, 1.9, .8, .55, '7a9ab0'); plant(1.75, 1.0, r); box(.9, 1.5, 2.2, 2.5, 0, .5, mat('b88a5a'))
def apart(r): room('f0e8dc', 'c8a070'); pendant(-.3, 1.7, 2.5, 60, 'ffeccc', 'f8f4ec'); box(-2.0, -.6, 1.6, 3.7, 0, .45, mat('e8e4dc', .9), .06); box(-1.98, -.62, 1.65, 2.9, .45, .55, mat('4a6a9a', .9), .05); box(-1.8, -.8, 3.2, 3.65, .45, .6, mat('f8f8f4', .9), .06); box(.8, 1.9, 3.3, 3.75, 0, 2.1, mat('d8b888', .5, noise=5)); box(.6, 1.7, 1.2, 1.7, .6, .64, mat('d8b888', .4)); chair(1.1, .9, 0, 'd8d4cc'); frame(.1, 1.7, .4, .6, 'c86a4a')
def stock(r): room('b8b4aa', '7a7870'); panels(26, 'f0f6ff', (0,), (2.0,)); [box(x, x + w, y, y + .5, z, z + h_, mat(r.choice(['b08858', 'a87c4c', 'c09a68', 'e0dcd0']), .8, noise=4), .005) for z0 in (0,) for y in (1.4, 2.2, 3.1) for x, w, z, h_ in [(-1.9 + i * .62 + r.uniform(0, .05), r.uniform(.45, .6), k * .46, .44) for i in range(6) for k in range(r.randint(1, 4))]]
def dance(r): room('e8e8e4', 'c89a60', back='c0ccd0'); panels(70, 'f8fbff', (-1.05, 1.05), (1.0, 2.7)); box(-2.0, 2.0, D - .04, D - .02, .2, 2.4, mat('c0ccd0', .02, 0, 1), 0); o = cyl(0, 0, -1.95, 1.95, .025, mat('b88a5a')); o.rotation_euler = (0, math.pi / 2, 0); o.location = (0, 3.65, 1.0); box(1.5, 2.0, .4, .9, 0, .9, mat('1a1a1c')); [cyl(-1.6 + i * .18, .6, 0, .5, .07, mat(c)) for i, c in enumerate(('c84a6a', '4a8ac8', '6ab86a'))]
def dark(r): room('8a8a86', '4a4a48'); area(1.4, 3.6, 2.6, .5, .2, 2.5, 'a0ffb0'); box(1.2, 1.6, D - .05, D - .02, 2.4, 2.6, mat('30d070', .5, 4), 0); [desk(x, y, 1.3, r) for x in (-1.0, .8) for y in (2.2,)]; door(1.4, '6a6a66'); pt(-1.0, 2.0, 1.0, 1.2, '80a8e0')
def bar(r): room('2a1c18', '1c1614', '181210', '3a221a'); box(-2.1, 1.3, 2.2, 2.6, 0, 1.08, mat('2a1610', .25, noise=6)); box(-2.1, 1.35, 2.1, 2.65, 1.08, 1.13, mat('4a2818', .15, noise=6)); [stool(x, 1.75, '2a1a14') for x in (-1.7, -1.1, -.5, .1, .7)]; shelf(-2.0, 1.4, 3.5, 3.76, 2.5, 4, r, '3a221a', ('c87a20', '1a4a2a', 'e8d8a0', '6a1a14', 'a8c8c8', 'e0a040'), .95, (.08, .12), True); [box(-2.0, 1.4, 3.74, 3.75, z, z + .03, mat('ffb060', .5, 6), 0) for z in (.7, 1.3, 1.9)]; pt(-.4, 3.2, 1.8, 26, 'ffa860'); [pendant(x, 2.3, 2.0, 12, 'ffb060') for x in (-1.4, -.4, .6)]
L_ = [('便利店', konbini), ('拉面店', ramen), ('咖啡馆', cafe), ('药妆店', drug), ('办公室', office), ('会议室', meeting), ('补习班', juku), ('美发店', salon), ('居酒屋', izakaya), ('卡拉OK', karaoke), ('客厅', living), ('单身公寓', apart), ('仓库', stock), ('舞蹈室', dance), ('下班的办公室', dark), ('酒吧', bar)]
EV = [-1.5, .4, 2.2, -1.7, -.4, -.3, -1.1, .8, .7, .6, 1.0, .9, 1.0, -1.2, .4, 1.9]
S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = 64; S.cycles.use_denoising = True; S.cycles.max_bounces = 6; S.render.resolution_x, S.render.resolution_y = 672, 512; S.view_settings.view_transform = 'AgX'; S.render.image_settings.file_format = 'PNG'
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.05, .07, .11, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .5
only = [int(x) for x in sys.argv[sys.argv.index('--') + 2:]]
for i, (n, f) in enumerate(L_):
    if only and i not in only: continue
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); S.collection.objects.link(o); S.camera = o; o.location = (0, -D, H / 2); o.rotation_euler = (math.pi / 2, 0, 0); c.sensor_width = 36; c.lens = 36 * D / W; f(random.Random(i + 1)); flush(); S.view_settings.exposure = EV[i]; S.render.filepath = f'{OUT}/r{i:02d}.png'; bpy.ops.render.render(write_still=True); print('房间', i, n, flush=True)
json.dump(dict(note='4x4 格，每格是一间屋子从窗外正中看进去的透视图：窗洞铺满一格，后墙占中间一半（机位离窗 3.8 米，房间 4.2x3.2x3.8 米）。第 0 行是一层店铺', cols=4, rows=4, names=[n for n, _ in L_]), open(f'{OUT}/window_interior.json', 'w'), ensure_ascii=False, indent=0)
