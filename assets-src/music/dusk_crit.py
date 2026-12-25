"""dusk 的第二套挑刺（制作人复核用，不看 dusk_check 的结论）：主题在临界带里听不听得见、战斗进场抬多少、小节之间像不像、频段归哪件乐器、收尾一击压不压得住。
用法：跟 dusk.py 同目录，先渲染，再 OUT=…/out python3 dusk_crit.py"""
import numpy as np, dusk as D, subprocess, sys
from scipy import signal as sg
O=D.OUT; FS,N,BAR,S16=D.FS,D.N,D.BAR,D.S16
def load(f): return np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f'{O}/{f}','-f','f32le','-ac','2','-ar','48000','-'],capture_output=True,check=True).stdout,'<f4').reshape(-1,2).T.astype(float)
calm,batt,full,hit=[load(k+'.wav') for k in('calm','battle','battle_full','hit')]
P={k:v.astype(float) for k,v in np.load(O+'/parts.npz').items()}
cal=[k for k in P if not k.startswith('b_')]; bat=[k for k in P if k.startswith('b_')]
KS=np.array([[1.53512485958697,-2.69169618940638,1.19839281085285,1,-1.69065929318241,.73248077421585],[1,-2,1,1,-1.99004745483398,.99007225036621]])
def ml(x,hop=.1,w=.4):   # 瞬时响度
    y=sg.sosfilt(KS,np.concatenate([np.zeros((2,4800)),x],1))[:,4800:]; h=int(hop*FS); e=(y[:,:y.shape[1]//h*h]**2).reshape(2,-1,h).mean(2).sum(0); k=int(w/hop); c=np.convolve(e,np.ones(k)/k,'valid'); return -.691+10*np.log10(c+1e-12)
print('== 战斗进场：开打后 2 拍 对 前 2 拍（LU），按小节头')
d=[]; 
for b in range(32):
    a=b*BAR; pre=np.take(calm,np.arange(a-2*D.BEAT,a)%N,1); post=full[:,a:a+2*D.BEAT]; d.append(D.kw(post)-D.kw(pre))
print(' 平均',np.mean(d).round(1),'最小',np.min(d).round(1),[round(x,1) for x in d])
def band(x,lo,hi): X=np.abs(np.fft.rfft(x,axis=1))**2; f=np.fft.rfftfreq(x.shape[1],1/FS); return 10*np.log10(X[:,(f>=lo)&(f<hi)].sum()/x.shape[1]**2+1e-20)
print('== 分频带 战斗整轨减平时（dB）'); print({f'{a}-{b}':round(band(full,a,b)-band(calm,a,b),1) for a,b in[(40,80),(80,160),(160,320),(320,640),(640,1250),(1250,2500),(2500,5000),(5000,10000),(10000,20000)]})
print('== 频谱斜率 dB/oct 200–8000：',end='')
for n,x in(('calm',calm),('full',full)):
    f,p=sg.welch(x,FS,nperseg=8192); p=p.sum(0); c=2**np.arange(np.log2(200),13,1/3); v=[10*np.log10(p[(f>=q/1.12)&(f<q*1.12)].mean()*q) for q in c]; print(n,np.polyfit(np.log2(c),v,1)[0].round(2),'1/3 倍频相对',dict(zip(c.astype(int),np.round(np.array(v)-max(v),0).astype(int))))
print('== 主旋律听不听得见：每个音在它头 4 个泛音的临界带里，旋律对其余总和（dB）')
def erb(f): return 24.7*(4.37*f/1000+1)
def aud(mel,rest,notes,octs=0,only=None):
    r=[]
    for b,s,m,du,v in notes:
        a=b*BAR+int(s*S16)+400; L=int(min(du*S16,16000)); L=max(L,6000); i=np.arange(a,a+L)%N; w=np.hanning(L); X=(np.abs(np.fft.rfft(mel[:,i]*w,1<<17))**2).sum(0); Y=(np.abs(np.fft.rfft(rest[:,i]*w,1<<17))**2).sum(0); f=np.fft.rfftfreq(1<<17,1/FS); best=-99
        for k in range(1,7):
            q=D.hz(m+octs)*k; z=np.abs(f-q)<erb(q)/2; best=max(best,10*np.log10(X[z].sum()/(Y[z].sum()+1e-20)))
        r.append(best)
    r=np.array(r); return f'中位 {np.median(r):.1f} 被盖住（<0dB）{(r<0).mean()*100:.0f}% <3dB {(r<3).mean()*100:.0f}%'
OB=0 if hasattr(D,'LEAD') else -12; LN=[n for n in D.LEAD] if OB==0 else None
melp=P['ep_mel']+P['horn']; restc=calm-melp
for n,nt,o in(('A',D.MEL_A,0),('A2',D.MEL_A2,0),('B',D.MEL_B,OB),('A3',D.MEL_A3,0)): print(' 平时',n,aud(melp,restc,nt,o))
g=D.db(-3); lead=P['b_lead'] if 'b_lead' in P else 0; mb=melp*g+lead
for n,nt,o in(('A',D.MEL_A,0),('A2',D.MEL_A2,0),('B',D.MEL_B,-12),('A3',D.MEL_A3,0)): print(' 战斗',n,aud(mb if n!='B' else mb+P['b_brass'],full-(mb if n!='B' else mb+P['b_brass']),[x for x in nt if n=='B' or not LN or x in LN],o))
print('== 收尾一击 对 战斗：最大瞬时响度 / 峰值 / 40–160Hz 冲击'); mb_=ml(full); mh=ml(hit); print(' 战斗 最大',mb_.max().round(1),'中位',np.median(mb_).round(1),' 一击 最大',mh.max().round(1),' 峰值',(20*np.log10(np.abs(full).max())).round(1),(20*np.log10(np.abs(hit).max())).round(1)); print(' 1 秒/2 秒/3 秒后',[mh[int(t*10)].round(1) for t in(1,2,3)])
pk=lambda x,lo,hi:20*np.log10(np.abs(sg.sosfiltfilt(sg.butter(2,[lo,hi],'bp',fs=FS,output='sos'),x)).max()); print(' 40-160 峰值 战斗/一击',pk(full,40,160).round(1),pk(hit,40,160).round(1))
print('== 冲击：峰值减响度（动态余量）',{k:round(20*np.log10(np.abs(x).max())-D.kw(x),1) for k,x in(('calm',calm),('full',full),('kit',P['b_kit']))})
def ltas(x): f,p=sg.welch(x,FS,nperseg=8192); return f,p.sum(0)
print('== 频段归属：每个 1/2 倍频程里各乐器占比（%）')
for nm,ps in(('平时',cal),('战斗',bat+['*bed'])):
    print(nm,' '*8,ps); L={k:ltas(P[k] if k!='*bed' else calm*0+sum(P[q] for q in('ep_comp','ep_mel','horn','bell','pad'))*g) for k in ps}; f=L[ps[0]][0]
    for q in 2**np.arange(np.log2(56),13.3,.5): z=(f>=q/1.19)&(f<q*1.19); v=np.array([L[k][1][z].sum() for k in ps]); print(f'{q:7.0f}Hz {10*np.log10(v.sum()*1e6+1e-9):6.1f}dB',(100*v/v.sum()).round(0).astype(int))
print('== 重复：每小节特征（24 维起音包络×3 频段）和别的小节的最大相似度')
def feat(x):
    r=[]
    for lo,hi in((40,200),(200,1500),(1500,12000)):
        e=(sg.sosfiltfilt(sg.butter(2,[lo,hi],'bp',fs=FS,output='sos'),x)**2).sum(0); e=np.sqrt(e.reshape(32,64,-1).mean(2)); r.append(np.maximum(0,np.diff(e,axis=1,prepend=e[:,:1]))/e.mean())
    v=np.concatenate(r,1); return v
for n,x in(('calm',calm),('full',full)):
    v=feat(x); v=v-v.mean(1,keepdims=1); v/=np.linalg.norm(v,axis=1,keepdims=1); C=v@v.T; np.fill_diagonal(C,-1); print(n,'平均最大相似',C.max(1).mean().round(2),'>0.9 的小节',int((C.max(1)>.9).sum()))
print('== 段落响度起伏'); 
for n,x in(('calm',calm),('full',full)): print(n,[round(D.kw(x[:,b*BAR:(b+4)*BAR]),1) for b in range(0,32,4)])
print('== 电钢琴音色：泛音 dB（相对基频）按力度；起音 10–90% 毫秒')
for m in(55,67,78):
    for v in(.3,.55,.8):
        y=D.ep(m,v,1.5); z=y[2400:2400+16384]*np.hanning(16384); X=np.abs(np.fft.rfft(z,1<<17)); f=D.hz(m); h=[X[int((k*f-8)*(1<<17)/FS):int((k*f+8)*(1<<17)/FS)].max() for k in range(1,9)]; e=np.abs(sg.hilbert(y[:9600])); e=np.convolve(e,np.ones(48)/48,'same'); a=np.argmax(e>.1*e.max()); b=np.argmax(e>.9*e.max()); print(m,v,np.round(20*np.log10(np.array(h)/h[0]),0).astype(int),round((b-a)/48,1),'ms 峰',round(np.abs(y).max(),3))
print('== 立体声：分频带左右相关'); 
for n,x in(('calm',calm),('full',full)): print(n,[round(float(np.corrcoef(sg.sosfiltfilt(sg.butter(2,[a,b],'bp',fs=FS,output='sos'),x))[0,1]),2) for a,b in((40,160),(160,640),(640,2500),(2500,10000))])
print('== 削波样本',{k:int((np.abs(x)>.999).sum()) for k,x in(('calm',calm),('batt',batt),('full',full),('hit',hit))})

print('== 40–80Hz 占总能量 %',{k:round(100*10**((band(x,40,80)-band(x,20,20000))/10),1) for k,x in(('calm',calm),('full',full))})
PC='C C# D D# E F F# G G# A A# B'.split(); T=sum(P[k] for k in('b_bass','b_clav','b_brass'))+(P['b_lead'] if 'b_lead' in P else 0)
r=[]
for b,s0,L,c in D.SEG:
    v=D.CH[c]; q={x%12 for x in(v[0],v[1],*v[3],*v[4])}; x=T.mean(0)[b*BAR+s0*S16:b*BAR+(s0+L)*S16]; X=np.abs(np.fft.rfft(x*np.hanning(len(x)),1<<17))**2; f=np.fft.rfftfreq(1<<17,1/FS); i=(f>90)&(f<2200); m=np.round(69+12*np.log2(f[i]/440)).astype(int)%12; h=np.zeros(12); np.add.at(h,m,X[i]/f[i]); h/=h.sum(); r.append((round(sum(h[j] for j in q),2),b,s0,c,{PC[j]:round(float(h[j]),2) for j in np.argsort(-h) if j not in q and h[j]>.05}))
print('== 战斗和声：落在和弦音上 平均',round(np.mean([x[0] for x in r]),3),'最低几处',sorted(r,key=lambda x:x[0])[:6])
print('== 接缝两边 4 小节响度 calm',[round(D.kw(calm[:,b*BAR:(b+1)*BAR]),1) for b in(28,29,30,31,0,1,2,3)])

rr=[]
for x in D.MEL_B: rr.append((x[:3],aud(P['horn'],calm-P['horn'],[x],0)[3:8]))
print('B 段逐音',rr)

for n,x in(('calm',calm),('full',full)):
    j=np.arange(32)*BAR; q=lambda i:float(np.abs(np.take(x,np.arange(i-240,i+241)%N,1)[:,1:]-np.take(x,np.arange(i-240,i+241)%N,1)[:,:-1]).max()); v=[q(i) for i in j]; e=float(np.abs(x[:,0]-x[:,-1]).max()); print('接缝',n,'首尾样本差',round(e,4),'小节头前后 5 毫秒最大跳变：第 0 小节',round(v[0],4),'其余中位/最大',round(float(np.median(v[1:])),4),round(max(v[1:]),4))
