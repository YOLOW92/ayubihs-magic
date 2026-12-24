#!/bin/bash
# prev.sh <输出名> <网格...> [选项]：Cycles 预览，图取回 .run/out/char/
cd "$HOME/try"; rsync -e "ssh -F .run/ssh_config" -a --exclude cache assets-src/character/ sim:/content/try/assets-src/character/ || exit 4; mkdir -p .run/out/char
ssh -F .run/ssh_config sim ". /content/bin/env.sh; cd /content/try/assets-src/character; OUT=/content/out/char timeout ${T:-170} nice -n 5 blender -b --factory-startup -noaudio -t ${THREADS:-10} --python-exit-code 1 --python preview.py -- $*" 2>&1 | grep -E 'Error|error|Trace|line ' ; rsync -e "ssh -F .run/ssh_config" -a sim:/content/out/char/$1.jpg .run/out/char/ && echo "~/try/.run/out/char/$1.jpg"
