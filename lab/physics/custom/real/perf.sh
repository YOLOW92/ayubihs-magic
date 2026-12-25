#!/bin/bash
# perf.sh 核数 轮数 "场景…" 变体…   变体写 mjs/选项（选项可空）。交替跑，json 放 out/perf/
cd /content/cfix; export PHYSLAB=/content/physlab; N=/content/destr/node; ulimit -c 0; mkdir -p out/perf; c=$1; R=$2; T=$3; shift 3; case $c in 2) L=14,15;; 8) L=8-15;; *) L=0-15;; esac
for r in $(seq $R); do for t in $T; do for v in "$@"; do m=${v%%/*}; x=${v#*/}; k=${t%%-*}; s=${t#*-}; case $k in snap) a="snap scene=/content/physlab/data/snap/$s.scene secs=5";; nocut) a="full scene=$s max=6000 budget=1e9";; esac
o=out/perf/$m,$x@$t@c$c@$r; timeout 100 taskset -c $L $N $m.mjs $a engine=custom threads=$c reps=${REPS:-2} x=timers:1,$x json=$o.json > $o.txt 2>&1 || echo 坏 $o; done; done; done
