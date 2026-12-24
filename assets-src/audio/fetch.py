"""取原始素材（sim 上跑）：python fetch.py <目录>。
来源是 FSD50K 数据集（Zenodo 4060432；单段经 huggingface.co/datasets/Fhrozen/FSD50k 下载），只取元数据里许可为 CC0 的片段。
sources.json 是实际用到的清单：编号 → 标题、作者。许可以数据集元数据为准，构建前已逐条过滤。"""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
D = sys.argv[1]; os.makedirs(D, exist_ok=True); S = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sources.json')))
def dl(i):
    f = f'{D}/{i}.wav'
    if not os.path.exists(f): subprocess.run(['curl', '-sSfL', '--retry', '4', '-o', f, f"https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/main/clips/{S[i]['split']}/{i}.wav"], check=True)
with ThreadPoolExecutor(4) as e: list(e.map(dl, S))
print(len(S), '段')
