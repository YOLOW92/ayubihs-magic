#!/bin/bash
# wshot.sh <场景名> <输出名> [wear_render.py 的选项]：云上后台渲，最多等 50 秒，取回 .run/gal/<输出名>.jpg；没渲完就再敲 wshot.sh - <输出名> 去取
# 先跑 outfit_x.py；--pose rest|stand 选姿势
set -euo pipefail
SRC=~/try/assets-src/character/gal/; CFG=~/try/.run/ssh_config; H="${HOST:-sim}"; DST=/content/try/assets-src/character/gal/; OUT=~/try/.run/gal
s="${1:?没给场景}"; n="${2:?没给输出名}"; shift 2; s="${s%.json}.json"; mkdir -p "$OUT"; O=/content/gal/out
if [ "$s" != "-.json" ]; then
  rsync -e "ssh -F $CFG" -a "${SRC:?}wear_render.py" "${SRC:?}gpu.py" "$H:${DST:?}"
  ssh -F "$CFG" "$H" "rm -f '$O/$n.jpg' '$O/$n.done'; . /content/bin/env.sh; cd $DST; export GALW='${GALW:-/content/gal/work/}'; (nohup sh -c 'nice -n 10 blender -b --factory-startup -noaudio -t ${THREADS:-8} --python-exit-code 1 --python wear_render.py -- $s $n $* > $O/$n.log 2>&1; echo \$? > $O/$n.done' >/dev/null 2>&1 &)"
fi
ssh -F "$CFG" "$H" "for i in \$(seq 1 25); do [ -f $O/$n.done ] && break; sleep 2; done; grep -E 'Error|Trace|not found|Cannot' $O/$n.log | head -5; [ -f $O/$n.done ]" || { echo "还在渲：wshot.sh - $n"; exit 0; }
rsync -e "ssh -F $CFG" -a "$H:$O/$n.jpg" "$OUT/" && echo "$OUT/$n.jpg"
