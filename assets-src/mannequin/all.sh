#!/bin/bash
# 在 art16 上后台把配方全造一遍：all.sh start <并行数> <选项> 配方... ； all.sh status
cd "$HOME/try/assets-src/mannequin"; C="ssh -F ../../.run/ssh_config"; c=$1; shift
case $c in
start) n=$1; o=$2; shift 2; rsync -e "$C" -a --exclude cache --exclude __pycache__ ./ art16:/content/mqb/src/; $C art16 "rm -f /content/mqb/work/all.txt; cat > /content/mqb/all.sh; setsid nohup bash /content/mqb/all.sh > /dev/null 2>&1 < /dev/null &" <<X
. /content/bin/env.sh; cd /content/mqb/src; export PYTHONUNBUFFERED=1 NUMBA_NUM_THREADS=${NT:-1} OMP_NUM_THREADS=1
printf '%s\n' $* | nice -n 3 xargs -P $n -I{} sh -c 'timeout 1500 python3 build.py {} $o > ../work/{}.log 2>&1; grep -E " L0 |Error" ../work/{}.log >> ../work/all.txt || echo {} 失败 >> ../work/all.txt'
echo 完 >> ../work/all.txt
X
;;
status) $C art16 "cat /content/mqb/work/all.txt; uptime";;
esac
