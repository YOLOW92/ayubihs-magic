#!/bin/bash
# shot.sh <场景.json 或 suit> <输出名> [render.py 的选项]：云上 Cycles 渲一张，取回 .run/gal/<输出名>.jpg
# HOST=哪台 THREADS=8 T=55（秒）。先用 run.sh 把网格算好
cd "$HOME/try"; H=${HOST:-fxb}; S="ssh -F .run/ssh_config $H"; rsync -e "ssh -F .run/ssh_config" -a --exclude cache --exclude __pycache__ assets-src/character/ $H:/content/try/assets-src/character/ || exit 4
s=$1; n=$2; shift 2; case $s in *.json) ;; *) s=$s.json;; esac; mkdir -p .run/gal; $S "rm -f /content/gal/out/$n.jpg"
$S ". /content/bin/env.sh; cd /content/try/assets-src/character/gal; timeout ${T:-55} nice -n 10 blender -b --factory-startup -noaudio -t ${THREADS:-8} --python-exit-code 1 --python render.py -- $s $n $*" 2>&1 | grep -E 'Error|error|Trace|line |not found' ; rsync -e "ssh -F .run/ssh_config" -a $H:/content/gal/out/$n.jpg .run/gal/ && echo "$HOME/try/.run/gal/$n.jpg"
