"""每个原型的三角形、下载开销：python3 tris.py 资产名"""
import json, struct, sys, os, collections
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/station/'); n = sys.argv[1]; J = json.load(open(R + n + '.json')); raw = open(R + J['glb'].replace('\\', '/').split('/')[-1], 'rb').read(); jl = struct.unpack('<I', raw[12:16])[0]; G = json.loads(raw[20:20 + jl])
T = {m['name']: G['accessors'][m['primitives'][0]['indices']]['count'] // 3 for m in G['meshes']}; V = {m['name']: G['accessors'][m['primitives'][0]['attributes']['POSITION']]['count'] for m in G['meshes']}; c = collections.Counter(p['p'] for p in J['pieces'])
for p, k in sorted(c.items(), key=lambda x: -x[1] * T[x[0]]): q = J['protos'][p]; print(f"{p:9s} x{k:2d} {T[p]:5d} = {k * T[p]:5d}  远 {T.get(q.get('lod'), T[p]):4d}  碎块 {len(q['chunks'])} 片 {sum(T[h['mesh']] for h in q['chunks']):5d} 面 {sum(V[h['mesh']] for h in q['chunks']):6d} 点  {q['kind']:6s} {q['mass']:7.0f}kg {q['half']}")
print('合计', sum(c[p] * T[p] for p in c), '件', sum(c.values()), '原型顶点', sum(V[p] + V.get(p + '_l', 0) for p in c), '碎块顶点', sum(V[h['mesh']] for p in c for h in J['protos'][p]['chunks']))
