#!/bin/bash
# lab/threads/pool/apply.sh <源码副本>：把任务池接进一份源码（不许指向正式的工程）。接法就是这里的几步，统筹照着在 src/ 里做一遍即可
#   副本先用 tools/perf.sh snap .run/w/mc-pool 生成。网址加 ?calcprobe=1 会每帧多送一件 6000 个碎块的摆放活，只用来量收发在真游戏里花多少
set -e; cd "$HOME/try"; D=${1:?源码副本}; case $(realpath "$D") in "$PWD") echo 不许改正式的 src; exit 1;; esac; T=$D/src/core/calc; P=lab/threads; mkdir -p $T
cp $P/core/budget.ts $P/core/shared.ts $T/; for f in pool kernels; do sed "s#'../core/shared'#'./shared'#" $P/pool/$f.ts > $T/$f.ts; done
cat > $T/worker.ts <<'X'
// 计算线程的入口：页面和这里引同一张函数表
import '../hypot';
import { serve, type Port } from './pool';
import { kernels } from './kernels';
serve(self as unknown as Port, kernels);
X
cat > $T/index.ts <<'X'
// 全游戏共用的计算线程池。谁要用：在 kernels.ts 里登记函数，init 时 calc.job(函数)，每帧 send()、take()
import { createPool } from './pool'; import { kernels } from './kernels'; import { budget } from './budget';
export const B = budget(undefined, undefined, new URLSearchParams(location.search).get('threads'));
export const calc = createPool({ n: B.calc, kernels, worker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'calc' }) });
X
python3 - "$D/src/main.ts" <<'X'
import sys; p=sys.argv[1]; s=open(p).read()
if 'core/calc' in s: sys.exit() # 接过了，只更新上面那几个文件
def r(a,b):
    global s; assert s.count(a)==1,(s.count(a),a); s=s.replace(a,b)
r("import { createInput } from './core/input';\n","import { createInput } from './core/input';\nimport { calc, B } from './core/calc'; import { place } from './core/calc/kernels';\n")
r("const cost: Record<string, number> = {};","const probe = params.has('calcprobe') ? calc.job(place) : null; if (probe) for (let i = 0; i < probe.in.a.length; i++) probe.in.a[i] = probe.in.b[i] = Math.sin(i);\nconst cost: Record<string, number> = {};")
r("  kick.before();\n","  if (probe) { probe.in.k[0] = t.now % 1; probe.send(6000); }\n  kick.before();\n")
r("const a = performance.now(); ctx.render.render();","probe?.take(); const a = performance.now(); ctx.render.render();")
r("o.gl = {","o.calc = { ...B, live: calc.threads, why: calc.why, iso: self.crossOriginIsolated, probe: probe?.stats() }; o.gl = {")
open(p,'w').write(s)
X
