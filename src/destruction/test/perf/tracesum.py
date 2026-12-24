import json,collections,time
def go(b,g,s,out,res):
    c=b.new_browser_cdp_session(); ev=[]; done=[0]
    c.on('Tracing.dataCollected',lambda e:ev.extend(e['value'])); c.on('Tracing.tracingComplete',lambda e:done.__setitem__(0,1))
    c.send('Tracing.start',{'transferMode':'ReportEvents','traceConfig':{'recordMode':'recordAsMuchAsPossible','includedCategories':['toplevel','v8','gpu','disabled-by-default-v8.gc','disabled-by-default-v8.cpu_profiler','__metadata']}})
    g.evaluate('(async()=>{const p=window.__probe;'+s.get('js','')+';await new Promise(r=>setTimeout(r,'+str(s.get('seconds',4)*1000)+'))})()')
    c.send('Tracing.end'); t=time.time()
    while not done[0] and time.time()-t<90: g.wait_for_timeout(200)
    P={};T={}
    for e in ev:
        if e.get('ph')=='M' and e['name']=='process_name': P[e['pid']]=e['args']['name']
        if e.get('ph')=='M' and e['name']=='thread_name': T[(e['pid'],e['tid'])]=e['args']['name']
    # 每个线程：顶层任务的墙钟和真 CPU
    by=collections.defaultdict(list)
    for e in ev:
        if e.get('ph')=='X': by[(e['pid'],e['tid'])].append(e)
    t0=min(e['ts'] for l in by.values() for e in l); t1=max(e['ts']+e.get('dur',0) for l in by.values() for e in l); W=(t1-t0)/1000; o=[f"== {s['trace']} 录了 {W:.0f} 毫秒"]
    rows=[]
    for k,l in by.items():
        l.sort(key=lambda e:(e['ts'],-e.get('dur',0))); end=0; wall=cpu=0
        for e in l:
            if e['ts']>=end: wall+=e.get('dur',0); cpu+=e.get('tdur',0); end=e['ts']+e.get('dur',0)
        rows.append((cpu,wall,P.get(k[0],'?'),T.get(k,'?'),k))
    for cpu,wall,p,t,k in sorted(rows,reverse=True)[:9]: o.append(f"  {p}/{t} 占CPU {cpu/10/W:.0f}% 墙钟 {wall/10/W:.0f}%")
    # 采样：每个线程里自身时间最多的函数
    prof={}
    for e in ev:
        if e['name'] in('Profile','ProfileChunk'):
            q=prof.setdefault((e['pid'],e['id']),{'n':{},'s':[],'d':[],'tid':None})
            if e['name']=='Profile': q['tid']=e['tid']
            d=e['args'].get('data',{}); cp=d.get('cpuProfile',{})
            for n in cp.get('nodes',[]): q['n'][n['id']]=(n['callFrame'],n.get('parent'))
            q['s']+=cp.get('samples',[]); q['d']+=d.get('timeDeltas',[])
    for (pid,i),q in prof.items():
        self=collections.Counter(); tot=collections.Counter(); 
        for n,d in zip(q['s'],q['d']):
            f=q['n'].get(n); 
            if not f: continue
            nm=lambda c:f"{c['functionName'] or '(匿名)'}:{c.get('lineNumber',0)}:{c.get('columnNumber',0)}"
            self[nm(f[0])]+=d; seen=set()
            while f:
                k=nm(f[0])
                if k not in seen: seen.add(k); tot[k]+=d
                f=q['n'].get(f[1]) if f[1] else None
        A=sum(self.values()) or 1
        if A<W*50: continue
        o.append(f"  -- {T.get((pid,q['tid']),'?')} 自身 "+', '.join(f'{k} {v/10/W:.1f}%' for k,v in self.most_common(s.get('top',26)))); o.append('     累计 '+', '.join(f'{k} {v/10/W:.1f}%' for k,v in tot.most_common(s.get('top',26)+14)))
    # 显卡进程里最费的任务名
    G=collections.Counter()
    for k,l in by.items():
        if 'GPU' in P.get(k[0],''):
            for e in l: G[e['name']]+=e.get('dur',0)
    o.append('  显卡进程 '+', '.join(f'{k} {v/10/W:.0f}%' for k,v in G.most_common(8)))
    G=collections.Counter()
    for k,l in by.items():
        if 'ThreadPool' in T.get(k,''):
            for e in l: G[e['name']+('/'+e['cat'][:24] if 'cat' in e else '')]+=e.get('dur',0)
    o.append('  后台线程 '+', '.join(f'{k} {v/10/W:.0f}%' for k,v in G.most_common(16)))
    G=collections.Counter()
    for k,l in by.items():
        if 'gc' in ''.join(e['cat'] for e in l[:50]) or 1:
            for e in l:
                if 'gc' in e['cat'] or e['name'].startswith(('V8.GC','MajorGC','MinorGC')): G[T.get(k,'?')[:14]+' '+e['name']]+=e.get('dur',0)
    o.append('  回收 '+', '.join(f'{k} {v/10/W:.1f}%' for k,v in G.most_common(14)))
    open(f"{out}/{s['trace']}.trace.txt",'w').write('\n'.join(o)+'\n')
