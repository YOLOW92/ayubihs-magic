# 塌楼测试用的盒子替身：外皮照旧大楼（tower_?0.json）原样，里头按 docs/TOWER.md 的柱网、楼板、剪力墙、楼梯、侧背墙和一点家具摆成规则盒子。只给物理用，没有画面。
# 调塌法不用等模型，run.sh fell 会在云机器上自动跑它（要 numpy）：  python3 src/destruction/test/proto.py [a b c]   →  .run/destr/proto_a.json …
# 另可给目录：IN=旧资产在哪 OUT=写到哪。连接的规则和 assets-src/buildings/kit.py 的 autolink 一致
import json, math, os, sys
from collections import Counter
import numpy as np
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../..'); IN=os.environ.get('IN') or ROOT+'/public/assets/city'; OUT=os.environ.get('OUT') or ROOT+'/.run/destr'
if len(sys.argv)!=2:
    for t in sys.argv[1:] or 'abc': assert os.spawnv(os.P_WAIT,sys.executable,[sys.executable,os.path.abspath(__file__),t])==0
    sys.exit()
T=sys.argv[1]
J=json.load(open(f'{IN}/tower_{T}0.json')); P=J['protos']; Q=J['pieces']
W,D,n=dict(a=(20.,20.,14),b=(30.,20.,12),c=(28.,16.,11))[T]; EXP=dict(a=8,b=8,c=9)[T]; two=T=='a'; DP=5.6; H=3.2; H1=3.8; ST=.18; LOW=6
F=[.15,.15+H1]+[.15+H1+H*(i+1) for i in range(n)]
XS=dict(a=[-9.69,-5.097,-.503,4.09],b=[-14.69,-8.814,-2.938,2.938,8.814,14.69],c=[-13.69,-8.214,-2.738,2.738,8.214,13.69])[T]
ZS=dict(a=[4.09,-.503,-5.097,-9.69],b=[4.09,-.503,-5.097,-9.69],c=[2.09,-2.8,-7.69])[T]
HOLE=dict(a=(1,1),b=(2,1),c=(2,0))[T]
X1=4.09 if two else W/2
DENS=2350
pr={}; out=[]
for q in Q: # 外皮、临街一到六层的屋里照搬；核心、混凝土板和梁、上层的临街屋里换掉
    p=P[q['p']]; f=q['floor']; k=p['kind']
    if k=='core' or (k=='slab' and p['mat']=='concrete'): continue
    if p['mat']=='concrete' and k=='beam': continue
    if f>=100+LOW: continue
    out.append(dict(q)); pr[q['p']]=p
def proto(name,kind,mat,half,mass,tough,nc):
    if name in pr: return
    h=list(half); C=[]
    if nc>1:
        ax=int(np.argmax(h)); o=[i for i in range(3) if i!=ax]; b=o[0] if h[o[0]]>h[o[1]] else o[1]
        nb=2 if h[b]>h[ax]*.45 and nc>=4 else 1; na=max(1,round(nc/nb)); 
        for i in range(na):
            for j in range(nb):
                c=[0,0,0]; e=h[:]; e[ax]=h[ax]/na; c[ax]=-h[ax]+h[ax]*(2*i+1)/na; e[b]=h[b]/nb; c[b]=-h[b]+h[b]*(2*j+1)/nb; C.append(dict(mesh=f'{name}_c{len(C)}',pos=c,half=e,mass=mass/(na*nb)))
    pr[name]=dict(mesh=name,kind=kind,mat=mat,half=h,mass=mass,toughness=tough,collider='box',chunks=C)
def put(name,t,f,anc=False,yaw=0):
    d=dict(p=name,t=[float(x) for x in t],floor=f)
    if yaw: d['q']=[0,math.sin(math.radians(yaw)/2),0,math.cos(math.radians(yaw)/2)]
    if anc: d['anchored']=True
    out.append(d)
def con(name,kind,wx,h,wz,tough,nc): proto(name,kind,'concrete',(wx/2,h/2,wz/2),wx*h*wz*DENS,tough,nc)
def slab(x0,x1,z0,z1,f,t,nc):
    wx,wz=round(x1-x0,3),round(abs(z1-z0),3); nm=f'S{wx}x{wz}_{t}'; con(nm,'slab',wx,t,wz,1.7,nc); put(nm,((x0+x1)/2,F[f]-t/2,(z0+z1)/2),f,f==0)
BAY,NB=dict(a=(4.8,3),b=(5.,6),c=(4.,7))[T]
CC=.62; Zf=D/2; ZB=Zf-5.91
colh=lambda f:(H1 if f==0 else H)-ST-.001
fr=[min(max(-W/2+BAY*i,-W/2+CC/2+.05),W/2-CC/2-.05) for i in range(NB+1)]
if two: frontcols=[(-9.64,Zf-.98)]+[(-10+4.8*i,Zf-.98) for i in (1,2,3)]+[(9.02,Zf-.98)]+[(9.02,4.4-4.8*i) for i in (0,1,2)]+[(9.02,-9.64)]
else: frontcols=[(x,Zf-.98) for x in fr]
for f in range(n+1):
    t=.3 if f==0 else ST
    for i in range(NB):
        x0=-W/2+BAY*i; x1=x0+BAY
        slab(x0,x1,Zf-.27,Zf-2.935,f,t,4); slab(x0,min(x1,4.09) if two else x1,Zf-2.935,ZB,f,t,4)
    if two:
        slab(4.4,9.73,9.73,7.065,f,t,4); slab(4.09,9.73,7.065,4.4,f,t,4)
        for i in range(3): z0=4.4-4.8*i; slab(7.065,9.73,z0,z0-4.8,f,t,4); slab(4.09,7.065,z0,z0-4.8,f,t,4)
    nx,nz=len(XS)-1,len(ZS)-1; TX=np.linspace(-W/2,X1,nx+1); TZ=np.linspace(ZB,-D/2,nz+1)
    for i in range(nx):
        for j in range(nz):
            if (i,j)==HOLE and 0<f<n: continue
            slab(TX[i],TX[i+1],TZ[j],TZ[j+1],f,t,7)
i,j=HOLE; hx0,hx1,hz1,hz0=TX[i],TX[i+1],TZ[j],TZ[j+1]
for f in range(n):
    h=colh(f); hh=H1 if f==0 else H; cn='col_1f' if f==0 else 'col'; con(cn,'column',CC,h,CC,3.2 if f==0 else 3.0,5)
    for x,z in frontcols: put(cn,(x,F[f]+h/2,z),0 if f==0 else 100+f)
    for x in XS:
        for z in ZS: put(cn,(x,F[f]+h/2,z),100+f)
    yb=F[f+1]-ST-.25
    def beam(l,x,z,yaw=0):
        nm=f'B{round(l,3)}'; con(nm,'beam',round(l,3),.5,.34,2.4,4); put(nm,(x,yb,z),100+f if f else 0,yaw=yaw)
    if two:
        a=[c for c in frontcols if c[1]==Zf-.98]; b=[c for c in frontcols if c[0]==9.02]
        for p0,p1 in zip(a[:-1],a[1:]): beam(p1[0]-p0[0]-CC,(p0[0]+p1[0])/2,Zf-.98)
        for p0,p1 in zip(b[:-1],b[1:]): beam(p0[1]-p1[1]-CC,9.02,(p0[1]+p1[1])/2,90)
    else:
        for p0,p1 in zip(frontcols[:-1],frontcols[1:]): beam(p1[0]-p0[0]-CC,(p0[0]+p1[0])/2,Zf-.98)
    for zi,z in enumerate(ZS):
        for k in range(len(XS)-1):
            if k==HOLE[0] and zi in (HOLE[1],HOLE[1]+1): continue
            beam(XS[k+1]-XS[k]-CC,(XS[k]+XS[k+1])/2,z)
    # 井筒：每层五片剪力墙
    s=f'{hh}'; tw=.2
    lx=XS[i+1]-XS[i]-CC; lz=ZS[j]-ZS[j+1]-CC; cx=(XS[i]+XS[i+1])/2; cz=(ZS[j]+ZS[j+1])/2
    con('Wx'+s,'core',lx,hh-.001,tw,2.6,6); con('Wz'+s,'core',tw,hh-.001,lz,2.6,6); lm=hz1-hz0-2*tw; con('Wm'+s,'core',tw,hh-.001,lm,2.6,6)
    y=F[f]+hh/2; put('Wx'+s,(cx,y,hz1-tw/2),f); put('Wx'+s,(cx,y,hz0+tw/2),f); put('Wz'+s,(hx0+tw/2,y,cz),f); put('Wz'+s,(hx1-tw/2,y,cz),f); put('Wm'+s,((hx0+hx1)/2,y,(hz0+hz1)/2),f)
    # 楼梯
    sw=(hx1-hx0)/2-.35; proto('ST'+s,'stair','steel',(sw/2,hh/2-.1,1.4),380,1.,3); put('ST'+s,(hx0+.2+sw/2+.05,y,(hz0+hz1)/2),100+f); proto('LD','stair','steel',(sw/2,.07,.5),130,1.,3); put('LD',(hx0+.2+sw/2+.05,F[f]+hh/2,hz0+.2+.51),100+f)
    # 侧墙、背墙
    if f<EXP:
        ln=D-DP
        for side in ('l',) if two else ('l','r'):
            m=3 if T!='c' else 2; w=ln/m; nm=f'Vz{w:.2f}_{hh}'; proto(nm,'wall','concrete',(.07,hh/2-.005,w/2-.005),w*hh*.14*DENS,1.2,3)
            for k in range(m): put(nm,((-W/2-.07) if side=='l' else W/2+.07,y,-D/2+w*(k+.5)),f)
        m=dict(a=3,b=5,c=5)[T]; x1=4.4 if two else W/2; w=(x1+W/2)/m; nm=f'Vx{w:.2f}_{hh}'; proto(nm,'wall','concrete',(w/2-.005,hh/2-.005,.07),w*hh*.14*DENS,1.2,3)
        for k in range(m): put(nm,(-W/2+w*(k+.5),y,-D/2-.07),f)
    # 屋里：背墙、吊顶、隔墙、两件家具一格
    R=100+f
    proto('FW','wall','wood',(1.9,1.3,.05),260,.35,3); proto('CE','prop','concrete',(2.2,.03,2.2),95,.34,2); proto('PW','wall','wood',(.05,1.25,1.9),170,.35,3); proto('CL','prop','wood',(1.2,.6,1.3),160,.5,2); proto('SH','prop','wood',(.6,.9,.2),55,.5,3)
    for k in range(nx): put('FW',((XS[k]+XS[k+1])/2,F[f]+1.3,ZB+.26),0 if f==0 else R)
    if two:
        for k in range(3): put('FW',(4.35,F[f]+1.3,(ZS[k]+ZS[k+1])/2),0 if f==0 else R,yaw=90)
    for k in range(nx):
        for m in range(nz):
            if (k,m)==HOLE: continue
            mx,mz=(TX[k]+TX[k+1])/2,(TZ[m]+TZ[m+1])/2; put('CE',(mx,F[f+1]-ST-.5-.08,mz),R); put('CL',(mx-.6,F[f]+.601,mz),R); put('SH',(mx+1.5,F[f]+.901,mz-1.7),R)
            if k and (k-1,m)!=HOLE and k%2: put('PW',(TX[k]+.0,F[f]+1.25,mz),R)
    if f>=LOW:
        for i2 in range(NB): put('CL',(-W/2+BAY*(i2+.5),F[f]+.601,Zf-2.9),R); put('CE',(-W/2+BAY*(i2+.5),F[f+1]-ST-.58,Zf-3.),R)
        if two:
            for i2 in range(3): put('CL',(7.1,F[f]+.601,4.4-4.8*(i2+.5)),R); put('CE',(7.,F[f+1]-ST-.58,4.4-4.8*(i2+.5)),R)
# 屋顶小屋
proto('Hw','wall','concrete',(3.2,1.7,.075),6000,1.2,4); proto('Hs','wall','concrete',(.075,1.7,2.2),4000,1.2,3); proto('Ht','slab','concrete',(3.2,.09,2.4),6*2.35e3*.18*5,1.6,5)
hub=[q for q in Q if q['p']=='hut'][0]['t']
for s_ in (-1,1): put('Hw',(hub[0],F[n]+1.7,hub[2]+s_*2.32),n); put('Hs',(hub[0]+s_*3.12,F[n]+1.7,hub[2]),n)
put('Ht',(hub[0],F[n]+3.4+.09,hub[2]),n)
# 连接
STR={('column','slab'):(5000,900,2500),('beam','column'):(5000,500,1600),('beam','slab'):(900,150,700),('slab','slab'):(300,30,160),('column','column'):(5000,800,2500),('core','slab'):(2500,200,900),('beam','core'):(3000,300,1200),('core','core'):(2500,300,1500),('slab','wall'):(260,40,150),('beam','wall'):(160,30,120),('column','wall'):(120,20,90),('wall','wall'):(70,6,40),('core','wall'):(120,20,90),('beam','beam'):(3000,100,600),('slab','stair'):(300,40,160),('stair','stair'):(400,50,200),('stair','wall'):(150,12,60),('beam','stair'):(300,40,160),('column','stair'):(300,40,160),('column','core'):(3000,300,1500),('core','stair'):(300,40,160)}
def rm(q): x,y,z,w=q; return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
N=len(out); h=np.array([abs(rm(q.get('q',[0,0,0,1])))@pr[q['p']]['half'] for q in out]); t=np.array([q['t'] for q in out]); lo,hi=t-h,t+h; done={}
for a in range(N):
    ov=np.minimum(hi[a],hi[a+1:])-np.maximum(lo[a],lo[a+1:])
    for q in np.where((ov>-.03).all(1))[0]:
        b=a+1+int(q); o=np.sort(np.maximum(ov[q],0)); ar=max(o[1],.005)*max(o[2],.02); A,B=pr[out[a]['p']],pr[out[b]['p']]; k=tuple(sorted((A['kind'],B['kind'])))
        if o[1]<=0 and o[2]<=0: continue
        if 'glass' in k: v=1.
        elif k in STR: c,x,y=STR[k]; v=min(max(c*ar,x),y)
        else: m=min(A['mass'],B['mass']); v=min(max(m*9.81*4/1000,1.5),60)*(1 if ar>.01 else .5)
        if k==('column','wall') and ar<.01: continue
        done[(a,b)]=v
par=list(range(N))
def root(i):
    while par[i]!=i: par[i]=par[par[i]]; i=par[i]
    return i
for a,b in done: par[root(a)]=root(b)
orph=0
while 1:
    base={root(i) for i,q in enumerate(out) if q.get('anchored')}; gs={}
    for i in range(N): gs.setdefault(root(i),[]).append(i)
    lone=[g for g in gs if g not in base]
    if not lone: break
    for g0 in lone:
        g=gs[g0]; rest=np.array([i for i in range(N) if root(i)!=root(g0) and pr[out[i]['p']]['kind']!='glass']); best=None
        for i in g:
            d=np.linalg.norm(np.maximum(0,np.maximum(lo[i]-hi[rest],lo[rest]-hi[i])),axis=1); k=int(d.argmin())
            if best is None or d[k]<best[0]: best=(float(d[k]),i,int(rest[k]))
        _,a,b=best; m=min(sum(pr[out[i]['p']]['mass'] for i in g),4000); done[(min(a,b),max(a,b))]=min(max(m*9.81*4/1000,1.5),80); par[root(a)]=root(b); orph+=1
use={q['p'] for q in out}; J['protos']={k:v for k,v in pr.items() if k in use}; J['pieces']=out; J['links']=[[a,b,round(v,1)] for (a,b),v in sorted(done.items())]
J['name']=f'proto_{T}'; os.makedirs(OUT,exist_ok=True); json.dump(J,open(f'{OUT}/proto_{T}.json','w'))
print(T,'件',N,'连接',len(done),'补连',orph,'吨',round(sum(pr[q['p']]['mass'] for q in out)/1e3),'碎块',sum(len(pr[q['p']]['chunks']) for q in out),Counter(pr[q['p']]['kind'] for q in out))
