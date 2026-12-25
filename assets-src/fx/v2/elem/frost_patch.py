"""给渲染模块的补丁：霜先从砖缝、板缝、棱边白起来，平地是冻住的薄冰加缝里的白，不是一整片白粉。只在网址带 fx2=1 时编进着色器。
python3 frost_patch.py <src/render/material.ts>   加过就不动。渲染组同意后跑一次提交即可"""
import sys
p = sys.argv[1]; s = open(p).read()
if 'FROST_AT' in s: sys.exit(0)
a = "smoothstep(1.-age,1.13-age,m.r+(z0.b-.5)*.22+(z1.r-.5)*.10)*f, rim="; assert s.count(a) == 1
b = "float cv=s*mix(mix(.64,.97,th),mix(.26,.94,th),fl);"; assert s.count(b) == 1
c = "+ DECALS)"; n = s.count(c); assert n >= 1, n
i = s.index("import"); s = s[:i] + "import { FROST_AT } from '../fx/v2/frost_glsl';\n" + s[i:]
j = s.index("const DECALS = "); k = s.index("`;", j) + 2
add = """
/** fx2=1：霜先从接缝和棱边长（特效组给的 frostAt） */
const FX2 = typeof location !== 'undefined' && new URLSearchParams(location.search).get('fx2') === '1';
const DECALS_ON = !FX2 ? DECALS : DECALS.replace('void decals(', FROST_AT + 'void decals(').replace('%s', '%s').replace('%s', '%s');""" % (a, "smoothstep(1.-age,1.24-age,m.r*.62+.16+(z0.b-.5)*.30+(z1.r-.5)*.16+frostAt(gn,nw,al))*f, rim=", b, "th=mix(th,clamp(th*1.25-.42+.60*frostAt(gn,nw,al)+.10,0.,1.),fl); float cv=s*mix(mix(.52,.97,th),mix(.08,.93,th*sqrt(th)),fl); ro=mix(ro,.10,s*fl*(1.-th)); if(fl>.5&&px<.0055){ float k=fern(M*.62,px*2.4)*smoothstep(.0055,.003,px)*s; cv=min(.96,cv+k*.55*(1.-th*.6)); th=min(1.,th+k*.45); nw=normalize(nw+T*(k-.4)*.18*s); } /* 近处看得见冻住的水长出来的枝晶 */")
s = s[:k] + add + s[k:].replace(c, "+ DECALS_ON)")
open(p, 'w').write(s); print('补上了', n)
