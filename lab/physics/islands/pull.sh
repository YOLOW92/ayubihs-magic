#!/bin/bash
# 取回 phys 上的 final 批次，出表
cd "$(dirname "$0")/../../.."; mkdir -p lab/physics/islands/results/raw/final; tools/gpu.sh pull phys /content/physlab-isl/out/final/ lab/physics/islands/results/raw/final/; python3 lab/physics/islands/table.py
