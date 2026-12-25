#!/bin/bash
# 把载入这套接到一份源码副本上：lab/threads/load/apply.sh <源码副本>（用 tools/perf.sh snap 生成）。三方合并，冲突留在文件里并列出来。不碰 src/
#   new=补丁的底（src.patch.base 那个提交）、补丁之后、对方现在的样子，三份合一
cd "$HOME/try" || exit 1; D=${1:?源码副本}; case $(realpath "$D") in "$PWD") echo "不许直接改工程本身"; exit 2;; esac; B=$(cat lab/threads/load/src.patch.base); T=$(mktemp -d); mkdir "$T/a" "$T/b"; git archive $B src | tee >(tar x -C "$T/b") | tar x -C "$T/a"; sleep 1; (cd "$T/b" && git init -q . && git apply -p0 "$HOME/try/lab/threads/load/src.patch") || exit 3
n=0; for f in $(grep '^diff --git' lab/threads/load/src.patch | sed 's/.* //'); do git merge-file -L 对方 -L 底 -L 载入 "$D/$f" "$T/a/$f" "$T/b/$f" || { echo "冲突 $f"; n=1; }; done; mkdir -p "$D/src/load"; cp lab/threads/load/src/*.ts lab/threads/core/budget.ts "$D/src/load/"; rm -rf "$T"; [ $n = 0 ] && echo "合好了，接着：npx tsc --noEmit -p $D；打包；lab/threads/load/pack.sh $D $D/dist"; exit $n
