import sys; from st import *; from scipy.spatial.transform import Rotation as Ro
sm,SA=dec('micro2/fspin.scene'); D=SA['shape'].reshape(-1,16)[1:]; BB=SA['body'].reshape(-1,16)[-16:]
def exact(q,w,J,T,n=20):
    R=Ro.from_quat(q); b=R.inv().apply(w); h=dt/n; out=[]
    f=lambda b: np.array([(J[1]-J[2])*b[1]*b[2]/J[0],(J[2]-J[0])*b[2]*b[0]/J[1],(J[0]-J[1])*b[0]*b[1]/J[2]])
    for t in range(T):
        for _ in range(n): k1=f(b);k2=f(b+h/2*k1);k3=f(b+h/2*k2);k4=f(b+h*k3); m=b+h/2*k2; R=R*Ro.from_rotvec((b+4*m+(b+h/6*(k1+2*k2+2*k3+k4)))/6*h); b=b+h/6*(k1+2*k2+2*k3+k4)
        out.append(R)
    return out
ids=np.argsort([np.linalg.norm(BB[i,10:13]) for i in range(16)]); EX={}
for i in ids: EX[i]=exact(BB[i,3:7].astype(float),BB[i,10:13].astype(float),D[i,11:14].astype(float),300)
for e in sys.argv[1:]:
    m,A,X,u=snap(f'out/micro/fspin@{e}.rec'); o=[];a=[]
    for i in ids:
        J=D[i,11:14].astype(float); q=Ro.from_quat(X[:,i,3:]); rv=(q[1:]*q[:-1].inv()).as_rotvec(); mid=Ro.from_rotvec(rv/2)*q[:-1]; L=mid.apply(mid.inv().apply(rv/dt)*J); w0=BB[i,10:13].astype(float); R0=Ro.from_quat(BB[i,3:7]); L0=R0.apply(R0.inv().apply(w0)*J); n=np.linalg.norm(L,axis=1); o.append(np.degrees(np.arccos(np.clip(L@L0/n/np.linalg.norm(L0),-1,1))).max()); a.append(np.degrees((q[60]*EX[i][60].inv()).magnitude()))
    print(e.ljust(8),'步中朝向量的角动量偏差',' '.join(f'{x:.1f}' for x in o),'| 一秒后和精确解朝向差（度）',' '.join(f'{x:.0f}' for x in a))
print('初速',' '.join(f'{np.linalg.norm(BB[i,10:13]):.0f}' for i in ids))
