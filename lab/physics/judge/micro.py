import sys, math, glob, os
import numpy as np
from rec import *
E=['rapier-flat','reference','custom','rapier-src','jolt','islands','tune-all']; NM=dict(zip(E,['现状','参照','自写','自编R','Jolt','拆世界','榨干'])); dt=1/60; g=9.81
def ld(s,e): f=f'out/micro/{s}@{e}.rec'; m,A,X,u=snap(f); sm,SA=dec(f'micro/{s}.scene'); return sm['info'],SA,X
def table(title,rows,cols): print('\n## '+title); print('| |'+'|'.join(cols)+'|'); print('|---'*(len(cols)+1)+'|'); [print('| '+a+' | '+' | '.join(b)+' |') for a,b in rows]
f=lambda v,n=2: f'{v:.{n}f}'
only=sys.argv[1:]
def on(n): return not only or n in only
if on('slope'):
    r=[]
    for e in E:
        I,S,X=ld('slope',e); o=[]
        for i,a,k in I['L']:
            v=np.linalg.norm(np.diff(X[:,i,:3],axis=0),axis=1)/dt; a_=(v[60]-v[20])/(40*dt); d=np.linalg.norm(X[90,i,:3]-X[5,i,:3]); o.append(f'{a_:.2f} / 滑{d:.3f}')
        r.append((NM[e],o))
    th=[max(0,g*(math.sin(a)-I['mu']*math.cos(a))) for _,a,_ in I['L']]; r.insert(0,('理论',[f(t) for t in th])); table('斜面加速度 米每秒方（临界的倍数）',r,[str(k) for _,_,k in I['L']])
if on('topple'):
    r=[]; I=None
    def ode(H,D,a0):
        r_=math.hypot(H,D); k=4/3*r_*r_*1; a,w,t=a0,0,0; hh=1e-4; end=math.pi/2-math.atan(D/H)  # 侧面着地
        while a<end: w+=g*r_*math.sin(a)/k*hh; a+=w*hh; t+=hh
        return t,w
    for e in E:
        I,S,X=ld('topple',e); W=omega(X,dt); o=[]
        for i,H,D,Wd,a0 in I['L']:
            up=rot(X[:,i,3:],np.array([0,1,0]))[:,1]; hit=np.argmax(up<.02) if (up<.02).any() else -1; w=np.linalg.norm(W[:,i],axis=1); wm=w[:hit+1].max(); lo=(X[:,i,1]-(abs(rot(X[:,i,3:],np.array([D,0,0]))[:,1])+abs(rot(X[:,i,3:],np.array([0,H,0]))[:,1])+abs(rot(X[:,i,3:],np.array([0,0,Wd]))[:,1])))
            o.append(f'{hit*dt:.2f}秒 {wm:.2f}弧度/秒 陷{max(0,-lo.min())*1000:.0f}毫米 末动{np.linalg.norm(X[-1,i,:3]-X[-60,i,:3])*1000:.1f}')
        r.append((NM[e],o))
    r.insert(0,('理论（不打滑）',['%.2f秒 %.2f弧度/秒'%ode(H,D,a0) for _,H,D,W,a0 in I['L']])); table('立板倒下：着地时刻、着地前最大角速度、最深陷地、最后一秒还在动多少毫米',r,[f'{2*H:g}×{2*W:g}×{2*D:g}米' for _,H,D,W,_ in I['L']])
if on('stack'):
    r=[]
    for e in E:
        I,S,X=ld('stack',e); o=[]
        for k in('tow','pyr','thin'):
            L=I[k]; d=np.linalg.norm(X[-1,L,:3]-X[60,L,:3],axis=1)*1000; up=2*np.arccos(np.minimum(1,abs((X[-1,L,3:]*X[60,L,3:]).sum(1))))*57.3; v=np.linalg.norm(np.diff(X[-120:,L,:3],axis=0),axis=2)/dt*1000; o.append(f'{np.median(d):.1f} / {d.max():.1f} / {up.max():.2f}° / {np.percentile(v,95):.2f}')
        r.append((NM[e],o))
    table('摞着的（第 1 到 20 秒：挪动中位毫米 / 最多 / 最多转几度 / 最后两秒速度 95 分位毫米每秒）',r,['五根十层塔','砖金字塔','立着的薄板'])
if on('heavy'):
    r=[]
    for e in E:
        I,S,X=ld('heavy',e); o=[]
        for b,sm in I['L']:
            top=X[-1,b,1]-.35; d=np.linalg.norm(X[-1,sm,:3]-X[0,sm,:3],axis=1)*1000; o.append(f'板底高 {top*1000:.0f}（应 400） 板挪 {np.linalg.norm((X[-1,b]-X[0,b])[[0,2]])*1000:.0f} 小块挪 {d.max():.0f}')
        r.append((NM[e],o))
    table('大压小，12 秒后，毫米',r,['压缩过的质量比','真质量比 263 倍'])
if on('spin'):
    r=[]
    for e in E:
        I,S,X=ld('spin',e); W=omega(X,dt); o=[]
        for i in I['L']:
            J=S['shape'].reshape(-1,16)[1+i][11:14]; R=mat(X[1:,i,3:]); wl=np.einsum('tji,tj->ti',R,W[:,i]); L=np.einsum('tij,tj->ti',R,wl*J); K=.5*(wl*wl*J).sum(1); l0=L[2]; dr=np.degrees(np.arccos(np.clip((L@l0)/np.linalg.norm(L,axis=1)/np.linalg.norm(l0),-1,1))); o.append(f'方向偏 {dr.max():.0f}° 大小 {np.linalg.norm(L,axis=1).min()/np.linalg.norm(l0):.2f}到{np.linalg.norm(L,axis=1).max()/np.linalg.norm(l0):.2f} 动能 {K[-1]/K[2]:.2f}')
        r.append((NM[e],o))
    table('空中自转 5 秒，角动量该不变',r,['绕中间轴','绕最长轴','细长杆斜转','薄板斜转'])
if on('shot'):
    r=[]
    for e in E:
        I,S,X=ld('shot',e); w=I['w']; w2=I['w2']; a=(X[-1,w,0]>.1).sum(); L=np.array(I['wall']); wx=X[:,L,0]; q=np.array(w2); th=0
        for i in q:
            c=np.argmax(X[:,i,0]>40.3) if (X[:,i,0]>40.3).any() else -1
            if c>0:
                y,z=X[c,i,1:3]; k=np.argmin(np.hypot(X[c,L,1]-y,X[c,L,2]-z)); near=abs(X[c,L[k],0]-40)<.15 and np.hypot(X[c,L[k],1]-y,X[c,L[k],2]-z)<.5; th+=near
        r.append((NM[e],[f'{a}/{len(w)}',f'{th}/{len(w2)}',f'{np.linalg.norm(np.diff(X[:,:,:3],axis=0),axis=2).max()/dt:.0f}']))
    table('60 米每秒打墙：穿过去几块',r,['死墙 0.2 米','活墙 0.25 米（墙块没动就到了背后）','全场最高速度'])
if on('overlap'):
    r=[]
    for e in E:
        I,S,X=ld('overlap',e); V=np.linalg.norm(np.diff(X[:,:,:3],axis=0),axis=2)/dt; r.append((NM[e],[f'{V[:60,[a,b]].max():.1f} / 升{(X[:,b,1].max()-X[0,b,1])*1000:.0f}' for a,b,h,o in I['L']]))
    table('出生就重叠：弹开的最高速度 米每秒 / 上面那块最多升高毫米',r,[f'边长{2*h:g} 重叠{o:g}' for _,_,h,o in I['L']])
if on('lean'):
    r=[]
    for e in E:
        I,S,X=ld('lean',e); r.append((NM[e],[f'{np.linalg.norm(X[-1,i,:3]-X[30,i,:3])*1000:.0f}毫米' + (' 倒了' if abs(rot(X[-1,i,3:],np.array([0,1,0]))[1])<.3 else '') for i,a,k in I['L']]))
    r.insert(0,('理论',['站住' if k<1 else '滑倒' for _,_,k in I['L']])); table('靠墙的杆（临界角的倍数）8 秒里挪多少',r,[str(k) for _,_,k in I['L']])
if on('domino'):
    r=[]
    for e in E:
        I,S,X=ld('domino',e); up=rot(X[:,:,3:],np.array([0,1,0]))[...,1]; t=[np.argmax(up[:,i]<.9)*dt if (up[:,i]<.9).any() else math.inf for i in I['L']]; r.append((NM[e],[f(t[10]),f(t[29]),f((t[25]-t[10])/15*1000,0)]))
    table('多米诺：第 10 块、第 30 块倒的时刻，每块间隔毫秒',r,['第10块','第30块','间隔'])
if on('drop'):
    r=[]
    for e in E:
        I,S,X=ld('drop',e); o=[]
        for i in I['L']:
            y=X[:,i,1]; h=S['shape'].reshape(-1,16)[1+i][1]; b=y-h; k=np.argmin(y[:90]); t=np.argmax(b<.05); o.append(f'陷{max(0,-b.min())*1000:.0f} 弹{(b[t+2:].max())*1000:.0f} 着地{t*dt:.2f}')
        r.append((NM[e],o))
    table('8 米高掉下来：最深陷地毫米、弹起毫米、着地时刻',r,['大板','小块 e.03','小块 e.12','两米块 e.12'])
if on('slide'):
    r=[]
    for e in E:
        I,S,X=ld('slide',e); r.append((NM[e],[f'{np.linalg.norm(X[-1,i,[0,2]]-X[0,i,[0,2]]):.2f}米 转{np.abs(omega(X,dt)[:,i,1]).sum()*dt:.1f}弧度 停{(np.linalg.norm(np.diff(X[:,i,:3],axis=0),axis=1)/dt>.05).sum()*dt:.2f}秒' for i in I['L']]))
    table('贴地 12 米每秒滑行（不转时理论 9.17 米、1.53 秒）',r,['不转','不转','转6','转12'])
