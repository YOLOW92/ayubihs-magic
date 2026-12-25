#!/bin/bash
# multi.sh 名字 引擎 mjs 选项 场景…：同一场景加极小扰动跑五遍（自写改 gap 末位，Rapier 改 freq 末位）
cd /content/cfix; export PHYSLAB=/content/physlab; N=/content/destr/node; ulimit -c 0; n=$1; e=$2; m=$3; x=$4; shift 4; mkdir -p out/mul
for s in $*; do for k in 1 2 3 4 5; do echo $s $k; done; done | nice -n 15 xargs -P ${P:-5} -L 1 bash -c "case $e in custom) q=st:1,gap:0.0080\$1;; *) q=freq:22.00\$1;; esac; [ $e = reference ] && q=\$q,sub:4,iters:12; o=out/mul/\$0@$n@\$1; [ -s \$o.rec ] || timeout 550 $N $m.mjs snap engine=$e threads=1 scene=/content/physlab/data/snap/\$0.scene x=\$q,$x secs=8 out=\$o.rec > \$o.log 2>&1"
echo done $n >> out/mul/done
