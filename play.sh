#!/bin/bash
# 开玩：双击或在终端里跑 ./play.sh。需要系统自带的 python3 和一个新版 Chrome（或 Edge、Chromium）。
#   ./play.sh --no-open      只起服务器，不自动打开浏览器
#   ./play.sh --port 9000    换个起始端口
cd "$(dirname "$(readlink -f "$0")")" || exit 1
die() { echo "$1"; [ -t 0 ] && [ -t 1 ] && read -rp '按回车关闭。' _; exit 1; }
command -v python3 >/dev/null || die '没找到 python3，先装一个：sudo apt install python3'
[ -f release/index.html ] || die '还没有打包好的游戏（release/ 目录）。
先构建一次，大约半分钟：
  npm install
  tools/release.sh --no-test
然后再运行 ./play.sh。'
exec python3 -I tools/serve.py release "$@"
