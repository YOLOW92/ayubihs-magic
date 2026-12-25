# 定格逐帧看动态：离参照多远、动能、角速度、悬空、穿墙、堆形。python3 dyn.py 场景 引擎…
import sys, json
import numpy as np
from rec import *
from pen import *
def load(s,e): f=f'out/snap/{s}@{e}.rec' if not s.startswith('pile') and s!='hulls' else f'out/micro/{s}@{e}.rec'; sc=f'data/snap/{s}.scene' if 'snap' in f else f'micro/{s}.scene'; m,A,X,u=snap(f); return f,sc,m,A,com(A,X,u),u
def cross(X,S,u):
    """中心走过的线段穿过不动的薄盒子（两端都在外面，最窄那面对穿）"""
    fx=S.fx; o=(fx[:,7:10].max(1)<100); fx=fx[o]; R=mat(fx[:,3:7]); h=fx[:,7:10]; t=cKDTree(fx[:,:3]); n=0; who=set(); rad=np.linalg.norm(h,axis=1); rm=rad.max()
    d=np.linalg.norm(np.diff(X[:,:,:3],axis=0),axis=2); F,B=np.nonzero((d>.08)&(d<3))
    a=X[F,B,:3]; b=X[F+1,B,:3]; i,j=pairs((a+b)/2,np.linalg.norm(b-a,axis=1)/2,fx[:,:3],rad,0); A=np.einsum('nji,nj->ni',R[j],a[i]-fx[j,:3]); C=np.einsum('nji,nj->ni',R[j],b[i]-fx[j,:3]); ax=h[j].argmin(1); r=np.arange(len(i)); x0,x1,H=A[r,ax],C[r,ax],h[j][r,ax]; o=(x0*x1<0)&(abs(x0)>H)&(abs(x1)>H); tt=x0/(x0-x1+1e-12); M=A+(C-A)*tt[:,None]; ins=np.ones(len(i),bool)
    for k in range(3): ins&=(k==ax)|(abs(M[:,k])<h[j][:,k])
    return len(set(zip(B[i[o&ins]],j[o&ins])))
if __name__=='__main__':
    s=sys.argv[1]; E=sys.argv[2:]; ref=load(s,'reference')[4]; dt=1/60
    print(f'== {s}   离参照的位移中位/九成（毫米）@0.25 0.5 1 秒 | 离参照的转角中位（度）@0.5 1 | 角速度中位@1 3 秒 | 末两秒还在挪(>2cm/s)件数 | 末两秒还在转(>0.2)件数 | 悬空件次 | 中心穿过死墙 | 掉地下 | 平均水平散开 | 质心高@2 4 末 | 最快')
    for e in E:
        f,sc,m,A,X,u=load(s,e); S=openrec(f,sc); T=len(X); v=np.diff(X[:,:,:3],axis=0)/dt; sp=np.linalg.norm(v,axis=2); W=np.linalg.norm(omega(X,dt),axis=2)
        r=[]; 
        for t in(15,30,60): d=np.linalg.norm(X[t,:,:3]-ref[t,:,:3],axis=1)*1000; r.append(f'{np.median(d):.0f}/{np.percentile(d,90):.0f}')
        an=[]; 
        for t in(30,60): an.append(f'{np.median(np.degrees(2*np.arccos(np.minimum(1,abs((X[t,:,3:]*ref[t,:,3:]).sum(1)))))):.1f}')
        net=np.linalg.norm(X[-1,:,:3]-X[-120,:,:3],axis=1)/2; mv=(net>.02).sum(); rt=(np.median(W[-120:],axis=0)>.2).sum()
        hov=0; bad=[]
        for fr,P,act,live,e_at in S.frames(range(30,T-12,24)):
            D,F,_=contacts(S,P,live,e_at,fr,.03); tch=np.zeros(S.U,bool); tch[D[0]]=tch[D[1]]=True; tch[F[0]]=True; own,k,c,R,h=_; low=np.full(S.U,9.); np.minimum.at(low,own,c[:,1]-np.abs(R[:,1,:]*h).sum(1)); free=~tch[u]&(low[u]>.03); slow=sp[fr:fr+10].max(0)<.3; q=np.nonzero(free&slow)[0]; hov+=len(q); bad+=[(fr,int(x)) for x in q[:2]]
        under=(X[-1,:,1]<-1.5).sum(); M=S.B[u,2]; cy=[f'{np.average(np.maximum(X[t,:,1],-1),weights=M):.2f}' for t in(120,240,T-1)]; xz=X[-1][:,[0,2]]; spread=np.median(np.linalg.norm(xz-X[0][:,[0,2]],axis=1))
        print(e.ljust(12),' '.join(r),'|',' '.join(an),'|',f'{np.median(W[60]):.2f} {np.median(W[180]):.2f}','|',mv,'|',rt,'|',hov,bad[:3],'|',cross(X,S,u),'|',under,'|',f'{spread:.2f}','|',' '.join(cy),'|',f'{sp.max():.0f}')
