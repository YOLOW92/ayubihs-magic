#!/usr/bin/env python3
"""层号表的唯一来源：生成 public/assets/mat/layers.json。改层只改这里。
招牌图集（27 层）坐标：glTF 习惯，u 向右、v 向下，(0,0) 是图的左上角；Blender 里 v 要写成 1-v。
palette：每层 8 个底色，种子决定用哪个：第 i 个色写 seed=(i+0.5)/8；桶内的小数部分再决定错位和深浅。"""
import json, os
G = ['ffffff', 'f2f0ea', 'e6e8ea', 'f7f3e8', 'dcdedf', 'eeeae0', 'd2d3d2', 'e9e4da']  # 近白的轻微偏色
L = [  # 名, 平铺米数, 物理材质, 金属度, 粗糙度系数, 底色（乘在贴图上）
 ('concrete_wall', 2.4, 'concrete', 0, 1, G), ('concrete_rough', 2.0, 'concrete', 0, 1, G), ('concrete_broken', 0.8, 'concrete', 0, 1, G),
 ('tile_white', 1.2, 'tile', 0, 1, ['ffffff', 'f4efe2', 'e4e8ea', 'f0e6d6', 'd6dadb', 'f7f7f2', 'dfe6e2', 'cfc9bd']),
 ('tile_beige', 1.2, 'tile', 0, 1, ['ffffff', 'f0dcc0', 'd8c8b4', 'c8b8a0', 'e8d4c8', 'b8a890', 'd0d0c8', 'a89880']),
 ('tile_brown', 1.2, 'tile', 0, 1, ['ffffff', 'd89878', 'a0a0a8', 'c8b090', '988078', '8890a0', 'e0b898', '787070']),
 ('brick', 2.4, 'brick', 0, 1, ['ffffff', 'd8c0b0', 'b09890', 'e8d0b8', 'a8a0a0', 'c89880', '908078', 'e0c8a8']),
 ('plaster', 2.4, 'concrete', 0, 1, ['ffffff', 'f2e8d4', 'dcdcd8', 'e8dccc', 'c8ccc8', 'ead8cc', 'b8b4ac', 'd4dce0']),
 ('metal_panel', 2.4, 'steel', .35, 1, ['ffffff', '55585c', 'd8d4c8', '3a3b3e', 'a8adb2', '6e5f50', 'e6e6e2', '7f868c']),
 ('metal_galv', 1.0, 'steel', .85, 1, ['ffffff', 'f0f2f4', 'd8dadc', 'e8e8e4', 'c8cacc', 'f4f4f0', 'b8babc', 'dcdcd8']),
 ('metal_painted', 1.5, 'steel', 0, 1, ['ffffff', '3c4a44', 'c9a227', 'a02c24', '2c3e58', '4a4c4f', 'd8cfb8', '6b7378']),
 ('metal_rust', 1.5, 'steel', .15, 1, G), ('rebar', 0.25, 'steel', .35, 1, G),
 ('asphalt', 2.5, 'asphalt', 0, 1, G), ('asphalt_marking', 2.5, 'asphalt', 0, 1, ['ffffff', 'f4f2ec', 'e8e6e0', 'fafaf6', 'e0a820', 'f0f0ea', 'dcdad4', 'e8b030']),
 ('paving', 2.0, 'concrete', 0, 1, ['ffffff', 'e8e0d8', 'd0d0d0', 'f0e8e0', 'c0b8b0', 'd8c0b0', 'e0e0e0', 'b0b0b0']),
 ('kerb_granite', 1.0, 'concrete', 0, 1, G), ('roof_membrane', 3.0, 'concrete', 0, 1, ['ffffff', 'b8c8bc', 'd8d8d4', '98a8a0', 'e8e4dc', 'c0c4c4', 'a8b8b0', 'd0ccc4']),
 ('wood', 1.8, 'wood', 0, 1, ['ffffff', 'c8a888', '988070', 'e0c8a8', '786058', 'b89878', 'd8d0c8', '605048']),
 ('plastic', 1.0, 'plastic', 0, 1, ['ffffff', '9a9c9e', '26282a', 'b02a26', '2a4c8c', 'd8b020', '2e7048', 'd8ccb4']),
 ('rubber', 0.8, 'plastic', 0, 1, G), ('car_paint', 1.0, 'car', .25, 1, ['f4f4f2', '0b0c0e', 'a4a8ac', '3c4044', '14203c', '7c1418', '1c2c34', 'd8d4c8']),
 ('interior_wall', 2.4, 'concrete', 0, 1, ['ffffff', 'f0e8d8', 'e0e4e4', 'd8c8b0', 'c8d0cc', 'e8d8d0', 'b0a898', 'f8f4ec']),
 ('interior_floor', 1.8, 'wood', 0, 1, ['ffffff', 'c0a890', '908880', 'd8c8b0', 'a09890', 'e0d8d0', '787068', 'b8a088']),
 ('interior_ceiling', 3.0, 'concrete', 0, 1, G), ('shutter', 1.2, 'steel', .2, 1, ['ffffff', 'd8d0c0', 'a8b0b4', '88928c', 'e8e4dc', '6c7478', 'c8b8a0', '9098a4']),
 ('fabric', 0.6, 'fabric', 0, 1, ['ffffff', '2c4a38', '8c2820', '24304c', 'd0c4a8', '303032', 'a8622c', '6c7070']),
 ('signage', 1.0, 'plastic', 0, 1, None), ('screen', 1.0, 'glass', 0, 1, None), ('window_interior', 1.0, 'glass', 0, 1, None),
 ('soil', 2.0, 'soil', 0, 1, G), ('blank', 1.0, 'concrete', 0, 1, G)]
S = 4096
def cells():
    """招牌格：竖 1:4 共 16，横 4:1 共 16，方 1:1 共 16，长横 8:1 共 4，海报 1:2 共 16"""
    o = []
    add = lambda k, x, y, w, h: o.append(dict(id=len(o), kind=k, aspect=w / h, u0=x / S, v0=y / S, u1=(x + w) / S, v1=(y + h) / S))
    for i in range(16): add('vertical', i * 256, 0, 256, 1024)
    for i in range(16): add('horizontal', (i % 4) * 1024, 1024 + (i // 4) * 256, 1024, 256)
    for i in range(16): add('square', (i % 8) * 512, 2048 + (i // 8) * 512, 512, 512)
    for i in range(4): add('fascia', (i % 2) * 2048, 3072 + (i // 2) * 256, 2048, 256)
    for i in range(16): add('poster', i * 256, 3584, 256, 512)
    return o
def table():
    t = [dict(name=n, file=n, metres=m, mat=k, metal=me, rough=r, palette=p or ['ffffff'] * 8) for n, m, k, me, r, p in L]
    t[27].update(uv='atlas', note='TEXCOORD_0 直接写图集坐标 0..1（不是米），v 向下。每块招牌挑一个 cells 里的格子，长宽比照 aspect 做，别拉伸。亮度由 COLOR_0.b 控制', cells=cells())
    t[28].update(uv='unit', note='TEXCOORD_0 在整块屏上从左上 (0,0) 到右下 (1,1)；种子选节目；内容按 now 播放，长宽比由着色器自动裁切')
    t[29].update(note='只给 glass 材质用：窗后假室内按世界坐标分间（一层 3.8 米，以上每层 3.2 米）。玻璃写其他层号则是普通深色玻璃，没有假室内')
    return t
if __name__ == '__main__':
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/mat/layers.json')
    json.dump(table(), open(p, 'w'), ensure_ascii=False, indent=0); print(os.path.normpath(p), len(table()))
