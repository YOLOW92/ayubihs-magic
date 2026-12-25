#!/bin/bash
# 测试显卡 上排队再跑：bash turn.sh <命令…>。和 tools/runner.py 同一套锁：先在 gpuq 上排，轮到了等随便哪个槽空出来，占到跑完
exec 7>>/tmp/gpuq.lock; flock 7
while :; do exec 8>>/tmp/gpu0.lock; flock -n 8 && break; exec 8>>/tmp/gpu1.lock; flock -n 8 && break; sleep .1; done
flock -u 7; exec 7>&-; echo "轮到了 $(date +%H:%M:%S)"; exec "$@"
