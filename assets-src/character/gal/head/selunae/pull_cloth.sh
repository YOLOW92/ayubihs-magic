#!/bin/bash
# pull_cloth.sh：衣服最新一版 经本机中转到算和渲的机器
set -euo pipefail
CFG=~/try/.run/ssh_config; R=~/try/.run/gal/head/selunae/cloth; mkdir -p "$R"
rsync -e "ssh -F $CFG" -a --exclude='*.pkl' sim:/content/gal/work_top/ "${R:?}/"; sed 's#/content/gal/work_top/#/content/gal/sel/cloth/#g' "$R/ref_top.json" > "$R/top.json"
for h in ${TO:-bench fxb}; do ssh -F "$CFG" "$h" "mkdir -p /content/gal/sel/cloth"; rsync -e "ssh -F $CFG" -a "${R:?}/" "$h:/content/gal/sel/cloth/"; done; ls -la "$R" | grep -E 'shirt.npz|strap.npz|body.npz'
