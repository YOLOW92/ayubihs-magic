# 开局不重叠的散堆：同样大小的方块，格距放到 1.05 米（对角最长 1.04），从方柱里垮下来
src=open('gen.py').read(); exec(src[:src.index("out = sys.argv[1]")])
for sd in range(1,9):
    r=np.random.default_rng(100+sd); s=S(f'clean{sd}',12)
    for y in range(12):
        for x in range(10):
            for z in range(10): h=r.uniform(.12,.3,3); s.box([(x-4.5)*1.05,.56+y*1.05,(z-4.5)*1.05],h,qrand(r))
    s.info={}; s.save('micro2')
