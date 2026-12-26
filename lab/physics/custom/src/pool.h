// 线程池。一个阶段拆成 n 块，谁空谁领；主线程也干活，做完才往下走。一步里有一两百个小阶段，所以帮手在一步之内空转等活，步与步之间才睡。
// 做完几块攒着一起报，少抢同一条缓存线。阶段没报完之前不会换下一个，所以手里有活时 word 一定还是这个阶段的。
// word 把“第几个阶段、共几块、领到第几块”塞进同一个 64 位数，一次原子加就领到一块，不会把旧阶段的号领到新阶段头上。
#pragma once
#include "simd.h"
typedef void (*Fn)(int block, int tid);
struct alignas(64) Line { u64 v; char pad[56]; };
static Line gWord, gDone, gSleep, gSeq, gLive, gPark, gWait; static Fn gJob; static int gT = 1, gMax = 1, gBase = 1; static u32 gStage;
#define LD(x) __atomic_load_n(&(x).v, __ATOMIC_SEQ_CST)
#define ST(x, y) __atomic_store_n(&(x).v, (u64)(y), __ATOMIC_SEQ_CST)
#define ADD(x, y) __atomic_fetch_add(&(x).v, (u64)(y), __ATOMIC_SEQ_CST)
INL u32 wi(u64 w) { return w & 0xfffff; } INL u32 wn(u64 w) { return w >> 20 & 0xfffff; }
static void wakeAll() {
#if defined(__wasm__) && defined(THREADS)
  if (LD(gSleep)) { ADD(gSeq, 1); __builtin_wasm_memory_atomic_notify((int*)&gSeq.v, 64); }
#endif
}
static void run(Fn f, int n) {
  if (n <= 0) return; if (gT == 1 || n == 1) { for (int i = 0; i < n; i++) f(i, 0); return; }
  gJob = f; ST(gDone, 0); gStage++; ST(gWord, (u64)gStage << 40 | (u64)n << 20); wakeAll();
  u32 mine = 0; for (;;) { u32 i = wi(ADD(gWord, 1)); if (i >= (u32)n) break; f(i, 0); mine++; } if (mine) ADD(gDone, mine);
  for (int k = 0; LD(gDone) != (u64)n;) if (++k > 20000) { k = 0; // 帮手被系统换下去了（核不够、别的程序在抢）：睡下让出核，它报完数就来叫醒
#if defined(__wasm__) && defined(THREADS)
    // 不能靠“睡 50 微秒”：Windows 的定时睡眠一格 15.6 毫秒，一睡就是一帧（真 Windows 上量过）；叫醒只要 0.02 毫秒。先举牌再看一眼数，和帮手的“先报数再看牌”对上，不会漏叫。4 毫秒只是保险
    ST(gWait, 1); const u64 d = LD(gDone); if (d != (u64)n) __builtin_wasm_memory_atomic_wait32((int*)&gDone.v, (int)(u32)d, 4000000); ST(gWait, 0);
#endif
  }
}
#if defined(__wasm__) && defined(THREADS)
extern "C" __attribute__((export_name("helper"))) void helper(int tid) {
  int spin = 0; for (;;) {
    if (tid >= __atomic_load_n(&gT, __ATOMIC_RELAXED) && LD(gLive) != 2) { const u32 q = (u32)LD(gPark); if (tid >= __atomic_load_n(&gT, __ATOMIC_SEQ_CST)) __builtin_wasm_memory_atomic_wait32((int*)&gPark.v, (int)q, -1); continue; } // 这会儿用不着这么多人
    u64 w = LD(gWord); if (wi(w) < wn(w)) { w = ADD(gWord, 1); if (wi(w) < wn(w)) { const Fn f = gJob; u32 mine = 0; const u32 n = wn(w); do { f(wi(w), tid); mine++; w = LD(gWord); if (wi(w) >= n) break; w = ADD(gWord, 1); } while (wi(w) < n); ADD(gDone, mine); if (LD(gWait)) __builtin_wasm_memory_atomic_notify((int*)&gDone.v, 1); } spin = 0; continue; }
    if (++spin < (LD(gLive) ? 200000 : 2000)) continue;
    if (LD(gLive) == 2) return; u32 q = (u32)LD(gSeq); ADD(gSleep, 1); w = LD(gWord); if (wi(w) >= wn(w)) __builtin_wasm_memory_atomic_wait32((int*)&gSeq.v, (int)q, -1); ADD(gSleep, -1); spin = 0; if (LD(gLive) == 2) return;
  }
}
#endif
/** 换人数，把停着的帮手叫起来重新看一眼。不叫的话，新开的池子里帮手报到时人数还是 1，会一直睡到引擎自己试人数那步（六十多步以后） */ static void setT(int t) {
  __atomic_store_n(&gT, t, __ATOMIC_SEQ_CST);
#if defined(__wasm__) && defined(THREADS)
  ADD(gPark, 1); __builtin_wasm_memory_atomic_notify((int*)&gPark.v, 64);
#endif
}
/** 用几条线程自己试出来：核被别的程序占着时，人多反而慢（空转的帮手和主线程抢核）。每隔一秒拿人数减半或翻倍试五步，按“每份活多少毫秒”的中位数比，快百分之七以上才换。结果和人数无关，所以随时能变 */
static void crew(double ms, int work) { static double q[5]; static int n, age, base, dir; static double was; if (work < 300) return; if (gBase != base) { base = gBase; n = age = 0; } q[n++ % 5] = ms / work; if (n < 5) return; double a[5]; for (int i = 0; i < 5; i++) { double v = q[i]; int j = i; while (j && a[j - 1] > v) { a[j] = a[j - 1]; j--; } a[j] = v; } int t = gT; 
  if (gT != gBase) { if (a[2] < was * 0.93) { gBase = t; } t = gBase; n = 0; age = 0; } else if (++age > 60) { was = a[2]; dir ^= 1; t = dir ? (gBase + 1) / 2 : gBase * 2 < gMax ? gBase * 2 : gMax; n = 0; age = 0; }
  if (t != gT) setT(t); }
