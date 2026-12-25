#!/bin/bash
# go.sh 名字 mjs标签 x=选项 [场景…]  跑小场面，录像放 out/micro/场景@名字.rec   E=引擎
cd /content/cfix || exit 1; export PHYSLAB=/content/cfix; N=/content/destr/node; ulimit -c 0; n=$1; m=$2; x=$3; shift 3; L=${*:-pile1 pile2 pile3 pile4 pile5 pile6 pile7 pile8 slope spin}
for s in $L; do echo $s; done | nice -n 15 xargs -P ${P:-5} -I{} timeout 160 $N $m.mjs snap engine=${E:-custom} threads=1 x=st:1,${x#x=} scene=micro/{}.scene out=out/micro/{}@$n.rec > out/$n.log 2>&1 || echo "坏 $n $(tail -2 out/$n.log)"
