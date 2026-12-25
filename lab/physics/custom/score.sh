#!/bin/bash
# 定格录像加打分：每个场景三个数，参照答案 / 现状 Rapier / 自写。用法 custom/score.sh [x=选项] [场景…]
cd "$(dirname "$0")/../../.."; X=x=st:1; case $1 in x=*) X=$1,st:1; shift;; esac; L=${*:-collapse meteor clump rubble}
cat > .run/physcustom/show.py <<'P'
import sys,re
L=sys.argv[2:]; T={}
for s in L:
    for l in open(f'out/{s}{sys.argv[1]}.txt'):
        p=l.split()
        if len(p)==4 and '_' in p[0] or (len(p)==4 and p[0] in('结束时还在动','坏数')): T.setdefault(p[0],{})[s]=p[1:]
print('参照/现状/自写'.ljust(26)+''.join(s.ljust(30) for s in L))
for k,v in T.items():
    if re.search('淡出|渣|坏数|总数|峰值$|碎块_吨|占地',k): continue
    w=sum(2 if ord(c)>255 else 1 for c in k); print(k+' '*max(1,34-w)+''.join('/'.join(x[:7] for x in v.get(s,[])).ljust(30) for s in L))
P
tools/gpu.sh push phys2 .run/physcustom/show.py /content/custom/run/show.py
lab/physics/custom/run.sh sh "for s in $L; do ( \$N cli.mjs snap engine=${E:-custom} scene=/content/physlab/data/snap/\$s.scene $X secs=${SECS:-8} out=out/\$s${TAG}.rec > out/\$s${TAG}.log 2>&1; D=/content/physlab/out/snap; \$N score.mjs \$D/\$s-reference.rec \$D/\$s-rapier.rec out/\$s${TAG}.rec > out/\$s${TAG}.txt 2>&1 ) & done; wait; python3 show.py '$TAG' $L; [ -n '$W' ] && tail -n 14 out/${W}${TAG}.txt"
