# 散堆塌落的形状：和颗粒塌落实验的经验式比（Lube 等 2004：矮柱跑出距离 = 1.24 倍高宽比）
import numpy as np, math
from rec import *
E=['rapier-flat','reference','custom','rapier-src','jolt','islands','tune-all']
for s in('pile1','pile2','hulls'):
    print('==',s)
    for e in E:
        m,A,X,u=snap(f'out/micro/{s}@{e}.rec'); C=X[-1,:,:3]; c=np.median(C[:,[0,2]],axis=0); r=np.linalg.norm(C[:,[0,2]]-c,axis=1); W=omega(X,1/60); v=np.linalg.norm(np.diff(X[:,:,:3],axis=0),axis=2)*60; b=np.arange(0,r.max(),.4); top=np.array([np.percentile(C[(r>=x)&(r<x+.4),1],90) if ((r>=x)&(r<x+.4)).sum()>4 else 0 for x in b]); k=(b>1)&(top>.4); sl=math.degrees(math.atan(-np.polyfit(b[k],top[k],1)[0])) if k.sum()>2 else 0
        print(e.ljust(12),f'堆高 {top.max():.2f} 坡角 {sl:.1f}° 中位半径 {np.median(r):.2f} 九成半径 {np.percentile(r,90):.2f} 最远 {np.percentile(r,99):.2f} | 质心高 {C[:,1].mean():.3f} | 末两秒还在挪 {(np.linalg.norm(X[-1,:,:3]-X[-120,:,:3],axis=1)>.04).sum()} 抖动角速度95分位 {np.percentile(np.linalg.norm(W[-60:],axis=2),95):.3f} 速度95分位 {np.percentile(v[-60:],95)*1000:.1f}毫米/秒 掉地下 {(C[:,1]<-.5).sum()} | 质心高 0.5秒 {X[30,:,1].mean():.3f} 1秒 {X[60,:,1].mean():.3f} 2秒 {X[120,:,1].mean():.3f}')
