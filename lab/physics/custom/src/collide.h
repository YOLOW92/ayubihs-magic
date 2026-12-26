// 窄相位：两个形状 → 一片接触（最多四点）。盒对盒走分离轴加面裁剪的快路；凸包走通用多面体；球单独算。
// 约定：法线从 A 指向 B；sep 正是隔多远，负是插进去多深；隔得不超过 margin 的也收，好让快东西在撞上之前就被拦住，不穿过去。
#pragma once
#include "hull.h"
struct alignas(16) XF { M3 r; f4 c, h; int kind, hull; };
struct Out { f4 n; int np; f4 a[4], b[4]; float sep[4]; float ax[3]; };
struct P2 { float x, y, z; };
INL int half(const P2* p, int n, P2* o, float a, float b, float c) { int m = 0; P2 s = p[n - 1]; float ds = a * s.x + b * s.y - c; for (int i = 0; i < n; i++) { P2 e = p[i]; float de = a * e.x + b * e.y - c; if ((ds > 0) != (de > 0)) { float t = ds / (ds - de); o[m++] = {s.x + (e.x - s.x) * t, s.y + (e.y - s.y) * t, s.z + (e.z - s.z) * t}; } if (de <= 0) o[m++] = e; s = e; ds = de; } return m; }
/** 多于四点时挑四个：最深的、离它最远的、两侧张得最开的 */
static int reduce(P2* p, int n) {
  if (n <= 4) return n; int a = 0; for (int i = 1; i < n; i++) if (p[i].z < p[a].z - 1e-4f) a = i; int b = a; float best = -1; for (int i = 0; i < n; i++) { float x = p[i].x - p[a].x, y = p[i].y - p[a].y, d = x * x + y * y; if (d > best) { best = d; b = i; } }
  const float ux = p[b].x - p[a].x, uy = p[b].y - p[a].y; int c = -1, d = -1; float hi = 1e-6f, lo = -1e-6f; for (int i = 0; i < n; i++) if (i != a && i != b) { float s = ux * (p[i].y - p[a].y) - uy * (p[i].x - p[a].x); if (s > hi) { hi = s; c = i; } if (s < lo) { lo = s; d = i; } }
  P2 r[4]; int m = 0; r[m++] = p[a]; if (c >= 0) r[m++] = p[c]; if (b != a) r[m++] = p[b]; if (d >= 0) r[m++] = p[d]; for (int i = 0; i < m; i++) p[i] = r[i]; return m;
}
/** 把参照面坐标里的点放回世界。flip：参照面在 B 上 */
INL void emit(Out& o, const P2* p, int n, f4 org, f4 u, f4 v, f4 w, float h, bool flip) { o.np = n; o.n = flip ? -w : w; for (int i = 0; i < n; i++) { f4 base = org + u * S(p[i].x) + v * S(p[i].y), on = base + w * S(h), in = base + w * S(p[i].z); o.sep[i] = p[i].z - h; o.a[i] = flip ? in : on; o.b[i] = flip ? on : in; } }
static bool edges(Out& o, f4 pa, f4 da, f4 pb, f4 db, f4 n, float s) { // 两条棱最近的两点
  f4 r = pa - pb; float a = dot(da, da), e = dot(db, db), b = dot(da, db), c = dot(da, r), f = dot(db, r), k = a * e - b * b; if (k < 1e-10f * a * e) return false; float t = (b * f - c * e) / k, q = (a * f - b * c) / k; t = maxF(0, minF(1, t)); q = maxF(0, minF(1, q)); o.n = n; o.np = 1; o.a[0] = pa + da * S(t); o.b[0] = pb + db * S(q); o.sep[0] = s; return true;
}
/** 棱对棱要比面好多少才用。两条棱快平行时（不到 8 度），棱的叉乘方向稍一晃就转很多，而且只给一个点、在棱的两头来回跳，东西会原地打摆；这时面的方向一样分得清、又能给两个点，所以要好得多才用棱。l 是两棱夹角正弦的平方 */ INL float edgeNeed(float sf, float l) { return l < 0.02f ? 0.01f + 0.25f * absF(sf) : 0.002f + 0.05f * absF(sf); }
static void boxBox(const XF& A, const XF& B, float margin, Out& o) {
  o.np = 0; const f4 d = B.c - A.c, ha = A.h, hb = B.h; const M3 AT = trans(A.r), BT = trans(B.r); 
  const f4 ta = AT.x * S(d[0]) + AT.y * S(d[1]) + AT.z * S(d[2]), tb = BT.x * S(d[0]) + BT.y * S(d[1]) + BT.z * S(d[2]);
  const f4 R0 = BT.x * S(A.r.x[0]) + BT.y * S(A.r.x[1]) + BT.z * S(A.r.x[2]), R1 = BT.x * S(A.r.y[0]) + BT.y * S(A.r.y[1]) + BT.z * S(A.r.y[2]), R2 = BT.x * S(A.r.z[0]) + BT.y * S(A.r.z[1]) + BT.z * S(A.r.z[2]);
  const f4 Q0 = vabs(R0), Q1 = vabs(R1), Q2 = vabs(R2); f4 c0 = Q0, c1 = Q1, c2 = Q2, c3 = S(0); tr4(c0, c1, c2, c3);
  const f4 sA = vabs(ta) - ha - (c0 * S(hb[0]) + c1 * S(hb[1]) + c2 * S(hb[2])), sB = vabs(tb) - hb - (Q0 * S(ha[0]) + Q1 * S(ha[1]) + Q2 * S(ha[2])); if (bits((sA > S(margin)) | (sB > S(margin))) & 7) return;
  int i = 0, j = 0; for (int k = 1; k < 3; k++) { if (sA[k] > sA[i] + 1e-4f) i = k; if (sB[k] > sB[j] + 1e-4f) j = k; } const bool fb = sB[j] > sA[i] + 0.0015f + 0.02f * absF(sA[i]); const float sf = fb ? sB[j] : sA[i];
  const f4 one = S(1), hs = yzx(hb), ht = zxy(hb), eps = S(2e-3f), none = S(-1e30f); f4 s[3]; {
    const f4 l0 = one - R0 * R0, l1 = one - R1 * R1, l2 = one - R2 * R2;
    f4 t0 = S(ta[2]) * R1 - S(ta[1]) * R2, t1 = S(ta[0]) * R2 - S(ta[2]) * R0, t2 = S(ta[1]) * R0 - S(ta[0]) * R1;
    t0 = vabs(t0) - (S(ha[1]) * Q2 + S(ha[2]) * Q1) - (hs * zxy(Q0) + ht * yzx(Q0)); t1 = vabs(t1) - (S(ha[0]) * Q2 + S(ha[2]) * Q0) - (hs * zxy(Q1) + ht * yzx(Q1)); t2 = vabs(t2) - (S(ha[0]) * Q1 + S(ha[1]) * Q0) - (hs * zxy(Q2) + ht * yzx(Q2));
    s[0] = sel(l0 > eps, t0 / vsqrt(vmax(l0, eps)), none); s[1] = sel(l1 > eps, t1 / vsqrt(vmax(l1, eps)), none); s[2] = sel(l2 > eps, t2 / vsqrt(vmax(l2, eps)), none);
  }
  const f4 top = vmax(s[0], vmax(s[1], s[2])); if (bits(top > S(margin)) & 7) return; int ei = 0, ej = 0; float se = -1e30f; for (int k = 0; k < 3; k++) if (top[k] > se) { se = top[k]; ej = k; } for (int k = 0; k < 3; k++) if (s[k][ej] == se) { ei = k; break; }
  const f4* ra = &A.r.x; const f4* rb = &B.r.x;
  auto edge = [&]() { f4 n = cross(ra[ei], rb[ej]); n = norm(n); if (dot(n, d) < 0) n = -n; f4 pa = A.c, pb = B.c; for (int k = 0; k < 3; k++) { if (k != ei) pa += ra[k] * S(dot(n, ra[k]) > 0 ? ha[k] : -ha[k]); if (k != ej) pb -= rb[k] * S(dot(n, rb[k]) > 0 ? hb[k] : -hb[k]); } return edges(o, pa - ra[ei] * S(ha[ei]), ra[ei] * S(2 * ha[ei]), pb - rb[ej] * S(hb[ej]), rb[ej] * S(2 * hb[ej]), n, se); };
  const float cr = (ei == 0 ? R0 : ei == 1 ? R1 : R2)[ej]; if (se > sf + edgeNeed(sf, 1 - cr * cr) && edge()) return;
  const XF &X = fb ? B : A, &Y = fb ? A : B; const f4 *rx = fb ? rb : ra, *ry = fb ? ra : rb, hx = fb ? hb : ha, hy = fb ? ha : hb, e = fb ? -d : d; const int f = fb ? j : i, iu = (f + 1) % 3, iv = (f + 2) % 3; const f4 u = rx[iu], v = rx[iv], n = dot(rx[f], e) >= 0 ? rx[f] : -rx[f];
  float nd[3] = {dot(n, ry[0]), dot(n, ry[1]), dot(n, ry[2])}; int g = 0; for (int k = 1; k < 3; k++) if (absF(nd[k]) > absF(nd[g])) g = k; const int gu = (g + 1) % 3, gv = (g + 2) % 3; const f4 q = Y.c - X.c + ry[g] * S(nd[g] > 0 ? -hy[g] : hy[g]), eu = ry[gu] * S(hy[gu]), ev = ry[gv] * S(hy[gv]);
  const f4 L0 = q + eu + ev, L1 = q - eu + ev, L2 = q - eu - ev, L3_ = q + eu - ev; P2 p[16], t[16]; const float hu = hx[iu], hw = hx[iv]; p[0] = {dot(L0, u), dot(L0, v), dot(L0, n)}; p[1] = {dot(L1, u), dot(L1, v), dot(L1, n)}; p[2] = {dot(L2, u), dot(L2, v), dot(L2, n)}; p[3] = {dot(L3_, u), dot(L3_, v), dot(L3_, n)};
  int c = half(p, 4, t, 1, 0, hu); if (c) c = half(t, c, p, -1, 0, hu); if (c) c = half(p, c, t, 0, 1, hw); if (c) c = half(t, c, p, 0, -1, hw); const float h = hx[f]; int m = 0; for (int k = 0; k < c; k++) if (p[k].z - h <= margin) p[m++] = p[k]; if (!m) { if (se > -1e29f && edge()) return; if (sf > 0.01f) return; f4 w = Y.c - X.c; for (int k = 0; k < 3; k++) w += ry[k] * S(dot(n, ry[k]) > 0 ? -hy[k] : hy[k]); p[m++] = {dot(w, u), dot(w, v), dot(w, n)}; }
  m = reduce(p, m); emit(o, p, m, X.c, u, v, n, h, fb);
}
/** 通用凸多面体。ax 是 A 的坐标系里上次分得开的方向，先试它，多数没碰上的对一下就排除 */
static void polyPoly(const XF& XA, const Hull& A, const XF& XB, const Hull& B, float margin, Out& o) {
  o.np = 0; f4 dir = L3(o.ax); if (dot(dir, dir) > 0.5f) { float a, b; support(A, dir, a); f4 w = mul(XA.r, dir); support(B, -tmul(XB.r, w), b); if (dot(w, XB.c - XA.c) - a - b > margin) return; }
  M3 AT = trans(XA.r); auto at = [&](f4 v) { return AT.x * S(v[0]) + AT.y * S(v[1]) + AT.z * S(v[2]); }; const f4 t = at(XB.c - XA.c); const M3 R = {at(XB.r.x), at(XB.r.y), at(XB.r.z)}; // B → A
  const M3 RT = trans(R); int fa = 0, fb = 0, sup = 0, va = 0, vb = 0; /* 正对那个面时对方最突出的角 */ float sa = -1e30f, sb = -1e30f;
  // 哪个面最分得开：先用“对方中心离这个面多远、减去对方最瘦处的半径”当上限，从上限最高的面试起，上限不如已有的就不用再试。结果和全试一遍一样
  auto faces = [&](const Hull& H, f4 c, float in, float& best, int& at, int& v, auto real) { float ub[HF + 4]; const f4 x = S(c[0]), y = S(c[1]), z = S(c[2]), r = S(in); for (int i = 0; i < H.nf; i += 4) *(f4*)&ub[i] = *(f4*)&H.nx[i] * x + *(f4*)&H.ny[i] * y + *(f4*)&H.nz[i] * z - *(f4*)&H.nd[i] - r; for (int i = H.nf; i & 3; i++) ub[i] = -1e30f;
    for (;;) { f4 m = *(f4*)ub; for (int i = 4; i < H.nf; i += 4) m = vmax(m, *(f4*)&ub[i]); m = vmax(m, SH(m, 2, 3, 0, 1)); const float u = maxF(m[0], m[1]); if (u <= best || u < -1e29f) return false; int k = 0; while (ub[k] != u) k++; ub[k] = -1e30f; const float s = real(k); if (s > best) { best = s; at = k; v = sup; if (s > margin) return true; } } };
  if (faces(A, t + mul(R, B.mid), B.in, sa, fa, vb, [&](int f) { const f4 n = hn(A, f); float b; sup = support(B, -mul(RT, n), b); return dot(n, t) - A.nd[f] - b; })) { o.ax[0] = A.nx[fa]; o.ax[1] = A.ny[fa]; o.ax[2] = A.nz[fa]; return; }
  if (faces(B, mul(RT, A.mid - t), A.in, sb, fb, va, [&](int f) { const f4 n = mul(R, hn(B, f)); float a; sup = support(A, -n, a); return -dot(n, t) - B.nd[f] - a; })) { const f4 n = mul(R, hn(B, fb)); o.ax[0] = -n[0]; o.ax[1] = -n[1]; o.ax[2] = -n[2]; return; }
  const bool flip = sb > sa + 0.0015f + 0.02f * absF(sa); const float sf = flip ? sb : sa;
  // 棱对棱：只看最好方向和两心连线方向上最外面那几个点周围的棱
  float se = -1e30f, sl = 1; int xa = -1, xb = -1; f4 en = S(0); { const f4 cd = t + mul(R, B.mid) - A.mid, bf = flip ? -mul(R, hn(B, fb)) : hn(A, fa); u8 ea[24], eb[24]; int na = 0, nb = 0; float _; const f4 cn = dot(cd, cd) > 1e-9f ? norm(cd) : bf; const int a0 = support(A, bf, _), a1 = support(A, cn, _), b0 = support(B, -mul(RT, bf), _), b1 = support(B, -mul(RT, cn), _);
    for (int k = 0; k < A.ne && na < 24; k++) if (A.e[k].a == a0 || A.e[k].b == a0 || A.e[k].a == a1 || A.e[k].b == a1) ea[na++] = k; for (int k = 0; k < B.ne && nb < 24; k++) if (B.e[k].a == b0 || B.e[k].b == b0 || B.e[k].a == b1 || B.e[k].b == b1) eb[nb++] = k;
    f4 bp[24], bd[24]; alignas(16) float N[9][24]; for (int k = 0; k < nb; k++) { auto& E = B.e[eb[k]]; bp[k] = t + mul(R, hv(B, E.a)); bd[k] = mul(R, hv(B, E.b)) + t - bp[k]; const f4 n1 = -mul(R, hn(B, E.f)), n2 = -mul(R, hn(B, E.g)), x = cross(n2, n1); for (int i = 0; i < 3; i++) { N[i][k] = n1[i]; N[3 + i][k] = n2[i]; N[6 + i][k] = x[i]; } }
    auto d4 = [&](int i, int q, f4 v) { return *(f4*)&N[i][q] * S(v[0]) + *(f4*)&N[i + 1][q] * S(v[1]) + *(f4*)&N[i + 2][q] * S(v[2]); }; const f4 z = S(0);
    for (int k = 0; k < na; k++) { auto& E = A.e[ea[k]]; const f4 p = hv(A, E.a), da = hv(A, E.b) - p, m1 = hn(A, E.f), m2 = hn(A, E.g), ax = cross(m2, m1); for (int g = 0; g < nb; g += 4) {
      const f4 cba = d4(0, g, ax), dba = d4(3, g, ax), adc = d4(6, g, m1), bdc = d4(6, g, m2); int hit = bits((cba * dba < z) & (adc * bdc < z) & (cba * bdc > z)); if (g + 4 > nb) hit &= (1 << (nb - g)) - 1;
      while (hit) { const int q = g + __builtin_ctz(hit); hit &= hit - 1; f4 n = cross(da, bd[q]); const float l2 = dot(n, n); const float ll = dot(da, da) * dot(bd[q], bd[q]); if (l2 < 0.002f * ll) continue; n = n * S(1 / sqrtF(l2)); if (dot(n, p - A.mid) < 0) n = -n; float s = dot(n, bp[q] - p); if (s <= se || s <= sf) continue; float u, w; support(A, n, u); support(B, -mul(RT, n), w); s = dot(n, t) - u - w; /* 棱不一定真在最外面，按两边真正最远的点复核，免得误判成分开 */ if (s > se) { se = s; sl = l2 / ll; xa = ea[k]; xb = eb[q]; en = n; } } } }
    if (se > margin) { o.ax[0] = en[0]; o.ax[1] = en[1]; o.ax[2] = en[2]; return; } }
  auto edge = [&]() { auto &E = A.e[xa], &F = B.e[xb]; const f4 p = hv(A, E.a), q = t + mul(R, hv(B, F.a)); if (!edges(o, p, hv(A, E.b) - p, q, mul(R, hv(B, F.b)) + t - q, en, se)) return false; o.n = mul(XA.r, o.n); o.a[0] = XA.c + mul(XA.r, o.a[0]); o.b[0] = XA.c + mul(XA.r, o.b[0]); return true; };
  o.ax[0] = o.ax[1] = o.ax[2] = 0; if (xa >= 0 && se > sf + edgeNeed(sf, sl) && edge()) return;
  const XF &X = flip ? XB : XA, &Y = flip ? XA : XB; const Hull &H = flip ? B : A, &G = flip ? A : B; const int f = flip ? fb : fa; const f4 ln = hn(H, f), n = mul(X.r, ln), wn = -tmul(Y.r, n); int g = 0; { float b = -1e30f; for (int k = 0; k < G.nf; k++) { float s = dot(hn(G, k), wn); if (s > b) { b = s; g = k; } } }
  const int s0 = H.fs[f], c0 = H.fs[f + 1] - s0; const f4 u = norm(hv(H, H.loop[s0 + 1]) - hv(H, H.loop[s0])), v = cross(ln, u), uw = mul(X.r, u), vw = mul(X.r, v); P2 a[80], b[80], *p = a, *q = b; int c = 0; for (int k = G.fs[g]; k < G.fs[g + 1]; k++) { f4 w = Y.c + mul(Y.r, hv(G, G.loop[k])) - X.c; p[c++] = {dot(w, uw), dot(w, vw), dot(w, n)}; if (c == 40) break; }
  for (int k = 0; k < c0 && c; k++) { f4 i = hv(H, H.loop[s0 + k]), j = hv(H, H.loop[s0 + (k + 1) % c0]); float ix = dot(i, u), iy = dot(i, v), ex = dot(j, u) - ix, ey = dot(j, v) - iy, l = 1 / maxF(1e-9f, sqrtF(ex * ex + ey * ey)); ex *= l; ey *= l; c = half(p, c, q, ey, -ex, ey * ix - ex * iy); P2* z = p; p = q; q = z; }
  const float h = H.nd[f]; { // 面多的凸包，最正对的那个面不一定含着最深的角：漏了它，插进去十几厘米也只当刚挨着。最深的角在参照面里头、又比裁出来的点都深，就补上
    const f4 w = Y.c + mul(Y.r, hv(G, flip ? va : vb)) - X.c; const P2 d = {dot(w, uw), dot(w, vw), dot(w, n)}; bool in = d.z - h <= margin; for (int k = 0; k < c && in; k++) in = d.z < p[k].z - 0.0005f; const f4 l = u * S(d.x) + v * S(d.y); for (int k = 0; k < c0 && in; k++) { const f4 i = hv(H, H.loop[s0 + k]), g = hv(H, H.loop[s0 + (k + 1) % c0]) - i, t = l - (i - ln * S(dot(i, ln))); in = dot(cross(g, t), ln) >= -1e-6f; } if (in) p[c++] = d; }
  int m = 0; for (int k = 0; k < c; k++) if (p[k].z - h <= margin) p[m++] = p[k]; if (!m) { if (xa >= 0 && edge()) return; if (sf > 0.01f) return; float _; const f4 w = Y.c + mul(Y.r, hv(G, support(G, wn, _))) - X.c; p[m++] = {dot(w, uw), dot(w, vw), dot(w, n)}; } m = reduce(p, m); emit(o, p, m, X.c, uw, vw, n, h, flip);
}
/** 球 A 对别的 */
static void ballAny(const XF& A, const XF& B, const Hull* H, float margin, Out& o) {
  o.np = 0; const float r = A.h[0]; f4 near, n; float d; const f4 w = A.c - B.c, l = tmul(B.r, w);
  if (B.kind == 2) { d = len(w); n = d > 1e-6f ? w * S(1 / d) : V(0, 1, 0); near = B.c + n * S(B.h[0]); d -= B.h[0]; }
  else if (B.kind == 0) { f4 q = vmax(-B.h, vmin(B.h, l)), e = l - q; e[3] = 0; d = len(e); if (d > 1e-6f) n = e * S(1 / d); else { f4 s = B.h - vabs(l); int k = s[0] < s[1] ? (s[0] < s[2] ? 0 : 2) : s[1] < s[2] ? 1 : 2; n = S(0); n[k] = l[k] < 0 ? -1 : 1; q = l; q[k] = B.h[k] * n[k]; d = -s[k]; } near = B.c + mul(B.r, q); n = mul(B.r, n); }
  else { int f = 0; float s = -1e30f; for (int k = 0; k < H->nf; k++) { float v = dot(hn(*H, k), l) - H->nd[k]; if (v > s) { s = v; f = k; } } n = hn(*H, f); f4 q = l - n * S(s); d = s; if (s > 0) { float best = 1e30f; bool in = true; f4 e = q; const int s0 = H->fs[f], c = H->fs[f + 1] - s0; for (int k = 0; k < c; k++) { f4 i = hv(*H, H->loop[s0 + k]), j = hv(*H, H->loop[s0 + (k + 1) % c]), g = j - i; if (dot(cross(g, q - i), n) >= 0) continue; in = false; float t = maxF(0, minF(1, dot(q - i, g) / maxF(1e-12f, dot(g, g)))); f4 z = i + g * S(t); float m = dot(z - l, z - l); if (m < best) { best = m; e = z; } } if (!in) { q = e; d = len(l - q); if (d > 1e-6f) n = (l - q) * S(1 / d); } } near = B.c + mul(B.r, q); n = mul(B.r, n); }
  if (d - r > margin) return; o.np = 1; o.n = -n; o.a[0] = A.c - n * S(r); o.b[0] = near; o.sep[0] = d - r;
}
/** 快球：顺着这一步要走的路一段段往前探，真会撞上才算，撞点和法线取撞上那一刻的。只看现在最近的点会凭空挡住从旁边飞过去的球。v 是 A 相对 B 的位移（一步） */
static void ballSweep(const XF& A, const XF& B, const Hull* H, f4 v, Out& o) { const float L = len(v); if (o.sep[0] < 0.02f || L < 1e-6f) return; XF x = A; float s = 0; for (int i = 0; i < 24; i++) { Out q; ballAny(x, B, H, 1e9f, q); const float d = q.sep[0]; if (d < 0.005f) { const float g = dot(v, q.n) * (s / L); if (g <= 0) break; o = q; o.sep[0] = g; o.a[0] = q.a[0] - (x.c - A.c); o.b[0] = o.a[0] + q.n * S(g); /* 两个点要连成法线方向：斜着连的话，解算时力臂错开，凭空多出转动，球会以为自己转开了，不拦 */ return; } s += d; if (s > L) break; x.c = A.c + v * S(s / L); } o.np = 0; }
