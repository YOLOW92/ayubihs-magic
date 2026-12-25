#!/bin/bash
# 在 sim 的无头 Chrome 里验一次：Worker 里再开线程、有没有那两个头都能跑、结果和 node 一样。不当成绩。
#   web.sh 'cmd=snap&engine=rapier-src&scene=clump&reps=1&threads=4' [plain]
cd "$(dirname "$0")/../../.."; ref=$(cat lab/physics/REF); [ -d .run/rp/src ] || { echo 先跑 lab.sh js; exit 1; }; TAG=$ref P=browser IN=lab/physics/web/worker.ts npx rolldown -c lab/physics/rapier-src/rolldown.config.mjs -o .run/rp/worker.mjs > .run/rp/build.log 2>&1 || { cat .run/rp/build.log; exit 1; }
G=tools/gpu.sh; R=/content/rp/web; $G ssh sim "mkdir -p $R; ln -sfn ../data $R/data"; for f in lab/physics/web/index.html lab/physics/web/serve.py .run/rp/worker.mjs; do $G push sim $f $R/; done
# 借 ../web/run.sh 第 5 行起那段：起小服务器、开 Chrome、取 window.result
{ echo 'cd "$HOME/try"; R=/content/rp/web; G=tools/gpu.sh'; sed -n "5,\$p" lab/physics/web/run.sh | sed "s/ssh phys2/ssh sim/"; } > .run/rp/webrun.sh; T=${T:-100} bash .run/rp/webrun.sh "$@"
