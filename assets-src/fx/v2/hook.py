"""给 src/fx/index.ts 开两处口子（docs/FX.md 5.2）：python3 hook.py <index.ts>。已经开过就不动"""
import sys, re
p = sys.argv[1]; s = open(p).read()
if "from './v2'" in s: sys.exit(0)
def sub(a, b):
    global s
    assert s.count(a) == 1, f'找不到或不止一处：{a}'; s = s.replace(a, b)
sub("import { Rock } from './rock';", "import { Rock } from './rock';\nimport { wrap, type Claim } from './v2';")
sub("  function make(kind: FxKind, p: FxParams, delay = 0): Inst {\n", """  /** 新特效（fx2=1）接手的种类：这边只留个空壳，不进名单 */
  let claim: Claim | null = null; const ghost = (kind: FxKind, p: FxParams) => ({ kind, born: 0, created: 0, pos: [...p.pos], r: p.radius, stop: -1, fade: .01, life: 0, alive: false }) as unknown as Inst;
  function make(kind: FxKind, p: FxParams, delay = 0): Inst {
    if (claim?.(kind, p, delay)) return ghost(kind, p);
""")
i = s.index("  return Object.assign(self, {"); j = s.index(";\n}\n", i); s = s[:i]+"  const out = "+s[i+9:j]+";\n  return ctx.params.get('fx2') === '1' ? wrap(ctx, out, f => { claim = f; }) : out"+s[j:]
open(p, 'w').write(s)
