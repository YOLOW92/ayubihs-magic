#!/bin/bash
# 打包本方案。产物在 .run/physlab-isl/（和别的方案分开，互不踩）。用法同 ../build.sh：SRC=work 改用当前工作区的 src/
set -e; cd "$(dirname "$0")/../../.."; ref=${SRC:-$(cat lab/physics/REF)}; O=.run/physlab-isl; S=$O/src; mkdir -p $O; rm -rf $S; mkdir -p $S .run/physlab/src
if [ "$ref" = work ]; then cp -r src $S/; tag="work+$(git rev-parse --short HEAD)"; else git archive $ref src/destruction src/core src/city/layout.json | tar -x -C $S; tag=$(git rev-parse --short $ref); fi
for e in ${@:-cli score prof isl probe tests web}; do
  p=node; case $e in isl) f=lab/physics/islands/worker.ts; p=neutral;; probe|tests) f=lab/physics/islands/$e.ts;; web) f=lab/physics/web/worker.ts; p=browser;; *) f=lab/physics/tools/$e.ts;; esac
  ISL=$PWD/$O TAG="$tag" P=$p IN=$f npx rolldown -c lab/physics/islands/rolldown.config.mjs -o $O/$e.mjs > $O/build.log 2>&1 || { cat $O/build.log; exit 1; }
done; echo "源码 $tag → $O"
