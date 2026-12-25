// 物理引擎的统一接口。一个引擎只要实现 Flat，就能进两种跑法：
//   整局（full）：facade.ts 把 Flat 包成 Rapier 的样子，交给我们自己的 Sim（断裂、连接、停稳、倒流都是游戏里那份代码）；
//   定格（snap）：从整局里截下来的一刻，所有引擎从同一份位姿和速度出发，只比引擎本身。
// 单位：米、千克、秒。四元数次序 x y z w。编号由引擎给，从 0 起的小整数，删掉以后可以再用。
export interface ShapeDef {
  /** 挂在哪个体上，-1 是不动的世界 */ body: number;
  /** 0 盒 1 凸包 2 球 3 一组不动的盒子（地面、挡体，按 20 米一块并好的） */ kind: 0 | 1 | 2 | 3;
  /** 盒：半边长；球：x 是半径 */ half: [number, number, number];
  /** 凸包：点，xyz 依次 */ pts?: Float32Array;
  /** 一组盒子：每个 10 个数，中心 3、四元数 4、半边长 3 */ boxes?: Float32Array;
  /** 相对体的位姿 */ local: ArrayLike<number>;
  mass: number; /** 主惯量，绕形状自己的中心和轴 */ inertia: [number, number, number];
  friction: number; restitution: number;
  /** 高 16 位是自己在哪几组，低 16 位是和哪几组碰，两边都点头才碰（同 Rapier） */ groups: number;
  /** 法向合力超过它就报一次撞击，单位牛；Infinity 不报。两边都有就取小的 */ report: number;
}
export interface BodyDef { dynamic: boolean; pose: ArrayLike<number>; vel?: ArrayLike<number>; linDamp: number; angDamp: number; ccd: boolean }
export interface Flat {
  readonly name: string;
  body(d: BodyDef): number; dropBody(id: number): void; setType(id: number, dynamic: boolean): void; setPose(id: number, pose: ArrayLike<number>): void; setDamp(id: number, lin: number, ang: number): void;
  /** 实际质量（各形状之和） */ mass(id: number): number;
  /** 一批体的速度：list 前 n 个是体号，vel 按体号存，每个 6 个数：线速度 3、角速度 3 */ setVel(list: Int32Array, n: number, vel: Float32Array): void;
  shape(d: ShapeDef): number; dropShape(id: number): void; setGroups(id: number, g: number): void;
  /** 往前走 h 秒，走完才返回 */ step(h: number): void;
  /** 一批体的现状，按体号写进 pose（每个 7 个数）和 vel（每个 6 个数） */ read(list: Int32Array, n: number, pose: Float64Array, vel: Float32Array): void;
  /** 这一步的撞击报告：形状 1、形状 2、法向合力的大小之和、合力向量（作用在形状 1 上的反向，同 Rapier 的 totalForce） */ reports(cb: (s1: number, s2: number, mag: number, fx: number, fy: number, fz: number) => void): void;
  /** 现在真的挨着 s 的形状 */ touching(s: number, cb: (other: number) => void): void;
  /** 可不做。这一步走完以后，停稳判断会对哪些体问 touching；多线程的引擎趁算这一步时顺手答好 */ want?(bodies: ArrayLike<number>): void;
  /** 引擎自己知道的数：各阶段毫秒、接触对、接触点…… 名字见 README */ stats?(): Record<string, number>;
  free(): void;
}
export interface Options { /** 开几条线程，单线程的引擎忽略 */ threads: number; /** 让引擎自己的睡眠生效；0 就是全程都算 */ sleep: boolean; /** 引擎自己的附加选项，命令行 X=键:值,键:值 */ extra: Record<string, string> }
export interface Engine { name: string; note: string; make(o: Options): Promise<() => Flat>; /** 有的话，整局跑法直接用这个模块，不经过 facade（只有原样的 Rapier 用） */ native?(o: Options): Promise<unknown> }
