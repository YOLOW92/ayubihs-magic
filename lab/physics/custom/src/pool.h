// 线程池。一个阶段拆成 n 块，谁空谁领；主线程也干活，做完才往下走。一步里有一两百个小阶段，所以帮手在一步之内空转等活，步与步之间才睡。
// word 把“第几个阶段、共几块、领到第几块”塞进同一个 64 位数，一次原子加就领到一块，不会把旧阶段的号领到新阶段头上。
#pragma once
#include "simd.h"
typedef void (*Fn)(int block, int tid);
struct alignas(64) Line { u64 v; char pad[56]; };
static Line gWord, gDone, gSleep, gSeq, gLive; static Fn gJob; static int gT = 1; static u32 gStage;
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
  for (;;) { u32 i = wi(ADD(gWord, 1)); if (i >= (u32)n) break; f(i, 0); ADD(gDone, 1); }
  while (LD(gDone) != (u64)n) {}
}
#if defined(__wasm__) && defined(THREADS)
extern "C" __attribute__((export_name("helper"))) void helper(int tid) {
  int spin = 0; for (;;) {
    u64 w = LD(gWord); if (wi(w) < wn(w)) { w = ADD(gWord, 1); if (wi(w) < wn(w)) { gJob(wi(w), tid); ADD(gDone, 1); } spin = 0; continue; }
    if (++spin < (LD(gLive) ? 200000 : 2000)) continue;
    if (LD(gLive) == 2) return; u32 q = (u32)LD(gSeq); ADD(gSleep, 1); w = LD(gWord); if (wi(w) >= wn(w)) __builtin_wasm_memory_atomic_wait32((int*)&gSeq.v, (int)q, -1); ADD(gSleep, -1); spin = 0; if (LD(gLive) == 2) return;
  }
}
#endif
