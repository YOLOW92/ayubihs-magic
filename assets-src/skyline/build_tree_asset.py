"""行道树的物理件：tree_s / tree_m / tree_l（public/assets/city）。只管撞、断、倒；画面由 src/city/trees.ts 跟着 bodyPose 画，
所以 GLB 里只有撞击外形的点，三角形全是退化的。树墩锚在地里，上半截一整件：half 是树干（射线、角色、伤害按它算），凸包是树冠骨架（倒地后撑住树干）。
用法：python3 build_tree_asset.py ../../public/assets/city"""
import json, math, struct, sys
CUT = .5
def glb(meshes):
    J = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=list(range(len(meshes))))], nodes=[], meshes=[], accessors=[], bufferViews=[], buffers=[]); B = b''
    for i, (n, P) in enumerate(meshes):
        def acc(data, comp, typ, cnt, **k):
            nonlocal B
            while len(B) % 4: B += b'\0'
            J['bufferViews'].append(dict(buffer=0, byteOffset=len(B), byteLength=len(data))); B += data; J['accessors'].append(dict(bufferView=len(J['bufferViews'])-1, componentType=comp, type=typ, count=cnt, **k)); return len(J['accessors'])-1
        a = acc(b''.join(struct.pack('<3f', *p) for p in P), 5126, 'VEC3', len(P), min=[min(p[k] for p in P) for k in range(3)], max=[max(p[k] for p in P) for k in range(3)])
        nn = acc(struct.pack('<3f', 0, 1, 0)*len(P), 5126, 'VEC3', len(P)); ix = acc(struct.pack('<3H', 0, 0, 0), 5123, 'SCALAR', 3)
        J['meshes'].append(dict(name=n, primitives=[dict(attributes=dict(POSITION=a, NORMAL=nn), indices=ix)])); J['nodes'].append(dict(name=n, mesh=i))
    while len(B) % 4: B += b'\0'
    J['buffers'] = [dict(byteLength=len(B))]; j = json.dumps(J, separators=(',', ':')).encode(); j += b' '*(-len(j) % 4)
    return struct.pack('<4sII', b'glTF', 2, 28+len(j)+len(B))+struct.pack('<I4s', len(j), b'JSON')+j+struct.pack('<I4s', len(B), b'BIN\0')+B
for name, s in (('tree_s', .84), ('tree_m', 1.), ('tree_l', 1.16)):
    hy = 2.2*s; cy = CUT*s+hy; ring = lambda r, y, n: [(r*s*math.cos(k*2*math.pi/n), y*s-cy, r*s*math.sin(k*2*math.pi/n)) for k in range(n)]
    up = ring(.15, CUT, 6)+ring(.42, 3.1, 8)+ring(1.35, 4.7, 10)+ring(1.45, 6.1, 10)+ring(.5, 7.3, 6); st = [(x*.17*s, y*.25*s, z*.17*s) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    A = dict(name=name, glb=name+'.glb', size=[round(2.9*s, 2), round(7.4*s, 2), round(2.9*s, 2)], protos=dict(
        stump=dict(mesh='stump', kind='prop', mat='wood', half=[round(.17*s, 3), round(.25*s, 3), round(.17*s, 3)], mass=70, toughness=9, collider='box', chunks=[]),
        trunk=dict(mesh='trunk', kind='prop', mat='wood', half=[round(.16*s, 3), round(hy, 3), round(.16*s, 3)], mass=round(360*s**3), toughness=1.5, collider='hull', chunks=[])),
        pieces=[dict(p='stump', t=[0, round(.25*s, 3), 0], floor=0, anchored=True), dict(p='trunk', t=[0, round(cy, 3), 0], floor=0)], links=[[0, 1, 13]])
    open(f'{sys.argv[1]}/{name}.json', 'w').write(json.dumps(A, separators=(',', ':'))); open(f'{sys.argv[1]}/{name}.glb', 'wb').write(glb([('stump', st), ('trunk', up)]))
