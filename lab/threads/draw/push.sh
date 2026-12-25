#!/bin/bash
# 把打包和 spec 放进测试显卡 上已经在排队的目录：push.sh <q1|q2> .run/w/mc-draw '<spec>'。排队的是 slot.py，轮到了读最新的这一份
set -e; cd "$HOME/try"; Q=/content/run/mc-draw-$1; D=$2; X="ssh -F .run/ssh_config"; try() { for _ in $(seq 60); do "$@" 2>>.run/ssh.err && return 0; sleep $((2 + RANDOM % 4)); done; return 1; }
echo "$3" | python3 -m json.tool --no-ensure-ascii > /dev/null; mkdir -p ".run/out/mc-draw-$1"; echo "$3" > ".run/out/mc-draw-$1/spec.json"; try $X bench "rm -f $Q/ready"
try rsync -e "$X" -a --delete "$D/dist/" bench:$Q/dist/; try rsync -e "$X" -a lab/threads/draw/bench.py tools/perf.py ".run/out/mc-draw-$1/spec.json" bench:$Q/; try $X bench "touch $Q/ready; ls $Q; cat $Q/log"
