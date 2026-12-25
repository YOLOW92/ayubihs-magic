#!/bin/bash
# Windows 双击就能玩的压缩包：tools/win/pack.sh <打包目录> <输出 zip>
#   <打包目录> 是 tools/release.sh 打好的那种（里面有 index.html 和 assets）。只读不改
#   zip 里：Ayubihs Magic/{启动.bat, 使用说明.txt, licenses/, game/{server.ps1, www/<游戏文件>}}
set -e; [ $# = 2 ] || { sed -n 2,4p "$0"; exit 1; }
exec python3 -I - "$(dirname "$(readlink -f "$0")")" "$1" "$2" <<'P'
import os, sys, zipfile
W, D, Z = sys.argv[1:]; R = os.path.join(W, '..', '..'); T = 'Ayubihs Magic/'
if not os.path.isfile(D + '/index.html') or not os.path.isdir(D + '/assets'): sys.exit(f'{D} 不像打包目录：缺 index.html 或 assets')
# 中文 Windows 认得出的前提：.bat 纯英文、CRLF；说明和脚本带 BOM、CRLF
for f, bom in (('启动.bat', b''), ('使用说明.txt', b'\xef\xbb\xbf'), ('server.ps1', b'\xef\xbb\xbf')):
    b = open(f'{W}/{f}', 'rb').read()
    if not b.startswith(bom) or b.count(b'\n') != b.count(b'\r\n') or (not bom and not b.isascii()): sys.exit(f'{f} 的编码或换行不对')
L = [(f'{W}/启动.bat', '启动.bat'), (f'{W}/使用说明.txt', '使用说明.txt'), (f'{W}/server.ps1', 'game/server.ps1')]
L += [(f'{R}/{f}', 'licenses/' + f.removesuffix('.md') + '.txt') for f in ('LICENSE', 'NOTICE', 'LICENSE-ASSETS.md', 'CREDITS.md')]
L += [(f'{R}/licenses/{f}', 'licenses/' + f.removesuffix('.md').removesuffix('.txt') + '.txt') for f in sorted(os.listdir(R + '/licenses'))]  # 第三方许可全文
for d, ds, fs in os.walk(D):
    ds.sort(); L += [(p, 'game/www/' + os.path.relpath(p, D)) for p in (os.path.join(d, f) for f in sorted(fs) if f[0] != '.')]
os.makedirs(os.path.dirname(os.path.abspath(Z)), exist_ok=True); N = Z + '.part'; PACKED = {'.webp', '.avif', '.opus', '.png', '.jpg', '.gz', '.ktx2', '.fxz'}
try:
    with zipfile.ZipFile(N, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:  # 中文名自动带 UTF-8 标记，资源管理器认得
        for p, a in L:
            i = zipfile.ZipInfo.from_file(p, T + a); i.external_attr = 0o100644 << 16; i.compress_type = zipfile.ZIP_STORED if os.path.splitext(a)[1] in PACKED else zipfile.ZIP_DEFLATED
            b = open(p, 'rb').read()
            if a.startswith('licenses/'): b = b'\xef\xbb\xbf' + b.replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')  # 老记事本也能看
            z.writestr(i, b)
    with zipfile.ZipFile(N) as z:
        if z.testzip(): sys.exit('压缩包校验没过')
    os.replace(N, Z)
finally:
    if os.path.exists(N): os.remove(N)
print(f'打好了：{Z}（{os.path.getsize(Z) / 1e6:.0f} MB，{len(L)} 个文件）')
P
