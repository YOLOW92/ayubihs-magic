#!/bin/bash
# eyecrop.sh <出图名_镜头> <宽x高+左+上> [倍数]：把云上那张原图裁一块放大取回来看
set -euo pipefail
CFG=~/try/.run/ssh_config; ssh -F "$CFG" bench "cd /content/gal/sel/out; convert '${1:?}.png' -crop '${2:?}' +repage -resize '${3:-300}%' -quality 92 crop.jpg"; rsync -e "ssh -F $CFG" -a bench:/content/gal/sel/out/crop.jpg ~/try/.run/gal/head/selunae/crop.jpg
