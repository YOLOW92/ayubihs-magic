// 图 → 贴图。解码、换通道次序都在载入线程里做，主线程只把现成的数组交给显卡；有半透明的图交过来的是位图，线程不能用时退回老路
import * as THREE from 'three';
import { pool } from './pool';
import type { Pixels } from './jobs';
export type Grab = Pixels | ImageBitmap;
const early = new Map<string, Promise<Grab>>();
/** 两通道的贴图（设了 RGFormat 的）要写 two：交上去的数组得和贴图一样宽。hint 过的直接拿 */
export const grab = (url: string, two = false): Promise<Grab> => { const k = url + (two ? '#2' : ''), p = early.get(k); if (p) { early.delete(k); return p; } return pool().run<'px'>({ k: two ? 'rg' : 'px', url } as { k: 'px'; url: string }).catch(async () => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); }); };
/** 早知道要用的图先排上队，别等轮到它的那段代码才开始下载 */
export function hint(url: string, two = false) { const p = grab(url, two); p.catch(() => 0); early.set(url + (two ? '#2' : ''), p); }
/** 过滤和 mip 的默认值跟 THREE.Texture 一样，别的由调用的人接着设 */
export function texOf(p: Grab): THREE.Texture {
  if (p instanceof ImageBitmap) return new THREE.Texture(p); if (p.bitmap) return new THREE.Texture(p.bitmap); const t = new THREE.DataTexture(p.data as never, p.w, p.h, p.data.length === p.w * p.h * 2 ? THREE.RGFormat : THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; return t;
}
