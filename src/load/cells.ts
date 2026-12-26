// 一栋楼哪些件并成一整层画。画面（view.ts）和打包（bake.ts）都从这里拿，两边对不上时包就作废、退回读 GLB
import type { BuildingAsset } from '../core/contracts';
import { K, type AssetDef } from '../destruction/defs';
import { obbExt } from '../destruction/sim/math';
export interface Cells { names: string[]; /** 每种原型是不是玻璃 */ glass: boolean[]; /** 楼层*4 + 屋里 2 + 玻璃 1 → 这一层的件号。只有一件的也在里面，画的时候跳过 */ floors: Map<number, number[]> }
export function cellsOf(json: BuildingAsset, def: AssetDef): Cells {
  const names = Object.keys(json.protos), glass = names.map(n => json.protos[n].mat === 'glass' || json.protos[n].kind === 'glass'), top = Math.max(...json.pieces.map(p => (p.floor >= 100 ? 0 : p.floor))), E = new Float64Array(3), big = json.pieces.length > 200, sx = json.size[0] / 2 - 0.3, sz = json.size[2] / 2 - 0.3, floors = new Map<number, number[]>();
  /** 屋里的件：窗是不透明的假室内，外皮完好时根本看不见。大楼资产自己标了（楼层加 100），杂居楼按离外墙多远算；一层店面看得进去，屋顶露天，都不算 */
  const inside = (i: number) => { const p = json.pieces[i]; if (p.floor >= 100) return true; const k = def.pieces[i * 9], h = def.protos[k].half, o = i * 9 + 1; if (!big || glass[k] || p.floor < 1 || p.floor >= top || def.protos[k].kind === K.slab || def.protos[k].kind === K.stair || def.protos[k].kind === K.core /* 剪力墙要一直画：从井筒的破口往上看，每层都得有墙 */) return false; obbExt(E, def.pieces as unknown as Float64Array, o + 3, h[0], h[1], h[2]); return Math.abs(def.pieces[o]) + E[0] < sx && Math.abs(def.pieces[o + 2]) + E[2] < sz; };
  for (let i = 0; i < json.pieces.length; i++) { const f = json.pieces[i].floor * 4 + (inside(i) ? 2 : 0) + (glass[def.pieces[i * 9]] ? 1 : 0); if (!floors.has(f)) floors.set(f, []); floors.get(f)!.push(i); } return { names, glass, floors };
}
