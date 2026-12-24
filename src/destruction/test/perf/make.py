#!/usr/bin/env python3
"""把 probe.js 和几段场景拼成 tools/gpu.sh play 用的 JSON：python3 make.py 场景.json > out.json
场景里 {"probe":1} 会换成注入探针的 eval；{"run":"名字","js":"...","tail":秒} = 开始计时、跑 js、再等 tail 秒、出报告。"""
import json,sys,os
s=json.load(open(sys.argv[1])); P=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'probe.js')).read(); o=[]
for t in s['steps']:
    if 'probe' in t: o.append({'eval':P+';1'})
    elif 'run' in t: o.append({'eval':'(async()=>{const p=__probe;p.start();'+t.get('js','')+';await p.wait('+str(t.get('tail',6))+');return JSON.stringify(p.report('+json.dumps(t['run'])+','+str(t.get('top',14))+'))})()'})
    elif 'nodraw' in t: o.append({'eval':'(()=>{const r=__game.ctx.render;__game.stepMode(true);window.__rr??=r.render;r.render=()=>{};return 1})()'})
    elif 'draw' in t: o+=[{'eval':'(()=>{__game.ctx.render.render=window.__rr;return 1})()'},{'step':t['draw'] if t['draw']>.05 else .2}]
    else: o.append(t)
s['steps']=o; json.dump(s,sys.stdout,ensure_ascii=False)
