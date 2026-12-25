# 没参与挑方案的考题：fbox 新种子不重叠方块堆，fhull 不重叠凸包碎块堆，fspin 十六种形状和转速
src=open('gen.py').read(); exec(src[:src.index("out = sys.argv[1]")])
def fib(n): k=np.arange(n)+.5; p=np.arccos(1-2*k/n); t=math.pi*(1+5**.5)*k; return np.stack([np.cos(t)*np.sin(p),np.sin(t)*np.sin(p),np.cos(p)],1)
for sd in range(1,9):
    r=np.random.default_rng(900+sd); s=S(f'fbox{sd}',12)
    for y in range(12):
        for x in range(10):
            for z in range(10): h=r.uniform(.12,.3,3); s.box([(x-4.5)*1.05,.56+y*1.05,(z-4.5)*1.05],h,qrand(r))
    s.info={}; s.save('micro2')
    r=np.random.default_rng(700+sd); s=S(f'fhull{sd}',12)
    for y in range(8):
        for x in range(8):
            for z in range(8):
                h=r.uniform(.15,.35,3); P=fib(24)*h*r.uniform(.85,1.1,(24,1)); H=np.abs(P).max(0); s.box([(x-3.5)*.8,.45+y*.8,(z-3.5)*.8],H,qrand(r),hull=P)
    s.info={}; s.save('micro2')
r=np.random.default_rng(77); s=S('fspin',5); L=[]
for k in range(16): h=np.exp(r.uniform(math.log(.05),math.log(1.5),3)); w=r.normal(size=3); w*= r.uniform(1,25)/np.linalg.norm(w); L.append(s.box([(k%4)*8,200+(k//4)*8,0],list(h),qrand(r),ld=0,ad=0,v=(0,0,0,*w),true_inertia=True))
s.info={'L':L}; s.save('micro2')
