// 人偶总装：读包 → 摆 → 接物理 → 画。网址带 dummies=1 才会被 main.ts 动态引入。规格 docs/MANNEQUIN.md
import type { Ctx, System, V3 } from '../core/contracts';
import { LOD } from './batch';
import { createLink, type LinkX } from './link';
import { loadPack, loadPlace } from './load';
import { createLook, type LookX } from './look';
import { createPush } from './push';
import { MAX_DUMMIES, EV, type Link, type Sound, type Spot } from './types';

const sounds = import.meta.glob('./sound.ts') as Record<string, () => Promise<{ createSound?: (c: Ctx, l: Link) => Promise<Sound> }>>;
/** 默认摆多少个：摆放表按重要程度排，取前面这些 */
const COUNT = 70;
export function create(ctx: Ctx): System {
  let link: LinkX | null = null, look: LookX | null = null, sound: Sound | null = null, push: ((dt: number) => void) | null = null, ms = 0; const P = new Float64Array(8);
  /** 某处 r 米内的人偶挨一道伤痕，越近越重 */
  const near = (ch: 0 | 1 | 2, at: V3, r: number, most: number, /** 每远一米晚多少秒 */ late = 0, wait = 0) => { if (!link || !look || ctx.time.rewinding) return; for (let d = 0; d < link.count; d++) { if (link.state[d] === 2 ? !link.centre(d, 3, P) && !link.centre(d, 1, P) && !link.centre(d, 9, P) : (link.whole(d, P), false)) continue; const h = Math.hypot(P[0] - at[0], Math.max(0, Math.abs(P[1] + 0.9 - at[1]) - 0.9), P[2] - at[2]); if (h < r) look.scar(d, ch, ctx.time.now + wait + h * late, Math.min(1, most * (1 - h / r) ** 0.6), at, 0.9); } };
  const hear = () => {
    const B = ctx.bus; B.on('explosion', e => near(0, e.pos, Math.min(16, e.radius * 1.3), Math.min(1, 0.55 + 0.35 * e.strength))); B.on('lightning', e => near(0, e.to, 3.4, 1)); B.on('ignite', e => near(0, e.pos, e.radius + 0.8, 0.8)); B.on('collapse', e => { if (e.size[1] >= 4) near(2, e.pos, 12 + Math.max(e.size[0], e.size[2]), 0.9, 0.06, 0.8); });
    B.on('rewind', e => { if (!e.active) look?.prune(ctx.time.now); }); B.on('reset', () => { look?.reset(); sound?.reset?.(); });
    // 霜和烤焦跟着真正的伤害走：法术报的 freeze 半径比实际冻脆的范围小（冰封碎城报 9 米、冻 27 米），听事件会出现"没结霜却一碰就碎"
    const D = ctx.destruction, dmg = D.damage.bind(D); D.damage = q => { dmg(q); if (q.kind === 'frost') near(1, q.pos, q.radius, Math.min(1.2, q.amount * 0.75), 0.05); else if (q.kind === 'heat' && link) { const y = q.to ? Math.max(Math.min(q.pos[1], q.to[1]), 1) : q.pos[1]; near(0, [q.pos[0], y, q.pos[2]], q.radius * 1.15, 1); } };
  };
  /** 冻透的壳很脆：真物理算出它磕了一下（摔地上、被碎块砸中、玩家撞上），就在磕的地方补一记裂纹伤害。破坏模块自己也按脆不脆放低了门槛，但照走路的力气推倒冻透的，十个里只碎四个（phys/real.sh tip），一碰就碎还差这一下 */
  const crack = () => { const E = link!.ev; for (let i = 0, n = 0; i < link!.nEv && n < 6; i++) { const o = i * EV, d = E[o + 1]; if (E[o] !== 0 || E[o + 2] > 8 || look!.frost(d) < 0.35 || E[o + 6] < 1.1) continue; n++; ctx.destruction.damage({ shape: 'sphere', pos: [E[o + 3], E[o + 4], E[o + 5]], radius: 1.3, amount: Math.min(0.5, 0.2 + 0.06 * E[o + 6]), kind: 'crush', impulse: 0.8, upBias: 0.3 }); } };
  return {
    name: 'dummies',
    async init() {
      const [pack, place] = await Promise.all([loadPack(), loadPlace()]); if (!pack || !place && ctx.params.get('mq') !== 'line') { console.warn('人偶：包或摆放表读不到，这一局不出现'); return; }
      const n = Math.min(MAX_DUMMIES, +(ctx.params.get('mqn') ?? COUNT) || COUNT), spots: Spot[] = ctx.params.get('mq') === 'line' ? pack.file.recipes.map((r, i) => ({ r: r.id, p: [-9 + (i % 16) * 1.25, 0, -2 + Math.floor(i / 16) * 2.2], yaw: 0.6, seed: (i * 0.618) % 1, on: 'ground', zone: 'cross' })) : place!.spots.slice(0, n);
      link = await createLink(ctx, pack.file.recipes, spots); look = createLook(ctx, pack, link); push = createPush(ctx, link, look); hear();
      const f = sounds['./sound.ts']; if (f) try { sound = await (await f()).createSound?.(ctx, link) ?? null; } catch (e) { console.warn('人偶：声音没接上 ' + String(e)); }
      (window as unknown as Record<string, unknown>).__mq = { link, look, LOD, stats: () => ({ ...link!.stats(), ...look!.stats(), ms: +ms.toFixed(3) }) };
    },
    update(_, dt) { if (!link || !look) return; const t = performance.now(); link.sync(); push!(dt); if (link.nEv) crack(); look.update(ctx.time.now); sound?.update(ctx.time.now, ctx.time.rewinding); ms = ms * 0.95 + (performance.now() - t) * 0.05; },
    stats(): Record<string, number> { return link ? { ...link.stats(), ms: +ms.toFixed(3) } : { off: 1 }; },
  };
}
