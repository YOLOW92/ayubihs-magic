#!/bin/bash
# 量体积存成 BC7 有多大：voltest.sh <xxx_v96.bin> <帧号...>，在 sim 上跑
f=$1; shift; w=$(mktemp -d); for i in "$@"; do python3 - $f $i $w <<'P'
import sys, numpy as np; from PIL import Image
v = np.memmap(sys.argv[1], np.uint8, 'r').reshape(-1, 96, 96, 96, 4)[int(sys.argv[2])]
k = np.argwhere(v[..., 0] > 2); lo, hi = k.min(0), k.max(0); print('帧', sys.argv[2], '有烟的盒子', hi-lo+1, '占', round(float(np.prod(hi-lo+1)/96**3), 3))
for z in range(96): Image.fromarray(v[z], 'RGBA').save(f'{sys.argv[3]}/{z:02d}.png', compress_level=1)
P
ktx create --format R8G8B8A8_UNORM --assign-tf linear --assign-primaries bt709 --layers 96 --encode uastc --uastc-quality 2 --uastc-rdo --uastc-rdo-l 2 --threads 4 $w/*.png $w/a.ktx2 && ktx transcode --target bc7 --zstd 18 $w/a.ktx2 $w/b.ktx2 && ls -l $w/b.ktx2 | awk '{print "BC7 加 zstd", $5/1024, "KB；不压 864 KB"}'; done; rm -rf $w
