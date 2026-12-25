#!/bin/bash
# 只停自己起的批量建模（按工作目录认，不碰别组的进程）
ssh -F "$HOME/try/.run/ssh_config" art16 'for n in 1 2 3; do for p in $(pgrep xargs) $(pgrep python3) $(pgrep -f mqb/all.s[h]); do [ "$(readlink /proc/$p/cwd)" = /content/mqb/src ] && kill -9 $p 2>/dev/null; done; sleep .5; done; for p in $(pgrep python3); do [ "$(readlink /proc/$p/cwd)" = /content/mqb/src ] && echo 还在 $p; done; uptime'
