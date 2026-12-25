#!/bin/bash
# 在 16 核 art16 机器上跑人偶脚本。用法：
#   run.sh py <脚本.py> [参数]        普通 python（numpy、numba）
#   run.sh bl <脚本.py> [参数]        Blender
#   run.sh bg <日志名> py|bl <脚本.py> [参数]   后台跑；run.sh wait <日志名> 等它
#   run.sh get <相对 /content/mqb/out 的名字>    取回到 .run/out/mq-build/
# 中间产物 /content/mqb/work，图 /content/mqb/out，成品 /content/mqb/pub
cd "$HOME/try"; C="ssh -F .run/ssh_config"; c=$1; shift
E='. /content/bin/env.sh; mkdir -p /content/mqb/work /content/mqb/out /content/mqb/pub; cd /content/mqb/src; export PYTHONUNBUFFERED=1 NUMBA_NUM_THREADS='${THREADS:-8}' OMP_NUM_THREADS='${THREADS:-8}
sync() { $C art16 'mkdir -p /content/mqb/src' && rsync -e "$C" -a --exclude cache --exclude __pycache__ assets-src/mannequin/ art16:/content/mqb/src/ || exit 4; }
cmd() { if [ "$1" = bl ]; then shift; s=$1; shift; echo "blender -b --factory-startup -noaudio -t ${THREADS:-8} --python-exit-code 1 --python $s -- $*"; else shift; echo "python3 $*"; fi; }
case $c in
py|bl) sync; $C art16 "$E; timeout ${T:-170} nice -n ${NICE:-3} $(cmd $c "$@")" 2>&1 | grep -vE '^(Fra:|Saved:|Blender 5|Blender quit)' | tail -${TAIL:-40}; exit ${PIPESTATUS[0]};;
bg) sync; l=$1; shift; $C art16 "$E; rm -f ../work/$l.done; nohup sh -c 'nice -n ${NICE:-3} $(cmd "$@") > /content/mqb/work/$l.log 2>&1; echo done \$? > /content/mqb/work/$l.done' >/dev/null 2>&1 &";;
wait) for i in $(seq ${N:-110}); do $C art16 "test -f /content/mqb/work/$1.done" && break; sleep 5; done; $C art16 "tail -${TAIL:-20} /content/mqb/work/$1.log; cat /content/mqb/work/$1.done";;
get) mkdir -p .run/out/mq-build; for f in "$@"; do rsync -e "$C" -a "art16:/content/mqb/out/$f" .run/out/mq-build/; done; echo "$PWD/.run/out/mq-build/";;
*) sed -n 2,8p "$0" ;;
esac
