// 共享内存的公共约定，和 lab/physics/islands/tables.ts、worker.ts 同一套：一张表按 64 字节对齐排开；控制格是 Int32Array，
// SEQ 加一就是号令，PENDING 减到 0 就是干完，CMD 是哪种活，FAIL 是出错的线程号加一。睡用 Atomics.wait（只有 Worker 能用），主线程只看一眼，绝不等。
type Ctor = Int32ArrayConstructor | Uint32ArrayConstructor | Float32ArrayConstructor | Float64ArrayConstructor | Uint8ArrayConstructor | Int16ArrayConstructor;
export type Spec = readonly (readonly [name: string, type: Ctor, count: number])[];
export type Table<S extends Spec> = { [P in S[number] as P[0]]: InstanceType<P[1]> } & { sab: SharedArrayBuffer | ArrayBuffer };
/** 不给 sab 就新建；没有共享内存时退回普通内存，主线程自己用，代码不用分两份 */
export function table<const S extends Spec>(spec: S, sab?: SharedArrayBuffer | ArrayBuffer): Table<S> {
  let n = 0; const at = spec.map(([, A, k]) => { n = (n + 63) & ~63; const o = n; n += A.BYTES_PER_ELEMENT * k; return o; }), b = sab ?? (typeof SharedArrayBuffer !== 'undefined' ? new SharedArrayBuffer(n) : new ArrayBuffer(n)), T = { sab: b } as Record<string, unknown>; spec.forEach(([k, A, c], i) => { T[k] = new A(b as ArrayBuffer, at[i], c); }); return T as Table<S>;
}
export const C = { SEQ: 0, PENDING: 1, CMD: 2, FAIL: 11 } as const;
/** 一份活的状态格：0 没活，1 发出，2 有人在算，3 算完。发活的那一帧末尾来收：还是 1 就抢回来自己算，2 就用上一帧的或等，3 直接用 */
export const JOB = { NONE: 0, SENT: 1, BUSY: 2, DONE: 3 } as const;
export const send = (c: Int32Array, i: number) => { Atomics.store(c, i, JOB.SENT); Atomics.notify(c, i); };
/** 抢到才许算 */ export const claim = (c: Int32Array, i: number) => Atomics.compareExchange(c, i, JOB.SENT, JOB.BUSY) === JOB.SENT;
export const done = (c: Int32Array, i: number) => { Atomics.store(c, i, JOB.DONE); Atomics.notify(c, i); };
