#!/bin/bash
# 主角动作的云端活，都在 sim 上跑（NICE=10，不占显卡）：
#   assets-src/character/hero.sh py <脚本.py> [参数…]     同步 assets-src/character 过去跑 python；产物写 /content/out/hero/，自动取回 .run/out/hero/
#   assets-src/character/hero.sh check clip <包> <段> [角度]      把动作包里的一段原样穿上真模型连拍 16 格（/content/out/hero/<包>.json，也就是 py 刚产出的）
#   assets-src/character/hero.sh check <模式> [参数…]     本机只打包 check.ts，拿到 sim 上用 node 跑；连拍图取回 .run/out/hero/<TAG 或 模式-场景>.jpg
set -e; cd "$HOME/try"; C=.run/ssh_config; H=/content/char/hero; m=$1; shift; mkdir -p .run/out/hero
S() { ssh -F $C sim "$@"; }
q() { printf '%q ' "$@"; }
case $m in
py) rsync -e "ssh -F $C" -a assets-src/character/ sim:/content/char/src/; S "mkdir -p /content/out/hero; cd /content/char/src && OPENBLAS_NUM_THREADS=4 nice -n 10 python3 $(q "$@")"; rsync -e "ssh -F $C" -a sim:/content/out/hero/ .run/out/hero/;;
check) T=${TAG:-$(echo "$1-${2:-}-${3:-}" | tr -c 'A-Za-z0-9\n' -)}; npx rolldown assets-src/character/check${CK:+_$CK}.ts -p node --file .run/hero-check-$$.mjs --logLevel silent >/dev/null; S "mkdir -p $H/public/assets $H/.run/$T"
  rsync -e "ssh -F $C" -a .run/hero-check-$$.mjs sim:$H/.run/$T/check.mjs; rsync -e "ssh -F $C" -a --delete public/assets/character sim:$H/public/assets/; rm -f .run/hero-check-$$.mjs
  S "cd $H/.run/$T && ln -sfn ../../public public && ln -sfn /content/out/hero pack && mkdir -p .run && $(for v in CX CY FOV BIG SKIP HERO; do [ -n "${!v}" ] && printf '%s=%q ' $v "${!v}"; done) nice -n 10 /content/char/node/bin/node check.mjs $(q "$@") && if [ -f .run/sheet.ppm ]; then python3 -c \"from PIL import Image; Image.open('.run/sheet.ppm').save('sheet.jpg',quality=88)\"; rm .run/sheet.ppm; fi"
  if [ "$1" = sheet ] || [ "$1" = clip ]; then rsync -e "ssh -F $C" -a sim:$H/.run/$T/sheet.jpg .run/out/hero/$T.jpg; echo .run/out/hero/$T.jpg; fi;;
esac
