#!/bin/bash
# 移动层一次看一批：mv.sh film 场景:角度[:隔几帧[:格数]] …  → .run/out/hero/mv_<场景>.jpg；mv.sh nums [场景…]；mv.sh lag
cd "$HOME/try"; C=.run/ssh_config; H=/content/char/hero; m=$1; shift; f=.run/mv-$$.mjs; export HERO=${HERO:-move}
R=.; if [ -n "$WIRE" ]; then R=.run/wire$$; mkdir -p $R/assets-src; cp -r src $R/; cp -r assets-src/character $R/assets-src/; python3 assets-src/character/move_wire.py $R/src/character; fi  # WIRE=1：在副本上打好拼装补丁再测
npx rolldown ./$R/assets-src/character/check_move.ts -p node --file $f --logLevel silent >/dev/null || exit 2; [ -n "$WIRE" ] && rm -rf .run/wire$$
S() { ssh -F $C sim "$@"; }; T=$H/.run/mv$$; S "mkdir -p $T/.run $H/public/assets"; rsync -e "ssh -F $C" -a $f sim:$T/check.mjs; rsync -e "ssh -F $C" -a public/assets/character sim:$H/public/assets/; rm -f $f
S "cd $T && ln -sfn ../../public public"
if [ "$m" = film ]; then s="cd $T;"; for a in "$@"; do IFS=: read -r k g e n <<<"$a"; s+="(mkdir -p w_$k/.run; cd w_$k; ln -sfn ../../../public public; HERO=$HERO DIST=${DIST:-4.2} CY=${CY:-.9} nice -n 5 /content/char/node/bin/node ../check.mjs film $k ${g:-90} ${e:-6} ${n:-16} && python3 -c \"from PIL import Image; Image.open('.run/sheet.ppm').save('../mv_$k.jpg',quality=85)\") & "; done; S "$s wait"; rsync -e "ssh -F $C" -a "sim:$T/mv_*.jpg" .run/out/hero/
else S "cd $T && V=$V HERO=$HERO nice -n 5 /content/char/node/bin/node check.mjs $m $*"; fi; S "rm -rf $T"
