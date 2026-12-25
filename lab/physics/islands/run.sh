#!/bin/bash
# 远端跑本方案，自己的目录 /content/physlab-isl，不碰别人的。
#   islands/run.sh push                     传程序和数据到 phys、phys2
#   islands/run.sh run <cli 参数…>           phys2 上直接跑（调试，不报数）
#   CORES=2 islands/run.sh bench <cli 参数…>  phys 上拿锁、限核跑分；bsh '<命令>' 拿锁跑一串
#   islands/run.sh sh '<命令>'               在那个目录里跑命令，$N 是 node
#   islands/run.sh pull <文件> [子目录]   取回 islands/results/
cd "$(dirname "$0")/../../.."; c=$1; shift; H=${PH:-phys2}; R=/content/physlab-isl; G=tools/gpu.sh; PRE="cd $R; export PHYSLAB=$R N=/content/destr/node; ulimit -c 0;"
case ${CORES:-16} in 2) L=14,15;; 4) L=12-15;; 8) L=8-15;; *) L=0-15;; esac
q() { printf '%q ' "$@"; }
case $c in
push) for H in ${HOSTS:-phys phys2}; do $G ssh $H "mkdir -p $R/data $R/out; ln -sfn /content/physlab/data/city.pack $R/data/city.pack; ln -sfn /content/physlab/data/snap $R/data/snap"; for f in .run/physlab-isl/*.mjs; do $G push $H $f $R/; done; done;;
run) $G ssh $H "$PRE timeout ${T:-110} \$N $NODEFLAGS cli.mjs $(q "$@")";;
bench) $G ssh phys "$PRE flock -w ${WAIT:-900} /content/physics.lock timeout ${T:-300} taskset -c $L \$N $NODEFLAGS cli.mjs $(q "$@") threads=${THREADS:-${CORES:-16}}";;
bsh) $G ssh phys "$PRE flock -w ${WAIT:-900} /content/physics.lock bash -c $(printf %q "$*")";;
sh) $G ssh $H "$PRE $*";;
pull) $G pull $H $R/$1 lab/physics/islands/results/$2;;
*) sed -n 2,6p "$0"; exit 1;;
esac
