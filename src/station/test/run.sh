#!/bin/bash
# 站房物理核对，在 sim 上用 node 跑，约半分钟：src/station/test/run.sh [脚本名，默认 hall]
set -e; cd "$(dirname "$0")/../../.."; n=${1:-hall}; mkdir -p .run/st-node; npx rolldown ./src/station/test/$n.ts -o .run/st-node/$n.mjs --platform node 2>&1 | grep -iE 'error|cannot|unresolved' || true
tools/gpu.sh ssh sim 'mkdir -p /content/stn/node/station'; rsync -e "ssh -F .run/ssh_config" -a .run/st-node/$n.mjs src/station/plan.json sim:/content/stn/node/; rsync -e "ssh -F .run/ssh_config" -a --include='*.json' --exclude='*' public/assets/station/ sim:/content/stn/node/station/
tools/gpu.sh ssh sim "cd /content/stn/node && timeout ${T:-300} nice -n 5 /content/destr/node $n.mjs"
