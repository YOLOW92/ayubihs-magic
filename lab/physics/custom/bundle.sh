#!/bin/bash
# 只打包（不重编 C++）。和 ../build.sh 一样取 REF 里的源码，但产物放自己的目录，免得和别的方案抢。
set -e; cd "$(dirname "$0")/../../.."; ref=${SRC:-$(cat lab/physics/REF)}; O=.run/physcustom; S=$O/src; mkdir -p $O; rm -rf $S; mkdir -p $S; if [ "$ref" = work ]; then cp -r src $S/; tag="work+$(git rev-parse --short HEAD)"; else git archive $ref src/destruction src/core src/city/layout.json | tar -x -C $S; tag=$(git rev-parse --short $ref); fi
sed "s#.run/physlab#$O#; s#export default {#export default { tsconfig: false,#" lab/physics/rolldown.config.mjs > lab/physics/custom/.rolldown.mjs
for e in ${@:-cli score}; do p=node; f=lab/physics/tools/$e.ts; case $e in tests|heap|watch) f=lab/physics/custom/$e.ts;; esac; [ $e = worker ] && { p=browser; f=lab/physics/web/worker.ts; }; TAG="$tag" P=$p IN=$f npx rolldown -c lab/physics/custom/.rolldown.mjs -o $O/$e.mjs > $O/build.log 2>&1 || { cat $O/build.log; exit 1; }; done; rm lab/physics/custom/.rolldown.mjs; echo "源码 $tag → $O"
