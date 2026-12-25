"""把 ball.py 的 npz 压成试验页要的几帧面片：python3 cards.py <npz> <像素> <输出前缀>。每帧三张：A 右左上+不透明度，B 下后前+自发光，运动矢量"""
import sys, json, numpy as np
from PIL import Image
z = np.load(sys.argv[1]); F = z['F'].astype(np.float32); px = int(sys.argv[2]); out = f'{sys.argv[3]}_c{px}'; t = z['times']; dt = np.diff(np.append(t, 2*t[-1]-t[-2])); n = F.shape[1]
if px != n: F = np.stack([np.stack([np.asarray(Image.fromarray(F[i, ..., c]).resize((px, px), Image.BOX)) for c in range(10)], -1) for i in range(len(F))])
F[..., 8:10] *= dt[:, None, None, None]; m = np.maximum(np.percentile(np.abs(F[..., 8:10][F[..., 6] > .05]), 99.7, axis=0), 1e-4); q = np.zeros((len(F), 3, px, px, 4), np.uint8); E = np.clip((np.log2(np.maximum(F[..., 7], 2**-12.))+12)/13, 0, 1); g = lambda x: (np.sqrt(np.clip(x, 0, 1))*255+.5).astype(np.uint8)
q[:, 0, ..., :3] = g(F[..., :3]); q[:, 0, ..., 3] = np.clip(F[..., 6], 0, 1)*255+.5; q[:, 1, ..., :3] = g(F[..., 3:6]); q[:, 1, ..., 3] = E*255+.5; q[:, 2, ..., :2] = np.clip(F[..., 8:10]/m, -1, 1)*127+128
q[:, :, ::-1].tofile(out+'.bin'); json.dump(dict(times=[float(x) for x in t], mv=[float(x) for x in m]), open(out+'.json', 'w')); print(out, q.shape)
