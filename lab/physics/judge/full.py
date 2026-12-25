# 整局录像独立量一遍。python3 full.py 录像 → 一行 json
import sys, json
from rec import *
from pen import *
f=sys.argv[1]; S=openrec(f); T=S.T; dt=1/60; U=S.U; one=np.zeros(U,bool)
for b in range(U): pass
fx=S.fx; fo=S.fo; small=fx[:,7:10].max(1)<100; FI=np.nonzero(small)[0]; fc=fx[FI]; FR=mat(fc[:,3:7]); fh=fc[:,7:10]; frad=np.linalg.norm(fh,axis=1); tree=cKDTree(fc[:,:3]); rmax=frad.max()
prevC=None; cross=0; crossv=[]; crosskind=[0,0,0]; hist=[]; dd=[];ds=[];off=[]; hov=0; hovl=[]; vmax=0; big=0; nb=0; gacc=[]; C2=None; V1=None; rotj=[]; ser=[]; fast=0; under=0
crossed=set()
for fr,P,act,live,e_at in S.frames(range(T)):
    L=live&act; e=S.ep[np.maximum(e_at,0)]; single=e[:,3]==1; k=e[:,2]; k=np.minimum(k,len(S.F)-1); C=P[:,:3]+rot(np.nan_to_num(P[:,3:]),S.F[k,:3]); q=L&single; 
    if prevC is not None:
        o=np.nonzero(q&prevq&(ek==k))[0]; a=prevC[o]; b=C[o]; d=np.linalg.norm(b-a,axis=1); m=(d>.12)&(d<1.6); o,a,b,d=o[m],a[m],b[m],d[m]; fast=max(fast,d.max()/dt if len(d) else 0)
        if len(o):
            i,j=pairs((a+b)/2,d/2,fc[:,:3],frad,0); w=(fo[FI[j],0]<=fr-1)&((fo[FI[j],1]<0)|(fo[FI[j],1]>fr+1)); i,j=i[w],j[w]
            if len(i):
                A=np.einsum('nji,nj->ni',FR[j],a[i]-fc[j,:3]); B=np.einsum('nji,nj->ni',FR[j],b[i]-fc[j,:3]); ax=fh[j].argmin(1); r=np.arange(len(i)); x0,x1,H=A[r,ax],B[r,ax],fh[j][r,ax]; g=(x0*x1<0)&(abs(x0)>H)&(abs(x1)>H); tt=x0/(x0-x1+1e-12); M=A+(B-A)*tt[:,None]; g&=np.all((np.arange(3)[None]==ax[:,None])|(abs(M)<fh[j]*.95),axis=1); 
                grp=S.I[k[o[i]],2].astype(np.int64)&0xffffffff; msk=np.array([0x20,0x40,1])[fo[FI[j],2]]; g&=(grp&msk)>0
                for n in np.nonzero(g)[0]:
                    key=(o[i[n]],FI[j[n]]); 
                    if key not in crossed: crossed.add(key); crossv.append(d[i[n]]/dt); crosskind[fo[FI[j[n]],2]]+=1
    prevC,prevq,ek=C,q,k
    if fr%30==20 or fr==T-1:
        D,F,W=contacts(S,P,live,e_at,fr); young=fr-S.B[:,0]<15; g=(D[2]<0)&D[3]&(act[D[0]]|act[D[1]])&~D[4]&~(young[D[0]]|young[D[1]]); dd+=list(-D[2][g]); off+=list(-D[2][(D[2]<0)&~D[3]&~D[4]]); g=(F[2]<0)&F[3]&act[F[0]]&~F[4]&~young[F[0]]; ds+=list(-F[2][g])
        t=np.zeros(U,bool); t[D[0]]=t[D[1]]=t[F[0]]=True; own,kk,c,R,h=W; low=np.full(U,9.); np.minimum.at(low,own,c[:,1]-(np.abs(R[:,1,:])*h).sum(1)); fz=live&~act&~t&(low>.05)&(S.B[:,0]>0); hov+=fz.sum() if fr==T-1 else 0
        if fr==T-1: hovl=[(int(x),round(float(S.B[x,2])),C[x].round(1).tolist(),round(float(low[x]),2)) for x in np.nonzero(fz)[0][:5]]; under=int((live&single&(C[:,1]<-.6)).sum())
last=[(live&(S.B[:,0]>0)&single)]; q=last[0]; born={}
M=S.B[:,2]; P0=np.full((U,3),np.nan)
for i in range(len(S.uid)-1,-1,-1): pass
order=np.unique(S.uid,return_index=True); P0[order[0]]=S.P[order[1],:3]
kg=M[q]; sp=np.linalg.norm((P[q,:3]-P0[q])[:,[0,2]],axis=1); p=lambda L,x: round(float(np.percentile(L,x))*1000,1) if len(L) else None
wm=lambda v: round(float(np.average(v,weights=kg)),3)
print(json.dumps({'f':f.split('/')[-1][:-4],'末刻碎块':int(q.sum()),'碎块吨':round(kg.sum()/1000),'末刻在动':int((live&act).sum()),'动动':[p(dd,50),p(dd,95),p(dd,99.5)],'动静':[p(ds,50),p(ds,95),p(ds,99.5)],'过5厘米':int((np.array(dd)>.05).sum()+(np.array(ds)>.05).sum()),'穿墙':len(crossv),'穿墙类':crosskind,'穿墙速度中位':round(float(np.median(crossv)),1) if crossv else 0,'冻住悬空':int(hov),'悬空例':hovl,'地下':under,'散布中位九成':[round(float(np.percentile(sp,50)),2),round(float(np.percentile(sp,90)),2)],'质心高':wm(np.maximum(C[q,1],0)),'最快':round(float(fast),1)},ensure_ascii=False))
