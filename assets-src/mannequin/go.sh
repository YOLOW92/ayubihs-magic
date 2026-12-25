#!/bin/bash
# go.sh <并行数> <选项> 配方...   一次造多个，图取回
cd "$HOME/try/assets-src/mannequin"; n=$1; o=$2; shift 2; ssh -F ../../.run/ssh_config art16 'mkdir -p /content/mqb/src' ; rsync -e "ssh -F ../../.run/ssh_config" -a --exclude cache --exclude __pycache__ ./ art16:/content/mqb/src/
ssh -F ../../.run/ssh_config art16 ". /content/bin/env.sh; cd /content/mqb/src; export PYTHONUNBUFFERED=1 NUMBA_NUM_THREADS=${NT:-1} OMP_NUM_THREADS=1; printf '%s\n' $* | nice -n 3 xargs -P $n -I{} sh -c 'timeout 900 python3 build.py {} $o > ../work/{}.log 2>&1; grep -v \"^图\" ../work/{}.log | tail -${TAIL:-4}'"
for i in "$@"; do ./run.sh get "rec*_$i.jpg" >/dev/null; done
