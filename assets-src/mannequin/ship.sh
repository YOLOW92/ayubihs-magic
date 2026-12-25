#!/bin/bash
# 打包并取回成品：ship.sh [--grey]。检查不过不取
cd "$HOME/try"; TAIL=${TAIL:-60} assets-src/mannequin/run.sh py pack.py "$@" || exit 1
mkdir -p public/assets/mannequin; rsync -e "ssh -F .run/ssh_config" -a --include 'p_*.json' --include 'dummies.*' --include weave.webp --include nil.glb --exclude '*' art16:/content/mqb/pub/ public/assets/mannequin/; python3 assets-src/mannequin/fit.py; ls -la public/assets/mannequin | head -20; du -sh public/assets/mannequin
