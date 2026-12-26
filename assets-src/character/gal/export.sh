#!/bin/bash
# 一条命令出运行时模型：gal/export.sh。美术定稿后改 export_parts.py 的件表，再跑一遍。
# 从件表里写的机器取网格和贴图 → 经本机中转目录送到算的机器 → 跑 export.py → 取回 public/assets/character/gal*
# 环境变量：HOST 在哪算（缺省 fxb）  HEAD=selunae|dummy 用哪个头  HS=1.10 头放大多少  CLOTH=/content/gal/work_top/ 衣服和身体从哪个目录取  THREADS=8  NOPULL=1 不重新取数据  NOPUB=1 只取回 .run/galexp-k3w/out-<头>/，不动游戏里的
set -euo pipefail
ROOT=~/try; CFG=$ROOT/.run/ssh_config; G=$ROOT/assets-src/character/gal; R=$ROOT/.run/galexp-k3w/stage; H="${HOST:-fxb}"; D=/content/galexp; export ART="${ART:-rt}" HEAD="${HEAD:-selunae}"
mkdir -p "$R"; S() { ssh -F "$CFG" "$@"; }
if [ -z "${NOPULL:-}" ]; then
  if [ "$HEAD" = selunae ]; then ssh -F "$CFG" bench 'mkdir -p /content/gal/st7n; cat > /content/gal/st7n/export_sel.py; . /content/bin/env.sh; cd /content/gal/st7n; python3 export_sel.py /content/gal/st7n/pack/' < "$G/export_sel.py"; fi
  python3 "$G/export_parts.py" > "$R.lst"
  while read -r h d; do mkdir -p "$R/$h$d"; grep "^$h $d " "$R.lst" | cut -d' ' -f3 > "$R.f"; rsync -e "ssh -F $CFG" -a --files-from="$R.f" "$h:${d:?}" "$R/$h${d:?}"; done < <(cut -d' ' -f1,2 "$R.lst" | sort -u)
fi
S "$H" "mkdir -p $D/stage $D/src/gal $D/out"
rsync -e "ssh -F $CFG" -a "$R/" "$H:$D/stage/"; rsync -e "ssh -F $CFG" -a "$ROOT/assets-src/character/body.py" "$H:$D/src/"; rsync -e "ssh -F $CFG" -a "$G/body.py" "$G/lib.py" "$G/export.py" "$G/export_head.py" "$G/export_parts.py" "$H:$D/src/gal/"
S "$H" ". /content/bin/env.sh; cd $D/src/gal; rm -f $D/done; (ART=$ART HEAD=$HEAD HS=${HS:-1.10} CLOTH=${CLOTH:-/content/gal/work_top/} NUMBA_NUM_THREADS=${THREADS:-8} OPENBLAS_NUM_THREADS=4 nohup sh -c 'nice -n 10 python3 -u export.py > $D/log 2>&1; echo \$? > $D/done' >/dev/null 2>&1 &)"
for i in $(seq 1 "${T:-50}"); do sleep 1; if S "$H" "test -f $D/done"; then break; fi; done
S "$H" "cat $D/log; cat $D/done" | tail -"${TAIL:-60}"; [ "$(S "$H" "cat $D/done 2>/dev/null")" = 0 ] || { echo 没跑完或出错，稍后 "$0" 加 NOPULL=1 再看; exit 3; }
[ -z "${NOPUB:-}" ] || { rsync -e "ssh -F $CFG" -a "$H:$D/out/" "$ROOT/.run/galexp-k3w/out-$HEAD/"; exit 0; }
rsync -e "ssh -F $CFG" -a "$H:$D/out/" "$ROOT/.run/galexp-k3w/out/"; rsync -a --include='gal*' --exclude='*' "$ROOT/.run/galexp-k3w/out/" "$ROOT/public/assets/character/"; ls -la "$ROOT"/public/assets/character/gal*
