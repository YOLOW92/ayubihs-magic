// 引擎自带的 Math.hypot 要三四十纳秒，还造垃圾；全工程每帧要算几万次。换成能内联的写法，两纳秒。
// 主线程和物理线程各自在入口第一行引一次。参数超过三个时照旧走自带的。
const native = Math.hypot;
Math.hypot = function (a?: number, b?: number, c?: number, d?: number): number {
  // eslint-disable-next-line prefer-rest-params
  if (d !== undefined || b === undefined) return native(...(arguments as unknown as number[]));
  return c === undefined ? Math.sqrt(a! * a! + b * b) : Math.sqrt(a! * a! + b * b + c * c);
};
export {};
