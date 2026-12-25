#!/bin/bash
# 选材连拍：清单里一行一组「组名|段 段 …」，七路并行。bash scan.sh 清单 → /content/out/hero/scan/<组名>.jpg
mkdir -p /content/out/hero/scan; export CH=${CH:-104}
one() { python3 mocap.py sheet /content/out/hero/scan/${1%%|*}.jpg ${1#*|} 2>&1 | sed "s/^/${1%%|*} /"; }; export -f one
grep '|' "$1" | xargs -P 7 -d '\n' -I{} bash -c 'one "$1"' _ {}
