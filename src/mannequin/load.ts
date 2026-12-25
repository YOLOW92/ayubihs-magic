// 读人偶包：dummies.json + dummies.bin → 一份几何、几张小贴图。不全就整个功能关掉
import * as THREE from 'three';
import { ZONES, type DummyFile, type PlaceFile, type Recipe } from './types';

export interface Pack { file: DummyFile; geo: THREE.BufferGeometry; /** 每行 ZONES 个：前面是配色，后面每个配方一行"每个 zone 用哪种表面" */ pal: THREE.DataTexture; surf0: number; weave: THREE.Texture; tris: number }
const ROOT = import.meta.env.BASE_URL + 'assets/mannequin/', isJson = (r: Response) => r.ok && /json/.test(r.headers.get('content-type') ?? '');
export async function loadPlace(): Promise<PlaceFile | null> { const r = await fetch(ROOT + 'place.json'); return isJson(r) ? r.json() as Promise<PlaceFile> : null; }
/** 替身和 nil.glb 缺一个都不行：破坏模块读不到会拿一栋测试楼顶上 */
export async function loadPack(): Promise<Pack | null> {
  const r = await fetch(ROOT + 'dummies.json'); if (!isJson(r)) return null; const file = await r.json() as DummyFile;
  const [bin, nil, weave, ok] = await Promise.all([fetch(ROOT + 'dummies.bin').then(r => r.ok ? r.arrayBuffer() : null), fetch(ROOT + 'nil.glb').then(r => r.ok && !/html/.test(r.headers.get('content-type') ?? '')), loadWeave(ROOT + 'weave.webp'), proxies(file.recipes)]);
  if (!bin || !nil || !ok.length) { console.warn('人偶：资产包不全'); return null; } file.recipes = ok; return build(file, bin, weave);
}
async function proxies(L: Recipe[]) { const ok = await Promise.all(L.map(r => fetch(`${ROOT}${r.proxy}.json`).then(async q => { if (!isJson(q)) return false; const j = await q.json() as { pieces: { t: number[] }[]; glb: string }; return j.glb.endsWith('nil.glb') && j.pieces.length === r.parts.length; }).catch(() => false))); L.forEach((r, i) => { if (!ok[i]) console.warn('人偶：替身对不上 ' + r.id); }); return L.filter((_, i) => ok[i]); }
function build(file: DummyFile, bin: ArrayBuffer, weave: THREE.Texture): Pack {
  const S = file.sections, g = new THREE.BufferGeometry(), P = new Int16Array(bin, S.position[0], S.position[1]), n = P.length / 4, p = new Float32Array(n * 3), k = file.scale; for (let i = 0; i < n; i++) { p[i * 3] = P[i * 4] * k; p[i * 3 + 1] = P[i * 4 + 1] * k; p[i * 3 + 2] = P[i * 4 + 2] * k; }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bin.slice(S.normal[0], S.normal[0] + S.normal[1])), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bin.slice(S.uv[0], S.uv[0] + S.uv[1] * 2)), 2, true)); g.setAttribute('zone', new THREE.BufferAttribute(new Uint8Array(bin.slice(S.zone[0], S.zone[0] + S.zone[1])), 4)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin.slice(S.index[0], S.index[0] + S.index[1] * 4)), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 200); g.boundingBox = new THREE.Box3(new THREE.Vector3(-200, -1, -200), new THREE.Vector3(200, 9, 200));
  // 上传完就放掉主线程那份
  for (const a of [...Object.values(g.attributes), g.index!] as THREE.BufferAttribute[]) a.onUpload(function (this: THREE.BufferAttribute) { (this as unknown as { array: unknown }).array = new (this.array.constructor as new (n: number) => THREE.TypedArray)(0); });
  const rows = file.palettes.length + file.recipes.length, d = new Uint8Array(ZONES * rows * 4); file.palettes.forEach((r, y) => r.forEach((c, x) => d.set(c, (y * ZONES + x) * 4))); file.recipes.forEach((r, y) => r.surf.forEach((s, x) => { d[((file.palettes.length + y) * ZONES + x) * 4] = s; }));
  const pal = new THREE.DataTexture(d, ZONES, rows, THREE.RGBAFormat, THREE.UnsignedByteType); pal.needsUpdate = true; return { file, geo: g, pal, surf0: file.palettes.length, weave, tris: S.index[1] / 3 };
}
/** 八种表面的法线和高度，512x4096 竖排。没有就现做一份简单的织纹 */
async function loadWeave(url: string): Promise<THREE.Texture> {
  let N = 512, data: Uint8Array | null = null; const r = await fetch(url).catch(() => null);
  if (r?.ok && /image/.test(r.headers.get('content-type') ?? '')) { const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = new OffscreenCanvas(b.width, b.height), x = c.getContext('2d', { willReadFrequently: true })!; N = b.width; x.drawImage(b, 0, 0); data = new Uint8Array(x.getImageData(0, 0, N, N * 8).data.buffer); b.close(); }
  else { N = 128; data = new Uint8Array(N * N * 32); const h = (l: number, x: number, y: number) => { const u = x / N * 6.2832, v = y / N * 6.2832; return l === 1 ? 0.5 + 0.5 * Math.sin(u * 16 + v * 16) : l === 2 ? 0.5 + 0.25 * Math.sin(u * 7 + Math.sin(v * 5)) + 0.25 * Math.sin(v * 9 + 2 * Math.sin(u * 3)) : l === 3 ? Math.abs(Math.sin(u * 8)) * (0.6 + 0.4 * Math.sin(v * 16 + Math.abs(Math.sin(u * 8)) * 3)) : l === 4 ? 0.5 + 0.5 * Math.sin(u * 24) * Math.sin(v * 24) : l === 5 ? 0.5 + 0.3 * Math.sin(u * 5 + 3 * Math.sin(v * 3)) * Math.sin(v * 6 + 2 * Math.sin(u * 4)) : l === 7 ? 0.5 + 0.5 * Math.sin(u * 3 + v * 11 + 4 * Math.sin(u * 5)) : 0.5; };
    for (let l = 0; l < 8; l++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = ((l * N + y) * N + x) * 4, a = h(l, x, y); data[o] = 128 + Math.max(-1, Math.min(1, (a - h(l, x + 1, y)) * 1.4)) * 127; data[o + 1] = 128 + Math.max(-1, Math.min(1, (a - h(l, x, y + 1)) * 1.4)) * 127; data[o + 2] = a * 255; data[o + 3] = 255; } }
  const t = new THREE.DataArrayTexture(data, N, N, 8); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; t.onUpdate = () => { (t.image as { data: unknown }).data = null; t.onUpdate = null; }; /* 传完就放掉这 8 兆 */ return t;
}
