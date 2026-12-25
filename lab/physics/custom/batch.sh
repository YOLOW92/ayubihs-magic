#!/bin/bash
# 一整套跑分，phys 后台，每条单独排队（和 ../baseline.sh 同一套场景和条件）。用法 custom/batch.sh [核数…]；status；get（取回到 results/raw/bench/，再跑 ../table.py）
cd "$(dirname "$0")/../../.."; G=tools/gpu.sh; case $1 in status) $G ssh phys 'cd /content/custom/run; tail -3 out/bench/progress; wc -l < out/bench/progress'; exit;; get) mkdir -p lab/physics/results/raw; $G pull phys /content/custom/run/out/bench/ lab/physics/results/raw/bench/; rm -f lab/physics/results/raw/bench/progress; exit;; esac
C=${*:-2 8 16}; cat > .run/physcustom/batch.sh <<Y
cd /content/custom/run; export PHYSLAB=/content/physlab; mkdir -p out/bench; : > out/bench/progress; N=/content/destr/node
one() { o=out/bench/\$1; shift; flock /content/physics.lock timeout 400 taskset -c \$L \$N cli.mjs "\$@" engine=custom threads=\$c reps=${REPS:-5} x=timers:1 json=\$o.json > \$o.txt 2>&1; echo "\$(date +%T) \$o \$?" >> out/bench/progress; }
for c in $C; do case \$c in 2) L=14,15;; 4) L=12-15;; 8) L=8-15;; *) L=0-15;; esac
 for s in collapse meteor gravity rubble; do one custom-full-\$s-c\$c full scene=\$s; done
 for s in collapse meteor clump rubble meteor-nocut; do one custom-snap-\$s-c\$c snap scene=/content/physlab/data/snap/\$s.scene secs=5; done
 for s in collapse meteor rubble; do one custom-nocut-\$s-c\$c full scene=\$s max=6000 budget=1e9; done
done; echo done >> out/bench/progress
Y
$G push phys .run/physcustom/batch.sh /content/custom/run/; $G ssh phys 'cd /content/custom/run && (setsid nohup bash batch.sh > out/batch.log 2>&1 < /dev/null &); sleep 1; echo 已放到后台'
