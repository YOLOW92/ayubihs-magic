#!/bin/bash
# 看导出结果：export_view.sh <姿势> <0 全身 1 上身 2 脚>…（成对给多组） → .run/galexp-k3w/out/view_*.jpg
set -euo pipefail
R=~/try; C=$R/.run/ssh_config; H="${HOST:-fxb}"; rsync -e "ssh -F $C" -a "$R/assets-src/character/gal/export_view.py" "$R/assets-src/character/gal/export_check.py" "$H:/content/galexp/src/gal/"
q=""; while [ $# -gt 1 ]; do q="$q python3 export_view.py $1 $2 &"; shift 2; done
ssh -F "$C" "$H" ". /content/bin/env.sh; cd /content/galexp/src/gal; $q wait"; rsync -e "ssh -F $C" -a --include='view_*' --exclude='*' "$H:/content/galexp/out/" "$R/.run/galexp-k3w/out/"
