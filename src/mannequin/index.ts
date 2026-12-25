// 人偶总装：读包 → 摆 → 接物理 → 画。网址带 dummies=1 才会被 main.ts 动态引入。规格 docs/MANNEQUIN.md
import type { Ctx, GameEvents, System, V3 } from '../core/contracts';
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
    // 破坏模块把没有地基的整件一律当汽车报撞击，人偶摔一跤会响成汽车、冒火花。它改好之前在这里认出来改成塑料（docs/LOG.md）
    const raw = B.emit.bind(B); (B as { emit: typeof B.emit }).emit = (k, e) => { if (link && (k === 'impact' || k === 'spark' && (e as GameEvents['spark']).count === 14 /* hitClump 冒的那把，法术自己的火花不动 */)) { const q = e as GameEvents['impact'] & GameEvents['spark']; if ((k === 'spark' || q.mat === 'car') && ours(q.pos)) { if (k === 'spark') return; q.mat = 'plastic'; } } raw(k, e); };
  };
  /** 这一下撞击是不是人偶的：半米左右有正在动的人偶。人偶真被车撞上时也会算成人偶的，响声差一点，可以接受 */
  const ours = (p: V3) => { for (let i = 0; i < link!.count; i++) { const st = link!.state[i]; if (!st) continue; if (st === 1) { link!.whole(i, P); const ax = 2 * (P[3] * P[4] - P[6] * P[5]), ay = 1 - 2 * (P[3] ** 2 + P[5] ** 2), az = 2 * (P[4] * P[5] + P[6] * P[3]), t = Math.max(0, Math.min(1.8, (p[0] - P[0]) * ax + (p[1] - P[1]) * ay + (p[2] - P[2]) * az)); if ((P[0] + ax * t - p[0]) ** 2 + (P[1] + ay * t - p[1]) ** 2 + (P[2] + az * t - p[2]) ** 2 < 0.36) return true; } else for (let k = 0; k < 9; k++) if (link!.centre(i, k, P) && (P[0] - p[0]) ** 2 + (P[1] - p[1]) ** 2 + (P[2] - p[2]) ** 2 < 0.3) return true; } return false; };
  /** 冻透的壳很脆：真物理算出它磕了一下（摔地上、被碎块砸中、玩家撞上），就在磕的地方补一记裂纹伤害。现有规则里没有地基的整件要摔到每秒五米才掉件，不看脆不脆 */
  const crack = () => { const E = link!.ev; for (let i = 0, n = 0; i < link!.nEv && n < 6; i++) { const o = i * EV, d = E[o + 1]; if (E[o] !== 0 || E[o + 2] > 8 || look!.frost(d) < 0.35 || E[o + 6] < 1.1) continue; n++; ctx.destruction.damage({ shape: 'sphere', pos: [E[o + 3], E[o + 4], E[o + 5]], radius: 1.3, amount: Math.min(0.5, 0.2 + 0.06 * E[o + 6]), kind: 'crush', impulse: 0.8, upBias: 0.3 }); } };
  return {
    name: 'dummies',
    async init() {
      const [pack, place] = await Promise.all([loadPack(), loadPlace()]); if (!pack || !place && ctx.params.get('mq') !== 'line') { console.warn('人偶：包或摆放表读不到，这一局不出现'); return; }
      const n = Math.min(MAX_DUMMIES, +(ctx.params.get('mqn') ?? COUNT) || COUNT), spots: Spot[] = ctx.params.get('mq') === 'line' ? pack.file.recipes.map((r, i) => ({ r: r.id, p: [-9 + (i % 16) * 1.25, 0, -2 + Math.floor(i / 16) * 2.2], yaw: 0.6, seed: (i * 0.618) % 1, on: 'ground', zone: 'cross' })) : place!.spots.slice(0, n);
      link = await createLink(ctx, pack.file.recipes, spots); look = createLook(ctx, pack, link); push = createPush(ctx, link, look); hear();
      const f = sounds['./sound.ts']; if (f) try { sound = await (await f()).createSound?.(ctx, link) ?? null; } catch (e) { console.warn('人偶：声音没接上 ' + String(e)); }
      (window as unknown as Record<string, unknown>).__mq = { link, look, stats: () => ({ ...link!.stats(), ...look!.stats(), ms: +ms.toFixed(3) }) };
    },
    update(_, dt) { if (!link || !look) return; const t = performance.now(); link.sync(); push!(dt); if (link.nEv) crack(); look.update(ctx.time.now); sound?.update(ctx.time.now, ctx.time.rewinding); ms = ms * 0.95 + (performance.now() - t) * 0.05; },
    stats(): Record<string, number> { return link ? { ...link.stats(), ms: +ms.toFixed(3) } : { off: 1 }; },
  };
}
