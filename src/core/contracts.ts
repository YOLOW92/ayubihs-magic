// 各模块之间的唯一约定。改这里要保证所有实现同步改完。
import type * as THREE from 'three';

export type V3 = [number, number, number];
export type Q4 = [number, number, number, number];
export type MatKind = 'concrete' | 'tile' | 'brick' | 'steel' | 'glass' | 'wood' | 'asphalt' | 'plastic' | 'car' | 'fabric' | 'soil';

/** 游戏时间。now 是模拟时间（秒），倒流时递减；real 永远递增。一切视觉都必须是 now 的函数，倒流才自动成立。 */
export interface GameTime { now: number; dt: number; real: number; realDt: number; scale: number; rewinding: boolean; frame: number }

export interface GameEvents {
  /** 爆炸光/冲击。strength 1 = 一枚爆炎 */
  explosion: { pos: V3; radius: number; strength: number; /** 贴着墙炸时墙面的朝外方向，火往这边喷 */ normal?: V3 };
  /** 物体撞击：声音、粉尘、火花按 mat 和 energy（焦耳量级）取 */
  impact: { pos: V3; normal: V3; energy: number; mat: MatKind };
  /** 一个构件碎裂 */
  fracture: { pos: V3; size: number; mat: MatKind; vel: V3; count: number };
  glass: { pos: V3; normal: V3; area: number; vel: V3 };
  /** 整层或整楼开始塌：mass 吨。慢镜头、低频声、街道粉尘潮由它触发 */
  collapse: { pos: V3; size: V3; mass: number; building: string };
  /** 大块落地扬尘 */
  dust: { pos: V3; radius: number; density: number; vel: V3 };
  spark: { pos: V3; dir: V3; count: number };
  ignite: { pos: V3; radius: number; duration: number };
  freeze: { pos: V3; radius: number };
  lightning: { from: V3; to: V3; strength: number };
  blackout: { pos: V3; radius: number; duration: number };
  quake: { pos: V3; dir: V3; length: number; strength: number };
  shake: { pos: V3; amount: number; duration: number };
  spell: { id: SpellId; phase: 'charge' | 'release' | 'end'; pos: V3 };
  rewind: { active: boolean };
  reset: Record<string, never>;
}
export interface Bus {
  on<K extends keyof GameEvents>(k: K, f: (e: GameEvents[K]) => void): () => void;
  emit<K extends keyof GameEvents>(k: K, e: GameEvents[K]): void;
}

export type SpellId = 'blast' | 'quake' | 'gravity' | 'lightning' | 'wind' | 'frost' | 'firestorm' | 'shatter' | 'meteor';

export interface System {
  name: string;
  init?(ctx: Ctx): void | Promise<void>;
  /** 每帧，按注册顺序。dt 是模拟时间步（倒流时为负） */
  update?(ctx: Ctx, dt: number): void;
  /** 所有 update 之后、渲染之前 */
  late?(ctx: Ctx, dt: number): void;
  /** 调试面板和测试台读取的数字 */
  stats?(): Record<string, number | string>;
}

export interface Hit { point: THREE.Vector3; normal: THREE.Vector3; distance: number; mat: MatKind; kind: 'ground' | 'static' | 'piece' | 'body'; id: number }

/** 力场。在物理线程里逐步计算；strength 是加速度量级 m/s^2（质量无关），maxMass 以上按比例减弱 */
export interface ForceField {
  type: 'attract' | 'vortex' | 'wind' | 'uplift' | 'zeroG';
  pos: V3; radius: number; strength: number;
  dir?: V3; height?: number; hold?: number; maxMass?: number; damping?: number; /** attract：团抱多紧（默认 1.1，越小越紧）、转多快（弧度每秒，默认 .3） */ pack?: number; spin?: number; /** zeroG：给了就让里面的东西一起以这个速度走，不论轻重 */ vel?: V3;
  /** vortex：四百公斤以上的大件（车）留在离地这段高度里绕圈，不飞出画面上沿 */ band?: [number, number];
}
export type DamageKind = 'blast' | 'quake' | 'crush' | 'cut' | 'frost' | 'heat' | 'wind';
export interface DamageQuery {
  shape: 'sphere' | 'capsule'; pos: V3; to?: V3; radius: number;
  /** 1 = 打碎一面普通混凝土外墙；3 = 打断承重柱；玻璃 0.1 就碎 */
  amount: number; kind: DamageKind;
  /** 中心处的速度变化 m/s，向外（或沿 dir） */
  impulse: number; dir?: V3; upBias?: number;
}

export interface Destruction extends System {
  /** 按 public/assets/city/<name>.json 摆一栋或一件 */
  spawn(name: string, pos: V3, yaw?: number, opts?: { static?: boolean }): Promise<number>;
  damage(q: DamageQuery): void;
  addField(f: ForceField): number;
  updateField(id: number, patch: Partial<ForceField>): void;
  removeField(id: number): void;
  /** 投射物，例如陨石。返回刚体号 */
  launch(o: { pos: V3; vel: V3; radius: number; density: number; onHitDamage?: Partial<DamageQuery> }): number;
  bodyPos(id: number, out: THREE.Vector3): boolean;
  /** spawn 或 launch 的编号都行：整件现在的位置和朝向（spawn 的物件按最重那一件的运动折算到资产原点）。车灯、招牌光跟着走用它 */
  bodyPose?(id: number, pos: THREE.Vector3, quat: THREE.Quaternion): boolean;
  /** 楼（spawn 编号）上某处的构件还在不在原位，local 是资产本地坐标。楼上的招牌灯、射灯据此熄灭 */
  standing?(id: number, local: V3): boolean;
  /** 射线打到的那一件（kind 是 piece 时的 id）现在还在原位吗 */
  resting?(part: number): boolean;
  /** spawn 编号 id 的第 k 件（先是 json 的 pieces，再接各件的碎块）现在的位姿：out 写位置 3、四元数 4、缩放 1。看不见时返回 false。电线挂点、散开的人偶跟着件走 */
  partPose?(id: number, k: number, out: Float64Array): boolean;
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, max: number): Hit | null;
  /** 角色胶囊移动用：返回修正后的位移和是否着地 */
  moveCapsule(pos: THREE.Vector3, delta: THREE.Vector3, radius: number, height: number): { grounded: boolean };
  groundHeight(x: number, z: number): number;
  /** 半径内的动体中心，供特效取用 */
  nearbyBodies(pos: V3, radius: number, max: number): { pos: V3; vel: V3; size: number; mat: MatKind }[];
  settled(): boolean;
  /** 有大楼正在整块往下坐：俯视图里没有它，它自己的天光按原来站着时算 */ sinking?(): boolean;
  reset(): void;
  /** 可以倒流的秒数 */
  readonly rewindDepth: number;
  /** 载入：几何都填好了，可以画第一帧 */ filled?(): Promise<void>;
  /** 载入：物理线程自己跑热了，可以排练塌楼 */ hot?(): Promise<void>;
  /** 载入：排练开始、结束 */ drill?(on: boolean): void;
  /** 让一个没有地基的整件按时刻表沿直线滑行（电车）。rows 每行 [起始时刻, 起始路程, 速度, 加速度]，位置 = 摆放位置 + dir * 路程；period 为 0 时用绝对时间。
   *  没人碰时不占物理；被打、被撞、被力场拉到，或传 null，当步变成普通动体，带着此刻的速度。hide：路程超出就不画、不碰撞。倒流到脱轨之前自动变回按表走 */
  drive?(id: number, o: { dir: V3; rows: Float64Array; period: number; hide: [number, number] } | null): void;
  /** 这一件现在是不是还在按表走 */
  driven?(id: number): boolean;
  /** 测试步进用：等物理线程把刚才那一步算完并回传。必须实现，否则截图不可复现 */
  sync?(): Promise<void>;
  /** 真实路面高度（人行道、放坡）。y[iz*nx+ix] * scale 是米，格点在 (x0+ix*step, z0+iz*step)。不调用就是 y=0 平地。街区模块 init 时调一次 */
  setGround?(g: { x0: number; z0: number; step: number; nx: number; nz: number; y: Int16Array | Float32Array; scale: number }): void;
  /** 不可破坏的静态盒子（远处的楼、护壁）。物理、射线、角色都会撞到 */
  /** 地面上后来隆起来的（陨石坑的土圈）和立着的石头：只管角色脚下、射线、特效的高度，不进刚体。rise 返回比 g 高出几米 */
  setRise?(o: { rise(x: number, z: number, g: number): number; rocks(x: number, z: number, r: number): { p: Float64Array; h: Float32Array }[] }): void;
  addStatic?(boxes: { pos: V3; half: V3; yaw?: number; mat?: MatKind }[]): void;
}

/** 特效。每个特效由 (种类, 出生时刻 now, 参数, 种子) 完全决定，按年龄求值，所以倒流自动倒放。 */
export type FxKind =
  | 'fireball' | 'smokeColumn' | 'dustPuff' | 'dustSurge' | 'shockwave' | 'heatHaze' | 'embers' | 'sparks' | 'glassBurst'
  | 'debrisSpray' | 'groundCrack' | 'groundDust' | 'lens' | 'lightningBolt' | 'frostSpread' | 'coldFog' | 'tornado' | 'fireTornado'
  | 'steam' | 'fire' | 'meteorTrail' | 'scorch' | 'waterSplash' | 'paper';
export interface FxHandle { set(patch: Partial<FxParams>): void; stop(fade?: number): void; readonly alive: boolean }
export interface FxParams { pos: V3; dir?: V3; to?: V3; radius: number; intensity?: number; duration?: number; color?: V3; vel?: V3; seed?: number }
export interface Fx extends System { spawn(kind: FxKind, p: FxParams): FxHandle }

/** 动态光池：总数固定，满了挤掉最弱的。curve(age 秒) 返回 0..1，倒流时同样按年龄求值 */
export interface Lights extends System {
  flash(o: { pos: V3; color: V3; intensity: number; range: number; duration: number; curve?: (age: number) => number; shadow?: boolean; /** 每格只留最亮的八盏，这盏再弱也留着（屋里照主角的那盏，不能被墙外的招牌灯挤掉） */ keep?: boolean; /** 聚光：照射方向和半角（弧度），不给就是点光 */ dir?: V3; angle?: number }): { pos: V3; intensity: number; stop(): void };
  /** 全屏瞬时照亮（落雷）。amount 1 = 街道接近全白 */
  skyFlash(amount: number, duration: number, dir?: V3, /** 雷柱钻进云里的那一点：云底从那儿亮起来 */ top?: V3): void;
}

export interface Render extends System {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
  /** 特效专用场景：半分辨率画、软粒子、再合成回主画面 */
  fxScene: THREE.Scene;
  /** 上一帧或本帧的线性深度，供软粒子和贴花 */
  depth: { texture: THREE.Texture | null; near: number; far: number };
  /** 屏幕空间扭曲源（热浪、引力透镜、冲击波）。每帧 late 前登记，strength 可正可负 */
  distort(o: { pos: V3; radius: number; strength: number; kind: 'lens' | 'haze' | 'ring' }): void;
  /** 贴地/贴墙贴花：焦黑、霜、裂缝。birth 是 now，倒流到 birth 之前自动消失 */
  decal(o: { pos: V3; normal: V3; radius: number; kind: 'scorch' | 'frost' | 'crack' | 'dust' | 'wet' | /** 雷劈出来的树枝状焦痕，先发红两秒 */ 'bolt'; birth: number; grow?: number; seed?: number }): void;
  /** 城市统一材质：贴图数组 + 顶点属性，见 render/material.ts 开头 */
  cityMaterial(kind: 'opaque' | 'glass'): THREE.Material;
  /** 供电 0..1，按位置衰减；落雷停电用 */
  setPower(pos: V3, radius: number, level: number): void;
  render(): void;
  /** 整体在移动的人物（可选）：每帧 late 前登记一次。TAA 重投影时，落在这根竖直圆柱里的像素先减去 delta（上一帧到这一帧的位移，米）再找历史，不然角色和镜头一起动时边缘会起梳齿 */
  mover?(pos: V3, delta: V3, radius: number, height: number): void;
}

export interface Player extends System {
  pos: THREE.Vector3; yaw: number; pitch: number;
  /** 准星指向的世界点 */
  aim(max?: number): { point: THREE.Vector3; normal: THREE.Vector3; hit: Hit | null };
  /** 手掌位置，法术从这里发出 */
  hand(out: THREE.Vector3): THREE.Vector3;
  pose(name: 'idle' | 'cast' | 'hold' | 'slam' | 'raise' | 'rewind', weight?: number): void;
  enabled: boolean;
}
export interface Audio3 extends System { play(name: string, o?: { pos?: V3; gain?: number; rate?: number; loop?: boolean; delay?: number }): { stop(fade?: number): void }; unlock(): void; /** 暂停页开着时挂起全部声音 */ pause?(on: boolean): void }

export interface Quality { level: 'low' | 'medium' | 'high'; /** 极高：在“高”全开的基础上再往上加，level 仍是 high */ ultra?: boolean; auto: boolean; scale: number; shadows: number; fxScale: number; maxBodies: number; reflections: boolean; ao: boolean; /** 主线程吃紧的程度 0 到 2，自动画质每帧可能改。各模块看着它省：重画间隔拉长、同屏少几件，别改成看得出的跳变 */ lite?: number }
export interface Tuning { [k: string]: { value: number; min: number; max: number; label: string; /** 几选一：给了就画成一排按钮，value 是第几个 */ opts?: string[] } }

/** 法术模块给界面和测试用的只读状态 */
export interface Spells {
  readonly list: { id: SpellId; name: string }[]; readonly current: SpellId;
  /** 正按着左键蓄力或控制 */
  readonly holding: boolean; readonly charge: number;
  select(id: SpellId): void;
  /** 剩余冷却 0..1，0 = 可放 */
  cooldown(id: SpellId): number;
  /** 收掉正按着的，不出手（暂停、开面板） */
  cancel?(): void;
  /** 最近一次“还没好就点”的真实时刻，准星据此抖一下 */
  readonly dry?: number;
  /** 加载排练用：把几个法术空放一遍，之后必须重置整局 */
  warm?(): void;
}

export interface Ctx {
  time: GameTime; bus: Bus; quality: Quality; tuning: Tuning;
  /** 用它，不用 Math.random：测试时可复现 */
  rand: () => number;
  render: Render; destruction: Destruction; fx: Fx; lights: Lights; player: Player; audio: Audio3;
  input: Input; params: URLSearchParams; spells?: Spells;
  /** 时间缩放请求：慢镜头。同名覆盖，过期自动失效 */
  slowmo(name: string, scale: number, realSeconds: number): void;
}
export interface Input { down(code: string): boolean; pressed(code: string): boolean; released(code: string): boolean; mouse: { dx: number; dy: number; wheel: number; left: boolean; right: boolean; leftPressed: boolean; leftReleased: boolean; /** 这一帧被打断（失焦、暂停）：不算松手，按住的法术要收掉不出手 */ cancelled?: boolean }; locked: boolean; /** 当作打断：松开所有键，不产生松手 */ cancel?(): void; inject(e: { key?: string; mouse?: 'left' | 'right'; down: boolean; dx?: number; dy?: number }): void }

/** public/assets/city/<name>.json */
export interface BuildingAsset {
  name: string; glb: string; size: V3;
  /** 原型：同一形状只存一份几何，用实例摆 */
  protos: Record<string, {
    mesh: string; kind: 'column' | 'beam' | 'slab' | 'wall' | 'glass' | 'stair' | 'prop' | 'sign' | 'core';
    mat: MatKind; half: V3; mass: number; toughness: number;
    collider: 'box' | 'hull' | 'none';
    /** 预先切好的碎块：GLB 里的网格名、相对原型的位置、半尺寸 */
    chunks: { mesh: string; pos: V3; half: V3; mass: number }[];
    /** 远处用的低面数网格名（可选，约原来的 15%），层号、颜色、包围盒和 mesh 一致，25 米外换上去看不出来 */
    lod?: string;
    /** 主角、镜头、准星用的小盒子（可选，中心和半尺寸各三个数）：有门洞的墙拆成门垛门楣，楼梯一级一个。没有就用 half 那个外框；物理线程不看这个 */
    solid?: number[][];
  }>;
  pieces: { p: string; t: V3; q?: Q4; floor: number; anchored?: boolean }[];
  /** 连接：[构件a, 构件b, 强度]。塌落由它和 anchored 决定 */
  links: [number, number, number][];
  lights?: { pos: V3; color: V3; intensity: number; range: number }[];
}
