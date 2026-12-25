// 法术入口：数字键或滚轮选，左键放。每个法术一个文件，骨架见 core.ts。
import type { Ctx, SpellId, Spells, System } from '../core/contracts';
import { Core, type Make, type Spell } from './core';
const found = import.meta.glob('./*.ts', { eager: true }) as Record<string, Record<string, Make>>;
const ORDER: SpellId[] = ['blast', 'quake', 'gravity', 'lightning', 'wind', 'frost', 'firestorm', 'shatter', 'meteor'];
export function create(ctx: Ctx): System {
  const core = new Core(ctx), list = ORDER.flatMap(id => { const m = found[`./${id}.ts`]?.[id]; return m ? [m(ctx, core)] : []; });
  const ready = new Map<SpellId, number>(); let cur: Spell = list[0], t0 = -1, dry = -9, wasBack = false;
  /** 冷却里按下的那一下。late：离好只差 BUF 秒以内，松了手也照放；否则要一直按着，好了自动开始蓄力 */
  let want: { late: boolean } | null = null; const BUF = .25, left = (s: Spell) => Math.max(0, (ready.get(s.id) ?? 0) - ctx.time.real);
  const begin = () => { want = null; t0 = ctx.time.real; cur.press(); if (!cur.release) { t0 = -1; ready.set(cur.id, ctx.time.real + cur.cooldown); } };
  const drop = (cancel: boolean) => { if (cancel) want = null; if (t0 < 0) return; const t = ctx.time.real - t0; t0 = -1; cur.release?.(t, cancel); if (!cancel) ready.set(cur.id, ctx.time.real + cur.cooldown); };
  const select = (id: SpellId) => { const s = list.find(x => x.id === id); if (!s || s === cur) return; drop(true); /* 换了就能马上放：各算各的冷却，上一个的收招动作会被新的起手盖掉 */ cur = s; };
  ctx.bus.on('rewind', e => { if (e.active) drop(true); }); ctx.bus.on('reset', () => { drop(true); ready.clear(); slowAt = -99; });
  // 整栋楼开始塌：慢一口气，看清它歪过去。十几秒内只来一次，免得拆多了烦
  let slowAt = -99; ctx.bus.on('collapse', e => { const p = ctx.render.camera.position; if (e.size[1] < 9 || e.mass < 250 || ctx.time.rewinding || ctx.time.real - slowAt < 14 || Math.hypot(e.pos[0] - p.x, e.pos[2] - p.z) > 70) return; slowAt = ctx.time.real; ctx.slowmo('collapse', .38, 1.1); });
  const api: Spells = { get list() { return list; }, get current() { return cur.id; }, get holding() { return t0 >= 0; }, get charge() { return t0 >= 0 ? cur.charge?.() ?? 0 : 0; }, select,
    cooldown: id => { const s = list.find(x => x.id === id), l = s ? left(s) : 0; return s && l > 0 ? l / s.cooldown : 0; }, cancel: () => drop(true), get dry() { return dry; },
    warm() { core.play({ id: 'blast', dur: 5, cues: list.flatMap(s => s.warm?.() ?? []).sort((a, b) => a[0] - b[0]) }); } };
  ctx.spells = api;
  return { name: 'spells',
    update(_, dt) {
      const i = ctx.input, m = i.mouse;
      if (m.cancelled) drop(true);
      const back = ctx.time.rewinding, let_go = wasBack && !back; wasBack = back;
      if (ctx.player.enabled) { // 选法术倒流中也管用
        ORDER.forEach((id, n) => { if (i.pressed(`Digit${n + 1}`)) select(id); });
        if (m.wheel && t0 < 0) select(list[(list.indexOf(cur) + (m.wheel > 0 ? 1 : list.length - 1)) % list.length].id);
      }
      if (!back && ctx.player.enabled) {
        if ((m.leftPressed || (let_go && m.left && !m.leftReleased)) && t0 < 0) { const l = left(cur); if (l <= 0) begin(); else { want = { late: l <= BUF }; if (!want.late) dry = ctx.time.real; } } // 松开 R 时左键还按着，就当刚按下
        else if (want && t0 < 0) { if (!m.left && !want.late) want = null; else if (left(cur) <= 0) begin(); }
        if (t0 >= 0) { if (m.left && !m.leftReleased) cur.hold?.(ctx.time.real - t0, dt); else drop(false); }
      }
      core.update(dt); for (const s of list) s.update?.(dt);
    },
    late: () => core.late(),
    stats: () => ({ current: cur.id, acts: core.acts.length, active: core.acts.filter(a => a.on).length }) };
}
