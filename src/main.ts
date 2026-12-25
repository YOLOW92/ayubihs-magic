import './core/hypot';
import type { Ctx, System, Render, Destruction, Fx, Lights, Player, Audio3, Quality, V3 } from './core/contracts';
import { createBus, mulberry } from './core/bus';
import { createInput } from './core/input';
import { on, params } from './core/flags';
import { create as createRender } from './render';
import { create as createDestruction, rehearse } from './destruction';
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
import { createKick } from './ui/kick';
import { createClear } from './ui/clear';

const app = document.getElementById('app')!;
// 测试（?test=1）不出加载画面、不用点击、不锁鼠标、不排练塌楼；&intro=1 走真人那套，&warm=1 只加排练
const test = params.has('test'), human = !test || params.has('intro'), boot = createBoot();
if (!await boot.check()) await new Promise(() => {});
const level = (params.get('q') ?? (test || saved.q === 'auto' ? 'high' : saved.q)) as Quality['level'];
const quality: Quality = { level, auto: !params.has('q') && !test && saved.q === 'auto', scale: 1, shadows: level === 'low' ? 1024 : 2048, fxScale: level === 'high' ? 0.5 : 0.35, maxBodies: level === 'low' ? 500 : level === 'medium' ? 900 : 1400, reflections: level !== 'low', ao: level !== 'low' };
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
// 几大件缺省都开，网址写 dummies=0、station=0、fx2=0、ruin=0、music=0 关掉（见 core/flags.ts）。fx2 在 fx/index.ts 里接，ruin 在 destruction 里接
if (on('dummies')) systems.splice(4, 0, (await import('./mannequin')).create(ctx));
if (on('station')) systems.splice(4, 0, (await import('./station')).create(ctx)); // 街区里的让位也看这个参数
// 配乐：src/music/index.ts 有了就自动接上，导出 create(ctx): System。接在声音后面，没有就跳过
const music = import.meta.glob<{ create(c: Ctx): System }>('./music/index.ts')['./music/index.ts']; if (music && on('music')) systems.splice(systems.indexOf(ctx.audio) + 1, 0, (await music()).create(ctx));
const cost: Record<string, number> = {}; const kick = createKick(ctx), clear = createClear(ctx); let stepMode = false, last = 0, rewindFor = 0, dead = false, redraw = false;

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
  const a = performance.now(); ctx.render.render(); cost.draw = (cost.draw ?? 0) * 0.9 + (performance.now() - a) * 0.1; kick.after();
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

const scenes = import.meta.glob('./debug/scenes/*.ts'), name = params.get('scene'), sc = name && scenes[`./debug/scenes/${name}.ts`];
export type Game = typeof game;

// 暂停时画面停在最后一帧；窗口尺寸变了要补画一帧，不然是黑的
addEventListener('resize', () => { redraw = true; });
ctx.render.renderer.domElement.addEventListener('webglcontextlost', () => { dead = true; if (document.pointerLockElement) document.exitPointerLock(); boot.fail('显卡重置了画面', '多半是显卡驱动重启、电脑刚睡醒，或者显存不够了。重新载入就好，这一局从头来。'); });

try {
  // 材质烘焙和特效着色器的后台编译互不相干，叠着做。两核机器上平均快三秒左右，和每次的波动差不多大
  let baking: unknown; for (const s of systems) { if (s === ctx.fx) { boot.stage('render'); baking = ctx.render.init?.(ctx); } if (s === ctx.render) continue; boot.stage(s.name); await s.init?.(ctx); } await baking;
  // 调试场景：src/debug/scenes/<名字>.ts，默认导出 async (ctx, game) => void，在各系统 init 之后执行
  if (name && name !== 'game' && !sc) console.error('没有这个调试场景：' + name);
  if (sc) await ((await sc()) as { default: (c: Ctx, g: typeof game) => Promise<void> }).default(ctx, game);
  else clear.survey(), (ctx.player as Player & { warp?(p: V3, yaw: number, pitch: number): void }).warp?.(START.pos, START.yaw, START.pitch);
  const auto = quality.auto; quality.auto = false;
  boot.stage('first'); if (human && !sc) { await breath(); for (let i = 0; i < 4; i++) { frame(1 / 60); await breath(); } } else frame(1 / 60);
  // 在加载画面后面真塌一次楼、九个法术各放一遍再复原，第一次塌楼、第一次出手就不会一顿一顿的
  if (!sc && (human || params.has('warm')) && !params.has('cold')) { boot.stage('rehearse'); await rehearse(ctx, game.step); await rehearseSpells(ctx, game.step); }
  // 加载和排练时的帧时间不算数，进了游戏再让自动画质看表，不然一开局就被降到低档
  setTimeout(() => { quality.auto = auto && saved.q === 'auto'; }, 1500);
  boot.ready(); if (test) console.log('@载入 ' + JSON.stringify(boot.times));
  game.ready = true; last = performance.now(); requestAnimationFrame(loop);
  if (human && !sc) ui.prep(), await boot.click(() => { ctx.audio.unlock(); ui.begin(true); }); else ui.begin(false);
  await breath(); await breath(); boot.gone(); // 建声音引擎、锁鼠标的那一顿过去了再淡出
} catch (e) { dead = true; console.error(e); boot.fail('没能载入', '有文件没读到或者出错了：' + String((e as Error)?.message ?? e).slice(0, 160)); }
