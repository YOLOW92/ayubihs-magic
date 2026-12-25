#!/bin/bash
# fulls.sh 标签 mjs [种子…]：整局不缩减，四个场景，后台
cd /content/cfix; export PHYSLAB=/content/judge; N=/content/destr/node; mkdir -p out/full; ulimit -c 0; T=$1; M=$2; shift 2; K=${*:-1 2 3 4}
export XO; for s in collapse meteor gravity rubble; do for k in $K; do echo $s $k; done; done | nice -n 15 xargs -P 5 -L 1 bash -c "o=out/full/\$0@$T@\$1; timeout 500 $N $M.mjs rec engine=custom threads=1 x=st:1${XO:+,$XO} scene=\$0 seed=\$1 max=6000 budget=1e9 out=\$o.rec > \$o.log 2>&1 || echo 坏 \$o >> out/full/bad"
export PYTHONPATH=py OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1; ls out/full/*@$T@*.rec | nice -n 15 xargs -P 5 -L 1 python3 full.py > out/full-$T.json 2> out/full-$T.err; echo done $T >> out/full-done
