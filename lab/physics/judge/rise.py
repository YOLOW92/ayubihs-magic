# 没有外力以后谁在往上走：python3 rise.py 场景 引擎…
import sys
from rec import *
from pen import *
s=sys.argv[1]
for e in sys.argv[2:]:
    f=f'out/snap/{s}@{e}.rec'; m,A,X,u=snap(f); X=com(A,X,u); S=openrec(f,f'data/snap/{s}.scene'); M=S.B[u,2]; T=len(X); t0=min(150,T-200); dE=M*(X[-1,:,1]-X[t0,:,1]); i=np.argsort(-dE)[:4]; print(f'== {s}@{e} 总质量 {M.sum():.0f}')
    for k in i:
        n=S.ep[S.ep[:,0]==u[k]][0]; h=S.F[n[2]:n[2]+n[3]]; print(f'  体{u[k]} 质量{M[k]:.0f} 形状{n[3]}个 首个半边长{h[0,7:10].round(2)} 高度 '+' '.join(f'{X[t,k,1]:.2f}' for t in range(0,T,30))+f' 末位 {X[-1,k,:3].round(1)} 末竖直速度 {(X[-1,k,1]-X[-11,k,1])*6:.2f}')
