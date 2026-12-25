"""断口的场和几何小工具：点到三角形的距离、绕数、崩裂噪声、GLB 读取、自己的二进制包。全是 numpy + numba，不用 Blender。"""
import json, struct, math
import numpy as np, numba as nb

J = nb.njit(cache=True, fastmath=True)
@J
def h3(i, j, k, s):
    n = (i * 374761393 + j * 668265263 + k * 2147483647 + s * 974634777) & 0xffffffff
    n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff; n = ((n ^ (n >> 16)) * 2246822519) & 0xffffffff; return ((n ^ (n >> 13)) & 0xffffff) / 16777216.
@J
def vnoise(x, y, z, s):
    """平滑值噪声 0..1"""
    i, j, k = math.floor(x), math.floor(y), math.floor(z); fx, fy, fz = x - i, y - j, z - k; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz); i, j, k = int(i), int(j), int(k); r = 0.
    for a in range(2):
        for b in range(2):
            for c in range(2): r += h3(i + a, j + b, k + c, s) * (fx if a else 1 - fx) * (fy if b else 1 - fy) * (fz if c else 1 - fz)
    return r
@J
def chips(x, y, z, sc, tilt, s):
    """碎裂的小面：每个 Voronoi 格一块，各有自己的高低和倾斜。约 -1..1，格与格之间是台阶，不是揉圆的"""
    x, y, z = x * sc, y * sc, z * sc; i, j, k = int(math.floor(x)), int(math.floor(y)), int(math.floor(z)); bd = 1e9; r = 0.
    for a in range(i - 1, i + 2):
        for b in range(j - 1, j + 2):
            for c in range(k - 1, k + 2):
                px, py, pz = a + .15 + .7 * h3(a, b, c, s), b + .15 + .7 * h3(a, b, c, s + 1), c + .15 + .7 * h3(a, b, c, s + 2); d = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2
                if d < bd: bd = d; r = (h3(a, b, c, s + 3) * 2 - 1) + tilt * ((h3(a, b, c, s + 4) * 2 - 1) * (x - px) + (h3(a, b, c, s + 5) * 2 - 1) * (y - py) + (h3(a, b, c, s + 6) * 2 - 1) * (z - pz))
    return r
@J
def dtri(px, py, pz, T):
    """点到三角形距离平方（Ericson 5.1.5）"""
    ax, ay, az, bx, by, bz, cx, cy, cz = T[0, 0], T[0, 1], T[0, 2], T[1, 0], T[1, 1], T[1, 2], T[2, 0], T[2, 1], T[2, 2]
    abx, aby, abz = bx - ax, by - ay, bz - az; acx, acy, acz = cx - ax, cy - ay, cz - az; apx, apy, apz = px - ax, py - ay, pz - az
    d1 = abx * apx + aby * apy + abz * apz; d2 = acx * apx + acy * apy + acz * apz
    if d1 <= 0 and d2 <= 0: return apx * apx + apy * apy + apz * apz
    bpx, bpy, bpz = px - bx, py - by, pz - bz; d3 = abx * bpx + aby * bpy + abz * bpz; d4 = acx * bpx + acy * bpy + acz * bpz
    if d3 >= 0 and d4 <= d3: return bpx * bpx + bpy * bpy + bpz * bpz
    vc = d1 * d4 - d3 * d2
    if vc <= 0 and d1 >= 0 and d3 <= 0: v = d1 / (d1 - d3 + 1e-30); return (apx - v * abx) ** 2 + (apy - v * aby) ** 2 + (apz - v * abz) ** 2
    cpx, cpy, cpz = px - cx, py - cy, pz - cz; d5 = abx * cpx + aby * cpy + abz * cpz; d6 = acx * cpx + acy * cpy + acz * cpz
    if d6 >= 0 and d5 <= d6: return cpx * cpx + cpy * cpy + cpz * cpz
    vb = d5 * d2 - d1 * d6
    if vb <= 0 and d2 >= 0 and d6 <= 0: w = d2 / (d2 - d6 + 1e-30); return (apx - w * acx) ** 2 + (apy - w * acy) ** 2 + (apz - w * acz) ** 2
    va = d3 * d6 - d5 * d4
    if va <= 0 and (d4 - d3) >= 0 and (d5 - d6) >= 0: w = (d4 - d3) / ((d4 - d3) + (d5 - d6) + 1e-30); return (bpx - w * (cx - bx)) ** 2 + (bpy - w * (cy - by)) ** 2 + (bpz - w * (cz - bz)) ** 2
    q = 1. / (va + vb + vc + 1e-30); v, w = vb * q, vc * q; return (apx - v * abx - w * acx) ** 2 + (apy - v * aby - w * acy) ** 2 + (apz - v * abz - w * acz) ** 2
@J
def near(P, T):
    """每个点到这批三角形的最近距离和是哪一片"""
    n = len(P); D = np.empty(n); I = np.empty(n, np.int32)
    for i in range(n):
        b = 1e18; bi = -1
        for t in range(len(T)):
            d = dtri(P[i, 0], P[i, 1], P[i, 2], T[t])
            if d < b: b = d; bi = t
        D[i] = math.sqrt(b); I[i] = bi
    return D, I
@J
def wind(P, T):
    """绕数：里面约 1，外面约 0。贴合面没输出、网格不闭合时也只是平缓变小"""
    n = len(P); W = np.zeros(n)
    for i in range(n):
        s = 0.
        for t in range(len(T)):
            ax, ay, az = T[t, 0, 0] - P[i, 0], T[t, 0, 1] - P[i, 1], T[t, 0, 2] - P[i, 2]; bx, by, bz = T[t, 1, 0] - P[i, 0], T[t, 1, 1] - P[i, 1], T[t, 1, 2] - P[i, 2]; cx, cy, cz = T[t, 2, 0] - P[i, 0], T[t, 2, 1] - P[i, 1], T[t, 2, 2] - P[i, 2]
            la, lb, lc = math.sqrt(ax * ax + ay * ay + az * az), math.sqrt(bx * bx + by * by + bz * bz), math.sqrt(cx * cx + cy * cy + cz * cz)
            num = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx); den = la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb; s += math.atan2(num, den)
        W[i] = s / (2 * math.pi)
    return W
@J
def sstep(a, b, x): t = min(1., max(0., (x - a) / (b - a))); return t * t * (3 - 2 * t)
@J
def inset(P, do, k, seed, cover, amp):
    """断面从原来的切面退进去多少（米）。do 是离外表面多深；cover 是保护层厚（0 = 没有这一层），k 是整体尺度"""
    n = len(P); R = np.empty(n)
    for i in range(n):
        x, y, z = P[i, 0], P[i, 1], P[i, 2]
        # 大起伏、巴掌大的崩面、石子大的棱角
        r = .020 + amp * (.030 * (vnoise(x * 3.3, y * 3.3, z * 3.3, seed) * 2 - 1) + .019 * chips(x, y, z, 6.2, .55, seed + 11) + .0085 * chips(x, y, z, 15., .9, seed + 23))
        if r < 0: r *= .25
        if cover > 0:
            w = vnoise(x * 2.6, y * 2.6, z * 2.6, seed + 41) * .65 + vnoise(x * 7.1, y * 7.1, z * 7.1, seed + 43) * .35; w = .19 * sstep(.44, .78, w) + .020 + .016 * chips(x, y, z, 9., .6, seed + 57); r += max(0., w) * sstep(cover * 1.12 + .002, cover * .92 - .002, do[i] + .003 * (vnoise(x * 21, y * 21, z * 21, seed + 61) - .5))
        R[i] = r * k
    return R

class Glb:
    def __init__(s, path):
        f = open(path, 'rb').read(); n = struct.unpack('<I', f[12:16])[0]; s.g = json.loads(f[20:20 + n]); s.b = f[28 + n:]; s.names = {m['name']: m['primitives'][0] for m in s.g['meshes']}
    def acc(s, i):
        a = s.g['accessors'][i]; v = s.g['bufferViews'][a['bufferView']]; t = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a['componentType']]; w = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride', 0) or w * t().itemsize
        r = np.lib.stride_tricks.as_strided(np.frombuffer(s.b, t, count=((a['count'] - 1) * st + w * t().itemsize) // t().itemsize, offset=o), (a['count'], w), (st, t().itemsize)).astype(np.float64 if t != np.uint32 and t != np.uint16 else np.int64)
        if a.get('normalized'): r = r / {np.int8: 127, np.uint8: 255, np.int16: 32767, np.uint16: 65535}[t]
        return r
    def mesh(s, name):
        """每个三角形的三个角：位置、法线、贴图坐标、颜色，和层号、种子"""
        p = s.names[name]; a = p['attributes']; I = s.acc(p['indices']).reshape(-1, 3).astype(int); P, N, U, L, C = (s.acc(a[k]) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_0')); return dict(P=P[I], N=N[I], U=U[I], C=C[I], lay=np.round(L[I[:, 0], 0]).astype(int), seed=L[I[:, 0], 1])
