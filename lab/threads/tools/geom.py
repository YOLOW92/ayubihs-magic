#!/usr/bin/env python3
"""几何账：每个可破坏资产的原型顶点、整层合并后的顶点和索引，算“合并放打包时”要多下载多少。只读 GLB 的头，本机一秒跑完。"""
import json,struct,glob,os,collections
R='public/assets/city/'; lay=json.load(open('src/city/layout.json')); use=collections.Counter([b['a'] for b in lay['buildings']]+[i['a'] for i in lay['items']]); T=collections.Counter(); rows=[]
for f in sorted(glob.glob(R+'*.json')):
    a=json.load(open(f))
    if 'protos' not in a: continue
    g=open(R+a['glb'].split('/')[-1],'rb').read(); n=struct.unpack('<I',g[12:16])[0]; j=json.loads(g[20:20+n]); V={}; I={}
    for m in j['meshes']: V[m['name']]=sum(j['accessors'][p['attributes']['POSITION']]['count'] for p in m['primitives']); I[m['name']]=sum(j['accessors'][p['indices']]['count'] if 'indices' in p else 0 for p in m['primitives'])
    nm={}
    for x in j.get('nodes',[]):
        if 'mesh' in x: nm[x['name']]=j['meshes'][x['mesh']]['name']
    v=lambda k:V.get(k,V.get(nm.get(k),0)); i=lambda k:I.get(k,I.get(nm.get(k),0)); names=set()
    for p in a['protos'].values(): names|={p['mesh'],*([p['lod']] if p.get('lod') else []),*[c['mesh'] for c in p['chunks']]}
    pv=sum(map(v,names)); pi=sum(map(i,names)); fl=collections.Counter(q['floor'] for q in a['pieces']); L=lambda f:sum(f(a['protos'][q['p']]['mesh'])+(f(a['protos'][q['p']]['lod']) if a['protos'][q['p']].get('lod') else 0) for q in a['pieces']); mv=L(v); mi=L(i)
    rows.append((a['name'],os.path.getsize(f),len(g),len(a['pieces']),pv,mv,use[a['name']])); T.update(json=os.path.getsize(f),glb=len(g),原型顶点=pv,原型索引=pi,合并顶点=mv,合并索引=mi,资产=1)
for r in sorted(rows,key=lambda r:-r[5])[:12]: print('%-14s json %7d glb %9d 件 %5d 原型顶点 %7d 合并顶点 %8d 摆 %d'%r)
print(dict(T)); print('原型打包后 %.1f MB，合并后 %.1f MB（每顶点 40 字节，索引 4 字节）'%((T['原型顶点']*40+T['原型索引']*4)/1e6,(T['合并顶点']*40+T['合并索引']*4)/1e6))
