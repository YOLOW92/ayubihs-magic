// 按摆放表把可破坏资产交给破坏模块。缺文件只警告一次
import type { BuildingAsset, Ctx, V3 } from '../core/contracts';
import layoutJson from './layout.json';
import { groundY, loadHeight } from './ground';
import { heads } from '../load/heads';
export interface Item { a: string; p: V3; yaw: number; lights?: number; door?: number; wire?: number; phase?: number }
export interface Slot { a: string; slot: string; front: [number, number]; yaw: number; want: V3 }
export interface View { pos: V3; look: V3; fov?: number; note?: string }
export interface Layout { buildings: Slot[]; items: Item[]; guardrail: [number, number][][]; rail: { a: string; x: number; z0: number; z1: number; zc: number; train: { a: string; n: number; z: number } }; trees: [number, number, number][]; views: Record<string, View>; spawn: { p: V3; yaw: number } }
export const layout = layoutJson as unknown as Layout;
const cache = new Map<string, Promise<BuildingAsset | null>>();
/** 资产说明；没有就返回 null 并警告一次 */
export function asset(name: string): Promise<BuildingAsset | null> {
  let p = cache.get(name); if (!p) cache.set(name, p = heads().then(h => h?.assets[name]?.json ?? fetch(`${import.meta.env.BASE_URL}assets/city/${name}.json`).then(async r => { if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) throw 0; return await r.json() as BuildingAsset; })).catch(() => { console.warn('街区：缺资产 ' + name + '，先跳过'); return null; }));
  return p;
}
/** 有开门的版本就用，没有就用普通的（探测失败不警告） */
async function openVariant(a: string): Promise<string> { const h = await heads(); if (h) return h.assets[a + '_open'] ? a + '_open' : a; try { const r = await fetch(`${import.meta.env.BASE_URL}assets/city/${a}_open.json`, { method: 'HEAD' }); return r.ok && /json/.test(r.headers.get('content-type') ?? '') ? a + '_open' : a; } catch { return a; } }
/** 灯箱、布旗各有几家店的面：按摆放次序挑，二十五米内尽量不重样 */
const FACES: Record<string, string[]> = { stand_sign: ['', '_b', '_c', '_d', '_e'], nobori: ['', '_b', '_c', '_d', '_e', '_f'], bicycle: ['', '_b', '_c', ''] };
export function faces(items: Item[]): Map<Item, string> {
  const out = new Map<Item, string>(); for (const [a, F] of Object.entries(FACES)) { const L = items.filter(i => i.a === a); if (a === 'bicycle') { L.forEach((q, n) => { const h = Math.abs(Math.sin(n * 91.7 + 1.3) * 4375.5) % 1; out.set(q, a + F[Math.floor(h * F.length)]); }); continue; } /* 自行车随便停，颜色不排队 */ L.forEach((q, n) => { let best = 0, bs = 1e9; F.forEach((_, k) => { let s = ((n * 7 + k * 3) % F.length) * 0.02; for (let j = 0; j < n; j++) if (out.get(L[j]) === a + F[k]) s += Math.exp(-Math.hypot(L[j].p[0] - q.p[0], L[j].p[2] - q.p[2]) / 12); if (s < bs) { bs = s; best = k; } }); out.set(q, a + F[best]); }); } return out;
}
/** 一堆垃圾拆成一袋一个物体，风吹、爆炸时才会各滚各的 */ const PILE: Record<string, string> = { bag_a: 'trash_a', bag_b: 'trash_b', bag_c: 'trash_c', cardboard: 'trash_box' };
export interface Placed { item: Item; asset: BuildingAsset; id: number }
export async function placeAll(ctx: Ctx): Promise<{ placed: Placed[]; filled: Set<string> }> {
  await loadHeight(); const placed: Placed[] = [], filled = new Set<string>(), jobs: Promise<void>[] = [];
  // 摆放表只分车道、人行道两个高度，这里落到真实地面上（放坡口、横坡）
  for (const i of layout.items) if (i.p[1] <= 0.15) i.p[1] = groundY(i.p[0], i.p[2]);
  const spawn = (item: Item, opts?: { static?: boolean }, ref = item) => { jobs.push(asset(item.a).then(async s => { if (!s) return; const id = await ctx.destruction.spawn(item.a, item.p, item.yaw, opts); placed.push({ item: ref, asset: s, id }); })); };
  for (const b of layout.buildings) jobs.push(asset(b.a).then(async s => { if (!s) return; const d = s.size[2] / 2; filled.add(b.slot); const p: V3 = [b.front[0] - Math.sin(b.yaw) * d, 0, b.front[1] - Math.cos(b.yaw) * d], id = await ctx.destruction.spawn(b.a, p, b.yaw); placed.push({ item: { a: b.a, p, yaw: b.yaw }, asset: s, id }); }));
  const face = faces(layout.items); for (const i of layout.items) { const f = face.get(i); if (i.a === 'trash') { jobs.push(asset('trash').then(s => { if (s) for (const q of s.pieces) { const n = PILE[q.p], c = Math.cos(i.yaw), z = Math.sin(i.yaw), x = i.p[0] + q.t[0] * c + q.t[2] * z, w = i.p[2] - q.t[0] * z + q.t[2] * c; spawn({ ...i, a: n, p: [x, groundY(x, w) + q.t[1] - s.protos[q.p].half[1], w], yaw: i.yaw + 2 * Math.atan2(q.q?.[1] ?? 0, q.q?.[3] ?? 1) }, undefined, i); } })); } else if (f) spawn({ ...i, a: f }, undefined, i); else if (i.door) jobs.push(openVariant(i.a).then(a => { spawn({ ...i, a }, undefined, i); })); else spawn(i); }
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
