#!/bin/bash
# 开发用：把改过的源码副本存成补丁。用法：save.sh <副本所在目录>，里面有 rp（rapier）、parry_src、rayon-core，首个提交是原样
cd "$(dirname "$0")"; for p in rp:rapier parry_src:parry rayon-core:rayon-core; do [ -d "$1/${p%:*}" ] && git -C "$1/${p%:*}" add -AN . && git -C "$1/${p%:*}" diff --relative HEAD -- src > ${p#*:}.patch; done; wc -l *.patch
