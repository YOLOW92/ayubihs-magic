#!/bin/bash
# 人偶声音一条龙（全在处理器机器上，绝不出声）：
#   run.sh setup          机器是新的就先装一次（虚拟环境、无头浏览器）
#   run.sh build          合成、检查、取回到 public/assets/mannequin/audio；频谱图在 .run/out/mq-audio
#   run.sh check [场景]   用真的声音引擎加 sound.ts 离线渲染几段，量响度、声部数、倒流；图在 .run/out/mq-audio-chk
#   run.sh live | soft    真游戏里跑一遍：live 在测试显卡 上排队（放后台），soft 用软件显卡；结果在 .run/out/mq-sound[-soft]/result.json
cd "$(dirname "$0")/../../.."; G=tools/gpu.sh; H=${ON:-sim}; R=/root/mq_audio; V=$R/venv/bin/python; X="rsync -e 'ssh -F .run/ssh_config' -a"; c=${1:-build}; shift
src() { $G ssh $H "mkdir -p $R/src/mannequin $R/page/assets/mannequin/audio $R/page/assets/audio" && $G push $H assets-src/audio $R/src/ && $G push $H assets-src/mannequin/audio $R/src/mannequin/; }
case $c in
setup) $G ssh $H "mkdir -p $R && cd $R && { [ -d venv ] || python3 -m venv venv || { apt-get install -y -q python3-venv >/dev/null && python3 -m venv venv; }; } && venv/bin/pip -q install numpy scipy matplotlib playwright && venv/bin/playwright install --with-deps chromium >pw.log 2>&1; tail -2 pw.log; $V -c 'import scipy, playwright; print(\"好了\")'";;
build) src && $G ssh $H "cd $R/src/mannequin/audio && python3 fetch.py $R/raw && export RAW=$R/raw/ OUT=$R/out && rm -rf $R/out && timeout 160 $V build.py && rm -rf $R/sheet && $V ../../audio/sheet.py $R/out/wav $R/sheet 28 && $V qc.py $R/out/wav $R/raw" && mkdir -p public/assets/mannequin/audio .run/out/mq-audio && eval $X --delete --exclude wav/ --exclude used.json $H:$R/out/ public/assets/mannequin/audio/ && $G pull $H $R/sheet/ .run/out/mq-audio/;;
check) O=.run/dist/mq-audio-lab; OUT=$PWD/$O npx vite build --logLevel error --config assets-src/mannequin/audio/lab/vite.config.ts assets-src/mannequin/audio/lab || exit 2
  src && $G push $H $O/ $R/page/ && $G push $H public/assets/audio/ $R/page/assets/audio/ && $G push $H public/assets/mannequin/audio/ $R/page/assets/mannequin/audio/ && $G ssh $H "cd $R/src/mannequin/audio && timeout 160 $V check.py $R/page $R/chk $*" && mkdir -p .run/out/mq-audio-chk && eval $X --exclude "'*.wav'" $H:$R/chk/ .run/out/mq-audio-chk/;;
live|soft) # 从"已提交的版本 + 工作区的 src/mannequin"构建带人偶的真游戏，推一个、爆炎、龙卷、倒流，记下每次起声
  W=.run/w/mq-snd; tools/perf.sh snap $W src/mannequin; grep -q "'./mannequin'" $W/src/main.ts || sed -i "s#^const cost: Record#if (params.get('dummies') === '1') systems.splice(4, 0, (await import('./mannequin')).create(ctx));\\n&#" $W/src/main.ts
  (cd $W && NOPUBLIC=1 OUT=$HOME/try/$W/dist npx vite build --logLevel error) || exit 2
  if [ $c = live ]; then T=${T:-3000} $G play mq-sound assets-src/mannequin/audio/live.json $W/dist; exit; fi
  src; $G ssh $H "mkdir -p $R/game $R/pub" && $G push $H $W/dist/ $R/game/ && $G push $H public/ $R/pub/ && { $G ssh $H "cd $R/src/mannequin/audio && nice taskset -c 8-15 timeout 540 $V soft.py $R/game $R/pub live.json $R/soft"; mkdir -p .run/out/mq-sound-soft; $G pull $H $R/soft/ .run/out/mq-sound-soft/; };;
esac
