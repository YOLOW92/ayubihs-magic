#!/bin/bash
# 真替身、真摆放、真路口上放九个法术（node 里跑现有物理核心）：assets-src/mannequin/phys/real.sh [法术,法术；写 none 只看静止和叫醒]   N=150 摆多少个  HOST=art16
cd "$(dirname "$0")/../../.."; H=${HOST:-art16}; W=.run/mannequin/real; mkdir -p $W/data/city; npx rolldown assets-src/mannequin/phys/real.ts -o $W/real.mjs --platform node 2>&1 | grep -iE 'error|cannot|unresolved'
P=public/assets/mannequin; rm -f $W/data/p_*.json; cp $P/p_*.json $P/dummies.json $P/place.json src/city/layout.json public/assets/skyline/height.bin $W/data/; cp public/assets/city/*.json $W/data/city/
X="ssh -F .run/ssh_config"; tools/gpu.sh ssh $H 'mkdir -p /content/mq'; rsync -e "$X" -a --delete $W/data $W/real.mjs $H:/content/mq/
$X $H 'ls /content/mq/node' >/dev/null 2>&1 || { $X sim 'gzip -1 -c /content/destr/node' | $X $H 'gzip -d > /content/mq/node; chmod +x /content/mq/node'; }
$X $H "cd /content/mq && N=${N:-70} timeout ${LIMIT:-400} ./node real.mjs $*"
