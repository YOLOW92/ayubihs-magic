#!/bin/bash
# shot.sh <出图名> [ren.py 选项]：在有显卡的机器上后台渲，等 50 秒，取回 .run/gal/head/<出图名>.jpg；没渲完再敲 shot.sh - <出图名>
set -euo pipefail
cd ~/try/assets-src/character/gal/head/selunae; n="${1:?没给名字}"; CFG=~/try/.run/ssh_config; H="${HOST:-bench}"; O=/content/gal/sel/out
if [ "$n" != - ]; then
  rsync -e "ssh -F $CFG" -a ./*.py ../../gpu.py "$H:/content/gal/sel/src/"
  ssh -F "$CFG" "$H" "rm -f $O/$n.jpg $O/$n.done; . /content/bin/env.sh; cd /content/gal/sel/src; (nohup sh -c 'timeout 500 blender -b --factory-startup -noaudio -t 8 --python-exit-code 1 --python ren.py -- $* > $O/$n.log 2>&1; echo \$? > $O/$n.done' >/dev/null 2>&1 &)"
else n="${2:?没给名字}"; fi
ssh -F "$CFG" "$H" "for i in \$(seq 1 25); do [ -f $O/$n.done ] && break; sleep 2; done; grep -E 'Error|line ' $O/$n.log | head -8; [ -f $O/$n.done ]" || { echo "还在渲：shot.sh - $n"; exit 0; }
rsync -e "ssh -F $CFG" -a "$H:$O/$n.jpg" ~/try/.run/gal/head/ && echo "~/try/.run/gal/head/$n.jpg"
