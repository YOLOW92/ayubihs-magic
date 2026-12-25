// 物理线程：收命令、按游戏时间补步、把活动体的位姿传回去。算不过来就降到 30Hz，再不行就让物理时间变慢，绝不堆积
import '../core/hypot';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { type AssetDef, type FromWorker, type ToWorker } from './defs';
import { Sim } from './sim/sim';
import { mix } from './sim/state';
import { RuinSim } from './ruin/sim';
import { warmRounds } from './sim/warm';

let sim: Sim | null = null, target = 0, rew = false, det = false, h = 1 / 60, slow = 0, fast = 0, queued = false, said = 0, /** 这台机器带一个活动块大约几毫秒 */ unit = 0.012; const syncs: number[] = []; /** 弱机器：算完一步歇一会儿，把核让给画面，忙的时候物理慢一点 */ let free = 0; /** 最近一步从开始到下一步开始隔多久（毫秒，含歇的） */ let pace = 0;
/** 只有两三个核的机器：物理线程和主线程、显卡进程抢核，预热时量的数字到真画面里要翻几倍 */ const weak = (navigator.hardwareConcurrency || 8) <= 4;
/** 线程一起来就编译，不等主线程说话 */ const wasm = RAPIER.init();
const port = self as unknown as { postMessage(m: FromWorker, t?: Transferable[]): void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null };
const chan = new MessageChannel(); chan.port1.onmessage = () => { queued = false; pump(); };
const later = () => { if (!queued) { queued = true; chan.port2.postMessage(0); } };
function send() { const s = sim!.snapshot(); port.postMessage(s, [s.buf, s.ops.buffer as ArrayBuffer]); }

function pump() {
  if (!sim) return; const s = sim;
  try {
    if (rew) { s.rewindTo(target); send(); }
    else if (det) { s.s.budget = s.s.maxBodies * 0.43; let n = 0; // 步进测试要可复现：上限不随机器快慢变
      while (s.s.t < target - 1e-4 && n++ < 600) { s.advance(1 / 60); send(); } }
    else if (s.s.t < target - h * 0.5) {
      if (weak && performance.now() < free) { if (!queued) { queued = true; setTimeout(() => { queued = false; pump(); }, Math.max(1, free - performance.now())); } return; }
      // 偶尔慢一步：欠的时间后面补上。一直跟不上：不攒着，跳过欠的，看着像慢动作；攒着只会让画面永远差那一截，等不到新位置就一顿一顿的
      const owe = pace > h * 1000 ? h * 1.25 : 0.12; if (s.s.t < target - owe) s.s.t = target - owe;
      const ms = s.advance(h); send(); pace += ((weak && ms > 6 ? ms * 1.5 : ms) - pace) * 0.15; if (weak && ms > 6) free = performance.now() + ms * 0.5; if (s.marks && ms > 70 && said++ < 24) { const M = s.marks; console.log(`@慢步 ${s.s.t.toFixed(2)} ${ms.toFixed(0)}ms 动${s.s.act.length} 命令 结构 分体 同步 解算 读回 撞击 = ${M.slice(1).map((v, i) => (v - M[i]).toFixed(0)).join(' ')}`); } if (s.s.act.length > 60) { const want = s.s.act.length * (h < 0.02 ? 11 : 20) / Math.max(1, s.cost), B = s.s; B.budget += (Math.max(130, Math.min(B.maxBodies * 0.6, want)) - B.budget) * (want < B.budget ? 0.08 : 0.02); } // 算不过来就少出碎块、多出细料，宽裕了再慢慢放开
      if (s.s.act.length > 80) unit += (ms / s.s.act.length - unit) * 0.03; if (h < 0.02 && s.s.act.length > 80 && s.s.act.length * unit > 11) { h = 1 / 30; slow = fast = 0; } // 看个数就知道 60 步跑不动，别等慢了才降
      if (h < 0.02) { slow = ms > 14.5 ? slow + 1 : Math.max(0, slow - 0.5); if (slow > 8) { h = 1 / 30; slow = fast = 0; } } else { fast = ms < 8 ? fast + 1 : 0; if (fast > 45) { h = 1 / 60; fast = slow = 0; } }
      if (s.s.t < target - h * 0.5) later();
    }
  } catch (e) { port.postMessage({ k: 'error', msg: String((e as Error)?.stack ?? e) }); }
  for (const id of syncs.splice(0)) port.postMessage({ k: 'sync', id });
}
/** 预热只为了快，出错也不能挡住正事。顺便量出这台机器带一个活动块要多久，定同时在动的上限：高峰时一步控制在 11 毫秒左右 */
/** 主线程别的都载完了，只等预热 */ let hurry = false; let keep: [number, number, number, number] | null = null; const turn = () => new Promise<void>(r => setTimeout(r, 0));
async function warm(def: AssetDef) { let r = { per: 0, ms: 0 }; try { for (const g = warmRounds(RAPIER, def); ;) { const s = g.next(); r = s.value; if (s.done) break; await turn(); /* 让一下，收话 */ if (hurry && !weak && s.value.rounds > 1) break; } if (weak) { r.per *= 3; mix.v = 65; } if (r.per) unit = r.per * 1.3; if (r.per > 0 && sim) { sim.s.budget = sim.budget0 = Math.max(160, Math.min(sim.s.maxBodies * 0.55, 11 / r.per)); if (r.per * 300 > 14) h = 1 / 30; } } catch (e) { console.warn('物理预热没跑完：' + String(e)); } port.postMessage({ k: 'warm', per: r.per, ms: r.ms }); }
const wait: ToWorker[] = [];
function on(m: ToWorker) {
  if (!sim) { if (m.k !== 'init') wait.push(m); return; }
  if (m.k === 'buf') sim.give(m.b);
  else if (m.k === 'frame') { sim.start(m.now); sim.s.eye[0] = m.eye[0]; sim.s.eye[1] = m.eye[1]; sim.s.eye[2] = m.eye[2]; if (m.look) sim.s.look = m.look; target = m.now; rew = m.rewinding; det = m.det; try { for (const c of m.cmds) sim.push(c); } catch (e) { port.postMessage({ k: 'error', msg: String((e as Error)?.stack ?? e) }); } if (det) pump(); else later(); }
  else if (m.k === 'warm') void warm(m.def); else if (m.k === 'hurry') hurry = true;
  // 排练时画面不等物理，物理一直落后：那时量出来的快慢不算数，排完放回原来的
  else if (m.k === 'drill') { if (m.on) keep = [h, unit, pace, free]; else if (keep) { [h, unit, pace, free] = keep; keep = null; slow = fast = 0; sim.s.budget = sim.budget0; } }
  else if (m.k === 'sync') { syncs.push(m.id); det = true; pump(); }
}
port.onmessage = async e => {
  if (e.data.k === 'init') { const m = e.data; await wasm; sim = new Sim(RAPIER, m.maxBodies, m.seed); if (m.ruin) sim.s.ruin = new RuinSim(sim.s); if (m.log) sim.marks = []; port.postMessage({ k: 'ready' }); for (const w of wait.splice(0)) on(w); } else on(e.data);
};
