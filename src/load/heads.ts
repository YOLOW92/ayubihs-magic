// 全部可破坏资产的说明和形状目录，打包时由 bake.ts 写成一份 heads.json。形状数据另在 <名>.geo.bin，由载入线程去读
import type { BuildingAsset } from '../core/contracts';
/** 顶点从哪个起、几个、索引从哪个起、几个、包围球 */
export type Shape = [v: number, nv: number, i: number, ni: number, x: number, y: number, z: number, r: number];
export interface Head { json: BuildingAsset; geo: string; /** 凸包用的点，按原型名 */ hull: Record<string, number[]>; /** 整层合并的包围球：层号 → 本体 4 个数，有低面数版的再加 4 个 */ cells: Record<string, number[]>; /** 逐层件数，核对用 */ sum: string; /** 做过断口的那一份（名字带 ~r）才有：断茬表，见 destruction/ruin/load.ts */ edge?: { mesh: [string, number, number][]; rows: number[] } }
export interface Heads { v: 1; files: Record<string, { nv: number; ni: number; shapes: Record<string, Shape> }>; assets: Record<string, Head> }
export const CITY = import.meta.env?.BASE_URL + 'assets/city/';
let p: Promise<Heads | null> | null = null;
/** 没打过包（开发时直接跑）就是 null，照旧读 GLB。网址加 ?nopack 强制走老路 */
export const heads = () => (p ??= new URLSearchParams(location.search).has('nopack') ? Promise.resolve(null) : fetch(CITY + 'heads.json').then(async r => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? ((await r.json()) as Heads) : null)).then(h => (h?.v === 1 ? h : null)).catch(() => null));
/** 分层办法变了而包没重打，就不能用 */
export const sumOf = (floors: Map<number, number[]>) => [...floors].map(([k, l]) => k + ':' + l.length + ':' + l.reduce((a, b) => (a * 31 + b) % 1000003, 7)).join(' ');
