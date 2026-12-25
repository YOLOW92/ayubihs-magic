"""取人偶声音用到的录音（处理器机器上跑）：python fetch.py <目录>
来源同声音模块：FSD50K（Zenodo 4060432，单段经 huggingface.co/datasets/Fhrozen/FSD50k 下载），元数据写着 CC0 的才取。
sources.json 是实际用到的清单，说明都人工读过：是本人录的，没有混别人素材。"""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
D = sys.argv[1]; M = D + '/FSD50K.metadata'; os.makedirs(D, exist_ok=True);
if not os.path.exists(M): subprocess.run(f"cd '{D}' && curl -sSfL --retry 4 -o m.zip 'https://zenodo.org/records/4060432/files/FSD50K.metadata.zip?download=1' && python3 -m zipfile -e m.zip . && rm m.zip", shell=True, check=True)
S = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sources.json'))); I = {}
for sp in ('dev', 'eval'): I.update({k: (sp, v) for k, v in json.load(open(f'{M}/{sp}_clips_info_FSD50K.json')).items()})
bad = [i for i in S if 'publicdomain/zero' not in I[i][1]['license'] or I[i][1]['uploader'] != S[i]['by']]
if bad: sys.exit(f'许可或作者对不上：{bad}')
def dl(i):
    f = f'{D}/{i}.wav'
    if not os.path.exists(f): subprocess.run(['curl', '-sSfL', '--retry', '4', '-o', f, f'https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/main/clips/{I[i][0]}/{i}.wav'], check=True)
with ThreadPoolExecutor(4) as e: list(e.map(dl, S))
print(len(S), '段，许可全是 CC0')
