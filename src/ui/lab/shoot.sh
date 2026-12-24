#!/bin/bash
# 截界面：src/ui/lab/shoot.sh [底图.jpg]，结果在 .run/out/uilab/
cd "$HOME/try" || exit 1; D=.run/dist/uilab; BG=${1:-.run/out/first/open.jpg}; X="ssh -F .run/ssh_config"
cat > .run/uilab.config.mjs <<'P'
export default { root: process.env.HOME + '/try/src/ui/lab', base: './', publicDir: false, logLevel: 'error', build: { outDir: process.env.HOME + '/try/.run/dist/uilab', emptyOutDir: true, target: 'es2023', assetsInlineLimit: 0 } };
P
cp "$BG" src/ui/lab/bg.jpg; npx vite build -c .run/uilab.config.mjs; r=$?; cp "$BG" $D/bg.jpg; rm -f src/ui/lab/bg.jpg; [ $r = 0 ] || exit 2
$X sim 'mkdir -p /content/uilab' && rsync -e "$X" -a --delete $D/ sim:/content/uilab/dist/ && rsync -e "$X" -a src/ui/lab/shoot.py sim:/content/uilab/ && $X sim 'cd /content/uilab && rm -rf out && timeout 100 python3 shoot.py dist out'; mkdir -p .run/out/uilab; rsync -e "$X" -a sim:/content/uilab/out/ .run/out/uilab/
