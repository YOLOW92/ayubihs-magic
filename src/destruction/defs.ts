// 主线程和物理线程共用的编号、消息格式。改这里两边要一起改。
import type { DamageQuery, ForceField, MatKind, V3 } from '../core/contracts';
import type { Drive } from './drive';

export const MATS: MatKind[] = ['concrete', 'tile', 'brick', 'steel', 'glass', 'wood', 'asphalt', 'plastic', 'car', 'fabric', 'soil'];
export const M = { concrete: 0, tile: 1, brick: 2, steel: 3, glass: 4, wood: 5, asphalt: 6, plastic: 7, car: 8, fabric: 9, soil: 10 } as const;
export const KINDS = ['column', 'beam', 'slab', 'wall', 'glass', 'stair', 'prop', 'sign', 'core'] as const;
export const K = { column: 0, beam: 1, slab: 2, wall: 3, glass: 4, stair: 5, prop: 6, sign: 7, core: 8 } as const;

/** 构件或碎块现在归谁：静止在原位、看不见、或某个动体（>=0，体号） */
export const REST = -1, HIDDEN = -2;
/** ops 里的 owner 编码：体号加这个标志 = 体的坐标就是这块自己的坐标；不加 = 体的坐标是整件资产的坐标 */
export const SINGLE = 1 << 20;
/** 每个活动体在快照里占几个数：体号、位置 3、四元数 4、缩放（淡出用） */
export const STRIDE = 9;
/** 体号一共几个。死掉的号要等历史过去（约一分钟）才能再用，九个法术轮着放一分钟要用掉两万多个，所以比同时活着的多得多。引擎里的刚体另有自己的号（上限 16384，活着的才占），和这个无关；关键帧里按 16 位存，不能超过 65535 */
export const MAX_BODIES = 32768;
/** 网址没写 phys= 时用哪个物理：new 是自写解算器（engine/），old 是 Rapier，留着当退路 */ export const PHYS: 'old' | 'new' = 'new';

export interface ProtoDef {
  kind: number; mat: number; half: V3; mass: number; toughness: number;
  /** 0 盒 1 凸包 2 无 */ collider: number; hull?: Float32Array;
  chunks: { pos: V3; half: V3; mass: number }[];
}
export interface AssetDef {
  name: string; size: V3; protos: ProtoDef[];
  /** 每件 9 个数：原型号、位置 3、四元数 4、楼层 */ pieces: Float32Array; anchored: Uint8Array;
  /** 每条 3 个数：a、b、强度 kN */ links: Float32Array;
}

export type Cmd =
  | { c: 'asset'; id: number; def: AssetDef }
  | { c: 'spawn'; asset: number; id: number; base: number; pos: V3; yaw: number; fixed: boolean }
  | { c: 'damage'; q: DamageQuery }
  | { c: 'field'; id: number; f: ForceField | null }
  | { c: 'launch'; ext: number; pos: V3; vel: V3; radius: number; density: number; hit?: Partial<DamageQuery> }
  | { c: 'kill'; ext: number }
  | { c: 'drive'; id: number; o: Drive | null }
  | { c: 'ground'; x0: number; z0: number; step: number; nx: number; nz: number; y: Int16Array | Float32Array; scale: number }
  | { c: 'static'; boxes: { pos: V3; half: V3; yaw?: number; mat?: MatKind }[] }
  | { c: 'reset' };

export type ToWorker =
  | { k: 'init'; maxBodies: number; seed: number; /** 打印特别慢的步 */ log?: boolean; /** 楼层破坏那一套（fx2=1） */ ruin?: boolean; /** 用自写解算器（网址 phys=new） */ fast?: boolean; /** 指定几条线程，测试用；0 是按机器定 */ threads?: number }
  | { k: 'frame'; now: number; rewinding: boolean; det: boolean; cmds: Cmd[]; eye: V3; /** 镜头朝向 */ look?: V3 }
  | { k: 'sync'; id: number } | { /** 要那盘记带（tape.ts） */ k: 'tape' } | { k: 'replay'; text: string }
  | { k: 'warm'; def: AssetDef } | { k: 'hurry' } | { k: 'drill'; on: boolean }
  | { k: 'buf'; b: ArrayBuffer };

/** 事件：种类和 GameEvents 同名，字段也一致 */
export type SimEvent = { k: 'impact' | 'fracture' | 'glass' | 'collapse' | 'dust' | 'spark' | 'shake'; e: Record<string, unknown> };

export interface Snap {
  k: 'snap'; t: number; h: number; n: number; buf: ArrayBuffer;
  /** 成对：[块号, 归属编码] */ ops: Int32Array;
  ev: SimEvent[];
  /** 落成石堆的细料：每笔 5 个数，落地时刻、x、z、立方米、摊开半径 */ dep: number[];
  /** 投射物外部号 → 体号，-1 表示没了 */ ext: [number, number][];
  oldest: number; rew: boolean; settled: boolean; /** 整个世界重来：画面先回到初始再套 ops */ reset: boolean;
  /** 成对：[楼号, 发抖程度] */ trem: number[];
  /** 成对：[块号, 磨损 0..1]，fx2 才有 */ wear?: number[]; /** 拉着断板的钢筋，每根 12 个数（ruin/sim.ts），变了才带 */ rope?: number[];
  stats: Record<string, number>; /** 按时刻表走着的整件：成对 [件号, 体号] */ drv?: number[];
}
export type FromWorker = Snap | { k: 'ready'; /** 用的哪个引擎、几条线程 */ phys: string } | { k: 'warm'; per: number; ms: number } | { k: 'sync'; id: number } | { k: 'tape'; text: string } | { k: 'error'; msg: string };
