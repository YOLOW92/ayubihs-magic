// 法术入口：数字键或滚轮选，左键放。每个法术一个文件，骨架见 core.ts。
import type { Ctx, SpellId, Spells, System } from '../core/contracts';
import { Core, type Make, type Spell } from './core';
const found = import.meta.glob('./*.ts', { eager: true }) as Record<string, Record<string, Make>>;
const ORDER: SpellId[] = ['blast', 'quake', 'gravity', 'lightning', 'wind', 'frost', 'firestorm', 'shatter', 'meteor'];
export function create(ctx: Ctx): System {
  const core = new Core(ctx), list = ORDER.flatMap(id => { const m = found[`./${id}.ts`]?.[id]; return m ? [m(ctx, core)] : []; });
  const ready = new Map<SpellId, number>(); let cur: Spell = list[0], t0 = -1;
  const drop = (cancel: boolean) => { if (t0 < 0) return; const t = ctx.time.real - t0; t0 = -1; cur.release?.(t, cancel); if (!cancel) ready.set(cur.id, ctx.time.real + cur.cooldown); };
  const select = (id: SpellId) => { const s = list.find(x => x.id === id); if (!s || s === cur) return; drop(true); cur = s; };
  ctx.bus.on('rewind', e => { if (e.active) drop(true); }); ctx.bus.on('reset', () => { drop(true); ready.clear(); });
  // 整栋楼开始塌：慢一口气，看清它歪过去。十几秒内只来一次，免得拆多了烦
  let slowAt = -99; ctx.bus.on('collapse', e => { const p = ctx.render.camera.position; if (e.size[1] < 9 || e.mass < 250 || ctx.time.rewinding || ctx.time.real - slowAt < 14 || Math.hypot(e.pos[0] - p.x, e.pos[2] - p.z) > 70) return; slowAt = ctx.time.real; ctx.slowmo('collapse', .38, 1.1); });
  const api: Spells = { get list() { return list; }, get current() { return cur.id; }, get holding() { return t0 >= 0; }, get charge() { return t0 >= 0 ? cur.charge?.() ?? 0 : 0; }, select,
    cooldown: id => { const s = list.find(x => x.id === id), l = (ready.get(id) ?? 0) - ctx.time.real; return s && l > 0 ? l / s.cooldown : 0; } };
  ctx.spells = api;
  return { name: 'spells',
    update(_, dt) {
      const i = ctx.input, m = i.mouse;
      if (!ctx.time.rewinding && ctx.player.enabled) {
        ORDER.forEach((id, n) => { if (i.pressed(`Digit${n + 1}`)) select(id); });
        if (m.wheel && t0 < 0) select(list[(list.indexOf(cur) + (m.wheel > 0 ? 1 : list.length - 1)) % list.length].id);
        if (m.leftPressed && t0 < 0 && !api.cooldown(cur.id)) { t0 = ctx.time.real; cur.press(); if (!cur.release) { t0 = -1; ready.set(cur.id, ctx.time.real + cur.cooldown); } }
        if (t0 >= 0) { if (m.left && !m.leftReleased) cur.hold?.(ctx.time.real - t0, dt); else drop(false); }
      }
      core.update(dt); for (const s of list) s.update?.(dt);
    },
    stats: () => ({ current: cur.id, acts: core.acts.length, active: core.acts.filter(a => a.on).length }) };
}
