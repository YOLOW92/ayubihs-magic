#!/bin/bash
# 看后台日志，跑完或 50 秒就返回：wlog.sh <日志名>
ssh -F "$HOME/try/.run/ssh_config" ${HOST:-sim} "for i in \$(seq 1 25); do [ -f /content/gal/log/$1.done ] && break; sleep 2; done; tail -${TAIL:-25} /content/gal/log/$1.log; cat /content/gal/log/$1.done 2>/dev/null || echo 还在跑; uptime"
