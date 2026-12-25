#!/bin/bash
# 在工程副本里装好 drive 接口，跑 test.ts 的断言（art16 上的 node）。run.sh <副本目录>，副本要先跑过 apply.py
set -e; R=$HOME/try; L=$1; C="-F $R/.run/ssh_config"; W=/content/stn/drive; cp $R/assets-src/station/drive/test.ts $L/src/destruction/test/drive.ts; cp $R/src/station/*.ts $R/src/station/plan.json $L/src/station/ 2>/dev/null || true
cd $L && npx rolldown ./src/destruction/test/drive.ts -o drive.mjs --platform node 2>&1 | grep -iE 'error|cannot|unresolved' || true
ssh $C ${ON:-art16} "mkdir -p $W"; rsync -e "ssh $C" -a drive.mjs ${ON:-art16}:$W/; rsync -e "ssh $C" -a $R/public/assets/station/*.json $R/public/assets/city/rail_segment.json ${ON:-art16}:$W/
ssh $C ${ON:-art16} "cd $W; N=\$(command -v node || ls /content/destr/node /content/*/node 2>/dev/null | head -1); timeout ${T:-300} \$N drive.mjs $W"
