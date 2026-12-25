#!/bin/bash
# 真鼠标真键盘玩一遍（play.py）：assets-src/mannequin/play.sh <标签> <构建好的目录> [网址参数]
#   默认上测试显卡 排队（和 runner.py 同一条队，占一个槽）。排队期间改了构建，重新 rsync 到云上 /content/run/<标签>/dist 就行，轮到了才读
#   HOST=phys2 走软件渲染，只看流程。ONLY=15 只放一号和五号法术
# 每次出到 .run/out/<标签>/<时刻>/，不删旧的
cd "$(dirname "$0")/../.." || exit 1; L=${1:?要一个标签}; D=${2:?要构建好的目录}; Q=${3:-dummies=1}; H=${HOST:-$(cat .run/bench_host 2>/dev/null || echo bench)}; X="ssh -F .run/ssh_config"; W=/content/run/$L; N=$(date +%H%M%S); O=.run/out/$L/$N; mkdir -p "$O"
try() { local i; for i in $(seq 60); do "$@" 2>>.run/ssh.err && return 0; sleep $((2 + RANDOM % 4)); done; echo '云机器连不上'; return 1; }
if [ -n "$HOST" ]; then P=/content/mqpub; C=$($X "$H" 'ls -d /usr/bin/google-chrome /content/stn/g/chrome/chrome /root/.cache/ms-playwright/chromium-*/chrome-linux64/chrome 2>/dev/null | head -1'); RUN="env SOFT=1 PUB=$P CHROME=$C nice -n 5 taskset -c 8-15"; else P=/content/public; RUN="bash turn.sh"; fi
python3 -c "import json;json.dump(json.load(open('src/city/layout.json'))['views'],open('.run/mq/views.json','w'))"; try $X "$H" "mkdir -p $W $P" && try rsync -e "$X" -a public/ "$H:$P/" && try rsync -e "$X" -a "$D/" "$H:$W/dist/" && try rsync -e "$X" -a assets-src/mannequin/play.py assets-src/mannequin/turn.sh .run/mq/views.json "$H:$W/" || exit 4
try $X "$H" "cd $W && { setsid nohup bash -c '[ -f /content/bin/env.sh ] && . /content/bin/env.sh; ONLY=$ONLY NOPLAY=$NOPLAY NOSTILL=$NOSTILL $RUN timeout ${LIMIT:-900} python3 play.py dist out-$N \"$Q\"; echo \$? > out-$N.done' > out-$N.log 2>&1 < /dev/null & }" || exit 4
until r=$($X "$H" "cat $W/out-$N.done" 2>/dev/null) && [ -n "$r" ]; do sleep 6; done
try $X "$H" "cat $W/out-$N.log" | tee "$O/log.txt"; try rsync -e "$X" -a "$H:$W/out-$N/" "$O/"; echo "图在 $PWD/$O/"; exit "$r"
