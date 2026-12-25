import json,glob,sys,os,statistics as st
G={}
for f in sorted(glob.glob('out/perf/*.json')):
    v,t,c,r=os.path.basename(f)[:-5].split('@'); d=json.load(open(f)); G.setdefault((t,c),{}).setdefault(v,[]).append(d)
def find(d,k):
    if isinstance(d,dict):
        if k in d and isinstance(d[k],(int,float)): return d[k]
        for x in d.values():
            y=find(x,k)
            if y is not None: return y
    if isinstance(d,list):
        L=[find(x,k) for x in d]; L=[x for x in L if x is not None]
        if L: return st.median(L)
for (t,c),V in G.items():
    b=None
    for v,D in V.items():
        q={k:st.median([find(d,k) for d in D]) for k in('mean','p95','max','others')}
        if v.startswith('base'): b=q
    for v,D in V.items():
        q={k:st.median([find(d,k) for d in D]) for k in('mean','p95','max','others')}; print(t.ljust(20),c.ljust(4),v.ljust(26),'平均 %.3f 95 %.2f 最慢 %.2f 别人 %.2f'%(q['mean'],q['p95'],q['max'],q['others']), '' if not b else '相对 %+.1f%% %+.1f%%'%(100*(q['mean']/b['mean']-1),100*(q['p95']/b['p95']-1)),'n%d'%len(D))
