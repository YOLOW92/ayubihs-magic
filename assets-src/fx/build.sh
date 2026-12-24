#!/bin/bash
# 重做特效图集。在工程根目录跑：assets-src/fx/build.sh sim [名字:高度格数 ...]  云上后台模拟（每个 2 到 10 分钟）
#                          assets-src/fx/build.sh pack                       全部模拟完后打包压缩并取回 public/assets/fx（约 4 分钟）
# 依赖（sim 机器）：pip 装 numba scipy tbb pillow；KTX-Software 4.4.2 的 ktx 命令。看效果：/content/out/fxhi/<名字>.jpg
cd "$(dirname "$0")/../.."; C=.run/ssh_config; O=/content/out/fxhi; what=$1; shift
rsync -e "ssh -F $C" -a assets-src/fx sim:/content/try/assets-src/
case $what in
sim) [ $# = 0 ] && set -- fireA:192 fireB:192 surge:128 column:192 fire:176 firenado:192 tornado:176 dustUpA:176 dustUpB:176 steam:160
  ssh -F $C sim "mkdir -p $O; cd /content/try/assets-src/fx; export THREADS=12 NUMBA_CACHE_DIR=/tmp/nc LD_LIBRARY_PATH=/usr/local/lib NUMBA_THREADING_LAYER=tbb; nohup nice -n 10 bash -c 'for q in $*; do n=\${q%%:*}; python3 effects.py \$n \${q##*:} $O 64 > $O/\$n.log 2>&1; done' >/dev/null 2>&1 &";;
pack) ssh -F $C sim "cd /content/try/assets-src/fx && RDO=1.5 Q=2 ZSTD=20 nice -n 10 python3 pack.py $O /content/out/fxpk" && rsync -e "ssh -F $C" -a --include='*.ktx2' --include=mv.png --include=atlas.json --exclude='*' sim:/content/out/fxpk/ public/assets/fx/;;
*) sed -n 2,5p "$0";;
esac
