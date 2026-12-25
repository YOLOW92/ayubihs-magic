#!/bin/bash
# 打包：构建 → 拼成 release/（程序 + public 的拷贝）→ 在云上的真显卡 Chrome 里按真人的方式点一遍。
#   tools/release.sh              全套
#   tools/release.sh --no-test    只打包，不测（没有云机器时用）
#   HEAD=1 tools/release.sh       只打已提交的版本：别人手上没提交的半成品（代码和素材）都不进包，可以和 --no-test 一起用
#   tools/release.sh --test       不重新打包，只测现有的 release/
#   tools/release.sh --cover      测完后把出生点实拍存成加载图 public/assets/ui/cover.webp（下次打包生效）
set -o pipefail; cd "$(dirname "$(readlink -f "$0")")/.." || exit 1; R=release; O=.run/out/release; C=.run/ssh_config
if [ "$1" != --test ]; then
  [ -d node_modules ] || { echo '先跑 npm install'; exit 1; }
  B=.; if [ -n "$HEAD" ]; then B=.run/release-src; rm -rf $B; mkdir -p $B; git archive HEAD src public tools index.html vite.config.ts package.json tsconfig.json | tar x -C $B || exit 2; ln -s "$PWD/node_modules" $B/node_modules; fi
  (cd $B && npx tsc --noEmit) || { echo '类型检查没过'; exit 2; }
  N=.release-new; rm -rf $N; O2=$PWD/$N; (cd $B && NOPUBLIC=1 OUT=$O2 npx vite build --logLevel error) || { rm -rf $N; echo '构建失败'; exit 2; }
  # dist 自己也有 assets/，所以是合并不是替换。真拷一份（约 200MB）：用硬链接的话，别人原地改素材会把打好的包也改了
  cp -aT $B/public $N || exit 3
  # 载入用的包（几何、BC7 贴图）：没打成也能玩，只是读原来的 GLB，慢得多
  SLIM=1 tools/pack.sh $B $N || echo '注意：载入用的包没打成，这一版载入会慢'
  [ "$B" = . ] || rm -rf $B
  echo "$(date +%m%d-%H%M)-$(git rev-parse --short HEAD 2>/dev/null || echo x)" > $N/version.txt
  rm -rf $R && mv $N $R || exit 3; echo "打好了：$PWD/$R（$(du -sh $R | cut -f1)，版本 $(cat $R/version.txt)）"
fi
[ "$1" = --no-test ] && exit 0
H=$(cat .run/bench_host 2>/dev/null || echo bench); [ -f $C ] || { echo '没有云机器的配置，跳过测试。'; exit 0; }; X="ssh -F $C"; mkdir -p $O; rm -f $O/*.jpg $O/result.json; W=/content/run/release
# 云机器同时只许十个会话，挤满了就等一等再试；测试本身放后台跑，只在取进度时连一下
try() { local i; for i in $(seq 40); do "$@" 2>/dev/null && return 0; sleep $((3 + RANDOM % 5)); done; return 1; }
try $X $H "mkdir -p $W/app; cp -alnT /content/public $W/app 2>/dev/null; true" && try rsync -e "$X" -a --delete $R/ $H:$W/app/ && try rsync -e "$X" -a tools/serve.py tools/smoke.py $H:$W/ || { echo '传不上去：测试显卡 不在？'; exit 4; }
try $X $H ". /content/bin/env.sh; cd $W && rm -rf out done && (setsid nohup sh -c 'timeout ${T:-1800} python3 smoke.py app out ${ONLY:-}; echo \$? > done' > log 2>&1 < /dev/null &)" || exit 4
r=; until [ -n "$r" ]; do sleep 8; r=$($X $H "cat $W/done 2>/dev/null" 2>/dev/null); done; try $X $H "cat $W/log"
try rsync -e "$X" -a $H:$W/out/ $O/; echo "截图和数据：$PWD/$O/，退出码 $r"
[ "$1" = --cover ] && [ -f $O/cover.webp ] && cp $O/cover.webp public/assets/ui/cover.webp && ls -la public/assets/ui/cover.webp
exit $r
