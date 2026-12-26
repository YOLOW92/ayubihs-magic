// 世界：体、形状、宽相位（按空间排好序再四四归并成树）、接触对和跨步缓存。
#pragma once
#include "collide.h"
#include "pool.h"
enum { MB = 16384, MS = 49152, MP = 1 << 17, MM = 1 << 15, HT = 1 << 18, MT = 16 };
/** 体：编号就是外面看到的号 */
struct alignas(16) Body { f4 p, q, v, w, com; float m, im, I[6], J[6], ld, ad, rad; int first, type; bool dirty, alive; };  // type 0 不动 1 会动 2 按表推着走（电车）：谁也推不动它，碰到的会被它推开
struct alignas(16) Shape { f4 h, lp, lq; float mu, e, rep, m, I[3]; u32 groups; int body, next, ext, chain, kind, hull; u16 gen; bool alive, dirty; };
struct alignas(16) Box { f4 lo, hi; };
/** 一步里解算用的体：速度、角速度、这一步里挪了多少、转了多少。0 号是不动的世界，恒为零 */ struct alignas(64) SB { f4 v, w, dp, dt; };
struct alignas(16) SX { f4 v0, w0; f4 c; float im, I[6], lk, ak; int spin; /* 转得快，陀螺力矩要按小步算 */ int kin; /* 推着走的 */ };
struct Pair { u64 key; int a, b, m; float ax[3]; u16 sa, sb; int deep; };
struct alignas(16) MPt { float la[3], lam, lb[3], sep; };
/** 一片接触，跨步留着：两边各自坐标里的点、法线、上一步的冲量 */ struct alignas(16) Mani { f4 n; float na[3], nb[3], f[3], tw, tot; int np, a, b; MPt p[4]; };
static Body B[MB]; static Shape Sh[MS]; static XF X[MS]; static Box Bx[MS]; static SB sb[MB + 1]; static SX sx[MB + 1]; static int si[MB];
static float gV[MB * 8], gP[MB * 8]; /* 和 JS 交换用 */ static int act[MB], nAct, actDirty = 1; static int freeS[MS], nFreeS, topS, freeB[MB], nFreeB, topB; static int shDyn[MS], nDyn; static u32 key[MS];
static Pair prBuf[2][MP], *pr = prBuf[0], *pr0 = prBuf[1]; static Mani maBuf[2][MM], *ma = maBuf[0], *ma0 = maBuf[1]; static int table[HT], tmask; static int nPr, nPr0, nMa, nMa0; static Line aPr, aMa;
static float gDt, gG = -9.81f; /** 装不下丢掉的个数，重来时清零：接触片、候选对（每步都算）、体、形状、凸包变盒子、绳 */ enum { L_MA, L_PR, L_BODY, L_SHAPE, L_HULL, L_ROPE, L_N }; static int gLost[L_N]; INL void lose(int k, int n = 1) { gLost[k] += n; }
/** 每块（一小撮形状）找到的对放在哪；want 要几片接触，m0 到 m1 是重排时分给它的位置，lost 单块就装不下的对 */ struct Chunk { int at, n, want, m0, m1, lost; }; static Chunk ck[MS]; static int nCk; struct Range { int cls, from, to; }; static Range rg[MS];

// ———— 树：先按格子次序排，再每四个并一个包围盒，一层层上去。不用指针，建一遍几十微秒 ————
struct alignas(16) N4 { f4 lx, hx, ly, hy, lz, hz; };
struct Tree { int n, lv; const int* item; N4* lev[9]; };
static N4 nodes[MS]; static int nNodes; static N4 nodesS[2][MS]; static int nNodesS[2]; static int itemS[2][MS]; static Tree tD[3], tS[2][3]; static int cntD[4], stDirty[2] = {1, 1}; static int nCont[MS];
INL int cls(f4 e) { float m = maxF(e[0], maxF(e[1], e[2])); return m < 0.9f ? 0 : m < 3.5f ? 1 : 2; }
static u32 spread(u32 v) { v &= 0x3ff; v = (v | v << 16) & 0x030000ff; v = (v | v << 8) & 0x0300f00f; v = (v | v << 4) & 0x030c30c3; v = (v | v << 2) & 0x09249249; return v; }
/** 高两位是大小档，低三十位是空间次序（半米或一米一格，1024 格，整条街不会绕回来） */ INL u32 cell(f4 lo, f4 hi, int c) { f4 m = (lo + hi) * S(c == 0 ? 1.f : 0.5f); int x = (int)(m[0] + 512.f), y = (int)(m[1] + 64.f), z = (int)(m[2] + 512.f); return (u32)c << 30 | spread(x) | spread(z) << 1 | spread(y) << 2; }
static int tmpI[MS]; static u32 tmpK[MS];
static void sortKeys(int* id, u32* k, int n, int* tmpI = ::tmpI, u32* tmpK = ::tmpK) { u32 h[3][2048]; memset(h, 0, sizeof h); for (int i = 0; i < n; i++) { h[0][k[i] & 2047]++; h[1][k[i] >> 11 & 2047]++; h[2][k[i] >> 22]++; } for (auto& r : h) { u32 a = 0; for (u32& v : r) { u32 x = v; v = a; a += x; } } auto pass = [&](const int* i0, const u32* k0, int* i1, u32* k1, u32* r, int sh) { for (int i = 0; i < n; i++) { u32 o = r[k0[i] >> sh & 2047]++; i1[o] = i0[i]; k1[o] = k0[i]; } }; pass(id, k, tmpI, tmpK, h[0], 0); pass(tmpI, tmpK, id, k, h[1], 11); pass(id, k, tmpI, tmpK, h[2], 22); memcpy(id, tmpI, n * 4); memcpy(k, tmpK, n * 4); }
static void build(Tree& t, const int* it, int n, N4* pool, int& used) {
  t.n = n; t.item = it; t.lv = 0; if (!n) return; int c = (n + 3) >> 2; N4* L = t.lev[0] = pool + used; used += c; const f4 big = S(1e30f);
  for (int i = 0; i < c; i++) { f4 a[4], b[4]; for (int k = 0; k < 4; k++) { int j = i * 4 + k; if (j < n) { a[k] = Bx[it[j]].lo; b[k] = Bx[it[j]].hi; } else { a[k] = big; b[k] = -big; } } tr4(a[0], a[1], a[2], a[3]); tr4(b[0], b[1], b[2], b[3]); L[i] = {a[0], b[0], a[1], b[1], a[2], b[2]}; }
  t.lv = 1; while (c > 1) { int m = (c + 3) >> 2; N4* U = t.lev[t.lv++] = pool + used; used += m; auto lo = [](f4 v) { v = vmin(v, SH(v, 2, 3, 0, 1)); return minF(v[0], v[1]); }; auto hi = [](f4 v) { v = vmax(v, SH(v, 2, 3, 0, 1)); return maxF(v[0], v[1]); };
    for (int i = 0; i < m; i++) { N4 u = {big, -big, big, -big, big, -big}; for (int k = 0; k < 4 && i * 4 + k < c; k++) { const N4& q = L[i * 4 + k]; u.lx[k] = lo(q.lx); u.hx[k] = hi(q.hx); u.ly[k] = lo(q.ly); u.hy[k] = hi(q.hy); u.lz[k] = lo(q.lz); u.hz[k] = hi(q.hz); } U[i] = u; } L = U; c = m; }
}
#ifdef COUNT
static int gVis[9]; static int gWh;
#define VIS gVis[gWh]++;
#else
#define VIS
#endif
/** 一次问四个挨着的形状（排序后相邻的本来就近）：上层拿它们合起来的大盒子走，到叶子再逐个比。self：问的就是自己那棵树，一对只报一次 */
struct Four { int n, first; f4 q[4][6]; f4 u[6]; }; 
INL void four(Four& F, const int* it, int first, int n) { F.n = n; F.first = first; f4 lo = S(1e30f), hi = S(-1e30f); for (int i = 0; i < n; i++) { const Box& b = Bx[it[first + i]]; lo = vmin(lo, b.lo); hi = vmax(hi, b.hi); for (int k = 0; k < 3; k++) { F.q[i][k * 2] = S(b.lo[k]); F.q[i][k * 2 + 1] = S(b.hi[k]); } } for (int k = 0; k < 3; k++) { F.u[k * 2] = S(lo[k]); F.u[k * 2 + 1] = S(hi[k]); } }
INL int over(const N4& b, const f4* q) { return bits((b.lx <= q[1]) & (b.hx >= q[0]) & (b.ly <= q[3]) & (b.hy >= q[2]) & (b.lz <= q[5]) & (b.hz >= q[4])); }
template <class F> INL void query(const Tree& t, const Four& q, bool self, F f) {
  if (!t.n) return; int st[64], n = 0; st[n++] = (t.lv - 1) << 24;
  while (n) { VIS const int s = st[--n], lv = s >> 24, i = s & 0xffffff; const N4& b = t.lev[lv][i]; if (lv) { int m = over(b, q.u); while (m) { const int j = i * 4 + __builtin_ctz(m); m &= m - 1; if (!self || (((j + 1) << (2 * lv)) - 1) > q.first) st[n++] = (lv - 1) << 24 | j; } continue; }
    for (int k = 0; k < q.n; k++) { int m = over(b, q.q[k]); while (m) { const int j = i * 4 + __builtin_ctz(m); m &= m - 1; if (!self || j > q.first + k) f(k, t.item[j]); } } }
}

// ———— 建、删、改 ————
static void shapeWorld(int i, const M3& R, f4 p) { // 形状在世界里的位姿和包围盒（不带余量）
  Shape& s = Sh[i]; XF& x = X[i]; x.r = mat(s.lq); if (s.body >= 0) { x.c = p + mul(R, s.lp); x.r = {mul(R, x.r.x), mul(R, x.r.y), mul(R, x.r.z)}; } else x.c = s.lp; x.h = s.h; x.kind = s.kind; x.hull = s.hull; f4 e;
  if (s.kind == 2) e = V(s.h[0], s.h[0], s.h[0]); else if (s.kind == 1) { const Hull& h = gHull[s.hull]; f4 lo, hi; for (int k = 0; k < 3; k++) { f4 d = V(x.r.x[k], x.r.y[k], x.r.z[k]); float a, b; support(h, d, a); support(h, -d, b); hi[k] = a; lo[k] = -b; } Bx[i] = {x.c + lo, x.c + hi}; return; }
  else e = vabs(x.r.x) * S(s.h[0]) + vabs(x.r.y) * S(s.h[1]) + vabs(x.r.z) * S(s.h[2]); Bx[i] = {x.c - e, x.c + e};
}
INL M3 bodyR(const Body& b) { return mat(b.q); }
/** 哪一批不动的形状：0 永远不变的地面和挡体，1 楼上的件、停稳的碎块（常增删） */ static int stSet(const Shape& s) { return s.body < 0 && s.chain >= 0 ? 0 : 1; }
static int stList[2][MS], nSt[2]; static int stPos[MS];
static void stAdd(int i) { int k = stSet(Sh[i]); stPos[i] = nSt[k]; stList[k][nSt[k]++] = i; stDirty[k] = 1; }
static void stDel(int i) { int k = stSet(Sh[i]), p = stPos[i]; if (p < 0) return; int l = stList[k][--nSt[k]]; stList[k][p] = l; stPos[l] = p; stPos[i] = -1; stDirty[k] = 1; }
static bool isStatic(const Shape& s) { return s.body < 0 || B[s.body].type == 0; }
static void massOf(int i) { // 各形状合起来的质量、质心、惯量
  Body& b = B[i]; b.dirty = false; float m = 0; f4 c = S(0); for (int s = b.first; s >= 0; s = Sh[s].next) { m += Sh[s].m; c += Sh[s].lp * S(Sh[s].m); } b.m = m; c = m > 0 ? c * S(1 / m) : S(0); c[3] = 0; float J[6] = {0, 0, 0, 0, 0, 0}; float rad = 0; // xx yy zz xy xz yz
  for (int s = b.first; s >= 0; s = Sh[s].next) { Shape& q = Sh[s]; M3 R = mat(q.lq); f4 d = q.lp - c; float dd = dot(d, d); const f4* r = &R.x; auto at = [&](int x, int y) { float v = 0; for (int k = 0; k < 3; k++) v += r[k][x] * r[k][y] * q.I[k]; return v + q.m * ((x == y ? dd : 0) - d[x] * d[y]); }; J[0] += at(0, 0); J[1] += at(1, 1); J[2] += at(2, 2); J[3] += at(0, 1); J[4] += at(0, 2); J[5] += at(1, 2); rad = maxF(rad, len(d) + len(q.kind == 2 ? V(q.h[0], 0, 0) : q.h)); }
  b.com = c; b.rad = rad; b.im = m > 0 ? 1 / m : 0; for (int k = 0; k < 6; k++) b.J[k] = J[k]; float a = J[0], e = J[1], f = J[2], x = J[3], y = J[4], z = J[5], A = e * f - z * z, D = y * z - x * f, E = x * z - e * y, det = a * A + x * D + y * E; if (!(det > 1e-20f)) { for (float& v : b.I) v = 0; return; } det = 1 / det; b.I[0] = A * det; b.I[1] = (a * f - y * y) * det; b.I[2] = (a * e - x * x) * det; b.I[3] = D * det; b.I[4] = E * det; b.I[5] = (x * y - a * z) * det;
}
