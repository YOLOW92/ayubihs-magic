#!/bin/bash
# 网页版（GitHub Pages 用）：tools/site.sh <打包目录> <输出目录>。输出目录要么不存在，要么是空的
#   和打包目录是同一份构建，只读不改；网址全是相对的，放在哪个子目录下都能跑。只整理，不上传
set -eo pipefail; [ $# = 2 ] || { sed -n 2,3p "$0"; exit 2; }
R=$(dirname "$(dirname "$(readlink -f "$0")")"); D=$(realpath "$1"); mkdir -p "$2"; O=$(realpath "$2"); [ -z "$(ls -A "$O")" ] || { echo "$O 不是空的"; exit 2; }
[ -f "$D/index.html" ] && [ -f "$D/sw.js" ] || { echo "$D 不像打包目录：缺 index.html 或 sw.js"; exit 2; }
cp -aT "$D" "$O"; cd "$O"; rm -f version.txt; touch .nojekyll
# 这三张另有 AVIF，PNG 是给解不了 AVIF 的浏览器备的；别的材质只有 AVIF，那种浏览器本来就开不了
for n in signage screen window_interior; do [ -s assets/mat/$n.avif ] && rm -f assets/mat/$n.png; done
mkdir licenses; for f in LICENSE NOTICE LICENSE-ASSETS.md CREDITS.md; do cp "$R/$f" .; done; cp "$R"/licenses/* licenses/
bad=0; b=$(find . -type f -size +95M); [ -z "$b" ] || { bad=1; echo "✗ 超过 95 MB：$b"; }
n=$(du -sm --apparent-size . | cut -f1); [ "$n" -le 1000 ] || { bad=1; echo "✗ 总共 $n MB，超过 1 GB"; }
b=$(grep -nE '(src|href)="/' index.html || true); [ -z "$b" ] || { bad=1; echo "✗ 有从根目录开始的网址：$b"; }
[ $bad = 0 ] || exit 1
echo "好了：$O，$(find . -type f | wc -l) 个文件，$n MB，最大 $(find . -type f -printf '%s %p\n' | sort -rn | head -1 | awk '{printf "%.1f MB %s", $1/1048576, $2}')"
