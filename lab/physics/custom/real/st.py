# st.py 名字…  一行一个变体
import sys,math,os,warnings; warnings.filterwarnings('ignore')
import numpy as np
from rec import *
dt=1/60; g=9.81
def ld(s,e): m,A,X,u=snap(f'out/micro/{s}@{e}.rec'); sm,SA=dec(f'micro/{s}.scene'); return sm.get('info'),SA,X
PRE=os.environ.get('PRE','pile')
def pile(e,P=range(1,9)):
    Q=[]
    for sd in P:
        if not os.path.exists(f'out/micro/{PRE}{sd}@{e}.rec'): continue
        m,A,X,u=snap(f'out/micro/{PRE}{sd}@{e}.rec'); C=X[-1,:,:3]; c=np.median(C[:,[0,2]],axis=0); r=np.linalg.norm(C[:,[0,2]]-c,axis=1); b=np.arange(0,r.max(),.4); top=np.array([np.percentile(C[(r>=x)&(r<x+.4),1],90) if ((r>=x)&(r<x+.4)).sum()>4 else 0 for x in b]); k=(b>1)&(top>.4)
        v=np.linalg.norm(np.diff(X[:,:,:3],axis=0),axis=2)/dt; W=np.linalg.norm(omega(X,dt),axis=2)
        Q.append([C[:,1].mean(),math.degrees(math.atan(-np.polyfit(b[k],top[k],1)[0])),np.percentile(r,90),X[30,:,1].mean(),X[60,:,1].mean(),X[120,:,1].mean(),(np.linalg.norm(X[-1,:,:3]-X[-120,:,:3],axis=1)>.04).sum(),(v[60]**2).mean()/2,W[60].mean(),W[120].mean()])
    Q=np.array(Q); return Q.mean(0),Q.std(0,ddof=1)/len(Q)**.5
if __name__=='__main__': print('名字            质心高       坡角       九成半径  | 质心高 0.5s 1s 2s | 末动 | 动能1s 角速1s 2s | 斜面1.05 1.2 1.6(.29 1.11 2.86) 静滑mm | 自转 方向偏 大小 动能')
for e in (sys.argv[1:] if __name__=='__main__' else []):
    q,s=pile(e); o=f'{e:14s} {q[0]:.3f}±{s[0]:.3f} {q[1]:.1f}±{s[1]:.1f} {q[2]:.2f}±{s[2]:.2f} | {q[3]:.3f} {q[4]:.3f} {q[5]:.3f}±{s[5]:.3f} | {q[6]:.1f} | {q[7]:.2f} {q[8]:.2f} {q[9]:.2f} | '
    try:
        I,_,X=ld('slope',e); a=[]
        for i,_,k in I['L']: v=np.linalg.norm(np.diff(X[:,i,:3],axis=0),axis=1)/dt; a.append((v[60]-v[20])/(40*dt) if k>1 else np.linalg.norm(X[90,i,:3]-X[5,i,:3])*1000)
        o+=f'{a[3]:.2f} {a[4]:.2f} {a[5]:.2f} 静{max(a[:3]):.1f} | '
        I,S,X=ld('spin',e); W=omega(X,dt)
        for i in I['L']:
            J=S['shape'].reshape(-1,16)[1+i][11:14]; R=mat(X[1:,i,3:]); wl=np.einsum('tji,tj->ti',R,W[:,i]); L=np.einsum('tij,tj->ti',R,wl*J); K=.5*(wl*wl*J).sum(1); l0=L[2]; n=np.linalg.norm(L,axis=1); o+=f'{np.degrees(np.arccos(np.clip((L@l0)/n/np.linalg.norm(l0),-1,1))).max():.1f}°/{n.min()/np.linalg.norm(l0):.3f}-{n.max()/np.linalg.norm(l0):.3f}/{K.min()/K[2]:.2f}-{K.max()/K[2]:.2f} '
    except Exception as x: o+=str(x)
    print(o,flush=True)
