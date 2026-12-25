#!/bin/bash
# 无头 Chrome 里的 Worker 跑一遍（sim 上），只验能不能跑、指纹和 node 一不一样。用法 custom/web.sh 'cmd=snap&engine=custom&scene=clump&reps=1&threads=8' [plain]。plain 是不带 COOP、COEP 头，验退路。先 bundle.sh worker
cd "$(dirname "$0")/../../.."; R=/content/custom/web; G=tools/gpu.sh; H=${H:-phys2}; $G ssh $H "mkdir -p $R; ln -sfn /content/physlab/data $R/data"; for f in lab/physics/web/index.html lab/physics/web/serve.py .run/physcustom/worker.mjs lab/physics/custom/web/cdp.py lab/physics/custom/web/chrome.sh; do $G push $H $f $R/; done
$G ssh $H "cd $R; T=${T:-80} bash chrome.sh '$1' $2"
