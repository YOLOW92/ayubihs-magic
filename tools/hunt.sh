#!/bin/bash
# 隔几分钟抢一次更强的显卡；抢到一台就停。会话名 pro。
for i in $(seq 1 40); do
  for g in G4 L4; do
    if timeout 100 云显卡 new -s pro --gpu $g >"$HOME/try/.run/hunt.log" 2>&1; then echo "GOT $g $(date +%H:%M)"; timeout 20 云显卡 usage; exit 0; fi
  done
  sleep 240
done
echo "没抢到"; exit 1
