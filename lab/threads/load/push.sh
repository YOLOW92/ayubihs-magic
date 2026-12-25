#!/bin/bash
# 排队期间换新打包：push.sh <改前打包> <改后打包>。只动还没轮到的
cd "$HOME/try"; X="ssh -F .run/ssh_config"; for t in mcl-t1:dist/ mcl-tr2:; do n=${t%%:*}; d=${t#*:}; $X bench "grep -q 墙上 /content/run/$n/log || [ -d /content/run/$n/out/a ]" 2>/dev/null && { echo $n 已经在跑，不动; continue; }; rsync -e "$X" -a --delete --exclude '*.map' $1/ bench:/content/run/$n/${d}a/; rsync -e "$X" -a --delete --exclude '*.map' $2/ bench:/content/run/$n/${d}b/; echo $n 换好; done
