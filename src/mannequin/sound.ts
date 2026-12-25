// 人偶的声音。听的是物理那边逐帧交出来的动静（link.ev：磕碰、脱开、壳碎），按撞击能量挑音色和音量，经 ctx.audio 出声。
// 距离衰减、声速延迟、混响、慢镜头降调、倒流时倒着放，都是声音模块现成的，这里不重做；这里只管"哪些值得响、响哪个、别太多"。
// 音色说明和做法在 assets-src/mannequin/audio/。
import type { Audio3, Ctx, V3 } from '../core/contracts';
import { mulberry } from '../core/bus';
import type { AudioLab } from '../audio';
import type { Info } from '../audio/bank';
import { TABLE, type Meta } from '../audio/table';
import { EV, FRAGS, PART, PARTS, type Link, type Sound } from './types';

const BASE = 'assets/mannequin/audio/';
const m = (db: number, ref: number, pr: number, max: number, rv: number, far: number, wide: number, x: Partial<Meta> = {}): Meta => ({ db, ref, pr, max, rv, far, wide, ...x });
/** 和声音模块的 TABLE 同一格式：ref 米处的响度、参考距离、优先级、同名最多几个、混响…… 优先级压得比爆炸、塌楼低，抢不走它们的声部 */
export const MQ_TABLE: Record<string, Meta> = {
  mq_fall: m(-22, 6, 4, 4, .4, .04, .05, { bus: 'bed' }), mq_body: m(-26, 5, 3, 4, .35, 0, 0, { bus: 'bed' }), mq_limb: m(-29, 4, 2, 5, .35, 0, 0, { bus: 'bed' }), mq_chip: m(-34, 3, 1, 4, .3, 0, 0, { bus: 'bed' }),
  mq_roll: m(-36, 4, 2, 3, .3, 0, 0, { bus: 'bed' }), mq_shatter: m(-20, 7, 5, 4, .4, .05, .05), mq_pop: m(-28, 4, 3, 4, .3, 0, 0), mq_flip: m(-25, 5, 4, 2, .35, 0, .05), mq_crowd: m(-19, 12, 5, 2, .45, .12, .3, { bus: 'bed' }),
};
/** 0 分贝对应的能量（焦耳）。站着的被撞倒，着地时一米高处约 3 米每秒，合 60 焦 */
const AT: Record<string, number> = { mq_fall: 60, mq_body: 40, mq_limb: 10, mq_chip: 2, mq_shatter: 60, mq_crowd: 1500, metal_hit: 4000 };
/** 各变体是哪一件的声音，和 build.py 里的次序对应 */
const LIMB: Record<number, number[]> = { [PART.armL]: [0, 1, 4, 5], [PART.armR]: [0, 1, 4, 5], [PART.leg]: [2, 6], [PART.head]: [3, 7] }, ROLL: Record<number, number[]> = { [PART.armL]: [0, 5], [PART.armR]: [0, 5], [PART.leg]: [1, 4], [PART.head]: [2], [PART.torso]: [3], [PART.hips]: [3] };
/** 同时在响的上限；一帧最多起几声；多密算"一大片"（0.35 秒内的磕碰数），而且至少牵涉几个人偶，一大片时用一条合成好的群声顶替 */
const CAP = 12, PER_FRAME = 3, DENSE = 14, MANY = 6, FAR = 70, KEYS = 1 + PARTS + FRAGS, ROLLS = 16;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/** 声音模块将来可以给一个正式入口；没有就用它给测试台留的 lab.bank，按同样的格式把素材塞进去 */
type Reg = Audio3 & { register?(base: string, info: Record<string, Info>, table: Record<string, Meta>): Promise<void>; lab?: AudioLab };
async function register(audio: Reg): Promise<Record<string, Info>> {
  const base = new URL(BASE, document.baseURI).href, r = await fetch(base + 'sounds.json'); if (!r.ok) throw new Error('sounds.json ' + r.status); const info = await r.json() as Record<string, Info>;
  if (audio.register) { await audio.register(base, info, MQ_TABLE); return info; } const bank = audio.lab?.bank; if (!bank) throw new Error('声音模块没有可登记的地方');
  // bank.open() 会整个换掉 info，得等它读完
  for (let i = 0; !bank.info.step_wet; i++) { if (i > 300) throw new Error('声音清单一直没好'); await new Promise(f => setTimeout(f, 100)); }
  const dec = new OfflineAudioContext(1, 1, 48000), todo: (() => Promise<void>)[] = [];
  for (const n in info) if (MQ_TABLE[n]) { TABLE[n] = MQ_TABLE[n]; info[n].v.forEach((_, i) => {
    let done!: (b: AudioBuffer | null) => void; const k = `${n}_${i}`, slot = { buf: null as AudioBuffer | null, rev: null, p: new Promise<AudioBuffer | null>(f => { done = f; }) }; bank.slots.set(k, slot);
    todo.push(async () => { try { const q = await fetch(`${base}${k}.opus`); if (!q.ok) throw new Error(String(q.status)); const a = await q.arrayBuffer(); bank.loadedKB += a.byteLength / 1024; slot.buf = await dec.decodeAudioData(a); bank.pcmMB += slot.buf.length * 4 / 1048576; bank.count++; } catch (e) { bank.failed++; console.warn('人偶声音没读到', k, String(e)); } done(slot.buf); });
  }); bank.info[n] = info[n]; }
  const run = async () => { for (let f = todo.shift(); f; f = todo.shift()) await f(); }; void run(); void run(); return info;
}

export async function createSound(ctx: Ctx, link: Link): Promise<Sound> {
  const audio = ctx.audio as Reg, rnd = mulberry(90210), O: { pos: V3; gain: number; rate: number } = { pos: [0, 0, 0], gain: 1, rate: 1 }, Q = new Float64Array(8), ears = ctx.render.camera.matrixWorld.elements;
  let info: Record<string, Info> | null = null; register(audio).then(x => { info = x; }, e => console.warn('人偶没有声音', String(e))); // 不拖慢载入，好了才响
  const ends = new Float64Array(CAP).fill(-1), last = new Float64Array(link.count * KEYS).fill(-1e9), lastE = new Float64Array(link.count * KEYS), pops = new Float64Array(link.count).fill(-1e9), heard = new Float64Array(link.count).fill(-1e9), popN = new Uint8Array(link.count);
  const umb = new Int8Array(link.count).fill(-1), uP = new Float64Array(link.count * 4), uF = new Float64Array(link.count).fill(-1e9); for (let d = 0; d < link.count; d++) { const u = link.recipe(d).parts.find(p => p.i >= PART.propL && p.c[1] > 1.2); /* 举在头边的只有伞，和 push.ts 同一个判断 */ if (u) umb[d] = u.i; uP[d * 4 + 3] = -1e9; }
  /** 整个在动的人偶：一米高处那一点上次的位置、时刻，和最近的最快速度。倒地是底座边、手、肩前后几帧陆续着地，单看一帧的速度变化会把它当成轻磕 */
  const wP = new Float64Array(link.count * 4).fill(-1e9), fast = new Float64Array(link.count);
  /** 正在盯着看滚没滚的件：[人偶, 件, 时刻, x y z, 四元数 4, 已经滚了多久, 上次出声, 最后一次动] */
  const R = Array.from({ length: ROLLS }, () => new Float64Array(13).fill(-1)); let rNext = 0;
  // 本帧候选，按听到的响度留最响的几个
  const cName: string[] = Array(PER_FRAME).fill(''), cV = new Float64Array(PER_FRAME * 7).fill(-1e9); let nC = 0, prevVar = -1;
  let dens = 0, pool = 0, px = 0, py = 0, pz = 0, lastCrowd = -1e9, lastAny = -1e9, played = 0, merged = 0, dropped = 0, crowds = 0, most = 0, was = -1;
  const pick = (L: number[]) => { let v = L[Math.floor(rnd() * L.length)]; if (v === prevVar && L.length > 1) v = L[(L.indexOf(v) + 1) % L.length]; prevVar = v; return v; };
  const dist = (x: number, y: number, z: number) => Math.hypot(x - ears[12], y - ears[13], z - ears[14]);
  const lev = (E: number, n: string, per = 7) => Math.pow(10, per * Math.log10(Math.max(1e-3, E) / AT[n]) / 20);
  /** 放进本帧候选。vi 是指定的变体，-1 随机；按大致听到多响（分贝）排 */
  function want(name: string, vi: number, gain: number, rate: number, x: number, y: number, z: number, bonus = 0) {
    const t = MQ_TABLE[name] ?? TABLE[name]; if (!t) return; const s = 20 * Math.log10(Math.max(1e-5, gain * t.ref / Math.max(t.ref, dist(x, y, z)))) + t.db; if (s < -60) { dropped++; return; }
    let w = nC; if (nC < PER_FRAME) nC++; else { w = 0; for (let i = 1; i < PER_FRAME; i++) if (cV[i * 7] < cV[w * 7]) w = i; merged++; if (cV[w * 7] >= s + bonus) return; }
    const j = w * 7; cName[w] = name; cV[j] = s + bonus; cV[j + 1] = gain; cV[j + 2] = rate; cV[j + 3] = x; cV[j + 4] = y; cV[j + 5] = z; cV[j + 6] = vi;
  }
  function fire(name: string, vi: number, gain: number, rate: number, x: number, y: number, z: number) {
    const real = ctx.time.real, len = (info![name]?.v[Math.max(0, vi)]?.d ?? 0.5) / rate; let free = -1, busy = 0; for (let i = 0; i < CAP; i++) if (ends[i] <= real) free = i; else busy++; if (free < 0) { if (name !== 'mq_crowd') { dropped++; return; } free = 0; } // 群声一条顶十条，满了也要放
    ends[free] = real + len; most = Math.max(most, Math.min(CAP, busy + 1)); O.pos[0] = x; O.pos[1] = y; O.pos[2] = z; O.gain = gain; O.rate = rate; audio.play(vi < 0 ? name : `${name}#${vi}`, O); played++; lastAny = real;
  }
  /** 盯上这一件：它挨了一下，接下来可能会滚 */
  function watch(d: number, k: number, now: number) {
    if (!(k in ROLL)) return; for (const r of R) if (r[0] === d && r[1] === k) { r[12] = now; return; } const r = R[rNext++ % ROLLS]; r.fill(0); r[0] = d; r[1] = k; r[2] = -1e9; r[11] = -1e9; r[12] = now;
  }
  function knock(d: number, k: number, x: number, y: number, z: number, dv: number, mass: number, now: number) {
    if (k < 0) dv = Math.max(dv, 0.8 * fast[d]); const E = 0.5 * mass * dv * dv, man = link.recipe(d).body === 'm' ? 0.95 : 1.04; if (!(E > 0.12)) return; if (k >= 0) watch(d, k, now);
    const i = d * KEYS + k + 1, soon = now - last[i]; if (soon >= 0 && soon < 0.09 && E < 2 * lastE[i]) { merged++; return; } /* 一次撞击的速度变化常被拆在相邻两帧，后一半更重就补一声 */ last[i] = now; lastE[i] = E; heard[d] = now; dens++; pool += E; const f = E / pool; px += (x - px) * f; py += (y - py) * f; pz += (z - pz) * f;
    if (dist(x, y, z) > FAR) { dropped++; return; }
    const j = 0.95 + rnd() * 0.1;
    if (k < 0) { const n = E > 22 ? 'mq_fall' : 'mq_body'; want(n, -1, clamp(lev(E, n), 0.15, 1.5), man * j * clamp(Math.pow(AT[n] / E, 0.03), 0.9, 1.12), x, y, z); }
    else if (k === PART.base) want('metal_hit', -1, clamp(lev(E, 'metal_hit'), 0.1, 0.5), 1.3 * j, x, y, z);
    else if (k === PART.propL || k === PART.propR) { if (umb[d] === k) { if (y - ctx.destruction.groundHeight(x, z) < 0.8) want('mq_chip', -1, clamp(lev(E, 'mq_chip'), 0.1, 1), 0.8 * j, x, y, z); /* 在天上被风抖的不算磕碰 */ } else want('cloth', -1, clamp(1.5 + E * 0.3, 1.5, 4), 0.9 * j, x, y, z); }
    else if (k >= PARTS) { if (E > 12) want('mq_limb', pick(LIMB[PART.leg]), clamp(lev(E, 'mq_limb'), 0.12, 1.3), 1.18 * j, x, y, z); else want('mq_chip', -1, clamp(lev(E, 'mq_chip'), 0.1, 1.5), j * clamp(Math.pow(0.5 / mass, 0.12), 0.8, 1.25), x, y, z); }
    else if (k in LIMB) want('mq_limb', pick(LIMB[k]), clamp(lev(E, 'mq_limb'), 0.1, 1.5), man * j * clamp(Math.pow(AT.mq_limb / E, 0.03), 0.88, 1.14), x, y, z);
    else want('mq_body', (k === PART.hips ? 1 : 0) + 2 * Math.floor(rnd() * 3), clamp(lev(E, 'mq_body'), 0.12, 1.5), man * j * clamp(Math.pow(AT.mq_body / E, 0.03), 0.88, 1.12), x, y, z);
  }
  function pop(d: number, k: number, x: number, y: number, z: number, dv: number, now: number) {
    if (k >= 0) watch(d, k, now); if (umb[d] === k && k >= 0) { flip(d, x, y, z, Math.max(5, dv), now); return; } /* 风从手里拽走，或者连人炸飞 */ if (k === PART.propL || k === PART.propR) return; // 包从手上滑掉没有声音，落地才有
    // 一个人偶同时散架时只听得清头两下
    if (!(now - pops[d] >= 0 && now - pops[d] < 0.2)) { pops[d] = now; popN[d] = 0; } if (popN[d]++ > 1) { merged++; return; } want('mq_pop', -1, clamp(0.45 + dv * 0.09, 0.45, 1.3) * (popN[d] > 1 ? 0.65 : 1), 0.92 + rnd() * 0.18, x, y, z, 2);
  }
  function flip(d: number, x: number, y: number, z: number, v: number, now: number) { if (now - uF[d] < 6 && now >= uF[d]) return; uF[d] = now; want('mq_flip', -1, clamp(0.35 + v * 0.06, 0.4, 1.3), 0.93 + rnd() * 0.16, x, y, z, 3); }
  /** 碎了的那一件已经不在了，位置取它碎出来的第一块；拿不到就用交来的 */
  function burst(d: number, k: number, x: number, y: number, z: number, dv: number, mass: number) {
    const F = link.recipe(d).frags; for (let i = 0; i < F.length && i < FRAGS; i++) if (F[i].of === k && link.part(d, PARTS + i, Q)) { x = Q[0]; y = Q[1]; z = Q[2]; break; } want('mq_shatter', -1, clamp(lev(0.5 * mass * dv * dv, 'mq_shatter', 5), 0.55, 1.4), 0.93 + rnd() * 0.14, x, y, z, 4);
  }
  function bodies(now: number) {
    for (let i = 0; i < link.nDirty; i++) { const d = link.dirty[i]; if (link.state[d] !== 1) { fast[d] = 0; continue; } link.whole(d, Q); const j = d * 4, x = Q[0] + 2 * (Q[3] * Q[4] - Q[6] * Q[5]), y = Q[1] + 1 - 2 * (Q[3] * Q[3] + Q[5] * Q[5]), z = Q[2] + 2 * (Q[4] * Q[5] + Q[6] * Q[3]), dt = now - wP[j + 3];
      if (dt > 0 && dt < 0.15) { const v = Math.hypot(x - wP[j], y - wP[j + 1], z - wP[j + 2]) / dt; fast[d] = Math.min(25, Math.max(v, fast[d] * Math.exp(-dt / 0.12))); } else fast[d] = 0; wP[j] = x; wP[j + 1] = y; wP[j + 2] = z; wP[j + 3] = now; }
  }
  /** 伞在空气里走得够快就被兜翻 */
  function umbrellas(now: number) {
    for (let i = 0; i < link.nDirty; i++) { const d = link.dirty[i], k = umb[d]; if (k < 0 || !link.part(d, k, Q)) continue; const j = d * 4, dt = now - uP[j + 3]; if (dt > 0.012 || dt < 0) { if (dt > 0 && dt < 0.12) { const v = Math.hypot(Q[0] - uP[j], Q[1] - uP[j + 1], Q[2] - uP[j + 2]) / dt; if (v > 6 && v < 60) flip(d, Q[0], Q[1], Q[2], v, now); } uP[j] = Q[0]; uP[j + 1] = Q[1]; uP[j + 2] = Q[2]; uP[j + 3] = now; } }
  }
  /** 贴着地、转得够快、又不怎么上下跳，才算在滚 */
  function rolls(now: number) {
    for (const r of R) { if (r[0] < 0) continue; const d = r[0], k = r[1], dt = now - r[2]; if (now - r[12] > 2.5 || now < r[12]) { r[0] = -1; continue; } if (dt < 0.03 && dt >= 0) continue; if (!link.part(d, k, Q)) { r[0] = -1; continue; }
      if (dt > 0 && dt < 0.2) {
        const vx = (Q[0] - r[3]) / dt, vy = (Q[1] - r[4]) / dt, vz = (Q[2] - r[5]) / dt, w = 2 * Math.acos(Math.min(1, Math.abs(Q[3] * r[6] + Q[4] * r[7] + Q[5] * r[8] + Q[6] * r[9]))) / dt, h = Math.hypot(vx, vz);
        if (h > 0.3 || w > 1) r[12] = now; const on = w > 3 && h > 0.35 && h < 9 && Math.abs(vy) < 0.9 && Q[1] - ctx.destruction.groundHeight(Q[0], Q[2]) < (k === PART.torso || k === PART.hips ? 0.34 : 0.24); r[10] = on ? r[10] + dt : Math.max(0, r[10] - dt * 0.5);
        if (r[10] > 0.12 && (now - r[11] > 1 || now < r[11]) && dist(Q[0], Q[1], Q[2]) < 30) { r[11] = now; want('mq_roll', pick(ROLL[k]), clamp(0.2 + 0.055 * w * Math.sqrt(h), 0.2, 1.2), clamp(0.8 + h * 0.07, 0.8, 1.25), Q[0], Q[1], Q[2]); }
      }
      r[2] = now; r[3] = Q[0]; r[4] = Q[1]; r[5] = Q[2]; r[6] = Q[3]; r[7] = Q[4]; r[8] = Q[5]; r[9] = Q[6];
    }
  }
  /** 半秒里有几个不同的人偶在磕碰 */
  const crowded = (now: number) => { let n = 0; for (let d = 0; d < link.count; d++) if (now >= heard[d] && now - heard[d] < 0.5) n++; return n >= MANY; };
  function clear() { for (const r of R) r[0] = -1; dens = pool = 0; nC = 0; lastCrowd = -1e9; was = -1; }
  let ms = 0, worst = 0; const S: Sound & { tick(now: number, rewinding: boolean): void } = {
    update(now, rewinding) { const t = performance.now(); S.tick(now, rewinding); const c = performance.now() - t; ms += (c - ms) * 0.02; worst = Math.max(worst, c); },
    tick(now, rewinding) {
      if (rewinding || !info) { if (was >= 0) clear(); return; } const dt = was < 0 ? 0 : Math.max(0, now - was); if (now === was) return; was = now; nC = 0; const k0 = Math.exp(-dt / 0.35); dens *= k0; pool *= k0;
      if (link.nDirty) bodies(now); const e = link.ev; for (let i = 0, j = 0; i < link.nEv; i++, j += EV) { const d = e[j + 1], k = e[j + 2]; if (e[j] === 0) knock(d, k, e[j + 3], e[j + 4], e[j + 5], e[j + 6], e[j + 7], now); else if (e[j] === 1) pop(d, k, e[j + 3], e[j + 4], e[j + 5], e[j + 6], now); else burst(d, k, e[j + 3], e[j + 4], e[j + 5], e[j + 6], e[j + 7]); }
      if (link.nDirty) umbrellas(now); rolls(now); const real = ctx.time.real, thick = dens > DENSE && crowded(now);
      if (thick && now - lastCrowd > 0.9) { lastCrowd = now; crowds++; fire('mq_crowd', -1, clamp(lev(pool, 'mq_crowd', 6), 0.4, 1.4), 0.92 + rnd() * 0.16, px, py, pz); }
      if (!nC) return; // 群声盖着的时候，单独的磕碰只挑最响的，隔开一点放
      for (let n = thick ? (real - lastAny > 0.1 ? 1 : 0) : PER_FRAME; n > 0 && nC > 0; n--) { let b = 0; for (let i = 1; i < nC; i++) if (cV[i * 7] > cV[b * 7]) b = i; const j = b * 7; if (cV[j] < -1e8) break; fire(cName[b], cV[j + 6], cV[j + 1], cV[j + 2], cV[j + 3], cV[j + 4], cV[j + 5]); cV[j] = -1e9; }
    },
    reset() { clear(); last.fill(-1e9); pops.fill(-1e9); heard.fill(-1e9); uF.fill(-1e9); },
    stats: () => ({ 声: played, 群声: crowds, 并掉: merged, 略过: dropped, 最多同时: most, 毫秒: +ms.toFixed(4), 最慢毫秒: +worst.toFixed(2) }),
  }; (window as unknown as Record<string, unknown>).__mqSound = S; return S;
}
