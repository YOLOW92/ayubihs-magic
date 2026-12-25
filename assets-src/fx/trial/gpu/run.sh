#!/bin/bash
# assets-src/fx/trial/gpu/run.sh <标签> <场景.json>：拼一个只有试验页的 dist，送去测试显卡
cd "$(dirname "$0")/../../../.."; D=.run/dist/fxtrial; mkdir -p $D/data; cp assets-src/fx/trial/gpu/{index.html,main.js} $D/
python3 - > $D/sprite.frag <<'P'
import re, subprocess; s = subprocess.check_output(['git', 'show', 'ae8e3bc:src/fx/sprites.ts'], text=True); print(re.search(r'const frag = /\* glsl \*/`(.*?)`;', s, re.S).group(1).strip())
P
T=${T:-300} tools/gpu.sh play "$1" "$2" $D
