#!/bin/bash
# 真动作全套 → 骨头矩阵（跑的是现在的 src/ 和 public/assets/character/）：export_anim.sh [每几帧存一次]，产物在算的机器 /content/galexp/anim/
set -euo pipefail
R=~/try; C=$R/.run/ssh_config; H="${HOST:-fxb}"; D=/content/galexp/anim; W=$R/.run/galexp-k3w
cd "$R"; node tools/bundle.mjs assets-src/character/gal/export_anim.ts .run/galexp-k3w/export_anim.mjs >/dev/null
ssh -F "$C" "$H" "mkdir -p $D/public/assets"; rsync -e "ssh -F $C" -a "$R/public/assets/character" "$H:$D/public/assets/"; rsync -e "ssh -F $C" -a "$W/export_anim.mjs" "$H:$D/"
ssh -F "$C" "$H" "cd $D && GAL=1 timeout 100 nice -n 10 /content/char/node/bin/node export_anim.mjs dump ${1:-4}" 2>&1 | grep -v 载入线程 | tail -5
