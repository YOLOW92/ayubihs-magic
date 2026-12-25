#!/bin/bash
# 远端跑本方案，自己的目录 /content/tune/lab，不碰别人的。
#   tune/run.sh push                      传程序、数据、wasm 到 phys、phys2
#   tune/run.sh run <cli 参数…>            phys2 上直接跑（调试，不报数）
#   CORES=8 tune/run.sh bench <cli 参数…>  phys 上排队独占跑（flock /content/physics.lock + taskset）
#   tune/run.sh ab <名> <ab.mjs 参数…>      phys 上排队、限 8 核、放后台，几个变体轮流跑；abget <名> 等结果
#   tune/run.sh sh '<命令>'                在那个目录里跑命令，$N 是 node，C 是核数对应的 taskset
#   tune/run.sh pull <文件> <本机目录>
cd "$(dirname "$0")/../../.."; c=$1; shift; H=${PH:-phys2}; R=/content/tune/lab; G=tools/gpu.sh; PRE="cd $R; export PHYSLAB=$R N=/content/destr/node; ulimit -c 0;"
q() { printf '%q ' "$@"; }
case $c in
push) for H in ${HOSTS:-phys phys2}; do $G ssh $H "mkdir -p $R/data $R/out $R/pkg; ln -sfn /content/physlab/data/city.pack $R/data/city.pack; ln -sfn /content/physlab/data/snap $R/data/snap"; $G push $H .run/tune/out/ $R/; $G push $H .run/tune/pkg/ $R/pkg/; done;;
run) $G ssh $H "$PRE timeout ${T:-110} \$N $NODEFLAGS cli.mjs $(q "$@")";;
bench) case ${CORES:-8} in 2) L=14,15;; 4) L=12-15;; 8) L=8-15;; *) L=0-15;; esac; $G ssh phys "$PRE flock -w ${WAIT:-900} /content/physics.lock timeout ${T:-300} taskset -c $L \$N $NODEFLAGS cli.mjs $(q "$@") threads=${CORES:-8}";;
ab) n=$1; shift; $G ssh phys "$PRE mkdir -p out/ab; (setsid nohup flock /content/physics.lock timeout ${T:-900} taskset -c 8-15 \$N $NODEFLAGS ab.mjs json=out/ab/$n.json $(q "$@") > out/ab/$n.txt.tmp 2>&1 < /dev/null; mv out/ab/$n.txt.tmp out/ab/$n.txt) > /dev/null 2>&1 &";;
abget) for i in $(seq ${T:-50}); do $G ssh phys "cat $R/out/ab/$1.txt 2>/dev/null" > .run/tune/ab-$1.txt && [ -s .run/tune/ab-$1.txt ] && { cat .run/tune/ab-$1.txt; exit; }; sleep 5; done; echo 还没跑完; $G ssh phys "cat $R/out/ab/$1.txt.tmp";;
sh) $G ssh $H "$PRE $*";;
pull) $G pull $H $R/$1 $2;;
*) sed -n 2,6p "$0"; exit 1;;
esac
