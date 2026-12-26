// 物理线程：收命令、按游戏时间补步、把活动体的位姿传回去。算不过来就降到 30Hz，再不行就让物理时间变慢，绝不堆积
import '../core/net';
import '../core/hypot';
import type RAPIER from '@dimforge/rapier3d-simd-compat';
import { PHYS, type AssetDef, type FromWorker, type ToWorker } from './defs';
import { Sim } from './sim/sim';
import { mix } from './sim/state';
import { RuinSim } from './ruin/sim';
import { warmRounds } from './sim/warm';
import { crew, open, type Pool } from './engine/pool';
import { web } from './engine/web';
import { engine } from './engine/world';
import { Tape, replay } from './tape';

let sim: Sim | null = null, /** 只在 log 时有 */ tape: Tape | null = null, target = 0, rew = false, det = false, h = 1 / 60, slow = 0, fast = 0, queued = false, said = 0, /** 这台机器带一个活动块大约几毫秒 */ unit = 0.012; const syncs: number[] = []; /** 弱机器：算完一步歇一会儿，把核让给画面，忙的时候物理慢一点 */ let free = 0; /** 最近一步从开始到下一步开始隔多久（毫秒，含歇的） */ let pace = 0;
/** 只有两三个核的机器：物理线程和主线程、显卡进程抢核，预热时量的数字到真画面里要翻几倍 */ const weak = (navigator.hardwareConcurrency || 8) <= 4;
type R3 = typeof RAPIER; const old = async () => { const m = (await import('@dimforge/rapier3d-simd-compat')).default; await m.init(); return m as unknown as R3; }, own = (n = 0) => open(web, n || crew(navigator.hardwareConcurrency || 4));
/** 线程一起来就编译缺省的那个，不等主线程说话 */ const early: { old?: Promise<R3>; own?: Promise<Pool> } = PHYS === 'old' ? { old: old() } : { own: own() }; early.own?.catch(() => {}); early.old?.catch(() => {});
/** 自写的用几条线程，0 是在用 Rapier。它快几倍，在动的上限跟着放大：以前算不动才直接成渣、互相不碰的碎块都还回来。cap 预算最多占上限的几成，fix 步进测试时的定值 */ let R!: R3, team = 0, cap = 0.6, fix = 0.43;
async function pick(m: Extract<ToWorker, { k: 'init' }>): Promise<string> {
  if (m.fast) try {
    const p = await (m.threads ? own(m.threads) : early.own ?? own()); R = engine(p) as unknown as R3; team = p.threads; cap = 0.85; fix = 0.7; m.maxBodies = Math.round(m.maxBodies * (!weak ? (team < 2 ? 1.5 : 3) /* 核多但只起得来一条线程（网页没有跨源隔离头）：照四核机器给，不然一步要二十毫秒 */ : (navigator.hardwareConcurrency || 8) <= 2 ? 1 : 1.5)); if (!weak) mix.v = 0; if (p.why) console.log('物理：' + p.why); return `new x${team}`;
  } catch (e) { console.warn('自写解算器起不来，改用 Rapier：' + String(e)); }
  R = await (early.old ?? old()); return 'old';
}
const port = self as unknown as { postMessage(m: FromWorker, t?: Transferable[]): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null };
const chan = new MessageChannel(); chan.port1.onmessage = () => { queued = false; pump(); };
const later = () => { if (!queued) { queued = true; chan.port2.postMessage(0); } };
function send() { const s = sim!.snapshot(); port.postMessage(s, [s.buf, s.ops.buffer as ArrayBuffer]); }

function pump() {
  if (!sim) return; const s = sim;
  try {
    if (rew) { tape?.before(s, 0, target); s.rewindTo(target); tape?.after(s); send(); }
    else if (det) { s.s.budget = s.s.maxBodies * fix; let n = 0; // 步进测试要可复现：上限不随机器快慢变
      while (s.s.t < target - 1e-4 && n++ < 600) { tape?.before(s, 1 / 60); s.advance(1 / 60); tape?.after(s); send(); } }
    else if (s.s.t < target - h * 0.5) {
      if (weak && performance.now() < free) { if (!queued) { queued = true; setTimeout(() => { queued = false; pump(); }, Math.max(1, free - performance.now())); } return; }
      // 偶尔慢一步：欠的时间后面补上。一直跟不上：不攒着，跳过欠的，看着像慢动作；攒着只会让画面永远差那一截，等不到新位置就一顿一顿的
      const owe = pace > h * 1000 ? h * 1.25 : 0.12; if (s.s.t < target - owe) s.s.t = target - owe;
      tape?.before(s, h); const ms = s.advance(h); tape?.after(s); send(); pace += ((weak && ms > 6 ? ms * 1.5 : ms) - pace) * 0.15; if (weak && ms > 6) free = performance.now() + ms * 0.5; if (s.marks && ms > 70 && said++ < 24) { const M = s.marks; console.log(`@慢步 ${s.s.t.toFixed(2)} ${ms.toFixed(0)}ms 动${s.s.act.length} 命令 结构 分体 同步 解算 读回 撞击 = ${M.slice(1).map((v, i) => (v - M[i]).toFixed(0)).join(' ')}`); } if (s.s.act.length > 60) { const want = s.s.act.length * (h < 0.02 ? 11 : 20) / Math.max(1, s.cost), B = s.s; B.budget += (Math.max(130, Math.min(B.maxBodies * cap, want)) - B.budget) * (want < B.budget ? 0.08 : 0.02); } // 算不过来就少出碎块、多出细料，宽裕了再慢慢放开
      if (s.s.act.length > 80) unit += (ms / s.s.act.length - unit) * 0.03; if (h < 0.02 && s.s.act.length > 80 && s.s.act.length * unit > 11 && (!team || ms > 9)) { h = 1 / 30; slow = fast = 0; } // 看个数就知道 60 步跑不动，别等慢了才降。自写的多线程，每块的估数跟着个数变，还要这一步真慢才算
      if (h < 0.02) { slow = ms > 14.5 ? slow + 1 : Math.max(0, slow - 0.5); if (slow > 8) { h = 1 / 30; slow = fast = 0; } } else { fast = ms < 8 ? fast + 1 : 0; if (fast > 45) { h = 1 / 60; fast = slow = 0; } }
      if (s.s.t < target - h * 0.5) later();
    }
  } catch (e) { port.postMessage({ k: 'error', msg: String((e as Error)?.stack ?? e) }); }
  for (const id of syncs.splice(0)) port.postMessage({ k: 'sync', id });
}
/** 预热只为了快，出错也不能挡住正事。顺便量出这台机器带一个活动块要多久，定同时在动的上限：高峰时一步控制在 11 毫秒左右 */
/** 主线程别的都载完了，只等预热 */ let hurry = false; let keep: [number, number, number, number] | null = null; const turn = () => new Promise<void>(r => setTimeout(r, 0));
async function warm(def: AssetDef) { let r = { per: 0, ms: 0 }, p: Pool | null = null; try { if (team) p = await own(team); /* 自写的一个池子只装得下一个世界，预热另开一个，跑完就关。代码是同一份，这边跑热了正式的那份也热 */ for (const g = warmRounds(p ? engine(p) as unknown as R3 : R, def); ;) { const s = g.next(); r = s.value; if (s.done) break; await turn(); /* 让一下，收话 */ if (hurry && !weak && s.value.rounds > 1) break; } if (weak) { r.per *= 3; mix.v = 65; } if (r.per) unit = r.per * 1.3; if (r.per > 0 && sim) { sim.s.budget = sim.budget0 = Math.max(160, Math.min(sim.s.maxBodies * (cap - 0.05), 11 / r.per)); if (r.per * 300 > 14) h = 1 / 30; } } catch (e) { console.warn('物理预热没跑完：' + String(e)); } p?.close(); port.postMessage({ k: 'warm', per: r.per, ms: r.ms }); }
/** 另起一局照着带子走，这期间正式那局停着 */
async function again(text: string) { let p: Pool | null = null; try { if (team) p = await own(team); const E = p ? engine(p) as unknown as R3 : R, r = replay(text, q => { const s = new Sim(E, q.maxBodies, q.seed); if (q.ruin) s.s.ruin = new RuinSim(s.s); return s; }); port.postMessage({ k: 'tape', text: JSON.stringify({ steps: r.steps, bad: r.bad, same: r.same }) }); r.sim.free(); } catch (e) { port.postMessage({ k: 'tape', text: String(e) }); } p?.close(); }
const wait: ToWorker[] = [];
function on(m: ToWorker) {
  if (!sim) { if (m.k !== 'init') wait.push(m); return; }
  if (m.k === 'buf') sim.give(m.b);
  else if (m.k === 'frame') { sim.start(m.now); sim.s.eye[0] = m.eye[0]; sim.s.eye[1] = m.eye[1]; sim.s.eye[2] = m.eye[2]; if (m.look) sim.s.look = m.look; target = m.now; rew = m.rewinding; det = m.det; try { for (const c of m.cmds) { tape?.cmd(sim, c); sim.push(c); } } catch (e) { port.postMessage({ k: 'error', msg: String((e as Error)?.stack ?? e) }); } if (det) pump(); else later(); }
  else if (m.k === 'warm') void warm(m.def); else if (m.k === 'hurry') hurry = true;
  // 排练时画面不等物理，物理一直落后：那时量出来的快慢不算数，排完放回原来的
  else if (m.k === 'drill') { if (m.on) keep = [h, unit, pace, free]; else if (keep) { [h, unit, pace, free] = keep; keep = null; slow = fast = 0; sim.s.budget = sim.budget0; } }
  else if (m.k === 'sync') { syncs.push(m.id); det = true; pump(); }
  else if (m.k === 'tape') port.postMessage({ k: 'tape', text: tape?.save() ?? '' }); else if (m.k === 'replay') void again(m.text);
}
port.onmessage = async e => {
  if (e.data.k === 'init') { const m = e.data, phys = await pick(m); sim = new Sim(R, m.maxBodies, m.seed); if (m.ruin) sim.s.ruin = new RuinSim(sim.s); if (m.log) { sim.marks = []; tape = new Tape({ maxBodies: m.maxBodies, seed: m.seed, ruin: !!m.ruin }); } port.postMessage({ k: 'ready', phys }); for (const w of wait.splice(0)) on(w); } else on(e.data);
};
