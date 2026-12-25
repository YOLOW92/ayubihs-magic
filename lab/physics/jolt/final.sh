#!/bin/bash
# 正式跑分：和 baseline.sh 同样的十二个场景、五遍、2/8/16 核，每条单独拿锁，别人能插进来。final.sh put；final.sh status；final.sh get（取回并出表 results.tsv）
cd "$(dirname "$0")/../../.."; R=/content/physjolt; G=tools/gpu.sh
case $1 in
put) cat > .run/physjolt/final.sh <<'X'
cd /content/physjolt; export PHYSLAB=$PWD; N=/content/destr/node; mkdir -p bench; : > bench/progress
one() { [ -s bench/$1.json ] && return; o=bench/$1; shift; flock /content/physics.lock timeout 400 taskset -c $L $N cli.mjs "$@" reps=5 x=timers:1 json=$o.json > $o.txt 2>&1; echo "$(date +%T) $o $?" >> bench/progress; }
lane() { for s in rubble collapse meteor; do one $E-nocut-$s-c$c full engine=$E scene=$s max=6000 budget=1e9 threads=$t; done; for s in meteor-nocut clump rubble collapse meteor; do one $E-snap-$s-c$c snap engine=$E scene=data/snap/$s.scene secs=5 threads=$t; done; for s in rubble collapse meteor gravity; do one $E-full-$s-c$c full engine=$E scene=$s threads=$t; done; echo "$(date +%T) $E c$c 完" >> bench/progress; }
(E=jolt c=8 t=8 L=8-15 lane) & (E=jolt c=2 t=2 L=14,15 lane) & (E=jolt c=16 t=16 L=0-15 lane) & (E=jolt-st c=8 t=1 L=8-15 lane) & wait; echo 全部完 >> bench/progress
X
$G push phys .run/physjolt/final.sh $R/final.sh; $G ssh phys "cd $R; rm -rf bench; (setsid nohup bash final.sh > final.log 2>&1 < /dev/null &); sleep 0.2";;
status) $G ssh phys "cat $R/bench/progress; cat $R/final.log | tail -3";;
get) mkdir -p .run/physjolt/bench; $G pull phys $R/bench/ .run/physjolt/bench/; python3 lab/physics/jolt/table.py .run/physjolt/bench > lab/physics/jolt/results.tsv; cat lab/physics/jolt/results.tsv;;
esac
