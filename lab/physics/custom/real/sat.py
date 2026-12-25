# 独立算一遍凸包对地面盒子的真插入深度（全部面法线加全部棱叉乘），看引擎漏没漏
import sys,numpy as np; from st import *; from scipy.spatial import ConvexHull
sm,SA=dec('data/snap/meteor.scene'); b=int(sys.argv[1]); tag=sys.argv[2]; I=SA['shapeInt'].reshape(-1,5); D=SA['shape'].reshape(-1,16); BX=SA['boxes'].reshape(-1,10); PT=SA['points'].reshape(-1,3)
m,A,X,u=snap(f'out/snap/meteor@{tag}.rec'); k=list(u).index(b); i=np.nonzero(I[:,0]==b)[0][0]; pts=PT[I[i,3]:I[i,3]+I[i,4]].astype(float); H=ConvexHull(pts); FN=np.unique(np.round(H.equations[:,:3],4),axis=0); E={tuple(sorted((s[a],s[c]))) for s in H.simplices for a,c in((0,1),(1,2),(2,0))}; ED=np.array([pts[a]-pts[c] for a,c in E])
print('凸包点',len(pts),'共面容差内的面',len(FN))
for f in range(int(sys.argv[3]),int(sys.argv[4])):
    P=X[f,k]; R=mat(P[None,3:])[0]; w=pts@R.T+P[:3]; o=[]
    for j in np.nonzero((I[:,0]<0)&(I[:,1]==3))[0]:
        for q in BX[I[j,3]:I[j,3]+I[j,4]]:
            if np.any(abs(P[:3]-q[:3])>q[7:10]+.7): continue
            ax=np.concatenate([np.eye(3),FN@R.T,np.cross(np.eye(3)[:,None],(ED@R.T)[None]).reshape(-1,3)]); l=np.linalg.norm(ax,axis=1); ax=ax[l>1e-6]/l[l>1e-6,None]; d=w@ax.T; c=q[:3]@ax.T; e=abs(ax)@q[7:10]; s=np.maximum(d.min(0)-c-e,c-e-d.max(0)); z=s.argmax(); a=ax[z]*np.sign((P[:3]-q[:3])@ax[z])
            if s[z]<.02: o.append(f'z{q[2]:.3f} 隔 {s[z]*1000:.1f} 法 {np.round(a,2)}')
    print(f,np.round(P[:3],3),'最低',round(w[:,1].min(),3),'|',' ; '.join(o))
