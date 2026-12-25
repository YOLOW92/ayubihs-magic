// 四宽浮点。用 clang 的向量扩展写，同一份代码能编成 wasm SIMD，也能编成本机程序拿去查错。
#pragma once
#include <stdint.h>
typedef float f4 __attribute__((vector_size(16)));
typedef int32_t i4 __attribute__((vector_size(16)));
typedef uint32_t u32; typedef uint64_t u64; typedef uint8_t u8; typedef uint16_t u16;
#define INL static inline __attribute__((always_inline))
#define NOI __attribute__((noinline))
#ifdef __wasm__
#include <wasm_simd128.h>
INL f4 vmin(f4 a, f4 b) { return (f4)wasm_f32x4_pmin((v128_t)a, (v128_t)b); }
INL f4 vmax(f4 a, f4 b) { return (f4)wasm_f32x4_pmax((v128_t)a, (v128_t)b); }
INL f4 vsqrt(f4 a) { return (f4)wasm_f32x4_sqrt((v128_t)a); }
INL f4 vabs(f4 a) { return (f4)wasm_f32x4_abs((v128_t)a); }
INL int bits(i4 m) { return wasm_i32x4_bitmask((v128_t)m); }
INL f4 sel(i4 m, f4 a, f4 b) { return (f4)wasm_v128_bitselect((v128_t)a, (v128_t)b, (v128_t)m); }
#else
#include <immintrin.h>
INL f4 vmin(f4 a, f4 b) { return (f4)_mm_min_ps((__m128)a, (__m128)b); }
INL f4 vmax(f4 a, f4 b) { return (f4)_mm_max_ps((__m128)a, (__m128)b); }
INL f4 vsqrt(f4 a) { return (f4)_mm_sqrt_ps((__m128)a); }
INL f4 vabs(f4 a) { return (f4)_mm_andnot_ps(_mm_set1_ps(-0.f), (__m128)a); }
INL int bits(i4 m) { return _mm_movemask_ps((__m128)m); }
INL f4 sel(i4 m, f4 a, f4 b) { return (f4)_mm_or_ps(_mm_and_ps((__m128)m, (__m128)a), _mm_andnot_ps((__m128)m, (__m128)b)); }
#endif
INL f4 S(float x) { return f4{x, x, x, x}; }
INL f4 V(float x, float y, float z, float w = 0) { return f4{x, y, z, w}; }
INL float sqrtF(float x) { return __builtin_sqrtf(x); } INL float absF(float x) { return __builtin_fabsf(x); }
INL float minF(float a, float b) { return a < b ? a : b; } INL float maxF(float a, float b) { return a > b ? a : b; }
INL int minI(int a, int b) { return a < b ? a : b; } INL int maxI(int a, int b) { return a > b ? a : b; }
#define SH(a, x, y, z, w) __builtin_shufflevector(a, a, x, y, z, w)
INL f4 yzx(f4 a) { return SH(a, 1, 2, 0, 3); } INL f4 zxy(f4 a) { return SH(a, 2, 0, 1, 3); }
INL f4 cross(f4 a, f4 b) { return yzx(a * yzx(b) - yzx(a) * b); }
INL float dot(f4 a, f4 b) { f4 m = a * b; return m[0] + m[1] + m[2]; }
INL float len(f4 a) { return sqrtF(dot(a, a)); }
INL f4 norm(f4 a) { return a * S(1 / len(a)); }
INL void tr4(f4& a, f4& b, f4& c, f4& d) { f4 p = __builtin_shufflevector(a, b, 0, 4, 1, 5), q = __builtin_shufflevector(c, d, 0, 4, 1, 5), r = __builtin_shufflevector(a, b, 2, 6, 3, 7), s = __builtin_shufflevector(c, d, 2, 6, 3, 7); a = __builtin_shufflevector(p, q, 0, 1, 4, 5); b = __builtin_shufflevector(p, q, 2, 3, 6, 7); c = __builtin_shufflevector(r, s, 0, 1, 4, 5); d = __builtin_shufflevector(r, s, 2, 3, 6, 7); }
/** 旋转矩阵，按列放 */ struct M3 { f4 x, y, z; };
INL f4 mul(const M3& m, f4 v) { return m.x * S(v[0]) + m.y * S(v[1]) + m.z * S(v[2]); }
INL M3 trans(const M3& m) { f4 a = m.x, b = m.y, c = m.z, d = S(0); tr4(a, b, c, d); return {a, b, c}; }
INL f4 tmul(const M3& m, f4 v) { f4 a = m.x * v, b = m.y * v, c = m.z * v, d = S(0); tr4(a, b, c, d); return a + b + c; }
INL M3 mat(f4 q) { float a = q[0], b = q[1], c = q[2], w = q[3]; return {V(1 - 2 * (b * b + c * c), 2 * (a * b + c * w), 2 * (a * c - b * w)), V(2 * (a * b - c * w), 1 - 2 * (a * a + c * c), 2 * (b * c + a * w)), V(2 * (a * c + b * w), 2 * (b * c - a * w), 1 - 2 * (a * a + b * b))}; }
INL f4 qmul(f4 a, f4 b) { return V(a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]); }
INL f4 qnorm(f4 q) { f4 m = q * q; return q * S(1 / sqrtF(m[0] + m[1] + m[2] + m[3])); }
INL f4 L3(const float* p) { return V(p[0], p[1], p[2]); }
extern "C" { void* memcpy(void*, const void*, __SIZE_TYPE__); void* memset(void*, int, __SIZE_TYPE__); }
