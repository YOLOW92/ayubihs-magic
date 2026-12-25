#!/bin/bash
# 和 ../sim.sh 一样的用法，目录换成 /content/custom/run，不和别的方案抢文件。push 传程序；run 调试（phys2）；bench 独占排队（phys）；sh；pull
cd "$(dirname "$0")/../../.."; c=$1; shift; H=${PH:-phys2}; R=/content/custom/run; G=tools/gpu.sh; PRE="cd $R; export PHYSLAB=/content/physlab N=/content/destr/node; ulimit -c 0;"
case ${CORES:-16} in 2) L=14,15;; 4) L=12-15;; 8) L=8-15;; *) L=0-15;; esac; q() { printf '%q ' "$@"; }
case $c in
push) for h in phys2 phys; do ( $G ssh $h "mkdir -p $R/out"; $G push $h .run/physcustom/cli.mjs $R/; $G push $h .run/physcustom/score.mjs $R/ ) & done; wait;;
run) $G ssh $H "$PRE timeout ${T:-110} \$N $NODEFLAGS cli.mjs $(q "$@")";;
bench) $G ssh phys "$PRE flock -w ${WAIT:-600} /content/physics.lock timeout ${T:-300} taskset -c $L \$N $NODEFLAGS cli.mjs $(q "$@") threads=${THREADS:-${CORES:-16}}";;
sh) $G ssh $H "$PRE $*";;
pull) for f; do $G pull $H $R/$f .run/physcustom/; done;;
esac
