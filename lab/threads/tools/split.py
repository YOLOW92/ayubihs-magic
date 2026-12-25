#!/usr/bin/env python3
"""把 prof.py 采的 .cpuprofile 归类：split.py <.run/out/标签> <源码副本> [场景…]；场景写 load 看载入每段的函数，写 tasks 看载入按活儿分的占核秒
用打包时的 source map 把每个函数还原到源文件和原始行号，再沿调用栈往上找“这一帧里是哪个系统、哪一趟”。
毫秒数的两种读法：采样是墙上时间，机器忙时把“被抢走”的也算进去；所以同时给出占比，并按主线程真实占核（schedstat）折算成“占核毫秒每帧”。"""
import sys,json,os,re,glob,bisect
from collections import defaultdict
O,D=sys.argv[1:3]; scenes=sys.argv[3:] or ['idle','fight','rewind']; B='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; BI={c:i for i,c in enumerate(B)}
class Map:
    def __init__(s,f):
        m=json.load(open(f)); s.src=[re.sub(r'^(\.\./)+','',x) for x in m['sources']]; s.rows=[]; si=ln=col=0
        for row in m['mappings'].split(';'):
            gc=0; R=[]
            for seg in row.split(','):
                if not seg: continue
                v=[];sh=x=0
                for ch in seg:
                    d=BI[ch]; x|=(d&31)<<sh
                    if d&32: sh+=5
                    else: v.append(-(x>>1) if x&1 else x>>1); sh=x=0
                gc+=v[0]
                if len(v)>=4: si+=v[1]; ln+=v[2]; col+=v[3]; R.append((gc,si,ln+1))
            s.rows.append(R)
    def at(s,l,c):
        if l<0 or l>=len(s.rows) or not s.rows[l]: return None
        R=s.rows[l]; i=max(0,bisect.bisect(R,(c,1e9))-1); return s.src[R[i][1]],R[i][2]
maps={}
def where(cf):
    u=cf['url'].split('/')[-1]
    if not u: return None
    if u not in maps: f=next(iter([x for x in [f'{D}/dist/assets/{u}.map',*glob.glob(f'{os.path.dirname(D.rstrip(chr(47)))}/mc-*/dist/assets/{u}.map')] if os.path.exists(x)]),''); maps[u]=Map(f) if os.path.exists(f) else None
    return maps[u].at(cf['lineNumber'],cf['columnNumber']) if maps[u] else (u,cf['lineNumber']+1)
def load(f):
    P=json.load(open(f)); N={}; par={}
    for n in P['nodes']:
        for c in n.get('children',[]): par[c]=n['id']
    for n in P['nodes']:
        cf=n['callFrame']; w=where(cf); f_=w[0] if w else ''; f_=re.sub(r'^.*node_modules/','npm:',f_); N[n['id']]=(cf['functionName'] or '(匿名)',f_,w[1] if w else 0)
    st={}
    def stack(i):
        if i in st: return st[i]
        r=[];j=i
        while j is not None: r.append(N[j]); j=par.get(j)
        st[i]=r; return r
    return P,stack
SYS={'src/character':'角色','src/spells':'法术','src/destruction':'破坏','src/city':'街区','src/fx':'特效','src/render/lights':'灯','src/audio':'声音','src/ui':'界面','src/mannequin':'人偶'}
def sysof(f):
    for k,v in SYS.items():
        if f.startswith(k): return v
    return '渲染' if f.startswith('src/render') else None
def nm(x): return f"{x[0]}@{x[1].replace('src/','').replace('.ts','')}:{x[2]}" if x[1] else x[0]
def kind(s):
    f=s[0]
    if f[1].startswith('npm:three'): return 'three 的脚本'
    if f[1].startswith('src/'): return '自己的脚本'
    if not f[1]:
        if f[0].startswith('('): return f[0]
        return 'GL 命令' if any(x[1].startswith('npm:three') or 'render' in x[1] or 'batch' in x[1] or 'texup' in x[1] or 'shareu' in x[1] for x in s[1:3]) else '浏览器自带函数'
    return '别的'
RL=open(f'{D}/src/render/index.ts').read().split('\n')
def passes(s):
    """render() 里是哪一趟：靠 pass('名字', …) 那行认匿名函数，靠函数名认其余"""
    n=[x for x in s if x[1]=='src/render/index.ts']; names=[x[0] for x in s]
    if 'WebGLShadowMap.render' in names or any(x[0]=='render' and 'WebGLShadowMap' in x[1] for x in s): return '阴影'
    for k,v in (('reflectFx','倒影里的特效'),('renderReflection','倒影'),('renderTop','俯视高度'),('buildDecals','贴花进格子'),('lightRows','灯阴影'),('bakeEnv','环境图'),('visStep','天穹遮蔽'),('tagReflect','扫场景打标签')):
        if any(x[0]==k for x in n): return v
    if 'buildLights' in names: return '灯进格子'
    if 'shareUniforms' in names: return '共用参数上传'
    for x in n:
        t=RL[x[2]-1] if x[2]-1<len(RL) else ''; m=re.search(r"pass\((?:prof \? 'shadow' : )?'(\w+)'",t)
        if x[0]=='(匿名)' and m: return {'main':'主画面','ao':'遮蔽','fx':'特效层','comp':'合成','taa':'TAA','bloom':'泛光','final':'上屏'}.get(m[1],m[1])
    if any(x[0].startswith('updateMatrixWorld') for x in s): return '更新矩阵'
    return '其余'
def runtime(sc):
    R=[x for x in json.load(open(f'{O}/run.json')) if x['scene']==sc]; acc=defaultdict(float); sub=defaultdict(float); kd=defaultdict(float); own=defaultdict(float); incl=defaultdict(float); fr=0; cpu=0; wall=0; k=0
    for r in R:
        P,stack=load(f"{O}/{sc}-{r['rep']}.cpuprofile"); n=r['frames']; tot=defaultdict(float)
        for i,d in zip(P['samples'],P['timeDeltas']): tot[i]+=d/1000
        busy=sum(v for i,v in tot.items() if stack(i)[0][0] not in('(idle)',)); q=r['cpu'].get('页面/主',0)/ (busy/n); k+=1; cpu+=r['cpu'].get('页面/主',0); wall+=busy/n; fr+=n
        for i,v in tot.items():
            s=stack(i); v=v/n*q; f=s[0]
            if f[0]=='(idle)': continue
            at=next((j for j in range(len(s)-1,-1,-1) if s[j][0]=='frame' and s[j][1]=='src/main.ts'),None)
            if at is None: a='不在主循环里：'+({'(program)':'浏览器自己','(garbage collector)':'垃圾回收','__bench':'测试台'}.get(f[0]) or next((sysof(x[1]) for x in reversed(s) if sysof(x[1])),None) or ('测试台' if any('perf' in x[0].lower() or '__bench' in x[0] or x[0] in('go','f') for x in s) else '其他')); b=''
            else:
                a=next((sysof(s[j][1]) for j in range(at-1,-1,-1) if sysof(s[j][1])),'主循环自身'); b=passes(s) if a=='渲染' else nm(s[max(0,at-3)]) if at>=3 else nm(s[0])
            acc[a]+=v; sub[a,b]+=v; kd[a,kind(s)]+=v; own[nm(f)]+=v
            for x in set(s[:at] if at is not None else s): incl[nm(x)]+=v
    T=lambda d:{x:y/k for x,y in d.items()}
    acc,sub,kd,own,incl=map(T,(acc,sub,kd,own,incl)); print(f"\n===== {sc}：{k} 遍共 {fr} 帧，主线程占核 {cpu/k:.2f} 毫秒每帧（采样墙上 {wall/k:.2f}）；下面都已折算成占核毫秒每帧")
    for a,v in sorted(acc.items(),key=lambda x:-x[1]):
        if v<.015: continue
        print(f"{v:7.3f}  {a}   [{' '.join(f'{q[1]} {w:.2f}' for q,w in sorted(kd.items(),key=lambda x:-x[1]) if q[0]==a and w>.02)}]")
        for (p,b),w in sorted(sub.items(),key=lambda x:-x[1]):
            if p==a and w>.03 and b: print(f"         {w:7.3f} {b}")
    print('-- 自身最多'); print('\n'.join(f'{v:7.3f} {x}' for x,v in sorted(own.items(),key=lambda x:-x[1])[:32])); print('-- 自己的函数，含被调用的'); print('\n'.join(f'{v:7.3f} {x}' for x,v in [z for z in sorted(incl.items(),key=lambda x:-x[1]) if '@' in z[0] and 'npm:' not in z[0]][:60]))
def loading():
    for f in sorted(glob.glob(f'{O}/load-*.cpuprofile')):
        J=json.load(open(f.replace('.cpuprofile','.json'))); P,stack=load(f); info=J['info']; end=P['endTime']; off=info['now']*1000-end; t=P['startTime']; marks=[(m[0][3:],m[1]) for m in info['marks'] if m[0].startswith('载入')]; own=defaultdict(lambda:defaultdict(float)); inc=defaultdict(lambda:defaultdict(float)); idle=defaultdict(float); dur=defaultdict(float)
        for i,d in zip(P['samples'],P['timeDeltas']):
            t+=d; ms=(t+off)/1000; g=[k for k,v in marks if v<=ms]; g=g[-1] if g else '开头'; s=stack(i); dur[g]+=d/1000
            if s[0][0]=='(idle)': idle[g]+=d/1000; continue
            own[g][nm(s[0])]+=d/1000
            for x in set(s): inc[g][nm(x)]+=d/1000
        print(f"\n===== {os.path.basename(f)} 载入 {J['wall']} 秒，负载 {J['load']}，别人占 {J['others_cores']} 核")
        T0=J['t0']; W=J['info']['wall']/1000-J['info']['now']/1000; B=defaultdict(lambda:defaultdict(float)); ms=[(k,v/1000+W) for k,v in marks]
        for ts,r in J['rows']:
            g=[k for k,v in ms if v<=ts]; g=g[-1] if g else '开头'
            for k,v in r.items(): B[g]['/'.join(k.split('/')[:2])]+=v[0]/1000
        for g in ['开头']+[k for k,_ in marks]:
            if dur[g]<5: continue
            print(f"\n== {g} {dur[g]/1000:.2f} 秒，主线程闲着 {idle[g]/1000:.2f}\n 各线程占核秒："+'  '.join(f'{k} {v:.2f}' for k,v in sorted(B[g].items(),key=lambda x:-x[1])[:9])+'\n 含被调用的：'+'\n   '.join(['']+[f'{v/1000:6.2f} {x}' for x,v in [z for z in sorted(inc[g].items(),key=lambda x:-x[1]) if '@' in z[0]][:26] if v>40])+'\n 自身：'+'  '.join(f'{x} {v/1000:.2f}' for x,v in sorted(own[g].items(),key=lambda x:-x[1])[:12] if v>40))
TASK=[('排练塌楼',('rehearse@destruction',)),('空跑预热（脚本）',('warm@','rehearse@fx','rehearse@character','beat@character')),('环境图',('bakeEnv',)),('第一帧预热绘制',('prewarm',)),
 ('规整顶点',('normalize@destruction',)),('凸包点和说明表',('toDef@destruction',)),('整层合并',('merge@destruction',)),('算包围球',('getBoundingSphereAt',)),('拷进总缓冲',('addGeometry@npm',)),('摆件登记',('add@destruction/view','index@destruction/query')),
 ('读 GLB',('GLTFLoader',)),('近圈楼解包',('buildNear',)),('远景解包',('buildFar',)),('地面',('buildGround','buildFarGround')),('树',('buildTrees','buildIslands')),('地上的零碎',('buildLitter','buildWires','createSignals')),('碎渣形状',('createGrit','createRubble')),
 ('材质压缩上传',('texload',)),('特效贴图',('KTX2Loader','load@fx')),('着色器编译',('compileAsync','WebGLRenderer.compile@')),('首帧其余',('frame@main',)),('物理线程收发',('onmessage@destruction',)),('垃圾回收',('(garbage collector)',)),('浏览器自己的（说不出是谁）',('(program)',))]
def tasks():
    """载入按活儿分：每段的墙上采样按“主线程真实占核 ÷ 采样里不空闲的时间”折算，等显卡进程同步的那点也被折进去，单项误差可能有三成"""
    A=defaultdict(lambda:defaultdict(list)); names=sorted(glob.glob(f'{O}/load-*.cpuprofile')); seen=set()
    for f in names:
        J=json.load(open(f.replace('.cpuprofile','.json'))); P,stack=load(f); info=J['info']; off=info['now']*1000-P['endTime']; t=P['startTime']; marks=[(m[0][3:],m[1]) for m in info['marks'] if m[0].startswith('载入')]; W=info['wall']/1000-info['now']/1000; busy=defaultdict(float); cpu=defaultdict(float); got=defaultdict(float)
        at=lambda ms:([k for k,v in marks if v<=ms] or ['开头'])[-1]
        for ts,r in J['rows']:
            g=at((ts-W)*1000); cpu[g]+=sum(v[0] for k,v in r.items() if k.startswith('页面/主/'))
        for i,d in zip(P['samples'],P['timeDeltas']):
            t+=d; g=at((t+off)/1000); s=stack(i)
            if s[0][0]=='(idle)': continue
            busy[g]+=d/1000; L=[nm(x) for x in s]; T=next((n for n,ks in TASK if any(k in x for x in L for k in ks)),'其他'); got[g,T]+=d/1000
        R=J.get('root','base')
        tot=defaultdict(float)
        for (g,T),v in got.items(): tot[T]+=v*cpu[g]/max(1,busy[g])/1000
        for T,v in tot.items(): A[T][R].append(v)
        A['合计'][R].append(sum(tot.values())); A['墙上'][R].append(J['wall']); 
        for T in ('显卡进程/主','页面/DedicatedWorker','页面/ThreadPoolForeg','页面/dav1d-worker','显卡进程/VizCompositorTh'): A['　线程 '+T][R].append(sum(v[0] for _,r in J['rows'] for k,v in r.items() if k.startswith(T))/1000)
    for T,d in sorted(A.items(),key=lambda x:-sum(x[1][next(iter(x[1]))])): print(f'{T:16s}  '+'   '.join(f"{R.split('/')[-1]} {' '.join(f'{x:.2f}' for x in v)}" for R,v in d.items()))
if scenes==['load']: loading()
elif scenes==['tasks']: tasks()
else:
    for s in scenes: runtime(s)
