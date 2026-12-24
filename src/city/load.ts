// 取数据：.gz 自己解压（有的服务器会顺手解掉，按魔数判断）
export const BASE = import.meta.env.BASE_URL + 'assets/skyline/';
export async function bin(name: string): Promise<ArrayBuffer> {
  const r = await fetch(BASE + name); if (!r.ok) throw new Error(`${name} ${r.status}`); const b = await r.arrayBuffer(), h = new Uint8Array(b, 0, 2);
  if (h[0] !== 0x1f || h[1] !== 0x8b) return b;
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
export async function json<T>(url: string): Promise<T> { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json() as Promise<T>; }
/** 原样取像素，不做色彩转换 */
export async function bitmap(url: string, o: ImageBitmapOptions = {}): Promise<ImageBitmap> { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', ...o }); }
