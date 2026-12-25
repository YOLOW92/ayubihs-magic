"""storm 的挑刺检查，和 storm_check.py 分开算：重复度、撞音、太鼓对低音、进场冲击、音色动不动、主题露不露头。
用法：python3 storm_audit.py <成品目录>  （云服务器上跑，要和 storm.py 放一起）"""
import subprocess, sys
import numpy as np
from scipy import signal
from storm import CH, HIT, THEME
SR, NB, BAR = 48000, 32, 120000
S16 = BAR // 16; N = NB * BAR
D = sys.argv[1]
def load(p):
    b = subprocess.run(["ffmpeg","-v","error","-i",p,"-f","f32le","-ar",str(SR),"-ac","2","-"],capture_output=True,check=True).stdout
    return np.frombuffer(b,"<f4").reshape(-1,2).astype(np.float64)
dB = lambda p: 10*np.log10(p+1e-12)
P = {k: load(f"{D}/parts/{k}.wav") for k in "pulse cold bass ost lead wall low high iron".split()}
calm, battle, end = (load(f"{D}/{k}.wav") for k in ("calm","battle","end")); full = calm+battle
def kw(x):
    a=signal.lfilter([1.53512485958697,-2.69169618940638,1.19839281085285],[1,-1.69065929318241,.73248077421585],x,axis=0)
    return signal.lfilter([1,-2,1],[1,-1.99004745483398,.99007225036621],a,axis=0)
def st(x, n=2048, hop=480):
    m=x.mean(1); m=np.concatenate([m[-n//2:],m,m[:n]])
    i=np.arange(len(x)//hop)[:,None]*hop+np.arange(n)
    return np.abs(np.fft.rfft(m[i]*np.hanning(n),axis=1))
def onset(x):
    L=np.log1p(1000*st(x,1024,480)/256); return np.maximum(L-np.roll(L,1,0),0).sum(1)
print("== 1 机械重复：每小节起音型和其余小节的相关（1=一模一样）；相邻小节、隔2、隔4、隔8")
for k in ("pulse","bass","ost","lead","low","high","iron"):
    o=onset(P[k]).reshape(NB,-1); o=signal.fftconvolve(o,np.hanning(7)[None],"same",axes=1)
    z=(o-o.mean(1,keepdims=True)); z/=np.sqrt((z**2).sum(1,keepdims=True))+1e-9; C=z@z.T
    f=lambda d: np.mean([C[i,(i+d)%NB] for i in range(NB)])
    e=dB((P[k]**2).mean(1).reshape(NB,-1).mean(1))
    print(f"  {k:6s} 隔1 {f(1):.2f} 隔2 {f(2):.2f} 隔4 {f(4):.2f} 隔8 {f(8):.2f}  每小节电平起伏(标准差) {e[e>-60].std():.1f}dB 无声小节 {(e<-60).sum()}")
print("== 2 频段归属 dB（各声部在每段的电平，减全曲总）")
B=[(40,80),(80,120),(120,200),(200,350),(350,600),(600,1000),(1000,2000),(2000,4000),(4000,8000),(8000,16000)]
T=st(full,8192,2400)**2; f=np.fft.rfftfreq(8192,1/SR); tot=T.sum()
print("   ","      "," ".join(f"{a:>6d}" for a,b in B)); 
for k,x in list(P.items())+[("合计",full)]:
    s=st(x,8192,2400)**2; print(f"    {k:6s}"," ".join(f"{dB(s[:,(f>=a)&(f<b)].sum()/tot):6.1f}" for a,b in B))
print("== 3 太鼓对低音：第一拍处 72 到 140 赫兹的峰")
for b in (0,2,4,6,8,12,16,18,20,22,28):
    r=[]
    for k in ("low","bass"):
        x=P[k][b*BAR+1200:b*BAR+1200+12000].mean(1); F=np.abs(np.fft.rfft(x*np.hanning(len(x)),1<<18)); g=np.fft.rfftfreq(1<<18,1/SR); u=(g>72)&(g<140); r.append(g[u][F[u].argmax()])
    print(f"  小节{b}: 太鼓 {r[0]:.1f} 低音 {r[1]:.1f} 差 {abs(r[0]-r[1]):.1f}Hz", end=";")
print()
print("== 4 鼓的冲击：敲后 0-60 毫秒对敲前 80 毫秒，按频段")
def band(x,a,b): return signal.sosfiltfilt(signal.butter(3,[a,b],"band",fs=SR,output="sos"),x,axis=0)
for nm,(a,b) in {"低 60-160":(60,160),"中 200-800":(200,800),"敲击 2k-6k":(2000,6000)}.items():
    y=(band(np.concatenate([full[-SR:],full,full[:SR]]),a,b)**2).sum(1)
    v=[[dB(y[SR+i:SR+i+2880].mean())-dB(y[SR+i-3840:SR+i-240].mean()) for bb in range(NB) for i in [bb*BAR+s*S16]] for s in (0,3,6,8,14)]
    print("  ",nm," ".join(f"格{s}:{np.median(q):5.1f}" for s,q in zip((0,3,6,8,14),v)))
k1=(kw(full)**2).sum(1); pk=[dB(k1[i*4800:i*4800+4800].max()) for i in range(N//4800)]
print("   峰均比 PLR(战斗)", round(20*np.log10(np.abs(full).max())-dB(k1.mean())+.69,1))
print("== 5 进场：任意小节切进战斗时，前1小节平时响度 -> 进来头 400 毫秒 / 头 1 小节 / 头 4 小节")
kc=(kw(calm)**2).sum(1); 
for b in (0,4,8,12,16,20,24,28):
    p=np.arange(-BAR,0)+b*BAR; q=lambda n: dB(k1[(np.arange(n)+b*BAR)%N].mean())-.69
    print(f"  小节{b:2d}: {dB(kc[p%N].mean())-.69:.1f} -> {q(19200):.1f} / {q(BAR):.1f} / {q(4*BAR):.1f}", end=";")
print()
print("== 6 音色死不死：长音里谱心随时间的变化（倍频程标准差）、高频占比")
for k in ("lead","wall","bass","ost","pulse","cold"):
    s=st(P[k],4096,960)**2; g=np.fft.rfftfreq(4096,1/SR); u=(g>80)&(g<10000); e=s[:,u].sum(1); on=e>e.max()*1e-3
    c=np.log2((s[:,u]*g[u]).sum(1)[on]/e[on]); 
    hi=dB(s[:,(g>1500)&(g<6000)].sum(1)[on]/e[on])
    print(f"  {k:6s} 谱心中位 {2**np.median(c):5.0f}Hz 变化 {c.std():.2f} 倍频程；高频占比 5/50/95 分位 {np.percentile(hi,5):.0f}/{np.percentile(hi,50):.0f}/{np.percentile(hi,95):.0f} dB")
print("== 7 粗糙度：600 赫兹以下相隔 5 到 40 赫兹、强度差 10dB 内的峰对占能量的比例（越高越浑）")
def rough(x):
    out=[]
    for i in range(0,N,24000):
        y=x[np.arange(i,i+16384)%N].mean(1); F=np.abs(np.fft.rfft(y*np.hanning(16384),65536)); g=np.fft.rfftfreq(65536,1/SR); u=(g>70)&(g<600); F=F[u]; g=g[u]
        p=signal.argrelmax(F,order=5)[0]; p=p[F[p]>F.max()*.1]; a=F[p]; h=g[p]
        d=np.abs(h[:,None]-h); r=(d>5)&(d<40); out.append((a[:,None]*a*r).sum()/((a**2).sum()+1e-12))
    return np.mean(out)
print("  ",{k:round(rough(v),2) for k,v in dict(calm=calm,battle=battle,full=full,bass=P["bass"],lead=P["lead"],**{"低音加太鼓":P["bass"]+P["low"],"低音加主题":P["bass"]+P["lead"]}).items()})
print("== 8 每段响度/主题电平/谱心"); 
for a,b,n in ((0,8,"起"),(8,16,"推"),(16,24,"主战"),(24,26,"鼓独"),(26,32,"顶点")):
    s=slice(a*BAR,b*BAR); X=st(full[s],4096,2400)**2; g=np.fft.rfftfreq(4096,1/SR)
    print(f"  {n}: {dB(k1[s].mean())-.69:.1f} LUFS 主题 {dB((kw(P['lead'])[s]**2).sum(1).mean())-.69:.1f} 太鼓 {dB((kw(P['low'])[s]**2).sum(1).mean())-.69:.1f} 其余伴奏 {dB((kw(battle-P['lead'])[s]**2).sum(1).mean())-.69:.1f} 2k以上 {dB(X[:,g>2000].sum()/X.sum()):.1f}dB")

print("== 9 主题听不听得出：每个够长的音，在整条混音 250 到 4000 赫兹里，它的音名能量排第几（12 个音名里）")
def ev(): return [(b*16+s,d,m) for b,q in THEME.items() for s,d,m,v in q]
R=[];RL=[]
for s,d,m in ev():
    i=int(s*S16)+900; n=int(d*S16)-900; y=full[np.arange(i,i+n)%N].mean(1); F=np.abs(np.fft.rfft(y*np.hanning(n),1<<17))**2; g=np.fft.rfftfreq(1<<17,1/SR); u=(g>250)&(g<4000)
    c=np.bincount(np.round(69+12*np.log2(g[u]/440)).astype(int)%12,F[u]/g[u],12); r=1+(c>c[m%12]).sum(); (RL if d>=4.5 else R).append(r)
print("   长音 平均第",round(np.mean(RL),1),"前两名",f"{100*np.mean(np.array(RL)<=2):.0f}%","个数",len(RL),"；短音 平均第",round(np.mean(R),1),"前三名",f"{100*np.mean(np.array(R)<=3):.0f}%")
print("== 10 大砸点：砸下去 200 毫秒对砸前 80 毫秒（K 加权分贝）",{b:round(dB(k1[(b*BAR+np.arange(9600))%N].mean())-dB(k1[(b*BAR-np.arange(300,4100))%N].mean()),1) for b in HIT})

print("== 11 主题长音按住时动不动：谱心走了多少（倍频程，中间 80% 的最大减最小），电平起伏(dB)")
C=[];E=[]
for s,d,m in ev():
    if d<4.5: continue
    y=P["lead"][np.arange(int(s*S16)+4000,int((s+d)*S16)-1500)%N].mean(1); k=np.arange(0,len(y)-4096,960); F=np.abs(np.fft.rfft(np.stack([y[i:i+4096] for i in k])*np.hanning(4096),axis=1))**2; g=np.fft.rfftfreq(4096,1/SR)
    c=np.log2((F*g).sum(1)/F.sum(1)); l=dB(F.sum(1)); C.append(np.ptp(np.percentile(c,[10,90]))); E.append(np.ptp(np.percentile(l,[10,90])))
print("  ",round(np.median(C),2),round(np.median(E),1))

print("== 12 小节线上的采样跳变（战斗）",{b:round(float(np.abs(full[b*BAR-300:b*BAR+300][1:]-full[b*BAR-300:b*BAR+300][:-1]).max()),2) for b in HIT[1:]}, "各声部", {k:round(float(max(np.abs(np.diff(v[b*BAR-300:b*BAR+300],axis=0)).max() for b in HIT[1:])),2) for k,v in P.items()})

print("== 13 撞音：主题里按住三格以上的音，和当时长音差半音或大七度的（小节 主题音/长音，MIDI 号）", [(s//16,m,q) for s,d,m in ev() if d>=3 for q in CH[s//32][7] if (m-q)%12 in (1,11)])
