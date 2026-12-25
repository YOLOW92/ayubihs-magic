#!/bin/bash
# 一整套跑分，放到 phys 后台跑（独占跑分），每条单独排队（flock /content/physics.lock），别人能插进来。
#   lab/physics/baseline.sh <引擎> [核数…] ；  lab/physics/baseline.sh status 看进度；  lab/physics/baseline.sh get 取回结果
# 产物 /content/physlab/out/bench/<引擎>-<跑法>-<场景>-c<核>.json 和同名 .txt
cd "$(dirname "$0")/../.."; S="env PH=phys lab/physics/sim.sh"
case $1 in status) $S sh 'cat out/bench/progress; tail -3 out/bench/log'; exit;; get) mkdir -p lab/physics/results/raw; tools/gpu.sh pull phys /content/physlab/out/bench/ lab/physics/results/raw/bench/; exit;; esac
E=$1; shift; C=${*:-2 8 16}
cat > .run/physlab/batch.sh <<X
cd /content/physlab; export PHYSLAB=/content/physlab; mkdir -p out/bench; : > out/bench/progress
N=/content/destr/node; one() { o=out/bench/\$1; shift; flock /content/physics.lock timeout 400 taskset -c \$L \$N cli.mjs "\$@" threads=\$c reps=${REPS:-5} x=timers:1 json=\$o.json > \$o.txt 2>&1; echo "\$(date +%T) \$o \$?" >> out/bench/progress; }
for c in $C; do case \$c in 2) L=14,15;; 4) L=12-15;; 8) L=8-15;; *) L=0-15;; esac
 for s in collapse meteor gravity rubble; do one $E-full-\$s-c\$c full engine=$E scene=\$s; done
 for s in collapse meteor clump rubble meteor-nocut; do one $E-snap-\$s-c\$c snap engine=$([ $E = rapier ] && echo rapier-flat || echo $E) scene=data/snap/\$s.scene secs=5; done
 for s in collapse meteor rubble; do one $E-nocut-\$s-c\$c full engine=$E scene=\$s max=6000 budget=1e9; done
done; echo done >> out/bench/progress
X
tools/gpu.sh push phys .run/physlab/batch.sh /content/physlab/batch.sh; tools/gpu.sh ssh phys 'cd /content/physlab && (setsid nohup bash batch.sh > out/batch.log 2>&1 < /dev/null &) ; sleep 1; echo 已放到后台'
