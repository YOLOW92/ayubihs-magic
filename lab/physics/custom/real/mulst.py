# mulst.py 场景 名字…：五遍平均±标准误
import sys,glob; from st import *
s=sys.argv[1]; print('==',s,'末半秒 在动件数(净位移速度>5厘米/秒) | 原地抖件数(瞬时>5、净<2) | 末两秒净挪>2厘米/秒 | 5 秒时在动 | 滚动件(角速>0.5且净速>5) | 散布 中位 九成 | 质心高末')
for e in sys.argv[2:]:
    Q=[]
    for f in sorted(glob.glob(f'out/mul/{s}@{e}@*.rec')):
        m,A,X,u=snap(f); v=np.linalg.norm(np.diff(X[-31:,:,:3],axis=0),axis=2)*60; net=np.linalg.norm(X[-1,:,:3]-X[-31,:,:3],axis=1)*2; md=np.median(v,axis=0); w=np.median(np.linalg.norm(omega(X[-31:],dt),axis=2),axis=0); n5=np.linalg.norm(X[300,:,:3]-X[270,:,:3],axis=1)*2; d=np.linalg.norm((X[-1,:,:3]-X[0,:,:3])[:,[0,2]],axis=1); D=0
        Q.append([(net>.05).sum(),((md>.05)&(net<.02)).sum(),(np.linalg.norm(X[-1,:,:3]-X[-120,:,:3],axis=1)/2>.02).sum(),(n5>.05).sum(),((w>.5)&(net>.05)).sum(),np.median(d),np.percentile(d,90),np.maximum(X[-1,:,1],-1).mean()])
    if not Q: continue
    Q=np.array(Q); a=Q.mean(0); b=Q.std(0,ddof=1)/len(Q)**.5 if len(Q)>1 else a*0; print(f'{e:12s} n{len(Q)} '+' | '.join(f'{x:.2f}±{y:.2f}' if k>4 else f'{x:.1f}±{y:.1f}' for k,(x,y) in enumerate(zip(a,b))))
