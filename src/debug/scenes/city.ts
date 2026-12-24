// 整个街区。?scene=city&view=crossing 直接到某个机位；机位表在 __game.views
import type { Ctx } from '../../core/contracts';
import { layout } from '../../city';
export default async function (ctx: Ctx, game: { cam: unknown; views?: unknown }) { game.views = layout.views; const v = layout.views[ctx.params.get('view') ?? 'crossing'] ?? layout.views.crossing; game.cam = { pos: v.pos, look: v.look, fov: v.fov }; ctx.player.enabled = false; }
