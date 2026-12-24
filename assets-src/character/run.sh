#!/bin/bash
# 把脚本传到 16 核机器上用普通 python 跑：run.sh <脚本.py> [参数]
cd "$HOME/try"; rsync -e "ssh -F .run/ssh_config" -a --exclude cache assets-src/character/ sim:/content/try/assets-src/character/ || exit 4
s=$1; shift; ssh -F .run/ssh_config sim ". /content/bin/env.sh; cd /content/try/assets-src/character; NUMBA_NUM_THREADS=${THREADS:-10} timeout ${T:-170} nice -n ${NICE:-5} python3 -u $s $*" 2>&1 | tail -${TAIL:-40}; exit ${PIPESTATUS[0]}
