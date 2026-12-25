// 载入时能放到别的线程做的活。线程里和主线程（线程起不来、出错时）走的都是这里的 run
// @ts-expect-error three 没给这个文件写类型
import { read } from 'three/examples/jsm/libs/ktx-parse.module.js';
import { ZSTDDecoder } from 'three/examples/jsm/libs/zstddec.module.js';
import { far, near, runGeo, type FarMeta, type FarOut, type GeoJob, type NearChunk, type NearOut } from './geo';

export interface Mips { w: number; h: number; layers: number; fmt: number; mips: { data: Uint8Array; width: number; height: number }[] }
export interface Pixels { w: number; h: number; /** RGBA，从左上角起 */ data: Uint8Array; /** 有半透明的图：给位图，data 是空的 */ bitmap?: ImageBitmap }
export type Job = GeoJob | { k: 'near'; url: string; /** 说明表，线程自己去读，主线程一开始就能把活发出来 */ meta: string } | { k: 'far'; url: string; meta: string } | { k: 'ktx'; url: string } | { k: 'rg'; url: string } | { k: 'px'; url: string };
export interface Out { geo: (ArrayBuffer | null)[]; near: { meta: { chunks: NearChunk[] }; chunks: NearOut[] }; far: FarOut & { meta: FarMeta }; ktx: Mips; rg: Pixels; px: Pixels }

async function bytes(url: string): Promise<ArrayBuffer> { const r = await fetch(url); if (!r.ok) throw new Error(`${url.split('/').pop()} ${r.status}`); return r.arrayBuffer(); }
/** .gz 自己解；有的服务器会顺手解掉，按魔数判断 */
async function gz(url: string) { const b = await bytes(url), h = new Uint8Array(b, 0, 2); return h[0] !== 0x1f || h[1] !== 0x8b ? b : new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }
let zd: Promise<ZSTDDecoder> | null = null; const zstd = () => (zd ??= (async () => { const z = new ZSTDDecoder(); await z.init(); return z; })());
/** 已经是 BC7 的数组贴图：three 自带的读取器不认，会传上去全错 */
async function ktx(url: string): Promise<Mips> {
  const [b, z] = await Promise.all([bytes(url), zstd()]), c = read(new Uint8Array(b)) as unknown as { vkFormat: number; pixelWidth: number; pixelHeight: number; layerCount: number; supercompressionScheme: number; levels: { levelData: Uint8Array; uncompressedByteLength: number }[] }; if (c.vkFormat !== 145 && c.vkFormat !== 146) throw new Error('不是 BC7：' + c.vkFormat);
  return { w: c.pixelWidth, h: c.pixelHeight, layers: c.layerCount, fmt: c.vkFormat, mips: c.levels.map((l, i) => { const d = c.supercompressionScheme === 2 ? z.decode(l.levelData, l.uncompressedByteLength) : l.levelData; return { data: d.byteLength === d.buffer.byteLength ? d : d.slice(), width: Math.max(1, c.pixelWidth >> i), height: Math.max(1, c.pixelHeight >> i) }; }) };
}
/** 图里的红绿两个通道（特效的运动矢量） */
async function rg(url: string): Promise<Pixels> {
  const m = await createImageBitmap(new Blob([await bytes(url)]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), g = new OffscreenCanvas(m.width, m.height).getContext('2d', { willReadFrequently: true })!; g.drawImage(m, 0, 0); const p = g.getImageData(0, 0, m.width, m.height).data, n = m.width * m.height, o = new Uint8Array(n * 2); for (let i = 0; i < n; i++) { o[i * 2] = p[i * 4]; o[i * 2 + 1] = p[i * 4 + 1]; } return { w: m.width, h: m.height, data: o };
}
/** 不透明的图解成 RGBA。主线程拿到的是现成的数组，传显卡比传位图省得多（位图要在主线程上逐点换红蓝次序）。有半透明的图经过二维画布会丢精度，直接把解好的位图交过去 */
async function px(url: string): Promise<Pixels> {
  const m = await createImageBitmap(new Blob([await bytes(url)]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), g = new OffscreenCanvas(m.width, m.height).getContext('2d', { willReadFrequently: true })!; g.drawImage(m, 0, 0); const d = g.getImageData(0, 0, m.width, m.height).data, q = new Uint32Array(d.buffer); let a = 0xffffffff; for (let i = 0; i < q.length; i++) a &= q[i]; if (a >>> 24 !== 255) return { w: m.width, h: m.height, data: new Uint8Array(0), bitmap: m }; const o = { w: m.width, h: m.height, data: new Uint8Array(d.buffer) }; m.close(); return o;
}
export async function run(j: Job): Promise<unknown> {
  if (j.k === 'geo') return runGeo(j, await bytes(j.url)); if (j.k === 'near' || j.k === 'far') { const [b, meta] = await Promise.all([gz(j.url), fetch(j.meta).then(r => { if (!r.ok) throw new Error('说明表 ' + r.status); return r.json(); })]); return j.k === 'near' ? { meta, chunks: (meta as { chunks: NearChunk[] }).chunks.map(c => near(b, c)) } : { ...far(b, meta as FarMeta), meta }; } if (j.k === 'ktx') return ktx(j.url); return j.k === 'px' ? px(j.url) : rg(j.url);
}
/** 结果里每一块内存都转交，不拷贝 */
export function moved(o: unknown, out = new Set<ArrayBuffer | ImageBitmap>()): Transferable[] { if (o instanceof ArrayBuffer || o instanceof ImageBitmap) out.add(o); else if (ArrayBuffer.isView(o)) { if (o.buffer instanceof ArrayBuffer) out.add(o.buffer); } else if (o && typeof o === 'object') for (const v of Object.values(o)) if (v && typeof v === 'object') moved(v, out); return [...out]; }
