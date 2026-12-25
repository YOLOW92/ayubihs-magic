#!/bin/bash
# 在 phys 后台排队跑一串：标准输入每行 “核数 名字 cli参数…”，每条单独拿锁。结果 out/<批次>/<名字>.txt/.json。用法：sweep.sh <批次> < 清单；sweep.sh <批次> show
cd "$(dirname "$0")"; B=$1; if [ "$2" = show ]; then PH=phys ./run.sh sh "cd out/$B; cat progress | tail -3; for f in *.txt; do echo \"== \$f\"; cat \$f; done"; exit; fi
{ echo "cd /content/physlab-isl; export PHYSLAB=\$PWD; mkdir -p out/$B; : > out/$B/progress"; while read -r c n a; do [ -z "$c" ] && continue; case $c in 2) L=14,15;; 4) L=12-15;; 8) L=8-15;; *) L=0-15;; esac; echo "flock /content/physics.lock timeout 400 taskset -c $L /content/destr/node cli.mjs $a threads=$c json=out/$B/$n.json > out/$B/$n.txt 2>&1; echo \"\$(date +%T) $n \$?\" >> out/$B/progress"; done; echo "echo done >> out/$B/progress"; } > ../../../.run/physlab-isl/$B.sh
(cd ../../..; tools/gpu.sh push phys $PWD/.run/physlab-isl/$B.sh /content/physlab-isl/$B.sh); PH=phys ./run.sh sh "(setsid nohup bash $B.sh > out/$B.log 2>&1 < /dev/null &); sleep .5; echo 已放到后台 $B"
