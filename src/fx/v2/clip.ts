// 新火球和火的素材：assets-src/fx/v2/pack.py 打好的 BC7 裸块，浏览器自带的解压，不走 KTX2 转码，不占主线程。
import * as THREE from 'three';

/** 一段体积：每帧一张三维贴图，按有烟的盒子裁切，格数随盒子形状变。盒子坐标以域宽为 1，原点在域底中心 */
export interface VolMeta { name: string; times: number[]; dims: [number, number, number][]; box: number[][]; /** 每帧烟团的重心和散开的大小，细节噪声按它铺开 */ com: number[][]; /** 每帧发光总量（最亮 = 1）、重心高度、亮度色温 */ glow: [number, number, number][]; org: [number, number, number]; vel: number; file: string; bytes: number }
/** 一套序列图 */
export interface CardMeta { name: string; frames: number; cols: number; cell: [number, number]; loop: boolean; times: number[]; mv: [number, number]; /** 一张图多宽比多高 */ aspect: number; glow: [number, number, number][]; w: number; h: number; mw: number; mh: number; file: string; mips: number }
export interface Pack { vol: VolMeta[]; card: CardMeta[] }

const inflate = async (url: string) => { const r = await fetch(url); if (!r.ok || !r.body) throw new Error(url + ' ' + r.status); return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); };
/** 把自己传好的 GL 贴图交给 three 用：version 停在 0，three 只管绑，不碰内容 */
function adopt<T extends THREE.Texture>(r: THREE.WebGLRenderer, t: T, g: WebGLTexture): T { const p = r.properties.get(t) as { __webglTexture: WebGLTexture; __webglInit: boolean }; p.__webglTexture = g; p.__webglInit = true; return t; }

export class Clips {
  pack: Pack = { vol: [], card: [] }; private gl: WebGL2RenderingContext; private bc: { COMPRESSED_RGBA_BPTC_UNORM_EXT: number } | null; bytes = 0;
  constructor(private r: THREE.WebGLRenderer) { this.gl = r.getContext() as WebGL2RenderingContext; this.bc = this.gl.getExtension('EXT_texture_compression_bptc') as never; }
  /** 不认 BC7 的显卡不接手，整套退回旧特效 */
  get ok() { return !!this.bc; }
  async open(base: string) { this.pack = await (await fetch(base + 'fire.json')).json() as Pack; }
  /** 传贴图要直接动 GL 状态，传完让 three 忘掉它记着的绑定 */
  private bind(target: number, linear = true, repeat = false) { const g = this.gl, t = g.createTexture()!; this.r.state.activeTexture(g.TEXTURE0); g.bindTexture(target, t); for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(target, k, linear ? g.LINEAR : g.NEAREST); for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T, g.TEXTURE_WRAP_R]) g.texParameteri(target, k, repeat ? g.REPEAT : g.CLAMP_TO_EDGE); return t; }
  private clean() { const g = this.gl; g.pixelStorei(g.UNPACK_ALIGNMENT, 4); this.r.state.reset(); }
  async volume(base: string, m: VolMeta) {
    const b = await inflate(base + m.file), g = this.gl, F = this.bc!.COMPRESSED_RGBA_BPTC_UNORM_EXT, d: THREE.Texture[] = [], v: THREE.Texture[] = [], V = m.vel; let o = 0;
    // 一帧大概半兆，全在一个同步块里传会卡住加载动画，每四帧让一下
    for (let i = 0; i < m.dims.length; i++) { const [x, y, z] = m.dims[i], n = x * y * z, k = V * V * V * 4; let t = this.bind(g.TEXTURE_3D); g.compressedTexImage3D(g.TEXTURE_3D, 0, F, x, y, z, 0, b.subarray(o, o + n)); o += n; d.push(adopt(this.r, new THREE.Data3DTexture(), t)); t = this.bind(g.TEXTURE_3D); g.pixelStorei(g.UNPACK_ALIGNMENT, 1); g.texImage3D(g.TEXTURE_3D, 0, g.RGBA8, V, V, V, 0, g.RGBA, g.UNSIGNED_BYTE, b.subarray(o, o + k)); o += k; v.push(adopt(this.r, new THREE.Data3DTexture(), t)); this.bytes += n + k; this.clean(); if (i % 4 === 3) await new Promise(f => setTimeout(f, 0)); }
    return { d, v };
  }
  async card(base: string, m: CardMeta) {
    const b = await inflate(base + m.file), g = this.gl, F = this.bc!.COMPRESSED_RGBA_BPTC_UNORM_EXT; let o = 0;
    const one = () => { const t = this.bind(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAX_LEVEL, m.mips - 1); for (let l = 0; l < m.mips; l++) { const w = m.w >> l, h = m.h >> l, n = ((w + 3) >> 2) * ((h + 3) >> 2) * 16; g.compressedTexImage2D(g.TEXTURE_2D, l, F, w, h, 0, b.subarray(o, o + n)); o += n; this.bytes += n; } return adopt(this.r, new THREE.Texture(), t); };
    const A = one(), B = one(), t = this.bind(g.TEXTURE_2D); g.pixelStorei(g.UNPACK_ALIGNMENT, 1); g.texImage2D(g.TEXTURE_2D, 0, g.RG8, m.mw, m.mh, 0, g.RG, g.UNSIGNED_BYTE, b.subarray(o, o + m.mw * m.mh * 2)); this.bytes += m.mw * m.mh * 2; const M = adopt(this.r, new THREE.Texture(), t); this.clean(); return { A, B, M };
  }
}
/** times 里 t 落在哪两帧之间。写进 out：前一帧、后一帧、中间几成、帧距 */
export function seek(T: number[], t: number, loop: boolean, out: Float64Array) {
  const n = T.length; if (loop) { const dt = T[1] - T[0], f = ((t / dt) % n + n) % n, a = Math.floor(f) % n; out[0] = a; out[1] = (a + 1) % n; out[2] = f - Math.floor(f); out[3] = dt; return out; }
  if (t <= T[0]) { out[0] = 0; out[1] = 1; out[2] = 0; out[3] = T[1] - T[0]; return out; } if (t >= T[n - 1]) { out[0] = n - 2; out[1] = n - 1; out[2] = 1; out[3] = T[n - 1] - T[n - 2]; return out; }
  let a = 0, b = n - 1; while (b - a > 1) { const c = (a + b) >> 1; if (T[c] <= t) a = c; else b = c; } out[0] = a; out[1] = b; out[2] = (t - T[a]) / (T[b] - T[a]); out[3] = T[b] - T[a]; return out;
}
