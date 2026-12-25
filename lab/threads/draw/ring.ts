// 写端和放端共用的约定。命令环：一块共享内存，写端只往前写，放端只往前读，位置是不断加的整数（会绕回负数，只比差值）。
// 控制格沿用 lab/threads/core 的排法：Int32Array，等用 Atomics.wait（只有 Worker 能等），主线程只看一眼。
export const SIZE = 1 << 23, MASK = SIZE - 1; // 32 MB，按 4 字节一格
export const C = { /** 写到哪、放到哪 */ HEAD: 0, TAIL: 1, /** 同步问答：问的编号、答的编号、答案长度 */ ASK: 2, ANS: 3, LEN: 4, /** 放端正睡在环上 */ SLEEP: 5, /** 主线程正在做一帧，别走 */ INFRAME: 6, /** 放完几帧 */ DONE: 7, /** 测量用：放端累计忙了多少微秒、睡醒几次 */ BUSY: 8, WAKE: 9, /** 放端出过错 */ FAIL: 11 } as const;
export const OP = { WRAP: 1, FRAME: 2, CREATE: 3, COLD: 4, ASK: 5, DATA: 6, MULTI: 7, READ: 8, SIZE: 9, FENCE: 10 } as const;
export const MAKE = ['createBuffer', 'createFramebuffer', 'createProgram', 'createQuery', 'createRenderbuffer', 'createSampler', 'createTexture', 'createVertexArray', 'createShader'] as const;
/** 带一整块数据的调用。放端按这里的次序认 */
export const DATA = ['bufferData', 'bufferSubData', 'texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'compressedTexImage2D', 'compressedTexImage3D', 'compressedTexSubImage2D', 'compressedTexSubImage3D'] as const;
export const REPLY = 40 << 20, IDS = 1 << 16;
export interface Shared { ctl: SharedArrayBuffer; ring: SharedArrayBuffer; reply: SharedArrayBuffer; /** 计时查询、栅栏的结果：[第几次, 值] */ res: SharedArrayBuffer }
