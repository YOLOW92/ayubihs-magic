// 新特效（网址带 fx2=1 才有）各部分共用的约定。
import type * as THREE from 'three';
import type { Ctx, FxHandle, FxKind, FxParams, V3 } from '../../core/contracts';

/** 一路特效。放在 src/fx/v2/parts/<名>.ts，导出 create()，外壳自动收，互相不用改对方的文件 */
export interface Part {
  name: string;
  /** 从旧特效手里接过来的种类。没接的照旧由旧特效画 */
  kinds: FxKind[];
  init(S: Shared): Promise<void>;
  /** 事件和法术都走这里。now 用 S.ctx.time.now + delay 当出生时刻；返回 null 表示这一次不接，交回旧特效去画。重复的、故意不画的要返回一个空把手（alive: false），不能返回 null */
  spawn(kind: FxKind, p: FxParams, delay: number): FxHandle | null;
  /** 每帧求值：只能由 now 和出生时记下的参数决定画面，不许累加。不分配对象，不打射线，不生新东西（将来要能搬去别的线程） */
  late(now: number): void;
  /** 倒流松手：created 晚于 now 的作废。重置时传 -1e8 */
  cut(now: number): void;
  /** 自查：把这一刻的全部绘制数据交出来，倒回来再推一遍必须一样 */
  probe?(now: number): Float32Array;
  stats?(): Record<string, number | string>;
}

/** 尘图：以路口为中心的一张俯视图，每帧由来源表重画一遍，尘潮、落地扬尘、裂缝土雾、冷雾、龙卷脚下的裙边全进这一张，步进一次画完，来源再多也是一个价 */
export interface DustField {
  /** 沿街道推进的尘潮：出生时算一次到达时间场（避开楼），之后只读。mass 吨 */
  surge(o: { pos: V3; size: V3; mass: number; born: number; created: number; tint?: V3 }): void;
  /** 贴地的一小团：半径按 r0 → r1 长，tau 快慢，h 高度（米），rho 浓度（每米消光），life 秒 */
  splat(o: { pos: V3; r0: number; r1: number; tau: number; h: number; rho: number; life: number; tint: V3; born: number; created: number; vel?: V3; swirl?: number }): void;
  /** 某处某刻的浓度（每米），给别的特效和声音判断镜头是不是在尘里 */
  at(x: number, y: number, z: number, now: number): number;
}
export interface CardSpec {
  layer: string; x: number; y: number; z: number; /** 格子高（米） */ h: number; /** 模拟时间 */ t: number; opacity: number; /** 自发光倍数，1 = 图里记的温度照实画 */ glow: number; tint: V3;
  /** 底边落在哪：贴地 / 悬空 / 贴着法线为 n 的墙 */ sit: 'ground' | 'air' | 'wall'; n?: V3; flip?: boolean; roll?: number; /** 软接触的厚度（米） */ thick?: number;
}
/** 高分辨率序列图（芯、壳、烟分开的那一套） */
export interface Cards { put(c: CardSpec): void; /** 这一层某一刻的总发光量 0..1、重心高度 0..1、亮度色温（开），火光照这个走 */ glow(layer: string, t: number): { e: number; y: number; k: number } }
/** 小体积：主角火球。火龙卷、狂风、寒潮的雾由法术自己画 */
export interface Volumes { put(o: { clip: string; x: number; y: number; z: number; /** 体积边长（米） */ size: number; t: number; yaw: number; glow: number; opacity: number; /** 整体自转，弧度 */ spin?: number }): boolean }

export interface Shared {
  ctx: Ctx; /** 半分辨率特效层 */ layer: THREE.Scene;
  /** 三维噪声（64 立方，单通道，可平铺），步进和细节共用一张 */ noise3: THREE.Data3DTexture;
  /** 各路着色器都要的 uniform：深度、分辨率、雾、天光、灯格子、闪电。直接并进自己的 uniforms */ u: Record<string, THREE.IUniform>;
  dust: DustField | null; cards: Cards | null; volumes: Volumes | null;
  /** 填充量总管：先报这一帧想画多少（占屏比例 × 层数或步数折算），返回 0..1 的配额，乘到步数或透明度上 */
  fill(part: string, want: number): number;
  /** 龙卷、火龙卷扫过 (x,z)，born 以后的灰还剩几成：1 没动，0 吹干净。按轨迹求值，倒流成立 */
  swept(x: number, z: number, born: number): number;
  /** 同类、同地、within 秒内只出一次 */
  once(kind: string, pos: V3, dist: number, within: number): boolean;
  /** 把这几个场景里现在看得见的着色器交出去编。当场交完就能把东西藏回去，不用等；都交完了由总管一起等 */ compile(...scenes: THREE.Scene[]): void;
}
