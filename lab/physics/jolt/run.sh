#!/bin/bash
# Jolt 这条路自己的打包、传送、跑法，和别的方案互不影响（自己的目录 /content/physjolt，擂台核心取自已提交的版本）。
#   run.sh pack                  打包并传到 sim、phys
#   run.sh dev <cli 参数…>        在 sim 上直接跑（调试，不报数）
#   CORES=8 run.sh bench <…>     phys 上拿锁、限核跑分
#   run.sh sh '<命令>'            在 /content/physjolt 里跑，$N 是 node；PH=phys 换机器
#   run.sh pull <源> <目标>
cd "$(dirname "$0")/../../.."; c=$1; shift; H=${PH:-phys2}; R=/content/physjolt; G=tools/gpu.sh; O=$PWD/.run/physjolt; PRE="cd $R; export PHYSLAB=$R N=${NODE:-/content/destr/node}; ulimit -c 0;"
case ${CORES:-16} in 2) L=14,15;; 4) L=12-15;; 8) L=8-15;; *) L=0-15;; esac
q() { printf '%q ' "$@"; }
case $c in
pack) set -e; mkdir -p $O; rm -rf $O/src $O/lab; mkdir -p $O/src; REF=$(cat lab/physics/REF); git archive $REF src/destruction src/core src/city/layout.json | tar -x -C $O/src; git archive ${CORE:-b42027c} lab/physics | tar -x -C $O; mv $O/lab/physics/engines/index.ts $O/index0; cp -r lab/physics/jolt $O/lab/physics/; rm -rf $O/lab/physics/jolt/dist
  sed "s|^import { rapier,.*|&\nimport { jolt, joltSt } from '../jolt/flat';|;s|reference\]|reference, jolt, joltSt]|" $O/index0 > $O/lab/physics/engines/index.ts; rm $O/index0
  sed "s|.run/physlab/src/src|$O/src/src|" lab/physics/rolldown.config.mjs > $O/rolldown.config.mjs; ln -sfn "$PWD/node_modules" $O/node_modules
  for e in cli score prof worker unit probe trace tower jit tiny extra; do p=node; f=$O/lab/physics/tools/$e.ts; case $e in unit|probe|trace|tower|jit|tiny|extra) f=$O/lab/physics/jolt/$e.ts;; esac; [ $e = worker ] && { p=browser; f=$O/lab/physics/web/worker.ts; }; TAG=$REF P=$p IN=$f npx rolldown -c $O/rolldown.config.mjs -o $O/out/$e.mjs > $O/build.log 2>&1 || { cat $O/build.log; exit 1; }; done
  rm -rf $O/out/jolt; cp -r lab/physics/jolt/dist $O/out/jolt; cp lab/physics/jolt/row.py $O/out/; for H in phys phys2; do $G ssh $H "mkdir -p $R/data $R/out" ; $G push $H $O/out/ $R/; $G push $H lab/physics/data/city.pack $R/data/; $G push $H lab/physics/data/snap $R/data/; done;;
dev) $G ssh $H "$PRE timeout ${T:-110} taskset -c $L \$N $NODEFLAGS cli.mjs $(q "$@")";;
bench) $G ssh phys "$PRE flock -w ${WAIT:-600} /content/physics.lock timeout ${T:-300} taskset -c $L \$N $NODEFLAGS cli.mjs $(q "$@") threads=${THREADS:-${CORES:-16}}";;
sh) $G ssh $H "$PRE $*";;
pull) $G pull $H "$1" "$2";;
*) sed -n 2,8p "$0";;
esac
