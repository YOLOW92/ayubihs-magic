#!/bin/bash
# 取回 scores.sh 的一批：tune/pullscores.sh <批名>
cd "$(dirname "$0")/../../.."; mkdir -p .run/tune/s; tools/gpu.sh ssh phys2 "cd /content/tune/lab/out/s; tar cz $1" > .run/tune/x.tgz; rm -rf .run/tune/s/$1; tar xzf .run/tune/x.tgz -C .run/tune/s/; ls .run/tune/s/$1/*.json | wc -l; ls .run/tune/s/$1/done 2>/dev/null; wc -l < .run/tune/s/$1/list; cat .run/tune/s/$1/err | head -5
