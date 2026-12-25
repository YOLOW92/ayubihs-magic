#!/bin/bash
# 取 CMU 动捕（bvh）：bash cmu_get.sh 16_08 127_05 …，放到 /content/char/dl/cm。已有的跳过
cd /content/char/dl/cm; for f in "$@"; do [ -s $f.bvh ] || curl -sfL https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/$(printf %03d $((10#${f%_*})))/$f.bvh -o $f.bvh || echo "没有 $f"; done
