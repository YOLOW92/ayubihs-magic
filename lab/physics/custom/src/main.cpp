// 一步的流程和给 JS 的接口。
#include "solve.h"
extern "C" __attribute__((import_module("env"), import_name("now"))) double now();
#define EX(n) extern "C" __attribute__((export_name(#n))) 
static float P_reuse = 1, P_gap = 0.008f; static int P_relax = 1, P_fric = 2; /* 每隔几小步多扫一遍摩擦，0 不扫 */
enum { GB = 32 }; static const float DEEP = 0.03f;
/** 被从相反两边夹住、一边插进去三厘米以上、另一边一厘米以上的体：现实里不可能的位置（碎块直接生在墙和大块中间，或者场景里不动的件自己就互相重叠）。真解不出来，只会越挤越狠，一边一松就崩飞、穿墙，所以只给这种体限速：一步里最多比原来快 1.6 米每秒，和游戏里已有的那条一样。两件都会动时只管轻的那件 */ INL int deepOf(float s) { return s < -DEEP ? 2 : s < -0.01f; }
static f4 jamN[MB + 1]; static u8 jam[MB + 1], jamD[MB + 1]; static float jamV[MB + 1];
static float P_gyro = 1;
/** 陀螺力矩：不受力时该不变的是角动量，不是角速度，所以薄板细杆在空中会晃着翻。在体自己的坐标里走一步隐式中点（牛顿两遍），转动动能和角动量大小都守恒；没解准时把多出来的动能削掉，转多快都不会越转越猛。慢的每步算一次，每秒转过 6 弧度的每小步算一次 */
static f4 gyro(const Body& b, const M3& R, f4 w, float h) {
  const float* J = b.J; auto mulJ = [&](f4 v) { return V(J[0] * v[0] + J[3] * v[1] + J[4] * v[2], J[3] * v[0] + J[1] * v[1] + J[5] * v[2], J[4] * v[0] + J[5] * v[1] + J[2] * v[2]); };
  const f4 o = tmul(R, w); f4 x = o, Lo = mulJ(o);
  for (int it = 0; it < 2; it++) { const f4 L = mulJ(x), F = (L - Lo) * S(2) + cross(x, L) * S(h); // 2J(x-o) + h x×Jx = 0
    const f4 e[3] = {V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)}; f4 c[3]; for (int k = 0; k < 3; k++) { const f4 q = mulJ(e[k]); c[k] = q * S(2) + (cross(x, q) + cross(e[k], L)) * S(h); }
    const f4 a = cross(c[1], c[2]); const float det = dot(c[0], a); if (!(absF(det) > 1e-30f)) return w; const float id = 1 / det; x -= V(dot(F, a), dot(c[0], cross(F, c[2])), dot(c[0], cross(c[1], F))) * S(id); }
  f4 n = x * S(2) - o; const float E0 = dot(o, Lo), E1 = dot(n, mulJ(n)); if (!(E1 < 1e30f)) return w; if (E1 > E0) n = n * S(sqrtF(E0 / E1)); n = mul(R, n); n[3] = 0; return n;
}
static const f4 ZERO4 = {0, 0, 0, 0}; static double tm[12]; static int gStep; static float io[1 << 17]; 
static void bodyBlk(int blk, int) {
  for (int k = blk * GB, e = minI(nAct, k + GB); k < e; k++) {
    Body& b = B[act[k]]; if (!(dot(b.v, b.v) + dot(b.w, b.w) < 1e12f)) b.v = b.w = ZERO4; /* 速度是坏数或无穷大：当成停着，不然一步就传给挨着的整摞 */ const M3 R = bodyR(b); SB& s = sb[k + 1]; SX& x = sx[k + 1]; x.c = b.p + mul(R, b.com); x.im = b.im; x.kin = b.type == 2; s.v = b.v; const float ww = P_gyro != 0 ? dot(b.w, b.w) : 0; x.spin = ww > 36; s.w = ww > 0.01f && !x.spin ? gyro(b, R, b.w, gDt) : b.w; s.dp = s.dt = S(0); jam[k + 1] = 0; jamV[k + 1] = len(b.v) + 1.6f; const float* I = b.I; const f4 a = R.x * S(I[0]) + R.y * S(I[3]) + R.z * S(I[4]), c = R.x * S(I[3]) + R.y * S(I[1]) + R.z * S(I[5]), d = R.x * S(I[4]) + R.y * S(I[5]) + R.z * S(I[2]); auto el = [&](int i, int j) { return a[i] * R.x[j] + c[i] * R.y[j] + d[i] * R.z[j]; }; x.I[0] = el(0, 0); x.I[1] = el(1, 1); x.I[2] = el(2, 2); x.I[3] = el(0, 1); x.I[4] = el(0, 2); x.I[5] = el(1, 2); x.lk = 1 / (1 + gH * b.ld); x.ak = 1 / (1 + gH * b.ad); if (x.kin) { x.im = 0; for (float& u : x.I) u = 0; x.lk = x.ak = 1; x.spin = 0; s.w = ZERO4; }
    const f4 mv = b.v * S(gDt) + V(0, gG * gDt * gDt, 0); const float wr = len(b.w) * gDt; for (int i = b.first; i >= 0; i = Sh[i].next) { shapeWorld(i, R, b.p); Box& q = Bx[i]; const float g = 0.01f + minF(wr * len(X[i].c - x.c) + minF(wr, 1) * len(X[i].h), 1.5f); q.lo = q.lo + vmin(mv, S(0)) - S(g); q.hi = q.hi + vmax(mv, S(0)) + S(g); const f4 e = (q.hi - q.lo) * S(0.5f); key[i] = cell(q.lo, q.hi, cls(e)); }
  }
}
INL int find(u64 k) { if (!tmask) return -1; for (u32 h = (u32)((k * 0x9E3779B97F4A7C15ull) >> 40);; h++) { int i = table[h & tmask]; if (!i) return -1; if (pr0[i - 1].key == k) return i - 1; } }
static void hashBlk(int c, int) { for (int k = ck[c].at, e = k + ck[c].n; k < e; k++) for (u32 h = (u32)((pr[k].key * 0x9E3779B97F4A7C15ull) >> 40);; h++) { int* t = &table[h & tmask]; if (__atomic_load_n(t, __ATOMIC_RELAXED)) continue; int z = 0; if (__atomic_compare_exchange_n(t, &z, k + 1, false, __ATOMIC_RELAXED, __ATOMIC_RELAXED)) break; } }
static int maPage[MT][2 * 8], gPlan; // 每条线程一次领 32 片接触的位置。第三个数是这一块要了几片，丢了的也算
INL int newMani(int tid) { int* g = maPage[tid]; g[2]++; if (g[0] == g[1]) { if (gPlan) return -1; g[0] = (int)ADD(aMa, 32); g[1] = g[0] + 32; if (g[1] > MM) { g[1] = g[0]; return -1; } } return g[0]++; }
#ifdef COUNT // 查账：盒盒、带凸包、球，各多少对、多少毫秒、多少碰上；接着用上次的多少
static double cT[4]; static int cN[4], cH[4], cR;
#define CNT(k, x) { double t = now(); x; cT[k] += now() - t; cN[k]++; cH[k] += r.np > 0; }
EX(count) double count(int k) { if (k > 12) { double v = gVis[k - 13]; gVis[k - 13] = 0; return v; } double v = k < 4 ? cT[k] : k < 8 ? cN[k - 4] : k < 12 ? cH[k - 8] : cR; if (k < 4) cT[k] = 0; else if (k < 8) cN[k - 4] = 0; else if (k < 12) cH[k - 8] = 0; else cR = 0; return v; }
#else
#define CNT(k, x) x;
#endif
static bool collide(Pair& p, int tid) {
  const Shape &A = Sh[p.a], &Q = Sh[p.b]; const int a = A.body < 0 ? 0 : si[A.body], b = Q.body < 0 ? 0 : si[Q.body]; const XF &xa = X[p.a], &xb = X[p.b]; const f4 va = sb[a].v, vb = sb[b].v, wa = sb[a].w, wb = sb[b].w, ca = sx[a].c, cb = sx[b].c;
  const int o = find(p.key); const Pair* old = o >= 0 ? &pr0[o] : nullptr; const Mani* was = old && old->m >= 0 ? &ma0[old->m] : nullptr; p.ax[0] = p.ax[1] = p.ax[2] = 0; if (old) for (int k = 0; k < 3; k++) p.ax[k] = old->ax[k]; p.m = -1; p.deep = 0; p.sa = a; p.sb = b;
  auto closing = [&](f4 x, f4 n) { return -dot(vb + cross(wb, x - cb) - va - cross(wa, x - ca), n) * gDt; };
  if (P_reuse && was && was->np >= 3) { // 两件东西的相对位置几乎没变：上次的接触点直接接着用，只重算间距
    const f4 n = mul(xa.r, L3(was->na)), n2 = mul(xb.r, L3(was->nb)); if (dot(n, n2) > 1 - 2e-6f) { Mani t = *was; bool ok = true; t.n = n; t.tot = 0; for (int k = 0; k < t.np && ok; k++) { MPt& q = t.p[k]; const f4 A1 = xa.c + mul(xa.r, L3(q.la)), B1 = xb.c + mul(xb.r, L3(q.lb)), d = B1 - A1; const float s = dot(d, n); const f4 r = d - n * S(s); if (dot(r, r) > 1e-6f || s > P_gap) ok = false; q.sep = s; } if (ok) { int m = newMani(tid); if (m < 0) return false; for (int k = 0; k < t.np; k++) p.deep = maxI(p.deep, deepOf(t.p[k].sep)); ma[m] = t; p.m = m;
#ifdef COUNT
      cR++;
#endif
      return true; } }
  }
  const float sp = len(vb - va) + (a ? len(wa) * B[A.body].rad : 0) + (b ? len(wb) * B[Q.body].rad : 0), margin = 0.01f + sp * gDt; Out r; r.ax[0] = p.ax[0]; r.ax[1] = p.ax[1]; r.ax[2] = p.ax[2]; r.np = 0;
  if (xa.kind == 0 && xb.kind == 0) { CNT(0, boxBox(xa, xb, margin, r)) } else if (xa.kind == 2 || xb.kind == 2) { const bool f = xa.kind != 2; const XF &u = f ? xb : xa, &v = f ? xa : xb; const Hull* H = v.kind == 1 ? &gHull[v.hull] : nullptr; CNT(2, ballAny(u, v, H, margin, r)) if (r.np) ballSweep(u, v, H, (f ? vb - va : va - vb) * S(gDt), r); if (f) { r.n = -r.n; f4 t = r.a[0]; r.a[0] = r.b[0]; r.b[0] = t; } } else { Hull h; const Hull *ha = &h, *hb = &h; if (xa.kind == 1) ha = &gHull[xa.hull]; else boxHull(h, xa.h); if (xb.kind == 1) hb = &gHull[xb.hull]; else boxHull(h, xb.h); CNT(1, polyPoly(xa, *ha, xb, *hb, margin, r)) }
  p.ax[0] = r.ax[0]; p.ax[1] = r.ax[1]; p.ax[2] = r.ax[2]; if (!r.np) return false; int c = 0; for (int k = 0; k < r.np; k++) if (r.sep[k] < P_gap + maxF(0, closing((r.a[k] + r.b[k]) * S(0.5f), r.n))) { r.a[c] = r.a[k]; r.b[c] = r.b[k]; r.sep[c++] = r.sep[k]; } if (!c) return false;
  const int m = newMani(tid); if (m < 0) return false; Mani& M = ma[m]; M.a = p.a; M.b = p.b; M.np = c; M.n = r.n; M.n[3] = 0; const f4 na = tmul(xa.r, r.n), nb = tmul(xb.r, r.n); M.tw = M.tot = 0; for (int k = 0; k < 3; k++) { M.na[k] = na[k]; M.nb[k] = nb[k]; M.f[k] = 0; } int used = 0; float got = 0;
  for (int k = 0; k < c; k++) { MPt& q = M.p[k]; const f4 la = tmul(xa.r, r.a[k] - xa.c), lb = tmul(xb.r, r.b[k] - xb.c); for (int i = 0; i < 3; i++) { q.la[i] = la[i]; q.lb[i] = lb[i]; } q.sep = r.sep[k]; p.deep = maxI(p.deep, deepOf(q.sep)); q.lam = 0; if (was) { int at = -1; float best = 0.0025f; for (int i = 0; i < was->np; i++) if (!(used >> i & 1)) { const f4 u = la - L3(was->p[i].la), v = lb - L3(was->p[i].lb); const float d = minF(dot(u, u), dot(v, v)); if (d < best) { best = d; at = i; } } if (at >= 0) { used |= 1 << at; q.lam = was->p[at].lam; got += q.lam; } } }
  if (was) { float all = 0; for (int k = 0; k < was->np; k++) all += was->p[k].lam; int fresh = 0; for (int k = 0; k < c; k++) fresh += M.p[k].lam == 0; const float rest = all - got; if (rest > 0) for (int k = 0; k < c; k++) if (!fresh || M.p[k].lam == 0) M.p[k].lam += rest / (fresh ? fresh : c); got = all; } // 接触点换了一批：原来的总力分给新的点。不然夹紧的东西一边突然松了劲，会被另一边崩飞
  if (was && got > 0) { for (int k = 0; k < 3; k++) M.f[k] = was->f[k]; M.tw = was->tw; } p.m = m; return true;
}
static void detect(int c, int tid) {
  static int raw[MT][8192]; int* L = raw[tid]; int n = 0, lost = 0; int* pg = maPage[tid]; pg[2] = 0; if (gPlan) { pg[0] = ck[c].m0; pg[1] = ck[c].m1; } const Range& r = rg[c]; const Tree& t = tD[r.cls];
#ifdef COUNT
  double tq = now();
#endif
  for (int g = r.from; g < r.to; g += 4) { Four q; four(q, t.item, g, minI(4, r.to - g)); const Shape* W[4]; for (int k = 0; k < q.n; k++) W[k] = &Sh[t.item[g + k]];
    auto hit = [&](int k, int j) { const Shape &s = *W[k], &z = Sh[j]; if (z.body == s.body || (B[s.body].type == 2 && (z.body < 0 || B[z.body].type != 1)) || !((s.groups >> 16) & z.groups & 0xffff) || !((z.groups >> 16) & s.groups & 0xffff)) return; if (n < 8190) { L[n++] = t.item[g + k]; L[n++] = j; } else lost++; };
#ifdef COUNT
#define WH(x) gWh = x;
#else
#define WH(x)
#endif
    WH(r.cls) query(t, q, true, hit); for (int o = r.cls + 1; o < 3; o++) { WH(o) query(tD[o], q, false, hit); } for (int u = 0; u < 2; u++) for (int o = 0; o < 3; o++) { WH(3 + u * 3 + o) query(tS[u][o], q, false, hit); } }
#ifdef COUNT
  cT[3] += now() - tq; cN[3] += r.to - r.from;
#endif
  n >>= 1; int at; if (gPlan) { at = ck[c].at; n = ck[c].n; } else { at = (int)ADD(aPr, n); ck[c] = {at, n, 0, 0, 0, lost}; if (at + n > MP) return; } for (int k = 0; k < n; k++) { int a = L[k * 2], b = L[k * 2 + 1]; if (a > b) { int x = a; a = b; b = x; } Pair& p = pr[at + k]; p.a = a; p.b = b; p.key = (u64)(a | (u32)Sh[a].gen << 16) << 32 | (u32)(b | (u32)Sh[b].gen << 16); collide(p, tid); } ck[c].want = pg[2];
}
/** 找对、算接触。装得下就一遍过，先到先得；装不下时谁先到看线程快慢，所以按固定次序分好位置重走一遍：从最后一块往前分（大件先分到），丢的总是最前头的小件，几条线程都一样 */
static void detectAll() {
  gPlan = 0; run(detect, nCk); int o = (int)LD(aPr); for (int c = 0; c < nCk; c++) if (ck[c].lost) lose(L_PR, ck[c].lost);
  if (o > MP) { o = 0; for (int c = nCk; c--;) { Chunk& k = ck[c]; const int n = minI(k.n, MP - o); if (n < k.n) lose(L_PR, k.n - n); k.at = o; k.n = n; k.m0 = k.m1 = 0; o += n; } gPlan = 1; run(detect, nCk); /* 这一遍只为数清各块要几片 */ }
  nPr = o; nMa = (int)LD(aMa); if (!gPlan && nMa <= MM) return;
  o = 0; for (int c = nCk; c--;) { Chunk& k = ck[c]; const int n = minI(k.want, MM - o); if (n < k.want) lose(L_MA, k.want - n); k.m0 = o; k.m1 = o += n; } gPlan = 1; run(detect, nCk); nMa = o;
}
// 分区：把动体按空间次序切成几十份，两头都在同一份里的接触（多半都是，挨着地面的全算）由一条线程从头解到尾，中间不用等别人；跨份的换一种切法再分，切三次还剩下的很少，主线程自己解。
// 份数只看动体多少、不看有几条线程，所以线程数变了结果也不变。一份之内再挑互不相干的四片接触拼成一组，四宽一起算。
enum { NG = 4, NP = 64 }; static u8 pid[NG][MB + 1]; static int gPB, gParts;
static void partBlk(int g, int) { static int id[NG][MB], t1[NG][MB]; static u32 k[NG][MB], t2[NG][MB]; g++; const f4 off = g == 1 ? V(5.3f, 2.9f, 6.1f) : g == 2 ? V(10.9f, 5.3f, 2.7f) : V(2.6f, 1.1f, 11.7f); for (int i = 0; i < nAct; i++) { id[g][i] = i + 1; const f4 q = B[act[i]].p + off; const int x = (int)(q[0] * 4 + 512.f), y = (int)(q[1] * 4 + 64.f), z = (int)(q[2] * 4 + 512.f); k[g][i] = spread(x) | spread(z) << 1 | spread(y) << 2; } sortKeys(id[g], k[g], nAct, t1[g], t2[g]); for (int i = 0; i < nAct; i++) pid[g][id[g][i]] = i / (gPB * (g + 1)); /* 越往后剩的越少，份切大点，漏得更少 */ }
static void parts() { gPB = maxI(24, (nAct + 47) / 48); gParts = (nAct + gPB - 1) / gPB; for (int i = 0; i < nAct; i++) pid[0][i + 1] = i / gPB; run(partBlk, NG - 1); }
struct Bucket { int at, n, c0, nc; }; static Bucket bk[NG * NP + 1]; static int ta[MM], tb[MM], order_[NG][NP]; 
static void pack(int q, int tid) { // 一份里的接触拼组：先动对动、后挨着不动东西的；点数相近的凑一起
  static u16 last[MT][MB + 1]; static int tmp[MT][MM]; u16* L = last[tid]; Bucket& b = bk[q]; b.nc = 0; if (!b.n) return; int h[9] = {0}; auto kind = [&](int i) { const int k = tList[i]; return (ta[k] && tb[k] ? 0 : 4) + 4 - ma[slot[k]].np; }; int* T = tmp[tid]; for (int i = b.at; i < b.at + b.n; i++) h[kind(i) + 1]++; for (int i = 0; i < 8; i++) h[i + 1] += h[i]; for (int i = b.at; i < b.at + b.n; i++) T[h[kind(i)]++] = tList[i];
  static u8 cnt[MT][MM]; u8* C = cnt[tid]; int open = 0, n = 0, base = b.at * 4; for (int i = 0; i < b.n; i++) { const int k = T[i], x = ta[k], y = tb[k]; int t = maxI(open, maxI(x ? L[x] : 0, y ? L[y] : 0)); while (t < n && C[t] == 4) t++; if (t == n) { C[n] = 0; for (int l = 0; l < 4; l++) lane[base + n * 4 + l] = -1; n++; } lane[base + t * 4 + C[t]++] = slot[k]; if (x) L[x] = t + 1; if (y) L[y] = t + 1; while (open < n && C[open] == 4) open++; }
  for (int i = 0; i < b.n; i++) { L[ta[T[i]]] = 0; L[tb[T[i]]] = 0; } b.nc = n;
}
/** n 是对方推它的方向 */ static void wedge(int x, f4 n, int d) { if (!jam[x]) { jam[x] = 1; jamN[x] = n; jamD[x] = d; } else { const float c = dot(jamN[x], n); if (c < -0.5f && jamD[x] + d > 2) jam[x] = 2; else if (c > 0.5f && d > jamD[x]) jamD[x] = d; } }
static void color() {
  nT = 0; int nb = NG * NP + 1; for (int i = 0; i < nb; i++) bk[i] = {0, 0, 0, 0}; static u16 of[MM];
  for (int c = 0; c < nCk; c++) for (int k = ck[c].at, e = k + ck[c].n; k < e; k++) { const int m = pr[k].m; if (m < 0) continue; const int a = pr[k].sa, b = pr[k].sb; int q; if (pr[k].deep) { if (a && (!b || sx[a].im >= sx[b].im)) wedge(a, -ma[m].n, pr[k].deep); if (b && (!a || sx[b].im >= sx[a].im)) wedge(b, ma[m].n, pr[k].deep); } if (!a || !b) { q = pid[0][a | b]; } else { int g = 0; while (g < NG && pid[g][a] != pid[g][b]) g++; q = g == NG ? NG * NP : g * NP + pid[g][a]; } slot[nT] = m; ta[nT] = a; tb[nT] = b; of[nT++] = q; bk[q].n++; }
  int o = 0; for (int i = 0; i < nb; i++) { bk[i].at = o; o += bk[i].n; bk[i].n = 0; } for (int i = 0; i < nT; i++) { Bucket& b = bk[of[i]]; tList[b.at + b.n++] = i; }
}
static void layout() { int o = 0; for (int i = 0; i <= NG * NP; i++) { bk[i].c0 = o; o += bk[i].nc; if (o > MC) { lose(L_MA, bk[i].n); o -= bk[i].nc; bk[i].nc = 0; } } nCon = o; for (int g = 0; g < NG; g++) { int* L = order_[g]; for (int i = 0; i < gParts; i++) { int j = i; const int v = g * NP + i; while (j && bk[L[j - 1]].nc < bk[v].nc) { L[j] = L[j - 1]; j--; } L[j] = v; } } }
static void prepBlk(int q, int) { const Bucket& b = bk[q]; for (int k = 0; k < b.nc; k++) prep(b.c0 + k, lane + b.at * 4 + k * 4); }
static int gSub, gGrid; static const int* gOrd;
static int gPer, gMany; /* 一次领几份：头一层一份，后几层活少，四份一领 */ template <class F> INL void each(int i, F f) { for (int j = i * gPer, z = minI(gMany, j + gPer); j < z; j++) { const Bucket& b = bk[gOrd[j]]; for (int k = b.c0, e = k + b.nc; k < e; k++) f(cons[k]); } }
static void warmBlk(int b, int) { each(b, [](Con& c) { warm(c); }); } template <bool T> static void solveBlk(int b, int) { each(b, [](Con& c) { solve<T>(c); }); } static void fricBlk(int b, int) { each(b, [](Con& c) { friction(c); }); } static void bounceBlk(int b, int) { each(b, [](Con& c) { bounce(c); }); }
/** 走一遍全部接触：剩下的零头先解，再是换着切的几层，最后是主切法（里面挨着地面的排在末尾，免得陷进地里） */
static void sweep(Fn f) { static const int rest[1] = {NG * NP}; if (bk[NG * NP].nc) { gOrd = rest; gPer = gMany = 1; f(0, 0); } for (int g = NG - 1; g >= 0; g--) { int n = 0; while (n < gParts && bk[order_[g][n]].nc) n++; gOrd = order_[g]; gPer = g ? 2 : 1; gMany = n; run(f, (n + gPer - 1) / gPer); } }
enum { GI = 256 };
/** 小转动 → 四元数 */ INL f4 small(f4 h) { const float t2 = dot(h, h); f4 q = h * S(0.5f - t2 / 48); q[3] = 1 - t2 / 8 + t2 * t2 / 384; return q; }
static void velBlk(int b, int) { const f4 g = V(0, gG * gH, 0); for (int k = 1 + b * GI, e = minI(nAct + 1, k + GI); k < e; k++) { SB& s = sb[k]; SX& x = sx[k]; const f4 v = x.kin ? s.v : s.v * S(x.lk) + g; f4 w = s.w * S(x.ak); if (x.spin) { const Body& q = B[act[k - 1]]; w = gyro(q, mat(qnorm(qmul(small(s.dt), q.q))), w, gH); } if (gSub) { const f4 a = s.v - x.v0, c = s.w - x.w0; s.v = v + a; s.w = w + c; } else { s.v = v; s.w = w; } x.v0 = v; x.w0 = w; } }
static void posBlk(int b, int) { const f4 h = S(gH); for (int k = 1 + b * GI, e = minI(nAct + 1, k + GI); k < e; k++) { SB& s = sb[k]; if (jam[k] == 2) { const float v = len(s.v), w = len(s.w) * B[act[k - 1]].rad; if (v > jamV[k]) s.v *= S(jamV[k] / v); if (w > jamV[k]) s.w *= S(jamV[k] / w); } s.dp += s.v * h; const f4 d = s.w * h; s.dt += sx[k].spin ? d + cross(d, s.dt) * S(0.5f) : d; /* 前后几次转动不共轴，补上先后次序那一项 */ } }
static void backBlk(int b, int) { for (int k = b * 32, e = minI(nCon, k + 32); k < e; k++) { Con& c = cons[k]; for (int l = 0; l < 4; l++) { if (c.m[l] < 0) continue; Mani& m = ma[c.m[l]]; float t = 0; for (int i = 0; i < m.np; i++) { m.p[i].lam = c.p[i].lam[l]; t += c.p[i].tot[l]; } m.tot = t; for (int i = 0; i < 3; i++) m.f[i] = c.t[i][l] * c.l1[l] + c.u[i][l] * c.l2[l]; m.tw = c.lt[l]; } } }
static void endBlk(int b, int) { for (int k = b * 128, e = minI(nAct, k + 128); k < e; k++) { Body& q = B[act[k]]; const SB& s = sb[k + 1]; const f4 h = s.dt, z = h * S(0.5f); const float t2 = dot(h, h); f4 dq; if (t2 < 0.04f) { dq = z * S(1 - t2 / 24); dq[3] = 1 - t2 / 8 + t2 * t2 / 384; } else { const float a = sqrtF(t2) * 0.5f; int n = (int)(a / 0.1f) + 1; const float u = a / n, u2 = u * u; f4 one = h * S(1 / (2 * a) * (u * (1 - u2 / 6 + u2 * u2 / 120))); one[3] = 1 - u2 / 2 + u2 * u2 / 24; dq = one; for (int i = 1; i < n; i++) dq = qmul(dq, one); } q.q = qnorm(qmul(dq, q.q)); f4 p = sx[k + 1].c + s.dp - mul(mat(q.q), q.com); p[3] = 0; q.p = p; f4 v = s.v; v[3] = 0; const float sp = dot(v, v); if (sp > 40000.f) v = v * S(200 / sqrtF(sp)); f4 w = s.w; w[3] = 0; const float sw = dot(w, w); if (sw > 10000.f) w = w * S(100 / sqrtF(sw)); if (sx[k + 1].kin) v = w = ZERO4; /* 下一步没人推就停着 */ q.v = v; q.w = w; float* o = gP + act[k] * 8; *(f4*)o = p; *(f4*)(o + 4) = q.q; o = gV + act[k] * 8; *(f4*)o = v; *(f4*)(o + 4) = w; } }
// ———— 绳（钢筋吊着断板）：两个拴点离得不能比绳长更远，只拉不推。最多几十根，主线程按编号次序解，结果和线程数无关 ————
enum { MR = 128 }; struct alignas(16) Rope { f4 la, lb, ra, rb, w0; float L, lam; int a, b, sa, sb; bool on; }; static Rope rp[MR]; static int topR;
static void ropesOff(int body) { for (int i = 0; i < topR; i++) if (rp[i].on && (rp[i].a == body || rp[i].b == body)) rp[i].on = false; }
static void ropePrep() { for (int i = 0; i < topR; i++) { Rope& r = rp[i]; if (!r.on) continue; r.sa = si[r.a]; r.sb = si[r.b]; r.lam = 0; const Body &A = B[r.a], &Q = B[r.b]; const f4 pa = A.p + mul(bodyR(A), r.la), pb = Q.p + mul(bodyR(Q), r.lb); r.ra = r.sa ? pa - sx[r.sa].c : ZERO4; r.rb = r.sb ? pb - sx[r.sb].c : ZERO4; r.w0 = pb - pa; r.w0[3] = 0; } }
static void ropeSolve(bool bias) { for (int i = 0; i < topR; i++) { Rope& r = rp[i]; if (!r.on) continue; SB &a = sb[r.sa], &b = sb[r.sb]; const SX &x = sx[r.sa], &y = sx[r.sb]; const f4 d = r.w0 + b.dp + cross(b.dt, r.rb) - a.dp - cross(a.dt, r.ra); const float l = len(d); if (l < 1e-4f) continue; f4 n = d * S(1 / l); n[3] = 0;
    auto Im = [](const SX& s, f4 v) { return V(s.I[0] * v[0] + s.I[3] * v[1] + s.I[4] * v[2], s.I[3] * v[0] + s.I[1] * v[1] + s.I[5] * v[2], s.I[4] * v[0] + s.I[5] * v[1] + s.I[2] * v[2]); }; const f4 ja = cross(r.ra, n), jb = cross(r.rb, n), ia = Im(x, ja), ib = Im(y, jb); const float k = x.im + y.im + dot(ja, ia) + dot(jb, ib); if (!(k > 1e-12f)) continue;
    const float vn = dot(n, b.v - a.v) + dot(jb, b.w) - dot(ja, a.w), C = r.L - l, aim = C > 0 ? C * gIH : bias ? maxF(C * gIH * 0.2f, -2.f) : 0, nl = minF(0, r.lam - (vn - aim) / k); const float q = nl - r.lam; r.lam = nl; if (r.sa) { a.v -= n * S(q * x.im); a.w -= ia * S(q); } if (r.sb) { b.v += n * S(q * y.im); b.w += ib * S(q); } } }
/** 两端的拴点按体坐标放在 io 的 0 和 4 */ EX(rope) int rope(int a, int b, float L) { int i = 0; while (i < topR && rp[i].on) i++; if (i == MR || !B[a].alive || !B[b].alive) { lose(L_ROPE); return -1; } if (i == topR) topR++; Rope& r = rp[i]; r.la = L3(io); r.lb = L3(io + 4); r.a = a; r.b = b; r.L = L; r.on = true; return i; } EX(dropRope) void dropRope(int i) { rp[i].on = false; }
/** 推着走的件：这一步结束时该到哪（io） */ enum { MK = 16 }; static int kb[MK], nK; static f4 kt[MK]; EX(setNext) void setNext(int i) { if (nK < MK) { kb[nK] = i; kt[nK++] = L3(io); } }
static int shDirty = 1, adjStep; static int head[MS], nxt[MM * 2]; static u32 who[MM * 2]; /* 谁挨着谁：who 低十六位是形状号，高十六位是它那时的代数，号让给别人了就对不上 */
static void sortAct() { static int id[MB]; static u32 k[MB]; for (int i = 0; i < nAct; i++) { id[i] = act[i]; const f4 p = B[act[i]].p; k[i] = cell(p, p, 0); } sortKeys(id, k, nAct); for (int i = 0; i < nAct; i++) act[i] = id[i]; }
EX(step) void step(float dt) {
  double t0 = now(); const double T0 = t0; ST(gLive, 1); gDt = dt; gH = dt / P_sub; gIH = 1 / gH; gStep++; adjStep = 0; auto lap = [&](int i) { double t = now(); tm[i] += t - t0; t0 = t; };
  { Pair* t = pr; pr = pr0; pr0 = t; Mani* u = ma; ma = ma0; ma0 = u; nPr0 = nPr; nMa0 = nMa; ST(aPr, 0); ST(aMa, 0); for (auto& g : maPage) g[0] = g[1] = 0; }
  if (actDirty) { actDirty = 0; nAct = 0; for (int i = 0; i < topB; i++) if (B[i].alive && B[i].type) act[nAct++] = i; for (int i = 0; i < topB; i++) si[i] = 0; sortAct(); for (int i = 0; i < nAct; i++) si[act[i]] = i + 1; parts(); shDirty = 1; } else if (gStep % 16 == 0) { sortAct(); for (int i = 0; i < nAct; i++) si[act[i]] = i + 1; parts(); shDirty = 1; }
  if (shDirty) { shDirty = 0; nDyn = 0; for (int i = 0; i < nAct; i++) { Body& b = B[act[i]]; if (b.dirty) massOf(act[i]); for (int s = b.first; s >= 0; s = Sh[s].next) shDyn[nDyn++] = s; } } lap(0);
  for (int i = 0; i < nK; i++) { Body& b = B[kb[i]]; if (b.alive && b.type == 2) b.v = (kt[i] - b.p) * S(1 / dt); } nK = 0; run(bodyBlk, (nAct + GB - 1) / GB); if (topR) ropePrep(); lap(1);
  static int id[MS]; static u32 kk[MS]; for (int i = 0; i < nDyn; i++) { id[i] = shDyn[i]; kk[i] = key[id[i]]; } sortKeys(id, kk, nDyn); nNodes = 0; nCk = 0; int at = 0; for (int c = 0; c < 3; c++) { int e = at; while (e < nDyn && (int)(kk[e] >> 30) == c) e++; build(tD[c], id + at, e - at, nodes, nNodes); const int g = c == 0 ? 16 : c == 1 ? 8 : 4; for (int k = 0; k < e - at; k += g) rg[nCk++] = {c, k, minI(e - at, k + g)}; at = e; }
  for (int u = 0; u < 2; u++) if (stDirty[u]) { stDirty[u] = 0; int n = nSt[u]; static u32 q[MS]; int* it = itemS[u]; for (int i = 0; i < n; i++) { const int s = it[i] = stList[u][i]; Shape& z = Sh[s]; if (z.dirty) { z.dirty = false; if (z.body < 0) shapeWorld(s, M3(), ZERO4); else shapeWorld(s, bodyR(B[z.body]), B[z.body].p); key[s] = cell(Bx[s].lo, Bx[s].hi, cls((Bx[s].hi - Bx[s].lo) * S(0.5f))); } q[i] = key[s]; } sortKeys(it, q, n); nNodesS[u] = 0; int f = 0; for (int c = 0; c < 3; c++) { int e = f; while (e < n && (int)(q[e] >> 30) == c) e++; build(tS[u][c], it + f, e - f, nodesS[u], nNodesS[u]); f = e; } } lap(2);
  detectAll(); lap(3);
  int hs = 1024; while (hs < nPr * 2 && hs < HT) hs <<= 1; tmask = hs - 1; memset(table, 0, hs * 4); run(hashBlk, nCk); lap(4); color(); lap(5); run(pack, NG * NP + 1); layout(); run(prepBlk, NG * NP + 1); lap(6);
  const int nb = (nAct + GI - 1) / GI; for (gSub = 0; gSub < P_sub; gSub++) { run(velBlk, nb); if (!gSub) sweep(warmBlk); sweep(solveBlk<true>); if (topR) ropeSolve(true); run(posBlk, nb); if (P_fric && (gSub + 1) % P_fric == 0) sweep(fricBlk); for (int i = 0; i < P_relax; i++) { gLast = i + 1 == P_relax; sweep(solveBlk<false>); if (topR) ropeSolve(false); } } sweep(bounceBlk); lap(7);
  run(backBlk, (nCon + 31) / 32); run(endBlk, (nAct + 127) / 128); ST(gLive, 0); lap(8); if (gMax > 1) crew(now() - T0, nPr + 3 * nT);
}
// ———— 接口 ————
EX(ioPtr) float* ioPtr() { return io; } EX(posePtr) float* posePtr() { return gP; } EX(velPtr) float* velPtr() { return gV; } EX(tmPtr) double* tmPtr() { return tm; }
EX(threads) void threads(int n) { gT = gMax = gBase = n < 1 ? 1 : n > MT ? MT : n; } EX(quit) void quit() { ST(gLive, 2); ADD(gPark, 1); ADD(gSeq, 1); wakeAll(); }
EX(param) void param(int k, float v) { if (k == 0) P_sub = (int)v; if (k == 1) P_inner = (int)v; if (k == 2) P_hz = v; if (k == 3) P_push = v; if (k == 4) P_slop = v; if (k == 5) P_zeta = v; if (k == 6) P_rest = v; if (k == 7) P_reuse = v; if (k == 8) P_gap = v; if (k == 9) P_relax = (int)v; if (k == 10) P_gyro = v; if (k == 11) P_fric = (int)v; }
EX(reset) void reset() { for (int& v : gLost) v = 0; if (gHulls > 512) gHulls = 0; /* 凸包表留着下一局接着用，快满了才清 */ for (int i = 0; i < topB; i++) B[i].alive = false; for (int i = 0; i < topS; i++) { Sh[i].alive = false; Sh[i].gen++; } topB = topS = nFreeB = nFreeS = nAct = nDyn = nPr = nPr0 = nMa = nMa0 = tmask = gStep = nCk = nT = adjStep = 0; nSt[0] = nSt[1] = 0; stDirty[0] = stDirty[1] = actDirty = shDirty = 1; topR = nK = 0; for (double& t : tm) t = 0; sb[0] = {ZERO4, ZERO4, ZERO4, ZERO4}; sx[0].c = ZERO4; sx[0].im = 0; for (float& v : sx[0].I) v = 0; }
/** 最后一个号留着不给人：体满了，多出来的都拿这个号，它不动、不挂形状、怎么改都没有影响 */ EX(body) int body(int dyn, float ld, float ad) { if (!nFreeB && topB == MB - 1) { lose(L_BODY); Body& z = B[MB - 1]; z.alive = false; z.first = -1; z.q = V(0, 0, 0, 1); gP[MB * 8 - 1] = 1; return MB - 1; } const int i = nFreeB ? freeB[--nFreeB] : topB++; Body& b = B[i]; b.p = L3(io); b.q = *(f4*)(io + 4); b.v = dyn == 1 ? L3(io + 8) : ZERO4; b.w = dyn == 1 ? L3(io + 12) : ZERO4; b.com = ZERO4; b.m = b.im = b.rad = 0; for (float& v : b.I) v = 0; b.ld = ld; b.ad = ad; b.first = -1; b.type = dyn; b.dirty = true; b.alive = true; si[i] = 0; if (dyn) actDirty = 1; float* o = gP + i * 8; *(f4*)o = b.p; *(f4*)(o + 4) = b.q; o = gV + i * 8; *(f4*)o = b.v; *(f4*)(o + 4) = b.w; return i; }
static void killS(int i) { Shape& s = Sh[i]; if (isStatic(s)) stDel(i); s.alive = false; s.gen++; freeS[nFreeS++] = i; }
EX(dropShape) void dropShape(int i) { if (i < 0) return; Shape& s = Sh[i]; if (!s.alive) return; if (s.body >= 0) { Body& b = B[s.body]; int* p = &b.first; while (*p != i) p = &Sh[*p].next; *p = s.next; b.dirty = true; shDirty = 1; killS(i); return; } for (;;) { const int n = Sh[i].chain; killS(i); if (n < 0 || n == i) break; i = n; } }
EX(dropBody) void dropBody(int i) { Body& b = B[i]; if (!b.alive) return; /* 删两次的话，同一个号会进两次空号表，后来两个新体同号 */ while (b.first >= 0) dropShape(b.first); b.alive = false; if (b.type) actDirty = 1; si[i] = 0; ropesOff(i); freeB[nFreeB++] = i; }
static void touched(int i) { for (int s = B[i].first; s >= 0; s = Sh[s].next) { Sh[s].dirty = true; stDirty[stSet(Sh[s])] = 1; } }
EX(setType) void setType(int i, int dyn) { Body& b = B[i]; if (b.type == dyn) return; if (b.dirty) massOf(i); if (dyn) { if (!b.type) for (int s = b.first; s >= 0; s = Sh[s].next) stDel(s); b.type = dyn; } else { b.type = 0; b.v = b.w = ZERO4; si[i] = 0; for (int s = b.first; s >= 0; s = Sh[s].next) { Sh[s].dirty = true; stAdd(s); } } actDirty = 1; }
EX(setPose) void setPose(int i) { Body& b = B[i]; b.p = L3(io); b.q = *(f4*)(io + 4); float* o = gP + i * 8; *(f4*)o = b.p; *(f4*)(o + 4) = b.q; if (b.type == 0) touched(i); }
EX(setDamp) void setDamp(int i, float l, float a) { B[i].ld = l; B[i].ad = a; } EX(mass) float mass(int i) { if (B[i].dirty) massOf(i); return B[i].m; }
/** io 开头是体号，速度已经写进 velPtr */ EX(setVel) void setVel(int n) { const int* L = (const int*)io; for (int k = 0; k < n; k++) { Body& b = B[L[k]]; b.v = L3(gV + L[k] * 8); b.w = L3(gV + L[k] * 8 + 4); } }
static int oneShape(int bd, int kind, u32 g, const float* p, int hull) { const int i = nFreeS ? freeS[--nFreeS] : topS++; if (i >= MS) { topS--; lose(L_SHAPE); return -1; } Shape& s = Sh[i]; s.h = L3(p); s.lp = L3(p + 3); s.lq = V(p[6], p[7], p[8], p[9]); s.m = p[10]; s.I[0] = p[11]; s.I[1] = p[12]; s.I[2] = p[13]; s.mu = p[14]; s.e = p[15]; s.rep = p[16]; s.groups = g; s.body = bd; s.kind = kind; s.hull = hull; s.next = -1; s.chain = -1; s.ext = i; s.alive = true; s.dirty = true; stPos[i] = -1; head[i] = -1; if (bd >= 0) { s.next = B[bd].first; B[bd].first = i; B[bd].dirty = true; shDirty = 1; } return i; }
EX(shape) int shape(int bd, int kind, u32 g, int n) {
  if (bd == MB - 1) return -1;
  if (kind == 3) { const f4 m = *(f4*)(io + 12); float q[17]; for (int k = 0; k < 17; k++) q[k] = 0; q[14] = m[2]; q[15] = m[3]; q[16] = io[16]; int first = -1, last = -1; for (int k = 0; k < n; k++) { const float* b = io + 32 + k * 10; for (int j = 0; j < 7; j++) q[3 + j] = b[j]; for (int j = 0; j < 3; j++) q[j] = b[7 + j]; const int i = oneShape(-1, 0, g, q, 0); if (i < 0) return first; if (first < 0) first = i; else Sh[last].chain = i; Sh[i].ext = first; Sh[i].chain = i; last = i; } for (int i = first;; i = Sh[i].chain) { stAdd(i); if (Sh[i].chain == i) break; } return first; }
  int h = 0; if (kind == 1 && (h = makeHull(io + 32, n)) < 0) { if (h == -2) lose(L_HULL); kind = 0; h = 0; } const int i = oneShape(bd, kind, g, io, h); if (i >= 0 && isStatic(Sh[i])) stAdd(i); return i;
}
EX(setGroups) void setGroups(int i, u32 g) { if (i < 0) return; for (;;) { Sh[i].groups = g; const int n = Sh[i].chain; if (n < 0 || n == i) break; i = n; } }
/** 这一步超过门槛的撞击 → io：两个形状号、大小、作用在第二个形状上的合力 */ EX(reports) int reports() { int n = 0; const float k = 1 / gDt; int* o = (int*)io; for (int c = 0; c < nCk; c++) for (int q = ck[c].at, e = q + ck[c].n; q < e; q++) { const int m = pr[q].m; if (m < 0) continue; const Mani& M = ma[m]; const float f = M.tot * k; if (f <= 0 || f < minF(Sh[M.a].rep, Sh[M.b].rep) || n * 6 + 6 > (int)(sizeof io / 4)) continue; o[n * 6] = Sh[M.a].ext; o[n * 6 + 1] = Sh[M.b].ext; io[n * 6 + 2] = f; for (int j = 0; j < 3; j++) io[n * 6 + 3 + j] = M.n[j] * f; n++; } return n; }
/** 查错：某个体现在的每片接触 → io，每片 24 个数：对方体、对方形状、点数、是不是 A、法线 3、四个间距、四个冲量、第一个点 3 */ EX(dump) int dump(int body) { int n = 0; for (int i = 0; i < nT; i++) { const Mani& M = ma[slot[i]]; const bool A = Sh[M.a].body == body; if (!A && Sh[M.b].body != body) continue; float* o = io + n++ * 24; const Shape& z = Sh[A ? M.b : M.a]; o[0] = z.body; o[1] = z.ext; o[2] = M.np; o[3] = A; for (int k = 0; k < 3; k++) o[4 + k] = A ? -M.n[k] : M.n[k]; for (int k = 0; k < 4; k++) { o[7 + k] = k < M.np ? M.p[k].sep : 0; o[11 + k] = k < M.np ? M.p[k].lam : 0; } const f4 w = X[M.a].c + mul(X[M.a].r, L3(M.p[0].la)); for (int k = 0; k < 3; k++) o[15 + k] = w[k]; } return n; }
/** 真挨着 s 的形状 → io。上一步之后才建的（可能沿用了旧号）一个都没有，删掉的不算 */ EX(touching) int touching(int s) { if (s < 0 || s >= topS || !Sh[s].alive) return 0; if (!adjStep) { adjStep = 1; for (int i = 0; i < topS; i++) head[i] = -1; int n = 0; for (int c = 0; c < nCk; c++) for (int q = ck[c].at, e = q + ck[c].n; q < e; q++) { const int m = pr[q].m; if (m < 0) continue; const Mani& M = ma[m]; if (Sh[M.a].gen != (u16)(pr[q].key >> 48) || Sh[M.b].gen != (u16)(pr[q].key >> 16)) continue; bool ok = false; for (int k = 0; k < M.np; k++) ok |= M.p[k].sep < 0.004f || M.p[k].lam > 0; if (!ok) continue; const int a = Sh[M.a].ext, b = Sh[M.b].ext; who[n] = b | (u32)Sh[b].gen << 16; nxt[n] = head[a]; head[a] = n++; who[n] = a | (u32)Sh[a].gen << 16; nxt[n] = head[b]; head[b] = n++; } } int n = 0; int* o = (int*)io; for (int i = head[s]; i >= 0 && n < 4096; i = nxt[i]) if (Sh[who[i] & 0xffff].gen == who[i] >> 16) o[n++] = who[i] & 0xffff; return n; }
static void idle(int, int) {} /** 测一次集合要多久 */ EX(bar) void bar(int n, int k) { ST(gLive, 1); for (int i = 0; i < n; i++) run(idle, k); ST(gLive, 0); }
EX(info) int info(int k) { switch (k) { case 0: return nPr; case 1: return nT; case 2: { int n = 0; for (int i = 0; i < nT; i++) n += ma[slot[i]].np; return n; } case 3: return nCon; case 4: return bk[NG * NP].nc; case 5: return nAct; case 6: { int n = 0; for (int v : gLost) n += v; return n; } case 18: case 19: case 20: case 21: case 22: case 23: return gLost[k - 18]; case 7: return gHulls; case 17: return gT; case 8: case 9: case 10: case 11: return bk[order_[k - 8][0]].nc; case 12: case 13: case 14: case 15: { int n = 0; for (int i = 0; i < NP; i++) n += bk[(k - 12) * NP + i].nc; return n; } case 16: return gParts; } return 0; }
/** 帮手线程各自的栈 */ static char stacks[MT][1 << 17] __attribute__((aligned(16))); EX(stackTop) char* stackTop(int t) { return stacks[t] + sizeof stacks[0]; }
