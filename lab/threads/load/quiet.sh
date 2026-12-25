#!/bin/bash
# 在 16 核机器上等它空下来再跑（远端用）：quiet.sh <负载上限> <最多等几秒>。到时还不空就照跑，负载记在结果里
m=$1; e=$(( $(date +%s) + $2 )); while [ $(date +%s) -lt $e ]; do l=$(cut -d. -f1 /proc/loadavg); [ $l -lt $m ] && break; sleep 20; done; echo "开始时负载 $(cat /proc/loadavg)"; shift 2; exec "$@"
