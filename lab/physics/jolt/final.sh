#!/bin/bash
# 正式跑分：和 baseline.sh 同样的十二个场景、五遍、2/8/16 核。一组核数一把锁（每把两到六分钟）。
#   final.sh lanes          在 phys 上写好 lane.sh；之后用 job.sh put 排队，内容是 'bash lane.sh 引擎 核 线程 核号'
#   final.sh status；final.sh get（取回并出表 results.tsv）
cd "$(dirname "$0")/../../.."; R=/content/physjolt; G=tools/gpu.sh
case $1 in
lanes) cat > .run/physjolt/lane.sh <<'X'
E=$1 c=$2 t=$3 L=$4; mkdir -p bench
one() { o=bench/$1; [ -s $o.json ] && return; shift; taskset -c $L $N cli.mjs "$@" engine=$E threads=$t reps=5 x=timers:1 json=$o.json > $o.txt 2>&1; echo "$(date +%T) $o $?" >> bench/progress; }
for s in rubble collapse meteor; do one $E-nocut-$s-c$c full scene=$s max=6000 budget=1e9; done; for s in meteor-nocut clump rubble collapse meteor; do one $E-snap-$s-c$c snap scene=data/snap/$s.scene secs=5; done; for s in rubble collapse meteor gravity; do one $E-full-$s-c$c full scene=$s; done
X
$G push phys .run/physjolt/lane.sh $R/lane.sh;;
status) $G ssh phys "cat $R/bench/progress";;
get) mkdir -p .run/physjolt/bench; $G pull phys $R/bench/ .run/physjolt/bench/; python3 lab/physics/jolt/table.py .run/physjolt/bench > lab/physics/jolt/results.tsv; cat lab/physics/jolt/results.tsv;;
esac
