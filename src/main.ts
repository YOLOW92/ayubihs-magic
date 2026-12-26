import './core/net';
import './core/hypot';
import type { Ctx, System, Render, Destruction, Fx, Lights, Player, Audio3, Quality, V3 } from './core/contracts';
import { createBus, mulberry } from './core/bus';
import { createInput } from './core/input';
import { on, params } from './core/flags';
import { create as createRender } from './render';
import { create as createDestruction, rehearse, spark } from './destruction';
import { heads } from './load/heads';
import { create as createLights } from './render/lights';
import { create as createFx } from './fx';
import { rehearseSpells } from './render/rehearse';
import { create as createPlayer } from './character';
import { create as createSpells } from './spells';
import { create as createCity, layout } from './city';
import { create as createAudio } from './audio';
import { create as createUi } from './ui';
import { createBoot } from './ui/boot';
import { saved } from './ui/settings';
import { pool as loaders } from './load/pool';
import { createKick } from './ui/kick';
import { createClear } from './ui/clear';

const app = document.getElementById('app')!;
// 测试（?test=1）不出加载画面、不用点击、不锁鼠标、不排练塌楼；&intro=1 走真人那套，&warm=1 只加排练
const test = params.has('test'), human = !test || params.has('intro'), boot = createBoot();
// 网页版第一次来要装补头的 sw.js 再刷新一次（见 index.html），在那之前什么都别下。其余时候这里是空的
await (window as unknown as { __iso?: Promise<void> }).__iso;
// 检查显卡要停下来等半秒，先把线程都叫起来干活
if (!params.has('scene')) spark(), loaders(), void heads();
if (!await boot.check()) await new Promise(() => {});
const want = params.get('q') ?? (test || saved.q === 'auto' ? 'high' : saved.q), ultra = want === 'ultra', level = (ultra ? 'high' : want) as Quality['level'];
const quality: Quality = { level, ultra, auto: !params.has('q') && !test && saved.q === 'auto', scale: 1, shadows: level === 'low' ? 1024 : ultra ? 4096 : 2048, fxScale: level === 'high' ? 0.5 : 0.35, maxBodies: level === 'low' ? 500 : level === 'medium' ? 900 : 1400, reflections: level !== 'low', ao: level !== 'low' };
const input = createInput(app), slow = new Map<string, { scale: number; until: number }>();
const ctx = { time: { now: 0, dt: 0, real: 0, realDt: 0, scale: 1, rewinding: false, frame: 0 }, bus: createBus(), quality, tuning: {}, rand: mulberry(+(params.get('seed') ?? 7)), input, params,
  slowmo(n: string, scale: number, s: number) { slow.set(n, { scale, until: ctx.time.real + s }); } } as unknown as Ctx;

ctx.render = createRender(ctx) as Render; ctx.lights = createLights(ctx) as Lights; ctx.destruction = createDestruction(ctx) as Destruction;
ctx.fx = createFx(ctx) as Fx; ctx.audio = createAudio(ctx) as Audio3; ctx.player = createPlayer(ctx) as Player;
/** 出生点：斜对着街角那栋能拆塌的杂居楼，准星正好落在它二楼外墙上。按摆放表里那栋楼的正面推出来，街区挪楼它跟着走 */
const START = ((): { pos: V3; yaw: number; pitch: number } => {
  const b = layout.buildings.find(b => b.a === 'zakkyo_a') ?? layout.buildings.find(b => b.a.startsWith('zakkyo')); if (!b) return { pos: [0, 0, 0], yaw: 0, pitch: 0.05 };
  const nx = Math.sin(b.yaw), nz = Math.cos(b.yaw), d = 23, side = 4.5, x = b.front[0] + nx * d + nz * side, z = b.front[1] + nz * d - nx * side; return { pos: [x, 0, z], yaw: Math.atan2(x - b.front[0], z - b.front[1]), pitch: 0.15 };
})();
/** 让浏览器喘口气，把加载画面的动画交给合成线程 */
const breath = () => new Promise<void>(r => requestAnimationFrame(() => setTimeout(r, 0)));
// 顺序即 update 顺序；render 最后
const ui = createUi(ctx), systems: System[] = [ctx.player, createSpells(ctx), ctx.destruction, createCity(ctx), ctx.fx, ctx.lights, ctx.audio, ui, ctx.render];
// 几大件缺省都开，网址写 dummies=0、station=0、fx2=0、ruin=0、music=0 关掉（见 core/flags.ts）。fx2 在 fx/index.ts 里接，ruin 在 destruction 里接，music 在 audio 里接
if (on('dummies')) systems.splice(4, 0, (await import('./mannequin')).create(ctx));
if (on('station')) systems.splice(4, 0, (await import('./station')).create(ctx)); // 街区里的让位也看这个参数
const cost: Record<string, number> = {}; const kick = createKick(ctx), clear = createClear(ctx); let blind = false, stepMode = false, last = 0, rewindFor = 0, dead = false, redraw = false;

function frame(realDt: number) {
  const t = ctx.time, m = input.mouse, k = ctx.tuning['镜头.灵敏度']?.value ?? 1; m.dx *= k; m.dy *= k; t.realDt = realDt; t.real += realDt; t.frame++;
  let target = ctx.tuning['时间.流速']?.value ?? 1; for (const [k, s] of slow) { if (s.until < t.real) slow.delete(k); else target = Math.min(target, s.scale); }
  t.scale += (target - t.scale) * (1 - Math.exp(-realDt * 14));
  // 起步要有得倒；一旦倒起来，只看 R 松没松。倒到头就停在那一刻，不然每一两帧在倒和走之间翻一次
  const want = input.down('KeyR') && (t.rewinding || ctx.destruction.rewindDepth > 0.02);
  if (want !== t.rewinding) { t.rewinding = want; rewindFor = 0; ctx.bus.emit('rewind', { active: want }); }
  if (want) { rewindFor += realDt; const back = Math.min(realDt * Math.min(1 + rewindFor * 1.2, 5), ctx.destruction.rewindDepth); t.dt = back > 1e-5 ? -back : 0; } else t.dt = realDt * t.scale;
  t.now += t.dt;
  if (input.pressed('Backspace')) { ctx.destruction.reset(); ctx.bus.emit('reset', {}); ctx.player.pose('idle'); clear.home(); } clear.update();
  for (const s of systems) { const a = performance.now(); s.update?.(ctx, t.dt); cost[s.name] = (cost[s.name] ?? 0) * 0.9 + (performance.now() - a) * 0.1; }
  kick.before();
  for (const s of systems) { const a = performance.now(); s.late?.(ctx, t.dt); cost[s.name + '.late'] = (cost[s.name + '.late'] ?? 0) * 0.9 + (performance.now() - a) * 0.1; }
  const a = performance.now(); if (!blind) ctx.render.render(); cost.draw = (cost.draw ?? 0) * 0.9 + (performance.now() - a) * 0.1; kick.after();
  input.endFrame();
}
function loop(ms: number) { requestAnimationFrame(loop); const dt = Math.min((ms - last) / 1000, 0.1); last = ms; if (stepMode || dead || dt <= 0) return; if (!ui.paused) frame(dt); else if (redraw) { redraw = false; frame(0); } }

const game = {
  ready: false, ctx, kick: kick.out,
  /** 测试用：停住实时循环，按固定步长推进，画面可复现 */
  stepMode(on: boolean) { stepMode = on; }, async step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) { frame(dt); await ctx.destruction.sync?.(); } },
  stats() { const o: Record<string, unknown> = { ms: Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, +v.toFixed(2)])), now: +ctx.time.now.toFixed(2) }; for (const s of systems) if (s.stats) o[s.name] = s.stats(); const i = ctx.render.renderer.info; o.gl = { calls: i.render.calls, tris: i.render.triangles, geo: i.memory.geometries, tex: i.memory.textures }; return o; },
  key(code: string, down: boolean) { input.inject({ key: code, down }); }, mouse(b: 'left' | 'right', down: boolean) { input.inject({ mouse: b, down }); },
  /** 固定机位，测试和截图用；传 null 交还给角色 */
  cam: null as null | { pos: [number, number, number]; look: [number, number, number]; fov?: number },
};
(window as unknown as { __game: typeof game }).__game = game;
console.info('%cAyubihs Magic%c  by YOLOW92  https://github.com/YOLOW92/ayubihs-magic','font-size:20px;font-weight:300','font-size:12px');

/** 排练塌多少帧（一帧三十分之一秒）。核多的机器后台编译跟得上，八十帧就够热了；核少的照旧 */ const ROLL = (navigator.hardwareConcurrency || 4) >= 8 ? 80 : 100;
let odd = false; const strong = (navigator.hardwareConcurrency || 4) >= 8;
/** 排练用的步进。核多：画面和物理各跑各的，谁也不等谁，物理跟不上就跳着走（排练只为跑热，不要求对得上）。核少：画这一帧的时候物理算下一帧，只等上一帧的结果 */
const turn = () => new Promise<void>(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
let held: Promise<void> = Promise.resolve(); async function roll(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) { /* 核多的机器隔一帧真画一次：排练的快慢卡在显卡进程上，脚本照样每帧都跑 */ blind = strong && !params.has('x_blind') && (odd = !odd); frame(dt); blind = false; drill?.next(); if (strong) { await turn(); continue; } const p = ctx.destruction.sync?.() ?? Promise.resolve(); await held; held = p; } } let drill: Iterator<void> | undefined;
const scenes = import.meta.glob('./debug/scenes/*.ts'), name = params.get('scene'), sc = name && scenes[`./debug/scenes/${name}.ts`];
export type Game = typeof game;

// 暂停时画面停在最后一帧；窗口尺寸变了要补画一帧，不然是黑的
addEventListener('resize', () => { redraw = true; });
ctx.render.renderer.domElement.addEventListener('webglcontextlost', () => { dead = true; if (document.pointerLockElement) document.exitPointerLock(); boot.fail('显卡重置了画面', '多半是显卡驱动重启、电脑刚睡醒，或者显存不够了。重新载入就好，这一局从头来。'); });

try {
  // 谁也不等谁的一起开始：材质烘焙、角色、声音清单和街区叠着做，下载和解包都在载入线程里。特效要等街区进了场景、环境图就位再编译着色器
  const R = ctx.render as Render & { baked?: Promise<unknown> }, go = (s: System) => Promise.resolve(s.init?.(ctx)), side: Promise<unknown>[] = [], late = new Set<System>([ctx.fx, R]), own = new Set<System>([ctx.destruction]);
  boot.stage('player'); R.baked = go(R); R.baked.catch(() => 0); for (const s of systems) if (own.has(s)) { boot.stage(s.name); await go(s); }
  /** 要等街区摆好才能进场的（桥、站房让位、地面高低），按原来的先后 */ const after = ['station', 'dummies'];
  for (const s of systems) if (!late.has(s) && !own.has(s) && s.name !== 'city' && !after.includes(s.name)) side.push(go(s)); for (const p of side) p.catch(() => 0);
  for (const s of systems) if (s.name === 'city' || after.includes(s.name)) { boot.stage(s.name); await go(s); } boot.stage('fx');
  // 等贴图、等着色器、等几何的时候主线程闲着，拿来把角色的动作空跑热；没跑完的留到排练里接着跑
  const roll1 = !sc && (human || params.has('warm')) && !params.has('cold'), P = ctx.player as Player & { later?: boolean; drill?(): Iterator<void>; warp?(p: V3, yaw: number, pitch: number): void };
  const busy = async (p: Promise<unknown> | undefined) => { let on = true; p?.then(() => { on = false; }, () => { on = false; }); while (p && on && drill) { if (drill.next().done) drill = undefined; await new Promise(r => setTimeout(r, 0)); } await p; };
  const fxP = go(ctx.fx); fxP.catch(() => 0); await Promise.all(side); if (roll1 && P.drill) { P.later = true; P.warp?.(START.pos, START.yaw, START.pitch); drill = P.drill(); } await busy(fxP); await busy(R.baked); boot.stage('ui'); await busy(ctx.destruction.filled?.()); performance.mark('细 几何齐');
  // 调试场景：src/debug/scenes/<名字>.ts，默认导出 async (ctx, game) => void，在各系统 init 之后执行
  if (name && name !== 'game' && !sc) console.error('没有这个调试场景：' + name);
  if (sc) await ((await sc()) as { default: (c: Ctx, g: typeof game) => Promise<void> }).default(ctx, game);
  else clear.survey(), (ctx.player as Player & { warp?(p: V3, yaw: number, pitch: number): void }).warp?.(START.pos, START.yaw, START.pitch);
  const auto = quality.auto; quality.auto = false;
  boot.stage('first'); if (human && !sc) { await breath(); for (let i = 0; i < 4; i++) { frame(1 / 60); await breath(); } } else frame(1 / 60);
  // 在加载画面后面真塌一次楼、九个法术各放一遍再复原，第一次塌楼、第一次出手就不会一顿一顿的
  if (roll1) { boot.stage('rehearse'); await ctx.destruction.hot?.(); performance.mark('细 物理热'); if (strong) ctx.destruction.drill?.(true); await rehearse(ctx, roll, +(params.get('roll') ?? ROLL)); await rehearseSpells(ctx, roll); await held; while (drill && !drill.next().done); drill = undefined; if (strong) { ctx.destruction.drill?.(false); await ctx.destruction.sync?.(); } } else await ctx.destruction.hot?.();
  loaders().close();
  // 加载和排练时的帧时间不算数，进了游戏再让自动画质看表，不然一开局就被降到低档
  setTimeout(() => { quality.auto = auto && saved.q === 'auto'; }, 1500);
  boot.ready(); if (test) console.log('@载入 ' + JSON.stringify(boot.times));
  game.ready = true; last = performance.now(); requestAnimationFrame(loop);
  if (human && !sc) ui.prep(), await boot.click(() => { ctx.audio.unlock(); ui.begin(true); }); else ui.begin(false);
  await breath(); await breath(); boot.gone(); // 建声音引擎、锁鼠标的那一顿过去了再淡出
} catch (e) { dead = true; console.error(e); boot.fail('没能载入', '有文件没读到或者出错了：' + String((e as Error)?.message ?? e).slice(0, 160)); }
