// 施法层：九个法术各一套全身动作。片段由 assets-src/character/cast.py 做好（段里的打点和这里的表要一起改），这里只管选哪段、放到第几秒、左右轮换、掌心对准星、手指。
// 时钟只有一个：gesture.ts 的 name / age / weight / wait。站着时全身照片段来，走动时只换上身。每步过 kit.cut 交给惯性过渡，不做交叉淡化。
import type { SpellId } from '../core/contracts';
import { ARML, ARMR, HEAD, LEGS, TORSO, blendParts, planted, take, wayAt, type Body, type Cast, type Kit, type Out, type Sense, type Take } from './act';
import { Hands, type HandName } from './cast_hands';
import { GN } from './gesture';
import { CORE, newPose, type Pose } from './rig';
import { clamp, damp, qmul, qrot, smooth, wrap, type F32 } from './qmath';

/** 掌心反解的时段 [开始, 全力, 全力到, 放开]，段内秒 */
type Win = [number, number, number, number];
interface Go {
  clip: string; /** 从段内第几秒接上（松手那一刻） */ from: number; /** 从上一个动作切过来：差值减半的秒数 */ cut: number; /** 出手的手、另一只手的反解时段 */ ik?: Win; ik2?: Win; /** 掌心贴地的时段：出手的手，both 是两只都贴 */ floor?: Win; both?: boolean;
  /** 双脚：1 站住、拉远了自己迈小步；2 按段里标的踩实时段（弓步、砸地） */ foot: 1 | 2; /** 手指：[段内秒, 出手的手, 另一只手] */ hands: [number, HandName, HandName][]; /** 弹开手指的时段 */ snap?: [number, number]; /** 从段内第几秒开始收势：双脚迈回站立的位置 */ back: number; /** 走动时躯干用几成（深弓步、单膝不能边走边做） */ walk?: number; /** 身体前后仰跟准星俯仰几成 */ pitch?: number;
}
interface Hold extends Omit<Go, 'from'> { /** 段内时刻：按起手秒数 a 和蓄力 w 算 */ at(a: number, w: number): number; /** 松手后没有别的手势接上时，还能再撑几秒 */ stay: number }
interface Set { /** 连放换左右手 */ swap: boolean; hold?: Hold; go?: Go; slam?: Go; raise?: Go }
const BLAST: Go = { clip: 'c_blast', from: .5, cut: .025, ik: [.50, .56, .68, .90], foot: 1, hands: [[0, 'claw', 'flat'], [.52, 'push', 'fist'], [.95, 'rest', 'rest']], snap: [.5, .8], back: .80, pitch: .35 };
const SHOW: Record<SpellId, Set> = {
  blast: { swap: true, hold: { ...BLAST, cut: .05, ik: undefined, snap: undefined, back: 99, at: (a, w) => .5 * (.6 * smooth(0, .30, a) + .4 * Math.min(1, w / .55)), stay: 0, pitch: .25 }, go: BLAST },
  quake: { swap: true, slam: { clip: 'c_quake', from: 0, cut: .04, floor: [.20, .29, .90, 1.04], foot: 2, hands: [[0, 'open', 'soft'], [.20, 'flat', 'open'], [1.0, 'rest', 'rest']], snap: [.2, .5], back: 1.0, walk: .55 } },
  gravity: { swap: false, hold: { clip: 'c_grav', cut: .05, back: 99, foot: 1, hands: [[0, 'cup', 'cup'], [.7, 'claw', 'claw']], at: (a, w) => .28 * smooth(0, .3, a) + .72 * w, stay: 0, walk: .85 }, go: { clip: 'c_throw', from: 0, cut: .04, ik: [0, .11, .34, .62], ik2: [0, .11, .34, .62], back: .42, foot: 2, hands: [[0, 'open', 'open'], [.45, 'soft', 'soft'], [.7, 'rest', 'rest']], snap: [0, .4], walk: .6, pitch: .3 } },
  lightning: { swap: true, go: { clip: 'c_bolt', from: 0, cut: .035, ik: [.24, .33, .46, .70], back: .78, foot: 2, hands: [[0, 'sword', 'soft'], [.27, 'open', 'open'], [.80, 'rest', 'rest']], snap: [.25, .6], walk: .6, pitch: .2 } },
  wind: { swap: false, hold: { clip: 'c_windl', cut: .07, back: 99, foot: 1, hands: [[0, 'soft', 'soft']], at: a => a, stay: 1.0 }, go: { clip: 'c_windr', from: 0, cut: .05, back: .55, foot: 2, hands: [[0, 'open', 'soft'], [.6, 'rest', 'rest']], snap: [0, .4], walk: .8 } },
  frost: { swap: true, go: { clip: 'c_frost', from: 0, cut: .022, back: .62, ik: [0, .07, .36, .62], foot: 1, hands: [[0, 'open', 'soft'], [.75, 'rest', 'rest']], snap: [0, .4], pitch: .25 } },
  firestorm: { swap: false, hold: { clip: 'c_firel', cut: .06, back: 99, foot: 1, hands: [[0, 'claw', 'claw']], at: a => a < .75 ? a : .75 + (a - .75) * .82, stay: 0 }, go: { clip: 'c_firer', from: 0, cut: .05, back: .5, foot: 1, hands: [[0, 'flat', 'flat'], [.13, 'open', 'open'], [.6, 'rest', 'rest']], snap: [.12, .5] } },
  shatter: { swap: false, hold: { clip: 'c_lift', cut: .09, back: 99, foot: 1, hands: [[0, 'cup', 'cup'], [.9, 'open', 'open'], [1.36, 'claw', 'claw']], at: a => a, stay: .35 }, slam: { clip: 'c_smash', from: 0, cut: .03, floor: [.20, .29, .97, 1.12], both: true, back: 1.08, foot: 2, hands: [[0, 'open', 'open'], [.2, 'flat', 'flat'], [1.1, 'rest', 'rest']], snap: [.2, .5], walk: .55 } },
  meteor: { swap: false, raise: { clip: 'c_meteor', from: 0, cut: .07, back: 4.05, foot: 1, hands: [[0, 'cup', 'cup'], [.4, 'open', 'open'], [1.2, 'claw', 'claw'], [2.03, 'fist', 'fist'], [2.95, 'soft', 'soft'], [4.2, 'rest', 'rest']], walk: .8 } },
};
const IDS = Object.keys(SHOW) as SpellId[];
/** 左右互换：第 i 根骨头对面是谁 */
const MIR = [0, 1, 2, 3, 4, 5, 14, 15, 16, 17, 18, 19, 20, 21, 6, 7, 8, 9, 10, 11, 12, 13];
const win = (w: Win | undefined, t: number) => w ? smooth(w[0], w[1], t) * (1 - smooth(w[2], w[3], t)) : 0;
const OFF = 0, HOLD = 1, GO = 2;

export function createCast(k: Kit): Cast | null {
  const { ctx, rig } = k; if (!rig.clips.c_blast) return null; // 动作包没读到就走老的那套
  const Q = newPose(), M = newPose(), t: F32 = new Float32Array(32), w5: F32 = new Float32Array(5), way: F32 = new Float32Array(3), gr = { y: 0, sx: 0, sz: 0 }, hands = new Hands(rig);
  let mode = OFF, id = 0, go: Go | Hold | null = null, clip: Take | null = null, T = 0, mir = false, palm: 0 | 1 = 0, legs = 0, pass = 1, /** 放掉老手势的快慢：刚松开倒流时手离得远，慢一点 */ ease = 22, swirl = 0, grip = 0, rest = 0, seen = -1, off = false, X: F32 | null = null, combo = 0, comboId = -1, comboAt = -99, sag = 0, shake = 0, gest: Sense['gest'] | null = null;
  // 最近一次法术事件，用来认出手势是哪个法术的（火龙卷会自己收尾，那时玩家可能已经换了别的）
  let evId = -1, evAt = -99, evEnd = false; ctx.bus.on('spell', e => { if (ctx.time.rewinding) return; evId = IDS.indexOf(e.id); evAt = ctx.time.now; evEnd = e.phase === 'end'; }); ctx.bus.on('reset', () => stop(.1));
  // 手指要盖在 index.ts 的 fingers() 后面写，那之后第一件事就是 rig.fk()。拼装时可以改成在 fingers() 后直接调 hands.write()
  { const fk = rig.fk.bind(rig); rig.fk = (from?: number) => { hands.write(); fk(from); }; }
  function stop(cut: number) { if (mode === OFF) return; mode = OFF; go = null; clip = null; palm = 0; k.cut(cut); }
  function play(g: Go | Hold, m: number, t0: number) { const mid = mode === GO; ease = 22; mode = m; go = g; clip = rig.clips[g.clip] as Take; T = t0; rest = 0; k.cut(mid ? Math.max(.065, g.cut) : g.cut); /* 上一招还没收完（人可能还跪着）就接下一招，腿要多给点时间；掌心由反解保证，不会晚 */ }
  /** 起手：认法术、定左右手、选段 */
  function begin(s: Sense) {
    const g = s.gest, n = g.name, now = s.now, cur = Math.max(0, IDS.indexOf(ctx.spells?.current ?? 'blast')), ev = now - evAt < .1 && evAt <= now ? evId : -1, held = mode === HOLD ? id : -1; let i = cur;
    if (n === 'cast') i = ev >= 0 && evEnd && SHOW[IDS[ev]].hold && SHOW[IDS[ev]].go ? ev : held >= 0 && SHOW[IDS[held]].go ? held : cur; else if (n === 'slam') i = held >= 0 && SHOW[IDS[held]].slam ? held : SHOW[IDS[cur]].slam ? cur : 1; else if (n === 'raise') i = 8;
    const d = SHOW[IDS[i]], same = i === id && mode === HOLD; id = i; let g1: Go | Hold | undefined = n === 'hold' ? d.hold : n === 'cast' ? d.go : n === 'slam' ? d.slam : d.raise; if (!g1) g1 = n === 'hold' ? SHOW.blast.hold! : BLAST;
    if (!(same && n !== 'hold')) { combo = comboId === i && now - comboAt < 4.5 && now >= comboAt ? combo + 1 : 0; comboId = i; mir = d.swap && (i === 0 ? combo % 3 === 1 : combo % 2 === 1); } comboAt = now; palm = mir ? 1 : 0;
    if (n === 'hold') play(g1, HOLD, 0); else { const early = same && i === 0 && T < .3; play(g1, GO, (g1 as Go).from); if (early) k.cut(.02); }
    if (i === 0 && combo % 3 === 2) clip = rig.clips.c_jab as Take;
  }
  /** 片段里的手（朝准星的坐标系）抄进通道：位置、手指方向、掌心方向。这样反解权重只管"准不准"，不会把手拽去别处 */
  function handsOf(q: Pose, x: F32) {
    const o = rig.off; let R = 0; t[0] = q[3]; t[1] = q[4]; t[2] = q[5]; t[3] = q[6]; let px = 0, py = 0, pz = 0; const at = (b: number, i: number) => { const j = rig.core[b] * 3; qrot(t, 28, t, i, o[j], o[j + 1], o[j + 2]); };
    for (let b = 1; b < 4; b++) { at(b, R); px += t[28]; py += t[29]; pz += t[30]; qmul(t, 4 - R, t, R, q, 3 + b * 4); R = 4 - R; } if (R) { t[0] = t[4]; t[1] = t[5]; t[2] = t[6]; t[3] = t[7]; }
    for (let h = 0; h < 2; h++) { // 0 右 1 左
      const c = h ? 6 : 14, e = 8 + h * 8; let ax = px, ay = py, az = pz; const from = (b: number, i: number) => { at(b, i); ax += t[28]; ay += t[29]; az += t[30]; }; from(c, 0); qmul(t, 24, t, 0, q, 3 + c * 4); from(c + 1, 24); t[e] = ax; t[e + 1] = ay; t[e + 2] = az;
      qmul(t, 20, t, 24, q, 3 + (c + 1) * 4); from(c + 2, 20); qmul(t, 24, t, 20, q, 3 + (c + 2) * 4); from(c + 3, 24); qmul(t, 20, t, 24, q, 3 + (c + 3) * 4); const z = h * 10; x[z] = ax; x[z + 1] = ay; x[z + 2] = az; qrot(t, 28, t, 20, h ? 1 : -1, 0, 0); x[z + 3] = -t[28]; x[z + 4] = t[29]; x[z + 5] = t[30]; qrot(t, 28, t, 20, 0, -1, 0); x[z + 6] = -t[28]; x[z + 7] = t[29]; x[z + 8] = t[30];
    }
    const mx = (t[8] + t[16]) / 2, my = (t[9] + t[17]) / 2 + .015, mz = (t[10] + t[18]) / 2; for (let z = 0; z < 11; z += 10) { x[z] = -(x[z] - mx); x[z + 1] -= my; x[z + 2] -= mz; }
  }
  function pose(dt: number, s: Sense, b: Body, o: Out) {
    const g = s.gest, x = o.x; X = x; if (gest !== g) { gest = g; g.early = true; g.after = rewound; } const n = g.name, calm = n === 'idle' || n === 'hover', sp = Math.hypot(b.vel.x, b.vel.z), walking = Math.abs(s.wx) + Math.abs(s.wz) > .1 || sp > .6;
    if (g.serial !== seen) { const first = seen < 0; seen = g.serial; off = false; if (n === 'cast' || n === 'hold' || n === 'slam' || n === 'raise') { if (!first || n === 'hold') begin(s); } else if (n === 'guard' || n === 'rewind') stop(.05); else rest = 0; }
    // 走到段里第几秒
    if (go && clip) {
      if (calm) rest += dt; else rest = 0;
      if (mode === HOLD) { const h = go as Hold; if (!calm) { const u = h.at(g.age, g.weight); T = clip.loop || g.age < .3 ? u : damp(T, u, 16, dt); } else { T += dt; if (rest > h.stay) stop(.12); } }
      else { const wait = n === 'slam' && g.wait; if (wait) T = Math.min(T + dt, .13); else if (!calm && n !== 'guard') T = (go as Go).from + g.age; else T += dt; if (n === 'slam' && walking && !g.plant && !wait && !off) { off = true; } if (off) { stop(.13); } else if (T >= clip.dur || (walking && calm && T > (go as Go).from + 1.0 && id !== 8) || (id === 8 && walking && T > 4.0)) stop(.16); }
    }
    const on = go && clip ? 1 : 0, stand = on && b.grounded && !g.wait && (!walking || g.plant) ? 1 : 0; if (stand !== legs) { if (mode !== OFF || legs) k.cut(stand ? .05 : .13); legs = stand; } // 换不换腿是硬切，过渡交给惯性
    // 悬停、护脸、倒流这几个仍是老手势：把它的通道原样放行；法术收尾时老手势的余量不许漏出来
    const want = on ? 0 : n === 'hover' || n === 'guard' || n === 'rewind' ? 1 : n === 'idle' ? pass : 0; pass = want > pass ? damp(pass, 1, 16, dt) : want < pass ? damp(pass, 0, ease, dt) : pass; for (let i = 0; i < GN; i++) x[i] = g.x[i]; if (pass < .999) for (const i of W) x[i] *= pass;
    if (go && clip) {
      take(rig, clip, T, Q); wayAt(clip, T, way); Q[0] += way[0]; Q[2] += way[1]; let q = Q; if (mir) { q = M; M[0] = -Q[0]; M[1] = Q[1]; M[2] = Q[2]; for (let i = 0; i < CORE; i++) { const a = 3 + i * 4, c = 3 + MIR[i] * 4; M[a] = Q[c]; M[a + 1] = -Q[c + 1]; M[a + 2] = -Q[c + 2]; M[a + 3] = Q[c + 3]; } }
      // 走动时躯干少用一点：深弓步、单膝那种前倾边走边做会栽倒
      const up = 1 + ((go.walk ?? 1) - 1) * (1 - legs); const home = T > go.back ? 1 - smooth(go.back, clip.dur, T) : 1; w5[LEGS] = legs * home; w5[TORSO] = up; w5[ARML] = w5[ARMR] = 1; w5[HEAD] = up; blendParts(o.p, q, w5);
      if (legs > .5 && b.grounded) { o.foot = T > go.back ? 1 : go.foot; const a = mir ? 1 : 0; if (o.foot === 2) { o.plant[a] = planted(clip, 0, T); o.plant[1 - a] = planted(clip, 1, T); if (T < .02) o.plant[0] = o.plant[1] = 1; } o.resid = 0; o.warp = 1; b.heading = wrap(b.heading + wrap(s.yaw + Math.PI - b.heading) * (1 - Math.exp(-13 * dt))); }
      const hang = Math.min(1, pass * 4); /* 从悬停、倒流的手势接过来：手的目标先滑过去，反解权重最后才放，免得在两种肘弯之间翻 */ handsOf(q, x); if (pass > .01) for (let i = 0; i < 20; i++) if (i % 10 !== 9) x[i] += (g.x[i] - x[i]) * pass; const A = mir ? 10 : 0, B = 10 - A, i1 = win(go.ik, T), i2 = win(go.ik2, T), fl = win(go.floor, T), held = mode === HOLD && n === 'hold', keep = grip = damp(grip, id === 2 && held ? .95 : n === 'idle' && g.age > .08 ? .37 : .24, 14, dt); /* 留一点权重：上身朝准星靠它维持 */ x[A + 9] = Math.max(keep, i1, fl, g.x[A + 9] * hang); x[B + 9] = Math.max(keep, i2, go.both ? fl : 0, g.x[B + 9] * hang); x[30] = Math.max(i1, i2); o.handFree = 0; o.lean += -s.pitch * (go.pitch ?? 0) * (mode === HOLD ? smooth(0, .3, g.age) : 1);
      // 按住时不许定住。引力：两掌绕着那一团越转越快；爆炎：弓越拉越满，肩往后拧
      if (held && id === 2) { const w = g.weight, c = smooth(0, .4, g.age), a = swirl += dt * (2.6 + 7 * w), e = .055 * (1 - .45 * w) * c; x[0] += Math.sin(a) * e; x[1] += Math.cos(a) * e * .6; x[2] += Math.cos(a) * e; x[10] -= Math.sin(a) * e; x[11] -= Math.cos(a) * e * .6; x[12] -= Math.cos(a) * e; o.twist += Math.sin(a * .5) * .075 * c; o.side += Math.cos(a * .5) * .04 * c; }
      if (held && id === 0) { const w = Math.min(1, g.weight / .55), c = s.clock; o.twist += (mir ? .13 : -.13) * w + Math.sin(c * 1.7) * .018; o.drop += .03 * w + Math.sin(c * 1.9) * .005; }
      sag = fl > .01 ? sag : damp(sag, 0, 9, dt); if (fl > .01) { let d = floor(A, fl, s, b, x); if (go.both) d = Math.max(d, floor(B, fl, s, b, x)); sag = clamp(sag + d * .5, 0, .15); } o.drop += sag * legs;
      // 蓄力越满越抖；托着、抓着的时候也抖
      const hot = id === 8 ? smooth(.8, 2.0, T) * (1 - smooth(2.2, 2.5, T)) : id === 7 && mode === HOLD ? smooth(.9, 1.4, T) : mode === HOLD && id !== 4 && id !== 6 ? clamp(g.weight * (id === 0 ? 1.8 : 1), 0, 1) : 0; shake = damp(shake, hot, 9, dt); if (shake > .01) { const c = s.clock; o.lean += Math.sin(c * 47) * .0045 * shake; o.side += Math.sin(c * 39 + 1) * .0035 * shake; o.drop += Math.sin(c * 43) * .0016 * shake; }
      let h = go.hands[0]; for (const e of go.hands) if (T >= e[0]) h = e; hands.set(mir ? h[2] : h[1], mir ? h[1] : h[2]);
    } else { grip = .24; sag = damp(sag, 0, 9, dt); o.drop += sag; shake = damp(shake, 0, 9, dt); if (pass > .5) fingersOf(g.x); else hands.set('rest', 'rest'); }
    const sn = go && clip && go.snap && T >= go.snap[0] && T < go.snap[1] ? 1 : 0; hands.step(dt, s.clock, smooth(2.3, 4.2, sp) * .42 * (on ? 0 : 1), shake, sn);
  }
  /** 掌根压到真实地面上（两肩位置用上一步的结果）。返回肩还高出多少米才够得着：由胯再沉一点补上，坡面上也贴得住 */
  function floor(i: number, w: number, s: Sense, b: Body, x: F32) { const P = rig.P, u = i ? rig.id.uparmL : rig.id.uparmR, h = (i ? rig.id.handL : rig.id.handR) * 3, uL = rig.id.uparmL * 3, uR = rig.id.uparmR * 3; s.ground(b.pos.x + P[h], b.pos.z + P[h + 2], gr); const y = gr.y - b.visY + .048 - ((P[uL + 1] + P[uR + 1]) / 2 + .015); x[i + 1] += (y - x[i + 1]) * w; const l = rig.len[u + 1] + rig.len[u + 2] - .012, r = i ? -.16 : .16, dx = x[i] - r, dz = x[i + 2], h2 = Math.max(.01, l * l - dx * dx - dz * dz); return P[u * 3 + 1] - (gr.y - b.visY + .048) - Math.sqrt(h2); }
  const W = [9, 19, 20, 21, 22, 23, 30, 31, 32, 33, 34], RAW = { r: [0, 0, 0, 0, 0, 0], l: [0, 0, 0, 0, 0, 0] };
  /** 老手势的三个手指量（拇指、四指、张开）摊到五指 */
  function fingersOf(g: F32) { const f = (o: number, a: number[]) => { a[0] = g[o]; for (let i = 1; i < 5; i++) a[i] = clamp(g[o + 1] + (i - 2.5) * .06, 0, 1); a[5] = g[o + 2]; }; f(24, RAW.r); f(27, RAW.l); hands.raw(RAW.r, RAW.l); }
  /** 倒带：身体归录带，双手和手指照老手势通道走 */
  function rewound(dt: number) { if (!gest || gest.name !== 'rewind' || !X) return; for (let i = 0; i < GN; i++) X[i] = gest.x[i]; fingersOf(gest.x); hands.step(dt, gest.age, 0, .25, 0); }
  return {
    get palm() { return palm; }, pose,
    save(o, i) { o[i] = mode; o[i + 1] = id; o[i + 2] = T; o[i + 3] = mir ? 1 : 0; o[i + 4] = legs; o[i + 5] = pass; o[i + 6] = combo; o[i + 7] = go ? (go === SHOW[IDS[id]].hold ? 0 : go === SHOW[IDS[id]].slam ? 2 : go === SHOW[IDS[id]].raise ? 3 : 1) : -1; o[i + 8] = clip === rig.clips.c_jab ? 1 : 0; o[i + 9] = comboId; o[i + 10] = shake; o[i + 11] = sag; },
    load(o, i) { mode = o[i]; id = o[i + 1]; T = o[i + 2]; mir = o[i + 3] > .5; legs = o[i + 4]; pass = o[i + 5]; combo = o[i + 6]; const d = SHOW[IDS[id]], w = o[i + 7]; go = (w === 0 ? d.hold : w === 1 ? d.go ?? BLAST : w === 2 ? d.slam : w === 3 ? d.raise : null) ?? null; clip = go ? rig.clips[o[i + 8] > .5 ? 'c_jab' : go.clip] as Take : null; if (!go) mode = OFF; comboId = o[i + 9]; shake = o[i + 10]; sag = o[i + 11]; palm = go && mir ? 1 : 0; rest = 0; off = false; pass = 1; ease = 7; if (gest) seen = gest.serial; comboAt = evAt = -99; },
    reset() { comboId = -1; mode = OFF; go = null; clip = null; legs = 0; palm = 0; shake = sag = 0; if (gest) seen = gest.serial; },
    stats: () => go ? `${IDS[id]} ${go.clip}@${T.toFixed(2)}${mir ? ' 左' : ''}` : '',
  };
}
