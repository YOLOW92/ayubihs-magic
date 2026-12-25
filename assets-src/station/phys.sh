#!/bin/bash
# 车站资产过一遍物理核心的自检（无画面，在 art16 上用 node 跑）：摆上能站住、自己不掉件、炸一下不出错、倒回去一件不缺。phys.sh [资产名开头]，默认 st_
set -e; cd "$HOME/try"; mkdir -p .run/destr; npx rolldown ./src/destruction/test/assets.ts -o .run/destr/st-assets.mjs --platform node 2>&1 | grep -iE 'error|cannot|unresolved' || true
C=.run/ssh_config; W=/content/stn/phys; ssh -F $C art16 "mkdir -p $W/city"; rsync -e "ssh -F $C" -a --delete --include='*.json' --exclude='*' public/assets/station/ art16:$W/city/; rsync -e "ssh -F $C" -a .run/destr/st-assets.mjs art16:$W/; ssh -F $C art16 "cd $W && rm -f city/patch.json && timeout ${T:-160} /content/destr/node st-assets.mjs ${1:-st_}"
