#!/bin/bash
# 塌落形状连拍（软件渲染，不占显卡）：A=zakkyo_a src/destruction/test/shot.sh <打法> [张数] [间隔] [机位] → .run/destr/shot-<楼>-<打法>-<机位>.jpg
cd "$(dirname "$0")/../../.."; m=${1:-half}; c=${4:-iso}; T=${T:-170} src/destruction/test/run.sh shot "$m" "${2:-12}" "${3:-0.5}" "$c" || exit 1
o=shot-${A:-test}-$m-$c; tools/gpu.sh ssh sim "cat /content/destr/$o.ppm" > .run/destr/$o.ppm && python3 -c "from PIL import Image; import sys; Image.open(sys.argv[1]).save(sys.argv[2],quality=80)" .run/destr/$o.ppm .run/destr/$o.jpg && rm .run/destr/$o.ppm && echo "$PWD/.run/destr/$o.jpg"
