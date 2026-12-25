"""列出每个原型的三角形开销：python3 tris.py 资产名"""
import json, struct, sys, os, collections
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/city/'); n = sys.argv[1]; raw = open(R + json.load(open(R + n + '.json'))['glb'], 'rb').read(); jl = struct.unpack('<I', raw[12:16])[0]; G = json.loads(raw[20:20 + jl]); J = json.load(open(R + n + '.json'))
T = {m['name']: G['accessors'][m['primitives'][0]['indices']]['count'] // 3 for m in G['meshes']}; c = collections.Counter(p['p'] for p in J['pieces'])
for p, k in sorted(c.items(), key=lambda x: -x[1] * T[x[0]]): print(f"{p:14s} x{k:3d}  {T[p]:5d}  = {k * T[p]:6d}  {J['protos'][p]['kind']:7s} {J['protos'][p]['mass']:8.1f}kg half {J['protos'][p]['half']}")
print(sum(c[p] * T[p] for p in c), len(c), sum(c.values()))
