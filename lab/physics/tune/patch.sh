#!/bin/bash
# 把 .run/tune/edit 里的改动存成 src.patch（knobs.ts 单独放在 src/knobs.ts）
cd "$(dirname "$0")/../../../.run/tune/edit" && git add -AN . && git diff --no-color -U1 HEAD -- src ':!src/destruction/sim/knobs.ts' > ../../../lab/physics/tune/src.patch && wc -c < ../../../lab/physics/tune/src.patch
