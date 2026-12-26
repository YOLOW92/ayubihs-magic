#!/bin/bash
# try_export.sh：在自己的目录里跑一遍导出，不碰大家共用的那份，也不动游戏里的；结果放到 lod/
set -euo pipefail
CFG=~/try/.run/ssh_config; G=~/try/assets-src/character/gal; R=~/try/.run/gal/head/selunae; mkdir -p "$R/pack" "$R/lod"; X() { ssh -F "$CFG" "$@"; }
rsync -e "ssh -F $CFG" -a "$G/export_sel.py" bench:/content/gal/sel/src/; X bench '. /content/bin/env.sh; cd /content/gal/sel/src; python3 export_sel.py /content/gal/sel/pack/' | tail -4
rsync -e "ssh -F $CFG" -a bench:/content/gal/sel/pack/ "${R:?}/pack/"; X fxb 'mkdir -p /content/galexp-sel/src/gal /content/galexp-sel/out; cp -r /content/galexp/stage /content/galexp-sel/; mkdir -p /content/galexp-sel/stage/bench/content/gal/st7n/pack'
rsync -e "ssh -F $CFG" -a "${R:?}/pack/" fxb:/content/galexp-sel/stage/bench/content/gal/st7n/pack/; rsync -e "ssh -F $CFG" -a "$G/../body.py" fxb:/content/galexp-sel/src/; rsync -e "ssh -F $CFG" -a "$G"/{body,lib,export,export_head,export_parts}.py fxb:/content/galexp-sel/src/gal/
X fxb ". /content/bin/env.sh; cd /content/galexp-sel/src/gal; sed -i \"s#'/content/galexp/'#'/content/galexp-sel/'#\" export.py; HEAD=selunae ART=rt NUMBA_NUM_THREADS=8 OPENBLAS_NUM_THREADS=4 timeout 55 nice -n 10 python3 -u export.py" | tail -9 | cut -c1-240
rsync -e "ssh -F $CFG" -a --include='gal*' --exclude='*' fxb:/content/galexp-sel/out/ "${R:?}/lod/"; rsync -e "ssh -F $CFG" -a "${R:?}/lod/" bench:/content/gal/sel/lod/; echo 好了
