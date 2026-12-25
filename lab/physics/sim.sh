#!/bin/bash
# 调试在 phys2 上跑，跑分（bench）独占 phys，两台都是 16 核。先 build.sh，再：
#   lab/physics/sim.sh push                      传程序和数据
#   lab/physics/sim.sh run <cli 参数…>            直接跑一条（不排队，调试用，不能拿来报数）
#   CORES=2 lab/physics/sim.sh bench <cli 参数…>   独占排队再跑：flock /content/physics.lock 加 taskset。CORES=2、8、16
#   lab/physics/sim.sh sh '<命令>'                在 /content/physlab 里跑别的命令，$N 是 node
#   lab/physics/sim.sh pull <文件…>               取回到 lab/physics/results/raw/
# CORES=2 用最后两个核，8 用后八个，16 全用。
cd "$(dirname "$0")/../.."; c=$1; shift; H=${PH:-phys2}; R=/content/physlab; G=tools/gpu.sh; PRE="cd $R; export PHYSLAB=$R N=${NODE:-/content/destr/node}; ulimit -c 0;"
case ${CORES:-16} in 2) L=14,15;; 4) L=12-15;; 8) L=8-15;; *) L=0-15;; esac
q() { printf '%q ' "$@"; }
case $c in
push) for H in phys phys2; do $G ssh $H "mkdir -p $R/data $R/out"; for f in cli score prof; do $G push $H .run/physlab/$f.mjs $R/$f.mjs; done; $G push $H lab/physics/data/city.pack $R/data/city.pack; [ -d lab/physics/data/snap ] && $G push $H lab/physics/data/snap $R/data/;  $G ssh $H "ls -la $R | tail -n +2 | wc -l" ; done;;
run) $G ssh $H "$PRE timeout ${T:-110} \$N $NODEFLAGS cli.mjs $(q "$@")";;
bench) $G ssh phys "$PRE flock -w ${WAIT:-600} /content/physics.lock timeout ${T:-300} taskset -c $L \$N $NODEFLAGS cli.mjs $(q "$@") threads=${THREADS:-${CORES:-16}}";;
sh) $G ssh $H "$PRE $*";;
pull) mkdir -p lab/physics/results/raw; for f; do $G pull $H $R/$f lab/physics/results/raw/; done;;
*) sed -n 2,9p "$0"; exit 1;;
esac
