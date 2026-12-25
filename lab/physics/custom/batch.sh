#!/bin/bash
# 一整套跑分，phys 后台，四条一组排队（和 ../baseline.sh 同一套场景和条件）。用法 custom/batch.sh [核数…]；status；get（取回到 results/raw/bench/，再跑 ../table.py）
cd "$(dirname "$0")/../../.."; G=tools/gpu.sh; case $1 in status) $G ssh phys 'cd /content/custom/run; tail -3 out/bench/progress; wc -l < out/bench/progress'; exit;; get) mkdir -p lab/physics/results/raw; $G pull phys /content/custom/run/out/bench/ lab/physics/results/raw/bench/; rm -f lab/physics/results/raw/bench/progress; exit;; esac
C=${*:-8 2 16}; cat > .run/physcustom/batch.sh <<Y
# 四条一组拿一次锁，各组一起排队，组和组之间别人能插进来
cd /content/custom/run; export PHYSLAB=/content/physlab; mkdir -p out/bench; N=/content/destr/node; D=/content/physlab/data/snap
if [ "\$1" = go ]; then c=\$2; case \$c in 2) L=14,15;; 4) L=12-15;; 8) L=8-15;; *) L=0-15;; esac; shift 2; for k in "\$@"; do t=\${k%%-*}; s=\${k#*-}; o=out/bench/custom-\$t-\$s-c\$c; case \$t in full) a="full scene=\$s";; nocut) a="full scene=\$s max=6000 budget=1e9";; snap) a="snap scene=\$D/\$s.scene secs=5";; esac
 timeout 300 taskset -c \$L \$N cli.mjs \$a engine=custom threads=\$c reps=${REPS:-5} x=timers:1 json=\$o.json > \$o.txt 2>&1; echo "\$(date +%T) \$o \$?" >> out/bench/progress; done; exit; fi
: > out/bench/progress; for c in $C; do for g in "snap-clump snap-meteor-nocut snap-collapse" "snap-meteor snap-rubble nocut-rubble" "nocut-collapse nocut-meteor full-collapse" "full-meteor full-gravity full-rubble"; do flock /content/physics.lock bash batch.sh go \$c \$g & sleep 0.2; done; done; wait; echo done >> out/bench/progress
Y
$G push phys .run/physcustom/batch.sh /content/custom/run/; $G ssh phys 'cd /content/custom/run && (setsid nohup bash batch.sh > out/batch.log 2>&1 < /dev/null &); sleep 1; echo 已放到后台'
