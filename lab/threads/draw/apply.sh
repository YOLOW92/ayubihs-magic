#!/bin/bash
# 把三种画法装进一份源码副本：lab/threads/draw/apply.sh .run/w/mc-draw（副本先用 tools/perf.sh snap 生成）。
# 对 src 的改动就是下面这几处，接进正式版也只要这几处（去掉量延迟的那一句）。
set -e; cd "$HOME/try"; D=${1:?副本目录}; case "$D" in .run/w/*) ;; *) echo 只许改副本; exit 1;; esac; mkdir -p "$D/draw"; cp lab/threads/draw/*.ts "$D/draw/"
python3 - "$D" <<'P'
import sys; d=sys.argv[1]
def sub(f,a,b):
    s=open(f'{d}/{f}').read(); assert s.count(a)==1,(f,a,s.count(a)); open(f'{d}/{f}','w').write(s.replace(a,b))
sub('index.html','src="/src/main.ts"','src="/draw/entry.ts"')
# 1 开画布：有绘制线程就用它给的画布和上下文
sub('src/render/index.ts',"new THREE.WebGLRenderer({ antialias: false,","new THREE.WebGLRenderer({ ...(globalThis as { __gl?: object }).__gl, antialias: false,")
# 2 一帧的开头和结尾各说一声
sub('src/main.ts',"function frame(realDt: number) {","const GT = (globalThis as { __gl?: { context: { frameBegin(): void; frameEnd(): void } } }).__gl?.context;\nfunction frame(realDt: number) { GT?.frameBegin();")
sub('src/main.ts',"  input.endFrame();\n}","""  if (params.has('lat')) { const r = ctx.render.renderer, on = input.down('KeyB'); r.setRenderTarget(null); r.setScissorTest(true); r.setScissor(0, 0, 80, 80); const a = r.getClearAlpha(), c = r.getClearColor(new Color()); r.setClearColor(on ? 0xffffff : 0x000000, 1); r.clear(true, false, false); r.setClearColor(c, a); r.setScissorTest(false); } // 量延迟：左下角一块，按着 B 是白的
  GT?.frameEnd(); input.endFrame();\n}""")
sub('src/main.ts',"import './core/hypot';","import './core/hypot';\nimport { Color } from 'three';")
P
