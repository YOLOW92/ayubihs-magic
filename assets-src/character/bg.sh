#!/bin/bash
# bg.sh <日志名> <脚本.py> [参数]：在 16 核机器后台跑，日志 /content/char/work/<名>.log；bg.sh wait <名> 等它结束
cd "$HOME/try"; S="ssh -F .run/ssh_config sim"
if [ "$1" = wait ]; then for i in $(seq ${N:-55}); do $S "test -f /content/char/work/$2.done" && break; sleep 10; done; $S "tail -${TAIL:-15} /content/char/work/$2.log; cat /content/char/work/$2.done"; exit; fi
rsync -e "ssh -F .run/ssh_config" -a --exclude cache assets-src/character/ sim:/content/try/assets-src/character/ || exit 4
l=$1; shift; $S "mkdir -p /content/char/work; rm -f /content/char/work/$l.done; . /content/bin/env.sh; cd /content/try/assets-src/character; nohup sh -c 'NUMBA_NUM_THREADS=${THREADS:-10} nice -n 5 python3 -u $* > /content/char/work/$l.log 2>&1; echo done \$? > /content/char/work/$l.done' >/dev/null 2>&1 &"
