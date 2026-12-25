#!/bin/bash
# Ayubihs Magic。前台运行：关掉这个窗口，或按 Ctrl+C，后端就一起停，不常驻。
#   ./play.sh                    全开
#   ./play.sh 'station=0&fx2=0'  按网址参数关掉几样（dummies、station、fx2、ruin、music）
cd "$(dirname "$(readlink -f "$0")")" || exit 1
P=36240; U="http://127.0.0.1:$P/${1:+?$1}"; mkdir -p .run
curl -s -m 1 "http://127.0.0.1:$P/version.txt" >/dev/null && { echo "已经在别的窗口里开着了：$U"; exit 1; }
python3 -I tools/serve0.py release $P >.run/play.log 2>&1 & S=$!
trap 'kill $S 2>/dev/null; wait $S 2>/dev/null; echo; echo 已停' EXIT; trap 'exit 0' INT TERM HUP
for i in $(seq 25); do curl -s -m 1 "http://127.0.0.1:$P/version.txt" >/dev/null && break; sleep .2; done
kill -0 $S 2>/dev/null || { echo "没开起来：$(tail -1 .run/play.log)"; exit 1; }
echo "游戏地址：$U"; echo "版本：$(cat release/version.txt)。玩的时候别关这个窗口，关掉就停。"
[ "$NOOPEN" ] || (setsid xdg-open "$U" >/dev/null 2>&1 </dev/null &)
wait $S
