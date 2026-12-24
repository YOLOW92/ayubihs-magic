// 不带游戏的界面试衣间：假数据驱动真界面，没有显卡的机器上也能截图。用法见 shoot.sh
import type { Ctx, SpellId } from '../../core/contracts';
import { createBus } from '../../core/bus';
import { createInput } from '../../core/input';
import { create } from '..';
import { createBoot } from '../boot';
const NAMES: [SpellId, string][] = [['blast', '爆炎'], ['quake', '地裂'], ['gravity', '引力'], ['lightning', '落雷'], ['wind', '狂风'], ['frost', '寒潮'], ['firestorm', '火龙卷'], ['shatter', '冰封碎城'], ['meteor', '陨石']];
const input = createInput(document.getElementById('app')!), knob = (value: number, min: number, max: number, label: string) => ({ value, min, max, label });
const fake = { cur: 'blast' as SpellId, hold: false, charge: 0, cd: {} as Record<string, number>, energy: 1, depth: 12.4 };
const ctx = { time: { now: 0, dt: 0, real: 0, realDt: 0, scale: 1, rewinding: false, frame: 0 }, bus: createBus(), input, quality: { level: 'high', auto: true, scale: .9, fxScale: .5, reflections: true, ao: true },
  tuning: { '画面.grey': knob(.1, .04, .3, '整体亮度'), '画面.fog': knob(.0024, 0, .02, '雾的浓度'), '画面.wet': knob(1, 0, 1, '路面湿度'), vol_master: knob(.9, 0, 1, '总音量'), vol_amb: knob(1, 0, 2, '环境音量'), 爆炸力度: knob(1, .3, 3, '爆炸力度'), 寒潮范围: knob(9, 4, 16, '寒潮范围（米）'), 停电秒数: knob(9, 0, 30, '停电秒数') },
  player: { gait: { get energy() { return fake.energy; }, hover: false } }, destruction: { get rewindDepth() { return fake.depth; } }, audio: {},
  spells: { list: NAMES.map(([id, name]) => ({ id, name })), get current() { return fake.cur; }, get holding() { return fake.hold; }, get charge() { return fake.charge; }, select(id: SpellId) { fake.cur = id; }, cooldown: (id: string) => fake.cd[id] ?? 0 } } as unknown as Ctx;
const boot = createBoot(), ui = create(ctx); void ui.init?.(ctx);
const tick = (n = 1) => { for (let i = 0; i < n; i++) { ctx.time.realDt = 1 / 60; ctx.time.real += 1 / 60; ui.update?.(ctx, 1 / 60); input.endFrame(); } };
Object.assign(window, { lab: { fake, ctx, ui, boot, tick } });
