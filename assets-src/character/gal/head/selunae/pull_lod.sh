#!/bin/bash
# pull_lod.sh：取最新导出的游戏模型 经本机中转到渲图的机器
set -euo pipefail
CFG=~/try/.run/ssh_config; R=~/try/.run/gal/head/selunae/lod; mkdir -p "$R"; ssh -F "$CFG" bench "mkdir -p /content/gal/sel/lod"
rsync -e "ssh -F $CFG" -a --include='gal*' --exclude='*' fxb:/content/galexp/out/ "${R:?}/"; rsync -e "ssh -F $CFG" -a "${R:?}/" bench:/content/gal/sel/lod/; ls -la "$R"
