#!/bin/bash
# 楼层破坏的物理自查（node，云上跑，不要浏览器）：A=zakkyo_a assets-src/ruin/test.sh。先跑过 try.sh 生成接好口子的副本（V= 要一样）
cd "$(dirname "$0")/../.." || exit 1; W=.run/w/ruin${V:-}; H=${H:-fxb}; X="ssh -F .run/ssh_config"; A=${A:-zakkyo_a}
cp src/destruction/ruin/test.ts $W/src/destruction/ruin/test.ts; (cd $W && npx rolldown src/destruction/ruin/test.ts -o ruin-test.mjs --platform node 2>&1 | grep -iE 'error|unresolved')
$X $H "mkdir -p /content/ruint" 2>/dev/null; rsync -e "$X" -a $W/ruin-test.mjs public/assets/city/$A.json $H:/content/ruint/; $X $H ". /content/bin/env.sh; cd /content/ruint && A=$A $ENVS nice -n 3 timeout ${T:-170} \$(command -v node || ls /content/destr/node /content/d2sw/node /root/.cache/ms-playwright/*/node /usr/lib/python3*/site-packages/playwright/driver/node /usr/local/lib/python3*/dist-packages/playwright/driver/node 2>/dev/null | head -1) ruin-test.mjs $*"
