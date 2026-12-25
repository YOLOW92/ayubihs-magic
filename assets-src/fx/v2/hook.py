"""给 src/fx/index.ts 开口子、给 kinds.ts 的 swept 加 export（docs/FX.md 5.2）：python3 hook.py <index.ts>。已经开过就不动"""
import sys, os
p = sys.argv[1]; s = open(p).read(); kp = os.path.join(os.path.dirname(p), 'kinds.ts'); K = open(kp).read()
if "from './v2'" in s: sys.exit(0)
def sub(s, a, b):
    assert s.count(a) == 1, f'找不到或不止一处：{a}'; return s.replace(a, b)
K = sub(K, "\nfunction swept(E: Env, i: Inst, ", "\nexport function swept(E: Env, i: Pick<Inst, 'born'>, ")
s = sub(s, "import { Rock } from './rock';", "import { Rock } from './rock';\nimport { wrap, type Claim } from './v2';")
s = sub(s, "import { DEFS, DUST, ", "import { DEFS, DUST, swept, ")
s = sub(s, "  function make(kind: FxKind, p: FxParams, delay = 0): Inst {\n", """  /** 新特效（fx2=1）接手的种类：这边只留个空壳，不求值，只给 near() 去重用 */
  let claim: Claim | null = null; const gone: Inst[] = [], ghost = (kind: FxKind, p: FxParams) => { const g = { kind, born: ctx.time.now, created: ctx.time.now, pos: [...(kind === 'lightningBolt' && p.to ? p.to : p.pos)], r: p.radius, stop: -1, fade: .01, life: 0, alive: false } as unknown as Inst; if (gone.length > 63) gone.shift(); gone.push(g); return g; };
  function make(kind: FxKind, p: FxParams, delay = 0): Inst {
    if (claim?.(kind, p, delay)) return ghost(kind, p);
""")
a = "< dist * dist) return i; } return null; }"
s = sub(s, a, "< dist * dist) return i; } for (let n = gone.length - 1; n >= 0; n--) { const i = gone[n]; if (i.kind === kind && now >= i.created && now - i.created <= within && (i.pos[0] - pos[0]) ** 2 + (i.pos[1] - pos[1]) ** 2 + (i.pos[2] - pos[2]) ** 2 < dist * dist) return i; } return null; }")
i = s.index("  return Object.assign(self, {"); j = s.index(";\n}\n", i); s = s[:i]+"  const out = "+s[i+9:j]+";\n  return ctx.params.get('fx2') === '1' ? wrap(ctx, out, { claim: f => { claim = f; }, mark: (k, q) => { ghost(k, q); }, swept: (x, z, born) => swept(E, { born }, x, z) }) : out"+s[j:]
open(p, 'w').write(s); open(kp, 'w').write(K)
