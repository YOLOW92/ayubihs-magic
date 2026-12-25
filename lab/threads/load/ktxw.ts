// 读已经是 BC7 的 KTX2 数组贴图：下载、拆包、解压都在线程里，主线程只收一整块。three 自带的读取器不认这种数组贴图（传上去全错）
import * as THREE from 'three';
export function ktxw(url: string): Promise<THREE.CompressedArrayTexture> {
  const w = new Worker(new URL('./ktxw.worker.ts', import.meta.url), { type: 'module' });
  return new Promise((ok, no) => { w.onerror = e => no(new Error(e.message)); w.onmessage = e => { w.terminate(); const m = e.data as { err?: string; w: number; h: number; layers: number; mips: { data: Uint8Array; width: number; height: number }[] }; if (m.err) return no(new Error(m.err)); const t = new THREE.CompressedArrayTexture(m.mips as never, m.w, m.h, m.layers, THREE.RGBA_BPTC_Format as never, THREE.UnsignedByteType); t.needsUpdate = true; ok(t); }; w.postMessage(new URL(url, document.baseURI).href); });
}
