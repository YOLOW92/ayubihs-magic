// 按摆放表把可破坏资产交给破坏模块。缺文件只警告一次
import type { BuildingAsset, Ctx, V3 } from '../core/contracts';
import layoutJson from './layout.json';
import { groundY, loadHeight } from './ground';
export interface Item { a: string; p: V3; yaw: number; lights?: number; door?: number; wire?: number; phase?: number }
export interface Slot { a: string; slot: string; front: [number, number]; yaw: number; want: V3 }
export interface View { pos: V3; look: V3; fov?: number; note?: string }
export interface Layout { buildings: Slot[]; items: Item[]; guardrail: [number, number][][]; rail: { a: string; x: number; z0: number; z1: number; zc: number; train: { a: string; n: number; z: number } }; trees: [number, number, number][]; views: Record<string, View>; spawn: { p: V3; yaw: number } }
export const layout = layoutJson as unknown as Layout;
const cache = new Map<string, Promise<BuildingAsset | null>>();
/** 资产说明；没有就返回 null 并警告一次 */
export function asset(name: string): Promise<BuildingAsset | null> {
  let p = cache.get(name); if (!p) cache.set(name, p = fetch(`${import.meta.env.BASE_URL}assets/city/${name}.json`).then(async r => { if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) throw 0; return await r.json() as BuildingAsset; }).catch(() => { console.warn('街区：缺资产 ' + name + '，先跳过'); return null; }));
  return p;
}
/** 有开门的版本就用，没有就用普通的（探测失败不警告） */
async function openVariant(a: string): Promise<string> { try { const r = await fetch(`${import.meta.env.BASE_URL}assets/city/${a}_open.json`, { method: 'HEAD' }); return r.ok && /json/.test(r.headers.get('content-type') ?? '') ? a + '_open' : a; } catch { return a; } }
export interface Placed { item: Item; asset: BuildingAsset; id: number }
export async function placeAll(ctx: Ctx): Promise<{ placed: Placed[]; filled: Set<string> }> {
  await loadHeight(); const placed: Placed[] = [], filled = new Set<string>(), jobs: Promise<void>[] = [];
  // 摆放表只分车道、人行道两个高度，这里落到真实地面上（放坡口、横坡）
  for (const i of layout.items) if (i.p[1] <= 0.15) i.p[1] = groundY(i.p[0], i.p[2]);
  const spawn = (item: Item, opts?: { static?: boolean }, ref = item) => { jobs.push(asset(item.a).then(async s => { if (!s) return; const id = await ctx.destruction.spawn(item.a, item.p, item.yaw, opts); placed.push({ item: ref, asset: s, id }); })); };
  for (const b of layout.buildings) jobs.push(asset(b.a).then(async s => { if (!s) return; const d = s.size[2] / 2; filled.add(b.slot); const p: V3 = [b.front[0] - Math.sin(b.yaw) * d, 0, b.front[1] - Math.cos(b.yaw) * d], id = await ctx.destruction.spawn(b.a, p, b.yaw); placed.push({ item: { a: b.a, p, yaw: b.yaw }, asset: s, id }); }));
  for (const i of layout.items) { if (i.door) jobs.push(openVariant(i.a).then(a => { spawn({ ...i, a }, undefined, i); })); else spawn(i); }
  // 护栏：沿折线按资产长度首尾相接
  jobs.push(asset('guardrail').then(s => { if (!s) return; const alongX = s.size[0] >= s.size[2], L = Math.max(s.size[0], s.size[2]); for (const run of layout.guardrail) { let i = 0, prev = run[0]; while (i < run.length - 1) { let j = i + 1; while (j < run.length && Math.hypot(run[j][0] - prev[0], run[j][1] - prev[1]) < L) j++; if (j >= run.length) break; const dx = run[j][0] - prev[0], dz = run[j][1] - prev[1], l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l, e: [number, number] = [prev[0] + ux * L, prev[1] + uz * L]; spawn({ a: 'guardrail', p: [prev[0] + ux * L / 2, groundY(prev[0] + ux * L / 2, prev[1] + uz * L / 2), prev[1] + uz * L / 2], yaw: alongX ? Math.atan2(-uz, ux) : Math.atan2(ux, uz) }); prev = e; i = j - 1; } } }));
  const R = layout.rail;
  jobs.push(asset(R.a).then(s => {
    if (!s) return; const alongX = s.size[0] >= s.size[2], L = Math.max(s.size[0], s.size[2]), k0 = Math.ceil((R.z0 - R.zc) / L), k1 = Math.floor((R.z1 - R.zc) / L), yaw = alongX ? Math.PI / 2 : 0; filled.add('RAIL');
    for (let i = k0; i <= k1; i++) spawn({ a: R.a, p: [R.x, 0, R.zc + i * L], yaw }); // zc 让桥墩落在路两边和中心线上
    const top = (s as { railY?: number }).railY ?? s.size[1] - 1.1, off = (s as { trackX?: number }).trackX ?? 0;
    jobs.push(asset(R.train.a).then(t => { if (!t) return; const ax = t.size[0] >= t.size[2], l = Math.max(t.size[0], t.size[2]) + 0.35; for (let i = 0; i < R.train.n; i++) spawn({ a: R.train.a, p: [R.x - off, top, R.train.z + i * l], yaw: ax ? Math.PI / 2 : 0 }); }));
  }));
  await Promise.all(jobs.splice(0)); while (jobs.length) await Promise.all(jobs.splice(0));
  return { placed, filled };
}
