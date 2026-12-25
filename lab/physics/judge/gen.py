# 有标准答案的小场面，写成 .scene，所有引擎用同一条 snap 命令跑。python3 gen.py 目录
import json, struct, sys, math, os
import numpy as np
G_DYN, G_GROUND, G_STAT = 0x0002006f, 0x0020ffff, 0x0040ffff
def quat(ax, a): ax = np.array(ax, float); ax /= np.linalg.norm(ax); s = math.sin(a/2); return [ax[0]*s, ax[1]*s, ax[2]*s, math.cos(a/2)]
def qmul(a, b): x,y,z,w = a; X,Y,Z,W = b; return [w*X+x*W+y*Z-z*Y, w*Y-x*Z+y*W+z*X, w*Z+x*Y-y*X+z*W, w*W-x*X-y*Y-z*Z]
def qrand(r): q = r.normal(size=4); return list(q/np.linalg.norm(q))
class S:
    def __init__(s, name, secs, ground=True): s.name, s.secs, s.T, s.B, s.I, s.D, s.P, s.info = name, secs, [], [], [], [], [], {}; ground and s.fix([0,-5,0],[400,5,400],fr=.85,g=G_GROUND)
    def fix(s, p, h, q=(0,0,0,1), fr=.8, g=G_STAT): s.I.append([-1,0,g-(1<<32) if g>>31 else g,0,0]); s.D.append([*h,*p,*q,0,0,0,0,fr,0])
    def box(s, p, h, q=(0,0,0,1), m=None, v=(0,)*6, fr=.75, e=.03, ld=.02, ad=.15, ccd=0, true_inertia=False, dens=2300, hull=None, ball=False):
        if m is None: m = 1000*(max(dens*8*h[0]*h[1]*h[2],4)/1000)**.55   # 游戏里解算用的压缩质量
        a,b,c = m/3*(h[1]**2+h[2]**2), m/3*(h[0]**2+h[2]**2), m/3*(h[0]**2+h[1]**2)
        if ball: a=b=c=.4*m*h[0]**2
        if not true_inertia: lo=.25*max(a,b,c); a,b,c=max(a,lo),max(b,lo),max(c,lo)
        i=len(s.T); s.T.append([1,ccd]); s.B.append([*p,*q,*v,ld,ad,0]); off=n=0; k=0
        if hull is not None: k=1; off=sum(len(x) for x in s.P); n=len(hull); s.P.append(np.asarray(hull,float))
        if ball: k=2
        s.I.append([i,k,G_DYN,off,n]); s.D.append([*h,0,0,0,0,0,0,1,m,a,b,c,fr,e]); return i
    def save(s, d):
        A = {'bodyType':(np.array(s.T,'<i4').ravel(),'i32'),'body':(np.array(s.B,'<f4').ravel(),'f32'),'shapeInt':(np.array(s.I,'<i4').ravel(),'i32'),'shape':(np.array(s.D,'<f4').ravel(),'f32'),'points':(np.concatenate(s.P).astype('<f4').ravel() if s.P else np.zeros(0,'<f4'),'f32'),'boxes':(np.zeros(0,'<f4'),'f32')}
        h = json.dumps({'meta':{'name':s.name,'bodies':len(s.T),'dynamic':len(s.T),'shapes':len(s.I),'gravity':-9.81,'secs':s.secs,'info':s.info},'arrays':[{'name':k,'type':t,'n':len(a)} for k,(a,t) in A.items()]}).encode()
        h += b' '*(-len(h)%8); o = struct.pack('<II',0x31424850,len(h))+h
        for a,_ in A.values(): b=a.tobytes(); o += b+b'\0'*(-len(b)%8)
        open(f'{d}/{s.name}.scene','wb').write(o)
out = sys.argv[1]; os.makedirs(out, exist_ok=True); R = np.random.default_rng(3)
# 1 斜面：摩擦按平均算是 0.775，角度取临界的几倍
s = S('slope',4); mu=.775; L=[]
for k,f in enumerate([.6,.85,.95,1.05,1.2,1.6]):
    a=math.atan(mu*f); q=quat([1,0,0],a); x=k*12-30; n=np.array([0,math.cos(a),math.sin(a)]); c=np.array([x,14.,0]); s.fix(c,[3,.5,20],q); d=np.array([0,-math.sin(a),math.cos(a)])
    L.append([s.box(c+n*(.5+.3)-d*14,[.5,.3,.5],q,ld=0,ad=0,e=0),a,f])
s.info={'L':L,'mu':mu}; s.save(out)
# 2 大板子倒：6 米高、4 米宽、0.3 厚，越过平衡点 3 度；真惯量
s = S('topple',6); L=[]
for k,(H,W,D) in enumerate([(3,2,.15),(5,3,.2),(1.5,1,.1),(6,.4,.4)]):
    z=k*14-20; e=math.atan(D/H)+math.radians(3); q=quat([0,0,-1],e); r=math.hypot(H,D); a0=e-math.atan(D/H)  # 质心偏离竖直 a0
    c=[r*math.sin(a0), r*math.cos(a0), z]; L.append([s.box(c,[D,H,W],q,ld=0,ad=0,true_inertia=True,e=0),H,D,W,a0])
s.info={'L':L}; s.save(out)
# 3 摞：五根十层立方塔、一座砖金字塔、一排立着的薄板
s = S('stack',20); tow=[]
for t in range(5):
    for k in range(10): j=R.uniform(-.02,.02,2); tow.append(s.box([t*6-12+j[0],.5+k*1.0,j[1]],[.5,.5,.5]))
pyr=[]
for r in range(10):
    for k in range(10-r): pyr.append(s.box([(k-(10-r)/2)*1.05,.25+r*.5,12],[.5,.25,.3]))
thin=[s.box([k*2-10,1.0,-10],[.9,1.0,.12]) for k in range(10)]
s.info={'tow':tow,'pyr':pyr,'thin':thin}; s.save(out)
# 4 大压小：二十吨板压四块小方块；真质量比也来一组（不压缩）
s = S('heavy',12); L=[]
for k,true in enumerate([0,1]):
    x=k*14-7; sm=[s.box([x+a*2,.2,b*1.2],[.2,.2,.2],m=147 if true else None) for a in(-1,1) for b in(-1,1)]; L.append([s.box([x,.4+.35,0],[3,.35,2],m=38640 if true else None),sm])
s.info={'L':L}; s.save(out)
# 5 散堆：一千二百块碎块从方柱里垮下来，两份随机
for sd in (1,2):
    r=np.random.default_rng(sd); s=S(f'pile{sd}',12); n=0; ids=[]
    for y in range(12):
        for x in range(10):
            for z in range(10): h=r.uniform(.12,.3,3); ids.append(s.box([(x-4.5)*.62,.36+y*.62,(z-4.5)*.62],h,qrand(r)))
    s.info={'W':6.2,'H':7.4}; s.save(out)
# 5b 凸包堆：随机凸包，擂台打分不看凸包
r=np.random.default_rng(5); s=S('hulls',12); hs=[]
def fib(n): k=np.arange(n)+.5; p=np.arccos(1-2*k/n); t=math.pi*(1+5**.5)*k; return np.stack([np.cos(t)*np.sin(p),np.sin(t)*np.sin(p),np.cos(p)],1)
for y in range(6):
    for x in range(7):
        for z in range(7):
            h=r.uniform(.25,.6,3); P=fib(14)*h*r.uniform(.85,1.1,(14,1)); h=np.abs(P).max(0); s.box([(x-3)*1.5,1+y*1.5,(z-3)*1.5],h,qrand(r),hull=P)
s.save(out)
# 6 空中自转：长方块绕中间轴转，无阻尼，从高处落。角动量应守恒，中间轴会翻
s = S('spin',5); L=[]
for k,(h,w) in enumerate([((1,.5,.2),(.05,8,0)),((1,.5,.2),(8,0.1,0)),((2,.1,.1),(3,0,6)),((.8,.05,.5),(6,6,0))]): L.append(s.box([k*10-15,200,0],list(h),ld=0,ad=0,v=(0,0,0,*w),true_inertia=True))
s.info={'L':L}; s.save(out)
# 7 打墙：60 米每秒的碎块打 0.2 米厚的死墙、打 0.25 米厚的活墙
s = S('shot',2); w=[]
s.fix([0,10,0],[.1,10,30]); 
for k in range(40): w.append(s.box([-10-R.uniform(0,2),1+(k%8)*2,(k//8)*6-12],list(R.uniform(.05,.35,3)),qrand(R),v=(60,1,0,*R.uniform(-10,10,3))))
wall=[s.box([40,.5+k*1.01,z*1.02-12],[.125,.5,.5]) for k in range(8) for z in range(24)]
w2=[s.box([30-R.uniform(0,1),1+(k%6)*1.2,(k//6)*4-10],list(R.uniform(.05,.25,3)),qrand(R),v=(60,0,0,0,0,0)) for k in range(24)]
s.info={'w':w,'wall':wall,'w2':w2}; s.save(out)
# 8 出生就重叠：看弹开多快
s = S('overlap',4); L=[]
for k,(h,o) in enumerate([(.5,.05),(.5,.2),(.5,.45),(.2,.1),(1.5,.3),(.15,.14)]):
    x=k*8-20; a=s.box([x,h,0],[h,h,h],e=0); L.append([a,s.box([x+.1*h,h*3-o,.05*h],[h,h,h],e=0),h,o])
s.info={'L':L}; s.save(out)
# 9 斜靠：五米杆靠墙。摩擦：杆 0.2，地 0.525，墙 0.5。临界角（离竖直）35 度
s = S('lean',8); L=[]; mf,mw=.525,.5; crit=math.atan(2*mf/(1-mf*mw)) ; s.fix([-.5,10,0],[.5,10,40])
for k,f in enumerate([.6,.8,.92,1.08,1.25]):
    a=crit*f; H,D=2.5,.1; # 杆与竖直夹角 a，下端在 x=2H sin a；中心
    q=quat([0,0,1],a); c=[H*math.sin(a)+D*math.cos(a),H*math.cos(a)+D*math.sin(a),k*5-10]; L.append([s.box(c,[D,H,.15],q,fr=.2,e=0),a,f])
s.info={'L':L,'crit':crit}; s.save(out)
# 10 多米诺
s = S('domino',8); L=[s.box([k*.8-12,1.0,0],[.1,1.0,.5],quat([0,0,-1],.13 if k==0 else 0),ad=0,ld=0,true_inertia=True) for k in range(30)]; s.info={'L':L}; s.save(out)
# 11 平拍：大板从 8 米平着掉下来；球和方块看回弹
s = S('drop',5); L=[s.box([k*9-18,8,0],h,e=e,ld=0,ad=0) for k,(h,e) in enumerate([([3,.15,2],.03),([.3,.3,.3],.03),([.3,.3,.3],.12),([1,1,1],.12)])]; s.info={'L':L}; s.save(out)
# 12 滑行：贴地 12 米每秒放手，摩擦 0.8，应滑 v^2/2μg；再加一个边转边滑
s = S('slide',5); L=[s.box([-30,.3,k*5-10],[.5,.3,.5],v=(12,0,0,0,w,0),ld=0,ad=0,e=0) for k,w in enumerate([0,0,6,12])]; s.info={'L':L}; s.save(out)
# 13 打墙扫速度：每种墙厚、速度各四十块
for th in (.15,.2,.3):
    r=np.random.default_rng(9); s=S(f'wall{int(th*100)}',1.2); G=[]
    for k,v in enumerate((15,25,36,45,60)):
        z0=k*40-80; s.fix([0,10,z0],[th/2,10,15]); G.append([v,[s.box([-3-r.uniform(0,3),1.5+(j%8)*2,z0+(j//8)*5-10],list(r.uniform(.05,.35,3)),qrand(r),v=(v,1,0,*r.uniform(-8,8,3))) for j in range(40)]])
    s.info={'G':G}; s.save(out)
# 14 砸地：不同高度各二十块随机朝向，看陷进去多深、多久出来
r=np.random.default_rng(11); s=S('sink',5); G=[]
for k,H in enumerate((3,8,15,30)): G.append([H,[s.box([k*30-45+(j%5)*5,H,(j//5)*6-9],list(r.uniform(.08,1.2,3)),qrand(r),v=(0,)*3+tuple(r.uniform(-2,2,3))) for j in range(20)]])
s.info={'G':G}; s.save(out)
# 15 塔放久一点，换几种随机
r=np.random.default_rng(21); s=S('tower',40); L=[]
for t in range(16): L.append([s.box([(t%4)*7-10+a,.5+k,(t//4)*7-10+b],[.5,.5,.5]) for k in range(10) for a,b in [r.uniform(-.03,.03,2)]])
s.info={'L':L}; s.save(out)
# 16 散堆再多几份随机
for sd in range(3,9):
    r=np.random.default_rng(sd); s=S(f'pile{sd}',10)
    for y in range(12):
        for x in range(10):
            for z in range(10): h=r.uniform(.12,.3,3); s.box([(x-4.5)*.62,.36+y*.62,(z-4.5)*.62],h,qrand(r))
    s.save(out)
# 17 同 13，但把连续碰撞打开，看 Jolt 开了以后还穿不穿
for th in (15,20,30):
    import re
    b=open(f'{out}/wall{th}.scene','rb').read(); n=struct.unpack_from('<I',b,4)[0]; h=json.loads(b[8:8+n]); a=np.frombuffer(b,'<i4',h['arrays'][0]['n'],8+n).copy(); a[1::2]=1; h['meta']['name']=f'ccd{th}'; H=json.dumps(h).encode(); H+=b' '*(-len(H)%8); open(f'{out}/ccd{th}.scene','wb').write(struct.pack('<II',0x31424850,len(H))+H+a.tobytes()+b[8+n+len(a)*4:])
