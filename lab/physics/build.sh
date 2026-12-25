#!/bin/bash
# 打包。用法：lab/physics/build.sh [入口…]   默认全打。产物在 .run/physlab/
# 物理线程的代码取自 REF 文件里写的那个提交，不受别人正在改的工作区影响。
#   SRC=work lab/physics/build.sh    改用当前工作区的 src/（返工后复测用）
#   SRC=<提交号>                      改用别的提交
set -e; cd "$(dirname "$0")/../.."; ref=${SRC:-$(cat lab/physics/REF)}; O=.run/physlab; S=$O/src; mkdir -p $O; rm -rf $S; mkdir -p $S
if [ "$ref" = work ]; then cp -r src $S/; tag="work+$(git rev-parse --short HEAD)"; else git archive $ref src/destruction src/core src/city/layout.json | tar -x -C $S; tag=$(git rev-parse --short $ref); fi
echo "$tag" > $O/src.tag
for e in ${@:-pack cli score prof}; do
  p=node; f=lab/physics/tools/$e.ts; [ $e = worker ] && { p=browser; f=lab/physics/web/worker.ts; }
  TAG="$tag" P=$p IN=$f npx rolldown -c lab/physics/rolldown.config.mjs -o $O/$e.mjs > $O/build.log 2>&1 || { cat $O/build.log; exit 1; }
done; echo "源码 $tag → $O"
