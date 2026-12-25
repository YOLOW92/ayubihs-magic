# 在 phys2 的 /content/rp 里跑：同一批种子各录一遍、打分、只留数。seeds.py npm=npm all=a:1 split=split:1,cluster:0 …
# 环境变量 SC 场景、SD 种子、EXA 附加参数（不缩减写 'max=6000 budget=1e9'）、J 同时几份、OUT 产物名
import json,subprocess,sys,os,statistics as st
from concurrent.futures import ThreadPoolExecutor
N='/content/destr/node';O='/content/rp/out/attr/';os.makedirs(O,exist_ok=True);os.environ['PHYSLAB']='/content/rp'
SC=os.environ.get('SC','collapse rubble').split();SD=[int(x) for x in os.environ.get('SD','1 2 3 4 7').split()];EXA=os.environ.get('EXA','').split()
def run(a):
    n,x,s,k=a;f=f'{O}{n}-{s}-{k}.rec';en='rapier' if x=='npm' else 'rapier-src'
    subprocess.run([N,'/content/rp/cli.mjs','rec',f'engine={en}',f'scene={s}',f'seed={k}','threads=1' if en=='rapier' else 'threads=2',f'out={f}']+([] if en=='rapier' else [f'x={x}'])+EXA,capture_output=True,cwd='/content/rp')
    subprocess.run([N,'/content/rp/score.mjs',f,f'json={f}.json'],capture_output=True);r=json.load(open(f+'.json'))['rows'][0]['score'];os.remove(f);os.remove(f+'.json');return (n,s),r
V=[a.split('=',1) for a in sys.argv[1:]];R={}
with ThreadPoolExecutor(int(os.environ.get('J','6'))) as p:
    for k,r in p.map(run,[(n,x,s,k) for n,x in V for s in SC for k in SD]): R.setdefault(k,[]).append({q:(v if isinstance(v,(int,float)) and v==v else 1e9) for q,v in r.items()})
K=['动能_降到百分之一_秒','凭空多出的能量_比峰值动能','穿插_该碰的_95分位_毫米','穿插_该碰的_最深_毫米','穿过去了_次','掉到地下_体数','抖动_中位_毫米每秒','堆_最高_米','堆_九成高_米','堆_体积_立方米','坡角_中位_度','坡角_九成_度','散布_中位_米','散布_九成_米','碎块_吨','体_总数']
for s in SC:
    print('##',s)
    for q in K: print(q,' | '.join(f"{n} {st.median([r[q] for r in R[(n,s)]]):.3g} [{min(r[q] for r in R[(n,s)]):.3g},{max(r[q] for r in R[(n,s)]):.3g}]" for n,_ in V))
json.dump({f'{n}/{s}':r for (n,s),r in R.items()},open(O+os.environ.get('OUT','attr')+'.json','w'),ensure_ascii=False)
