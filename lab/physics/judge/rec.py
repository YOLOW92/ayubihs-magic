import json, struct
import numpy as np
DT={'f32':'<f4','f64':'<f8','i32':'<i4','u32':'<u4','u8':'u1'}
def dec(f):
    b=open(f,'rb').read(); m,n=struct.unpack_from('<II',b,0); h=json.loads(b[8:8+n]); o=8+n; A={}
    for q in h['arrays']: d=np.dtype(DT[q['type']]); A[q['name']]=np.frombuffer(b,d,q['n'],o); o+=(q['n']*d.itemsize+7)&~7
    return h['meta'],A
def snap(f):
    """定格录像 → 逐帧位姿 [帧,动体,7]，动体的 uid"""
    m,A=dec(f); u=A['uid']&0x3fffffff; act=(A['uid']>>30&1)==0; off=A['off']; P=A['pose'].reshape(-1,7); T=len(A['time']); u1=u[off[1]:off[2]]; n=len(u1); s0=off[1]-n
    X=P[s0:s0+T*n].reshape(T,n,7).astype(float); return m,A,X,u1
def rot(q,v):
    v=np.broadcast_to(v,q.shape[:-1]+(3,)); u=q[...,:3]; w=q[...,3:4]; t=2*np.cross(u,v); return v+w*t+np.cross(u,t)
def mat(q):
    x,y,z,w=np.moveaxis(q,-1,0); return np.stack([1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)],-1).reshape(q.shape[:-1]+(3,3))
def omega(X,dt):
    """世界系角速度 [T-1,n,3]"""
    a,b=X[:-1,:,3:],X[1:,:,3:]; c=a*np.array([-1,-1,-1,1]); x,y,z,w=np.moveaxis(b,-1,0); X_,Y,Z,W=np.moveaxis(c,-1,0); d=np.stack([w*X_+x*W+y*Z-z*Y,w*Y-x*Z+y*W+z*X_,w*Z+x*Y-y*X_+z*W,w*W-x*X_-y*Y-z*Z],-1); d*=np.where(d[...,3:]<0,-1,1); s=np.linalg.norm(d[...,:3],axis=-1,keepdims=True); an=2*np.arctan2(s,d[...,3:]); return np.where(s>1e-9,d[...,:3]/np.maximum(s,1e-12)*an,2*d[...,:3])/dt

def com(A,X,u):
    """位姿原点 → 质心轨迹（连着几件的体，原点是整栋楼的原点，不能直接用）"""
    ep=A['epoch'].reshape(-1,4); F=A['shapeF'].reshape(-1,11).astype(float); first={}; 
    for b,f,a,n in ep: first.setdefault(int(b),(a,n))
    c=np.zeros((len(u),3))
    for i,b in enumerate(u): a,n=first[int(b)]; w=F[a:a+n,10]+1e-9; c[i]=(F[a:a+n,:3]*w[:,None]).sum(0)/w.sum()
    Y=X.copy(); Y[:,:,:3]+=rot(X[:,:,3:],c[None]); return Y
