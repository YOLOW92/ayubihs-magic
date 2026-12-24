#!/bin/bash
# 全部重烤并取回（在 sim 上跑；先要跑过一次 fetch_plateau.py 和 parse_plateau.py，数据在 sim 的 /content/city/cache）
# 顺序：平面图 → 摆放表 → 近圈楼 → 地面 → 远景（要用 height.bin）→ 杂项（井盖、光斑）
cd ~/try; for f in assets-src/skyline/*.py; do tools/gpu.sh push sim $f /content/city/; done; tools/gpu.sh push sim public/assets/mat/signage.json /content/city/; tools/gpu.sh push sim public/assets/mat/signage.png /content/city/
tools/gpu.sh ssh sim 'cd /content/city && (nohup bash -c "python3 plan.py cache out && python3 build_layout.py out out/layout.json && python3 build_near.py cache out signage.json | tail -2 && python3 build_ground.py cache out && python3 build_far.py cache out && python3 build_misc.py out signage.png signage.json; echo DONE" > bake.log 2>&1 &)'
for i in $(seq 60); do sleep 6; tools/gpu.sh ssh sim 'tail -1 /content/city/bake.log' | grep -q DONE && break; done; tools/gpu.sh ssh sim 'cat /content/city/bake.log'
tools/gpu.sh pull sim /content/city/out/layout.json src/city/layout.json; for f in mark.png field.png ground.bin height.bin ground.json near.bin.gz near.json far.bin.gz far.json farground.bin farmask.png farline.png colliders.json glow.png; do tools/gpu.sh pull sim /content/city/out/$f public/assets/skyline/; done
