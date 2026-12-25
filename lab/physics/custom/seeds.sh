#!/bin/bash
# 自写解算器换四个种子，和现状换四个种子比平均。用法 custom/seeds.sh 选项 场景…   选项写 x=… 或 x=st:1
cd "$(dirname "$0")/../../.."; X=$1; shift; cat > .run/physcustom/seeds.py <<'P'
import sys,re
tag=sys.argv[1]
def rd(f):
    H=None; R={}
    for l in open(f):
        p=l.split()
        if len(p)>=2 and '_' in p[0]:
            try: R[p[0]]=[float(x) for x in p[1:]]
            except ValueError: pass
    return R
for s in sys.argv[2:]:
    a=rd(f'out/sd-{s}-base.txt'); b=rd(f'out/sd-{s}{tag}.txt'); print('####',s,'现状四个种子 | 自写四个种子（平均）')
    for k in a:
        if k in b and re.search('降到百分|停稳_剩|凭空|穿插_该|超过5|穿过|掉到|抖动_中|抖动_95|最高|体积|坡角|散布_[中九]|悬空|加速度_中|渣|碎块|峰值$|总数',k):
            m=lambda v:sum(v)/len(v); f=lambda v:' '.join(f'{x:.4g}' for x in v); w=sum(2 if ord(c)>255 else 1 for c in k); print(k+' '*max(1,32-w)+f'{m(a[k]):9.4g} {m(b[k]):9.4g}   | '+f(a[k])+' | '+f(b[k]))
P
tools/gpu.sh push phys2 .run/physcustom/seeds.py /content/custom/run/seeds.py
lab/physics/custom/run.sh sh "for s in $*; do ( D=/content/physlab/out; [ -f out/sd-\$s-base.txt ] || \$N score.mjs \$D/\$s-seed1.rec \$D/\$s-seed2.rec \$D/\$s-seed3.rec \$D/\$s-seed4.rec > out/sd-\$s-base.txt; for k in 1 2 3 4; do \$N cli.mjs rec engine=custom scene=\$s seed=\$k $X out=out/sd-\$s$TAG-\$k.rec > /dev/null 2>&1 & done; wait; \$N score.mjs out/sd-\$s$TAG-{1,2,3,4}.rec > out/sd-\$s$TAG.txt ) & done; wait; python3 seeds.py '$TAG' $*"
