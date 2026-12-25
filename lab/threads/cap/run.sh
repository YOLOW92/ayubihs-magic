#!/bin/bash
# 能力实测：lab/threads/cap/run.sh [sim|bench]。bench 要排队。结果存 lab/threads/results/cap-<机器>.json
cd "$HOME/try" || exit 1; H=${1:-sim}; X="ssh -F .run/ssh_config"; R=/content/run/mc-cap; mkdir -p lab/threads/results; S=; [ "$H" = bench ] || S=soft
$X $H "mkdir -p $R" && rsync -e "$X" -a lab/threads/cap/ $H:$R/ && $X $H "cd $R && rm -f done && { setsid nohup bash -c '. /content/bin/env.sh; timeout 6000 python3 cap.py . o.json $S; echo \$? > done' > log 2>&1 < /dev/null & }"
until r=$($X $H "cat $R/done" 2>/dev/null) && [ -n "$r" ]; do sleep 6; done; $X $H "tail -5 $R/log"; rsync -e "$X" -a $H:$R/o.json lab/threads/results/cap-$H.json; exit $r
