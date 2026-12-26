#!/bin/bash
# 整套定稿图：look.sh <输出名> [每份采样] [画面高（像素）]。先在 $SIM 上跑好 ref_look.py 的 stand（work_look）和 run（work_run），这里拿到 $HOST 渲四格再拼成一排。PART=stand|run 只渲一半（另一半用上次的）
set -euo pipefail      # DS、DR：站姿、冲刺两份网格的目录名（/content/gal/ 下面）
SRC=~/try/assets-src/character/gal/; CFG=~/try/.run/ssh_config; S="${SIM:-sim}"; H="${HOST:-sim}"; R=~/try/.run/galrelay-look; OUT=~/try/.run/gal; DST=/content/try/assets-src/character/gal/; n="${1:?没给输出名}"; spp="${2:-64}"; h="${3:-1300}"
E_="ssh -F $CFG"; px(){ echo $(( $1 * h / 1300 )); }
if [ "$S" != "$H" ]; then for d in "${DS:-work_look}" "${DR:-work_run}"; do mkdir -p "$R/$d"; rsync -e "$E_" -a --include 'w_*' --include 'ref_look.json' --exclude '*' "$S:/content/gal/${d:?}/" "$R/$d/"; ssh -F "$CFG" "$H" "mkdir -p /content/gal/$d"; rsync -e "$E_" -a "$R/$d/" "$H:/content/gal/${d:?}/"; done; fi
ssh -F "$CFG" "$H" "mkdir -p $DST /content/gal/out"; rsync -e "$E_" -a "${SRC:?}wear_render.py" "${SRC:?}gpu.py" "$H:${DST:?}"
ssh -F "$CFG" "$H" "bash -s" <<X
cd $DST; O=/content/gal/out; rm -f \$O/$n.jpg \$O/$n.done; cat > \$O/$n.sh <<'Y'
. /content/bin/env.sh; O=/content/gal/out; set -e
r(){ GALW=/content/gal/\$1/ nice -n 5 blender -b --factory-startup -noaudio -t ${THREADS:-12} --python-exit-code 1 --python wear_render.py -- ref_look.json \$2 --set look --gap 0 --spp $spp --dist 7.5 --high 1.98 --up .03 "\${@:3}"; }
[ "${PART:-stand}" = stand ] && { r ${DS:-work_look} lk_a --views front --size $(px 540)x$h --mid 0.02,0,.875; r ${DS:-work_look} lk_b --views side --size $(px 500)x$h --mid 0,0,.875; r ${DS:-work_look} lk_c --views back --size $(px 540)x$h --mid 0.02,0,.875; }
[ "${PART:-run}" = run ] && r ${DR:-work_run} lk_d --views yaw --yaw ${YAW:-48} --size $(px 820)x$h --mid ${MID:-0,0.05,.875}
montage \$O/lk_a.jpg \$O/lk_b.jpg \$O/lk_c.jpg \$O/lk_d.jpg -tile x1 -geometry +0+0 -quality 95 \$O/$n.jpg
Y
(nohup sh -c "bash \$O/$n.sh > \$O/$n.log 2>&1; echo \\\$? > \$O/$n.done" >/dev/null 2>&1 &)
for i in \$(seq 1 ${T:-25}); do [ -f \$O/$n.done ] && break; sleep 2; done; grep -E 'Error|Trace|not found|Cannot' \$O/$n.log | head -5; [ -f \$O/$n.done ] || echo 还在渲
X
rsync -e "$E_" -a "$H:/content/gal/out/$n.jpg" "$OUT/" 2>/dev/null && echo "$OUT/$n.jpg" || echo "没取到，过会儿自己 rsync"
