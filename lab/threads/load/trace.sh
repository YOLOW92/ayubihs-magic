#!/bin/bash
# lab/threads/load/trace.sh <标签> '名=打包目录 名=…' [网址参数]：在测试显卡 上看载入时每个线程忙什么，结果 .run/out/<标签>/sum.json。HOST=sim 软件显卡
set -o pipefail; cd "$HOME/try" || exit 1; L=${1:?标签}; D=${2:?打包目录}; H=${HOST:-bench}; X="ssh -F .run/ssh_config"; R=/content/run/$L; mkdir -p ".run/out/$L"
$X $H "mkdir -p $R /content/public" && rsync -e "$X" -a public/ $H:/content/public/ && rsync -e "$X" -a lab/threads/load/trace.py $H:$R/ || exit 4; N=; for p in $D; do rsync -e "$X" -a --delete --exclude '*.map' "${p#*=}/" "$H:$R/${p%%=*}/" || exit 4; N=$N,${p%%=*}; done
$X $H "cd $R && rm -rf done out && { setsid nohup bash -c '[ -f /content/bin/env.sh ] && . /content/bin/env.sh; $([ $H = bench ] || echo SOFT=${SOFT:-swiftshader}) timeout ${T:-14000} python3 trace.py ${N#,} out \"$3\"; echo \$? > done' > log 2>&1 < /dev/null & }; echo 开始"
n=0; until r=$($X $H "cat $R/done" 2>/dev/null) && [ -n "$r" ]; do sleep 6; n=$((n + 1)); [ $n -gt 2000 ] && { echo 没有回音; exit 5; }; done; $X $H "tail -${TAIL:-400} $R/log"; rsync -e "$X" -a --exclude trace.json $H:$R/out/ ".run/out/$L/"; exit $r
