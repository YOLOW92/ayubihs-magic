#!/bin/bash
# 在 sim 的无头 Chrome 里跑一次，验浏览器 Worker 里能跑、结果和 node 对得上，不当成绩。sim 上有别人，慢。
#   tune/web.sh 'cmd=snap&engine=tune-all&scene=clump&reps=1' [plain]     plain：不带 COOP、COEP 头
cd "$(dirname "$0")/../../.."; lab/physics/tune/build.sh web || exit 1; R=/content/tune/web; G=tools/gpu.sh; $G ssh sim "mkdir -p $R/pkg; ln -sfn /content/physlab/data $R/data"; for f in lab/physics/web/index.html lab/physics/web/serve.py; do $G push sim $f $R/; done; $G push sim .run/tune/out/web.mjs $R/worker.mjs; $G push sim .run/tune/pkg/all/rapier_wasm3d_bg.wasm $R/pkg/all.wasm
sed -n '/^\$G ssh [a-z0-9]* "cd \$R; P=/,$p' lab/physics/web/run.sh | sed '1s/ssh [a-z0-9]*/ssh sim/' > .run/tune/web-tail.sh; . .run/tune/web-tail.sh "$@"
