// 凸包：点收进来，枚举所有贴着外皮的平面，共面的点并成一个多边形面。同一份点只建一次。盒子也能当凸包用（盒对凸包时现搭）。
#pragma once
#include "simd.h"
enum { HV = 64, HF = 128, HL = 384, HE = 192 }; // n 个点最多 2n-4 个面、3n-6 条棱
struct alignas(16) Hull { float x[HV], y[HV], z[HV]; float nx[HF], ny[HF], nz[HF], nd[HF]; int nv, nf, ne; u16 fs[HF + 1]; u8 loop[HL]; struct E { u8 a, b, f, g; } e[HE]; f4 lo, hi, mid; float in; /* 中心到最近一个面有多远 */ u64 hash; };
static Hull gHull[768]; static int gHulls;
INL f4 hv(const Hull& h, int i) { return V(h.x[i], h.y[i], h.z[i]); } INL f4 hn(const Hull& h, int i) { return V(h.nx[i], h.ny[i], h.nz[i]); }
/** 沿 d 最远的点 */ INL int support(const Hull& h, f4 d, float& best) {
  f4 X = S(d[0]), Y = S(d[1]), Z = S(d[2]), m = S(-1e30f); i4 at = {0, 0, 0, 0}, id = {0, 1, 2, 3}; for (int i = 0; i < h.nv; i += 4) { f4 v = *(f4*)&h.x[i] * X + *(f4*)&h.y[i] * Y + *(f4*)&h.z[i] * Z; i4 g = v > m; m = sel(g, v, m); at = (i4)sel(g, (f4)id, (f4)at); id += 4; }
  int k = 0; for (int i = 1; i < 4; i++) if (m[i] > m[k]) k = i; best = m[k]; return at[k];
}
/** 点数补到 4 的倍数，补的是最后一个点的重复 */ static void padv(Hull& h) { for (int i = h.nv; i & 3 || i == 0; i++) { h.x[i] = h.x[h.nv - 1]; h.y[i] = h.y[h.nv - 1]; h.z[i] = h.z[h.nv - 1]; } }
static void padf(Hull& h) { for (int i = h.nf; i & 3; i++) { h.nx[i] = h.ny[i] = h.nz[i] = 0; h.nd[i] = 1e30f; } }
static int makeHull(const float* p, int n) {
  if (n > HV) n = HV; u64 k = 1469598103934665603ull; for (int i = 0; i < n * 3; i++) k = (k ^ *(const u32*)&p[i]) * 1099511628211ull; for (int i = 0; i < gHulls; i++) if (gHull[i].hash == k) return i; if (gHulls == 768) return -2; /* 表满了；-1 是这些点搭不成凸包 */
  Hull& h = gHull[gHulls]; h.hash = k; h.nv = 0; h.nf = 0; h.ne = 0; f4 lo = S(1e30f), hi = S(-1e30f); for (int i = 0; i < n; i++) { lo = vmin(lo, L3(p + i * 3)); hi = vmax(hi, L3(p + i * 3)); } const float size = len(hi - lo), eps = maxF(0.0006f, size * 0.0015f);
  for (int i = 0; i < n; i++) { f4 v = L3(p + i * 3); bool dup = false; for (int j = 0; j < h.nv && !dup; j++) dup = len(v - hv(h, j)) < eps; if (!dup) { h.x[h.nv] = v[0]; h.y[h.nv] = v[1]; h.z[h.nv] = v[2]; h.nv++; } } if (h.nv < 4) return -1; padv(h);
  h.fs[0] = 0; for (int i = 0; i < h.nv; i++) for (int j = i + 1; j < h.nv; j++) for (int q = j + 1; q < h.nv; q++) {
    f4 a = hv(h, i), m = cross(hv(h, j) - a, hv(h, q) - a); float l = len(m); if (l < size * size * 1e-4f) continue; m = m * S(1 / l); float d = dot(m, a), up, dn; support(h, m, up); support(h, -m, dn); bool P = up - d < eps, N = dn + d < eps; if (!P && !N) continue; if (!P) { m = -m; d = -d; } 
    bool dup = false; for (int f = 0; f < h.nf && !dup; f++) dup = dot(hn(h, f), m) > 0.9995f; if (dup || h.nf == HF) continue;
    // 贴在这个面上的点，绕法线排一圈，去掉不在凸边界上的
    u8 L[HV]; float ang[HV]; int c = 0; f4 mid = S(0); for (int t = 0; t < h.nv; t++) if (d - dot(m, hv(h, t)) < eps) { L[c++] = t; mid += hv(h, t); } mid = mid * S(1.f / c); f4 u = norm(hv(h, L[0]) - mid), w = cross(m, u); for (int t = 0; t < c; t++) { f4 r = hv(h, L[t]) - mid; float x = dot(r, u), y = dot(r, w), s = absF(x) + absF(y); ang[t] = s < 1e-9f ? 0 : y >= 0 ? 1 - x / s : 3 + x / s; }
    for (int t = 1; t < c; t++) for (int o = t; o && ang[o] < ang[o - 1]; o--) { float g = ang[o]; ang[o] = ang[o - 1]; ang[o - 1] = g; u8 b = L[o]; L[o] = L[o - 1]; L[o - 1] = b; }
    for (bool cut = true; cut && c > 3;) { cut = false; for (int t = 0; t < c; t++) { f4 A = hv(h, L[(t + c - 1) % c]), B = hv(h, L[t]), C = hv(h, L[(t + 1) % c]); if (dot(cross(B - A, C - B), m) <= 1e-5f * size * size) { for (int o = t; o + 1 < c; o++) L[o] = L[o + 1]; c--; cut = true; break; } } }
    int s = h.fs[h.nf]; if (c < 3 || s + c > HL) continue; for (int t = 0; t < c; t++) h.loop[s + t] = L[t]; float top; support(h, m, top); h.nx[h.nf] = m[0]; h.ny[h.nf] = m[1]; h.nz[h.nf] = m[2]; h.nd[h.nf] = top; h.fs[++h.nf] = s + c;
  }
  if (h.nf < 4) return -1; padf(h);
  for (int f = 0; f < h.nf; f++) for (int t = h.fs[f]; t < h.fs[f + 1]; t++) { int a = h.loop[t], b = h.loop[t + 1 == h.fs[f + 1] ? h.fs[f] : t + 1]; if (a > b) continue; for (int g = 0; g < h.nf; g++) if (g != f) for (int o = h.fs[g]; o < h.fs[g + 1]; o++) if (h.loop[o] == b && h.loop[o + 1 == h.fs[g + 1] ? h.fs[g] : o + 1] == a && h.ne < HE) { h.e[h.ne++] = {(u8)a, (u8)b, (u8)f, (u8)g}; g = h.nf; break; } }
  h.lo = lo; h.hi = hi; h.mid = S(0); for (int i = 0; i < h.nv; i++) h.mid += hv(h, i); h.mid = h.mid * S(1.f / h.nv); h.in = 1e30f; for (int f = 0; f < h.nf; f++) h.in = minF(h.in, h.nd[f] - dot(hn(h, f), h.mid)); h.in = maxF(0, h.in); return gHulls++;
}
static void boxHull(Hull& h, f4 a) {
  static const u8 L[24] = {1, 3, 7, 5, 0, 4, 6, 2, 2, 6, 7, 3, 0, 1, 5, 4, 4, 5, 7, 6, 0, 2, 3, 1}; static const u8 E[12][4] = {{0, 1, 3, 5}, {2, 3, 2, 5}, {4, 5, 3, 4}, {6, 7, 2, 4}, {0, 2, 1, 5}, {1, 3, 0, 5}, {4, 6, 1, 4}, {5, 7, 0, 4}, {0, 4, 1, 3}, {1, 5, 0, 3}, {2, 6, 1, 2}, {3, 7, 0, 2}};
  h.nv = 8; h.nf = 6; h.ne = 12; for (int i = 0; i < 8; i++) { h.x[i] = i & 1 ? a[0] : -a[0]; h.y[i] = i & 2 ? a[1] : -a[1]; h.z[i] = i & 4 ? a[2] : -a[2]; } for (int f = 0; f < 6; f++) { float s = f & 1 ? -1 : 1; h.nx[f] = f >> 1 == 0 ? s : 0; h.ny[f] = f >> 1 == 1 ? s : 0; h.nz[f] = f >> 1 == 2 ? s : 0; h.nd[f] = a[f >> 1]; h.fs[f] = f * 4; } h.fs[6] = 24; padf(h); for (int i = 0; i < 24; i++) h.loop[i] = L[i]; for (int i = 0; i < 12; i++) h.e[i] = {E[i][0], E[i][1], E[i][2], E[i][3]}; h.lo = -a; h.hi = a; h.mid = S(0); h.in = minF(a[0], minF(a[1], a[2]));
}
