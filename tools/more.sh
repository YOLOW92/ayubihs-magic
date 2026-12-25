#!/bin/bash
# 隔十分钟试开第二块 云显卡 显卡（会话名 two），开到就退出。停：touch .run/more.stop
cd "$HOME/try"; rm -f .run/more.stop
for i in $(seq 60); do [ -f .run/more.stop ] && exit 0
  if [ ! -f .run/swap ]; then for g in G4 L4 T4; do o=$(云显卡_CLI_ASSIGN_RETRIES=0 timeout 100 云显卡 new -s two --gpu $g 2>&1 | tail -1)
    case "$o" in *READY*) echo "$(date +%H:%M) 开到第二块：$g"; 云显卡 sessions; 云显卡 usage; exit 0;; esac; echo "$(date +%H:%M) $g ${o:0:70}" >> .run/more.log; sleep 3; done; fi
  for s in $(seq 60); do [ -f .run/more.stop ] && exit 0; sleep 10; done; done; exit 1
