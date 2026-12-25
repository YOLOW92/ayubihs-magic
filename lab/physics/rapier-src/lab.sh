#!/bin/bash
# 只给这条路线用的打包和运行，产物和别的路线分开（.run/rp、云上 /content/rp），互不覆盖。规矩同 ../sim.sh。
#   lab.sh js                      打包 cli、score、prof
#   lab.sh push [phys2|phys]       传程序、wasm、场景
#   lab.sh run <cli 参数…>          phys2 上直接跑（调试）
#   CORES=8 lab.sh bench <参数…>    phys 上拿锁、限核
#   lab.sh sh '<命令>'              在 /content/rp 里跑别的，PH=phys 换机器
cd "$(dirname "$0")/../../.."; c=$1; shift; H=${PH:-phys2}; R=/content/rp; G=tools/gpu.sh; O=.run/rp; PRE="cd $R; export PHYSLAB=$R N=/content/destr/node; ulimit -c 0;"
case ${CORES:-16} in 2) L=14,15;; 4) L=12-15;; 8) L=8-15;; *) L=0-15;; esac
q() { printf '%q ' "$@"; }
case $c in
js) ref=${SRC:-$(cat lab/physics/REF)}; rm -rf $O/src; mkdir -p $O/src; git archive $ref src/destruction src/core src/city/layout.json | tar -x -C $O/src
  for e in cli score prof; do TAG=$(git rev-parse --short $ref) P=node IN=lab/physics/tools/$e.ts npx rolldown -c lab/physics/rapier-src/rolldown.config.mjs -o $O/$e.mjs > $O/build.log 2>&1 || { cat $O/build.log; exit 1; }; done; TAG=$ref P=node IN=lab/physics/rapier-src/peak.ts npx rolldown -c lab/physics/rapier-src/rolldown.config.mjs -o $O/peak.mjs > $O/build.log 2>&1 || cat $O/build.log; echo 打好了;;
push) for H in ${*:-phys2 phys}; do $G ssh $H "mkdir -p $R/data $R/out; [ -e $R/data/snap ] || cp -r /content/physlab/data/. $R/data/"; for f in cli score prof peak; do $G push $H $O/$f.mjs $R/; done; $G push $H lab/physics/data/rapier-src $R/data/; done;;
run) $G ssh $H "$PRE timeout ${T:-110} \$N $NODEFLAGS cli.mjs $(q "$@")";;
bench) $G ssh phys "$PRE flock -w ${WAIT:-100} /content/physics.lock timeout ${T:-300} taskset -c $L \$N $NODEFLAGS cli.mjs $(q "$@") threads=${THREADS:-${CORES:-16}}";;
sh) $G ssh $H "$PRE $*";;
*) sed -n 2,8p "$0"; exit 1;;
esac
