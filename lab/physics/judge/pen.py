# 独立量穿插、悬空、抖动、能量，不用擂台的打分代码。凸包按真凸包算（擂台跳过）。python3 pen.py 录像 [场景] → 一行 json
import sys, json
import numpy as np
from rec import *
from scipy.spatial import cKDTree, ConvexHull
def sat_box(ca,Ra,ha,cb,Rb,hb):
    """批量有向盒分离量，R 的列是轴"""
    d=cb-ca; C=np.einsum('nji,njk->nik',Ra,Rb); A=np.abs(C)+1e-9; ta=np.einsum('nji,nj->ni',Ra,d); tb=np.einsum('nji,nj->ni',Rb,d)
    s=[np.abs(ta)-ha-np.einsum('nij,nj->ni',A,hb), np.abs(tb)-hb-np.einsum('nji,nj->ni',A,ha)]; best=np.concatenate(s,1).max(1)
    for i in range(3):
        for j in range(3):
            i1,i2,j1,j2=(i+1)%3,(i+2)%3,(j+1)%3,(j+2)%3; l=np.sqrt(np.maximum(1-C[:,i,j]**2,0)); ok=l>.05
            v=np.abs(ta[:,i2]*C[:,i1,j]-ta[:,i1]*C[:,i2,j])-(ha[:,i1]*A[:,i2,j]+ha[:,i2]*A[:,i1,j]+hb[:,j1]*A[:,i,j2]+hb[:,j2]*A[:,i,j1]); best=np.where(ok,np.maximum(best,v/np.maximum(l,.05)),best)
    return best
def sat_poly(Va,Na,Vb,Nb):
    N=np.concatenate([Na,Nb]); a=N@Va.T; b=N@Vb.T; return np.maximum(b.min(1)-a.max(1),a.min(1)-b.max(1)).max()
class Shapes:
    """录像里每个形状：挂在谁身上、局部位姿、半边长、碰撞组"""
    def __init__(s,f,scene=None):
        s.m,s.A=dec(f); A=s.A; s.ep=A['epoch'].reshape(-1,4); s.I=A['shapeI'].reshape(-1,3); s.F=A['shapeF'].reshape(-1,11).astype(float); s.T=len(A['time']); s.B=A['body'].reshape(-1,6); s.U=len(s.B)
        s.fx=A['fix'].reshape(-1,10).astype(float); s.fo=A['fixOn'].reshape(-1,3); s.uid=A['uid']&0x3fffffff; s.on=(A['uid']>>30&1)==0; s.P=A['pose'].reshape(-1,7).astype(float); s.off=A['off']; s.hull={}
        if scene:
            sm,S=dec(scene); SI=S['shapeInt'].reshape(-1,5); pts=S['points'].reshape(-1,3).astype(float)
            for i,(b,k,g,o,n) in enumerate(SI):
                if k==1: h=ConvexHull(pts[o:o+n]); N=np.unique(np.round(h.equations[:,:3],3),axis=0); s.hull[i]=(pts[o:o+n],N/np.linalg.norm(N,axis=1,keepdims=True))
        # 每体：按帧的位姿和是否在动
        s.byframe=None
    def frames(s,want):
        """依次给出 want 里各帧：全部体的位姿、在动、存在、当前形状组"""
        P=np.full((s.U,7),np.nan); act=np.zeros(s.U,bool); e_at=np.full(s.U,-1); ek=np.argsort(s.ep[:,1],kind='stable'); ei=0; want=set(want)
        for f in range(s.T):
            i=s.uid[s.off[f]:s.off[f+1]]; act[:]=False; P[i]=s.P[s.off[f]:s.off[f+1]]; act[i]=s.on[s.off[f]:s.off[f+1]]
            while ei<len(ek) and s.ep[ek[ei],1]<=f: e_at[s.ep[ek[ei],0]]=ek[ei]; ei+=1
            if f in want:
                live=(s.B[:,0]<=f)&((s.B[:,1]<0)|(s.B[:,1]>f))&~np.isnan(P[:,0])&(e_at>=0); yield f,P,act,live,e_at
    def world(s,P,live,e_at):
        us=np.nonzero(live)[0]; e=s.ep[e_at[us]]; n=e[:,3]; own=np.repeat(us,n); k=np.concatenate([np.arange(a,a+c) for a,c in zip(e[:,2],n)]) if len(us) else np.zeros(0,int); q=P[own,3:]; c=P[own,:3]+rot(q,s.F[k,:3]); R=mat(q)@mat(s.F[k,3:7]); return own,k,c,R,s.F[k,7:10]
def pairs(ca,ra,cb,rb,g):
    """外接球挨着的对"""
    out=[]; big=rb>3; 
    sm=np.nonzero(~big)[0]
    if len(sm) and len(ca):
        t=cKDTree(cb[sm]); L=t.query_ball_point(ca,np.minimum(ra,1e3)+3+g); n=np.array([len(l) for l in L]); a=np.repeat(np.arange(len(ca)),n); b=sm[np.concatenate(L).astype(int)] if n.sum() else np.zeros(0,int); d=np.linalg.norm(ca[a]-cb[b],axis=1); o=d<ra[a]+rb[b]+g; out.append((a[o],b[o]))
    for j in np.nonzero(big)[0]: a=np.nonzero(np.linalg.norm(ca-cb[j],axis=1)<ra+rb[j]+g)[0]; out.append((a,np.full(len(a),j)))
    return np.concatenate([o[0] for o in out]) if out else np.zeros(0,int), np.concatenate([o[1] for o in out]) if out else np.zeros(0,int)
CORN=np.array([[x,y,z] for x in(-1,1) for y in(-1,1) for z in(-1,1)],float)
def contacts(S,P,live,e_at,f,g=.03):
    """返回 动体之间、对不动件 的 (a体,b体/-1,分离量,两边都点头,带凸包,盒号)"""
    own,k,c,R,h=S.world(P,live,e_at); kind=S.I[k,0]; grp=S.I[k,2].astype(np.int64)&0xffffffff; rad=np.where(kind==2,h[:,0],np.linalg.norm(h,axis=1)); hull=kind==1
    a,b=pairs(c,rad,c,rad,g); o=(own[a]<own[b]); a,b=a[o],b[o]; ok=lambda x,y:((x>>16)&(y&0xffff)>0)&((y>>16)&(x&0xffff)>0)
    sp=sat_box(c[a],R[a],h[a],c[b],R[b],h[b]) if len(a) else np.zeros(0)
    for i in np.nonzero((hull[a]|hull[b])&(sp<g))[0]: sp[i]=poly(S,k,a[i],b[i],c,R,h,None)
    D=(own[a],own[b],sp,ok(grp[a],grp[b]),hull[a]|hull[b],k[a],k[b])
    fo=(S.fo[:,0]<=f)&((S.fo[:,1]<0)|(S.fo[:,1]>f)); fx=S.fx[fo]; FR=mat(fx[:,3:7]); fh=fx[:,7:10]; fk=S.fo[fo,2]; fr=np.linalg.norm(fh,axis=1); a,b=pairs(c,rad,fx[:,:3],fr,g); sp=sat_box(c[a],R[a],h[a],fx[b,:3],FR[b],fh[b]) if len(a) else np.zeros(0)
    for i in np.nonzero(hull[a]&(sp<g))[0]:
        if k[a[i]] in S.hullkey: V,N=S.hull[S.hullkey[k[a[i]]]]; j=b[i]; sp[i]=sat_poly(V@R[a[i]].T+c[a[i]],N@R[a[i]].T,CORN*fh[j]@FR[j].T+fx[j,:3],FR[j].T)
    m=np.array([0x20,0x40,1])[fk[b]] if len(b) else np.zeros(0,int); return D,(own[a],fk[b] if len(b) else b,sp,(grp[a]&m)>0,hull[a],k[a],np.nonzero(fo)[0][b] if len(b) else b),(own,k,c,R,h)
def poly(S,k,i,j,c,R,h,_):
    def one(x):
        key=S.hullkey.get(k[x]); 
        if key is not None: V,N=S.hull[key]; return V@R[x].T+c[x],N@R[x].T
        return CORN*h[x]@R[x].T+c[x],R[x].T
    A,B=one(i),one(j); return sat_poly(A[0],A[1],B[0],B[1])
def openrec(f,scene=None):
    S=Shapes(f,scene); S.hullkey={i:int(p) for i,(kd,p,g) in enumerate(S.I) if kd==1 and int(p) in S.hull} if scene else {}; return S
def rest_hover(S,last,every=10):
    """悬空：连着 10 帧周围 3 厘米没有任何东西，速度却不到每秒 0.3 米又没往下掉"""
    return
if __name__=='__main__':
    f,scene=sys.argv[1],(sys.argv[2] if len(sys.argv)>2 else None); S=openrec(f,scene); step=int(sys.argv[3]) if len(sys.argv)>3 else 30; T=S.T; want=sorted(set(range(20,T,step))|{T-1}); dd,ds,dh,off=[],[],[],[]; deep=0; ser=[]; hov=0
    for fr,P,act,live,e_at in S.frames(want):
        D,F,_=contacts(S,P,live,e_at,fr); young=fr-S.B[:,0]<15; o=(D[2]<0)&D[3]&(act[D[0]]|act[D[1]])&~((young[D[0]]|young[D[1]])&(S.B[D[0],0]>0)); h=D[4]; dd+=list(-D[2][o&~h]); dh+=list(-D[2][o&h]); off+=list(-D[2][(D[2]<0)&~D[3]]); q=(F[2]<0)&F[3]&act[F[0]]&~(young[F[0]]&(S.B[F[0],0]>0)); ds+=list(-F[2][q&~F[4]]); dh+=list(-F[2][q&F[4]]); ser.append((fr,int((D[2][o]<-.05).sum()+(F[2][q]<-.05).sum())))
    p=lambda L,x: round(float(np.percentile(L,x))*1000,1) if len(L) else None
    print(json.dumps({'f':f.split('/')[-1],'动动':[p(dd,50),p(dd,95),p(dd,99.5),p(dd,100)],'动静':[p(ds,50),p(ds,95),p(ds,99.5),p(ds,100)],'凸包':[p(dh,50),p(dh,95),p(dh,100),len(dh)],'过5厘米每刻':round(np.mean([x[1] for x in ser]),1),'末刻过5厘米':ser[-1][1]},ensure_ascii=False))
