// 施法层：九个法术各一套全身动作。片段由 assets-src/character/cast.py 做好（段里的打点和这里的表要一起改），这里只管选哪段、放到第几秒、左右轮换、掌心对准星、手指。
// 时钟只有一个：gesture.ts 的 name / age / weight / wait。站着时全身照片段来，走动时只换上身。每步过 kit.cut 交给惯性过渡，不做交叉淡化。
import type { SpellId } from '../core/contracts';
import { ARML, ARMR, BI, HEAD, LEGS, TORSO, blendParts, planted, take, wayAt, type Body, type Cast, type Kit, type Out, type Sense, type Take } from './act';
import { Facing, Gaze, Room, Sway, Trunk } from './cast_aim';
import { Hands, type HandName } from './cast_hands';
import { GN } from './gesture';
import { CORE, newPose, type Pose } from './rig';
import { clamp, damp, noise1, qaxis, qmul, qmulInv, qnlerp, qrot, smooth, wrap, type F32 } from './qmath';

/** 掌心反解的时段 [开始, 全力, 全力到, 放开]，段内秒 */
type Win = [number, number, number, number];
interface Go {
  clip: string; /** 从段内第几秒接上（松手那一刻） */ from: number; /** 从上一个动作切过来：差值减半的秒数 */ cut: number; /** 出手的手、另一只手的反解时段 */ ik?: Win; ik2?: Win; /** 掌心贴地的时段：出手的手，both 是两只都贴 */ floor?: Win; both?: boolean;
  /** 双脚：1 站住、拉远了自己迈小步；2 按段里标的踩实时段（弓步、砸地） */ foot: 1 | 2; /** 手指：[段内秒, 出手的手, 另一只手] */ hands: [number, HandName, HandName][]; /** 弹开手指的时段 */ snap?: [number, number]; /** 从段内第几秒开始收势：双脚迈回站立的位置 */ back: number; /** 走动时躯干用几成（深弓步、单膝不能边走边做） */ walk?: number; /** 身体前后仰跟准星俯仰几成 */ pitch?: number; /** 眼睛：[段内秒, 盯多紧 0..1, 往天上抬到几弧度] 之间平滑过渡；不给就是一直盯着准星，收势时放开 */ eyes?: [number, number, number][];
}
interface Hold extends Omit<Go, 'from'> { /** 段内时刻：按起手秒数 a 和蓄力 w 算 */ at(a: number, w: number): number; /** 松手后没有别的手势接上时，还能再撑几秒 */ stay: number }
interface Set { /** 连放换左右手 */ swap: boolean; hold?: Hold; go?: Go; slam?: Go; raise?: Go }
const BLAST: Go = { clip: 'c_blast', from: .5, cut: .025, ik: [.50, .59, .70, .92], foot: 1, hands: [[0, 'claw', 'flat'], [.52, 'push', 'fist'], [.95, 'rest', 'rest']], snap: [.5, .8], back: .80, pitch: .35, walk: .68 };
const SHOW: Record<SpellId, Set> = {
  blast: { swap: true, hold: { ...BLAST, cut: .05, ik: undefined, snap: undefined, back: 99, at: (a, w) => .5 * (.55 * smooth(0, .28, a) + .3 * smooth(.1, .85, a) + .15 * Math.min(1, w / .55)), stay: 0, pitch: .25 }, go: BLAST },
  quake: { swap: true, slam: { clip: 'c_quake', from: 0, cut: .055, floor: [.20, .29, .74, .88], eyes: [[0, 1, 0], [.12, 1, 0], [.20, .15, 0], [.36, .15, 0], [.52, 1, 0], [.95, 1, 0], [1.3, 0, 0]], foot: 2, hands: [[0, 'open', 'soft'], [.20, 'flat', 'open'], [.86, 'rest', 'rest']], snap: [.2, .5], back: .92, walk: .55 } },
  gravity: { swap: false, hold: { clip: 'c_grav', cut: .08, back: 99, foot: 1, hands: [[0, 'cup', 'cup'], [.7, 'claw', 'claw']], at: (a, w) => .28 * smooth(0, .3, a) + .72 * w, stay: 0, walk: .85 }, go: { clip: 'c_throw', from: 0, cut: .04, ik: [.02, .10, .34, .62], ik2: [.02, .10, .34, .62], back: .42, foot: 2, hands: [[0, 'open', 'open'], [.45, 'soft', 'soft'], [.7, 'rest', 'rest']], snap: [0, .4], walk: .6, pitch: .3 } },
  lightning: { swap: true, go: { clip: 'c_bolt', from: 0, cut: .035, ik: [.24, .33, .46, .70], back: .78, foot: 2, hands: [[0, 'sword', 'soft'], [.27, 'open', 'open'], [.80, 'rest', 'rest']], snap: [.25, .6], walk: .6, pitch: .2 } },
  wind: { swap: false, hold: { clip: 'c_windl', cut: .07, back: 99, foot: 1, hands: [[0, 'soft', 'soft']], at: a => a, stay: 1.0 }, go: { clip: 'c_windr', from: 0, cut: .075, back: .55, foot: 2, hands: [[0, 'open', 'soft'], [.6, 'rest', 'rest']], snap: [0, .4], walk: .8 } },
  frost: { swap: true, go: { clip: 'c_frost', from: 0, cut: .028, back: .62, ik: [.04, .125, .36, .62], foot: 1, hands: [[0, 'open', 'soft'], [.75, 'rest', 'rest']], snap: [0, .4], pitch: .25 } },
  firestorm: { swap: false, hold: { clip: 'c_firel', cut: .06, back: 99, foot: 1, hands: [[0, 'claw', 'claw']], at: a => a < .75 ? a : .75 + (a - .75) * .82, stay: 0 }, go: { clip: 'c_firer', from: 0, cut: .05, back: .5, foot: 1, hands: [[0, 'flat', 'flat'], [.13, 'open', 'open'], [.6, 'rest', 'rest']], snap: [.12, .5] } },
  shatter: { swap: false, hold: { clip: 'c_lift', cut: .09, back: 99, foot: 1, hands: [[0, 'cup', 'cup'], [.3, 'open', 'open'], [1.0, 'claw', 'claw']], at: a => a, stay: 1.3 }, slam: { clip: 'c_smash', from: 0, cut: .03, floor: [.20, .29, .42, .50], eyes: [[0, 1, 0], [.12, 1, 0], [.20, .1, 0], [.36, .1, 0], [.52, 1, 0], [1.0, 1, 0], [1.35, 0, 0]], both: true, back: 1.0, foot: 2, hands: [[0, 'open', 'open'], [.2, 'flat', 'flat'], [.52, 'claw', 'claw'], [.62, 'open', 'open'], [1.0, 'rest', 'rest']], snap: [.2, .5], walk: .55 } },
  meteor: { swap: false, raise: { clip: 'c_meteor', from: 0, cut: .07, back: 3.32, foot: 1, eyes: [[0, 1, 0], [.18, 1, .15], [.5, 1, .46], [1.7, 1, .50], [2.2, 1, .45], [2.9, .9, .25], [3.15, 0, 0]], hands: [[0, 'cup', 'cup'], [.3, 'open', 'open'], [.95, 'claw', 'claw'], [1.6, 'fist', 'fist'], [2.4, 'soft', 'soft'], [3.5, 'rest', 'rest']], walk: .8 } },
};
const IDS = Object.keys(SHOW) as SpellId[];
/** 连放时换的片段：爆炎第三下短推；落雷第二发从弓步里直接抡另一只手，第三发收步站着劈（两段都接在上一发的弓步后面，所以只在人还没站直时用） */
const ALT: string[][] = [['c_blast', 'c_jab'], [], [], ['c_bolt', 'c_bolt2', 'c_bolt3']];
/** 碎城拍地、陨石收手离起手多久（src/spells 里的数） */
const SLAM = 1.12, PULLED = 3.2;
/** 左右互换：第 i 根骨头对面是谁 */
const MIR = [0, 1, 2, 3, 4, 5, 14, 15, 16, 17, 18, 19, 20, 21, 6, 7, 8, 9, 10, 11, 12, 13];
const THIGHS = [BI.thighL, BI.thighR];
const win = (w: Win | undefined, t: number) => w ? smooth(w[0], w[1], t) * (1 - smooth(w[2], w[3], t)) : 0;
const OFF = 0, HOLD = 1, GO = 2;

export function createCast(k: Kit): Cast | null {
  const { ctx, rig } = k; if (!rig.clips.c_blast) return null; // 动作包没读到就走老的那套
  const Q = newPose(), M = newPose(), t: F32 = new Float32Array(32), w5: F32 = new Float32Array(5), way0: F32 = new Float32Array(3), ID: F32 = new Float32Array([0, 0, 0, 1]), gr = { y: 0, sx: 0, sz: 0 }, hands = new Hands(rig);
  const face = new Facing(), gaze = new Gaze(), room = new Room(), sway = new Sway(), trunk = new Trunk();
  let mode = OFF, id = 0, go: Go | Hold | null = null, clip: Take | null = null, T = 0, mir = false, palm: 0 | 1 = 0, legs = 0, pass = 1, /** 放掉老手势的快慢：刚松开倒流时手离得远，慢一点 */ ease = 22, swirl = 0, grip = 0, guard = 0, rest = 0, seen = -1, off = false, X: F32 | null = null, combo = 0, comboId = -1, comboAt = -99, sag = 0, bow = 0, shake = 0, gest: Sense['gest'] | null = null;
  /** 这一发用第几个变招；幅度、收势快慢、侧倾各抽一点，存进录带；按住型从手势第几秒接上 */
  let alt = 0, amp = 1, rate = 1, tilt = 0, casts = 0, a0 = 0; const roll = (k: number) => { const v = Math.sin(casts * 12.9898 + k * 78.233) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  let was: Sense['gest']['name'] = 'idle', cur0 = -1, curAt = -99, heldAt = -99, throwAt = -99, look = 0, lookY = 0, lookP = 0, lagT = 0, back = false, whirl = 0, /** 边走边放的收势：0 没开始，走到 1 收完 */ out = 0;
  /** 碎城、陨石各自最近一次起手的时刻：倒流松手后要照它接着托 */ const born = [-99, -99], now_ = () => ctx.time.now;
  const current = () => Math.max(0, IDS.indexOf(ctx.spells?.current ?? 'blast'));
  ctx.bus.on('spell', e => { if (ctx.time.rewinding || e.phase !== 'charge') return; if (e.id === 'shatter') born[0] = now_(); else if (e.id === 'meteor') born[1] = now_(); }); ctx.bus.on('reset', () => { born[0] = born[1] = -99; stop(.1); }); ctx.bus.on('rewind', e => { if (!e.active) back = true; });
  function stop(cut: number) { out = 0; if (mode === OFF) return; mode = OFF; go = null; clip = null; palm = 0; k.cut(cut); }
  function play(g: Go | Hold, m: number, t0: number, name = g.clip) { const mid = mode === GO; ease = 22; out = 0; mode = m; go = g; clip = rig.clips[name] as Take; T = t0; rest = 0; a0 = 0; k.cut(mid ? Math.max(.065, g.cut) : g.cut); /* 上一招还没收完（人可能还跪着）就接下一招，腿要多给点时间；掌心由反解保证，不会晚 */ }
  /** 手势刚换：是哪个法术的。手势只说"出手""按住"，换法术、自己收尾的法术会混在一起 */
  function whose(g: Sense['gest'], direct: boolean): number {
    const n = g.name, now = now_(), cur = current(), held = mode === HOLD ? id : -1;
    if (n === 'raise') return 8; if (n === 'slam') { const t = now - born[0] - SLAM; return Math.abs(t) < .06 && cur !== 1 ? 7 : SHOW[IDS[cur]].slam && cur !== 7 ? cur : held === 7 || cur === 7 || Math.abs(t) < .06 ? 7 : 1; }
    if (n === 'cast') {
      if (Math.abs(now - throwAt) < .045) return 4; // 狂风松手后隔一会儿才甩
      if (direct && was === 'hold' && held >= 0 && SHOW[IDS[held]].go) { if (held === cur) return held; if (held === 6 && (now - curAt < .06 || Math.abs(now - heldAt - 1) < .05)) return 6; } // 火龙卷换走以后自己收尾
    } return cur;
  }
  /** 起手：认法术、定左右手、选段 */
  function begin(s: Sense, direct: boolean, b: Body) {
    const g = s.gest, n = g.name, now = s.now, i = whose(g, direct), d = SHOW[IDS[i]], same = i === id && mode === HOLD, low = id === 3 && i === 3 && mode === GO && T > .4 && T < .98 && legs > .5; id = i; let g1: Go | Hold | undefined = n === 'hold' ? d.hold : n === 'cast' ? d.go : n === 'slam' ? d.slam : d.raise; if (!g1) g1 = n === 'hold' ? SHOW.blast.hold! : BLAST;
    if (!(same && n !== 'hold')) { combo = comboId === i && now - comboAt < 4.5 && now >= comboAt ? combo + 1 : 0; comboId = i; mir = d.swap && (i === 0 ? combo % 3 === 1 : combo % 2 === 1); alt = i === 0 ? (combo % 3 === 2 ? 1 : 0) : i === 3 && low ? (alt + 1) % 3 : 0; casts++; amp = 1 + .08 * roll(1); rate = 1 + .12 * roll(2); tilt = .07 * roll(3); } comboAt = now; palm = mir ? 1 : 0;
    const name = ALT[i]?.[alt] ?? g1.clip; if (n === 'hold') { play(g1, HOLD, 0, name); heldAt = now; a0 = g.age > .1 ? g.age : 0; } else { const early = same && i === 0 && T < .3; play(g1, GO, (g1 as Go).from, name); if (low) k.cut(.04); if (early) k.cut(.02); }
    face.land(); face.begin(wrap(s.yaw + Math.PI - b.heading)); room.look(0, s, b, true); whirl = i === 4 && mode === GO && b.grounded && room.wall > .9 && room.edge > 1 ? 1 : 0; // 狂风甩出去以后，胯顺势多转一截再弹回来
  }
  /** 倒流松手：人留在原地，碎城还没拍、陨石还没落，就从该到的那一刻接着托 */
  function rejoin(s: Sense, b: Body) { const g = s.gest; if (g.name !== 'idle' && g.name !== 'hover' || mode !== OFF) return; const a = s.now - born[0], m = s.now - born[1]; if (a > 0 && a < SLAM - .05) { id = 7; mir = false; alt = 0; play(SHOW.shatter.hold!, HOLD, a); k.cut(.13); face.begin(wrap(s.yaw + Math.PI - b.heading)); } else if (m > 0 && m < PULLED - .2) { id = 8; mir = false; alt = 0; play(SHOW.meteor.raise!, GO, m); k.cut(.14); } }
  /** 片段里的手（朝准星的坐标系）抄进通道：位置、手指方向、掌心方向。这样反解权重只管"准不准"，不会把手拽去别处 */
  function handsOf(q: Pose, x: F32, po: F32) {
    const o = rig.off; let R = 0; t[0] = q[3]; t[1] = q[4]; t[2] = q[5]; t[3] = q[6]; let px = 0, py = 0, pz = 0; const at = (b: number, i: number) => { const j = rig.core[b] * 3; qrot(t, 28, t, i, o[j], o[j + 1], o[j + 2]); };
    for (let b = 1; b < 4; b++) { at(b, R); px += t[28]; py += t[29]; pz += t[30]; qmul(t, 4 - R, t, R, q, 3 + b * 4); R = 4 - R; } if (R) { t[0] = t[4]; t[1] = t[5]; t[2] = t[6]; t[3] = t[7]; }
    for (let h = 0; h < 2; h++) { // 0 右 1 左
      const c = h ? 6 : 14, e = 8 + h * 8; let ax = px, ay = py, az = pz; const from = (b: number, i: number) => { at(b, i); ax += t[28]; ay += t[29]; az += t[30]; }; from(c, 0); qmul(t, 24, t, 0, q, 3 + c * 4); from(c + 1, 24); t[e] = ax; t[e + 1] = ay; t[e + 2] = az; const sx = ax, sy = ay, sz = az;
      qmul(t, 20, t, 24, q, 3 + (c + 1) * 4); from(c + 2, 20); const ex = ax - sx, ey = ay - sy, ez = az - sz; qmul(t, 24, t, 20, q, 3 + (c + 2) * 4); from(c + 3, 24); { /* 肘往哪边拐：反解时照片段的来，进出反解肘不换边。手臂快伸直时肘没有方向，掺一点朝外朝下 */ let wx = ax - sx, wy = ay - sy, wz = az - sz; const l = 1 / Math.hypot(wx, wy, wz); wx *= l; wy *= l; wz *= l; const u = ex * wx + ey * wy + ez * wz, n = h * 4, k = h ? -1 : 1; po[n] = -(ex - wx * u) + .03 * k; po[n + 1] = ey - wy * u - .03; po[n + 2] = ez - wz * u - .01; po[n + 3] = 1; } qmul(t, 20, t, 24, q, 3 + (c + 3) * 4); const z = h * 10; x[z] = ax; x[z + 1] = ay; x[z + 2] = az; qrot(t, 28, t, 20, h ? 1 : -1, 0, 0); x[z + 3] = -t[28]; x[z + 4] = t[29]; x[z + 5] = t[30]; qrot(t, 28, t, 20, 0, -1, 0); x[z + 6] = -t[28]; x[z + 7] = t[29]; x[z + 8] = t[30];
    }
    const mx = (t[8] + t[16]) / 2, my = (t[9] + t[17]) / 2 + .015, mz = (t[10] + t[18]) / 2; for (let z = 0; z < 11; z += 10) { x[z] = -(x[z] - mx); x[z + 1] -= my; x[z + 2] -= mz; }
  }
  /** gesture.ts 里手写的手位是照旧身材定的（离两肩正中多少米）：新主角肩窄、臂短，换算过来。片段里的手位（handsOf）是用她自己的骨架正解的，不用换 */
  const fit = rig.gal ? [.191, Math.abs(rig.bp[rig.id.uparmL * 3] - rig.bp[rig.id.uparmR * 3]) / 2, (rig.len[rig.id.loarmL] + rig.len[rig.id.handL]) / .503] : null, gy = new Float32Array(GN);
  function mine(g: F32) { if (!fit) return g; gy.set(g); for (let s = 0; s < 2; s++) { const i = s * 10, q = s ? -1 : 1; gy[i] = q * fit[1] + (g[i] - q * fit[0]) * fit[2]; gy[i + 1] = g[i + 1] * fit[2]; gy[i + 2] = g[i + 2] * fit[2]; } return gy; }
  /** 段里的时刻 → 真正取的时刻：收势每次快慢不一样，打点不动 */
  const at = () => go && mode === GO && T > go.back ? go.back + (T - go.back) * rate : T;
  /** 眼睛的表 */
  function eyes(s: Sense, t: number) { const e = go!.eyes; lookY = s.yaw + Math.PI; lookP = s.pitch; look = 1; if (!e) { if (mode === GO) look = 1 - smooth(go!.back + .05, go!.back + .45, t); return; } let i = 0; while (i < e.length - 2 && e[i + 1][0] <= t) i++; const u = smooth(e[i][0], e[i + 1][0], t), up = e[i][2] + (e[i + 1][2] - e[i][2]) * u; look = e[i][1] + (e[i + 1][1] - e[i][1]) * u; lookP += Math.max(0, up - lookP) * smooth(0, .2, up); }
  function pose(dt: number, s: Sense, b: Body, o: Out) {
    const g = s.gest, x = o.x; X = x; lagT = dt; if (gest !== g) { gest = g; g.early = true; g.after = rewound; g.other = () => mode !== OFF && current() !== id; } const n = g.name, calm = n === 'idle' || n === 'hover', sp = Math.hypot(b.vel.x, b.vel.z), walking = Math.abs(s.wx) + Math.abs(s.wz) > .1 || sp > .6;
    { const c = current(); if (c !== cur0) { cur0 = c; curAt = s.now; } for (let i = 0; i < 2; i++) if (born[i] > s.now + .001) born[i] = -99; }
    if (g.serial !== seen) { const first = seen < 0, direct = g.serial === seen + 1; seen = g.serial; off = false; if (n === 'cast' || n === 'hold' || n === 'slam' || n === 'raise') { if (!first || n === 'hold') begin(s, direct, b); } else if (n === 'rewind') stop(.05); else { rest = 0; if (mode === HOLD && id === 4 && was === 'hold') throwAt = Math.max(s.now, heldAt + .85) + .03; } was = n; }
    else if (n === 'hold' && mode === HOLD && current() !== id && ctx.spells?.holding && SHOW[IDS[current()]].hold) begin(s, true, b); // 上一个还托着就按下了另一个
    if (back) { back = false; rejoin(s, b); }
    sway.read(dt, o.p, b.grounded && sp > .6);
    if (id === 4 && mode === GO && legs > .5 && whirl > 0) { const a = at(); face.whirl(-.45 * smooth(.10, .30, a) * (1 - smooth(.42, .86, a)), dt); if (a > .9) whirl = 0; } else face.land();
    // 走到段里第几秒
    if (go && clip) {
      if (calm) rest += dt; else rest = 0;
      if (mode === HOLD) { const h = go as Hold; if (!calm) { const u = h.at(g.age - a0, g.weight); T = clip.loop || g.age - a0 < .3 ? u : damp(T, u, 16, dt); } else { T += dt; if (rest > h.stay) stop(.12); } }
      else { const wait = n === 'slam' && g.wait; if (wait) T = Math.min(T + dt, .13); else if (!calm) T = (go as Go).from + g.age; else T += dt; if (n === 'slam' && walking && !g.plant && !wait && !off) { off = true; } if (off) { stop(.13); } else if (legs > .5 ? at() >= clip.dur : out >= 1) stop(legs > .5 ? .16 : .06); else if (legs < .5 && !out && (at() >= clip.dur - .3 || (walking && calm && T > (id === 8 ? 3.2 : s.run ? Math.max(go.back - .05, (go as Go).from + .5) : (go as Go).from + .9)))) out = .001; }
      if (out) { if (legs > .5) out = 0; else out = Math.min(1, out + dt / .46); } // 边走边放：不是一下松开，胯先转回去，腰、肩、手一节节跟着放下来
    }
    const on = go && clip ? 1 : 0, stand = on && b.grounded && b.launch < 0 && !b.held && !g.wait && (!walking || g.plant) ? 1 : 0; if (stand !== legs) { if (mode !== OFF || legs) k.cut(stand ? .05 : .13); legs = stand; } // 换不换腿是硬切，过渡交给惯性
    // 悬停、倒流这几个仍是老手势：把它的通道原样放行；法术收尾时老手势的余量不许漏出来
    const want = on ? 0 : n === 'hover' || n === 'rewind' ? 1 : n === 'idle' ? pass : 0; pass = want > pass ? damp(pass, 1, 16, dt) : want < pass ? damp(pass, 0, ease, dt) : pass; const gx = mine(g.x); for (let i = 0; i < GN; i++) x[i] = gx[i]; if (pass < .999) for (const i of W) x[i] *= pass;
    o.pole[3] = o.pole[7] = 0; let reach = 0; const rise = smooth(.3, .85, 1 - 2 * (o.p[3] * o.p[3] + o.p[5] * o.p[5])); // 人倒着、滚着时躯干跟着身体，只有手出去，不然腰会在一帧里拧过来。收势时也要算
    if (go && clip) {
      const u = at(), way = way0; take(rig, clip, u, Q); wayAt(clip, u, way); const hang1 = 1 - smooth(.05, .85, out), home = u > go.back ? 1 - smooth(go.back, clip.dur, u) : 1, ext = clip.at;
      // 每一发的幅度、侧倾都差一点；离墙近、脚下空就往后让、少迈
      room.look(dt, s, b, false); { const tight = smooth(1.15, .45, Math.min(room.wall, room.edge)) * legs, a = 1 + (amp - 1) * (go.floor ? .4 : 1) - tight * .45; way[0] *= a; way[1] *= a; Q[0] += way[0]; Q[2] += way[1]; Q[1] += (Q[1] - .93) * (amp - 1) * (go.floor ? .2 : 1); for (let i = BI.spine1; i <= BI.chest; i++) { ID[3] = 1; qnlerp(Q, 3 + i * 4, ID, 0, Q, 3 + i * 4, amp - tight * (go.floor ? .1 : .35)); } }
      let q = Q; if (mir) { q = M; M[0] = -Q[0]; M[1] = Q[1]; M[2] = Q[2]; for (let i = 0; i < CORE; i++) { const a = 3 + i * 4, c = 3 + MIR[i] * 4; M[a] = Q[c]; M[a + 1] = -Q[c + 1]; M[a + 2] = -Q[c + 2]; M[a + 3] = Q[c + 3]; } }
      { const t0 = mode === HOLD ? smooth(0, .3, T) : smooth(go.floor ? .02 : 0, go.floor ? .26 : .1, u - ((go as Go).from ?? 0)), f = Math.max(room.need(ext.fh ?? 0, legs > .5 ? ext.ff ?? 0 : 0, go.floor ? (ext.fa ?? 0) : 0), 0) * t0; room.push = damp(room.push, f, 24, dt); }
      const i1 = win(go.ik, u) * hang1, i2 = win(go.ik2, u) * hang1, fl = win(go.floor, u); reach = Math.max(i1, i2, fl, go.ik || go.floor ? 0 : mode === GO ? smooth(0, .12, u) : 0);
      // 走动时躯干少用一点：深弓步、单膝那种前倾边走边做会栽倒
      const up = (1 + ((go.walk ?? 1) - 1) * (1 - legs)) * (legs > .5 ? 1 : rise); w5[LEGS] = legs * home; w5[TORSO] = up * (1 - smooth(0, .9, out)); w5[ARML] = w5[ARMR] = 1 - smooth(.12, 1, out); w5[HEAD] = up * hang1; blendParts(o.p, q, w5); if (legs > .5) o.p[2] -= room.push;  if (legs < .5) sway.add(o.p, 1, 1 - Math.max(i1, i2, fl));
      if (legs > .5 && b.grounded) { o.foot = u > go.back ? 1 : go.foot; const a = mir ? 1 : 0; if (o.foot === 2) { o.plant[a] = planted(clip, 0, u); o.plant[1 - a] = planted(clip, 1, u); if (T < .02) o.plant[0] = o.plant[1] = 1; } o.resid = 0; o.warp = 1; face.feet(o); }
      const hang = Math.min(1, pass * 4); /* 从悬停、倒流的手势接过来：手的目标先滑过去，反解权重最后才放，免得在两种肘弯之间翻 */ handsOf(q, x, o.pole); if (pass > .01) { for (let i = 0; i < 20; i++) if (i % 10 !== 9) x[i] += (gx[i] - x[i]) * pass; o.pole[3] = o.pole[7] = 1 - pass; } const A = mir ? 10 : 0, B = 10 - A, held = mode === HOLD && n === 'hold', keep = grip = damp(grip, id === 2 && held ? .95 : 0, held ? 14 : 30, dt); x[A + 9] = Math.max(keep, i1, fl, g.x[A + 9] * hang); guard = damp(guard, id === 0 && held ? .9 : 0, 14, dt); /* 爆炎蓄力：另一只手指着准星，待在头的一侧，不跟着胸来回穿过头后面 */ x[B + 9] = Math.max(keep, i2, guard, go.both ? fl : 0, g.x[B + 9] * hang); x[30] = Math.max(i1, i2) * (id === 0 ? 1 - .75 * smooth(.62, .72, u) : 1); /* 掌推到头以后不再钉着准星，手顺势往外让，从背后看得见小臂 */ o.handFree = 0; o.aim = 1; o.lean += -s.pitch * (go.pitch ?? 0) * (mode === HOLD ? smooth(0, .3, g.age) : 1); o.side += tilt * (legs > .5 ? 1 : .5) * (mode === HOLD ? smooth(0, .3, T) : smooth(0, .12, u) * home);
      { const wt = Math.min(1, g.weight), e = id === 0 ? Math.min(1, wt / .55) : id === 2 || id === 6 ? .25 + .75 * wt : id === 7 ? smooth(.45, 1.0, T) : id === 8 ? smooth(.45, 1.4, T) : .3, k = mode === HOLD ? smooth(.10, .45, rest > 0 ? 1 : g.age - a0 + (T > .45 ? 1 : 0)) : id === 8 ? smooth(.4, .9, T) * (1 - smooth(1.62, 1.8, T)) + .6 * smooth(2.1, 2.5, T) * home : legs < .5 ? 0 : .45 * smooth(.38, .6, u) * home * (1 - fl); alive(dt, s, o, x, k, mode === HOLD || id === 8 && T < 1.62 ? e : 0); }
      // 端着走：手随每一步颠，比落脚晚一点
      if (legs < .5 && b.grounded && sp > .5) { const k = (sp > 2.4 ? 1 : .6) * (1 - Math.max(i1, i2, fl)) * sway.w, c = (o.phase - .06 * (sp > 2.4 ? 1.35 : .95)) * 6.2832; for (let z = 0; z < 20; z += 10) { x[z] += Math.sin(c) * .010 * k; x[z + 1] += Math.cos(c * 2 + (z ? .5 : 0)) * .026 * k; x[z + 2] += Math.sin(c * 2 + (z ? .5 : 0)) * .015 * k; } }
      // 端着跑：每落一脚肩往下沉、肘被压弯，再顶回来；左右差一点。头也跟着点两三度。出手那几帧不动
      if (legs < .5 && b.grounded && sp > .8) { const q = (1 - Math.max(i1, i2, fl)) * sway.w * hang1 * (mode === HOLD ? 1 : .5), k = q * (sp > 2.4 ? 1 : .6), c = (o.phase - (sp > 2.4 ? .09 : .06)) * 6.2832; for (let h = 0; h < 2; h++) { const g = h ? 1 : -1, d = Math.sin(c * 2 + (h ? .5 : 0)), e = Math.sin(c * 2 - .9 + (h ? .5 : 0)), r = Math.sin(c + (h ? 0 : Math.PI)); nudge(o.p, h ? BI.clavL : BI.clavR, 0, 0, g * (d * .11 + r * .04) * k); nudge(o.p, h ? BI.uparmL : BI.uparmR, r * .15 * k, 0, g * (d * .13 + r * .06) * k); flex(o.p, h ? BI.loarmL : BI.loarmR, -e * .16 * k); } { /* 从背后看得见的：胸跟着步子左右拧、肩一边高一边低，胯反着来 */ const r = Math.sin(c); nudge(o.p, BI.spine2, 0, -r * .07 * k, r * .035 * k); nudge(o.p, BI.chest, Math.sin(c * 2 - .5) * .03 * k, -r * .07 * k, r * .045 * k); } bobY = r2(Math.sin(c) * .05 * k); bobP = r2(Math.sin(c * 2) * .045 * k); } else bobY = bobP = 0;
      // 左手推出去的那几下镜头在右边，会被头挡住：手往左上让，上身也让开
      if (mir && (id === 0 && mode === GO || id === 5)) { const f = id === 0, e = f ? smooth(.48, .54, u) * (1 - smooth(.72, .95, u)) : smooth(.0, .06, u) * (1 - smooth(.13, .24, u)); x[10] -= (f ? .22 : .27) * e; x[11] += (f ? .12 : .05) * e; if (f) { o.side += .16 * e; o.twist += .15 * e; nudge(o.p, BI.neck, 0, 0, -.15 * e); nudge(o.p, BI.clavL, 0, 0, -.15 * e); } }
      // 按住时不许定住。引力：两掌抱着那一团越搓越快，胯和肩带着晃；爆炎：弓越拉越满，肩往后拧
      if (held && id === 2) { const w = g.weight, c = smooth(0, .4, g.age - a0), a = swirl += dt * (3.4 + 7 * w), e = (.075 - .03 * w) * c, sx = Math.sin(a), cx = Math.cos(a); x[0] += sx * e * .6; x[1] += cx * e * .55; x[2] += cx * e * .8; x[10] -= sx * e * .55; x[11] -= cx * e * .5; x[12] -= cx * e * .7; o.lean += cx * .02 * c; const z1 = Math.sin(a * .7) * .24 * c, z2 = Math.sin(a * .7 + 1.1) * .22 * c; for (let i = 3; i < 9; i += 3) { spinF(x, i, z1); spinF(x, 10 + i, z2); }
        // 不到一秒换一次重心，胸跟着拧；两掌像压着一团往外撑的东西：慢慢压拢，又被一下顶开。身子往哪边走，那一团跟着往哪边让
        const t0 = smooth(.15, .7, g.age - a0) * (legs > .5 ? 1 : .55), h = knead += dt * (3.3 + .6 * noise1(s.clock * .9, 63)), S = Math.sin(h) * t0, q = Math.sin(h * 1.31 + .7 * Math.sin(h * 1.31)) * t0; let dx = x[0] - x[10], dy = x[1] - x[11], dz = x[2] - x[12]; const d = Math.hypot(dx, dy, dz) || 1, m = (clamp(d + q * .10, .20, .42) - d) * t0 / d / 2; dx *= m; dy *= m; dz *= m; const sy = -S * .035 + q * .015;
        x[0] += dx + S * .04; x[1] += dy + sy; x[2] += dz - S * .03; x[10] += S * .04 - dx; x[11] += sy - dy; x[12] -= dz + S * .03; o.twist += S * .17 + sx * .03 * c; o.lean -= q * .035; if (legs > .5) { shift(o, S * .8); slide(o.p, 0, -S * .025); } }
      if (held && id === 0) { const w = Math.min(1, g.weight / .55), c = s.clock; o.twist += (mir ? .13 : -.13) * w + Math.sin(c * 1.7) * .03; o.drop += .03 * w + Math.sin(c * 1.9) * .008; o.lean += Math.sin(c * 1.3 + 1) * .012;
        // 从背后看得见的：重心左右换脚，胯一边高一边低，肩反着来，右肘往上顶；隔一阵压不住，整个人一抖
        const t0 = smooth(.35, .9, g.age - a0); if (legs > .5) { wob += dt * (2.5 + 1.7 * noise1(c * .8, 61)); shift(o, Math.sin(wob) * t0 * (mir ? -1 : 1)); } const el = Math.max(0, Math.sin(wob * 1.9 + 1)) * t0; nudge(o.p, mir ? BI.uparmL : BI.uparmR, -.10 * el, 0, (mir ? 1 : -1) * .17 * el); burst = Math.max(burst - dt * 3.2, smooth(.42, .62, noise1(c * 1.1, 62)) * t0); if (burst > .01) { const q = burst * Math.sin(c * 31); o.lean += .022 * q; o.twist += .02 * burst * Math.sin(c * 27 + 1); o.drop += .014 * burst; nudge(o.p, mir ? BI.loarmL : BI.loarmR, .05 * q, .04 * q, 0); } }
      // 弓步停着的那一会儿胯继续沉，重量才落得下去
      if (legs > .5 && mode === GO && !go.floor && go.foot === 2 && id !== 3) o.drop += .032 * smooth(.40, .75, u) * home;
      // 砸地：掌根离地还差多少，胯再沉多少补上，限着速度；胯不低过 0.42 米（再低腿折不进去），还不够就再弯腰：下坡、台阶边也按得到
      { let need = 0, nb = 0; if (go.floor) { if (fl > .01) { let d = floor(A, fl, s, b, x); if (go.both) d = Math.max(d, floor(B, fl, s, b, x)); const lim = Math.max(0, o.p[1] - .42), w = sag + d * .6; need = clamp(w, 0, lim); nb = clamp(bow + (w - lim) * 1.6, 0, .55); } const off = 1 - smooth(go.floor[2], go.floor[3], u); need *= off; nb *= off; } sag += clamp(need - sag, -2 * dt, 1.7 * dt); bow += clamp(nb - bow, -2.5 * dt, 5 * dt); } o.drop += sag * legs; o.lean += bow * legs;
      if (legs > .5 && !go.floor) o.drop = Math.min(o.drop, Math.max(0, o.p[1] - .385)); // 弓步已经蹲到底了就不再往下，腿折不进去会把靴子压进地里
      if (room.wall < 1.29) walls(s, x, o.pole, room.wall);
      // 蓄力越满越抖；托着、抓着的时候也抖
      const hot = id === 8 ? smooth(.6, 1.5, T) * (1 - smooth(1.75, 2.05, T)) : id === 7 && mode === HOLD ? smooth(.7, 1.05, T) : mode === HOLD && id !== 4 && id !== 6 ? clamp(g.weight * (id === 0 ? 1.8 : 1), 0, 1) : 0; shake = damp(shake, hot, 9, dt); if (shake > .01) { const c = s.clock; o.lean += Math.sin(c * 47) * .0045 * shake; o.side += Math.sin(c * 39 + 1) * .0035 * shake; o.drop += Math.sin(c * 43) * .0016 * shake; }
      let h = go.hands[0]; for (const e of go.hands) if (u >= e[0]) h = e; hands.set(mir ? h[2] : h[1], mir ? h[1] : h[2]); eyes(s, u); lookY += bobY; lookP += bobP; if (legs < .5) look *= rise;
    } else { grip = guard = 0; look = 0; room.push = damp(room.push, 0, 12, dt); sag = damp(sag, 0, 9, dt); bow = damp(bow, 0, 9, dt); o.drop += sag; o.lean += bow; shake = damp(shake, 0, 9, dt); if (pass > .5) fingersOf(g.x); else hands.set('rest', 'rest'); hands.lay(o.fing); }
    pelvis(dt, s, b, o, !!on); face.step(dt, s, b, o, !!on, legs > .5 && b.grounded, reach, rise, 1 - smooth(0, .8, out)); trunk.step(rig, dt, !!on && legs < .5 && b.grounded && rise > .9, legs < .5 && b.grounded && rise > .9, 1 - out, s, b, o); o.twist += gaze.fix;
    const sn = go && clip && go.snap && T >= go.snap[0] && T < go.snap[1] ? 1 : 0; hands.step(dt, s.clock, smooth(2.3, 4.2, sp) * .42 * (on ? 0 : 1), shake, sn);
  }
  /** 手不进墙：手的目标沿准星方向收到墙前，肩在哪用上一步的结果 */
  function walls(s: Sense, x: F32, po: F32, wall: number) { const P = rig.P, a = s.yaw + Math.PI, sx = Math.sin(a), sz = Math.cos(a), L = rig.id.uparmL * 3, R = rig.id.uparmR * 3, sf = ((P[L] + P[R]) * sx + (P[L + 2] + P[R + 2]) * sz) / 2; for (let z = 0; z < 20; z += 10) { const l = 1 / (Math.hypot(x[z + 3], x[z + 4], x[z + 5]) || 1), max = wall - .06 - sf - .15 * Math.max(0, x[z + 5] * l), over = x[z + 2] - max; if (over > -.05) { x[z + 9] = Math.max(x[z + 9], smooth(-.05, .01, over)); if (over > 0) x[z + 2] = max; const n = z ? 4 : 0; po[n + 2] -= .25 * smooth(-.05, .15, over); po[n] += (z ? -1 : 1) * .1 * smooth(-.05, .15, over); } /* 手收回来，肘往外往后让，别顶进墙 */ } }
  /** 掌根压到真实地面上（两肩位置用上一步的结果）。返回肩还高出多少米才够得着：由胯再沉一点补上，坡面上也贴得住 */
  function floor(i: number, w: number, s: Sense, b: Body, x: F32) { const P = rig.P, u = i ? rig.id.uparmL : rig.id.uparmR, h = (i ? rig.id.handL : rig.id.handR) * 3, uL = rig.id.uparmL * 3, uR = rig.id.uparmR * 3; s.ground(b.pos.x + P[h], b.pos.z + P[h + 2], gr); const y = gr.y - b.visY + .048 - ((P[uL + 1] + P[uR + 1]) / 2 + .015); x[i + 1] += (y - x[i + 1]) * w; const l = rig.len[u + 1] + rig.len[u + 2] - .012, r = i ? -.16 : .16, dx = x[i] - r, dz = x[i + 2], h2 = Math.max(.01, l * l - dx * dx - dz * dz); return P[u * 3 + 1] - (gr.y - b.visY + .048) - Math.sqrt(h2); }
  /** 骨头在父骨坐标系里再转一点（小角度，弧度） */
  function nudge(p: Pose, b: number, x: number, y: number, z: number) { const q = 3 + b * 4, l = 1 / Math.sqrt(1 + (x * x + y * y + z * z) / 4); tq[0] = x / 2 * l; tq[1] = y / 2 * l; tq[2] = z / 2 * l; tq[3] = l; qmul(tq, 4, tq, 0, p, q); for (let i = 0; i < 4; i++) p[q + i] = tq[4 + i]; }
  /** 弯着的关节再弯一点（d 正）或者松一点：照它现在弯的方向，按比例 */
  function flex(p: Pose, b: number, d: number) { ID[0] = ID[1] = ID[2] = 0; ID[3] = 1; qnlerp(p, 3 + b * 4, ID, 0, p, 3 + b * 4, 1 + d); }
  /** 胯水平挪一点，脚留在原地：带着脚走的那份由大腿抵掉，不然踩着的脚以为被拉远了，会来回倒步。more：胯歪一下另外带着脚横走多少，也抵掉 */
  function slide(p: Pose, x: number, z: number, more = 0) { p[0] += x; p[2] += z; const a = 2 * Math.atan2(p[4], p[6]), c = Math.cos(a), n = Math.sin(a), u = x + more, lx = (u * c - z * n) * 1.18, lz = (u * n + z * c) * 1.18; for (const b of THIGHS) nudge(p, b, lz, 0, -lx); }
  /** 重心压到一只脚上：k 正 = 往右。胯横着挪、一边高一边低，腰和肩反着弯回来，头不歪 */
  function shift(o: Out, k: number) { const p = o.p; slide(p, -.052 * k, 0, -.072 * k); o.drop += .010 * k * k; nudge(p, BI.hips, 0, 0, -.085 * k); nudge(p, BI.spine1, 0, 0, .10 * k); nudge(p, BI.spine2, 0, 0, .06 * k); nudge(p, BI.chest, 0, 0, .03 * k); nudge(p, BI.clavL, 0, 0, .07 * k); nudge(p, BI.clavR, 0, 0, .07 * k); nudge(p, BI.neck, 0, 0, -.06 * k); }
  /** 通道里的一个方向（右、上、前）绕前后轴转 a 弧度 */
  function spinF(x: F32, i: number, a: number) { const c = Math.cos(a), n = Math.sin(a), r = x[i], u = x[i + 1]; x[i] = r * c - u * n; x[i + 1] = r * n + u * c; }
  let wob = 0, knead = 0, burst = 0, bobY = 0, bobP = 0; const r2 = (v: number) => Number.isFinite(v) ? v : 0;
  /** 端着的时候人是活的：喘气带着肩，重心在两脚之间慢慢挪，两臂沉下去又顶回来，越吃力越粗、越抖。k 有多明显，e 多吃力 */
  function alive(dt: number, s: Sense, o: Out, x: F32, k: number, e: number) {
    eff = damp(eff, e, 5, dt); br += dt * 6.2832 * (.55 + .75 * eff); if (k < .01) return; const p = o.p, c = s.clock, b = Math.sin(br) * k, on = legs > .5 ? 1 : 0, wx = (Math.sin(c * 3.1) * .7 + noise1(c * 1.7, 70) * .9) * k, wz = (Math.sin(c * 2.3 + 1) * .4 + noise1(c * 1.5, 71) * .8) * k;
    o.lean -= b * (.020 + .022 * eff); o.drop -= b * (.005 + .006 * eff); const sh = b * (.035 + .045 * eff); nudge(p, BI.clavL, 0, 0, sh); nudge(p, BI.clavR, 0, 0, -sh);
    slide(p, wx * .046 * on, wz * .034 * on); o.side += wx * .055 * on; o.twist += noise1(c * 1.6, 72) * (.08 + .07 * eff) * k; o.drop += eff * (.016 + .020 * noise1(c * 1.9, 73)) * k * on;
    for (let h = 0; h < 2; h++) { const q = h ? 80 : 90, g = h ? 1 : -1, u = h ? BI.uparmL : BI.uparmR, a = noise1(c * 2.1, q), d = noise1(c * 1.9, q + 1), t1 = noise1(c * 21, q + 2) * eff, t2 = noise1(c * 24, q + 3) * eff, w = (.075 + .07 * eff) * k; nudge(p, u, a * w + t1 * .008 * k, d * w, g * noise1(c * 1.7, q + 4) * w); nudge(p, u + 1, t2 * .014 * k, d * w * .8 + t1 * .016 * k, 0); nudge(p, u + 2, a * .10 * k + t1 * .03 * k, 0, g * (d * .08 + t2 * .03) * k); const z = h ? 10 : 0; x[z] += a * .012 * k + t1 * .0025 * k; x[z + 1] += d * .016 * k + t2 * .004 * k; x[z + 2] += noise1(c * 1.4, q + 5) * .012 * k; }
  }
  /** 跑的方向和准星差得多时，胯也往准星拧过去一份，腰不必一个人全拧；大腿在世界里不动，步子照旧 */
  function pelvis(dt: number, s: Sense, b: Body, o: Out, on: boolean) {
    const g = on && legs < .5 && b.grounded ? clamp(wrap(s.yaw + Math.PI - b.heading), -1.4, 1.4) * .36 * (1 - smooth(0, .35, out)) : 0; pel = damp(pel, g, g ? 9 : 7, dt); if (Math.abs(pel) < .004) return;
    const p = o.p; tq[0] = p[3]; tq[1] = p[4]; tq[2] = p[5]; tq[3] = p[6]; qaxis(tq, 8, 0, 1, 0, pel); qmul(tq, 4, tq, 8, tq, 0); for (let i = 0; i < 4; i++) p[3 + i] = tq[4 + i]; qmulInv(tq, 8, tq, 4, tq, 0); for (const h of THIGH) { const q = 3 + h * 4; qmul(tq, 0, tq, 8, p, q); for (let i = 0; i < 4; i++) p[q + i] = tq[i]; } o.twist -= pel;
  }
  const tq: F32 = new Float32Array(12), THIGH = [BI.thighL, BI.thighR]; let br = 0, eff = 0, pel = 0;
  const W = [9, 19, 20, 21, 22, 23, 30, 31, 32, 33, 34], RAW = { r: [0, 0, 0, 0, 0, 0], l: [0, 0, 0, 0, 0, 0] };
  /** 老手势的三个手指量（拇指、四指、张开）摊到五指 */
  function fingersOf(g: F32) { const f = (o: number, a: number[]) => { a[0] = g[o]; for (let i = 1; i < 5; i++) a[i] = clamp(g[o + 1] + (i - 2.5) * .06, 0, 1); a[5] = g[o + 2]; }; f(24, RAW.r); f(27, RAW.l); hands.raw(RAW.r, RAW.l); }
  /** 倒带：身体归录带，双手和手指照老手势通道走 */
  function rewound(dt: number) { if (!gest || gest.name !== 'rewind' || !X) return; const gx = mine(gest.x); for (let i = 0; i < GN; i++) X[i] = gx[i]; fingersOf(gest.x); hands.step(dt, gest.age, 0, .25, 0); }
  return {
    get palm() { return palm; }, pose, fingers: () => { hands.write(); if (!ctx.time.rewinding || gaze.w > .004) gaze.step(rig, lagT, look, lookY, lookP); },
    save(o, i) { o[i] = mode; o[i + 1] = id; o[i + 2] = T; o[i + 3] = mir ? 1 : 0; o[i + 4] = legs; o[i + 5] = pass; o[i + 6] = combo; o[i + 7] = go ? (go === SHOW[IDS[id]].hold ? 0 : go === SHOW[IDS[id]].slam ? 2 : go === SHOW[IDS[id]].raise ? 3 : 1) : -1; o[i + 8] = alt; o[i + 9] = comboId; o[i + 10] = shake; o[i + 11] = sag; o[i + 12] = amp; o[i + 13] = rate; o[i + 14] = tilt; o[i + 15] = face.tw; },
    load(o, i) { mode = o[i]; id = o[i + 1]; T = o[i + 2]; mir = o[i + 3] > .5; legs = o[i + 4]; pass = o[i + 5]; combo = o[i + 6]; const d = SHOW[IDS[id]], w = o[i + 7]; go = (w === 0 ? d.hold : w === 1 ? d.go ?? BLAST : w === 2 ? d.slam : w === 3 ? d.raise : null) ?? null; alt = o[i + 8]; clip = go ? rig.clips[ALT[id]?.[alt] ?? go.clip] as Take : null; amp = o[i + 12] || 1; rate = o[i + 13] || 1; tilt = o[i + 14]; face.reset(); face.tw = o[i + 15]; trunk.reset(); out = 0; gaze.reset(); room.reset(); sway.reset(); back = false; was = 'idle'; if (!go) mode = OFF; comboId = o[i + 9]; shake = o[i + 10]; sag = o[i + 11]; bow = 0; palm = go && mir ? 1 : 0; rest = 0; off = false; pass = 1; ease = 7; if (gest) seen = gest.serial; comboAt = throwAt = -99; },
    reset() { face.reset(); trunk.reset(); out = 0; gaze.reset(); room.reset(); sway.reset(); look = 0; throwAt = -99; comboId = -1; mode = OFF; go = null; clip = null; legs = 0; palm = 0; eff = pel = 0; whirl = shake = sag = bow = grip = guard = 0; if (gest) seen = gest.serial; },
    stats: () => go ? `${IDS[id]} ${ALT[id]?.[alt] ?? go.clip}@${T.toFixed(2)}${mir ? ' 左' : ''}` : '',
  };
}
