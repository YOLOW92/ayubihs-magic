#!/bin/bash
# 把测试台换成更强的显卡。账号同时只给一块显卡：必须先放掉现在这块，占着抢永远是 412。
# 同时发几路申请，每路每次都是新编号，会落到不同区域；到点抢不到就换回测试显卡。用法：tools/swap.sh [分钟]
cd "$HOME/try"; C=.run/ssh_config; MIN=${1:-12}; L=.run/swap.d; mkdir -p $L; rm -f $L/*
exec 9>.run/up.lock; flock 9; touch .run/swap; trap "rm -f .run/swap .run/hold; sed -i 's/false # 云显卡 ssh/云显卡 ssh/' $C" EXIT
say() { echo "$(date +%T) $*"; }
S() { ssh -F $C bench "$@"; }
for i in $(seq 36); do n=$(S 'pgrep -fc "^python3 /content/bin/runner.py"' 2>/dev/null); [ "${n:-0}" = 0 ] && break; sleep 10; done
say "收尾等完，还剩 ${n:-0} 个测试在跑"
pkill -f '^(/bin/bash )?tools/gpu.sh play' ; pkill -f '^/bin/bash .*tools/gpu.sh play'
ssh -F $C -O exit bench 2>/dev/null; sed -i 's/云显卡 ssh -s bench/false # 云显卡 ssh -s bench/' $C  # 空档里谁连 bench，CLI 都会自动补开一台 CPU 机器，先掐断
touch .run/hold; 云显卡 stop -s bench 2>&1 | tail -1; sleep 3
END=$(( $(date +%s) + MIN * 60 ))
lane() { local k=0 g; while [ ! -f $L/won ] && [ $(date +%s) -lt $END ]; do k=$((k + 1)); g=G4; [ $1 = 5 ] && g=L4 && [ $(( END - $(date +%s) )) -gt $(( MIN * 30 )) ] && { sleep 5; continue; }
    云显卡_CLI_ASSIGN_RETRIES=0 timeout 100 云显卡 new -s cand$1 --gpu $g > $L/$1.out 2>&1
    if grep -q READY $L/$1.out; then echo "cand$1 $g" >> $L/won; say "第 $1 路第 $k 次抢到 $g"; return; fi
    echo "$(date +%T) $g $(tail -1 $L/$1.out | cut -c1-110)" >> $L/$1.log; sleep $((1 + RANDOM % 3)); done; }
for i in 1 2 3 4 5; do lane $i 9>&- & done; wait
if [ -f $L/won ]; then W=$(sort -k2 $L/won | head -1 | cut -d' ' -f1)
  for s in $(cut -d' ' -f1 $L/won); do [ $s = $W ] || 云显卡 stop -s $s; done
  ~/.local/share/uv/tools/google-云显卡-cli/bin/python - $W <<'P'
import sys
from 云显卡_cli.state import StateStore
s=StateStore(); x=s.get(sys.argv[1]); x.name='bench'; s.add(x); s.remove(sys.argv[1])
P
else say "没抢到，换回测试显卡"; for i in $(seq 20); do timeout 150 云显卡 new -s bench --gpu T4 | tail -1 | grep READY && break; sleep 10; done; fi
sed -i 's/false # 云显卡 ssh/云显卡 ssh/' $C; rm -f .run/hold; ssh -F $C -O exit bench 2>/dev/null
云显卡 sessions; 云显卡 usage
S 'cat > /tmp/p.sh; bash /tmp/p.sh' < tools/provision.sh | tail -4
S 'nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader; nproc; free -g | sed -n 2p; ls /usr/lib64-nvidia | grep -E "GLX_nvidia|EGL_nvidia" | head -4'
say 完成
