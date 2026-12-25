#!/bin/bash
# 三种画法比一场：HOST=bench lab/threads/draw/bench.sh <标签> .run/w/mc-draw '{"reps":3,"lat":30}'   HOST=bench 是测试显卡（排队独占），sim、phys2 是软件显卡（只看能不能跑和主线程数）
set -o pipefail; cd "$HOME/try" || exit 1; L=${1:?标签}; D=${2:?源码副本}; J=${3:-'{}'}; HB=${HOST:-phys2}; O=.run/out/$L; X="ssh -F .run/ssh_config"; R=/content/run/$L; mkdir -p "$O"; PUB=/content/public; [ "$HB" = phys2 ] && PUB=/content/run/mc-public
[ -n "$NB" ] || { (cd "$D" && NOPUBLIC=1 OUT=$PWD/dist nice npx vite build --minify false --logLevel error) && [ ! -d "$D/.pub" ] || rsync -a "$D/.pub/" "$D/dist/"; } || exit 2
python3 -c "import json,sys; d={**({} if sys.argv[2]=='bench' else {'soft':True,'size':[480,270]}),'public':sys.argv[3],**json.loads(sys.argv[1])}; print(json.dumps(d))" "$J" "$HB" "$PUB" > "$O/spec.json" || exit 2
try() { local i; for i in $(seq 90); do "$@" 2>>.run/ssh.err && return 0; sleep $((2 + RANDOM % 4)); done; echo "云机器连不上：$(tail -n 1 .run/ssh.err)"; return 1; } # 一条连接最多十个会话，挤不进去就等等再试
try $X $HB "mkdir -p $R $PUB" && try rsync -e "$X" -a public/ $HB:$PUB/ && try rsync -e "$X" -a --delete "$D/dist/" $HB:$R/dist/ && try rsync -e "$X" -a lab/threads/draw/bench.py tools/perf.py "$O/spec.json" $HB:$R/ || exit 4
try $X $HB "cd $R && rm -rf done out && { setsid nohup bash -c '[ -f /content/bin/env.sh ] && . /content/bin/env.sh; timeout ${T:-3000} python3 bench.py dist out spec.json; echo \$? > done' > log 2>&1 < /dev/null & }; echo 开始"
until r=$($X $HB "cat $R/done" 2>/dev/null) && [ -n "$r" ]; do sleep 8; done; try $X $HB "tail -80 $R/log"; try rsync -e "$X" -a $HB:$R/out/ "$O/"; exit $r
