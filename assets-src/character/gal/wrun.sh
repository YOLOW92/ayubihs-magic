#!/bin/bash
# 衣服脚本后台跑，最多等 T 秒看一眼：wrun.sh <脚本.py> [参数]。环境变量 HSM（网格粗细倍数）KEEPW（用缓存的件）THREADS HOST T N（日志名）
set -euo pipefail
SRC=~/try/assets-src/character/; CFG=~/try/.run/ssh_config; H="${HOST:-sim}"; DST=/content/try/assets-src/character/
s="${1:?没给脚本}"; shift; N="${N:-$(basename "$s" .py)}"
ssh -F "$CFG" "$H" "mkdir -p ${DST:?}"; rsync -e "ssh -F $CFG" -a --exclude cache --exclude __pycache__ "${SRC:?}" "$H:${DST:?}"
ssh -F "$CFG" "$H" "bash -s" <<X
. /content/bin/env.sh; mkdir -p /content/gal/log /content/gal/work; cd ${DST}gal; export NUMBA_NUM_THREADS=${THREADS:-8} OMP_NUM_THREADS=4 OPENBLAS_NUM_THREADS=4 HSM=${HSM:-1} GLOOK=${GLOOK:-stand} KEEPW="${KEEPW:-}" GALW="${GALW:-/content/gal/work/}"
rm -f "/content/gal/log/$N.done"; (nohup sh -c 'nice -n 10 python3 -u $s $* > /content/gal/log/$N.log 2>&1; echo \$? > /content/gal/log/$N.done' >/dev/null 2>&1 &)
for i in \$(seq 1 $((${T:-54}/2))); do sleep 2; [ -f /content/gal/log/$N.done ] && break; done; tail -${TAIL:-30} /content/gal/log/$N.log; [ -f /content/gal/log/$N.done ] && echo "exit \$(cat /content/gal/log/$N.done)" || echo 还在跑
X
