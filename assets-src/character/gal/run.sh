#!/bin/bash
# 把 assets-src/character 传上去，用普通 python 跑 gal/ 里的脚本：run.sh <脚本.py> [参数]
# 环境变量：HOST=哪台（ssh_config 里的名字） THREADS=8  T=55（秒，超时）  TAIL=40；长活用 BG=日志名（后台跑，日志 /content/gal/<名>.log，结束写 <名>.done）
cd "$HOME/try"; H=${HOST:-fxb}; S="ssh -F .run/ssh_config $H"; $S "mkdir -p /content/try/assets-src/character"; rsync -e "ssh -F .run/ssh_config" -a --exclude cache --exclude __pycache__ assets-src/character/ $H:/content/try/assets-src/character/ || exit 4
s=$1; shift; E=". /content/bin/env.sh; mkdir -p /content/gal/work /content/gal/out; cd /content/try/assets-src/character/gal; export NUMBA_NUM_THREADS=${THREADS:-8}"
if [ -n "$BG" ]; then $S "$E; rm -f /content/gal/$BG.done; nohup sh -c 'nice -n 10 python3 -u $s $* > /content/gal/$BG.log 2>&1; echo done \$? > /content/gal/$BG.done' >/dev/null 2>&1 &"; exit; fi
$S "$E; timeout ${T:-55} nice -n 10 python3 -u $s $*" 2>&1 | tail -${TAIL:-40}; exit ${PIPESTATUS[0]}
