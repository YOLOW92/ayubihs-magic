#!/bin/bash
# 无界面测试物理核心：test/run.sh <脚本名> [参数]，在 sim 机器上用 node 跑
set -e; cd "$(dirname "$0")/../../.."; n=$1; shift
npx rolldown ./src/destruction/test/$n.ts -o .run/destr/$n.mjs --platform node 2>&1 | grep -iE 'error|cannot|unresolved' || true
tools/gpu.sh push ${ON:-sim} .run/destr/$n.mjs /content/destr/$n.mjs; [ "${ON:-sim}" = bench ] && N=/tools/node/bin/node || N=/content/destr/node
[ -n "$A" ] && tools/gpu.sh push ${ON:-sim} public/assets/city/$A.json /content/destr/$A.json
tools/gpu.sh ssh ${ON:-sim} "cd /content/destr && A=$A timeout ${T:-120} $N $n.mjs $*"
