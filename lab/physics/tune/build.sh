#!/bin/bash
# 打包本方案。产物在 .run/tune/out/。物理线程代码取自 ../REF 那个提交，再打上 src.patch（全部开关默认关，关着时和原样逐位相同）。
#   tune/build.sh [cli score web …]     需要 .run/tune/rjs（rapier/js.sh 生成：Rapier 0.21 的 TS 外壳 + 我们编的 wasm 的胶水）
set -e; cd "$(dirname "$0")/../../.."; T=lab/physics/tune; ref=${SRC:-$(cat lab/physics/REF)}; B=$PWD/.run/tune; O=$B/out; S=$B/src; mkdir -p $O; rm -rf $S; mkdir -p $S
if [ "$ref" = work ]; then cp -r src $S/; tag="work+$(git rev-parse --short HEAD)"; else git archive $ref src/destruction src/core src/city/layout.json | tar -x -C $S; tag=$(git rev-parse --short $ref); fi
[ -f $T/src.patch ] && (cd $S && patch -s -p1 < $OLDPWD/$T/src.patch); cp $T/src/knobs.ts $S/src/destruction/sim/knobs.ts
for e in ${@:-cli score ab spike}; do
  p=node; case $e in web) f=lab/physics/web/worker.ts; p=browser;; ab|spike) f=$T/tools/$e.ts;; *) f=lab/physics/tools/$e.ts;; esac
  TUNE=$B TAG="$tag+tune" P=$p IN=$f npx rolldown -c $T/rolldown.config.mjs -o $O/$e.mjs > $O/build.log 2>&1 || { cat $O/build.log; exit 1; }
done; echo "源码 $tag → $O"
