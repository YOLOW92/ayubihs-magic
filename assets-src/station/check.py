"""校验 public/assets/station：直接用建模组的 check.py，只是把 json 里反斜杠的 glb 换成本目录的文件名。python3 check.py [资产名...]"""
import json, os, sys, tempfile, glob, runpy
H = os.path.dirname(os.path.abspath(__file__)); D = os.path.normpath(H + '/../../public/assets/station'); names = sys.argv[1:] or sorted(os.path.basename(f)[:-5] for f in glob.glob(D + '/*.json'))
T = tempfile.mkdtemp(); names = [n for n in names if os.path.exists(f'{D}/{n}.json')]
for n in names: J = json.load(open(f'{D}/{n}.json')); J['glb'] = J['glb'].replace('\\', '/').split('/')[-1]; json.dump(J, open(f'{T}/{n}.json', 'w')); q = f'{T}/{J["glb"]}'; os.path.exists(q) or os.symlink(f'{D}/{J["glb"]}', q)
sys.argv = ['check.py', T, *names]; runpy.run_path(H + '/../buildings/check.py', run_name='__main__')
