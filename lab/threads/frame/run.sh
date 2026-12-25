#!/bin/bash
# lab/threads/frame/run.sh <标签> '<spec.json 内容>' 名字=源码副本…   HOST=sim（默认）或 HOST=bench（测试显卡，排队独占；12-25 17:12 起停用）
#   例：run.sh fr1 '{"modes":["hash"],"variants":[{"name":"现在","dist":"a"},{"name":"线程","dist":"b","q":"threads=1,2,1"}]}' a=.run/w/mc-fr0 b=.run/w/mc-frame
#   NB=1 不重新打包。结果取回 .run/out/<标签>/run.json，用 show.py 看
set -o pipefail; cd "$HOME/try" || exit 1; L=${1:?标签}; J=${2:?spec}; shift 2; HB=${HOST:-sim}; O=.run/out/$L; X="ssh -F .run/ssh_config"; R=/content/run/$L; mkdir -p "$O"
for a in "$@"; do n=${a%%=*}; d=${a#*=}; [ -n "$NB" ] || (cd "$d" && NOPUBLIC=1 OUT=$HOME/try/.run/dist/$L/$n nice npx vite build --minify false --logLevel error) || exit 2; [ -d "$d/.pub" ] && rsync -a "$d/.pub/" ".run/dist/$L/$n/"; done
python3 -c "import json,sys; d=json.loads(sys.argv[1]); d={**({'soft':True,'size':[480,270]} if sys.argv[2]!='bench' else {}),**d}; print(json.dumps(d))" "$J" "$HB" > "$O/spec.json" || exit 2
try() { local i; for i in $(seq 60); do "$@" 2>/dev/null && return 0; sleep $((2 + RANDOM % 4)); done; echo 云机器连不上; return 1; } # 一条连接最多十个会话，挤不进就稍等再试
try $X $HB "mkdir -p $R /content/public" && try rsync -e "$X" -a public/ $HB:/content/public/ && try rsync -e "$X" -a --delete .run/dist/$L/ $HB:$R/dist/ && try rsync -e "$X" -a lab/threads/frame/run.py lab/threads/frame/replay.js tools/perf.py "$O/spec.json" $HB:$R/ || exit 4
try $X $HB "cd $R && rm -rf done out && { setsid nohup bash -c '[ -f /content/bin/env.sh ] && . /content/bin/env.sh; timeout ${T:-3000} python3 run.py dist out spec.json; echo \$? > done' > log 2>&1 < /dev/null & }; echo 开始"
until r=$($X $HB "cat $R/done" 2>/dev/null) && [ -n "$r" ]; do sleep $([ "$HB" = bench ] && echo 45 || echo 6); done; try $X $HB "tail -60 $R/log"; try rsync -e "$X" -a $HB:$R/out/ "$O/"; exit $r
