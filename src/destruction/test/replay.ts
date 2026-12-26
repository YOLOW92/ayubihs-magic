// 记带重放。replay 文件：把浏览器里 __destr.tape() 存下的那盘照着走一遍，逐步比指纹。不给文件：自己录一盘再放，步长、上限乱跳，中间有倒流、有重来
// 和物理线程一样先换掉 Math.hypot：最后几位不同，放浏览器录的带子会对不上
import '../../core/hypot';
import { readFileSync } from 'node:fs';
import { toDef } from '../asset';
import { RuinSim } from '../ruin/sim';
import { Sim } from '../sim/sim';
import { mix } from '../sim/state';
import { Tape, replay, type Head } from '../tape';
import { testBuilding } from '../testAsset';
import { blast, real } from './harness';
import { fresh } from './host';
declare const process: { argv: string[]; env: Record<string, string | undefined>; exit(n: number): never };
let bad = 0; const ok = (n: string, p: boolean, i: unknown = '') => { console.log(p ? '通过' : '不过', n, JSON.stringify(i)); if (!p) bad++; };
const make = async (threads: number) => { const R = await fresh(threads) as never; return (h: Head) => { const sim = new Sim(R, h.maxBodies, h.seed); if (h.ruin) sim.s.ruin = new RuinSim(sim.s); return sim; }; };
const file = process.argv[2];
if (file) { const r = replay(readFileSync(file, 'utf8'), await make(+(process.env.THREADS ?? 4)), (sim, i) => { if (i % 300 === 0) console.log(`第 ${i} 步 ${sim.s.t.toFixed(2)} 秒 动 ${sim.s.act.length} 活 ${sim.s.nAlive} 上限 ${sim.s.budget.toFixed(0)}`); }); if (!r.same) console.log('录的那边（浏览器）和这里的 sin、exp、cbrt 最后一位就不同，走一段会岔开，只能看个大概；要逐位相同，在录的那个浏览器里 await __destr.replay(带子)'); else ok('和当时逐位相同', r.bad < 0, { 步数: r.steps }); console.log('第几步开始不同', r.bad); }
else {
  const head: Head = { maxBodies: 4200, seed: 7, ruin: true }, sim = (await make(4))(head), s = sim.s, def = toDef(real() ?? testBuilding().asset), H = def.size[2] / 2; mix.v = 0;
  /** jump：照物理线程那样乱来，不跳就是固定 60 步 */
  const session = (sim: Sim, tape: Tape | null, jump: boolean) => {
    const s = sim.s; let x = 1; const rnd = () => (x = Math.imul(x, 48271) % 2147483647, Math.abs(x) / 2147483647), push = (c: Parameters<Sim['push']>[0]) => { tape?.cmd(sim, c); sim.push(c); }, back = (t: number) => { tape?.before(sim, 0, t); sim.rewindTo(t); tape?.after(sim); sim.give(sim.snapshot().buf); };
    sim.start(3.25); push({ c: 'asset', id: 0, def }); push({ c: 'spawn', asset: 0, id: 0, base: 0, pos: [0, 0, 0], yaw: 0.2, fixed: false }); let h = 1 / 60;
    const walk = (sec: number) => { for (const end = s.t + sec; s.t < end;) { if (jump) { if (rnd() < 0.05) h = h < 0.02 ? 1 / 30 : 1 / 60; if (rnd() < 0.02) s.t += 0.03 * rnd(); s.budget = 400 + 2600 * rnd(); } s.eye = [20 * rnd(), 2, 30]; s.look = [0, 0, -1]; tape?.before(sim, h); sim.advance(h); tape?.after(sim); sim.give(sim.snapshot().buf); } };
    const hit = () => { for (let k = 0; k < 4; k++) push(blast({ pos: [-6 + 4 * k, 1.5, H], radius: 3.4, amount: 6, impulse: 9 })); for (const st of s.blds[0].storeys) for (const p of st.cols) if (s.floor[p] === 0) push(blast({ pos: [...s.rest.subarray(p * 7, p * 7 + 3)] as [number, number, number], radius: 0.5, amount: 40, impulse: 2 })); };
    walk(0.3); hit(); walk(3); push({ c: 'field', id: 1, f: { type: 'attract', pos: [0, 6, 0], radius: 12, strength: 30 } as never }); walk(0.7); push({ c: 'field', id: 1, f: null }); const t = s.t; for (let k = 1; k < 20; k++) back(t - k * 0.06); walk(2); push({ c: 'reset' }); walk(0.3); hit(); walk(2.5); return s.act.length;
  };
  const tape = new Tape(head), act = session(sim, tape, true), text = tape.save(), r = replay(text, await make(1)); ok('四线程录、单线程放，逐位相同', r.bad < 0 && r.steps > 300, { 步数: r.steps, 第几步开始不同: r.bad, 收尾时在动: act, 兆: +(text.length / 1e6).toFixed(2) });
  const again = replay(text, await make(1)); ok('再放一遍还相同', again.bad < 0, again.bad); mix.v = 0; const plain = session((await make(1))(head), null, false); ok('不照着上限和步长走就不是同一局', plain !== act, { 照着: act, 固定: plain });
  let threw = false; const short = new Tape(head, 50); mix.v = 0; session((await make(1))(head), short, true); try { replay(short.save(), await make(1)); } catch { threw = true; } ok('带子写满盖掉开头，重放时说清楚', threw);
}
console.log(bad ? `有 ${bad} 项不过` : '全部通过'); process.exit(bad ? 1 : 0);
