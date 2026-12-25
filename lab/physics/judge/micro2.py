import math
from rec import *
E=['rapier-flat','reference','custom','rapier-src','jolt','islands','tune-all']; NM=dict(zip(E,['现状','参照','自写','自编R','Jolt','拆世界','榨干'])); dt=1/60
def ld(s,e): m,A,X,u=snap(f'out/micro/{s}@{e}.rec'); sm,SA=dec(f'micro/{s}.scene'); return sm.get('info'),SA,X
print('打死墙穿过去几块/40，速度 15 25 36 45 60')
for th in(15,20,30):
    for e in E: I,S,X=ld(f'wall{th}',e); print(f'  墙{th}厘米 {NM[e]:6s}',' '.join(f'{(X[:,L,0].max(0)>th/200+.05).sum():3d}' for v,L in I['G']))
print('砸地 3 8 15 30 米：最低角最深陷地毫米 中位/最深，陷过5厘米的件数，陷过5厘米平均多少帧，末刻还陷5厘米的')
for e in E:
    I,S,X=ld('sink',e); H=S['shape'].reshape(-1,16)[1:,:3]; R=mat(X[:,:,3:]); lo=X[:,:,1]-(np.abs(R[:,:,1,:])*H[None]).sum(2); o=[]
    for h,L in I['G']: d=np.maximum(0,-lo[:,L])*1000; mx=d.max(0); dp=(d>50); o.append(f'{np.median(mx):.0f}/{mx.max():.0f} {int((mx>50).sum())}件 {dp.sum(0)[mx>50].mean() if (mx>50).any() else 0:.0f}帧 {int(dp[-1].sum())}')
    print(f'  {NM[e]:6s}',' | '.join(o))
print('十六根十层塔 40 秒：倒了几根，没倒的顶块水平挪动 中位/最多 毫米，末两秒速度最大 毫米每秒')
for e in E:
    I,S,X=ld('tower',e); top=[L[-1] for L in I['L']]; f=X[-1,top,1]<9; d=np.linalg.norm((X[-1,top]-X[30,top])[:,[0,2]],axis=1)*1000; v=np.linalg.norm(np.diff(X[-120:,top,:3],axis=0),axis=2).max(0)*60000; k=~f; tt=[next((t for t in range(len(X)) if X[t,i,1]<9),0)*dt for i in np.array(top)[f]]; print(f'  {NM[e]:6s} 倒 {f.sum()} {[round(t,1) for t in tt]}  {np.median(d[k]):.1f}/{d[k].max():.1f}  {v[k].max():.1f}')
print('散堆八份随机：平均质心高、坡角、九成半径（±标准误）')
for e in E:
    Q=[]
    for sd in range(1,9):
        m,A,X,u=snap(f'out/micro/pile{sd}@{e}.rec'); C=X[-1,:,:3]; c=np.median(C[:,[0,2]],axis=0); r=np.linalg.norm(C[:,[0,2]]-c,axis=1); b=np.arange(0,r.max(),.4); top=np.array([np.percentile(C[(r>=x)&(r<x+.4),1],90) if ((r>=x)&(r<x+.4)).sum()>4 else 0 for x in b]); k=(b>1)&(top>.4); Q.append([C[:,1].mean(),math.degrees(math.atan(-np.polyfit(b[k],top[k],1)[0])),np.percentile(r,90),X[120,:,1].mean()])
    Q=np.array(Q); m=Q.mean(0); se=Q.std(0,ddof=1)/8**.5; print(f'  {NM[e]:6s} 质心高 {m[0]:.3f}±{se[0]:.3f} 坡角 {m[1]:.1f}±{se[1]:.1f} 九成半径 {m[2]:.2f}±{se[2]:.2f} 两秒时质心高 {m[3]:.3f}±{se[3]:.3f}')
