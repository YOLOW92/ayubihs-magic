#!/usr/bin/env python3
"""层号表的唯一来源：生成 public/assets/mat/layers.json。改层只改这里。
招牌图集（27 层）坐标：glTF 习惯，u 向右、v 向下，(0,0) 是图的左上角；Blender 里 v 要写成 1-v。"""
import json, os
L = [('concrete_wall',2.4,'concrete'),('concrete_rough',2.0,'concrete'),('concrete_broken',1.0,'concrete'),('tile_white',1.2,'tile'),('tile_beige',1.2,'tile'),('tile_brown',1.2,'tile'),('brick',1.5,'brick'),('plaster',2.5,'concrete'),
 ('metal_panel',2.4,'steel'),('metal_galv',1.5,'steel'),('metal_painted',1.5,'steel'),('metal_rust',1.5,'steel'),('rebar',0.25,'steel'),('asphalt',2.5,'asphalt'),('asphalt_marking',2.5,'asphalt'),('paving',2.4,'concrete'),
 ('kerb_granite',1.0,'concrete'),('roof_membrane',3.0,'concrete'),('wood',1.5,'wood'),('plastic',1.0,'plastic'),('rubber',0.8,'plastic'),('car_paint',1.0,'car'),('interior_wall',2.4,'concrete'),('interior_floor',2.0,'wood'),
 ('interior_ceiling',1.8,'concrete'),('shutter',1.2,'steel'),('fabric',0.6,'fabric'),('signage',1.0,'plastic'),('screen',1.0,'glass'),('window_interior',1.0,'glass'),('soil',2.0,'soil'),('blank',1.0,'concrete')]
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
    t = [dict(name=n, file=n, metres=m, mat=k) for n, m, k in L]
    t[27].update(uv='atlas', note='TEXCOORD_0 直接写图集坐标 0..1（不是米），v 向下。每块招牌挑一个 cells 里的格子，长宽比照 aspect 做，别拉伸', cells=cells())
    t[28].update(uv='unit', note='TEXCOORD_0 在整块屏上从左上 (0,0) 到右下 (1,1)；种子选节目；内容按 now 播放，长宽比由着色器自动裁切')
    t[29].update(note='只给 glass 材质用：窗后假室内按世界坐标分间（一层 3.8 米，以上每层 3.2 米）。玻璃写其他层号则是普通深色玻璃，没有假室内')
    return t
if __name__ == '__main__':
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/mat/layers.json')
    json.dump(table(), open(p, 'w'), ensure_ascii=False, indent=0); print(os.path.normpath(p), len(table()))
