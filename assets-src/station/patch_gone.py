"""一次性：从提交过的 near.bin.gz（HEAD 里和现用 glow.png 配套的那份）里挑出让位的两栋楼照在地上的发光面，存成 patch_gone.json。近圈楼重烤、glow.png 换了以后，若那两栋楼的店面没变就不用重跑"""
import gzip, json, os, subprocess, sys
import numpy as np
from PIL import Image
R = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..')) + '/'; REV = sys.argv[1] if len(sys.argv) > 1 else 'a361263'; git = lambda f: subprocess.run(['git', 'show', REV + ':public/assets/skyline/' + f], cwd=R, capture_output=True, check=True).stdout
CL = json.load(open(R + 'src/station/plan.json'))['clear']; drop = lambda x, z, m=.4: any(r[0] - m <= x <= r[2] + m and r[1] - m <= z <= r[3] + m for r in CL['rects'])
near = json.loads(git('near.json')); buf = gzip.decompress(git('near.bin.gz')); sg = (np.asarray(Image.open(R + 'public/assets/mat/signage.png').convert('RGB').resize((1024, 1024), Image.BOX), float) / 255) ** 2.2; em = []
for c in near['chunks']:
    if c['key'].startswith('rest'): continue
    n = c['n']; o = c['off']; p = np.frombuffer(buf, '<u2', n * 3, o).reshape(3, n).T / 250 + np.array(c['min']); uv = np.frombuffer(buf, '<f4', n * 2, o + n * 6).reshape(2, n).T; b = np.frombuffer(buf, 'u1', n * 6, o + n * 14).reshape(6, n).T
    P = p.reshape(-1, 4, 3); U = uv.reshape(-1, 4, 2); B = b.reshape(-1, 4, 6)[:, 0]; N = np.cross(P[:, 2] - P[:, 0], P[:, 3] - P[:, 1]); A = np.linalg.norm(N, axis=1) / 2; N = N / (2 * A[:, None] + 1e-9); m = P.mean(1)
    for i in np.where((m[:, 1] <= 4) & ((B[:, 0] == 27) & (B[:, 4] > 20) if c['kind'] != 'glass' else (B[:, 0] > 0) & (m[:, 1] < 3.6)))[0]:
        if not drop(m[i, 0], m[i, 2]): continue
        if c['kind'] != 'glass': u0, v0 = U[i].min(0); u1, v1 = U[i].max(0); t = sg[int(v0 * 1024) + 1:max(int(v1 * 1024), int(v0 * 1024) + 2), int(u0 * 1024) + 1:max(int(u1 * 1024), int(u0 * 1024) + 2)]; k = t.mean((0, 1)) * A[i] * B[i, 4] / 255; em.append([*m[i], *N[i], *(k * 2.2)])
        else: k = .22 * A[i] * B[i, 5] / 255; em.append([*m[i], *N[i], k, k * .74, k * .5])
json.dump([[round(float(v), 4) for v in e] for e in em], open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'patch_gone.json'), 'w'), separators=(',', ':')); print(len(em), '个发光面')
