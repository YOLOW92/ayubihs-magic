#!/bin/bash
# 真按键走一遍加退路：HOST=phys2 lab/threads/draw/check.sh .run/w/mc-draw
cd "$HOME/try" || exit 1; D=${1:?源码副本}; HB=${HOST:-phys2}; X="ssh -F .run/ssh_config"; R=/content/run/mc-draw-check; PUB=/content/public; [ "$HB" = phys2 ] && PUB=/content/run/mc-public
$X $HB "mkdir -p $R $PUB" && rsync -e "$X" -a public/ $HB:$PUB/ && rsync -e "$X" -a --delete "$D/dist/" $HB:$R/dist/ && rsync -e "$X" -a lab/threads/draw/bench.py lab/threads/draw/check.py tools/perf.py $HB:$R/ && $X $HB "cd $R && echo '{\"soft\":true,\"size\":[480,270],\"public\":\"$PUB\"}' > spec.json && ONLY=$ONLY timeout ${T:-900} python3 check.py dist"
