// 人偶三个方向（建模、画面、物理和摆放）之间唯一的约定。说明在 docs/MANNEQUIN.md，改这里要同时改那边。
import type { V3 } from '../core/contracts';

/** 物理件的次序，写死。recipe.parts、替身 json 的 pieces、槽位都按它排；没有的件留空位，不挪号 */
export const PART = { base: 0, hips: 1, leg: 2, torso: 3, head: 4, armL: 5, armR: 6, propL: 7, propR: 8 } as const;
export const PARTS = 9;
/** 碎块接在后面：躯干 4 块、胯腿 3 块 */
export const FRAGS = 7;
/** 每个人偶固定占这么多个绘制槽：0 整体，1..9 单件，10..16 碎块。槽号 = 人偶号 * SLOTS + k，运行中不借不还 */
export const SLOTS = 1 + PARTS + FRAGS;
/** 一个人偶最多几个（开缓冲用）；实际摆几个看 place.json */
export const MAX_DUMMIES = 240;

/** 顶点属性 zone.x：这一片是什么。表面做法按 recipe.surf[zone] 查，颜色按 palette 行查 */
export const ZONE = { paint: 0, hair: 1, top: 2, inner: 3, bottom: 4, shoes: 5, prop: 6, metal: 7, raw: 8, edge: 9, screen: 10, trim: 11 } as const;
export const ZONES = 12;
/** 表面做法，也是 weave 贴图数组的层号（后三种没有贴图层） */
export const SURF = { plain: 0, denim: 1, wool: 2, knit: 3, nylon: 4, leather: 5, frp: 6, fibre: 7, metal: 8, screen: 9, clear: 10 } as const;

/** 索引区间，单位是"个索引"，从整个索引缓冲的开头数 */
export type Range = [start: number, count: number];
export interface RecipePart {
  /** PART 里的号 */ i: number;
  /** 三级细节各自的区间。三级的顶点都在人偶坐标里：脚底中心为原点，+Y 上，脸朝 +Z */ lod: [Range, Range, Range];
  /** 这一件的质心（人偶坐标），等于替身 json 里 pieces[k].t */ c: V3;
  /** 以 c 为心的包围球半径 */ r: number;
}
export interface RecipeFrag { /** 从哪一件碎出来 */ of: number; /** 第几块，和替身 chunks 同序 */ k: number; range: Range; c: V3; r: number }
export interface Recipe {
  id: string; body: 'f' | 'm'; pose: string; outfit: string; mirror: boolean; height: number;
  /** 替身资产名（不带路径和扩展名） */ proxy: string;
  /** 整体的三级区间：等于各件区间首尾相接，一次画完 */ whole: [Range, Range, Range];
  parts: RecipePart[]; frags: RecipeFrag[];
  /** 镜像版：包里不另存网格，区间都是空的，载入时从这个配方翻出来 */ of?: string;
  /** 透明件（伞面、眼镜片）的区间，另一批画；没有就不写 */ clear?: { part: number; range: Range }[];
  /** 每个 zone 用哪种 SURF，长 ZONES */ surf: number[];
  /** 可用的配色行号（palettes 的下标），摆放时按种子挑 */ palettes: number[];
}
/** public/assets/mannequin/dummies.json */
export interface DummyFile {
  version: 1;
  /** dummies.bin 里各段的字节偏移和元素个数，全部小端、按 4 字节对齐 */
  sections: { position: [number, number]; normal: [number, number]; uv: [number, number]; zone: [number, number]; index: [number, number] };
  /** position 存 int16，乘它得米 */ scale: number;
  /** 每行 ZONES 个 [r,g,b,粗糙度]，sRGB 0..255 */ palettes: [number, number, number, number][][];
  /** weave.webp 每一层一格盖多少米（下标 = SURF），贴图坐标 = uv 米 / tile */ tile?: number[];
  recipes: Recipe[];
}
/** public/assets/mannequin/place.json 的一行 */
export interface Spot { r: string; /** r 这个配方还没做出来时，按姿势大类（W S C D）挑一个顶上 */ pose?: string; p: V3; yaw: number; /** 0..1，决定配色、旧痕、大小 */ seed: number; /** 落脚在什么上：地面高度现取，其余用 p[1] */ on: 'ground' | 'bench' | 'window'; zone: 'cross' | 'corner' | 'walk' | 'stop' | 'window'; /** 0 露天 1 室内，室内不湿、补一点店里的光 */ indoor?: number }
export interface PlaceFile { version: 1; spots: Spot[] }

/** 物理 → 画面。画面每帧只读它，自己不存任何位姿历史，所以倒流自动成立 */
export interface Link {
  readonly count: number;
  recipe(d: number): Recipe; spot(d: number): Spot;
  /** 每帧由 index.ts 在破坏模块之后调一次；没有一个在动就直接返回 */
  sync(): void;
  /** 位姿或归属这一帧变了的人偶号，前 nDirty 个有效；数组复用 */
  readonly dirty: Int32Array; readonly nDirty: number;
  /** 0 从没动过或已经原样回来 1 还连着整体在动 2 散了 */
  readonly state: Uint8Array;
  /** state 不是 2 时：整体位姿写进 out[0..6]（位置 3、四元数 4） */
  whole(d: number, out: Float64Array): void;
  /** 单件（k 按 PART）或碎块（k = PARTS + 第几块）的位姿，out[0..7]，第 8 个数是缩放（破坏模块淡出用）。返回 false = 现在看不见 */
  part(d: number, k: number, out: Float64Array): boolean;
  /** 这一帧的动静，给声音用：前 nEv 条有效，每条 EV 个数 [种类, 人偶号, 件号（同 part 的 k，-1 = 整个）, x, y, z, 速度变化 米每秒, 质量 千克]。
   *  种类 0 磕碰 1 从接缝脱开 2 壳碎。由位姿差分得出；倒流、重置那一帧恒为 0 条 */
  readonly ev: Float32Array; readonly nEv: number;
}
export const EV = 8;
/** src/mannequin/sound.ts 导出 createSound(ctx, link): Promise<Sound>。文件不在就没有声音，不影响别的。index.ts 每帧在 link.sync() 之后调 update */
export interface Sound { update(now: number, rewinding: boolean): void; reset?(): void; stats?(): Record<string, number | string> }
/** 画面 → 物理和摆放 */
export interface Look {
  /** 场面变了的人偶改槽位矩阵，时间推进伤痕；每帧在 link.sync() 之后调一次 */ update(now: number): void;
  /** 伤痕：0 焦 1 霜 2 灰。at 是世界坐标的中心，倒流到 birth 之前自动退掉 */
  scar(d: number, ch: 0 | 1 | 2, birth: number, amount: number, at: V3, radius: number): void;
  /** 倒流松手：晚于 now 的伤痕作废 */ prune(now: number): void; reset(): void;
  stats(): Record<string, number>;
}
/** 实例贴图一行放几个人偶；每个人偶四个纹素（见 look.ts） */
export const INST = 32;
