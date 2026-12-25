#!/bin/bash
# lab/threads/pool/run.sh test [线程数]                 对不对：在 sim 的 node 里跑
#   lab/threads/pool/run.sh bench <标签> '<参数> <参数>…'   跑分：HOST=sim（默认）或 HOST=bench（测试显卡，排队）。CORES=0-1 限在两个核里。结果在 results/pool-<标签>.json
#   参数是网址那种写法：m=lat|scale|frame|guard，t=线程数（逗号隔开），rounds=几轮，quiet=别人占的核少于几个才开跑
set -o pipefail; cd "$HOME/try" || exit 1; H=${HOST:-sim}; X="ssh -F .run/ssh_config"; R=/content/run/mc-pool; O=.run/mc-pool; try() { local i; for i in $(seq 60); do "$@" 2>>.run/ssh.err && return 0; sleep $((3 + RANDOM % 4)); done; echo "连不上：$(tail -1 .run/ssh.err)"; return 1; } # 测试显卡 那条连接最多十个会话，挤不进去就稍等
node lab/threads/pool/build.mjs $O || exit 2; try $X $H "mkdir -p $R" && try rsync -e "$X" -a $O/ $H:$R/ || exit 4
if [ "$1" = test ]; then $X $H "cd $R; PATH=/tools/node/bin:/content/mq:\$PATH; nice timeout 170 node --expose-gc test.mjs ${2:-4}"; exit; fi
L=${2:?标签}; S=; [ "$H" = bench ] || S=soft; try $X $H "cd $R && rm -f $L.done && { setsid nohup bash -c '. /content/bin/env.sh 2>/dev/null; CORES=$CORES timeout ${T:-30000} python3 bench.py . $L.json \"$3\" $S; echo \$? > $L.done' > $L.log 2>&1 < /dev/null & }"
N=5; [ "$H" = bench ] && N=30; for _ in $(seq 1400); do r=$($X $H "cat $R/$L.done" 2>/dev/null) && [ -n "$r" ] && break; sleep $N; done; try $X $H "tail -5 $R/$L.log"; try rsync -e "$X" -a $H:$R/$L.json lab/threads/results/pool-$L.json; exit ${r:-9}
