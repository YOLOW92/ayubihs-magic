"""Cycles 预览，参数和 assets-src/buildings/preview.py 一样，只是 st_、train_st 开头的到 public/assets/station 里找。"""
import os, sys
H = os.path.dirname(os.path.abspath(__file__)); f = os.path.normpath(H + '/../buildings/preview.py'); s = open(f).read()
s = s.replace("CITY + json.load(open(CITY + name + '.json'))['glb']", "os.path.dirname(at(name)) + '/' + json.load(open(at(name)))['glb'].replace(chr(92), '/').split('/')[-1]").replace("open(CITY + name + '.json')", "open(at(name))")
s = s.replace("mats = {}\n", "mats = {}\nat = lambda n: (ROOT + '/public/assets/station/' if n.startswith(('st_', 'train_st')) else CITY) + n + '.json'\n", 1)
exec(compile(s, f, 'exec'), {'__name__': '__main__', '__file__': f})
