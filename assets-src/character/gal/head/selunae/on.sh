#!/bin/bash
# on.sh <脚本.py> [参数]：传到算的机器上跑；PY=blender 用渲染器跑；T 超时秒；BG=1 丢后台，日志 ../<脚本>.log
set -euo pipefail
SRC=~/try/assets-src/character/gal/head/selunae/; CFG=~/try/.run/ssh_config; H="${HOST:-fxb}"; D=/content/gal/sel/; s="${1:?没给脚本}"; shift
ssh -F "$CFG" "$H" "mkdir -p ${D:?}src ${D}out"; rsync -e "ssh -F $CFG" -a --include='*.py' --exclude='*' "${SRC:?}" "${SRC:?}../../gpu.py" "$H:${D:?}src/"
if [ "${PY:-}" = blender ]; then R="blender -b --factory-startup -noaudio -t ${TH:-8} --python-exit-code 1 --python $s --"; else R="python3 -u $s"; fi
if [ -n "${BG:-}" ]; then ssh -F "$CFG" "$H" ". /content/bin/env.sh; cd ${D}src; rm -f ../$s.done; (nohup sh -c '$R $* > ../$s.log 2>&1; echo \$? > ../$s.done' >/dev/null 2>&1 &)"; exit; fi
ssh -F "$CFG" "$H" ". /content/bin/env.sh; cd ${D}src; export OPENBLAS_NUM_THREADS=8; timeout ${T:-55} nice -n 10 $R $*" 2>&1 | tail -"${TAIL:-80}"
